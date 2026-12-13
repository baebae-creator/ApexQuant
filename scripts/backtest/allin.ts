/**
 * 올빵 전략 백테스트 — 판단은 src/engine/allIn.ts(앱 자동매매와 같은 코드),
 * 여기서는 체결(다음 거래일 시가)·수수료·슬리피지·양도세만 처리한다.
 */
import { ALLIN_RULES, decideAllIn, emptyMemory, type AllInHolding, type AllInOrder, type AllInRules, type Sleeve } from '../../src/engine/allIn';
import type { Quarter } from '../../src/engine/fundamentals';
import type { Bars } from './sim';

export interface AllInData {
  spx: Bars; // 거래일 달력
  spy: Bars;
  stocks: Record<string, Bars>;
  fundamentals: Record<string, Quarter[]>;
  btc?: Bars;
  xrp?: Bars;
  vaccines: Record<string, Bars>;
  fx?: Bars;
}

export interface AllInOptions extends AllInRules {
  start: string;
  end?: string;
  capital: number;
  stockFee: number;
  stockSlip: number;
  cryptoFee: number;
  cryptoSlip: number;
  taxRate: number;
  taxAllowanceKrw: number;
  fxFallback: number;
}

export const ALLIN_DEFAULTS: AllInOptions = {
  ...ALLIN_RULES,
  start: '2015-01-02',
  capital: 100_000,
  stockFee: 0.0025,
  stockSlip: 0.0005,
  cryptoFee: 0.0005,
  cryptoSlip: 0.001,
  taxRate: 0.22,
  taxAllowanceKrw: 2_500_000,
  fxFallback: 1300,
};

export interface SleeveStat {
  buys: number;
  sells: number;
  realized: number;
  open: number;
  tickers: string[];
}

export interface AllInResult {
  dates: string[];
  nav: number[];
  finalPreTax: number;
  finalAfterTax: number;
  taxPaid: number;
  fees: number;
  sleeves: Record<Sleeve, SleeveStat>;
  oriChecks: { passed: number; blockedByFundamentals: number; noData: number; examples: string[] };
  log: string[];
}

function indexer(b?: Bars) {
  const m = new Map<string, number>();
  b?.dates.forEach((d, i) => m.set(d, i));
  return (d: string) => m.get(d) ?? -1;
}

function lastIdx(b: Bars | undefined, d: string, hint: { i: number }) {
  if (!b) return -1;
  while (hint.i + 1 < b.dates.length && b.dates[hint.i + 1] <= d) hint.i++;
  return hint.i >= 0 && b.dates[hint.i] <= d ? hint.i : -1;
}

const sliceTo = (b: Bars, i: number): Bars => {
  const from = Math.max(0, i - 260);
  return { dates: b.dates.slice(from, i + 1), open: b.open.slice(from, i + 1), high: b.high.slice(from, i + 1), low: b.low.slice(from, i + 1), close: b.close.slice(from, i + 1) };
};

export function simulateAllIn(data: AllInData, opt: AllInOptions = ALLIN_DEFAULTS): AllInResult {
  const days = data.spx.dates.filter((d) => d >= opt.start && (!opt.end || d <= opt.end));
  const idx: Record<string, (d: string) => number> = { [opt.parkTicker]: indexer(data.spy) };
  const bars: Record<string, Bars> = { [opt.parkTicker]: data.spy, ...data.stocks, ...data.vaccines };
  for (const t in data.stocks) idx[t] = indexer(data.stocks[t]);
  for (const t in data.vaccines) idx[t] = indexer(data.vaccines[t]);
  const btcHint = { i: -1 };
  const xrpHint = { i: -1 };
  const fxHint = { i: -1 };
  const isBtc = (t: string) => t === 'BTC' || t === 'XRP'; // 코인(수수료·세금 기준)

  const priceAt = (t: string, d: string, f: 'open' | 'close' | 'high') => {
    if (t === 'BTC' || t === 'XRP') {
      const b = t === 'BTC' ? data.btc : data.xrp;
      const i = lastIdx(b, d, t === 'BTC' ? btcHint : xrpHint);
      return i >= 0 ? b![f][i] : undefined;
    }
    const i = idx[t]?.(d) ?? -1;
    return i >= 0 ? bars[t][f][i] : undefined;
  };

  const sleeves = Object.fromEntries((['PARK', 'DIP', 'BTC', 'XRP', 'PANDEMIC'] as Sleeve[]).map((s) => [s, { buys: 0, sells: 0, realized: 0, open: 0, tickers: [] as string[] }])) as Record<Sleeve, SleeveStat>;
  const res: AllInResult = { dates: [], nav: [], finalPreTax: 0, finalAfterTax: 0, taxPaid: 0, fees: 0, sleeves, oriChecks: { passed: 0, blockedByFundamentals: 0, noData: 0, examples: [] }, log: [] };

  let cash = 0;
  let holdings: AllInHolding[] = [];
  let memory = emptyMemory();
  let pending: AllInOrder[] = [];
  const gainsKrw: Record<number, number> = {};
  const taxPaidFor = new Set<number>();
  let fx = opt.fxFallback;

  const find = (s: Sleeve, t: string) => holdings.find((h) => h.sleeve === s && h.ticker === t);
  const park = () => find('PARK', opt.parkTicker);
  const parkValue = (d: string) => (park()?.shares ?? 0) * (priceAt(opt.parkTicker, d, 'open') ?? 0);
  const navAt = (d: string, f: 'open' | 'close') => cash + holdings.reduce((a, h) => a + h.shares * (priceAt(h.ticker, d, f) ?? h.cost / Math.max(h.shares, 1e-12)), 0);

  const sell = (h: AllInHolding, d: string, frac = 1, why = '') => {
    const px0 = priceAt(h.ticker, d, 'open');
    if (!px0) return;
    const c = isBtc(h.ticker);
    const gross = h.shares * frac * px0 * (1 - (c ? opt.cryptoSlip : opt.stockSlip));
    const fee = gross * (c ? opt.cryptoFee : opt.stockFee);
    const basis = h.cost * frac;
    const gain = gross - fee - basis;
    cash += gross - fee;
    res.fees += fee;
    if (!c) gainsKrw[Number(d.slice(0, 4))] = (gainsKrw[Number(d.slice(0, 4))] ?? 0) + gain * fx; // 코인은 2027년 전 비과세
    h.shares -= h.shares * frac;
    h.cost -= basis;
    if (h.sleeve !== 'PARK') {
      sleeves[h.sleeve].sells += 1;
      sleeves[h.sleeve].realized += gain;
      res.log.push(`${d} 매도 ${h.ticker} ${why} 손익 $${Math.round(gain).toLocaleString()}`);
    }
    if (h.shares <= 1e-9) holdings = holdings.filter((x) => x !== h);
  };

  const buy = (t: string, sleeve: Sleeve, amount: number, d: string, why = '') => {
    const px0 = priceAt(t, d, 'open');
    if (!px0 || amount <= 1) return;
    if (sleeve !== 'PARK' && cash < amount) {
      const p = park();
      if (p) sell(p, d, Math.min(1, (amount - cash) / Math.max(1, parkValue(d) * (1 - opt.stockFee - opt.stockSlip))));
    }
    const spend = Math.min(amount, cash);
    if (spend <= 1) return;
    const c = isBtc(t);
    const fee = spend * (c ? opt.cryptoFee : opt.stockFee);
    const px = px0 * (1 + (c ? opt.cryptoSlip : opt.stockSlip));
    let h = find(sleeve, t);
    if (!h) {
      h = { ticker: t, sleeve, shares: 0, cost: 0, tranches: 0 };
      holdings.push(h);
    }
    h.shares += (spend - fee) / px;
    h.cost += spend;
    h.tranches += 1;
    cash -= spend;
    res.fees += fee;
    if (sleeve !== 'PARK') {
      sleeves[sleeve].buys += 1;
      if (!sleeves[sleeve].tickers.includes(t)) sleeves[sleeve].tickers.push(t);
      res.log.push(`${d} 매수 ${t} ${why} $${Math.round(spend).toLocaleString()}`);
    }
  };

  const taxFor = (gKrw: number) => Math.max(0, gKrw - opt.taxAllowanceKrw) * opt.taxRate;

  // 비트코인 최고가는 시작 전 이력까지 반영(그때도 알 수 있던 값).
  // Yahoo BTC-USD 는 2014-09-17 부터라, 그 전 최고가(2013-12 약 $1,150)를 넣어 둔다.
  if (data.btc && opt.start >= '2013-12-05') memory.btcAth = 1150;
  if (data.btc) {
    for (let i = 0; i < data.btc.dates.length && data.btc.dates[i] < opt.start; i++) memory.btcAth = Math.max(memory.btcAth, data.btc.high[i]);
  }

  for (let n = 0; n < days.length; n++) {
    const d = days[n];
    const year = Number(d.slice(0, 4));
    const fi = lastIdx(data.fx, d, fxHint);
    if (fi >= 0) fx = data.fx!.close[fi];

    if (n === 0) {
      cash = opt.capital;
      buy(opt.parkTicker, 'PARK', cash, d);
    }

    // 어제 정한 주문을 오늘 시가에 집행(매도 먼저)
    for (const o of pending.filter((x) => x.side === 'SELL')) {
      const h = find(o.sleeve, o.ticker);
      if (h) sell(h, d, 1, o.reason);
    }
    const parkAtOpen = parkValue(d);
    for (const o of pending.filter((x) => x.side === 'BUY')) {
      buy(o.ticker, o.sleeve, o.allPark ? (parkAtOpen * (1 - opt.stockFee)) / (o.split ?? 1) : o.amount ?? 0, d, o.reason);
    }
    pending = [];

    // 지난해 미국주식 양도세(5월)
    if (Number(d.slice(5, 7)) >= 5 && gainsKrw[year - 1] !== undefined && !taxPaidFor.has(year - 1)) {
      const t = taxFor(gainsKrw[year - 1]) / fx;
      const p = park();
      if (cash < t && p) sell(p, d, Math.min(1, (t - cash) / Math.max(1, parkValue(d))));
      cash -= t;
      res.taxPaid += t;
      taxPaidFor.add(year - 1);
    }

    // 남은 현금은 SPY 로
    if (cash > 50) buy(opt.parkTicker, 'PARK', cash, d);

    // 오늘 종가로 내일 주문 결정(앱과 같은 판단 코드)
    const prices: Record<string, number> = {};
    for (const h of holdings) {
      const p = priceAt(h.ticker, d, 'close');
      if (p) prices[h.ticker] = p;
    }
    const nav = navAt(d, 'close');
    const stocks = Object.keys(data.stocks)
      .map((t) => ({ t, i: idx[t](d) }))
      .filter((x) => x.i >= 251)
      .map((x) => ({ ticker: x.t, bars: sliceTo(data.stocks[x.t], x.i), quarters: data.fundamentals[x.t] }));
    const bi = lastIdx(data.btc, d, btcHint);
    const decision = decideAllIn(holdings, memory, {
      date: d,
      nav,
      prices,
      stocks,
      btc: bi >= 0 ? { close: data.btc!.close[bi], high: data.btc!.high[bi] } : undefined,
      xrpAvailable: !!data.xrp && data.xrp.dates[0] <= d,
      vaccines: Object.keys(data.vaccines).filter((t) => idx[t](d) >= 0),
    }, opt);
    memory = decision.memory;
    pending = decision.orders;
    res.oriChecks.passed += decision.checks.passed;
    res.oriChecks.blockedByFundamentals += decision.checks.blocked;
    res.oriChecks.noData += decision.checks.noData;
    for (const note of decision.checks.notes) if (res.oriChecks.examples.length < 30) res.oriChecks.examples.push(note);

    res.dates.push(d);
    res.nav.push(nav);
  }

  const lastD = res.dates[res.dates.length - 1];
  const endYear = Number(lastD?.slice(0, 4));
  let unrealUs = 0;
  for (const h of holdings) {
    const v = h.shares * (priceAt(h.ticker, lastD, 'close') ?? 0);
    if (h.sleeve !== 'PARK') sleeves[h.sleeve].open += v - h.cost;
    if (!isBtc(h.ticker)) unrealUs += v - h.cost;
  }
  gainsKrw[endYear] = (gainsKrw[endYear] ?? 0) + unrealUs * fx;
  let owed = 0;
  for (const y of Object.keys(gainsKrw).map(Number)) if (!taxPaidFor.has(y)) owed += taxFor(gainsKrw[y]) / fx;
  res.finalPreTax = res.nav[res.nav.length - 1] ?? opt.capital;
  res.finalAfterTax = res.finalPreTax - owed;
  return res;
}

/** 연도별 수익률(%) — 앱 화면용 */
export function yearlyReturns(r: AllInResult, capital: number): Record<number, number> {
  const out: Record<number, number> = {};
  let prev = capital;
  for (let i = 0; i < r.dates.length; i++) {
    const y = Number(r.dates[i].slice(0, 4));
    if (i === r.dates.length - 1 || Number(r.dates[i + 1].slice(0, 4)) !== y) {
      out[y] = (r.nav[i] / prev - 1) * 100;
      prev = r.nav[i];
    }
  }
  return out;
}
