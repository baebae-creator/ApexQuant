/**
 * 구루 전략 라이브러리 데이터 — 2026-12-17 구루픽(gurufollow) 수준으로 확장.
 *
 * ■ 데이터는 실제 SEC 공시다
 *   `gurus13f.generated.json` — SEC EDGAR 13F-HR 공시 83명(보유 데이터 81명). 종목별 비중·13F 금액·
 *     직전 분기 대비 증감·6분기 비중 추이·예상 평단가(estAvg)·현재가 괴리(premiumPct)·분기 이력·13F 수익률.
 *     `fresh13d`(최근 13D/13G 80건), `consensus`(여러 구루가 같이 담은 종목), `overlap`(종목별 보유 구루).
 *   `form4.generated.json` — Form 4 내부자 40명(거래 내역 코드 P 매수·S 매도 등).
 *   `guruBacktests.generated.json` — **모든 북**의 2015~2026 클론 백테스트
 *     (13F 81명 + 컨센서스 + 행동주의 13D + 내부자 매수, 사후 편향 고지와 함께 쓴다).
 *   세 파일은 구루픽 파이프라인/SEC 동기화가 갱신한다.
 *
 * ■ 이 파일이 하는 일
 *   공시 데이터(SEC 사실)를 앱이 쓰는 `GURU_PROFILES` 로 만든다. 계산은 `src/engine/guruClone.ts`.
 *   화면은 프로필의 **전체 보유**를 보여 주고, 실제 추종(목표 비중)은 상위 `CLONE_TOP_N` 종목만 쓴다
 *   (르네상스처럼 3,000종목을 다 사는 것은 개인 계좌에서 불가능하다).
 *
 * ■ 정직하게 밝히는 한계
 *   · 13F 는 분기 말 기준이고 공시까지 최대 45일 걸린다 — 지금 화면의 종목은 이미 바뀌었을 수 있다.
 *   · 상위 N종목을 100%로 재정규화한다. 원래 그 종목들이 북에서 차지하던 비중(coveragePct)을 카드에 적는다.
 *   · 클론 백테스트는 '지금의 13F 를 과거에 미리 알았다'고 가정한다(사후 편향·생존 편향).
 *     모든 북(13F 81명 + 컨센서스·13D·내부자)에 실측값이 있고, 개별 Form 4 내부자만
 *     백테스트가 없다(한 사람의 최근 거래는 포트폴리오가 아니다) — 그 경우 13F 보유의 실제 가격
 *     수익률(`return13f`)을 참고로 보여 준다.
 */
import gurusJson from './gurus13f.generated.json';
import form4Json from './form4.generated.json';
import backtestsJson from './guruBacktests.generated.json';
import type { AssetClass } from '../engine/portfolio';
import { BY_TICKER } from './universe';

/** 화면 문구 — 영어/한국어를 데이터에 같이 둔다. */
export interface Bi {
  en: string;
  ko: string;
}
export const pickBi = (bi: Bi, lang: string): string => (lang === 'ko' ? bi.ko : bi.en);

/** 구루의 종류 — 라이브러리 필터이자 카드 배지. */
export type GuruKind = '13F' | 'INSIDER' | 'CONSENSUS' | 'ACTIVIST';

export const GURU_KINDS: { key: GuruKind; labelKey: string }[] = [
  { key: '13F', labelKey: 'guru.kind13f' },
  { key: 'ACTIVIST', labelKey: 'guru.kindActivist' },
  { key: 'INSIDER', labelKey: 'guru.kindInsider' },
  { key: 'CONSENSUS', labelKey: 'guru.kindConsensus' },
];

export type HoldingChange = 'increase' | 'decrease' | 'unchanged' | 'new';

export interface GuruHolding {
  ticker: string;
  issuer: string;
  titleOfClass?: string;
  option?: string | null;
  /** 13F 북 전체에서 이 종목의 실제 비중(%) — 상위 N개 합이 coveragePct. */
  weightPct: number;
  /** 13F 공시 금액(USD). */
  valueUsd: number;
  shares: number;
  change: HoldingChange;
  /** 직전 분기 대비 주식 수 변화율(0.062 = +6.2%). */
  sharesDelta: number;
  /** 최근 6분기 비중(0~1) — 작은 막대 그래프. */
  trend: number[];
  /** 최근 6분기 보고 가액÷주식수로 추정한 예상 평단가. */
  estAvg: number | null;
  /** 수집 시점 현재가. */
  price: number | null;
  /** 현재가가 예상 평단가보다 몇 % 위인지(양수 = 평가이익). */
  premiumPct: number | null;
}

export interface GuruHistoryPoint {
  d: string;
  v: number;
  n: number;
}

export interface GuruReturn13F {
  oneYear: number;
  quarter: number;
  coverageOneYear?: number;
  coverageQuarter?: number;
  method?: string;
}

export interface GuruForm4Txn {
  date: string;
  code: string;
  label: string;
  shares: number;
  price: number;
  value: number | null;
  disposed: boolean;
  sharesAfter?: number;
  derivative?: boolean;
  security?: string;
  url?: string;
}

export interface GuruForm4 {
  issuer: string;
  ticker: string | null;
  relationship: string;
  sharesOwned: number;
  ownershipPct: number | null;
  marketValue: number | null;
  latestDate: string;
  ownershipAsOf?: string;
  transactions: GuruForm4Txn[];
}

export interface GuruEvent13D {
  form: string;
  rawForm?: string;
  filedDate: string;
  eventDate?: string;
  issuer: string;
  ticker: string | null;
  cusip?: string;
  percent: number | null;
  shares?: number;
  accession?: string;
}

export interface GuruBtRun {
  cagrPct: number;
  mddPct: number;
  sharpe: number;
  volPct: number;
  finalUsd: number;
  years: number;
  annual: Record<string, number>;
  weights: Record<string, number>;
}

export interface GuruBacktestRaw {
  generatedAt: string;
  start: string;
  end: string;
  costPerTrade: number;
  rebalance: string;
  riskFreePct: number;
  spy: { cagrPct: number; mddPct: number } | null;
  /** 100% 순수 추종만 계산한다(방어 슬리브 없음). */
  books: Record<string, { pure?: GuruBtRun }>;
  note: string;
}

interface RawGuru {
  id: string;
  nameKo: string;
  nameEn: string;
  fund: string;
  fundShort?: string;
  cagr: number | null;
  cagrPeriod: string | null;
  cagrBasis: string | null;
  note: string | null;
  cik: string;
  reportDate: string | null;
  filingDate: string | null;
  formType: string;
  totalValue: number | null;
  totalValueLabel?: string | null;
  positionCount: number | null;
  holdings: {
    cusip: string;
    issuer: string;
    titleOfClass?: string;
    option?: string | null;
    value: number;
    shares: number;
    weight: number;
    change: HoldingChange;
    sharesDelta: number;
    trend?: number[];
    estAvg?: number | null;
    ticker?: string | null;
    price?: number | null;
    premiumPct?: number | null;
  }[];
  history?: GuruHistoryPoint[];
  return13f?: GuruReturn13F | null;
  form4?: GuruForm4 | null;
  holdingsTotal?: number;
  holdingsShown?: number;
  soldOut?: string[];
  rank?: number;
  dataNote?: string | null;
  kind?: string;
}

interface RawDataset {
  generatedAt: string;
  source: string;
  latestReportDate: string;
  quarterDates: string[];
  estAvgBasis: string;
  gurus: RawGuru[];
  consensus: {
    cusip: string;
    issuer: string;
    ticker: string | null;
    buyerCount: number;
    buyers: { guruId: string; nameKo: string; fundShort: string; weight: number; change: string; value: number }[];
  }[];
  overlap: {
    cusip: string;
    issuer: string;
    ticker: string | null;
    holderCount: number;
    buyerCount: number;
    totalValue: number;
    totalValueLabel: string;
    holders: { guruId: string; nameKo: string; fundShort: string; weight: number; change: string; value: number }[];
  }[];
  fresh13d: {
    id: string;
    guruId: string;
    nameKo: string;
    fundShort: string;
    form: string;
    rawForm?: string;
    filedDate: string;
    eventDate?: string;
    issuer: string;
    ticker: string | null;
    cusip?: string;
    percent: number | null;
    shares?: number;
    accession?: string;
  }[];
}

export const GURU_DATA = gurusJson as unknown as RawDataset;
export const FORM4_DATA = form4Json as unknown as { generatedAt: string; source: string; gurus: RawGuru[] };
export const GURU_BACKTESTS = backtestsJson as unknown as GuruBacktestRaw;

export const GURU_QUARTERS = GURU_DATA.quarterDates;

export interface GuruProfile {
  id: string;
  name: Bi;
  fund: string;
  fundShort: string;
  kind: GuruKind;
  /** 공개된 펀드 연평균(사람이 쓴 해설) — 이 모드의 기대수익이 아니다. */
  history?: { cagrPct: number; period: string; basis: Bi };
  note?: Bi;
  cik: string;
  /** 13F 기준일(없으면 합성 모드). */
  reportDate: string | null;
  filedAt: string | null;
  /** 전체 보유 — 화면은 이 목록을 그대로 보여 준다(상위 N만 추종). */
  holdings: GuruHolding[];
  holdingsTotal: number;
  coveragePct: number;
  positionCount: number;
  totalValueUsd: number;
  totalValueLabel: string;
  /** 6분기 13F 평가액·종목 수 이력. */
  historySeries: GuruHistoryPoint[];
  /** 13F 보유의 실제 가격 수익률(1년/분기) — 백테스트가 없는 구루의 참고값. */
  return13f: GuruReturn13F | null;
  form4?: GuruForm4;
  event13D?: GuruEvent13D;
  /** 최근 13D/13G 공시(행동주의 합성 모드·구루 상세에 함께 띄운다). */
  filings13d?: GuruEvent13D[];
  /** 컨센서스/행동주의 합성 모드의 구성원. */
  members?: { ticker: string; issuer: string; gurus: string[]; weightPct?: number; note?: string }[];
  /** 내부자 합성 모드의 최근 장내 매수. */
  insiderBook?: { ticker: string; people: string[]; lastDate: string; valueUsd: number }[];
  bt?: { pure?: GuruBtRun };
  /** 공시가 오래됐는가 — 180일 넘으면 카드에 경고를 띄운다. */
  stale: boolean;
  warnings: string[];
  rank: number;
}

/** 실제 추종에 쓰는 상위 종목 수 — 개인 계좌에서 감당 가능한 선. */
export const CLONE_TOP_N = 15;

/**
 * 옛 앱 버전의 구루 id → 새 데이터 id. 저장값이 옛 id 여도 같은 인물을 계속 따라간다.
 * (구루픽 데이터는 인물이 아니라 펀드 id 를 쓴다: 캐시 우드는 `ark`, 마이클 버리는 `scion`.)
 */
const LEGACY_ID_ALIAS: Record<string, string> = {
  marks: 'oaktree',
  asness: 'aqr',
  wood: 'ark',
  burry: 'scion',
};
const NEW_TO_LEGACY: Record<string, string> = Object.fromEntries(
  Object.entries(LEGACY_ID_ALIAS).map(([oldId, newId]) => [newId, oldId]),
);

export function normalizeGuruId(id: string | null | undefined): string {
  if (!id) return DEFAULT_GURU_ID;
  return LEGACY_ID_ALIAS[id] ?? id;
}

const STALE_DAYS = 180;

function isStale(filedAt: string | null): boolean {
  if (!filedAt) return false;
  const t = Date.parse(filedAt);
  if (!Number.isFinite(t)) return false;
  return Date.now() - t > STALE_DAYS * 24 * 3600 * 1000;
}

function normalizeHolding(h: RawGuru['holdings'][number]): GuruHolding | null {
  const ticker = (h.ticker ?? '').toUpperCase();
  if (!ticker) return null;
  const trend = Array.isArray(h.trend) ? h.trend.map((v) => (Number.isFinite(v) ? v : 0)) : [];
  const weight = Number(h.weight) || 0;
  return {
    ticker,
    issuer: h.issuer,
    titleOfClass: h.titleOfClass,
    option: h.option ?? null,
    weightPct: weight * 100,
    valueUsd: Number(h.value) || 0,
    shares: Number(h.shares) || 0,
    change: h.change ?? 'unchanged',
    sharesDelta: Number(h.sharesDelta) || 0,
    trend,
    estAvg: Number.isFinite(Number(h.estAvg)) ? Number(h.estAvg) : null,
    price: Number.isFinite(Number(h.price)) ? Number(h.price) : null,
    premiumPct: Number.isFinite(Number(h.premiumPct)) ? Number(h.premiumPct) : null,
  };
}

function usdLabel(v: number): string {
  if (!(v > 0)) return '—';
  if (v >= 1e12) return `$${(v / 1e12).toFixed(1)}T`;
  if (v >= 1e9) return `$${(v / 1e9).toFixed(1)}B`;
  if (v >= 1e6) return `$${Math.round(v / 1e6)}M`;
  return `$${Math.round(v)}`;
}

function toProfile(raw: RawGuru, kind: GuruKind): GuruProfile | null {
  const holdings = (raw.holdings ?? [])
    .map(normalizeHolding)
    .filter((h): h is GuruHolding => !!h)
    // 13F 금액(USD) 큰 순 — 사실 그대로의 순서다.
    .sort((a, b) => b.valueUsd - a.valueUsd);
  if (!holdings.length) return null;
  const coverage = holdings.reduce((s, h) => s + h.weightPct, 0);
  return {
    id: raw.id,
    name: { en: raw.nameEn, ko: raw.nameKo },
    fund: raw.fund,
    fundShort: raw.fundShort ?? raw.fund,
    kind,
    history: raw.cagr
      ? {
          cagrPct: raw.cagr,
          period: raw.cagrPeriod ?? '',
          basis: { en: raw.cagrBasis ?? '', ko: raw.cagrBasis ?? '' },
        }
      : undefined,
    note: raw.note ? { en: raw.note, ko: raw.note } : undefined,
    cik: raw.cik,
    reportDate: raw.reportDate,
    filedAt: raw.filingDate,
    holdings,
    holdingsTotal: raw.holdingsTotal ?? raw.positionCount ?? holdings.length,
    coveragePct: coverage,
    positionCount: raw.positionCount ?? holdings.length,
    totalValueUsd: Number(raw.totalValue) || 0,
    totalValueLabel: raw.totalValueLabel ?? usdLabel(Number(raw.totalValue) || 0),
    historySeries: raw.history ?? [],
    return13f: raw.return13f ?? null,
    form4: raw.form4 ?? undefined,
    // 백테스트는 옛 id 로 계산돼 있다(marks·asness·wood·burry) — 같은 인물이면 그 값을 쓴다.
    bt: GURU_BACKTESTS.books[raw.id] ?? GURU_BACKTESTS.books[NEW_TO_LEGACY[raw.id] ?? ''],
    stale: isStale(raw.filingDate),
    warnings: raw.dataNote ? [raw.dataNote] : [],
    rank: raw.rank ?? 0,
  };
}

/** 13F 구루 — 공시 보유가 있는 것만, 13F 금액 큰 순. */
const SEC_PROFILES: GuruProfile[] = GURU_DATA.gurus
  .map((g) => toProfile(g, '13F'))
  .filter((p): p is GuruProfile => !!p)
  .sort((a, b) => b.totalValueUsd - a.totalValueUsd);

/** Form 4 내부자 — 13F 구루와 같은 id 면 정보를 합치고, 아니면 별도 프로필. */
function buildInsiderProfiles(): GuruProfile[] {
  const merged = new Map(SEC_PROFILES.map((p) => [p.id, p]));
  const solo: GuruProfile[] = [];
  for (const raw of FORM4_DATA.gurus) {
    const existing = merged.get(raw.id);
    if (existing) {
      existing.form4 = raw.form4 ?? undefined;
      continue;
    }
    const p = toProfile(raw, 'INSIDER');
    if (p) solo.push(p);
  }
  return solo.sort((a, b) => b.totalValueUsd - a.totalValueUsd);
}

const INSIDER_PROFILES = buildInsiderProfiles();

/** 13D/13G 최근 공시를 구루별로 붙인다(행동주의 합성 모드 · 상세 화면). */
const FILINGS_BY_GURU = new Map<string, GuruEvent13D[]>();
for (const f of GURU_DATA.fresh13d) {
  const list = FILINGS_BY_GURU.get(f.guruId) ?? [];
  list.push({
    form: f.form,
    rawForm: f.rawForm,
    filedDate: f.filedDate,
    eventDate: f.eventDate,
    issuer: f.issuer,
    ticker: f.ticker,
    cusip: f.cusip,
    percent: f.percent,
    shares: f.shares,
    accession: f.accession,
  });
  FILINGS_BY_GURU.set(f.guruId, list);
}
for (const p of [...SEC_PROFILES, ...INSIDER_PROFILES]) {
  const list = FILINGS_BY_GURU.get(p.id);
  if (list?.length) p.filings13d = list.sort((a, b) => Date.parse(b.filedDate) - Date.parse(a.filedDate));
}

/** 구루 컨센서스 — 가장 많이 겹친 종목 상위 10, 동일가중. */
function buildConsensus(): GuruProfile | null {
  const picks = [...GURU_DATA.consensus]
    .filter((c) => c.ticker)
    .sort((a, b) => b.buyerCount - a.buyerCount)
    .slice(0, 10);
  if (!picks.length) return null;
  const weight = 100 / picks.length;
  const holdings: GuruHolding[] = picks.map((c) => ({
    ticker: (c.ticker ?? '').toUpperCase(),
    issuer: c.issuer,
    weightPct: weight,
    valueUsd: c.buyers.reduce((s, b) => s + (Number(b.value) || 0), 0),
    shares: 0,
    change: 'unchanged',
    sharesDelta: 0,
    trend: [],
    estAvg: null,
    price: null,
    premiumPct: null,
  }));
  return {
    id: 'consensus',
    name: { en: 'Guru consensus', ko: '구루 컨센서스' },
    fund: 'Overlap Top 10',
    fundShort: 'Consensus',
    kind: 'CONSENSUS',
    note: {
      ko: '추적 구루들이 가장 많이 함께 담은 10종목을 동일가중으로 봅니다. 같은 종목이 서로 다른 이유(헤지·지수·잔여 보유)로 담겼을 수 있어 겹침 자체가 매수 신호는 아닙니다.',
      en: 'Ten names held by the largest number of tracked gurus, equal-weighted. Overlap alone is not a buy signal — a name can be held for hedging or legacy reasons.',
    },
    cik: '',
    reportDate: GURU_DATA.latestReportDate,
    filedAt: GURU_DATA.latestReportDate,
    holdings,
    holdingsTotal: picks.length,
    coveragePct: 100,
    positionCount: picks.length,
    totalValueUsd: holdings.reduce((s, h) => s + h.valueUsd, 0),
    totalValueLabel: usdLabel(holdings.reduce((s, h) => s + h.valueUsd, 0)),
    historySeries: [],
    return13f: null,
    members: picks.map((c) => ({
      ticker: (c.ticker ?? '').toUpperCase(),
      issuer: c.issuer,
      gurus: c.buyers.map((b) => b.guruId),
      weightPct: weight,
      note: `${c.buyerCount}`,
    })),
    // 합성 북도 실측 백테스트가 있다(scripts/backtest/guru_clones.py 의 `consensus`).
    bt: GURU_BACKTESTS.books.consensus,
    stale: false,
    warnings: [],
    rank: 0,
  };
}

/** 행동주의 13D — 최근 13D/13G 공시가 나온 종목 상위 10, 동일가중. */
function buildActivist(): GuruProfile | null {
  const byTicker = new Map<string, GuruEvent13D & { gurus: string[] }>();
  for (const f of GURU_DATA.fresh13d) {
    const ticker = (f.ticker ?? '').toUpperCase();
    if (!ticker) continue;
    const prev = byTicker.get(ticker);
    if (prev) {
      if (!prev.gurus.includes(f.guruId)) prev.gurus.push(f.guruId);
      continue;
    }
    byTicker.set(ticker, {
      form: f.form,
      rawForm: f.rawForm,
      filedDate: f.filedDate,
      eventDate: f.eventDate,
      issuer: f.issuer,
      ticker,
      cusip: f.cusip,
      percent: f.percent,
      shares: f.shares,
      accession: f.accession,
      gurus: [f.guruId],
    });
  }
  const picks = [...byTicker.values()]
    .sort((a, b) => Date.parse(b.filedDate) - Date.parse(a.filedDate))
    .slice(0, 10);
  if (!picks.length) return null;
  const weight = 100 / picks.length;
  const holdings: GuruHolding[] = picks.map((f) => ({
    ticker: f.ticker ?? '',
    issuer: f.issuer,
    weightPct: weight,
    valueUsd: 0,
    shares: f.shares ?? 0,
    change: 'new',
    sharesDelta: 0,
    trend: [],
    estAvg: null,
    price: null,
    premiumPct: null,
  }));
  return {
    id: 'activist',
    name: { en: 'Activist 13D filings', ko: '행동주의 13D 공시' },
    fund: 'Fresh SC 13D / 13G',
    fundShort: '13D',
    kind: 'ACTIVIST',
    note: {
      ko: '추적 구루가 최근 5% 이상 지분을 신고한 종목(SC 13D/13G)을 최신 공시 순으로 동일가중합니다. 13G 는 수동 보유 신고라 행동주의 의사가 없을 수 있습니다.',
      en: 'Names where a tracked guru filed a 5%+ stake (SC 13D/13G), equal-weighted by newest filing. A 13G is passive and may carry no activist intent.',
    },
    cik: '',
    reportDate: picks[0]?.filedDate ?? null,
    filedAt: picks[0]?.filedDate ?? null,
    holdings,
    holdingsTotal: picks.length,
    coveragePct: 100,
    positionCount: picks.length,
    totalValueUsd: 0,
    totalValueLabel: '—',
    historySeries: [],
    return13f: null,
    members: picks.map((f) => ({
      ticker: f.ticker ?? '',
      issuer: f.issuer,
      gurus: f.gurus,
      weightPct: weight,
      note: `${f.form} · ${f.filedDate}${f.percent ? ` · ${f.percent.toFixed(1)}%` : ''}`,
    })),
    // 합성 북도 실측 백테스트가 있다(scripts/backtest/guru_clones.py 의 `activist`).
    bt: GURU_BACKTESTS.books.activist,
    stale: false,
    warnings: [],
    rank: 0,
  };
}

/** 내부자 장내 매수 — Form 4 코드 P 를 모은 동일가중 북(매수가 없으면 목표가 없다 = 현금). */
function buildInsiderBuys(): GuruProfile | null {
  const byTicker = new Map<string, { people: Set<string>; lastDate: string; valueUsd: number }>();
  for (const g of FORM4_DATA.gurus) {
    const f = g.form4;
    if (!f?.ticker) continue;
    for (const t of f.transactions ?? []) {
      if (t.code !== 'P' || t.disposed) continue;
      const cur = byTicker.get(f.ticker) ?? { people: new Set<string>(), lastDate: t.date, valueUsd: 0 };
      cur.people.add(g.nameKo);
      if (Date.parse(t.date) > Date.parse(cur.lastDate)) cur.lastDate = t.date;
      cur.valueUsd += Number(t.value) || 0;
      byTicker.set(f.ticker, cur);
    }
  }
  const picks = [...byTicker.entries()].sort((a, b) => Date.parse(b[1].lastDate) - Date.parse(a[1].lastDate));
  if (!picks.length) return null;
  const weight = 100 / picks.length;
  const holdings: GuruHolding[] = picks.map(([ticker, v]) => ({
    ticker,
    issuer: ticker,
    weightPct: weight,
    valueUsd: v.valueUsd,
    shares: 0,
    change: 'new',
    sharesDelta: 0,
    trend: [],
    estAvg: null,
    price: null,
    premiumPct: null,
  }));
  return {
    id: 'insider',
    name: { en: 'Insider open-market buys', ko: '내부자 장내 매수' },
    fund: 'Form 4 code P',
    fundShort: 'Form 4',
    kind: 'INSIDER',
    note: {
      ko: '창업자·CEO 의 장내 매수(Form 4 코드 P)만 모아 동일가중합니다. 매도·스톡옵션 부여는 무시합니다. 최근 매수가 드물면 북이 작아지거나 현금으로 남습니다.',
      en: 'Open-market purchases (Form 4 code P) by founders and CEOs, equal-weighted. Sales and option grants are ignored; when purchases are rare the book shrinks or sits in cash.',
    },
    cik: '',
    reportDate: picks[0]?.[1].lastDate ?? null,
    filedAt: picks[0]?.[1].lastDate ?? null,
    holdings,
    holdingsTotal: picks.length,
    coveragePct: 100,
    positionCount: picks.length,
    totalValueUsd: picks.reduce((s, [, v]) => s + v.valueUsd, 0),
    totalValueLabel: usdLabel(picks.reduce((s, [, v]) => s + v.valueUsd, 0)),
    historySeries: [],
    return13f: null,
    insiderBook: picks.map(([ticker, v]) => ({
      ticker,
      people: [...v.people],
      lastDate: v.lastDate,
      valueUsd: v.valueUsd,
    })),
    // 합성 북도 실측 백테스트가 있다(scripts/backtest/guru_clones.py 의 `insider`).
    bt: GURU_BACKTESTS.books.insider,
    stale: false,
    warnings: [],
    rank: 0,
  };
}

const SYNTHETIC = [buildConsensus(), buildActivist(), buildInsiderBuys()].filter(
  (p): p is GuruProfile => !!p,
);

/** 화면·엔진이 쓰는 전체 목록 — 13F(금액순) → 합성(컨센서스·13D·내부자) → 개별 내부자. */
export const GURU_PROFILES: GuruProfile[] = [...SEC_PROFILES, ...SYNTHETIC, ...INSIDER_PROFILES];

export const GURU_IDS = GURU_PROFILES.map((p) => p.id);
export const DEFAULT_GURU_ID = 'buffett';

export function guruById(id: string): GuruProfile {
  return GURU_PROFILES.find((p) => p.id === id) ?? GURU_PROFILES[0];
}

/**
 * 투자 비중 선택지(%) — 내 전체 자금 중 몇 %를 이 구루 전략에 넣을지.
 * 나머지는 SGOV·GLD 같은 상품을 사지 않고 **순수 현금(USD)** 으로 둔다(2026-12-17 사용자 지시).
 */export const GURU_ALLOCATION_CHOICES = [25, 50, 75, 100] as const;
export const DEFAULT_GURU_ALLOCATION = 100;
export const GURU_ALLOCATION_MIN = 5;
export const GURU_ALLOCATION_MAX = 100;

/** 저장값·입력값을 5~100 정수(%)로 맞춘다. */
export function clampGuruAllocation(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_GURU_ALLOCATION;
  return Math.max(GURU_ALLOCATION_MIN, Math.min(GURU_ALLOCATION_MAX, Math.round(n)));
}

export interface GuruTarget {
  ticker: string;
  track: 'GURU_CLONE';
  /** 총자산 대비 목표 비중(0.0875 = 8.75%). 합 = 투자 비중(allocPct/100). */
  weight: number;
}

/** 현금성 상품 — 앱은 이걸 사지 않는다(현금은 현금으로 들고 있는다). GLD 는 금이라 그대로 둔다. */
const CASH_LIKE = new Set(['SGOV', 'BIL', 'SHV', 'SHY', 'USFR', 'TFLO', 'JPST', 'MINT']);

/** 실제로 따라가는 종목 — 13F 금액 순 상위 CLONE_TOP_N(현금성 상품 제외). */
export function cloneHoldings(profile: GuruProfile, topN = CLONE_TOP_N): GuruHolding[] {
  const usable = profile.holdings.filter((h) => !CASH_LIKE.has(h.ticker));
  const list = usable.length ? usable : profile.holdings;
  return list.slice(0, Math.max(1, topN));
}


/**
 * 목표 비중 — 상위 N종목을 그 안에서 100%로 재정규화한 뒤 투자 비중(allocPct%)을 곱한다.
 * 합은 allocPct/100 이고, 나머지 (1 − allocPct/100) 은 현금으로 남는다.
 * 종목이 없으면(매수 신호 0건) 빈 배열 → 북 전체가 현금이 된다.
 */
export function guruTargets(profile: GuruProfile, allocPct: number, topN = CLONE_TOP_N): GuruTarget[] {
  const top = cloneHoldings(profile, topN);
  // 비중이 반올림으로 0 이 된 아주 작은 줄은 목표에서 뺀다(사실상 0%).
  const weighted = top.filter((h) => h.weightPct > 0);
  const held = weighted.length ? weighted : top;
  const tot = weighted.reduce((s, h) => s + h.weightPct, 0);
  const ratio = clampGuruAllocation(allocPct) / 100;
  // 가중치가 없으면(합성 모드 등) 동일가중으로 본다.
  const denom = tot > 0 ? tot : held.length;
  if (!held.length || !(denom > 0)) return [];
  const merged = new Map<string, number>();
  for (const h of held) merged.set(h.ticker, (merged.get(h.ticker) ?? 0) + (tot > 0 ? h.weightPct : 1));
  const out: GuruTarget[] = [];
  for (const [ticker, w] of merged) {
    if (!(w > 0)) continue;
    out.push({ ticker, track: 'GURU_CLONE', weight: (w / denom) * ratio });
  }
  return out;
}

export function guruTargetWeightSum(profile: GuruProfile, allocPct: number): number {
  return guruTargets(profile, allocPct).reduce((s, t) => s + t.weight, 0);
}

/** 앱이 시세를 받아야 하는 티커 — 추종 상위 N종목(전체 보유를 다 받지 않는다). */
export function guruTickers(profile: GuruProfile, allocPct: number): string[] {
  return [...new Set(guruTargets(profile, allocPct).map((t) => t.ticker))];
}

/** 여러 구루의 티커 합집합 — 라이브러리 비교·검색용(상위 N만). */
export const ALL_GURU_TICKERS: string[] = [
  ...new Set(GURU_PROFILES.flatMap((p) => cloneHoldings(p).map((h) => h.ticker))),
].sort();

/** 클론 종목의 자산 분류 — 시세 폴백·모의 매수에 쓴다(GLD만 금). */
export function guruAssetClassOf(ticker: string): AssetClass {
  if (ticker === 'GLD') return 'GOLD';
  return 'EQUITY';
}

/** 섹터 — 앱 유니버스에 있는 종목이면 그 섹터, 아니면 GENERAL. */
export function guruSectorOf(ticker: string): string {
  return BY_TICKER[ticker]?.sector ?? 'GENERAL';
}

/** 검색 — 이름·펀드·티커·발행사. 대소문자 무시. */
export function searchGurus(query: string, kind: GuruKind | 'ALL'): GuruProfile[] {
  const q = query.trim().toLowerCase();
  return GURU_PROFILES.filter((p) => {
    if (kind !== 'ALL' && p.kind !== kind) return false;
    if (!q) return true;
    const hay = [
      p.name.en,
      p.name.ko,
      p.fund,
      p.fundShort,
      p.id,
      ...cloneHoldings(p).map((h) => h.ticker),
      ...cloneHoldings(p).map((h) => h.issuer),
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });
}

/** 비교표용 — 두 구루가 함께 담은 종목. */
export function overlapTickers(a: GuruProfile, b: GuruProfile): string[] {
  const set = new Set(a.holdings.map((h) => h.ticker));
  return b.holdings.map((h) => h.ticker).filter((t) => set.has(t));
}

/** 종목별 보유 구루 — "누가 이 종목을 들고 있나" 상세 화면용. */
export function holdersOf(ticker: string, limit = 6): { guruId: string; nameKo: string; fundShort: string; weightPct: number; valueUsd: number }[] {
  const t = ticker.toUpperCase();
  const row = GURU_DATA.overlap.find((o) => (o.ticker ?? '').toUpperCase() === t);
  if (!row) return [];
  return row.holders.slice(0, limit).map((h) => ({
    guruId: h.guruId,
    nameKo: h.nameKo,
    fundShort: h.fundShort,
    weightPct: (Number(h.weight) || 0) * 100,
    valueUsd: Number(h.value) || 0,
  }));
}

/** 13F 공시 간이 표기 — `$304.2B · 30종목 · 2026-09-30`. */
export function profileSummaryLine(p: GuruProfile): string {
  return `${p.totalValueLabel} · ${p.positionCount.toLocaleString('en-US')}${p.reportDate ? ` · ${p.reportDate}` : ''}`;
}
