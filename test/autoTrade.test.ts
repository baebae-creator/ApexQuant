/// <reference types="node" />
/**
 * 무인 자동매매 러너 — 세션 판정, DRY_RUN 의도 생성, 슬롯 중복 방지, 주문 상한.
 * 실제 네트워크·브로커 없이 돈다.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  emptyState,
  inferTrack,
  marketSession,
  planOrders,
  reconcileState,
  renderSummary,
  runAutoTrade,
  type AutoTradeState,
} from '../src/lib/autoTrade/runner';
import type { EngineEvent, Position } from '../src/engine/tripleEngine';
import { marketFixture } from './fixtures';

const OPEN_MONDAY = new Date('2026-12-14T14:40:00Z'); // 09:40 ET (EST)
const NVDA_DIP = {
  NVDA: { price: 50, ma200: 200, peak1y: 250, prevHigh: 49, recentLow: 45, rsi14: 20 },
};

function stateWith(positions: Position[], cash = 100_000): AutoTradeState {
  return { ...emptyState(cash, OPEN_MONDAY), positions };
}

const nvdaPosition: Position = {
  id: 'p1',
  track: 'LONG_400X',
  ticker: 'NVDA',
  assetClass: 'EQUITY',
  sector: 'SEMICONDUCTOR',
  shares: 10,
  entryPrice: 100,
  stopLow: 0,
  trancheStep: 1,
};

test('세션: 평일 09:40 ET 는 open, 15:45 ET 는 close', () => {
  assert.equal(marketSession(OPEN_MONDAY).slot, 'open');
  const close = marketSession(new Date('2026-12-14T20:45:00Z'));
  assert.equal(close.slot, 'close');
  assert.equal(close.isOpen, true);
});

test('세션: 서머타임(7월)에도 ET 기준으로 판정', () => {
  const summer = marketSession(new Date('2026-07-14T13:40:00Z')); // 09:40 EDT
  assert.equal(summer.isOpen, true);
  assert.equal(summer.slot, 'open');
  assert.equal(summer.etTime, '09:40');
});

test('세션: 주말·휴장일·조기폐장은 닫힘', () => {
  assert.equal(marketSession(new Date('2026-12-13T15:00:00Z')).isOpen, false); // 일요일
  assert.equal(marketSession(new Date('2026-12-25T15:00:00Z')).isOpen, false); // 크리스마스
  const early = marketSession(new Date('2026-11-27T20:45:00Z')); // 15:45 ET, 13:00 조기폐장
  assert.equal(early.isOpen, false);
  assert.match(early.reason, /조기폐장/);
});

test('세션: 점심 시간은 실행 슬롯이 아니다', () => {
  const lunch = marketSession(new Date('2026-12-14T17:00:00Z')); // 12:00 ET
  assert.equal(lunch.isOpen, false);
});

test('planOrders: 매도 먼저, 매수는 현금·상한 안에서', () => {
  const events: EngineEvent[] = [
    { track: 'LONG_400X', ticker: 'AAA', action: 'BUY_LONG_400X', amount: 5000, price: 100 },
    { track: 'LONG_400X', ticker: 'BBB', action: 'TAKE_PROFIT_400X', shares: 10, price: 50 },
    { track: 'PANDEMIC_VACCINE', ticker: 'CCC', action: 'ACCUMULATE_VACCINE_1', amount: 2000, price: 20 },
  ];
  const planned = planOrders(events, {}, { cashUsd: 6000, minOrderNotional: 10, maxOrderUsd: 0 });
  assert.equal(planned.length, 3);
  assert.equal(planned[0].side, 'SELL');
  assert.equal(planned[0].notional, 500);
  assert.equal(planned[1].notional, 5000);
  assert.equal(planned[2].notional, 1000); // 남은 현금 1000 으로 캡
});

test('planOrders: 1회 주문 상한과 최소 주문', () => {
  const events: EngineEvent[] = [{ track: 'LONG_400X', ticker: 'AAA', action: 'BUY_LONG_400X', amount: 5000, price: 100 }];
  const capped = planOrders(events, {}, { cashUsd: 100_000, minOrderNotional: 10, maxOrderUsd: 1200 });
  assert.equal(capped[0].notional, 1200);
  const tiny = planOrders(events, {}, { cashUsd: 5, minOrderNotional: 10, maxOrderUsd: 0 });
  assert.equal(tiny.length, 0);
});

test('DRY_RUN: NVDA 딥할인 1건 LONG 진입, 주문은 보내지 않음', async () => {
  const result = await runAutoTrade({
    now: OPEN_MONDAY,
    provider: 'alpaca_paper',
    tradeMode: 'DRY_RUN',
    force: false,
    state: emptyState(100_000, OPEN_MONDAY),
    market: marketFixture(NVDA_DIP),
    caps: { minOrderNotional: 10, maxOrderUsd: 0 },
  });
  assert.equal(result.report.skipped, null);
  assert.equal(result.report.intents.length, 1);
  const intent = result.report.intents[0];
  assert.equal(intent.ticker, 'NVDA');
  assert.equal(intent.side, 'BUY');
  assert.equal(intent.status, 'SIMULATED');
  assert.ok(intent.notional >= 10_000 && intent.notional <= 20_000);
  assert.equal(result.state.positions.length, 1);
  assert.equal(result.state.positions[0].ticker, 'NVDA');
  assert.ok(result.state.cashUsd < 90_000);
  assert.ok(result.state.slotRuns['2026-12-14:open']);
  // BTC 4년 주기(2026 STRICT_NO_HOLD) — IBIT 진입 없음
  assert.equal(result.report.intents.some((i) => i.ticker === 'IBIT'), false);
});

test('같은 슬롯 두 번째 실행은 건너뛴다', async () => {
  const first = await runAutoTrade({
    now: OPEN_MONDAY,
    provider: 'alpaca_paper',
    tradeMode: 'DRY_RUN',
    force: false,
    state: emptyState(100_000, OPEN_MONDAY),
    market: marketFixture(NVDA_DIP),
    caps: { minOrderNotional: 10, maxOrderUsd: 0 },
  });
  const second = await runAutoTrade({
    now: new Date('2026-12-14T15:30:00Z'), // 같은 open 슬롯(10:30 ET)
    provider: 'alpaca_paper',
    tradeMode: 'DRY_RUN',
    force: false,
    state: first.state,
    market: marketFixture(NVDA_DIP),
    caps: { minOrderNotional: 10, maxOrderUsd: 0 },
  });
  assert.match(second.report.skipped ?? '', /이미 실행/);
  assert.equal(second.report.intents.length, 0);
});

test('장외 시간에는 force 없이 아무 것도 하지 않는다', async () => {
  const result = await runAutoTrade({
    now: new Date('2026-12-14T22:00:00Z'), // 17:00 ET
    provider: 'alpaca_paper',
    tradeMode: 'DRY_RUN',
    force: false,
    state: emptyState(100_000, OPEN_MONDAY),
    market: marketFixture(NVDA_DIP),
    caps: { minOrderNotional: 10, maxOrderUsd: 0 },
  });
  assert.ok(result.report.skipped);
  assert.equal(result.report.intents.length, 0);
});

test('+400% 익절: SELL 의도가 만들어진다', async () => {
  const market = marketFixture({ NVDA: { price: 600, ma200: 200, rsi14: 50 } });
  const result = await runAutoTrade({
    now: OPEN_MONDAY,
    provider: 'alpaca_paper',
    tradeMode: 'DRY_RUN',
    force: false,
    state: stateWith([nvdaPosition]),
    market,
    caps: { minOrderNotional: 10, maxOrderUsd: 0 },
  });
  const sell = result.report.intents.find((i) => i.side === 'SELL');
  assert.ok(sell);
  assert.equal(sell?.ticker, 'NVDA');
  assert.equal(sell?.notional, 6000);
  assert.equal(result.state.positions.length, 0);
});

test('LIVE: 브로커 스냅샷으로 상태를 화해한다', () => {
  const state = stateWith([nvdaPosition], 1000);
  const { state: next, warnings } = reconcileState(state, {
    cashUsd: 500,
    equityUsd: 6500,
    positions: [
      { ticker: 'NVDA', qty: 8, avgPrice: 110, marketValue: 5280 },
      { ticker: 'PFE', qty: 2, avgPrice: 25, marketValue: 50 },
    ],
  });
  assert.equal(next.cashUsd, 500);
  assert.equal(next.positions.length, 2);
  const nvda = next.positions.find((p) => p.ticker === 'NVDA')!;
  assert.equal(nvda.shares, 8);
  assert.equal(nvda.entryPrice, 110);
  const pfe = next.positions.find((p) => p.ticker === 'PFE')!;
  assert.equal(pfe.track, 'PANDEMIC_VACCINE');
  assert.equal(warnings.length, 1);
});

test('inferTrack: 백신 섹터는 PANDEMIC_VACCINE', () => {
  assert.equal(inferTrack('PFE').track, 'PANDEMIC_VACCINE');
  assert.equal(inferTrack('NVDA').track, 'LONG_400X');
});

test('renderSummary: 모드·NAV·주문이 보인다', async () => {
  const result = await runAutoTrade({
    now: OPEN_MONDAY,
    provider: 'alpaca_paper',
    tradeMode: 'DRY_RUN',
    force: false,
    state: emptyState(100_000, OPEN_MONDAY),
    market: marketFixture(NVDA_DIP),
    caps: { minOrderNotional: 10, maxOrderUsd: 0 },
  });
  const md = renderSummary(result.report);
  assert.match(md, /DRY_RUN/);
  assert.match(md, /NVDA/);
  assert.match(md, /BUY_LONG_400X/);
});
