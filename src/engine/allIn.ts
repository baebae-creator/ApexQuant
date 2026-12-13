/**
 * 올빵(현금 0) 전략 — 규칙 판단만 하는 순수 모듈. 백테스트와 자동매매가 같은 코드를 쓴다.
 *
 * ■ 경계 (2026-12-13 정리)
 *   · 이 파일은 **실험·배치 전용 엔진**이다. 앱도, 기본 무인 자동매매도 쓰지 않는다.
 *   · 쓰는 곳은 둘뿐 — `STRATEGY=ALLIN` 으로 돌리는 CLI 배치(scripts/auto_trade.ts →
 *     src/lib/autoTrade/allInRunner.ts), 그리고 `run.ts allin` 백테스트/`backtest.yml` 의
 *     'Run all-in strategy backtest'·'All-in auto-trade DRY_RUN check' 단계.
 *   · 출시되는 전략(apk-15/apk-16: Triple Engine + BTC + Buffett Exits)은 `src/engine/tripleEngine.ts`
 *     이고, 앱은 src/store.tsx, 기본 자동매매는 src/lib/autoTrade/runner.ts 가 그 엔진을 돌린다.
 *   · 즉 두 엔진은 입력(일봉·재무)과 브로커 어댑터만 공유하고 규칙은 완전히 별개다.
 *     올빵 규칙을 바꿔도 앱 화면·출시 전략·백테스트 카드 수치는 바뀌지 않는다.
 *   · 이 파일을 지우거나 바꾸기 전에 backtest.yml 의 위 두 단계가 아직 필요하지 확인하라.
 *
 * 사용자 규칙(2026-12-13 확정)
 *  · 현금 0: 쉬는 돈은 전부 SPY. 사야 할 때 SPY 를 팔아 산다.
 *  · 주식 매집: 과잉하락 지수 통과 + 1년 고점 대비 -50/-60/-70% 에서 3번 매집,
 *    한 종목 최대 자금의 25%. 평균가의 5배(+400%)면 전부 매도 → 다시 50% 떨어질 때까지 대기.
 *  · 비트코인(자금 20%): 하락한 해(2018·2022·2026…)가 끝나면 다음 해 1월에 한 번에 매수
 *    → 4년 주기의 마지막(하락한 해 직전 해 = 2017·2021·2025·2029…) 12월 20일 이후 매도.
 *    (btcSellAt='halving' 이면 반감기에 매도. -65% 매수 규칙은 시험 결과 더 나빠 되돌림)
 *  · 팬데믹: 선언 다음 거래일, SPY 에 쉬던 돈 전부를 백신 바스켓에 균등 매수 → +1000% 면 매도.
 *  · 리플: 기본 꺼짐(xrpEnabled). 켜면 반감기 매도 뒤 비트코인 30% 조정에 매수 → +300% 매도.
 *    2026-12-13 시험에서 2018년 매수분이 4배에 못 가 계속 묶여 손실이라 뺐다.
 *
 * 이 모듈은 '내일 낼 주문'만 만든다. 체결·수수료·세금은 호출하는 쪽(백테스트/러너)이 처리한다.
 */
import type { Bars } from './bars';
import { ttmAt, type Quarter } from './fundamentals';

export type Sleeve = 'PARK' | 'DIP' | 'BTC' | 'XRP' | 'PANDEMIC';

export interface AllInRules {
  parkTicker: string;
  dipLevels: number[];
  perTickerMax: number;
  takeProfitMult: number;
  rearmDrop: number;
  oriMin: number;
  requireFundamentals: boolean;
  btcShare: number;
  btcDownYears: number[];
  btcSellAt: 'cycleEnd' | 'halving';
  halvings: string[];
  xrpEnabled: boolean;
  xrpTrigger: number;
  xrpTargetMult: number;
  pandemics: string[];
  pandemicWindowDays: number;
  vaccineTargetMult: number;
}

export const ALLIN_RULES: AllInRules = {
  parkTicker: 'SPY',
  dipLevels: [0.5, 0.6, 0.7],
  perTickerMax: 0.25,
  takeProfitMult: 5,
  rearmDrop: 0.5,
  oriMin: 50,
  requireFundamentals: true,
  btcShare: 0.2,
  btcDownYears: [2014, 2018, 2022, 2026, 2030, 2034],
  btcSellAt: 'cycleEnd',
  halvings: ['2016-07-09', '2020-05-11', '2024-04-20', '2028-04-15', '2032-04-15'],
  xrpEnabled: false,
  xrpTrigger: 0.3,
  xrpTargetMult: 4,
  pandemics: ['2020-03-11'],
  pandemicWindowDays: 30,
  vaccineTargetMult: 11,
};

/** 2015년 1월에 이미 대형주였던 인프라(반도체·네트워크·전력·산업·에너지) — 백테스트한 그 목록 */
export const ALLIN_INFRA = ['INTC', 'QCOM', 'TXN', 'AVGO', 'MU', 'AMAT', 'LRCX', 'CSCO', 'ORCL', 'IBM', 'NEE', 'DUK', 'SO', 'EXC', 'D', 'AEP', 'GE', 'HON', 'CAT', 'UNP', 'EMR', 'ETN', 'XOM', 'CVX'];

/** 2020년 3월 팬데믹 선언 당시 백신 후보 순수 기업. 다음 팬데믹 때는 그때 후보로 바꾼다. */
export const ALLIN_VACCINES = ['MRNA', 'NVAX', 'BNTX', 'INO', 'VXRT'];

export interface AllInHolding {
  ticker: string;
  sleeve: Sleeve;
  shares: number;
  cost: number; // 수수료 포함 원가 합계(USD)
  tranches: number;
}

export interface AllInMemory {
  /** +400% 매도 뒤 다시 50% 하락을 기다리는 종목 → 매도 후 최고가 */
  waitingPeak: Record<string, number>;
  btcAth: number;
  btcArmed: boolean;
  btcBoughtAt: string | null;
  /** 반감기 매도 뒤 리플 매수 대기 중이면 그때부터의 비트코인 최고가, 아니면 null */
  xrpWatchPeak: number | null;
  done: string[]; // 한 번만 처리할 달력 이벤트
}

export function emptyMemory(): AllInMemory {
  return { waitingPeak: {}, btcAth: 0, btcArmed: true, btcBoughtAt: null, xrpWatchPeak: null, done: [] };
}

export interface StockView {
  ticker: string;
  bars: Bars; // 오늘까지(오늘 포함). 252 거래일 이상이어야 판단
  quarters?: Quarter[];
}

export interface DayView {
  date: string;
  nav: number;
  prices: Record<string, number>; // 오늘 종가(보유 평가용)
  stocks: StockView[];
  btc?: { close: number; high: number };
  xrpAvailable?: boolean;
  vaccines: string[]; // 오늘 거래 가능한 백신 후보
}

export interface AllInOrder {
  side: 'BUY' | 'SELL';
  ticker: string;
  sleeve: Sleeve;
  /** 매수 금액(USD). allPark 면 SPY 에 쉬던 돈 전부를 split 으로 나눈다 */
  amount?: number;
  allPark?: boolean;
  split?: number;
  reason: string;
}

export interface OriResult {
  dd: number;
  ok: boolean;
  noData: boolean;
  ori: number;
  revYoY?: number;
}

/** 과잉하락 지수: (실적 변화 − 주가 변화) %p, 둘 다 1년 고점 시점 대비. 매출 감소·적자면 탈락 */
export function overreaction(b: Bars, i: number, q: Quarter[] | undefined): OriResult {
  const from = Math.max(0, i - 251);
  let peak = 0;
  let peakAt = from;
  for (let k = from; k <= i; k++) {
    if (b.high[k] > peak) {
      peak = b.high[k];
      peakAt = k;
    }
  }
  const dd = b.close[i] / peak - 1;
  if (!q) return { dd, ok: false, noData: true, ori: NaN };
  const d = b.dates[i];
  const now = ttmAt(q, d);
  const yearAgo = ttmAt(q, d, 4);
  const atPeak = ttmAt(q, b.dates[peakAt]);
  if (!now || !yearAgo || !atPeak || atPeak.revenue <= 0) return { dd, ok: false, noData: true, ori: NaN };
  const ori = (now.revenue / atPeak.revenue - 1 - dd) * 100;
  const healthy = now.revenue >= yearAgo.revenue && now.netIncome > 0;
  return { dd, ok: healthy, noData: false, ori, revYoY: now.revenue / yearAgo.revenue - 1 };
}

export interface DecideResult {
  orders: AllInOrder[];
  memory: AllInMemory;
  checks: { passed: number; blocked: number; noData: number; notes: string[] };
}

const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

/** 오늘 종가 기준으로 다음 거래일에 낼 주문을 정한다. holdings 는 바꾸지 않는다. */
export function decideAllIn(holdings: AllInHolding[], memory: AllInMemory, v: DayView, rules: AllInRules = ALLIN_RULES): DecideResult {
  const mem: AllInMemory = { ...memory, waitingPeak: { ...memory.waitingPeak }, done: [...memory.done] };
  const orders: AllInOrder[] = [];
  const checks = { passed: 0, blocked: 0, noData: 0, notes: [] as string[] };
  const held = (s: Sleeve, t: string) => holdings.find((h) => h.sleeve === s && h.ticker === t);
  const value = (h: AllInHolding) => h.shares * (v.prices[h.ticker] ?? h.cost / Math.max(h.shares, 1e-12));

  // 1) 주식 매집
  for (const s of v.stocks) {
    const i = s.bars.dates.length - 1;
    if (i < 251 || s.bars.dates[i] !== v.date) continue;
    const close = s.bars.close[i];
    const h = held('DIP', s.ticker);
    if (h && value(h) >= h.cost * rules.takeProfitMult) {
      orders.push({ side: 'SELL', ticker: s.ticker, sleeve: 'DIP', reason: `+${Math.round((rules.takeProfitMult - 1) * 100)}% 도달` });
      mem.waitingPeak[s.ticker] = s.bars.high[i];
      continue;
    }
    if (mem.waitingPeak[s.ticker] !== undefined) {
      mem.waitingPeak[s.ticker] = Math.max(mem.waitingPeak[s.ticker], s.bars.high[i]);
      if (close <= mem.waitingPeak[s.ticker] * (1 - rules.rearmDrop)) delete mem.waitingPeak[s.ticker];
      else continue;
    }
    const taken = h?.tranches ?? 0;
    if (taken >= rules.dipLevels.length) continue;
    const o = overreaction(s.bars, i, s.quarters);
    if (o.dd > -rules.dipLevels[taken]) continue;
    if (rules.requireFundamentals) {
      if (o.noData) {
        checks.noData += 1;
        continue;
      }
      if (!o.ok || o.ori < rules.oriMin) {
        checks.blocked += 1;
        continue;
      }
    }
    checks.passed += 1;
    checks.notes.push(`${v.date} ${s.ticker} 고점대비 ${(o.dd * 100).toFixed(0)}% · 과잉하락 지수 ${Number.isFinite(o.ori) ? o.ori.toFixed(0) : '-'}`);
    orders.push({
      side: 'BUY',
      ticker: s.ticker,
      sleeve: 'DIP',
      amount: (v.nav * rules.perTickerMax) / rules.dipLevels.length,
      reason: `${taken + 1}차 매집(고점대비 -${Math.round(rules.dipLevels[taken] * 100)}%)`,
    });
  }

  // 2) 비트코인: 하락한 해 다음 1월 매수 → 4년 주기 마지막 해 연말(또는 반감기) 매도
  if (v.btc) {
    mem.btcAth = Math.max(mem.btcAth, v.btc.high);
    const h = held('BTC', 'BTC');
    if (h && mem.btcBoughtAt) {
      let sellAt: string | undefined;
      let why = '';
      if (rules.btcSellAt === 'halving') {
        sellAt = rules.halvings.find((x) => x > mem.btcBoughtAt!);
        why = `반감기(${sellAt})`;
      } else {
        const lastYear = rules.btcDownYears.find((y) => `${y}-01-01` > mem.btcBoughtAt!);
        if (lastYear) sellAt = `${lastYear - 1}-12-20`;
        why = `4년 주기 마지막 해(${lastYear ? lastYear - 1 : '-'}) 연말`;
      }
      if (sellAt && v.date >= sellAt) {
        orders.push({ side: 'SELL', ticker: 'BTC', sleeve: 'BTC', reason: why });
        mem.btcArmed = true;
        mem.btcBoughtAt = null;
        if (rules.xrpEnabled) mem.xrpWatchPeak = v.btc.high;
      }
    } else if (!h) {
      const year = Number(v.date.slice(0, 4));
      const key = `btc-buy:${year}`;
      if (v.date.slice(5, 7) === '01' && rules.btcDownYears.includes(year - 1) && !mem.done.includes(key)) {
        mem.done.push(key);
        orders.push({ side: 'BUY', ticker: 'BTC', sleeve: 'BTC', amount: v.nav * rules.btcShare, reason: `하락한 해(${year - 1}) 다음 1월` });
        mem.btcArmed = false;
        mem.btcBoughtAt = v.date;
      }
    }
  }

  // 2-1) 리플: 반감기 매도 뒤 비트코인 30% 조정 → 매수, 4배 → 매도
  if (v.btc && mem.xrpWatchPeak !== null && !held('XRP', 'XRP')) {
    mem.xrpWatchPeak = Math.max(mem.xrpWatchPeak, v.btc.high);
    if (v.btc.close <= mem.xrpWatchPeak * (1 - rules.xrpTrigger) && v.xrpAvailable) {
      orders.push({ side: 'BUY', ticker: 'XRP', sleeve: 'XRP', amount: v.nav * rules.btcShare, reason: `반감기 뒤 비트코인 -${Math.round(rules.xrpTrigger * 100)}% 조정` });
      mem.xrpWatchPeak = null;
    }
  }
  const xh = held('XRP', 'XRP');
  if (xh && value(xh) >= xh.cost * rules.xrpTargetMult) {
    orders.push({ side: 'SELL', ticker: 'XRP', sleeve: 'XRP', reason: `+${Math.round((rules.xrpTargetMult - 1) * 100)}% 도달` });
  }

  // 3) 팬데믹: 선언 후 30일 안에만 매수(지난 팬데믹을 뒤늦게 사지 않음)
  for (const p of rules.pandemics) {
    const key = `pandemic:${p}`;
    if (v.date >= p && daysBetween(p, v.date) <= rules.pandemicWindowDays && !mem.done.includes(key) && v.vaccines.length) {
      mem.done.push(key);
      for (const t of v.vaccines) orders.push({ side: 'BUY', ticker: t, sleeve: 'PANDEMIC', allPark: true, split: v.vaccines.length, reason: `팬데믹 선언(${p})` });
    }
  }
  for (const h of holdings) {
    if (h.sleeve === 'PANDEMIC' && value(h) >= h.cost * rules.vaccineTargetMult) {
      orders.push({ side: 'SELL', ticker: h.ticker, sleeve: 'PANDEMIC', reason: `+${(rules.vaccineTargetMult - 1) * 100}% 도달` });
    }
  }

  return { orders, memory: mem, checks };
}
