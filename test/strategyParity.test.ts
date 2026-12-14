/// <reference types="node" />
/**
 * 전략 통일 대조 테스트 — "백테스트와 실거래가 같은 판단을 하는가".
 *
 *  (A) 기존 경로(apk-17까지 러너가 쓰던 코드): 엔진을 직접 세워 step() → planOrdersDetailed
 *  (B) 새 경로(2026-12-14): TripleStrategy.evaluate → planFromSignals
 *
 * 같은 시세·같은 계좌 상태를 넣으면 주문 목록·건너뛴 목록이 **완전히 같아야** 한다.
 * 백테스트(scripts/backtest/sim.ts)도 evaluateSnapshots 로 (B) 경로를 탄다.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GuruPickTripleEngine,
  defaultStrategyConfig,
  type EngineEvent,
  type Position,
} from '../src/engine/tripleEngine';
import { buildRecords, buildSnapshots, quarterLabelOf, regimeOf } from '../src/lib/strategy';
import { planOrdersDetailed } from '../src/lib/autoTrade/runner';
import { TripleStrategy, planFromSignals, signalsFromEvents } from '../src/strategy';
import { marketFixture } from './fixtures';

/** APK-17 러너가 쓰던 그대로의 코드 — 회귀 기준선. */
function legacyPath(market: ReturnType<typeof marketFixture>, cash: number, positions: Position[], now: Date) {
  const cfg = defaultStrategyConfig(Math.max(1000, cash + positions.reduce((s, p) => s + p.shares * p.entryPrice, 0)));
  const engine = GuruPickTripleEngine.fromState(cfg, cash, positions);
  engine.hwmEngine.highWaterMark = Math.max(cash, cfg.totalCapital);
  const records = buildRecords(market);
  const regime = regimeOf(market);
  engine.refreshFromRawRecords(records);
  const candidates = engine.scorer.selectTopCandidates(records);
  const snapshots = buildSnapshots(market, candidates, regime, now);
  const prices: Record<string, number> = {};
  for (const s of snapshots) prices[s.ticker] = s.price;
  const year = Number(now.toISOString().slice(0, 4));
  const step = engine.step(snapshots, year, quarterLabelOf(now), false, undefined, { accrueInterest: true, now });
  const plan = planOrdersDetailed(step.events, prices, {
    cashUsd: Number.MAX_SAFE_INTEGER,
    minOrderNotional: 10,
    maxOrderUsd: 0,
    navUsd: engine.portfolioValue(prices),
  });
  return { plan, prices, events: step.events, snapshots, step };
}

function strategyPath(market: ReturnType<typeof marketFixture>, cash: number, positions: Position[], now: Date) {
  const cfg = defaultStrategyConfig(Math.max(1000, cash + positions.reduce((s, p) => s + p.shares * p.entryPrice, 0)));
  const strategy = TripleStrategy.fromState(cfg, cash, positions, { hwmFloor: cash });
  const evaluation = strategy.evaluate({ market, now, year: 2026, quarterLabel: '2026-Q4', accrueInterest: true });
  const plan = planFromSignals(evaluation.signals, evaluation.prices, {
    cashUsd: Number.MAX_SAFE_INTEGER,
    minOrderNotional: 10,
    maxOrderUsd: 0,
    navUsd: strategy.engine.portfolioValue(evaluation.prices),
  });
  return { plan, prices: evaluation.prices, evaluation };
}

const OPEN_MONDAY = new Date('2026-12-14T14:40:00Z');
const NVDA_DIP = { NVDA: { price: 50, ma200: 200, peak1y: 250, prevHigh: 49, recentLow: 45, rsi14: 20 } };

test('대조 1: 매수 신호 1건 — 기존 경로와 주문 계획이 완전히 같다', () => {
  const market = marketFixture(NVDA_DIP);
  const legacy = legacyPath(market, 100_000, [], OPEN_MONDAY);
  const next = strategyPath(market, 100_000, [], OPEN_MONDAY);
  assert.deepEqual(next.plan, legacy.plan);
  assert.deepEqual(next.prices, legacy.prices);
  assert.equal(legacy.plan.orders.length, 1);
  assert.equal(legacy.plan.orders[0].ticker, 'NVDA');
});

test('대조 2: 매도(+400% 익절) 신호 — 기존 경로와 같다', () => {
  const market = marketFixture({ NVDA: { price: 600, ma200: 200, rsi14: 50 } });
  const held: Position[] = [
    { id: 'p1', track: 'LONG_400X', ticker: 'NVDA', assetClass: 'EQUITY', sector: 'SEMICONDUCTOR', shares: 10, entryPrice: 100, stopLow: 0, trancheStep: 1 },
  ];
  const legacy = legacyPath(market, 2_000, held, OPEN_MONDAY);
  const next = strategyPath(market, 2_000, held, OPEN_MONDAY);
  assert.deepEqual(next.plan, legacy.plan);
  assert.ok(legacy.plan && next.plan);
});

test('대조 3: 스냅샷 입력 경로(백테스트)가 같은 신호를 낸다', () => {
  const market = marketFixture(NVDA_DIP);
  const cfg = defaultStrategyConfig(100_000);
  const records = buildRecords(market);
  const regime = regimeOf(market);
  const seed = GuruPickTripleEngine.fromState(cfg, 100_000, []);
  seed.hwmEngine.highWaterMark = Math.max(100_000, cfg.totalCapital);
  seed.refreshFromRawRecords(records);
  const snapshots = buildSnapshots(market, seed.scorer.selectTopCandidates(records), regime, OPEN_MONDAY);
  const prices: Record<string, number> = {};
  for (const s of snapshots) prices[s.ticker] = s.price;

  // 백테스트 경로
  const book = GuruPickTripleEngine.fromState(cfg, 100_000, []);
  book.hwmEngine.highWaterMark = Math.max(100_000, cfg.totalCapital);
  book.refreshFromRawRecords(records);
  const backtest = TripleStrategy.attach(book).evaluateSnapshots({
    snapshots,
    prices,
    year: 2026,
    quarterLabel: '2026-Q4',
    accrueInterest: true,
    now: OPEN_MONDAY,
  });

  // 러너 경로(같은 날)
  const runner = strategyPath(market, 100_000, [], OPEN_MONDAY);

  const key = (s: { side: string; ticker: string; action: string }) => `${s.side}|${s.ticker}|${s.action}`;
  assert.deepEqual(backtest.signals.map(key), runner.evaluation.signals.map(key));
  assert.deepEqual(backtest.signals.map((s) => s.notional), runner.evaluation.signals.map((s) => s.notional));
});

test('신호 → 계획: 최소 금액·비중 가드가 예전과 동일하게 동작한다', () => {
  const events: EngineEvent[] = [
    { track: 'LONG_400X', ticker: 'AAA', action: 'BUY_LONG_400X', amount: 40, price: 100 },
    { track: 'LONG_400X', ticker: 'BBB', action: 'BUY_CRASH_BOUNCE', amount: 1_500, price: 100 },
    { track: 'LONG_400X', ticker: 'CCC', action: 'TAKE_PROFIT_400X', shares: 3, price: 100 },
  ];
  const prices = { AAA: 100, BBB: 100, CCC: 100 };
  const legacy = planOrdersDetailed(events, prices, { cashUsd: 100_000, minOrderNotional: 10, maxOrderUsd: 0, navUsd: 100_000 });
  const unified = planFromSignals(signalsFromEvents(events, prices), prices, {
    cashUsd: 100_000,
    minOrderNotional: 10,
    maxOrderUsd: 0,
    navUsd: 100_000,
  });
  assert.deepEqual(unified, legacy);
  assert.deepEqual(legacy.skipped.map((s) => `${s.ticker}:${s.reason}`).sort(), ['AAA:MIN_ORDER_USD', 'BBB:DRIFT']);
  assert.deepEqual(legacy.orders.map((o) => `${o.side} ${o.ticker} ${o.notional}`), ['SELL CCC 300']);
});
