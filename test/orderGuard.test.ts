/// <reference types="node" />
/**
 * 미세 변동 주문 가드 — $50 미만·비중 2% 미만 매수는 내보내지 않고, 청산은 금액 하한만 본다.
 *
 * 근거: 수수료 누수 방지(2026-12-13). 엔진의 판단 규칙은 그대로 두고 주문 계획에서만 거른다.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DRIFT_THRESHOLD, MIN_ORDER_USD, isDriftOrder } from '../src/engine/portfolio';
import { planOrders, planOrdersDetailed } from '../src/lib/autoTrade/runner';
import type { GuruSignal } from '../src/engine/guruClone';

const buy = (amount: number, ticker = 'AAA'): GuruSignal => ({
  track: 'GURU_CLONE',
  ticker,
  action: 'BUY_GURU_CLONE',
  side: 'BUY',
  amount,
  price: 100,
  shares: amount / 100,
  reasonCode: 'GURU_BUILD',
  assetClass: 'EQUITY',
  sector: 'GENERAL',
  at: '',
});

const sell = (shares: number, ticker = 'AAA'): GuruSignal => ({
  track: 'GURU_CLONE',
  ticker,
  action: 'SELL_GURU_CLONE',
  side: 'SELL',
  amount: shares * 100,
  price: 100,
  shares,
  reasonCode: 'GURU_REBALANCE',
  assetClass: 'EQUITY',
  sector: 'GENERAL',
  at: '',
});

test('가드 상수: $50 · 2%', () => {
  assert.equal(MIN_ORDER_USD, 50);
  assert.equal(DRIFT_THRESHOLD, 0.02);
});

test('isDriftOrder: 계좌가 없으면(nav 0) 검사하지 않는다', () => {
  assert.equal(isDriftOrder(10, 0), false);
  assert.equal(isDriftOrder(10, 100_000), true);
  assert.equal(isDriftOrder(2_000, 100_000), false); // 딱 2% 는 통과
  assert.equal(isDriftOrder(1_999, 100_000), true);
});

test('planOrders: $50 미만 주문은 만들지 않는다', () => {
  const { orders, skipped } = planOrdersDetailed([buy(40)], {}, { cashUsd: 100_000, minOrderNotional: 10, maxOrderUsd: 0 });
  assert.equal(orders.length, 0);
  assert.equal(skipped.length, 1);
  assert.equal(skipped[0].reason, 'MIN_ORDER_USD');
  assert.equal(skipped[0].notional, 40);
});

test('planOrders: $50 이상이어도 계좌의 2% 미만 매수는 미세 변동으로 건너뛴다', () => {
  const opts = { cashUsd: 100_000, minOrderNotional: 10, maxOrderUsd: 0, navUsd: 100_000 };
  const small = planOrdersDetailed([buy(1_500)], {}, opts); // 1.5%
  assert.equal(small.orders.length, 0);
  assert.equal(small.skipped[0].reason, 'DRIFT');

  const big = planOrdersDetailed([buy(2_500)], {}, opts); // 2.5%
  assert.equal(big.orders.length, 1);
  assert.equal(big.orders[0].notional, 2_500);
});

test('planOrders: 청산(SELL)은 비중 2% 미만이어도 내보낸다 — 리스크를 미루지 않는다', () => {
  const opts = { cashUsd: 0, minOrderNotional: 10, maxOrderUsd: 0, navUsd: 100_000 };
  const { orders } = planOrdersDetailed([sell(3)], {}, opts); // $300 = 0.3%
  assert.equal(orders.length, 1);
  assert.equal(orders[0].side, 'SELL');
});

test('planOrders: 청산이라도 $50 미만이면 건너뛴다', () => {
  const opts = { cashUsd: 0, minOrderNotional: 10, maxOrderUsd: 0, navUsd: 100_000 };
  const { orders, skipped } = planOrdersDetailed([sell(0.2)], {}, opts); // $20
  assert.equal(orders.length, 0);
  assert.equal(skipped[0].reason, 'MIN_ORDER_USD');
});

test('planOrders: 기존 호출부는 배열만 받는다(호환)', () => {
  const arr = planOrders([buy(5_000)], {}, { cashUsd: 6_000, minOrderNotional: 10, maxOrderUsd: 0 });
  assert.ok(Array.isArray(arr));
  assert.equal(arr.length, 1);
});
