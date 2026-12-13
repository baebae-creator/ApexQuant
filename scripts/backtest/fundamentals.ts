/**
 * SEC EDGAR 공시 재무(무료) → 시점 기준 최근 12개월(TTM) 매출·순이익.
 *
 * 미래 정보 차단: 각 분기 값은 '처음 공시된 날(filed)' 이후에만 보인다.
 * 나중에 고쳐 공시한 값(정정)은 쓰지 않는다 — 그때 투자자가 본 숫자만 쓴다.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Quarter {
  end: string;
  filed: string;
  revenue?: number;
  netIncome?: number;
}

const REVENUE_TAGS = [
  'RevenueFromContractWithCustomerExcludingAssessedTax',
  'Revenues',
  'SalesRevenueNet',
  'RevenueFromContractWithCustomerIncludingAssessedTax',
  'SalesRevenueGoodsNet',
];
const NI_TAGS = ['NetIncomeLoss', 'ProfitLoss'];

interface Fact {
  start?: string;
  end: string;
  val: number;
  filed: string;
  form?: string;
}

const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

/** 태그 하나 → 분기 값(end → {val, filed}). 연간 값에서 4분기를 뺀다. */
function quartersOf(facts: Fact[]): Map<string, { val: number; filed: string }> {
  const first = new Map<string, Fact>(); // (start|end) → 처음 공시된 값
  for (const f of facts) {
    if (!f.start || !f.end) continue;
    const k = `${f.start}|${f.end}`;
    const prev = first.get(k);
    if (!prev || f.filed < prev.filed) first.set(k, f);
  }
  const q = new Map<string, { val: number; filed: string }>();
  const annual: Fact[] = [];
  for (const f of first.values()) {
    const len = days(f.start!, f.end);
    if (len >= 80 && len <= 100) q.set(f.end, { val: f.val, filed: f.filed });
    else if (len >= 350 && len <= 380) annual.push(f);
  }
  for (const a of annual) {
    if (q.has(a.end)) continue;
    const inside = [...q.entries()].filter(([end]) => end > a.start! && end < a.end && days(a.start!, end) > 60);
    if (inside.length !== 3) continue;
    const sum = inside.reduce((s, [, v]) => s + v.val, 0);
    const filed = [a.filed, ...inside.map(([, v]) => v.filed)].sort().pop()!;
    q.set(a.end, { val: a.val - sum, filed });
  }
  return q;
}

function merged(json: any, tags: string[]) {
  const out = new Map<string, { val: number; filed: string }>();
  const gaap = json?.facts?.['us-gaap'] ?? {};
  for (const t of tags) {
    const units: Fact[] = gaap[t]?.units?.USD ?? [];
    for (const [end, v] of quartersOf(units)) if (!out.has(end)) out.set(end, v);
  }
  return out;
}

export function parseCompanyFacts(json: any): Quarter[] {
  const rev = merged(json, REVENUE_TAGS);
  const ni = merged(json, NI_TAGS);
  const ends = [...new Set([...rev.keys(), ...ni.keys()])].sort();
  return ends.map((end) => {
    const r = rev.get(end);
    const n = ni.get(end);
    return { end, filed: [r?.filed, n?.filed].filter(Boolean).sort().pop()!, revenue: r?.val, netIncome: n?.val };
  });
}

export interface Ttm {
  revenue: number;
  netIncome: number;
  end: string;
}

/** date 시점에 공시돼 있던 분기만으로 최근 4분기 합계. ago=4 면 1년 전 TTM. */
export function ttmAt(quarters: Quarter[], date: string, ago = 0): Ttm | undefined {
  const known = quarters.filter((q) => q.filed <= date && q.revenue !== undefined && q.netIncome !== undefined);
  const n = known.length - ago;
  if (n < 4) return undefined;
  const four = known.slice(n - 4, n);
  if (days(four[0].end, four[3].end) > 300) return undefined; // 분기가 비어 있으면 계산하지 않음
  return {
    revenue: four.reduce((s, q) => s + q.revenue!, 0),
    netIncome: four.reduce((s, q) => s + q.netIncome!, 0),
    end: four[3].end,
  };
}

// --------------------------------------------------------------------------
// 받기 (GitHub Actions 에서 실행)
// --------------------------------------------------------------------------
// 요청 헤더에는 영문(ASCII)만 들어간다. 한글 이름 등은 걸러 내고 앞에 앱 이름을 붙인다.
const UA = `ApexQuant ${(process.env.SEC_USER_AGENT || 'baebae-creator@users.noreply.github.com').replace(/[^\x20-\x7E]/g, '').trim()}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchFundamentals(dir: string, tickers: string[]) {
  mkdirSync(dir, { recursive: true });
  const head = { 'User-Agent': UA, Accept: 'application/json' };
  const mres = await fetch('https://www.sec.gov/files/company_tickers.json', { headers: head });
  if (!mres.ok) throw new Error(`SEC 종목표 ${mres.status}`);
  const map = (await mres.json()) as Record<string, { cik_str: number; ticker: string }>;
  const cik = new Map(Object.values(map).map((v) => [v.ticker.toUpperCase(), v.cik_str]));
  const missing: string[] = [];
  for (const t of tickers) {
    const c = cik.get(t.toUpperCase()) ?? cik.get(t.toUpperCase().replace('-', '.'));
    if (!c) {
      missing.push(t);
      continue;
    }
    const res = await fetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(c).padStart(10, '0')}.json`, { headers: head });
    if (res.ok) writeFileSync(join(dir, `${t}.json`), JSON.stringify(parseCompanyFacts(await res.json())));
    else missing.push(t);
    await sleep(150); // SEC 요청 한도(초당 10회) 아래로
  }
  return missing;
}

export function loadFundamentals(dir: string, ticker: string): Quarter[] | undefined {
  const p = join(dir, `${ticker}.json`);
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as Quarter[]) : undefined;
}
