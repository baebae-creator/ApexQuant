/// <reference types="node" />
/**
 * 구루 클론 엔진 검증 (2026-12-17 개편 — 순수 추종 + 투자 비중).
 *
 * · 첫 구축 — $100,000 중 투자 비중만큼 목표 비중대로 매수 시그널이 나뉜다
 * · 투자 비중 50% — 절반만 주식, 절반은 **현금** (SGOV·GLD 같은 상품 없음)
 * · 비중 낮추기 — 목표가 줄어든 만큼 매도해 현금이 늘어난다
 * · 비중 높이기 — 현금으로 더 산다
 * · 재조정 — 1%p 밴드 안의 흔들림은 건드리지 않고, 벗어나면 매도 → 매수 순서
 * · 구루 전환 — 목표에 없는 이전 구루 종목은 GURU_SWITCH_EXIT 로 전량 매도
 * · 최소 주문 — $50 미만은 건너뛴다
 * · 매도 — 그 종목만 정확히 판다(다른 종목 보유는 그대로)
 * 실행: npm test
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Position } from '../src/engine/portfolio';
import { applyGuruSignal, guruNav, planGuruClone, type GuruQuoteView } from '../src/engine/guruClone';
import type { GuruTarget } from '../src/data/gurus';

const START = 100_000;

function pos(ticker: string, shares: number, entryPrice: number): Position {
  return {
    id: `pos_${ticker}`,
    track: 'GURU_CLONE',
    ticker,
    assetClass: 'EQUITY',
    sector: 'GENERAL',
    shares,
    entryPrice,
    stopLow: 0,
    trancheStep: 1,
    openedAt: new Date('2026-01-02T00:00:00Z').toISOString(),
  };
}

function quotes(prices: Record<string, number>): Record<string, GuruQuoteView> {
  return Object.fromEntries(Object.entries(prices).map(([t, p]) => [t, { price: p }]));
}

const TWO: GuruTarget[] = [
  { ticker: 'AAPL', track: 'GURU_CLONE', weight: 0.5 },
  { ticker: 'KO', track: 'GURU_CLONE', weight: 0.5 },
];

test('구루 클론: 빈 계좌 $100,000 이 목표 비중대로 매수된다(100% 추종)', () => {
  const plan = planGuruClone({
    cash: START,
    positions: [],
    quotes: quotes({ AAPL: 100, KO: 50 }),
    targets: TWO,
    allocationRatio: 1,
    now: new Date('2026-12-17T12:00:00Z'),
  });
  const buys = plan.signals.filter((s) => s.action === 'BUY_GURU_CLONE');
  assert.equal(buys.length, 2);
  assert.ok(Math.abs(buys[0].amount - 50_000) < 1);
  assert.ok(Math.abs(buys[1].amount - 50_000) < 1);
  assert.equal(plan.nav, START);
  assert.ok(Math.abs(plan.targetSum - 1) < 1e-9);
  assert.equal(buys[0].reasonCode, 'GURU_BUILD');
  assert.deepEqual(
    plan.signals.map((s) => s.track),
    ['GURU_CLONE', 'GURU_CLONE'],
  );
});

test('구루 클론: 투자 비중 50% — 절반만 주식, 절반은 현금으로 남는다', () => {
  const targets: GuruTarget[] = [
    { ticker: 'AAPL', track: 'GURU_CLONE', weight: 0.25 },
    { ticker: 'KO', track: 'GURU_CLONE', weight: 0.25 },
  ];
  const plan = planGuruClone({
    cash: START,
    positions: [],
    quotes: quotes({ AAPL: 100, KO: 50 }),
    targets,
    allocationRatio: 0.5,
  });
  const spent = plan.signals.reduce((s, x) => s + x.amount, 0);
  assert.ok(Math.abs(spent - 50_000) < 2, `spent=${spent}`);
  assert.ok(Math.abs(plan.targetSum - 0.5) < 1e-9);
  // 계획 뒤 현금 비중은 대략 50% — SGOV/GLD 를 사지 않는다.
  assert.ok(Math.abs(plan.plannedCashPct - 50) < 1, `cash=${plan.plannedCashPct}`);
  assert.ok(Math.abs(plan.plannedStockPct - 50) < 1);
  assert.ok(!plan.signals.some((s) => s.ticker === 'SGOV' || s.ticker === 'GLD'));
});

test('구루 클론: 투자 비중을 낮추면 초과분을 팔아 현금을 만든다', () => {
  // AAPL 50,000 + KO 50,000 = 100% 주식 → 목표 25%씩(50% 비중)
  const plan = planGuruClone({
    cash: 0,
    positions: [pos('AAPL', 500, 100), pos('KO', 1_000, 50)],
    quotes: quotes({ AAPL: 100, KO: 50 }),
    targets: [
      { ticker: 'AAPL', track: 'GURU_CLONE', weight: 0.25 },
      { ticker: 'KO', track: 'GURU_CLONE', weight: 0.25 },
    ],
    allocationRatio: 0.5,
  });
  assert.equal(plan.signals.every((s) => s.action === 'SELL_GURU_CLONE'), true);
  const sold = plan.signals.reduce((s, x) => s + x.amount, 0);
  assert.ok(Math.abs(sold - 50_000) < 2, `sold=${sold}`);
  assert.ok(Math.abs(plan.plannedCashPct - 50) < 1);
});

test('구루 클론: 투자 비중을 높이면 현금으로 더 산다', () => {
  const plan = planGuruClone({
    cash: 50_000,
    positions: [pos('AAPL', 250, 100), pos('KO', 500, 50)],
    quotes: quotes({ AAPL: 100, KO: 50 }),
    targets: TWO,
    allocationRatio: 1,
  });
  assert.equal(plan.signals.every((s) => s.action === 'BUY_GURU_CLONE'), true);
  const bought = plan.signals.reduce((s, x) => s + x.amount, 0);
  assert.ok(Math.abs(bought - 50_000) < 2, `bought=${bought}`);
});

test('구루 클론: 1%p 밴드 안의 흔들림은 건드리지 않는다', () => {
  const plan = planGuruClone({
    cash: 1_000,
    positions: [pos('AAPL', 500, 100), pos('KO', 990, 50)],
    quotes: quotes({ AAPL: 100, KO: 50 }),
    targets: TWO,
  });
  // AAPL 50,000 / KO 49,500 + 현금 1,000 = 100,500 — 둘 다 1%p 이내
  assert.equal(plan.signals.length, 0);
});

test('구루 클론: 목표에서 크게 벗어나면 매도가 먼저, 매수가 나중', () => {
  const plan = planGuruClone({
    cash: 0,
    positions: [pos('AAPL', 800, 100), pos('KO', 400, 50)],
    quotes: quotes({ AAPL: 100, KO: 50 }),
    targets: TWO,
  });
  // AAPL 80,000 / KO 20,000 = 100,000. 목표 50,000 씩 → AAPL 30,000 매도, KO 30,000 매수
  assert.deepEqual(
    plan.signals.map((s) => `${s.side}:${s.ticker}`),
    ['SELL:AAPL', 'BUY:KO'],
  );
  assert.ok(Math.abs(plan.signals[0].amount - 30_000) < 1);
  assert.ok(Math.abs(plan.signals[1].amount - 30_000) < 1);
});

test('구루 클론: 현금이 모자라면 현금 한도까지만 산다(방어 슬리브에서 끌어오지 않는다)', () => {
  const res = applyGuruSignal(
    { cash: 1_000, positions: [] },
    { side: 'BUY', track: 'GURU_CLONE', ticker: 'AAPL', amount: 20_000, price: 100 },
  );
  assert.equal(res.ok, true);
  assert.ok(Math.abs(res.amount - 1_000) < 1e-9);
  assert.ok(Math.abs(res.cash) < 1e-9);
  assert.ok(res.positions.some((p) => p.ticker === 'AAPL' && p.track === 'GURU_CLONE'));
});

test('구루 클론: 구루를 바꾸면 이전 구루 종목은 전량 매도되고 그 돈으로 새 북을 산다', () => {
  const plan = planGuruClone({
    cash: 0,
    positions: [pos('TSLA', 100, 300), pos('AAPL', 200, 100)],
    quotes: quotes({ TSLA: 300, AAPL: 100, KO: 50 }),
    targets: [
      { ticker: 'AAPL', track: 'GURU_CLONE', weight: 0.5 },
      { ticker: 'KO', track: 'GURU_CLONE', weight: 0.5 },
    ],
  });
  const exit = plan.signals.find((s) => s.ticker === 'TSLA')!;
  assert.equal(exit.action, 'SELL_GURU_CLONE');
  assert.equal(exit.reasonCode, 'GURU_SWITCH_EXIT');
  assert.ok(Math.abs(exit.amount - 30_000) < 1);
  // NAV 50,000 → AAPL 목표 25,000(현재 20,000, +5,000) · KO 25,000 매수
  const aapl = plan.signals.find((s) => s.ticker === 'AAPL')!;
  assert.equal(aapl.side, 'BUY');
  assert.ok(Math.abs(aapl.amount - 5_000) < 1);
  assert.ok(plan.signals.some((s) => s.ticker === 'KO' && s.side === 'BUY'));
});

test('구루 클론: 목표가 비면(내부자 매수 0건) 아무 것도 사지 않고 현금 100%다', () => {
  const plan = planGuruClone({
    cash: START,
    positions: [],
    quotes: quotes({ AAPL: 100 }),
    targets: [],
  });
  assert.equal(plan.signals.length, 0);
  assert.equal(plan.targetSum, 0);
  assert.equal(plan.nav, START);
  assert.ok(Math.abs(plan.plannedCashPct - 100) < 1e-9);
});

test('구루 클론: $50 미만 주문은 건너뛴다', () => {
  const res = applyGuruSignal(
    { cash: 30, positions: [] },
    { side: 'BUY', track: 'GURU_CLONE', ticker: 'AAPL', amount: 30, price: 100 },
  );
  assert.equal(res.ok, false);
  assert.equal(res.amount, 0);

  const plan = planGuruClone({
    cash: 40,
    positions: [],
    quotes: quotes({ AAPL: 100 }),
    targets: [{ ticker: 'AAPL', track: 'GURU_CLONE', weight: 1 }],
  });
  assert.equal(plan.signals.length, 0);
});

test('구루 클론: 매도는 그 종목만 정확히 판다', () => {
  const res = applyGuruSignal(
    { cash: 0, positions: [pos('AAPL', 100, 100), pos('KO', 50, 50)] },
    { side: 'SELL', track: 'GURU_CLONE', ticker: 'AAPL', amount: 5_000, price: 100 },
  );
  assert.equal(res.ok, true);
  const left = res.positions.filter((p) => p.ticker === 'AAPL');
  assert.equal(left.length, 1);
  assert.ok(Math.abs(left[0].shares - 50) < 1e-9);
  assert.equal(res.positions.find((p) => p.ticker === 'KO')!.shares, 50);
  assert.ok(Math.abs(res.cash - 5_000) < 1e-9);
});

test('구루 클론: NAV 는 현금 + 클론 보유 평가액', () => {
  const nav = guruNav(
    { cash: 1_000, positions: [pos('AAPL', 10, 100), pos('GLD', 2, 200)] },
    { AAPL: 120, GLD: 210 },
  );
  assert.ok(Math.abs(nav - (1_000 + 1_200 + 420)) < 1e-9);
});
