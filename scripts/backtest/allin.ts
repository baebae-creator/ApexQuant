/**
 * 올빵(현금 0) 전략 백테스트 — 사용자 규칙(2026-12-13).
 *
 *  · 쉬는 돈은 전부 SPY. 사야 할 때 SPY 를 팔아 산다.
 *  · 주식 매집(자금 80%): 과잉하락 지수 통과 + 1년 고점 대비 -50/-60/-70% 에서 3번 매집,
 *    한 종목 최대 자금의 25%. 평균가의 5배(+400%)면 전부 매도 → 다시 50% 떨어질 때까지 대기.
 *  · 코인(자금 20%): 하락한 해가 끝난 1월에 비트코인 한 번에 매수 → 반감기에 매도
 *    (리플: 반감기 해 12월 매수 → 4배 매도 규칙은 includeXrp 로만 켠다. 기본은 제외)
 *  · 팬데믹: WHO 선언 다음 날 SPY 에 쉬던 돈 전부를 백신 바스켓에 균등 매수 → +1000% 면 매도.
 *
 * 판단은 그날 종가, 체결은 다음 거래일 시가. 수수료·슬리피지·양도세 반영.
 */
import type { Bars } from './sim';
import { ttmAt, type Quarter } from './fundamentals';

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

export interface AllInOptions {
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
  // 주식 매집
  dipLevels: number[];
  perTickerMax: number;
  takeProfitMult: number;
  rearmDrop: number;
  oriMin: number; // 과잉하락 지수 최소(%p)
  requireFundamentals: boolean;
  // 코인
  cryptoShare: number;
  downYears: number[];
  halvings: string[];
  xrpTargetMult: number;
  includeXrp: boolean;
  // 팬데믹
  pandemics: string[];
  vaccineTargetMult: number;
}

export const ALLIN_DEFAULTS: AllInOptions = {
  start: '2015-01-02',
  capital: 100_000,
  stockFee: 0.0025,
  stockSlip: 0.0005,
  cryptoFee: 0.0005,
  cryptoSlip: 0.001,
  taxRate: 0.22,
  taxAllowanceKrw: 2_500_000,
  fxFallback: 1300,
  dipLevels: [0.5, 0.6, 0.7],
  perTickerMax: 0.25,
  takeProfitMult: 5,
  rearmDrop: 0.5,
  oriMin: 50,
  requireFundamentals: true,
  cryptoShare: 0.2,
  downYears: [2014, 2018, 2022, 2026],
  halvings: ['2016-07-09', '2020-05-11', '2024-04-20', '2028-04-15'],
  xrpTargetMult: 4,
  includeXrp: false, // 2026-12-13 사용자 결정: 리플 제외(두 번 다 4배 미달, 손실)
  pandemics: ['2020-03-11'],
  vaccineTargetMult: 11,
};

type Sleeve = 'PARK' | 'DIP' | 'BTC' | 'XRP' | 'PANDEMIC';
interface Holding {
  ticker: string;
  sleeve: Sleeve;
  shares: number;
  cost: number; // 수수료 포함 매수 원가 합계
  tranches: number;
}
interface Order {
  side: 'buy' | 'sell';
  ticker: string;
  sleeve: Sleeve;
  amount?: number; // 매수 금액(USD). 'ALL_PARK' 면 SPY 에 쉬던 돈 전부
  allPark?: boolean;
  split?: number; // allPark 를 몇 종목에 나누는지
  reason: string;
}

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

/** d 이하 마지막 막대(코인처럼 매일 거래하는 자산, 휴장일 보정용) */
function lastIdx(b: Bars | undefined, d: string, hint: { i: number }) {
  if (!b) return -1;
  while (hint.i + 1 < b.dates.length && b.dates[hint.i + 1] <= d) hint.i++;
  return hint.i >= 0 && b.dates[hint.i] <= d ? hint.i : -1;
}

/** 과잉하락 지수: (실적 변화 − 주가 변화) %p, 둘 다 1년 고점 시점 대비 */
export function overreaction(b: Bars, i: number, q: Quarter[] | undefined) {
  const from = Math.max(0, i - 251);
  let peak = 0;
  let peakAt = from;
  for (let k = from; k <= i; k++) if (b.high[k] > peak) ((peak = b.high[k]), (peakAt = k));
  const dd = b.close[i] / peak - 1;
  if (!q) return { dd, ok: false, noData: true, ori: NaN };
  const d = b.dates[i];
  const now = ttmAt(q, d);
  const yearAgo = ttmAt(q, d, 4);
  const atPeak = ttmAt(q, b.dates[peakAt]);
  if (!now || !yearAgo || !atPeak || atPeak.revenue <= 0) return { dd, ok: false, noData: true, ori: NaN };
  const revChange = now.revenue / atPeak.revenue - 1;
  const ori = (revChange - dd) * 100;
  const healthy = now.revenue >= yearAgo.revenue && now.netIncome > 0;
  return { dd, ok: healthy, noData: false, ori, revYoY: now.revenue / yearAgo.revenue - 1, ni: now.netIncome };
}

export function simulateAllIn(data: AllInData, opt: AllInOptions = ALLIN_DEFAULTS): AllInResult {
  const days = data.spx.dates.filter((d) => d >= opt.start && (!opt.end || d <= opt.end));
  const spyIdx = indexer(data.spy);
  const stockIdx: Record<string, (d: string) => number> = {};
  for (const t in data.stocks) stockIdx[t] = indexer(data.stocks[t]);
  for (const t in data.vaccines) stockIdx[t] = indexer(data.vaccines[t]);
  const allBars: Record<string, Bars> = { SPY: data.spy, ...data.stocks, ...data.vaccines };
  if (data.btc) allBars['BTC-USD'] = data.btc;
  if (data.xrp) allBars['XRP-USD'] = data.xrp;
  const hints: Record<string, { i: number }> = {};
  const crypto = (t: string) => t === 'BTC-USD' || t === 'XRP-USD';
  const fxHint = { i: -1 };

  const priceAt = (t: string, d: string, field: 'open' | 'close') => {
    const b = allBars[t];
    if (!b) return undefined;
    if (crypto(t)) {
      const i = lastIdx(b, d, (hints[t] ??= { i: -1 }));
      return i >= 0 ? b[field][i] : undefined;
    }
    const i = t === 'SPY' ? spyIdx(d) : stockIdx[t]?.(d) ?? -1;
    return i >= 0 ? b[field][i] : undefined;
  };

  const sleeves = Object.fromEntries((['PARK', 'DIP', 'BTC', 'XRP', 'PANDEMIC'] as Sleeve[]).map((s) => [s, { buys: 0, sells: 0, realized: 0, open: 0, tickers: [] as string[] }])) as Record<Sleeve, SleeveStat>;
  const res: AllInResult = { dates: [], nav: [], finalPreTax: 0, finalAfterTax: 0, taxPaid: 0, fees: 0, sleeves, oriChecks: { passed: 0, blockedByFundamentals: 0, noData: 0, examples: [] }, log: [] };

  let cash = 0;
  const hold = new Map<string, Holding>(); // key = sleeve|ticker
  const key = (s: Sleeve, t: string) => `${s}|${t}`;
  const gainsKrw: Record<number, number> = {}; // 미국주식 양도차익(원)
  const taxPaidFor = new Set<number>();
  let fx = opt.fxFallback;
  const rearmPeak: Record<string, number> = {}; // 매도 후 고점(다시 50% 하락 대기)
  const waiting = new Set<string>();
  let pending: Order[] = [];
  const done = new Set<string>(); // 달력 이벤트 1회 처리
  let xrpDeadline = '';

  const nav = (d: string, field: 'open' | 'close') => {
    let v = cash;
    for (const h of hold.values()) v += h.shares * (priceAt(h.ticker, d, field) ?? h.cost / Math.max(h.shares, 1e-12));
    return v;
  };
  const parkValue = (d: string) => (hold.get(key('PARK', 'SPY'))?.shares ?? 0) * (priceAt('SPY', d, 'open') ?? 0);

  const sell = (h: Holding, d: string, frac = 1, why = '') => {
    const px0 = priceAt(h.ticker, d, 'open');
    if (!px0) return 0;
    const c = crypto(h.ticker);
    const px = px0 * (1 - (c ? opt.cryptoSlip : opt.stockSlip));
    const shares = h.shares * frac;
    const gross = shares * px;
    const fee = gross * (c ? opt.cryptoFee : opt.stockFee);
    const basis = h.cost * frac;
    const gain = gross - fee - basis;
    cash += gross - fee;
    res.fees += fee;
    if (!c) gainsKrw[Number(d.slice(0, 4))] = (gainsKrw[Number(d.slice(0, 4))] ?? 0) + gain * fx; // 코인은 2027년 전 비과세
    h.shares -= shares;
    h.cost -= basis;
    if (h.sleeve !== 'PARK') {
      sleeves[h.sleeve].sells += 1;
      sleeves[h.sleeve].realized += gain;
      res.log.push(`${d} 매도 ${h.ticker} ${why} 손익 $${Math.round(gain).toLocaleString()}`);
    }
    if (h.shares <= 1e-9) hold.delete(key(h.sleeve, h.ticker));
    return gross - fee;
  };

  const buy = (t: string, sleeve: Sleeve, amount: number, d: string, why = '') => {
    const px0 = priceAt(t, d, 'open');
    if (!px0 || amount <= 1) return false;
    const c = crypto(t);
    // 현금이 모자라면 SPY 를 판다
    if (sleeve !== 'PARK' && cash < amount) {
      const park = hold.get(key('PARK', 'SPY'));
      const need = amount - cash;
      if (park) sell(park, d, Math.min(1, need / Math.max(1, parkValue(d) * (1 - opt.stockFee - opt.stockSlip))));
    }
    const spend = Math.min(amount, cash);
    if (spend <= 1) return false;
    const fee = spend * (c ? opt.cryptoFee : opt.stockFee);
    const px = px0 * (1 + (c ? opt.cryptoSlip : opt.stockSlip));
    const h = hold.get(key(sleeve, t)) ?? { ticker: t, sleeve, shares: 0, cost: 0, tranches: 0 };
    h.shares += (spend - fee) / px;
    h.cost += spend;
    h.tranches += 1;
    hold.set(key(sleeve, t), h);
    cash -= spend;
    res.fees += fee;
    if (sleeve !== 'PARK') {
      sleeves[sleeve].buys += 1;
      if (!sleeves[sleeve].tickers.includes(t)) sleeves[sleeve].tickers.push(t);
      res.log.push(`${d} 매수 ${t} ${why} $${Math.round(spend).toLocaleString()}`);
    }
    return true;
  };

  const taxFor = (gKrw: number) => Math.max(0, gKrw - opt.taxAllowanceKrw) * opt.taxRate;

  for (let n = 0; n < days.length; n++) {
    const d = days[n];
    const year = Number(d.slice(0, 4));
    const fi = lastIdx(data.fx, d, fxHint);
    if (fi >= 0) fx = data.fx!.close[fi];

    // 0) 첫날: 전부 SPY
    if (n === 0) {
      cash = opt.capital;
      buy('SPY', 'PARK', cash, d);
    }

    // 1) 어제 결정한 주문을 오늘 시가에 집행(매도 먼저)
    for (const o of pending.filter((x) => x.side === 'sell')) {
      const h = hold.get(key(o.sleeve, o.ticker));
      if (h) sell(h, d, 1, o.reason);
    }
    const buys = pending.filter((x) => x.side === 'buy');
    const parkAtOpen = parkValue(d);
    for (const o of buys) {
      const amt = o.allPark ? (parkAtOpen * (1 - opt.stockFee)) / (o.split ?? 1) : o.amount ?? 0;
      buy(o.ticker, o.sleeve, amt, d, o.reason);
    }
    pending = [];

    // 2) 지난해 미국주식 양도세(5월)
    if (Number(d.slice(5, 7)) >= 5 && gainsKrw[year - 1] !== undefined && !taxPaidFor.has(year - 1)) {
      const t = taxFor(gainsKrw[year - 1]) / fx;
      if (cash < t) {
        const park = hold.get(key('PARK', 'SPY'));
        if (park) sell(park, d, Math.min(1, (t - cash) / Math.max(1, parkValue(d))));
      }
      cash -= t;
      res.taxPaid += t;
      taxPaidFor.add(year - 1);
    }

    // 3) 남은 현금은 SPY 로(올빵)
    if (cash > 50) buy('SPY', 'PARK', cash, d);

    // 4) 오늘 종가 기준으로 내일 주문 결정
    const navNow = nav(d, 'close');

    // 4-1) 주식 매집
    for (const t in data.stocks) {
      const b = data.stocks[t];
      const i = stockIdx[t](d);
      if (i < 252) continue;
      const h = hold.get(key('DIP', t));
      if (h) {
        if (h.shares * b.close[i] >= h.cost * opt.takeProfitMult) {
          pending.push({ side: 'sell', ticker: t, sleeve: 'DIP', reason: `+${Math.round((opt.takeProfitMult - 1) * 100)}%` });
          waiting.add(t);
          rearmPeak[t] = b.high[i];
          continue;
        }
      }
      if (waiting.has(t)) {
        rearmPeak[t] = Math.max(rearmPeak[t], b.high[i]);
        if (b.close[i] <= rearmPeak[t] * (1 - opt.rearmDrop)) waiting.delete(t);
        else continue;
      }
      const taken = h?.tranches ?? 0;
      if (taken >= opt.dipLevels.length) continue;
      const o = overreaction(b, i, data.fundamentals[t]);
      if (o.dd > -opt.dipLevels[taken]) continue;
      if (opt.requireFundamentals) {
        if (o.noData) {
          res.oriChecks.noData += 1;
          continue;
        }
        if (!o.ok || o.ori < opt.oriMin) {
          res.oriChecks.blockedByFundamentals += 1;
          continue;
        }
      }
      res.oriChecks.passed += 1;
      if (res.oriChecks.examples.length < 30) res.oriChecks.examples.push(`${d} ${t} 고점대비 ${(o.dd * 100).toFixed(0)}% 지수 ${Number.isFinite(o.ori) ? o.ori.toFixed(0) : '-'}`);
      pending.push({ side: 'buy', ticker: t, sleeve: 'DIP', amount: (navNow * opt.perTickerMax) / opt.dipLevels.length, reason: `${taken + 1}차 -${opt.dipLevels[taken] * 100}%` });
    }

    // 4-2) 코인 사이클
    const firstOfYear = n === 0 || days[n - 1].slice(0, 4) !== d.slice(0, 4);
    if (data.btc && firstOfYear && opt.downYears.includes(year - 1) && !done.has(`btc-buy-${year}`)) {
      done.add(`btc-buy-${year}`);
      pending.push({ side: 'buy', ticker: 'BTC-USD', sleeve: 'BTC', amount: navNow * opt.cryptoShare, reason: '하락한 해 다음 1월' });
    }
    for (const hv of opt.halvings) {
      if (d >= hv && !done.has(`btc-sell-${hv}`) && (n === 0 || days[n - 1] < hv)) {
        done.add(`btc-sell-${hv}`);
        if (hold.has(key('BTC', 'BTC-USD'))) pending.push({ side: 'sell', ticker: 'BTC-USD', sleeve: 'BTC', reason: '반감기' });
      }
      const hy = hv.slice(0, 4);
      const dec = `${hy}-12-01`;
      if (opt.includeXrp && data.xrp && d >= dec && d.slice(0, 4) === hy && !done.has(`xrp-buy-${hy}`)) {
        done.add(`xrp-buy-${hy}`);
        if (priceAt('XRP-USD', d, 'close')) {
          pending.push({ side: 'buy', ticker: 'XRP-USD', sleeve: 'XRP', amount: navNow * opt.cryptoShare, reason: '반감기 해 연말' });
          xrpDeadline = `${Number(hy) + 1}-12-20`;
        }
      }
    }
    const xh = hold.get(key('XRP', 'XRP-USD'));
    if (xh) {
      const px = priceAt('XRP-USD', d, 'close') ?? 0;
      if (xh.shares * px >= xh.cost * opt.xrpTargetMult) pending.push({ side: 'sell', ticker: 'XRP-USD', sleeve: 'XRP', reason: `${opt.xrpTargetMult}배` });
      else if (xrpDeadline && d >= xrpDeadline) pending.push({ side: 'sell', ticker: 'XRP-USD', sleeve: 'XRP', reason: '기한(하락한 해 전) 정리' });
    }

    // 4-3) 팬데믹
    for (const p of opt.pandemics) {
      // 선언 후 30일 안에 시작한 기간에서만(이미 지난 팬데믹을 뒤늦게 사지 않음)
      if (d >= p && (Date.parse(d) - Date.parse(p)) / 86_400_000 <= 30 && !done.has(`pan-${p}`)) {
        done.add(`pan-${p}`);
        const names = Object.keys(data.vaccines).filter((t) => stockIdx[t](d) >= 0);
        for (const t of names) pending.push({ side: 'buy', ticker: t, sleeve: 'PANDEMIC', allPark: true, split: names.length, reason: '팬데믹 선언' });
      }
    }
    for (const h of hold.values()) {
      if (h.sleeve !== 'PANDEMIC') continue;
      const px = priceAt(h.ticker, d, 'close') ?? 0;
      if (h.shares * px >= h.cost * opt.vaccineTargetMult) pending.push({ side: 'sell', ticker: h.ticker, sleeve: 'PANDEMIC', reason: `+${(opt.vaccineTargetMult - 1) * 100}%` });
    }

    res.dates.push(d);
    res.nav.push(navNow);
  }

  // 마지막 날: 평가손익과 남은 세금
  const lastD = res.dates[res.dates.length - 1];
  const endYear = Number(lastD?.slice(0, 4));
  let unrealUs = 0;
  for (const h of hold.values()) {
    const v = h.shares * (priceAt(h.ticker, lastD, 'close') ?? 0);
    if (h.sleeve !== 'PARK') sleeves[h.sleeve].open += v - h.cost;
    if (!crypto(h.ticker)) unrealUs += v - h.cost;
  }
  gainsKrw[endYear] = (gainsKrw[endYear] ?? 0) + unrealUs * fx;
  let owed = 0;
  for (const y of Object.keys(gainsKrw).map(Number)) if (!taxPaidFor.has(y)) owed += taxFor(gainsKrw[y]) / fx;
  res.finalPreTax = res.nav[res.nav.length - 1] ?? opt.capital;
  res.finalAfterTax = res.finalPreTax - owed;
  return res;
}
