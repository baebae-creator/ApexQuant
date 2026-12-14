/**
 * TripleEngine 전략 — 앱·백테스트·무인 러너가 **모두 이 클래스**를 지나간다.
 *
 * 이전(apk-17까지): 러너(src/lib/autoTrade/runner.ts)가 엔진을 직접 세워 step() 을 부르고,
 * 백테스트(scripts/backtest/sim.ts)는 같은 엔진을 다른 코드로 세워 step() 을 불렀다.
 * 두 곳의 입력 조립이 조금씩 달라도 아무도 몰랐다 — 지금은 evaluate() 하나로 모았다.
 *
 *   러너     : TripleStrategy.evaluate({ market, now, year, quarterLabel })   ← 시세 → 입력 조립 포함
 *   백테스트 : TripleStrategy.evaluateSnapshots({ snapshots, prices, ... })     ← 일봉으로 만든 입력
 *
 * 두 경로 모두 마지막에 `decide()` 를 지나므로 판단·신호 생성 코드는 한 벌뿐이다.
 */
import {
  GuruPickTripleEngine,
  isDriftOrder,
  MIN_ORDER_USD,
  type BtcCycleAction,
  type EngineEvent,
  type Position,
  type StrategyConfig,
} from '../engine/tripleEngine';
import type { MarketSnapshot, RawMarketRecord } from '../engine/tripleEngine';
import type { MarketData } from '../lib/quotes';
import { buildRecords, buildSnapshots, isActionable, isBuyEvent, quarterLabelOf, regimeOf, type RegimeInfo } from '../lib/strategy';
import type { Strategy, StrategyResult, StrategySignal } from './types';

// ---------------------------------------------------------------------------
// 신호 · 주문 계획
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

export type SkipReason = 'MIN_ORDER_USD' | 'DRIFT' | 'NO_PRICE';

export interface SkippedOrder {
  ticker: string;
  side: 'BUY' | 'SELL';
  action: string;
  notional: number;
  reason: SkipReason;
}

/** 엔진 이벤트 → 전략 신호. 가격을 못 찾으면 그 신호는 버린다(주문 불가). */
export function signalsFromEvents(
  events: EngineEvent[],
  prices: Record<string, number>,
): StrategySignal[] {
  const out: StrategySignal[] = [];
  for (const e of events) {
    if (!isActionable(e)) continue;
    // 가격을 모르는 신호도 남긴다 — 계획 단계에서 NO_PRICE 로 걸러 로그·요약에 남기기 위해서다.
    const price = Number(e.price ?? prices[e.ticker] ?? 0);
    const side: 'BUY' | 'SELL' = isBuyEvent(e) ? 'BUY' : 'SELL';
    const notional = side === 'BUY' ? Number(e.amount ?? 0) : Number(e.shares ?? 0) * price;
    out.push({
      ticker: e.ticker,
      side,
      action: e.action,
      track: String(e.track),
      price,
      notional,
      qty: e.shares ? Number(e.shares) : undefined,
      raw: e,
    });
  }
  return out;
}

/**
 * 신호 → 주문 계획. 매도 먼저, 매수는 남은 현금 안에서.
 * 매도 대금은 같은 실행의 매수 재원으로 쓰지 않는다(보수적).
 * `MIN_ORDER_USD`($50) 미만은 양쪽 모두 건너뛰고, 매수는 `DRIFT_THRESHOLD`(2%) 미만이면 건너뛴다.
 */
export function planFromSignals(
  signals: StrategySignal[],
  prices: Record<string, number>,
  opts: PlanOptions,
): { orders: PlannedOrder[]; skipped: SkippedOrder[] } {
  const ranked = [...signals].sort((a, b) => {
    const rank = (s: StrategySignal) => (s.side === 'BUY' ? 1 : 0);
    return rank(a) - rank(b);
  });
  const planned: PlannedOrder[] = [];
  const skipped: SkippedOrder[] = [];
  let cashLeft = Math.max(0, opts.cashUsd);
  const floor = Math.max(opts.minOrderNotional, MIN_ORDER_USD);

  for (const s of ranked) {
    const price = Number(s.price ?? prices[s.ticker] ?? 0);
    if (!(price > 0)) {
      skipped.push({ ticker: s.ticker, side: s.side, action: s.action, notional: 0, reason: 'NO_PRICE' });
      continue;
    }
    const buying = s.side === 'BUY';
    let notional = Number(s.notional ?? 0);
    if (buying && opts.maxOrderUsd > 0) notional = Math.min(notional, opts.maxOrderUsd);
    if (buying) notional = Math.min(notional, cashLeft);
    if (!(notional >= floor)) {
      skipped.push({ ticker: s.ticker, side: s.side, action: s.action, notional: Math.round(notional * 100) / 100, reason: 'MIN_ORDER_USD' });
      continue;
    }
    if (buying && isDriftOrder(notional, opts.navUsd ?? 0)) {
      skipped.push({ ticker: s.ticker, side: s.side, action: s.action, notional: Math.round(notional * 100) / 100, reason: 'DRIFT' });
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
      qty: s.qty,
    });
  }
  return { orders: planned, skipped };
}

// ---------------------------------------------------------------------------
// 평가입력 · 결과
// ---------------------------------------------------------------------------
export interface TripleEvaluateInput {
  /** 실시간 시세 묶음(러너·앱). */
  market: MarketData;
  now: Date;
  year: number;
  quarterLabel?: string;
  isQuarterEnd?: boolean;
  accrueInterest?: boolean;
}

export interface TripleSnapshotsInput {
  /** 이미 만들어 둔 스냅샷(백테스트). */
  snapshots: MarketSnapshot[];
  /** 티커별 평가 가격. */
  prices: Record<string, number>;
  year: number;
  quarterLabel?: string;
  isQuarterEnd?: boolean;
  accrueInterest?: boolean;
  now?: Date;
}

export interface TripleEvaluation extends StrategyResult {
  prices: Record<string, number>;
  regime: RegimeInfo | null;
  candidates: number;
  btcRule: BtcCycleAction | null;
  leader: string | null;
  runnerUp: string | null;
  engineCash: number;
  nav: number;
}

export class TripleStrategy implements Strategy<TripleEvaluateInput, TripleEvaluation> {
  readonly id = 'TRIPLE' as const;

  constructor(readonly engine: GuruPickTripleEngine) {}

  static fromState(
    cfg: StrategyConfig,
    cash: number,
    positions: Position[],
    opts: { hwmFloor?: number } = {},
  ): TripleStrategy {
    const engine = GuruPickTripleEngine.fromState(cfg, cash, positions);
    engine.hwmEngine.highWaterMark = Math.max(opts.hwmFloor ?? 0, cfg.totalCapital);
    return new TripleStrategy(engine);
  }

  /** 기존 엔진을 그대로 감싼다(백테스트가 이미 세워 둔 북). */
  static attach(engine: GuruPickTripleEngine): TripleStrategy {
    return new TripleStrategy(engine);
  }

  /** 시세 → 레코드·스냅샷 조립까지 포함한 경로(무인 러너·앱). */
  evaluate(input: TripleEvaluateInput): TripleEvaluation {
    const records: RawMarketRecord[] = buildRecords(input.market);
    const regime = regimeOf(input.market);
    this.engine.refreshFromRawRecords(records);
    const candidates = this.engine.scorer.selectTopCandidates(records);
    const snapshots = buildSnapshots(input.market, candidates, regime, input.now);
    const prices: Record<string, number> = {};
    for (const s of snapshots) prices[s.ticker] = s.price;
    const res = this.decide(snapshots, prices, {
      year: input.year,
      quarterLabel: input.quarterLabel,
      isQuarterEnd: input.isQuarterEnd,
      accrueInterest: input.accrueInterest,
      now: input.now,
    });
    return { ...res, regime, candidates: candidates.length };
  }

  /** 입력이 이미 있는 경로(백테스트) — 판단 코드는 evaluate 와 동일하다. */
  evaluateSnapshots(input: TripleSnapshotsInput): TripleEvaluation {
    const res = this.decide(input.snapshots, input.prices, {
      year: input.year,
      quarterLabel: input.quarterLabel,
      isQuarterEnd: input.isQuarterEnd,
      accrueInterest: input.accrueInterest,
      now: input.now,
    });
    return { ...res, regime: null, candidates: 0 };
  }

  /** 단일 판단 지점 — 여기만 보면 전략이 무엇을 하는지 알 수 있다. */
  private decide(
    snapshots: MarketSnapshot[],
    prices: Record<string, number>,
    opts: { year: number; quarterLabel?: string; isQuarterEnd?: boolean; accrueInterest?: boolean; now?: Date },
  ): TripleEvaluation {
    const step = this.engine.step(snapshots, opts.year, opts.quarterLabel ?? quarterLabelOf(opts.now), opts.isQuarterEnd ?? false, undefined, {
      accrueInterest: opts.accrueInterest,
      now: opts.now,
    });
    return {
      signals: signalsFromEvents(step.events, prices),
      notes: [],
      prices,
      regime: null,
      candidates: 0,
      btcRule: step.btcCycleRule,
      leader: step.sectorLeadership.currentLeader,
      runnerUp: step.sectorLeadership.runnerUp,
      engineCash: this.engine.cash,
      nav: this.engine.portfolioValue(prices),
    };
  }
}
