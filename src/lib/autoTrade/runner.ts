/**
 * 무인 자동매매 러너 — GitHub Actions 크론이 부르는 순수 로직.
 *
 * ■ 기본(출시) 러너 — `scripts/auto_trade.ts` 의 STRATEGY 기본값 TRIPLE 이 이 파일을 쓴다.
 *   엔진은 src/engine/tripleEngine.ts(앱과 같은 코드) 하나뿐이다.
 *   `STRATEGY=ALLIN` 배치(실험·레거시)는 이 파일이 아니라 allInRunner.ts 로 간다.
 *   이 러너와 allInRunner 는 세션 판정·상태 파일·주문 로그 타입만 공유한다.
 *
 * · 시장 세션(미국 동부시간·휴장일·조기폐장)을 판정하고, 같은 슬롯은 하루 한 번만 돈다.
 * · TripleEngine 을 저장된 종이계좌 상태로 복원해 스캔하고, 시그널을 주문 의도로 바꾼다.
 * · DRY_RUN 은 주문을 보내지 않고 의도만 감사 로그에 남긴다. LIVE 만 어댑터로 전송한다.
 * · 매도 주문을 먼저 보내고, 매수는 보유 현금·주문 상한 안에서만 보낸다.
 * · 파일·네트워크·비밀값은 이 모듈에 없다(CLI 가 주입한다) — 단위 테스트가 쉽도록.
 */
import {
  DRIFT_THRESHOLD,
  MIN_ORDER_USD,
  defaultStrategyConfig,
  type AssetClass,
  type BtcCycleAction,
  type EngineEvent,
  type Position,
  type StrategyConfig,
  type Track,
} from '../../engine/tripleEngine';
import { BY_TICKER } from '../../data/universe';
import type { MarketData } from '../quotes';
import { isActionable, isBuyEvent, quarterLabelOf, type RegimeInfo } from '../strategy';
import type { BrokerAdapter, OrderIntent, OrderResult } from '../broker';
import { hasRiskCapabilities } from '../broker';
import { DEFAULT_RISK_LIMITS, RiskGate, type RiskLedger, type RiskLimits, type RiskRejectCode } from '../risk';
import {
  BrokerVenue,
  DryRunVenue,
  resolveVenue,
  venueFromSubmit,
  type ExecutionVenue,
  type VenueOrder,
} from '../../execution';
import {
  TripleStrategy,
  planFromSignals,
  signalsFromEvents,
  type PlanOptions,
  type PlannedOrder,
  type SkippedOrder,
} from '../../strategy';

export type { PlanOptions, PlannedOrder, SkippedOrder };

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
  version: 1;
  cashUsd: number;
  positions: Position[];
  hwm: number;
  lastAccrualDay: string | null;
  /** 'YYYY-MM-DD:open' → 마지막 실행 시각(ISO). 같은 슬롯 중복 실행 방지. */
  slotRuns: Record<string, string>;
  lastRunAt: string | null;
  createdAt: string;
  orders: OrderLog[];
  /** 연초 NAV — 자동매매 상태 기록용. */
  yearStartNav?: number;
  yearStartYear?: number;
  /** 폐지된 영구 보유(25%) 트랙을 심은 해 — 옛 상태 호환용. */
  foreverTechYear?: number;
  /** 일일 주문 카운터(리스크 게이트) — 다음 실행으로 이어진다. */
  risk?: RiskLedger;
}

export function emptyState(cashUsd: number, now = new Date()): AutoTradeState {
  return {
    version: 1,
    cashUsd,
    positions: [],
    hwm: cashUsd,
    lastAccrualDay: null,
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
// 계획 계산은 전략 모듈(src/strategy/triple.ts `planFromSignals`) 하나에 있다.
// 여기 남은 두 함수는 예전 호출부(테스트·스크립트) 호환용 얇은 껍데기다.
export function planOrders(
  events: EngineEvent[],
  prices: Record<string, number>,
  opts: PlanOptions,
): PlannedOrder[] {
  return planOrdersDetailed(events, prices, opts).orders;
}

export function planOrdersDetailed(
  events: EngineEvent[],
  prices: Record<string, number>,
  opts: PlanOptions,
): { orders: PlannedOrder[]; skipped: SkippedOrder[] } {
  return planFromSignals(signalsFromEvents(events, prices), prices, opts);
}

// ---------------------------------------------------------------------------
// 상태 화해 — LIVE 에서는 브로커가 진실이다.
// ---------------------------------------------------------------------------
export function inferTrack(ticker: string): { track: Track; assetClass: AssetClass; sector: string } {
  const seed = BY_TICKER[ticker];
  if (seed?.sector === 'VACCINE_BIO') {
    return { track: 'PANDEMIC_VACCINE', assetClass: seed.assetClass, sector: seed.sector };
  }
  return { track: 'LONG_400X', assetClass: seed?.assetClass ?? 'EQUITY', sector: seed?.sector ?? 'GENERAL' };
}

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
    const inferred = inferTrack(broker.ticker);
    next.push({
      id: `adopt_${key}_${Date.now().toString(36)}`,
      track: inferred.track,
      ticker: broker.ticker,
      assetClass: inferred.assetClass,
      sector: inferred.sector,
      shares: broker.qty,
      entryPrice: broker.avgPrice > 0 ? broker.avgPrice : broker.marketValue / Math.max(broker.qty, 1e-9),
      stopLow: 0,
      trancheStep: 1,
    });
    warnings.push(`${broker.ticker} 는 앱 상태에 없던 보유분이라 ${inferred.track} 로 편입했습니다(수동 확인 권장).`);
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
  /** LIVE 에서는 필수 — 시작 시 화해용. */
  broker?: BrokerSnapshot | null;
  adapter?: BrokerAdapter | null;
  /** 주문 집행 창구(테스트 주입·LEAN 교체 지점). 없으면 adapter 로 만든다. */
  venue?: ExecutionVenue;
  /** 예전 호출부 호환 — submit 만 주면 venue 로 감싼다. */
  submit?: (intent: OrderIntent) => Promise<OrderResult>;
  caps: { minOrderNotional: number; maxOrderUsd: number };
  /** 주문 전 리스크 한도·확인 상태. 없으면 기본 한도(드라이런 안전값). */
  risk?: {
    limits?: RiskLimits;
    liveConfirmed?: boolean;
    /** 실계좌(진짜 돈)인가. 기본: provider 가 *_live 이고 mode=LIVE. */
    realMoney?: boolean;
  };
  config?: StrategyConfig;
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

/** 리스크 게이트가 막은 주문 — 사유 코드까지 남겨 테스트·로그로 검증한다. */
export interface RejectedOrder {
  ticker: string;
  side: 'BUY' | 'SELL';
  action: string;
  notional: number;
  price: number;
  code: RiskRejectCode;
  detail: string;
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
  nav: number;
  cash: number;
  hwm: number;
  regime: RegimeInfo | null;
  vix: number;
  btcRule: BtcCycleAction | null;
  leader: string | null;
  runnerUp: string | null;
  candidates: number;
  positions: PositionRow[];
  events: number;
  intents: OrderOutcome[];
  /** 미세 변동·최소 금액 때문에 내보내지 않은 주문(2026-12-13 가드). */
  skippedOrders: SkippedOrder[];
  /** 리스크 게이트가 막은 주문(사유 코드 포함, 2026-12-14). */
  rejectedOrders: RejectedOrder[];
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
    nav: input.state.cashUsd,
    cash: input.state.cashUsd,
    hwm: input.state.hwm,
    regime: null,
    vix: 0,
    btcRule: null,
    leader: null,
    runnerUp: null,
    candidates: 0,
    positions: [],
    events: 0,
    intents: [],
    skippedOrders: [],
    rejectedOrders: [],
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

  const market = input.market;
  const cfg = input.config ?? defaultStrategyConfig(Math.max(1000, state.cashUsd + state.positions.reduce((s, p) => s + p.shares * p.entryPrice, 0)));
  const etDate = session.etDate;
  const year = Number(etDate.slice(0, 4));
  const accrued = state.lastAccrualDay !== etDate;

  // 판단은 전략 모듈 하나 — 백테스트(scripts/backtest/sim.ts)와 같은 evaluate 경로를 탄다.
  // 버핏식 매도(5배 익절 · 고평가 절반 · 해자 붕괴)도 이 step 안에서 판정된다.
  const strategy = TripleStrategy.fromState(cfg, state.cashUsd, state.positions, { hwmFloor: state.hwm });
  const evaluation = strategy.evaluate({
    market,
    now: input.now,
    year,
    quarterLabel: quarterLabelOf(input.now),
    isQuarterEnd: false,
    accrueInterest: accrued,
  });
  const engine = strategy.engine;
  const prices = evaluation.prices;
  const regime = evaluation.regime;
  const navForPlan = engine.portfolioValue(prices);

  const yearStartNav =
    state.yearStartYear === year && typeof state.yearStartNav === 'number'
      ? state.yearStartNav
      : navForPlan;

  const liveCash = input.tradeMode === 'LIVE' && input.broker ? input.broker.cashUsd : engine.cash;
  const plan = planFromSignals(evaluation.signals, prices, {
    // DRY_RUN 은 엔진이 이미 현금·트랙 한도를 지킨 결과를 그대로 기록한다(이중 삭감 방지).
    cashUsd: input.tradeMode === 'LIVE' ? liveCash : Number.MAX_SAFE_INTEGER,
    minOrderNotional: input.caps.minOrderNotional,
    maxOrderUsd: input.tradeMode === 'LIVE' ? input.caps.maxOrderUsd : 0,
    navUsd: navForPlan,
  });
  const planned = plan.orders;
  base.skippedOrders = plan.skipped;
  for (const s of plan.skipped) {
    log(
      s.reason === 'DRIFT'
        ? `[skip] ${s.side} ${s.ticker} $${s.notional} — 비중 ${(DRIFT_THRESHOLD * 100).toFixed(0)}% 미만(미세 변동)`
        : s.reason === 'MIN_ORDER_USD'
          ? `[skip] ${s.side} ${s.ticker} $${s.notional} — 최소 주문 $${MIN_ORDER_USD} 미만`
          : `[skip] ${s.side} ${s.ticker} — ${s.reason}`,
    );
  }

  // 집행 창구 — 테스트는 submit 주입, 실거래는 브로커 어댑터를 감싼 venue, LEAN 은 나중에 교체.
  const venue: ExecutionVenue =
    input.venue ??
    (input.submit
      ? venueFromSubmit(
          async (o: VenueOrder) => {
            const r = await input.submit!({
              broker: input.adapter?.broker ?? providerBrokerId(input.provider),
              ticker: o.ticker,
              side: o.side,
              notionalAmount: o.notional,
              qty: o.qty,
              track: o.track,
              reason: o.reason,
            });
            return { ok: r.ok, status: r.status, message: r.message, orderId: r.orderId, qty: r.qty, price: r.price, notional: r.notional };
          },
          // KIS 는 정수 주만 받는다 — 게이트가 실제 나갈 수량으로 검사하도록 알려 준다.
          { name: input.provider, live: input.tradeMode === 'LIVE', integerShares: input.provider.startsWith('kis') },
        )
      : input.adapter
        ? new BrokerVenue(input.adapter)
        : new DryRunVenue());

  // 리스크 게이트 — 주문 직전에 잔고·최소주문·호가단위·수량·일일 한도·중복을 본다.
  const limits = input.risk?.limits ?? DEFAULT_RISK_LIMITS;
  const gate = new RiskGate(limits, etDate, state.risk);
  const realMoney = input.risk?.realMoney ?? (input.provider === 'kis_live' || input.provider === 'alpaca_live');
  const liveConfirmed = input.risk?.liveConfirmed ?? false;
  const caps = input.adapter && hasRiskCapabilities(input.adapter) ? input.adapter : null;
  let openOrders: Awaited<ReturnType<NonNullable<typeof caps>['getOpenOrders']>>['orders'] = [];
  if (input.tradeMode === 'LIVE' && caps) {
    const open = await caps.getOpenOrders();
    if (open.ok) openOrders = open.orders;
    else warnings.push(`미체결 조회 실패로 중복 주문 검사를 건너뜁니다: ${open.error ?? 'unknown'}`);
  }

  const outcomes: OrderOutcome[] = [];
  for (const order of planned) {
    // 브로커가 정수 주만 받으면 실제 나갈 수량으로 검사한다.
    const qty = venue.integerShares ? Math.floor(order.notional / order.price) : order.qty;
    const held = state.positions.find((p) => p.ticker === order.ticker);
    let orderableQty: number | null | undefined;
    if (order.side === 'BUY' && input.tradeMode === 'LIVE' && caps) {
      const o = await caps.getOrderableQty({ ticker: order.ticker, side: 'BUY', price: order.price });
      orderableQty = o.ok && o.info ? o.info.qty : null;
    }
    const decision = gate.check(
      {
        ticker: order.ticker,
        side: order.side,
        price: order.price,
        referencePrice: order.price,
        notional: order.notional,
        qty,
        integerQty: venue.integerShares,
        market: /^\d{6}$/.test(order.ticker) ? 'KR' : 'US',
      },
      {
        mode: input.tradeMode,
        liveConfirmed,
        realMoney,
        navUsd: navForPlan,
        cashUsd: liveCash,
        heldQty: held?.shares,
        heldValueUsd: held ? held.shares * (prices[order.ticker] ?? order.price) : 0,
        orderableQty,
        openOrders,
      },
    );
    if (!decision.allowed) {
      base.rejectedOrders.push({
        ticker: order.ticker,
        side: order.side,
        action: order.action,
        notional: order.notional,
        price: order.price,
        code: decision.code ?? 'INVALID_ORDER',
        detail: decision.detail,
      });
      log(`[rejected:${decision.code}] ${order.side} ${order.ticker} $${order.notional} — ${decision.detail}`);
      continue;
    }

    const result = await venue.submit({
      ticker: order.ticker,
      side: order.side,
      qty: decision.qty,
      notional: decision.notional ?? order.notional,
      price: decision.price ?? order.price,
      track: order.track,
      reason: order.action,
    });
    outcomes.push({
      ...order,
      notional: decision.notional ?? order.notional,
      qty: decision.qty ?? order.qty,
      ok: result.ok,
      status: result.status,
      orderId: result.orderId,
      message: result.message,
      filledQty: result.qty,
      filledPrice: result.price,
    });
    log(`[${result.status}] ${order.side} ${order.ticker} $${order.notional} — ${result.message}`);
    // KIS 레이트리밋(초당 20건) 여유 — 주입 venue(테스트)는 기다리지 않는다.
    if (!input.submit) await new Promise((r) => setTimeout(r, 180));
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

  const nav = engine.portfolioValue(prices);
  const nextState: AutoTradeState = {
    ...state,
    cashUsd: engine.cash,
    positions: engine.positions,
    hwm: Math.max(state.hwm, nav),
    lastAccrualDay: accrued ? etDate : state.lastAccrualDay,
    slotRuns: pruneSlots({ ...state.slotRuns, [slotKey]: nowIso }, input.now),
    lastRunAt: nowIso,
    orders,
    yearStartNav,
    yearStartYear: year,
    foreverTechYear: state.foreverTechYear,
    risk: gate.state,
  };

  const report: RunReport = {
    ...base,
    nav: round2(nav),
    cash: round2(engine.cash),
    hwm: round2(nextState.hwm),
    regime,
    vix: round2(market.vix.price),
    btcRule: evaluation.btcRule,
    leader: evaluation.leader,
    runnerUp: evaluation.runnerUp,
    candidates: evaluation.candidates,
    positions: engine.positions.map((p) => {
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
    events: evaluation.signals.length,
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
  lines.push(`# ApexQuant auto-trade · ${mode}`);
  lines.push('');
  lines.push(`**Provider** \`${report.provider}\` · **ET** ${report.session.etDate} ${report.session.etTime} · **slot** ${report.session.slot ?? '—'}`);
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
    lines.push(`| Regime | ${report.regime?.regime ?? '—'} |`);
    lines.push(`| Positions | ${report.positions.length} |`);
    lines.push(`| Engine events | ${report.events} |`);
    lines.push(`| Orders | ${report.intents.length} |`);
    if (report.rejectedOrders.length) lines.push(`| Rejected (risk) | ${report.rejectedOrders.length} |`);
    lines.push('');
    lines.push('## 주문 상태');
    if (!report.intents.length) lines.push('_시그널 없음_');
    else for (const o of report.intents) lines.push(`- ${o.side} \`${o.ticker}\` — ${o.status}`);
    for (const r of report.rejectedOrders) lines.push(`- ${r.side} \`${r.ticker}\` — 위험 거부 ${r.code}`);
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
  lines.push(`| Cash | $${report.cash.toLocaleString('en-US')} |`);
  lines.push(`| HWM | $${report.hwm.toLocaleString('en-US')} |`);
  lines.push(`| Regime | ${report.regime?.regime ?? '—'} (S&P vs 200d ${report.regime ? report.regime.spxVsMa200Pct.toFixed(1) : '—'}%, VIX ${report.vix}) |`);
  lines.push(`| Sector leader | ${report.leader ?? '—'} / ${report.runnerUp ?? '—'} |`);
  lines.push(`| BTC cycle | ${report.btcRule ?? '—'} |`);
  lines.push(`| Candidates | ${report.candidates} |`);
  lines.push(`| Engine events | ${report.events} |`);
  lines.push('');
  lines.push('## 포지션');
  if (!report.positions.length) lines.push('_없음_');
  else {
    lines.push('| Ticker | Track | Shares | Price | Value | P&L |');
    lines.push('|---|---|---:|---:|---:|---:|');
    for (const p of report.positions) {
      lines.push(`| ${p.ticker} | ${p.track} | ${p.shares} | $${p.price.toFixed(2)} | $${p.value.toLocaleString('en-US')} | ${p.pnlPct >= 0 ? '+' : ''}${p.pnlPct.toFixed(2)}% |`);
    }
  }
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
  if (report.rejectedOrders.length) {
    lines.push('');
    lines.push('## 위험 거부 (주문 안 나감)');
    for (const r of report.rejectedOrders) {
      lines.push(`- ${r.side} \`${r.ticker}\` $${r.notional.toLocaleString('en-US')} — **${r.code}** ${r.detail}`);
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
