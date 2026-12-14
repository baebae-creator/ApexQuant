/**
 * 올빵 전략 무인 러너 — GitHub Actions 크론이 부르는 순수 로직(파일·네트워크 없음).
 *
 * ■ 경계 — `STRATEGY=ALLIN` 으로 돌릴 때만 쓰는 **실험·레거시 배치 러너**다.
 *   기본 러너(runner.ts, TRIPLE)와 앱은 이 파일을 쓰지 않는다. 엔진도 별개(allIn.ts).
 *   실행 경로: scripts/auto_trade.ts 에 STRATEGY=ALLIN → 이 파일 → src/engine/allIn.ts.
 *   기본값(STRATEGY 미지정)은 runner.ts + tripleEngine 이다. 헷갈리면 runner.ts 머리말 참고.
 *
 * · 판단: src/engine/allIn.ts(백테스트와 같은 코드). 어제 종가까지의 일봉으로 판단하고
 *   오늘 개장 슬롯에서 집행한다(백테스트의 '종가 판단 → 다음날 시가 체결'과 같다).
 * · 집행 순서: 매도 → (현금 부족분) SPY 매도 → 매수 → 남은 현금 SPY 매수(현금 0).
 * · 비트코인은 증권사에서 살 수 있는 현물 ETF(IBIT)로 산다. 신호는 BTC-USD 가격으로 판단.
 * · DRY_RUN 은 주문을 보내지 않고 현재가로 체결된 것처럼 기록한다. LIVE 만 브로커로 보낸다.
 */
import { ALLIN_INFRA, ALLIN_RULES, ALLIN_VACCINES, emptyMemory, type AllInHolding, type AllInMemory, type AllInOrder, type AllInRules } from '../../engine/allIn';
import { evaluateAllIn } from '../../strategy/allIn';
import { DEFAULT_RISK_LIMITS, RiskGate, type RiskLedger, type RiskLimits, type RiskRejectCode } from '../risk';
import type { Bars } from '../../engine/bars';
import type { Quarter } from '../../engine/fundamentals';
import type { BrokerAdapter, OrderIntent, OrderResult } from '../broker';
import { marketSession, providerBrokerId, type BrokerProvider, type BrokerSnapshot, type OrderLog, type SessionInfo, type TradeMode } from './runner';

export interface AllInTradeState {
  version: 2;
  strategy: 'ALLIN';
  cashUsd: number;
  holdings: AllInHolding[];
  memory: AllInMemory;
  slotRuns: Record<string, string>;
  lastRunAt: string | null;
  createdAt: string;
  orders: OrderLog[];
  /** 일일 주문 카운터(리스크 게이트). */
  risk?: RiskLedger;
}

export function emptyAllInState(cashUsd: number, now = new Date()): AllInTradeState {
  return { version: 2, strategy: 'ALLIN', cashUsd, holdings: [], memory: emptyMemory(), slotRuns: {}, lastRunAt: null, createdAt: now.toISOString(), orders: [] };
}

export interface AllInMarket {
  /** 일봉(1년 이상). 오늘 진행 중인 봉이 있어도 러너가 잘라 낸다 */
  bars: Record<string, Bars>;
  fundamentals: Record<string, Quarter[]>;
  btc?: Bars; // BTC-USD 일봉
  /** 지금 시세(집행·평가용). SPY·IBIT·종목·백신 */
  prices: Record<string, number>;
}

export interface AllInRunInput {
  now: Date;
  provider: BrokerProvider;
  tradeMode: TradeMode;
  force: boolean;
  state: AllInTradeState;
  market: AllInMarket;
  broker?: BrokerSnapshot | null;
  adapter?: BrokerAdapter | null;
  submit?: (intent: OrderIntent) => Promise<OrderResult>;
  caps: { minOrderNotional: number; maxOrderUsd: number };
  rules?: Partial<AllInRules>;
  /** 주문 전 리스크 한도·확인 상태. */
  risk?: { limits?: RiskLimits; liveConfirmed?: boolean; realMoney?: boolean };
  btcVehicle?: string;
  feePct?: number;
  universe?: string[];
  vaccines?: string[];
  log?: (line: string) => void;
}

export interface AllInIntentOutcome {
  ticker: string;
  side: 'BUY' | 'SELL';
  sleeve: string;
  reason: string;
  notional: number;
  ok: boolean;
  status: string;
  message: string;
}

export interface AllInReport {
  provider: BrokerProvider;
  mode: TradeMode;
  session: SessionInfo;
  skipped: string | null;
  decidedOn: string | null;
  nav: number;
  cash: number;
  holdings: { ticker: string; sleeve: string; shares: number; value: number; pnlPct: number }[];
  intents: AllInIntentOutcome[];
  /** 리스크 게이트가 막은 주문. */
  rejected: { ticker: string; side: 'BUY' | 'SELL'; reason: string; code: RiskRejectCode; detail: string }[];
  notes: string[];
  warnings: string[];
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** 오늘(ET) 이전 마지막 거래일까지로 자른다 — 장중의 미완성 봉을 쓰지 않는다 */
export function barsBefore(b: Bars, date: string, keep = 261): Bars {
  let n = b.dates.length;
  while (n > 0 && b.dates[n - 1] >= date) n--;
  const from = Math.max(0, n - keep);
  return { dates: b.dates.slice(from, n), open: b.open.slice(from, n), high: b.high.slice(from, n), low: b.low.slice(from, n), close: b.close.slice(from, n) };
}

export async function runAllIn(input: AllInRunInput): Promise<{ state: AllInTradeState; report: AllInReport }> {
  const log = input.log ?? (() => undefined);
  const rules: AllInRules = { ...ALLIN_RULES, ...input.rules };
  const vehicle = input.btcVehicle ?? 'IBIT';
  const fee = input.feePct ?? 0.0025;
  const universe = input.universe ?? ALLIN_INFRA;
  const vaccineList = input.vaccines ?? ALLIN_VACCINES;
  const session = marketSession(input.now);
  const report: AllInReport = { provider: input.provider, mode: input.tradeMode, session, skipped: null, decidedOn: null, nav: input.state.cashUsd, cash: input.state.cashUsd, holdings: [], intents: [], rejected: [], notes: [], warnings: [] };
  const done = (state: AllInTradeState, reason: string | null) => {
    report.skipped = reason;
    return { state, report };
  };

  // 개장 슬롯에서 하루 한 번(어제 종가 판단 → 오늘 시가 근처 집행)
  if (!input.force && (!session.isOpen || session.slot !== 'open')) return done(input.state, session.isOpen ? '올빵 전략은 개장 슬롯에서만 실행' : session.reason);
  const slotKey = session.slotKey ?? `${session.etDate}:forced`;
  if (input.state.slotRuns[slotKey] && !input.force) return done(input.state, `${slotKey} 이미 실행됨`);

  const brokerTicker = (t: string) => (t === 'BTC' ? vehicle : t);
  const px = (t: string) => input.market.prices[brokerTicker(t)];
  let cash = input.state.cashUsd;
  let holdings = input.state.holdings.map((h) => ({ ...h }));

  // LIVE: 브로커 잔고가 진실
  if (input.tradeMode === 'LIVE') {
    if (!input.broker) throw new Error('LIVE 실행에는 브로커 잔고가 필요합니다.');
    const byTicker = new Map(input.broker.positions.map((p) => [p.ticker.toUpperCase(), p]));
    const kept: AllInHolding[] = [];
    for (const h of holdings) {
      const b = byTicker.get(brokerTicker(h.ticker).toUpperCase());
      if (!b || b.qty <= 0) {
        report.warnings.push(`${h.ticker} 보유가 브로커에 없어 상태에서 뺐습니다.`);
        continue;
      }
      kept.push({ ...h, shares: b.qty });
      byTicker.delete(brokerTicker(h.ticker).toUpperCase());
    }
    for (const b of byTicker.values()) if (b.qty > 0) report.warnings.push(`${b.ticker} 는 전략 밖 보유분이라 건드리지 않습니다.`);
    holdings = kept;
    cash = input.broker.cashUsd;
  }

  // 판단 입력(어제 종가까지)
  const spyBars = input.market.bars[rules.parkTicker];
  if (!spyBars) throw new Error(`${rules.parkTicker} 일봉이 없습니다.`);
  const lastDate = barsBefore(spyBars, session.etDate, 1).dates[0];
  if (!lastDate) throw new Error('판단할 전 거래일 일봉이 없습니다.');
  report.decidedOn = lastDate;
  const stocks = universe
    .filter((t) => input.market.bars[t])
    .map((t) => ({ ticker: t, bars: barsBefore(input.market.bars[t], session.etDate), quarters: input.market.fundamentals[t] }))
    .filter((s) => s.bars.dates[s.bars.dates.length - 1] === lastDate);
  const btcB = input.market.btc ? barsBefore(input.market.btc, session.etDate, 1) : null;
  const prices: Record<string, number> = {};
  for (const h of holdings) if (px(h.ticker)) prices[h.ticker] = px(h.ticker);
  const navNow = cash + holdings.reduce((a, h) => a + h.shares * (px(h.ticker) ?? h.cost / Math.max(h.shares, 1e-12)), 0);
  // 판단은 전략 모듈 하나 — 백테스트(scripts/backtest/allin.ts)와 같은 evaluateAllIn 을 쓴다.
  const decision = evaluateAllIn({
    holdings,
    memory: input.state.memory,
    view: {
      date: lastDate,
      nav: navNow,
      prices,
      stocks,
      btc: btcB && btcB.dates.length ? { close: btcB.close[0], high: btcB.high[0] } : undefined,
      vaccines: vaccineList.filter((t) => px(t) > 0),
    },
    rules,
  });
  report.notes.push(...decision.checks.notes);

  const submit = input.submit ?? (input.adapter ? (i: OrderIntent) => input.adapter!.submitOrder(i) : null);
  const find = (sleeve: string, t: string) => holdings.find((h) => h.sleeve === sleeve && h.ticker === t);

  // 리스크 게이트 — 올빵은 현금 0 규칙이라 종목 비중 상한은 기본으로 끈다(설정하면 켜진다).
  const limits: RiskLimits = input.risk?.limits ?? { ...DEFAULT_RISK_LIMITS, maxSymbolWeight: 0 };
  const gate = new RiskGate(limits, session.etDate, input.state.risk);
  const liveConfirmed = input.risk?.liveConfirmed ?? false;
  const realMoney = input.risk?.realMoney ?? (input.provider === 'kis_live' || input.provider === 'alpaca_live');

  const send = async (o: Pick<AllInOrder, 'ticker' | 'side' | 'sleeve' | 'reason'>, notional: number, qty?: number): Promise<{ ok: boolean; qty?: number; notional: number }> => {
    notional = round2(notional);
    if (notional < input.caps.minOrderNotional) return { ok: false, notional };
    const sym = brokerTicker(o.ticker);
    const price = px(o.ticker) ?? (qty && qty > 0 ? notional / qty : 0);
    const held = find(o.sleeve, o.ticker);
    const navNowGate = cash + holdings.reduce((a, h) => a + h.shares * (px(h.ticker) ?? 0), 0);
    const verdict = gate.check(
      {
        ticker: sym,
        side: o.side,
        price,
        referencePrice: price,
        notional,
        qty,
        integerQty: true,
      },
      {
        mode: input.tradeMode,
        liveConfirmed,
        realMoney,
        navUsd: navNowGate,
        cashUsd: cash,
        heldQty: held?.shares,
        heldValueUsd: held ? held.shares * (px(held.ticker) ?? 0) : 0,
        // 주문가능수량은 브로커 어댑터(submitUsOrder)가 주문 직전에 직접 확인한다.
        orderableQty: undefined,
      },
    );
    if (!verdict.allowed) {
      report.rejected.push({ ticker: sym, side: o.side, reason: o.reason, code: verdict.code ?? 'INVALID_ORDER', detail: verdict.detail });
      log(`[rejected:${verdict.code}] ${o.side} ${sym} $${notional} — ${verdict.detail}`);
      return { ok: false, notional };
    }
    if (verdict.notional !== undefined) notional = verdict.notional;
    if (input.tradeMode === 'DRY_RUN') {
      report.intents.push({ ticker: brokerTicker(o.ticker), side: o.side, sleeve: o.sleeve, reason: o.reason, notional, ok: true, status: 'SIMULATED', message: 'DRY_RUN — 주문을 보내지 않았습니다.' });
      log(`[dry-run] ${o.side} ${brokerTicker(o.ticker)} $${notional} (${o.reason})`);
      return { ok: true, notional };
    }
    if (!submit) throw new Error('LIVE 실행에는 브로커 어댑터가 필요합니다.');
    const r = await submit({ broker: input.adapter?.broker ?? providerBrokerId(input.provider), ticker: brokerTicker(o.ticker), side: o.side, notionalAmount: notional, qty, track: `ALLIN_${o.sleeve}`, reason: o.reason });
    report.intents.push({ ticker: brokerTicker(o.ticker), side: o.side, sleeve: o.sleeve, reason: o.reason, notional, ok: r.ok, status: r.status, message: r.message });
    log(`[${r.status}] ${o.side} ${brokerTicker(o.ticker)} $${notional} — ${r.message}`);
    await new Promise((res) => setTimeout(res, input.submit ? 0 : 180));
    return { ok: r.ok, qty: r.qty, notional: r.notional ?? notional };
  };

  const sellHolding = async (h: AllInHolding, frac: number, reason: string) => {
    const price = px(h.ticker);
    if (!price) return 0;
    const shares = h.shares * frac;
    const r = await send({ ticker: h.ticker, side: 'SELL', sleeve: h.sleeve, reason }, shares * price, frac >= 1 ? h.shares : undefined);
    if (!r.ok) return 0;
    const got = shares * price * (1 - fee);
    cash += got;
    h.cost -= h.cost * frac;
    h.shares -= shares;
    if (h.shares <= 1e-9) holdings = holdings.filter((x) => x !== h);
    return got;
  };

  const buyHolding = async (t: string, sleeve: AllInHolding['sleeve'], amount: number, reason: string) => {
    const price = px(t);
    let notional = Math.min(amount, cash);
    if (input.tradeMode === 'LIVE' && input.caps.maxOrderUsd > 0) notional = Math.min(notional, input.caps.maxOrderUsd);
    if (!price || notional < input.caps.minOrderNotional) return;
    const r = await send({ ticker: t, side: 'BUY', sleeve, reason }, notional);
    if (!r.ok) return;
    cash -= r.notional;
    let h = find(sleeve, t);
    if (!h) {
      h = { ticker: t, sleeve, shares: 0, cost: 0, tranches: 0 };
      holdings.push(h);
    }
    h.shares += r.qty ?? (r.notional * (1 - fee)) / price;
    h.cost += r.notional;
    h.tranches += 1;
  };

  // 1) 매도
  for (const o of decision.orders.filter((x) => x.side === 'SELL')) {
    const h = find(o.sleeve, o.ticker);
    if (h) await sellHolding(h, 1, o.reason);
  }
  // 2) 매수에 필요한 돈 — 모자라면 SPY 를 판다
  const buys = decision.orders.filter((x) => x.side === 'BUY');
  const park = () => find('PARK', rules.parkTicker);
  const parkValue = () => (park()?.shares ?? 0) * (px(rules.parkTicker) ?? 0);
  const allParkTotal = buys.some((b) => b.allPark) ? parkValue() + cash : 0;
  const amountOf = (o: AllInOrder) => (o.allPark ? (allParkTotal * (1 - fee)) / (o.split ?? 1) : o.amount ?? 0);
  const need = buys.reduce((a, o) => a + amountOf(o), 0);
  if (need > cash && park()) {
    const frac = Math.min(1, (need - cash) / Math.max(1, parkValue() * (1 - fee)));
    await sellHolding(park()!, frac, '매수 자금 마련(SPY 매도)');
  }
  // 3) 매수
  for (const o of buys) await buyHolding(o.ticker, o.sleeve, amountOf(o), o.reason);
  // 4) 남은 현금은 SPY(현금 0). LIVE 는 체결 오차를 생각해 2% 남긴다
  const spare = input.tradeMode === 'LIVE' ? cash * 0.98 : cash;
  if (spare >= Math.max(50, input.caps.minOrderNotional)) await buyHolding(rules.parkTicker, 'PARK', spare, '남은 현금 SPY 대기');

  const nowIso = new Date().toISOString();
  const orders: OrderLog[] = [
    ...input.state.orders,
    ...report.intents.map((i) => ({ at: nowIso, ticker: i.ticker, side: i.side, action: i.reason, track: `ALLIN_${i.sleeve}`, notional: i.notional, status: i.status, ok: i.ok, message: i.message })),
  ].slice(-200);
  const cutoff = input.now.getTime() - 7 * 24 * 3600 * 1000;
  const slotRuns = Object.fromEntries(Object.entries({ ...input.state.slotRuns, [slotKey]: nowIso }).filter(([, at]) => Date.parse(at) >= cutoff));

  report.cash = round2(cash);
  report.holdings = holdings.map((h) => {
    const p = px(h.ticker) ?? 0;
    return { ticker: brokerTicker(h.ticker), sleeve: h.sleeve, shares: Math.round(h.shares * 10000) / 10000, value: round2(h.shares * p), pnlPct: h.cost > 0 ? round2(((h.shares * p) / h.cost - 1) * 100) : 0 };
  });
  report.nav = round2(cash + report.holdings.reduce((a, h) => a + h.value, 0));
  return done(
    { ...input.state, cashUsd: cash, holdings, memory: decision.memory, slotRuns, lastRunAt: nowIso, orders, risk: gate.state },
    null,
  );
}

export function renderAllInSummary(r: AllInReport): string {
  const lines = [`## ApexQuant 올빵 전략 · ${r.provider} · ${r.mode}`, ''];
  if (r.skipped) return [...lines, `건너뜀: ${r.skipped}`].join('\n');
  lines.push(`판단 기준일: ${r.decidedOn} · 평가액 $${r.nav.toLocaleString()} · 현금 $${r.cash.toLocaleString()}`, '');
  if (r.intents.length) {
    lines.push('| 구분 | 종목 | 금액 | 이유 | 상태 |', '|---|---|---:|---|---|');
    for (const i of r.intents) lines.push(`| ${i.side === 'BUY' ? '매수' : '매도'} | ${i.ticker} | $${i.notional.toLocaleString()} | ${i.reason} | ${i.status} |`);
  } else lines.push('오늘은 주문이 없어요.');
  lines.push('', '| 종목 | 트랙 | 평가액 | 수익률 |', '|---|---|---:|---:|');
  for (const h of r.holdings) lines.push(`| ${h.ticker} | ${h.sleeve} | $${h.value.toLocaleString()} | ${h.pnlPct}% |`);
  if (r.rejected.length) lines.push('', ...r.rejected.map((x) => `- ⛔ 위험 거부 ${x.side} ${x.ticker} (${x.reason}) — ${x.code}: ${x.detail}`));
  if (r.notes.length) lines.push('', ...r.notes.map((n) => `- ${n}`));
  if (r.warnings.length) lines.push('', ...r.warnings.map((w) => `- ⚠️ ${w}`));
  return lines.join('\n');
}
