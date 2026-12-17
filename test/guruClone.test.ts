/// <reference types="node" />
/**
 * 구루 클론 엔진 검증 (2026-12-17 추가).
 *
 * · 첫 구축 — $100,000 이 목표 비중대로 매수 시그널로 나뉜다
 * · 재조정 — 1%p 밴드 안의 흔들림은 건드리지 않고, 벗어나면 매도 → 매수 순서
 * · 재원 — 현금이 모자라면 방어 슬리브 SGOV 를 팔아 매수한다
 * · 구루 전환 — 목표에 없는 이전 구루 종목은 GURU_SWITCH_EXIT 로 전량 매도
 * · 최소 주문 — $50 미만은 건너뛴다
 * · 매도 — (종목, 트랙) 만 정확히 판다(다른 트랙·다른 구루 보유는 그대로)
 * 실행: npm test
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Position } from '../src/engine/tripleEngine';
import {
  applyGuruSignal,
  guruNav,
  guruValueOf,
  planGuruClone,
  type GuruQuoteView,
} from '../src/engine/guruClone';
import type { GuruTarget } from '../src/data/gurus';

const START = 100_000;

function pos(track: Position['track'], ticker: string, shares: number, entryPrice: number): Position {
  return {
    id: `pos_${track}_${ticker}`,
    track,
    ticker,
    assetClass: ticker === 'GLD' ? 'GOLD' : 'EQUITY',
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

test('구루 클론: 빈 계좌 $100,000 이 목표 비중대로 매수된다', () => {
  const plan = planGuruClone({
    cash: START,
    positions: [],
    quotes: quotes({ AAPL: 100, KO: 50 }),
    targets: TWO,
    now: new Date('2026-12-17T12:00:00Z'),
  });
  const buys = plan.signals.filter((s) => s.action === 'BUY_GURU_CLONE');
  assert.equal(buys.length, 2);
  assert.ok(Math.abs(buys[0].amount - 50_000) < 1);
  assert.ok(Math.abs(buys[1].amount - 50_000) < 1);
  assert.equal(plan.nav, START);
  assert.ok(Math.abs(plan.targetSum - 1) < 1e-9);
  assert.equal(buys[0].reasonCode, 'GURU_BUILD');
});

test('구루 클론: 방어 슬리브가 있으면 SGOV·GLD 를 먼저 채우고 종목을 산다', () => {
  const targets: GuruTarget[] = [
    { ticker: 'AAPL', track: 'GURU_CLONE', weight: 0.7 },
    { ticker: 'SGOV', track: 'GURU_DEFENSE', weight: 0.24 },
    { ticker: 'GLD', track: 'GURU_DEFENSE', weight: 0.06 },
  ];
  const plan = planGuruClone({
    cash: START,
    positions: [],
    quotes: quotes({ AAPL: 100, SGOV: 100, GLD: 200 }),
    targets,
  });
  assert.deepEqual(plan.signals.map((s) => s.ticker), ['SGOV', 'GLD', 'AAPL']);
  const sgov = plan.signals.find((s) => s.ticker === 'SGOV')!;
  const gld = plan.signals.find((s) => s.ticker === 'GLD')!;
  assert.ok(Math.abs(sgov.amount - 24_000) < 1);
  assert.ok(Math.abs(gld.amount - 6_000) < 1);
  assert.ok(Math.abs(plan.signals.find((s) => s.ticker === 'AAPL')!.amount - 70_000) < 1);
});

test('구루 클론: 1%p 밴드 안의 흔들림은 건드리지 않는다', () => {
  const plan = planGuruClone({
    cash: 1_000,
    positions: [pos('GURU_CLONE', 'AAPL', 500, 100), pos('GURU_CLONE', 'KO', 990, 50)],
    quotes: quotes({ AAPL: 100, KO: 50 }),
    targets: TWO,
  });
  // AAPL 50,000 / KO 49,500 + 현금 1,000 = 100,500 — 둘 다 1%p 이내
  assert.equal(plan.signals.length, 0);
});

test('구루 클론: 목표에서 크게 벗어나면 매도가 먼저, 매수가 나중', () => {
  const plan = planGuruClone({
    cash: 0,
    positions: [pos('GURU_CLONE', 'AAPL', 800, 100), pos('GURU_CLONE', 'KO', 400, 50)],
    quotes: quotes({ AAPL: 100, KO: 50 }),
    targets: TWO,
  });
  // AAPL 80,000 / KO 20,000 = 100,000. 목표 50,000 씩 → AAPL 30,000 매도, KO 30,000 매수
  assert.deepEqual(plan.signals.map((s) => `${s.side}:${s.ticker}`), ['SELL:AAPL', 'BUY:KO']);
  assert.ok(Math.abs(plan.signals[0].amount - 30_000) < 1);
  assert.ok(Math.abs(plan.signals[1].amount - 30_000) < 1);
});

test('구루 클론: 현금이 모자라면 방어 슬리브 SGOV 를 팔아 재원을 만든다', () => {
  const res = applyGuruSignal(
    { cash: 1_000, positions: [pos('GURU_DEFENSE', 'SGOV', 300, 100)] },
    { side: 'BUY', track: 'GURU_CLONE', ticker: 'AAPL', amount: 20_000, price: 100, prices: { SGOV: 100, AAPL: 100 } },
  );
  assert.equal(res.ok, true);
  assert.ok(Math.abs(res.fundedFromDefense - 19_000) < 1);
  assert.ok(Math.abs(res.cash) < 1e-9);
  assert.ok(guruValueOf(res.positions, 'SGOV', 'GURU_DEFENSE', { SGOV: 100 }) - 11_000 < 1);
  assert.ok(res.positions.some((p) => p.ticker === 'AAPL' && p.track === 'GURU_CLONE'));
});

test('구루 클론: 구루를 바꾸면 이전 구루 종목은 전량 매도된다', () => {
  const plan = planGuruClone({
    cash: 0,
    positions: [pos('GURU_CLONE', 'TSLA', 100, 300), pos('GURU_CLONE', 'AAPL', 200, 100)],
    quotes: quotes({ TSLA: 300, AAPL: 100, KO: 50, SGOV: 100 }),
    targets: [
      { ticker: 'AAPL', track: 'GURU_CLONE', weight: 0.7 },
      { ticker: 'SGOV', track: 'GURU_DEFENSE', weight: 0.3 },
    ],
  });
  const exit = plan.signals.find((s) => s.ticker === 'TSLA')!;
  assert.equal(exit.action, 'SELL_GURU_CLONE');
  assert.equal(exit.reasonCode, 'GURU_SWITCH_EXIT');
  assert.ok(Math.abs(exit.amount - 30_000) < 1);
  // 청산 대금 30,000 은 현금이 되어 AAPL(목표 70%)·SGOV(30%) 매수 재원이 된다.
  // NAV 50,000 → AAPL 35,000(현재 20,000, +15,000) · SGOV 15,000.
  const aapl = plan.signals.find((s) => s.ticker === 'AAPL')!;
  assert.equal(aapl.side, 'BUY');
  assert.ok(Math.abs(aapl.amount - 15_000) < 1);
  assert.ok(plan.signals.some((s) => s.ticker === 'SGOV' && s.side === 'BUY'));
});

test('구루 클론: 목표가 비면(내부자 매수 0건 + 방어 0%) 아무 것도 하지 않는다', () => {
  const plan = planGuruClone({
    cash: START,
    positions: [],
    quotes: quotes({ AAPL: 100 }),
    targets: [],
  });
  assert.equal(plan.signals.length, 0);
  assert.equal(plan.targetSum, 0);
  assert.equal(plan.nav, START);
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

test('구루 클론: 매도는 그 (종목, 트랙)만 정확히 판다', () => {
  const res = applyGuruSignal(
    {
      cash: 0,
      positions: [
        pos('GURU_CLONE', 'AAPL', 100, 100),
        pos('TF_CLONE', 'AAPL', 50, 100),
        pos('GURU_DEFENSE', 'SGOV', 10, 100),
      ],
    },
    { side: 'SELL', track: 'GURU_CLONE', ticker: 'AAPL', amount: 5_000, price: 100 },
  );
  assert.equal(res.ok, true);
  const left = res.positions.filter((p) => p.ticker === 'AAPL' && p.track === 'GURU_CLONE');
  assert.equal(left.length, 1);
  assert.ok(Math.abs(left[0].shares - 50) < 1e-9);
  assert.equal(res.positions.find((p) => p.track === 'TF_CLONE')!.shares, 50);
  assert.equal(res.positions.find((p) => p.track === 'GURU_DEFENSE')!.shares, 10);
  assert.ok(Math.abs(res.cash - 5_000) < 1e-9);
});

test('구루 클론: NAV 는 이 모드의 자산만 센다(트리플·13F 포지션 제외)', () => {
  const nav = guruNav(
    {
      cash: 1_000,
      positions: [
        pos('GURU_CLONE', 'AAPL', 10, 100),
        pos('GURU_DEFENSE', 'GLD', 2, 200),
        pos('TF_CLONE', 'AMZN', 100, 200),
        pos('LONG_400X', 'NVDA', 100, 100),
      ],
    },
    { AAPL: 120, GLD: 210, AMZN: 230, NVDA: 150 },
  );
  assert.ok(Math.abs(nav - (1_000 + 1_200 + 420)) < 1e-9);
});
