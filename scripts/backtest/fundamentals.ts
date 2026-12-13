/** SEC 공시 재무 받기·읽기(파일·네트워크). 계산은 src/engine/fundamentals.ts. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCompanyFacts, type Quarter } from '../../src/engine/fundamentals';

export { parseCompanyFacts, ttmAt, type Quarter, type Ttm } from '../../src/engine/fundamentals';

// --------------------------------------------------------------------------
// 받기 (GitHub Actions 에서 실행)
// --------------------------------------------------------------------------
// 요청 헤더에는 영문(ASCII)만 들어간다. 한글 이름 등은 걸러 내고 앞에 앱 이름을 붙인다.
const UA = `ApexQuant ${(process.env.SEC_USER_AGENT || 'baebae-creator@users.noreply.github.com').replace(/[^\x20-\x7E]/g, '').trim()}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 파일 없이 종목별 분기 재무를 받는다(자동매매용) */
export async function fetchFundamentalsMap(tickers: string[]): Promise<{ data: Record<string, Quarter[]>; missing: string[] }> {
  const data: Record<string, Quarter[]> = {};
  const missing = await fetchFundamentals(null, tickers, (t, q) => (data[t] = q));
  return { data, missing };
}

export async function fetchFundamentals(dir: string | null, tickers: string[], onData?: (t: string, q: Quarter[]) => void) {
  if (dir) mkdirSync(dir, { recursive: true });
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
    if (res.ok) {
      const q = parseCompanyFacts(await res.json());
      if (dir) writeFileSync(join(dir, `${t}.json`), JSON.stringify(q));
      onData?.(t, q);
    } else missing.push(t);
    await sleep(150); // SEC 요청 한도(초당 10회) 아래로
  }
  return missing;
}

export function loadFundamentals(dir: string, ticker: string): Quarter[] | undefined {
  const p = join(dir, `${ticker}.json`);
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as Quarter[]) : undefined;
}
