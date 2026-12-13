/**
 * 정직한 백테스트 시뮬레이터 — 앱의 실제 엔진(GuruPickTripleEngine)을 그대로 돌린다.
 *
 * 앱과 같은 입력 변환(buildRecords·buildSnapshots와 같은 계산식)을 쓰고,
 * 아래 현실 조건을 켜고 끌 수 있다.
 *  · fill: 'sameClose' = 신호가 나온 그날 종가에 체결(원래 방식, 낙관적)
 *          'nextOpen'  = 오늘 종가로 판단하고 다음 거래일 시가에 체결(실전과 같음)
 *  · 수수료·슬리피지, 현금 이자(고정 3.5% 또는 그 시점 미국 단기국채 금리)
 *  · 팬데믹 시계: 'app' = 앱 공식(2020-03-11 고정, 미래 정보) / 'pointInTime' = 그때까지 알려진 마지막 팬데믹
 *  · 세금: 해외주식 양도차익 연 250만 원 공제 후 22%, 다음 해 5월 납부
 *
 * 네트워크·파일 접근 없음(순수 함수). 데이터는 run.ts 가 넣는다.
 */
import {
  GuruPickTripleEngine,
  computeMarketRegime,
  defaultStrategyConfig,
  type AssetClass,
  type EngineEvent,
  type MarketSnapshot,
  type RawMarketRecord,
} from '../../src/engine/tripleEngine';
import { computeIndicators } from '../../src/lib/quotes';
import { isActionable } from '../../src/lib/strategy';

import type { Bars } from '../../src/engine/bars';
export type { Bars };

export interface Seed {
  ticker: string;
  sector: string;
  assetClass: AssetClass;
  marketCap: number;
  avgDailyDollarVol: number;
  revenueGrowthYoy: number;
  earningsGrowthYoy: number;
  cashRunwayYears: number;
  coreMoatIntact: boolean;
  isCoreAnchor: boolean;
}

export interface MarketHistory {
  bars: Record<string, Bars>;
  spx: Bars;
  vix: Bars;
  spy: Bars;
  irx?: Bars; // 13주 국채 금리(%) — 현금 이자
  fx?: Bars; // USD/KRW — 세금 계산
}

export interface SimOptions {
  start: string;
  end?: string;
  capital: number;
  fill: 'sameClose' | 'nextOpen';
  commissionPct: number; // 한 번 거래할 때(매수·매도 각각)
  slippagePct: number;
  cashRate: 'fixed' | 'tbill';
  pandemicClock: 'app' | 'pointInTime';
  tax: boolean;
  taxRate: number;
  taxAllowanceKrw: number;
  fxFallback: number;
  minHistory: number; // 지표 계산에 필요한 최소 거래일 수
}

export const DEFAULT_OPTIONS: SimOptions = {
  start: '2015-01-02',
  capital: 100_000,
  fill: 'nextOpen',
  commissionPct: 0.0025,
  slippagePct: 0.0005,
  cashRate: 'tbill',
  pandemicClock: 'pointInTime',
  tax: true,
  taxRate: 0.22,
  taxAllowanceKrw: 2_500_000,
  fxFallback: 1300,
  minHistory: 253,
};

export interface SimResult {
  dates: string[];
  nav: number[];
  rf: number[]; // 일별 무위험 수익률
  trades: number;
  commissionPaid: number;
  taxPaid: number;
  finalPreTax: number;
  finalAfterTax: number; // 마지막 날 전부 팔았다고 보고 남은 세금까지 뺀 값
  investedAvg: number; // 주식에 들어가 있던 평균 비중(0~1)
  byTrack: Record<string, { buys: number; sells: number; pnl: number; tickers: string[] }>;
}

const PANDEMICS = ['2009-06-11', '2020-03-11']; // WHO 팬데믹 선언일

function yearsBetween(a: string, b: string) {
  return (Date.parse(b) - Date.parse(a)) / (365.25 * 24 * 3600 * 1000);
}

export function pandemicYears(date: string, clock: SimOptions['pandemicClock']): number {
  if (clock === 'app') return yearsBetween('2020-03-11', date); // 앱 공식 그대로(2020 이전엔 음수)
  const known = PANDEMICS.filter((p) => p <= date);
  return yearsBetween(known[known.length - 1] ?? '1968-07-01', date);
}

/** 날짜 → 막대 위치. 그날 거래가 없으면 -1. */
function indexer(b: Bars) {
  const m = new Map<string, number>();
  b.dates.forEach((d, i) => m.set(d, i));
  return (d: string) => m.get(d) ?? -1;
}

function lastOnOrBefore(b: Bars | undefined, idx: (d: string) => number, d: string, cache: { i: number }) {
  if (!b) return undefined;
  const i = idx(d);
  if (i >= 0) cache.i = i;
  return cache.i >= 0 ? b.close[cache.i] : undefined;
}

function indicatorsAt(b: Bars, i: number) {
  const from = Math.max(0, i - 259);
  return computeIndicators(b.close.slice(from, i + 1), b.high.slice(from, i + 1), b.low.slice(from, i + 1), b.close[i]);
}

function quarterLabel(d: string) {
  const [y, m] = d.split('-').map(Number);
  return `${y}-Q${Math.floor((m - 1) / 3) + 1}`;
}

export function simulate(h: MarketHistory, seeds: Seed[], opt: SimOptions): SimResult {
  const cfg = { ...defaultStrategyConfig(opt.capital), performanceFeeRate: 0 };
  const book = new GuruPickTripleEngine(cfg);

  const spxIdx = indexer(h.spx);
  const vixIdx = indexer(h.vix);
  const irxIdx = h.irx ? indexer(h.irx) : null;
  const fxIdx = h.fx ? indexer(h.fx) : null;
  const tIdx: Record<string, (d: string) => number> = {};
  for (const s of seeds) if (h.bars[s.ticker]) tIdx[s.ticker] = indexer(h.bars[s.ticker]);

  const days = h.spx.dates.filter((d) => d >= opt.start && (!opt.end || d <= opt.end));
  const vixC = { i: -1 };
  const irxC = { i: -1 };
  const fxC = { i: -1 };

  const out: SimResult = { dates: [], nav: [], rf: [], trades: 0, commissionPaid: 0, taxPaid: 0, finalPreTax: 0, finalAfterTax: 0, investedAvg: 0, byTrack: {} };
  let investedSum = 0;
  const tr = (t: string) => (out.byTrack[t] ??= { buys: 0, sells: 0, pnl: 0, tickers: [] });
  let pending: EngineEvent[] = [];
  const gainsKrwByYear: Record<number, number> = {};
  const taxDue: Record<number, boolean> = {};
  let fx = opt.fxFallback;

  const taxFor = (gainKrw: number) => Math.max(0, gainKrw - opt.taxAllowanceKrw) * opt.taxRate;

  for (const d of days) {
    const si = spxIdx(d);
    if (si < opt.minHistory - 1) continue;
    const year = Number(d.slice(0, 4));
    fx = lastOnOrBefore(h.fx, fxIdx ?? (() => -1), d, fxC) ?? fx;
    const irx = lastOnOrBefore(h.irx, irxIdx ?? (() => -1), d, irxC);
    if (opt.cashRate === 'tbill' && irx !== undefined) cfg.cashMmfAnnualRate = Math.max(0, irx) / 100;
    const rfDaily = (irx !== undefined ? Math.max(0, irx) / 100 : cfg.cashMmfAnnualRate) / 252;

    // 1) 어제 신호를 오늘 시가에 집행(매도 먼저)
    if (opt.fill === 'nextOpen' && pending.length) {
      const isBuyAction = (a: string) => a.startsWith('BUY_') || a.startsWith('ACCUMULATE_') || a.startsWith('SEED_');
      const sells = pending.filter((e) => !isBuyAction(e.action));
      const buys = pending.filter((e) => isBuyAction(e.action));
      const openPrices: Record<string, number> = {};
      for (const s of seeds) {
        const i = tIdx[s.ticker]?.(d) ?? -1;
        if (i >= 0) openPrices[s.ticker] = h.bars[s.ticker].open[i];
      }
      for (const e of [...sells, ...buys]) {
        const open = openPrices[e.ticker];
        if (!open || open <= 0) continue; // 그날 거래 없음 → 신호 버림
        const isBuy = buys.includes(e);
        const px = open * (isBuy ? 1 + opt.slippagePct : 1 - opt.slippagePct);
        const matched = isBuy ? [] : book.positions.filter((p) => p.ticker === e.ticker && p.track === e.track);
        const basisAll = matched.reduce((a, p) => a + p.shares * p.entryPrice, 0);
        const valueAll = matched.reduce((a, p) => a + p.shares * px, 0);
        const r = book.applySignal(e, px, openPrices);
        if (!r.applied) continue;
        const basis = valueAll > 0 ? basisAll * Math.min(1, r.amount / valueAll) : 0; // 절반 익절이면 원가도 절반
        // applySignal 은 보유 시작일을 '지금 시계'로 적는다 → 백테스트에서는 체결일로 고친다(버핏식 1년 보유 판정용)
        if (isBuy) for (const p of book.positions) if (p.ticker === e.ticker && p.track === e.track && (!p.openedAt || p.openedAt.slice(0, 10) > d)) p.openedAt = `${d}T14:30:00.000Z`;
        const fee = r.amount * opt.commissionPct;
        book.cash -= fee;
        out.commissionPaid += fee;
        out.trades += 1;
        const k = tr(String(e.track));
        if (isBuy) {
          k.buys += 1;
          if (!k.tickers.includes(e.ticker)) k.tickers.push(e.ticker);
        } else {
          k.sells += 1;
          k.pnl += r.amount - fee - basis;
          gainsKrwByYear[year] = (gainsKrwByYear[year] ?? 0) + (r.amount - fee - basis) * fx;
        }
      }
      pending = [];
    }

    // 2) 지난해 양도세는 5월 첫 거래일에 낸다
    if (opt.tax && Number(d.slice(5, 7)) >= 5 && !taxDue[year - 1] && gainsKrwByYear[year - 1] !== undefined) {
      const t = taxFor(gainsKrwByYear[year - 1]) / fx;
      book.cash -= t;
      out.taxPaid += t;
      taxDue[year - 1] = true;
    }

    // 3) 오늘 종가 기준 입력 만들기(앱 buildRecords/buildSnapshots 와 같은 계산)
    const spxInd = indicatorsAt(h.spx, si);
    const vix = lastOnOrBefore(h.vix, vixIdx, d, vixC) ?? 20;
    const regime = computeMarketRegime(h.spx.close[si], spxInd.ma200, vix);
    const records: RawMarketRecord[] = [];
    const qmap: Record<string, ReturnType<typeof indicatorsAt> & { price: number }> = {};
    for (const s of seeds) {
      const b = h.bars[s.ticker];
      const i = tIdx[s.ticker]?.(d) ?? -1;
      if (!b || i < opt.minHistory - 1) continue; // 아직 상장 전이거나 이력 부족 → 그날은 없는 종목
      const q = { ...indicatorsAt(b, i), price: b.close[i] };
      qmap[s.ticker] = q;
      records.push({
        ticker: s.ticker,
        assetClass: s.assetClass,
        sector: s.sector,
        marketCap: s.marketCap,
        avgDailyDollarVol: s.avgDailyDollarVol,
        relStrength1m: q.ret1m - spxInd.ret1m,
        relStrength3m: q.ret3m - spxInd.ret3m,
        relStrength6m: q.ret6m - spxInd.ret6m,
        relStrength12m: q.ret12m - spxInd.ret12m,
        revenueGrowthYoy: s.revenueGrowthYoy,
        earningsGrowthYoy: s.earningsGrowthYoy,
        cashRunwayYears: s.cashRunwayYears,
        coreMoatIntact: s.coreMoatIntact,
        isStructurallyBroken: false,
        isCoreAnchor: s.isCoreAnchor,
      });
    }
    book.refreshFromRawRecords(records);
    const cands = new Map(book.scorer.selectTopCandidates(records).map((c) => [c.ticker, c]));
    const years = pandemicYears(d, opt.pandemicClock);
    const snaps: MarketSnapshot[] = records.map((r) => {
      const s = seeds.find((x) => x.ticker === r.ticker)!;
      const q = qmap[r.ticker];
      const cand = cands.get(r.ticker);
      return {
        ticker: r.ticker,
        assetClass: r.assetClass,
        sector: r.sector,
        price: q.price,
        prevHigh: q.prevHigh,
        recentLow: q.recentLow,
        ma20: q.ma20,
        // 버핏식 매도 판정용(앱 buildSnapshots 와 같음)
        ma200: q.ma200,
        return12m: q.ret12m,
        rsi14: q.rsi14,
        peakPrice1y: q.peak1y,
        fairValue: q.ma200 * 1.08,
        qualityScore: cand?.isStructurallyBroken ? 0 : cand?.qualityScore ?? (s.coreMoatIntact ? 60 : 45),
        cashRunwayYears: s.cashRunwayYears,
        coreMoatIntact: s.coreMoatIntact,
        isStructurallyBroken: false,
        yearsSinceLastPandemic: years,
        narrativeHypeSpike: q.rsi14 >= 75 && q.price >= q.peak1y * 0.97,
        marketOverheat: regime.overheat,
      };
    });

    // 4) 신호 계산
    if (opt.fill === 'sameClose') {
      const res = book.step(snaps, year, quarterLabel(d), false, undefined, { accrueInterest: true, now: new Date(`${d}T20:00:00Z`) });
      out.trades += res.events.filter(isActionable).length;
    } else {
      book.accrueCashMmfInterest();
      const sandbox = book.clone();
      pending = sandbox.step(snaps, year, quarterLabel(d), false, undefined, { accrueInterest: false, now: new Date(`${d}T20:00:00Z`) }).events.filter(isActionable);
    }

    const closes: Record<string, number> = {};
    for (const t in qmap) closes[t] = qmap[t].price;
    out.dates.push(d);
    const navToday = book.portfolioValue(closes);
    out.nav.push(navToday);
    investedSum += navToday > 0 ? 1 - Math.max(0, book.cash) / navToday : 0;
    out.rf.push(rfDaily);
  }

  // 마지막 날 전부 판다고 보고 남은 세금을 뺀다(보유 전략과 공정 비교)
  const last = out.nav[out.nav.length - 1] ?? opt.capital;
  out.finalPreTax = last;
  let owed = 0;
  if (opt.tax && out.dates.length) {
    const endYear = Number(out.dates[out.dates.length - 1].slice(0, 4));
    const lastPrices: Record<string, number> = {};
    for (const s of seeds) {
      const b = h.bars[s.ticker];
      const i = b ? (tIdx[s.ticker]?.(out.dates[out.dates.length - 1]) ?? -1) : -1;
      if (i >= 0) lastPrices[s.ticker] = b.close[i];
    }
    const unreal = book.positions.reduce((a, p) => a + p.shares * ((lastPrices[p.ticker] ?? p.entryPrice) - p.entryPrice), 0);
    gainsKrwByYear[endYear] = (gainsKrwByYear[endYear] ?? 0) + unreal * fx;
    for (const y of Object.keys(gainsKrwByYear).map(Number)) if (!taxDue[y]) owed += taxFor(gainsKrwByYear[y]) / fx;
  }
  out.finalAfterTax = last - owed;
  out.investedAvg = out.nav.length ? investedSum / out.nav.length : 0;
  // 끝까지 들고 있는 포지션(평가손익)
  for (const p of book.positions) {
    const b = h.bars[p.ticker];
    const i = b ? (tIdx[p.ticker]?.(out.dates[out.dates.length - 1]) ?? -1) : -1;
    const k = tr(`${p.track}(보유중)`);
    k.pnl += p.shares * ((i >= 0 ? b.close[i] : p.entryPrice) - p.entryPrice);
    if (!k.tickers.includes(p.ticker)) k.tickers.push(p.ticker);
  }
  return out;
}

/** S&P500 ETF(SPY) 사서 그냥 보유. 첫날 시가 매수, 수수료 한 번, 세금은 마지막에 판다고 보고 한 번. */
export function buyAndHold(h: MarketHistory, opt: SimOptions): SimResult {
  const idx = indexer(h.spy);
  const irxIdx = h.irx ? indexer(h.irx) : null;
  const fxIdx = h.fx ? indexer(h.fx) : null;
  const days = h.spx.dates.filter((d) => d >= opt.start && (!opt.end || d <= opt.end) && h.spx.dates.indexOf(d) >= opt.minHistory - 1);
  const out: SimResult = { dates: [], nav: [], rf: [], trades: 1, commissionPaid: 0, taxPaid: 0, finalPreTax: 0, finalAfterTax: 0, investedAvg: 1, byTrack: {} };
  let shares = 0;
  let basis = 0;
  const irxC = { i: -1 };
  const fxC = { i: -1 };
  let fx = opt.fxFallback;
  for (const d of days) {
    const i = idx(d);
    if (i < 0) continue;
    const irx = lastOnOrBefore(h.irx, irxIdx ?? (() => -1), d, irxC);
    fx = lastOnOrBefore(h.fx, fxIdx ?? (() => -1), d, fxC) ?? fx;
    if (!shares) {
      const fee = opt.capital * opt.commissionPct;
      basis = opt.capital - fee;
      shares = basis / (h.spy.open[i] * (1 + opt.slippagePct));
      out.commissionPaid = fee;
    }
    out.dates.push(d);
    out.nav.push(shares * h.spy.close[i]);
    out.rf.push((irx !== undefined ? Math.max(0, irx) / 100 : 0.035) / 252);
  }
  const last = out.nav[out.nav.length - 1] ?? opt.capital;
  out.finalPreTax = last;
  const sellFee = last * opt.commissionPct;
  const tax = opt.tax ? Math.max(0, (last - sellFee - basis) * fx - opt.taxAllowanceKrw) * opt.taxRate / fx : 0;
  out.finalAfterTax = last - sellFee - tax;
  return out;
}

// ----------------------------------------------------------------------------
// 성과 지표
// ----------------------------------------------------------------------------
export interface Metrics {
  cagrPct: number;
  cagrAfterTaxPct: number;
  mddPct: number;
  sharpe: number;
  years: number;
  yearly: Record<number, number>;
}

export function metrics(r: SimResult, capital: number): Metrics {
  const n = r.nav.length;
  if (n < 2) return { cagrPct: 0, cagrAfterTaxPct: 0, mddPct: 0, sharpe: 0, years: 0, yearly: {} };
  const years = yearsBetween(r.dates[0], r.dates[n - 1]) || 1 / 252;
  const cagr = (v: number) => (Math.pow(Math.max(v, 1e-9) / capital, 1 / years) - 1) * 100;
  let peak = -Infinity;
  let mdd = 0;
  const ex: number[] = [];
  for (let i = 0; i < n; i++) {
    peak = Math.max(peak, r.nav[i]);
    mdd = Math.min(mdd, r.nav[i] / peak - 1);
    if (i > 0) ex.push(r.nav[i] / r.nav[i - 1] - 1 - r.rf[i]);
  }
  const mean = ex.reduce((a, b) => a + b, 0) / ex.length;
  const sd = Math.sqrt(ex.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, ex.length - 1));
  const yearly: Record<number, number> = {};
  let prev = capital;
  for (let i = 0; i < n; i++) {
    const y = Number(r.dates[i].slice(0, 4));
    const isLastOfYear = i === n - 1 || Number(r.dates[i + 1].slice(0, 4)) !== y;
    if (isLastOfYear) {
      yearly[y] = (r.nav[i] / prev - 1) * 100;
      prev = r.nav[i];
    }
  }
  return {
    cagrPct: cagr(r.finalPreTax),
    cagrAfterTaxPct: cagr(r.finalAfterTax),
    mddPct: mdd * 100,
    sharpe: sd > 0 ? (mean / sd) * Math.sqrt(252) : 0,
    years,
    yearly,
  };
}
