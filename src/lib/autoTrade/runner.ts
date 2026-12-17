/**
 * 무인 자동매매 러너 — GitHub Actions 크론이 부르는 순수 로직(2026-12-17 구루 전용).
 *
 * 앱과 **같은 엔진**(`src/engine/guruClone.ts`)을 쓴다. 다른 전략 러너는 없다.
 *   · 고른 구루(`GURU_ID`)의 최신 13F 상위 종목을 `ALLOC_PCT`%만큼만 따라가고,
 *     나머지는 현금으로 둔다(SGOV·GLD 같은 방어 슬리브 없음).
 *   · 시장 세션(미국 동부시간·휴장일·조기폐장)을 판정하고, 같은 슬롯은 하루 한 번만 돈다.
 *   · 시그널을 주문 의도로 바꿔 매도 먼저, 매수는 현금·주문 상한 안에서만 보낸다.
 *   · DRY_RUN 은 주문을 보내지 않고 의도만 감사 로그에 남긴다. LIVE 만 어댑터로 전송한다.
 *   · 앱의 리스크 가드도 같은 규칙으로 돌린다(2026-12-17) — 손절선(평단 대비 %)과
 *     계좌 MDD 서킷브레이커(고점 대비 %)를 `auto-trade.config.json` 에서 받는다.
 *   · 파일·네트워크·비밀값은 이 모듈에 없다(CLI 가 주입한다) — 단위 테스트가 쉽도록.
 */
import { MIN_ORDER_USD, isDriftOrder, portfolioValue, type Position } from '../../engine/portfolio';
import { applyGuruSignal, planGuruClone, type GuruQuoteView, type GuruSignal } from '../../engine/guruClone';
import { guruAssetClassOf, guruSectorOf, guruTargets, type GuruProfile } from '../../data/gurus';
import { activeCooldowns, drawdownPct, STOP_COOLDOWN_DAYS } from '../strategy';
import type { MarketData } from '../quotes';
import type { BrokerAdapter, OrderIntent, OrderResult } from '../broker';

export type BrokerProvider = 'alpaca_paper' | 'alpaca_live' | 'kis_paper' | 'kis_live';
export type TradeMode = 'DRY_RUN' | 'LIVE';

export interface BrokerPositionSnapshot {
  ticker: string;
  qty: number;
  avgPrice: number;
  marketValue: number;
}

export interface BrokerSnapshot {
  cashUsd: number;
  equityUsd: number;
  positions: BrokerPositionSnapshot[];
}

export interface OrderLog {
  at: string;
  ticker: string;
  side: 'BUY' | 'SELL';
  action: string;
  track: string;
  notional: number;
  qty?: number;
  price?: number;
  status: string;
  ok: boolean;
  orderId?: string;
  message: string;
}

export interface AutoTradeState {
  version: 2;
  cashUsd: number;
  positions: Position[];
  hwm: number;
  /** 손절로 판 종목 — 쿨다운 동안 다시 사지 않는다(앱 Book.stoppedOut 과 같은 모양). */
  stoppedOut?: Record<string, { at: number; price?: number }>;
  /** 'YYYY-MM-DD:open' → 마지막 실행 시각(ISO). 같은 슬롯 중복 실행 방지. */
  slotRuns: Record<string, string>;
  lastRunAt: string | null;
  createdAt: string;
  orders: OrderLog[];
}

export function emptyState(cashUsd: number, now = new Date()): AutoTradeState {
  return {
    version: 2,
    cashUsd,
    positions: [],
    hwm: cashUsd,
    stoppedOut: {},
    slotRuns: {},
    lastRunAt: null,
    createdAt: now.toISOString(),
    orders: [],
  };
}

// ---------------------------------------------------------------------------
// 미국 장 세션 — 동부시간 기준. 크론은 UTC 로 돌지만 판정은 ET 로 한다.
// ---------------------------------------------------------------------------
const NYSE_HOLIDAYS = new Set([
  // 2025
  '2025-01-01', '2025-01-20', '2025-02-17', '2025-04-18', '2025-05-26',
  '2025-06-19', '2025-07-04', '2025-09-01', '2025-11-27', '2025-12-25',
  // 2026
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25',
  '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  // 2027
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31',
  '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
]);

/** 13:00 ET 조기폐장 — 마감 슬롯(15:45 ET)은 돌리지 않는다. */
const NYSE_EARLY_CLOSE = new Set([
  '2025-07-03', '2025-11-28', '2025-12-24',
  '2026-11-27', '2026-12-24',
  '2027-11-26',
]);

export interface SessionInfo {
  isOpen: boolean;
  slot: 'open' | 'close' | null;
  slotKey: string | null;
  etDate: string;
  etTime: string;
  reason: string;
}

function etParts(now: Date): { date: string; time: string; minutes: number; weekday: string } {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute);
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    minutes: hour * 60 + minute,
    weekday: parts.weekday ?? '',
  };
}

/**
 * 09:30~12:00 ET 를 'open', 14:30~16:00 ET 를 'close' 슬롯으로 본다.
 * 크론이 DST 에 따라 09:35/10:35, 14:45/15:45 로 흔들려도 한 번만 잡히게 하는 창이다.
 */
export function marketSession(now: Date): SessionInfo {
  const et = etParts(now);
  const base = { etDate: et.date, etTime: et.time };
  if (et.weekday === 'Sat' || et.weekday === 'Sun') {
    return { ...base, isOpen: false, slot: null, slotKey: null, reason: '주말' };
  }
  if (NYSE_HOLIDAYS.has(et.date)) {
    return { ...base, isOpen: false, slot: null, slotKey: null, reason: '미국 휴장일' };
  }
  const early = NYSE_EARLY_CLOSE.has(et.date);
  const inOpen = et.minutes >= 570 && et.minutes < 720;
  const inClose = !early && et.minutes >= 870 && et.minutes < 960;
  if (inOpen) {
    return { ...base, isOpen: true, slot: 'open', slotKey: `${et.date}:open`, reason: '장중(개장 슬롯)' };
  }
  if (inClose) {
    return { ...base, isOpen: true, slot: 'close', slotKey: `${et.date}:close`, reason: '장중(마감 슬롯)' };
  }
  let reason = '장외 시간';
  if (early && et.minutes >= 780) reason = '조기폐장(13:00 ET) 이후';
  else if (et.minutes < 570) reason = '개장 전';
  else if (et.minutes >= 960) reason = '폐장 후';
  else reason = '점심 시간(실행 슬롯 아님)';
  return { ...base, isOpen: false, slot: null, slotKey: null, reason };
}

// ---------------------------------------------------------------------------
// 주문 계획
// ---------------------------------------------------------------------------
export interface PlannedOrder {
  ticker: string;
  side: 'BUY' | 'SELL';
  action: string;
  track: string;
  notional: number;
  price: number;
  qty?: number;
}

export interface PlanOptions {
  cashUsd: number;
  minOrderNotional: number;
  /** 0 이면 상한 없음. */
  maxOrderUsd: number;
  /** 포트폴리오 평가액(USD). 0·미지정이면 비중(drift) 검사를 건너뛴다. */
  navUsd?: number;
}

export interface SkippedOrder {
  ticker: string;
  side: 'BUY' | 'SELL';
  action: string;
  notional: number;
  reason: 'MIN_ORDER_USD' | 'DRIFT' | 'NO_PRICE';
}

/**
 * 매도 먼저, 매수는 남은 현금 안에서. 매도 대금은 같은 실행의 매수 재원으로 쓰지 않는다(보수적).
 * 미세 변동 가드 — `MIN_ORDER_USD`($50) 미만은 양쪽 모두 건너뛰고,
 * 매수는 포트폴리오 2% 미만이면 건너뛴다(수수료 누수 방지). 청산은 금액 하한만 본다.
 */
export function planOrdersDetailed(
  signals: GuruSignal[],
  prices: Record<string, number>,
  opts: PlanOptions,
): { orders: PlannedOrder[]; skipped: SkippedOrder[] } {
  const ranked = [...signals].sort((a, b) => Number(a.side === 'BUY') - Number(b.side === 'BUY'));
  const planned: PlannedOrder[] = [];
  const skipped: SkippedOrder[] = [];
  let cashLeft = Math.max(0, opts.cashUsd);
  const floor = Math.max(opts.minOrderNotional, MIN_ORDER_USD);

  for (const s of ranked) {
    const price = Number(s.price ?? prices[s.ticker] ?? 0);
    const buying = s.side === 'BUY';
    if (!(price > 0)) {
      skipped.push({ ticker: s.ticker, side: s.side, action: s.action, notional: 0, reason: 'NO_PRICE' });
      continue;
    }
    let notional = Number(s.amount ?? 0);
    if (buying && opts.maxOrderUsd > 0) notional = Math.min(notional, opts.maxOrderUsd);
    if (buying) notional = Math.min(notional, cashLeft);
    if (!(notional >= floor)) {
      skipped.push({
        ticker: s.ticker,
        side: s.side,
        action: s.action,
        notional: Math.round(notional * 100) / 100,
        reason: 'MIN_ORDER_USD',
      });
      continue;
    }
    if (buying && isDriftOrder(notional, opts.navUsd ?? 0)) {
      skipped.push({
        ticker: s.ticker,
        side: s.side,
        action: s.action,
        notional: Math.round(notional * 100) / 100,
        reason: 'DRIFT',
      });
      continue;
    }
    if (buying) cashLeft -= notional;
    planned.push({
      ticker: s.ticker,
      side: s.side,
      action: s.action,
      track: s.track,
      notional: Math.round(notional * 100) / 100,
      price,
      qty: s.shares ? Number(s.shares) : undefined,
    });
  }
  return { orders: planned, skipped };
}

/** 주문 계획(기존 호출부용) — 배열만 돌려준다. */
export function planOrders(signals: GuruSignal[], prices: Record<string, number>, opts: PlanOptions): PlannedOrder[] {
  return planOrdersDetailed(signals, prices, opts).orders;
}

// ---------------------------------------------------------------------------
// 상태 화해 — LIVE 에서는 브로커가 진실이다.
// ---------------------------------------------------------------------------
export function reconcileState(
  state: AutoTradeState,
  snapshot: BrokerSnapshot,
): { state: AutoTradeState; warnings: string[] } {
  const warnings: string[] = [];
  const byTicker = new Map(snapshot.positions.map((p) => [p.ticker.toUpperCase(), p]));
  const next: Position[] = [];
  const used = new Set<string>();

  for (const meta of state.positions) {
    const broker = byTicker.get(meta.ticker.toUpperCase());
    if (!broker || broker.qty <= 0) {
      warnings.push(`${meta.ticker} 보유가 브로커에 없어 상태에서 제거했습니다.`);
      continue;
    }
    used.add(meta.ticker.toUpperCase());
    next.push({
      ...meta,
      shares: broker.qty,
      entryPrice: broker.avgPrice > 0 ? broker.avgPrice : meta.entryPrice,
    });
  }

  for (const broker of snapshot.positions) {
    const key = broker.ticker.toUpperCase();
    if (used.has(key) || broker.qty <= 0) continue;
    next.push({
      id: `adopt_${key}_${Date.now().toString(36)}`,
      track: 'GURU_CLONE',
      ticker: broker.ticker,
      assetClass: guruAssetClassOf(broker.ticker),
      sector: guruSectorOf(broker.ticker),
      shares: broker.qty,
      entryPrice: broker.avgPrice > 0 ? broker.avgPrice : broker.marketValue / Math.max(broker.qty, 1e-9),
      stopLow: 0,
      trancheStep: 1,
    });
    warnings.push(`${broker.ticker} 는 상태에 없던 보유분이라 구루 클론으로 편입했습니다(다음 스캔에서 목표 비중으로 재조정).`);
  }

  return {
    state: {
      ...state,
      cashUsd: snapshot.cashUsd,
      hwm: Math.max(state.hwm, snapshot.equityUsd),
      positions: next,
    },
    warnings,
  };
}

// ---------------------------------------------------------------------------
// 실행
// ---------------------------------------------------------------------------
export interface RunInput {
  now: Date;
  provider: BrokerProvider;
  tradeMode: TradeMode;
  force: boolean;
  state: AutoTradeState;
  market: MarketData;
  /** 따라갈 구루 — 앱과 같은 `src/data/gurus.ts` 프로필. */
  guru: GuruProfile;
  /** 투자 비중(%) — 내 자금 중 이 전략에 넣는 비율. 나머지는 현금. */
  allocationPct: number;
  /**
   * 리스크 가드 — 앱 설정(auto-trade.config.json 의 risk)과 같은 값.
   * null/미지정이면 그 가드는 꺼진 것으로 본다.
   */
  risk?: {
    stopLossPct?: number | null;
    mddPct?: number | null;
    cooldownDays?: number;
  };
  /** LIVE 에서는 필수 — 시작 시 화해용. */
  broker?: BrokerSnapshot | null;
  adapter?: BrokerAdapter | null;
  /** 주문 전송 함수(테스트 주입). 없으면 adapter.submitOrder. */
  submit?: (intent: OrderIntent) => Promise<OrderResult>;
  caps: { minOrderNotional: number; maxOrderUsd: number };
  log?: (line: string) => void;
}

export interface OrderOutcome extends PlannedOrder {
  ok: boolean;
  status: string;
  orderId?: string;
  message: string;
  filledQty?: number;
  filledPrice?: number;
}

export interface PositionRow {
  ticker: string;
  track: string;
  shares: number;
  price: number;
  value: number;
  pnlPct: number;
}

export interface RunReport {
  provider: BrokerProvider;
  mode: TradeMode;
  forced: boolean;
  startedAt: string;
  finishedAt: string;
  session: SessionInfo;
  skipped: string | null;
  guruId: string;
  allocationPct: number;
  nav: number;
  cash: number;
  stockPct: number;
  cashPct: number;
  hwm: number;
  positions: PositionRow[];
  signals: number;
  intents: OrderOutcome[];
  /** 미세 변동·최소 금액 때문에 내보내지 않았거나, 현금이 모자라 건너뛴 주문. */
  skippedOrders: SkippedOrder[];
  /** 리스크 가드가 이번 실행에서 한 일. */
  risk: {
    stopLossPct: number | null;
    mddPct: number | null;
    drawdownPct: number;
    breached: boolean;
    stopLoss: string[];
    blockedBuys: number;
    cooldowns: string[];
  };
  warnings: string[];
}

export interface RunResult {
  state: AutoTradeState;
  report: RunReport;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

export async function runAutoTrade(input: RunInput): Promise<RunResult> {
  const log = input.log ?? (() => undefined);
  const startedAt = input.now.toISOString();
  const session = marketSession(input.now);
  const base: RunReport = {
    provider: input.provider,
    mode: input.tradeMode,
    forced: input.force,
    startedAt,
    finishedAt: startedAt,
    session,
    skipped: null,
    guruId: input.guru.id,
    allocationPct: input.allocationPct,
    nav: input.state.cashUsd,
    cash: input.state.cashUsd,
    stockPct: 0,
    cashPct: 100,
    hwm: input.state.hwm,
    positions: [],
    signals: 0,
    intents: [],
    skippedOrders: [],
    risk: {
      stopLossPct: null,
      mddPct: null,
      drawdownPct: 0,
      breached: false,
      stopLoss: [],
      blockedBuys: 0,
      cooldowns: [],
    },
    warnings: [],
  };

  const finish = (state: AutoTradeState, report: RunReport, reason: string | null): RunResult => {
    report.skipped = reason;
    report.finishedAt = new Date().toISOString();
    return { state, report };
  };

  if (!session.isOpen && !input.force) {
    log(`[skip] ${session.etDate} ${session.etTime} ET — ${session.reason}`);
    return finish(input.state, base, session.reason);
  }
  const slotKey = session.slotKey ?? `${session.etDate}:forced`;
  if (input.state.slotRuns[slotKey] && !input.force) {
    log(`[skip] ${slotKey} 는 이미 실행됨`);
    return finish(input.state, base, `${slotKey} 이미 실행됨`);
  }

  let state = input.state;
  const warnings: string[] = [];

  if (input.tradeMode === 'LIVE') {
    if (!input.broker) throw new Error('LIVE 실행에는 브로커 잔고 스냅샷이 필요합니다.');
    const rec = reconcileState(state, input.broker);
    state = rec.state;
    warnings.push(...rec.warnings);
  }

  const prices: Record<string, number> = {};
  const quotes: Record<string, GuruQuoteView | undefined> = {};
  for (const [ticker, q] of Object.entries(input.market.quotes)) {
    if (q && q.price > 0) {
      prices[ticker] = q.price;
      quotes[ticker] = { price: q.price };
    }
  }

  const navBefore = portfolioValue(state.cashUsd, state.positions, prices);
  // 리스크 가드 — 앱과 같은 기준(전일 고점 대비 낙폭, 평단 대비 손절선, 손절 쿨다운).
  const stopLossPct = Number.isFinite(input.risk?.stopLossPct as number) ? Number(input.risk?.stopLossPct) : null;
  const mddPct = Number.isFinite(input.risk?.mddPct as number) ? Number(input.risk?.mddPct) : null;
  const dd = drawdownPct(navBefore, state.hwm);
  const breached = mddPct !== null && -dd >= mddPct;
  const cooldownDays = Number.isFinite(input.risk?.cooldownDays as number)
    ? Number(input.risk?.cooldownDays)
    : STOP_COOLDOWN_DAYS;
  const cooldowns = activeCooldowns(state.stoppedOut ?? {}, input.now.getTime());
  const plan = planGuruClone({
    cash: state.cashUsd,
    positions: state.positions,
    quotes,
    targets: guruTargets(input.guru, input.allocationPct),
    allocationRatio: input.allocationPct / 100,
    now: input.now,
    risk: {
      stopLossPct,
      blockBuys: breached,
      noBuy: cooldowns.map((c) => c.ticker),
    },
  });
  base.signals = plan.signals.length;
  base.risk = {
    stopLossPct,
    mddPct,
    drawdownPct: round2(dd),
    breached,
    stopLoss: plan.risk.stopLoss.map((x) => x.ticker),
    blockedBuys: plan.risk.blockedBuyCount,
    cooldowns: plan.risk.cooldownSkipped,
  };
  if (breached) {
    log(`[risk] 낙폭 ${dd.toFixed(2)}% — MDD 한도 ${mddPct}% 도달, 신규 매수 차단`);
  }
  for (const s of plan.risk.stopLoss) log(`[risk] 손절 ${s.ticker} ${s.pnlPct}% → 매도 $${s.amount}`);

  const liveCash = input.tradeMode === 'LIVE' && input.broker ? input.broker.cashUsd : state.cashUsd;
  const planOrdersResult = planOrdersDetailed(plan.signals, prices, {
    // DRY_RUN 은 계획이 이미 현금 한도를 지킨 결과를 그대로 기록한다(이중 삭감 방지).
    cashUsd: input.tradeMode === 'LIVE' ? liveCash : Number.MAX_SAFE_INTEGER,
    minOrderNotional: input.caps.minOrderNotional,
    maxOrderUsd: input.tradeMode === 'LIVE' ? input.caps.maxOrderUsd : 0,
    navUsd: navBefore,
  });
  const planned = planOrdersResult.orders;
  base.skippedOrders = planOrdersResult.skipped;
  for (const s of planOrdersResult.skipped) {
    log(
      s.reason === 'DRIFT'
        ? `[skip] ${s.side} ${s.ticker} $${s.notional} — 비중 2% 미만(미세 변동)`
        : s.reason === 'MIN_ORDER_USD'
          ? `[skip] ${s.side} ${s.ticker} $${s.notional} — 최소 주문 $${MIN_ORDER_USD} 미만`
          : `[skip] ${s.side} ${s.ticker} — ${s.reason}`,
    );
  }

  const submit = input.submit ?? (input.adapter ? (i: OrderIntent) => input.adapter!.submitOrder(i) : null);
  const outcomes: OrderOutcome[] = [];

  for (const order of planned) {
    if (input.tradeMode === 'DRY_RUN') {
      outcomes.push({
        ...order,
        ok: true,
        status: 'SIMULATED',
        message: 'DRY_RUN — 주문을 보내지 않았습니다.',
      });
      log(`[dry-run] ${order.side} ${order.ticker} $${order.notional}`);
      continue;
    }
    if (!submit) throw new Error('LIVE 실행에는 브로커 어댑터가 필요합니다.');
    const intent: OrderIntent = {
      broker: input.adapter?.broker ?? providerBrokerId(input.provider),
      ticker: order.ticker,
      side: order.side,
      notionalAmount: order.notional,
      track: order.track,
      reason: order.action,
    };
    const result = await submit(intent);
    outcomes.push({
      ...order,
      ok: result.ok,
      status: result.status,
      orderId: result.orderId,
      message: result.message,
      filledQty: result.qty,
      filledPrice: result.price,
    });
    log(`[${result.status}] ${order.side} ${order.ticker} $${order.notional} — ${result.message}`);
    // KIS 레이트리밋(초당 20건) 여유.
    await new Promise((r) => setTimeout(r, 180));
  }

  // 전송한 주문을 상태(모의 원장)에도 같은 금액으로 반영한다 — 다음 실행의 계획이 현실과 맞도록.
  let live = { cash: state.cashUsd, positions: state.positions };
  for (const o of outcomes) {
    const res = applyGuruSignal(live, {
      side: o.side,
      track: 'GURU_CLONE',
      ticker: o.ticker,
      amount: o.notional,
      price: o.price,
      prices,
      at: new Date().toISOString(),
    });
    if (res.ok && res.amount > 0) live = { cash: res.cash, positions: res.positions };
  }

  // 손절로 실제 매도된 종목은 쿨다운에 넣는다(앱 Book.stoppedOut 과 같은 규칙).
  const stoppedOut: Record<string, { at: number; price?: number }> = { ...(state.stoppedOut ?? {}) };
  for (const o of outcomes) {
    const isStop = o.ok && plan.risk.stopLoss.some((x) => x.ticker === o.ticker);
    if (isStop) stoppedOut[o.ticker] = { at: input.now.getTime(), price: o.filledPrice ?? o.price };
  }
  const cooldownCutoff = input.now.getTime() - cooldownDays * 24 * 3600 * 1000;
  for (const [ticker, v] of Object.entries(stoppedOut)) {
    if (!Number.isFinite(v?.at) || v.at < cooldownCutoff) delete stoppedOut[ticker];
  }

  const nowIso = new Date().toISOString();
  const orders = [
    ...state.orders,
    ...outcomes.map((o) => ({
      at: nowIso,
      ticker: o.ticker,
      side: o.side,
      action: o.action,
      track: o.track,
      notional: o.notional,
      qty: o.filledQty ?? o.qty,
      price: o.filledPrice ?? o.price,
      status: o.status,
      ok: o.ok,
      orderId: o.orderId,
      message: o.message,
    })),
  ].slice(-200);

  const nav = portfolioValue(live.cash, live.positions, prices);
  const stock = nav > 0 ? portfolioValue(0, live.positions, prices) : 0;
  const nextState: AutoTradeState = {
    ...state,
    cashUsd: live.cash,
    positions: live.positions,
    hwm: Math.max(state.hwm, nav),
    stoppedOut,
    slotRuns: pruneSlots({ ...state.slotRuns, [slotKey]: nowIso }, input.now),
    lastRunAt: nowIso,
    orders,
  };

  const report: RunReport = {
    ...base,
    nav: round2(nav),
    cash: round2(live.cash),
    stockPct: round2(nav > 0 ? (stock / nav) * 100 : 0),
    cashPct: round2(nav > 0 ? (live.cash / nav) * 100 : 100),
    hwm: round2(nextState.hwm),
    positions: live.positions.map((p) => {
      const price = prices[p.ticker] ?? p.entryPrice;
      return {
        ticker: p.ticker,
        track: p.track,
        shares: Math.round(p.shares * 10000) / 10000,
        price,
        value: round2(p.shares * price),
        pnlPct: p.entryPrice > 0 ? round2(((price - p.entryPrice) / p.entryPrice) * 100) : 0,
      };
    }),
    intents: outcomes,
    warnings,
  };
  return finish(nextState, report, null);
}

function pruneSlots(slots: Record<string, string>, now: Date): Record<string, string> {
  const cutoff = now.getTime() - 7 * 24 * 3600 * 1000;
  return Object.fromEntries(
    Object.entries(slots).filter(([, iso]) => {
      const t = Date.parse(iso);
      return Number.isFinite(t) && t >= cutoff;
    }),
  );
}

export function providerBrokerId(provider: BrokerProvider) {
  return provider === 'alpaca_live'
    ? 'ALPACA_LIVE'
    : provider === 'alpaca_paper'
      ? 'ALPACA_PAPER'
      : provider === 'kis_live'
        ? 'KIS_LIVE'
        : 'KIS_PAPER';
}

// ---------------------------------------------------------------------------
// 사람이 읽는 요약 (GitHub Actions Step Summary)
// ---------------------------------------------------------------------------
export function renderSummary(report: RunReport, detail: 'full' | 'minimal' = 'full'): string {
  const lines: string[] = [];
  const mode = report.mode === 'LIVE' ? '🔴 LIVE' : '🧪 DRY_RUN';
  lines.push(`# ApexQuant guru auto-trade · ${mode}`);
  lines.push('');
  lines.push(
    `**Guru** \`${report.guruId}\` · **alloc** ${report.allocationPct}% · **Provider** \`${report.provider}\` · **ET** ${report.session.etDate} ${report.session.etTime} · **slot** ${report.session.slot ?? '—'}`,
  );
  lines.push('');
  if (report.skipped) {
    lines.push(`> ⏭️ 건너뜀 — ${report.skipped}`);
    lines.push('');
    return lines.join('\n');
  }
  if (detail === 'minimal') {
    // 공개 저장소의 Actions 로그·요약에는 금액과 종목을 남기지 않는다.
    lines.push('| 항목 | 값 |');
    lines.push('|---|---|');
    lines.push(`| Guru | ${report.guruId} |`);
    lines.push(`| Allocation | ${report.allocationPct}% |`);
    lines.push(`| Positions | ${report.positions.length} |`);
    lines.push(`| Signals | ${report.signals} |`);
    lines.push(`| Orders | ${report.intents.length} |`);
    lines.push(`| Risk | SL ${report.risk.stopLossPct === null ? 'off' : 'on'} · MDD ${report.risk.mddPct === null ? 'off' : 'on'} · DD ${report.risk.drawdownPct.toFixed(2)}% · breaker ${report.risk.breached ? 'ON' : 'off'} |`);
    lines.push('');
    lines.push('## 주문 상태');
    if (!report.intents.length) lines.push('_시그널 없음_');
    else for (const o of report.intents) lines.push(`- ${o.side} \`${o.ticker}\` — ${o.status}`);
    if (report.warnings.length) {
      lines.push('');
      lines.push(`> ⚠️ 경고 ${report.warnings.length}건 — 상세는 상태 파일과 앱 로그에서 확인하세요.`);
    }
    lines.push('');
    lines.push(`_detail=minimal · started ${report.startedAt}_`);
    return lines.join('\n');
  }
  lines.push('| 항목 | 값 |');
  lines.push('|---|---|');
  lines.push(`| NAV | $${report.nav.toLocaleString('en-US')} |`);
  lines.push(`| Cash | $${report.cash.toLocaleString('en-US')} (${report.cashPct.toFixed(1)}%) |`);
  lines.push(`| Stock | ${report.stockPct.toFixed(1)}% (target ${report.allocationPct}%) |`);
  lines.push(`| HWM | $${report.hwm.toLocaleString('en-US')} |`);
  lines.push(`| Signals | ${report.signals} |`);
  lines.push('');
  lines.push('## 포지션');
  if (!report.positions.length) lines.push('_없음_');
  else {
    lines.push('| Ticker | Shares | Price | Value | P&L |');
    lines.push('|---|---:|---:|---:|---:|');
    for (const p of report.positions) {
      lines.push(`| ${p.ticker} | ${p.shares} | $${p.price.toFixed(2)} | $${p.value.toLocaleString('en-US')} | ${p.pnlPct >= 0 ? '+' : ''}${p.pnlPct.toFixed(2)}% |`);
    }
  }
  lines.push('');
  lines.push('## 리스크 가드');
  lines.push(
    `| Stop-loss | MDD | DD now | Breaker | Exits | Held back |\n|---|---|---:|---|---:|---:|\n| ${report.risk.stopLossPct === null ? 'off' : `−${report.risk.stopLossPct}%`} | ${report.risk.mddPct === null ? 'off' : `−${report.risk.mddPct}%`} | ${report.risk.drawdownPct.toFixed(2)}% | ${report.risk.breached ? 'ON' : 'off'} | ${report.risk.stopLoss.length} | ${report.risk.blockedBuys} |`,
  );
  if (report.risk.stopLoss.length) lines.push(`\n- 손절 매도: ${report.risk.stopLoss.join(', ')}`);
  if (report.risk.cooldowns.length) lines.push(`- 쿨다운(재매수 금지): ${report.risk.cooldowns.join(', ')}`);
  lines.push('');
  lines.push('## 주문');
  if (!report.intents.length) lines.push('_시그널 없음_');
  else {
    lines.push('| Side | Ticker | Action | Notional | Status | Order |');
    lines.push('|---|---|---|---:|---|---|');
    for (const o of report.intents) {
      lines.push(`| ${o.side} | ${o.ticker} | ${o.action} | $${o.notional.toLocaleString('en-US')} | ${o.status} | ${o.orderId ?? '—'} |`);
    }
    lines.push('');
    for (const o of report.intents) lines.push(`- \`${o.ticker}\` ${o.message}`);
  }
  if (report.skippedOrders.length) {
    lines.push('');
    lines.push('## 건너뛴 주문 (미세 변동 · 최소 금액)');
    for (const s of report.skippedOrders) {
      lines.push(`- ${s.side} \`${s.ticker}\` $${s.notional.toLocaleString('en-US')} — ${s.reason}`);
    }
  }
  if (report.warnings.length) {
    lines.push('');
    lines.push('## 경고');
    for (const w of report.warnings) lines.push(`- ${w}`);
  }
  lines.push('');
  lines.push(`_started ${report.startedAt} · finished ${report.finishedAt}_`);
  return lines.join('\n');
}
