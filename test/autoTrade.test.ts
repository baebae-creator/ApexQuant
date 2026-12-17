/// <reference types="node" />
/**
 * 무인 자동매매 러너(구루 전용, 2026-12-17) — 세션 판정, DRY_RUN 의도 생성, 슬롯 중복 방지,
 * 투자 비중 반영, 주문 상한, 상태 화해.
 * 실제 네트워크·브로커 없이 돈다.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  emptyState,
  marketSession,
  planOrdersDetailed,
  reconcileState,
  renderSummary,
  runAutoTrade,
  type AutoTradeState,
} from '../src/lib/autoTrade/runner';
import type { Position } from '../src/engine/portfolio';
import type { GuruSignal } from '../src/engine/guruClone';
import type { GuruProfile } from '../src/data/gurus';
import { marketFixture } from './fixtures';

const OPEN_MONDAY = new Date('2026-12-14T14:40:00Z'); // 09:40 ET (EST)

/** 테스트용 구루 — AAPL 50% · KO 50% (실제 데이터 파일을 쓰지 않는다). */
const GURU: GuruProfile = {
  id: 'testguru',
  name: { en: 'Test Guru', ko: '테스트 구루' },
  fund: 'Test Fund',
  fundShort: 'Test',
  reportDate: '2026-09-30',
  filedAt: '2026-11-14',
  holdings: [
    {
      ticker: 'AAPL', issuer: 'Apple', weightPct: 50, valueUsd: 5e9, shares: 1e6, change: 'unchanged',
      sharesDelta: 0, trend: [], estAvg: null, price: null, premiumPct: null,
    },
    {
      ticker: 'KO', issuer: 'Coca-Cola', weightPct: 50, valueUsd: 5e9, shares: 1e6, change: 'unchanged',
      sharesDelta: 0, trend: [], estAvg: null, price: null, premiumPct: null,
    },
  ],
  holdingsTotal: 2,
  coveragePct: 100,
  positionCount: 2,
  totalValueUsd: 1e10,
  totalValueLabel: '$10.0B',
  historySeries: [],
  return13f: null,
  kind: '13F',
  cik: '0000000001',
  stale: false,
  warnings: [],
  rank: 0,
};

const PRICES = { AAPL: 100, KO: 50 };

function stateWith(positions: Position[], cash = 100_000): AutoTradeState {
  return { ...emptyState(cash, OPEN_MONDAY), positions };
}

function pos(ticker: string, shares: number, entryPrice: number): Position {
  return {
    id: `p_${ticker}`,
    track: 'GURU_CLONE',
    ticker,
    assetClass: 'EQUITY',
    sector: 'GENERAL',
    shares,
    entryPrice,
    stopLow: 0,
    trancheStep: 1,
  };
}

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
  const signals: GuruSignal[] = [
    { action: 'BUY_GURU_CLONE', track: 'GURU_CLONE', ticker: 'AAA', side: 'BUY', amount: 5_000, price: 100, shares: 50, reasonCode: 'GURU_BUILD', assetClass: 'EQUITY', sector: 'GENERAL', at: '' },
    { action: 'SELL_GURU_CLONE', track: 'GURU_CLONE', ticker: 'BBB', side: 'SELL', amount: 500, price: 50, shares: 10, reasonCode: 'GURU_REBALANCE', assetClass: 'EQUITY', sector: 'GENERAL', at: '' },
    { action: 'BUY_GURU_CLONE', track: 'GURU_CLONE', ticker: 'CCC', side: 'BUY', amount: 2_000, price: 20, shares: 100, reasonCode: 'GURU_BUILD', assetClass: 'EQUITY', sector: 'GENERAL', at: '' },
  ];
  const { orders, skipped } = planOrdersDetailed(signals, {}, { cashUsd: 6_000, minOrderNotional: 10, maxOrderUsd: 0 });
  assert.equal(orders.length, 3);
  assert.equal(skipped.length, 0);
  assert.equal(orders[0].side, 'SELL');
  assert.equal(orders[0].notional, 500);
  assert.equal(orders[1].notional, 5_000);
  assert.equal(orders[2].notional, 1_000); // 남은 현금 1,000 으로 캡
});

test('planOrders: 1회 주문 상한과 최소 주문', () => {
  const signals: GuruSignal[] = [
    { action: 'BUY_GURU_CLONE', track: 'GURU_CLONE', ticker: 'AAA', side: 'BUY', amount: 5_000, price: 100, shares: 50, reasonCode: 'GURU_BUILD', assetClass: 'EQUITY', sector: 'GENERAL', at: '' },
  ];
  const capped = planOrdersDetailed(signals, {}, { cashUsd: 100_000, minOrderNotional: 10, maxOrderUsd: 1_200 });
  assert.equal(capped.orders[0].notional, 1_200);
  const tiny = planOrdersDetailed(signals, {}, { cashUsd: 5, minOrderNotional: 10, maxOrderUsd: 0 });
  assert.equal(tiny.orders.length, 0);
  assert.equal(tiny.skipped[0].reason, 'MIN_ORDER_USD');
});

test('DRY_RUN: 빈 계좌가 구루 목표 비중대로 매수 의도를 만들고 주문은 보내지 않는다', async () => {
  const result = await runAutoTrade({
    now: OPEN_MONDAY,
    provider: 'alpaca_paper',
    tradeMode: 'DRY_RUN',
    force: false,
    state: emptyState(100_000, OPEN_MONDAY),
    market: marketFixture({}, PRICES),
    guru: GURU,
    allocationPct: 100,
    caps: { minOrderNotional: 10, maxOrderUsd: 0 },
  });
  assert.equal(result.report.skipped, null);
  assert.equal(result.report.intents.length, 2);
  for (const i of result.report.intents) {
    assert.equal(i.side, 'BUY');
    assert.equal(i.status, 'SIMULATED');
    assert.ok(Math.abs(i.notional - 50_000) < 1);
  }
  assert.equal(result.state.positions.length, 2);
  assert.ok(result.state.cashUsd < 1);
  assert.ok(result.state.slotRuns['2026-12-14:open']);
  assert.equal(result.report.guruId, 'testguru');
});

test('DRY_RUN: 투자 비중 50%면 절반만 주식, 절반은 현금으로 남는다', async () => {
  const result = await runAutoTrade({
    now: OPEN_MONDAY,
    provider: 'alpaca_paper',
    tradeMode: 'DRY_RUN',
    force: false,
    state: emptyState(100_000, OPEN_MONDAY),
    market: marketFixture({}, PRICES),
    guru: GURU,
    allocationPct: 50,
    caps: { minOrderNotional: 10, maxOrderUsd: 0 },
  });
  const invested = result.report.intents.reduce((s, i) => s + i.notional, 0);
  assert.ok(Math.abs(invested - 50_000) < 2, `invested=${invested}`);
  assert.ok(Math.abs(result.state.cashUsd - 50_000) < 2);
  assert.ok(Math.abs(result.report.cashPct - 50) < 1);
  assert.ok(Math.abs(result.report.stockPct - 50) < 1);
});

test('같은 슬롯 두 번째 실행은 건너뛴다', async () => {
  const first = await runAutoTrade({
    now: OPEN_MONDAY,
    provider: 'alpaca_paper',
    tradeMode: 'DRY_RUN',
    force: false,
    state: emptyState(100_000, OPEN_MONDAY),
    market: marketFixture({}, PRICES),
    guru: GURU,
    allocationPct: 100,
    caps: { minOrderNotional: 10, maxOrderUsd: 0 },
  });
  const second = await runAutoTrade({
    now: new Date('2026-12-14T15:30:00Z'), // 같은 open 슬롯(10:30 ET)
    provider: 'alpaca_paper',
    tradeMode: 'DRY_RUN',
    force: false,
    state: first.state,
    market: marketFixture({}, PRICES),
    guru: GURU,
    allocationPct: 100,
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
    market: marketFixture({}, PRICES),
    guru: GURU,
    allocationPct: 100,
    caps: { minOrderNotional: 10, maxOrderUsd: 0 },
  });
  assert.ok(result.report.skipped);
  assert.equal(result.report.intents.length, 0);
});

test('구루 전환: 목표에 없는 종목은 SELL 의도가 만들어진다', async () => {
  const result = await runAutoTrade({
    now: OPEN_MONDAY,
    provider: 'alpaca_paper',
    tradeMode: 'DRY_RUN',
    force: false,
    state: stateWith([pos('TSLA', 100, 400)], 0),
    market: marketFixture({}, { ...PRICES, TSLA: 400 }),
    guru: GURU,
    allocationPct: 100,
    caps: { minOrderNotional: 10, maxOrderUsd: 0 },
  });
  const sell = result.report.intents.find((i) => i.side === 'SELL');
  assert.ok(sell);
  assert.equal(sell?.ticker, 'TSLA');
  assert.equal(sell?.notional, 40_000);
});

test('LIVE: 브로커 스냅샷으로 상태를 화해한다', () => {
  const state = stateWith([pos('AAPL', 10, 100)], 1_000);
  const { state: next, warnings } = reconcileState(state, {
    cashUsd: 500,
    equityUsd: 6_500,
    positions: [
      { ticker: 'AAPL', qty: 8, avgPrice: 110, marketValue: 880 },
      { ticker: 'KO', qty: 2, avgPrice: 50, marketValue: 100 },
    ],
  });
  assert.equal(next.cashUsd, 500);
  assert.equal(next.positions.length, 2);
  const aapl = next.positions.find((p) => p.ticker === 'AAPL')!;
  assert.equal(aapl.shares, 8);
  assert.equal(aapl.entryPrice, 110);
  const ko = next.positions.find((p) => p.ticker === 'KO')!;
  assert.equal(ko.track, 'GURU_CLONE');
  assert.equal(warnings.length, 1);
});

test('renderSummary: 구루·비중·NAV·주문이 보인다', async () => {
  const result = await runAutoTrade({
    now: OPEN_MONDAY,
    provider: 'alpaca_paper',
    tradeMode: 'DRY_RUN',
    force: false,
    state: emptyState(100_000, OPEN_MONDAY),
    market: marketFixture({}, PRICES),
    guru: GURU,
    allocationPct: 100,
    caps: { minOrderNotional: 10, maxOrderUsd: 0 },
  });
  const md = renderSummary(result.report);
  assert.match(md, /DRY_RUN/);
  assert.match(md, /testguru/);
  assert.match(md, /AAPL/);
  assert.match(md, /BUY_GURU_CLONE/);
});
