/// <reference types="node" />
/**
 * 주문 전 리스크 게이트 — 단위 테스트.
 * 통과/거부 사유를 코드로 고정한다(2026-12-14 실행·리스크 계층).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_RISK_LIMITS,
  RiskGate,
  evaluateRisk,
  findDuplicate,
  isLiveConfirmed,
  isOnTick,
  krTickSize,
  riskLimitsFromEnv,
  snapToTick,
  usTickSize,
  type RiskContext,
  type RiskLimits,
} from '../src/lib/risk';

const ctx = (over: Partial<RiskContext> = {}): RiskContext => ({
  mode: 'LIVE',
  liveConfirmed: true,
  realMoney: true,
  navUsd: 100_000,
  cashUsd: 100_000,
  ...over,
});

const limits = (over: Partial<RiskLimits> = {}): RiskLimits => ({ ...DEFAULT_RISK_LIMITS, ...over });

test('호가단위: 미국 $1 이상 1¢, 미만 0.0001 / 한국 통합 사다리', () => {
  assert.equal(usTickSize(5), 0.01);
  assert.equal(usTickSize(0.5), 0.0001);
  assert.equal(krTickSize(1_999), 1);
  assert.equal(krTickSize(2_000), 5);
  assert.equal(krTickSize(19_999), 10);
  assert.equal(krTickSize(50_000), 100);
  assert.equal(krTickSize(500_000), 1_000);
});

test('호가 반올림: 매수는 위로, 매도는 아래로', () => {
  assert.equal(snapToTick(200.803, 0.01, 'BUY'), 200.81);
  assert.equal(snapToTick(200.803, 0.01, 'SELL'), 200.8);
  assert.equal(snapToTick(0.12345, 0.0001, 'BUY'), 0.1235);
  assert.equal(isOnTick(200.8, 0.01), true);
  assert.equal(isOnTick(200.803, 0.01), false);
});

test('실주문은 LIVE + 명시 확인이 모두 있어야 나간다', () => {
  const order = { ticker: 'AAPL', side: 'BUY' as const, price: 200, notional: 2_000 };
  const denied = evaluateRisk(order, ctx({ liveConfirmed: false }));
  assert.equal(denied.allowed, false);
  assert.equal(denied.code, 'LIVE_NOT_CONFIRMED');
  // 모의계좌(realMoney=false)는 확인 없이도 통과
  assert.equal(evaluateRisk(order, ctx({ liveConfirmed: false, realMoney: false })).allowed, true);
  // 드라이런은 애초에 실주문이 아니다
  assert.equal(evaluateRisk(order, ctx({ mode: 'DRY_RUN', liveConfirmed: false })).allowed, true);
});

test('킬 스위치가 켜지면 어떤 주문도 통과하지 않는다', () => {
  const d = evaluateRisk(
    { ticker: 'AAPL', side: 'BUY', price: 200, notional: 2_000 },
    ctx(),
    limits({ killSwitch: true }),
  );
  assert.equal(d.allowed, false);
  assert.equal(d.code, 'KILL_SWITCH');
});

test('값이 이상한 주문은 INVALID_ORDER', () => {
  assert.equal(evaluateRisk({ ticker: 'A', side: 'BUY', price: 0, notional: 10 }, ctx()).code, 'INVALID_ORDER');
  assert.equal(
    evaluateRisk({ ticker: 'A', side: 'BUY', price: 10, notional: 10, qty: 0 }, ctx()).code,
    'INVALID_ORDER',
  );
});

test('최소 주문·1회 상한·최대 수량', () => {
  const base = { ticker: 'AAPL', side: 'BUY' as const, price: 200 };
  assert.equal(evaluateRisk({ ...base, notional: 5 }, ctx()).code, 'BELOW_MIN_NOTIONAL');
  assert.equal(
    evaluateRisk({ ...base, notional: 50_000 }, ctx(), limits({ maxOrderNotionalUsd: 10_000 })).code,
    'ABOVE_MAX_ORDER_NOTIONAL',
  );
  assert.equal(
    evaluateRisk({ ...base, notional: 4_000, qty: 20 }, ctx(), limits({ maxOrderQty: 10 })).code,
    'ABOVE_MAX_ORDER_QTY',
  );
});

test('지정가 밴드: 기준가에서 5% 넘게 벌어지면 PRICE_BAND', () => {
  const d = evaluateRisk(
    { ticker: 'AAPL', side: 'BUY', price: 260, referencePrice: 200, notional: 2_600 },
    ctx(),
  );
  assert.equal(d.allowed, false);
  assert.equal(d.code, 'PRICE_BAND');
  assert.equal(
    evaluateRisk({ ticker: 'AAPL', side: 'BUY', price: 260, referencePrice: 200, notional: 2_600 }, ctx(), limits({ priceBandPct: 0 })).allowed,
    true,
  );
});

test('호가단위 reject 모드는 반올림 대신 거부한다', () => {
  const d = evaluateRisk(
    { ticker: 'AAPL', side: 'BUY', price: 200.803, notional: 2_008 },
    ctx(),
    limits({ tickRounding: 'reject' }),
  );
  assert.equal(d.code, 'PRICE_NOT_ON_TICK');
});

test('일일 건수·금액 한도', () => {
  const order = { ticker: 'AAPL', side: 'BUY' as const, price: 200, notional: 2_000 };
  assert.equal(
    evaluateRisk(order, ctx({ ledger: { day: '2026-12-14', orders: 20, notionalUsd: 0 } })).code,
    'DAILY_ORDER_LIMIT',
  );
  assert.equal(
    evaluateRisk(
      order,
      ctx({ ledger: { day: '2026-12-14', orders: 3, notionalUsd: 9_500 } }),
      limits({ maxDailyNotionalUsd: 10_000 }),
    ).code,
    'DAILY_NOTIONAL_LIMIT',
  );
});

test('중복 주문: 같은 종목 같은 방향 미체결이 있으면 DUPLICATE_OPEN_ORDER', () => {
  const open = [
    { ticker: 'NVDA', side: 'BUY' as const, qty: 3, orderId: 'O-1' },
    { ticker: 'PFE', side: 'SELL' as const, qty: 1 },
  ];
  const d = evaluateRisk(
    { ticker: 'NVDA', side: 'BUY', price: 100, notional: 500 },
    ctx({ openOrders: open }),
  );
  assert.equal(d.allowed, false);
  assert.equal(d.code, 'DUPLICATE_OPEN_ORDER');
  // 반대 방향(매도)은 중복이 아니다
  assert.equal(
    evaluateRisk({ ticker: 'NVDA', side: 'SELL', price: 100, notional: 100, qty: 1 }, ctx({ openOrders: open, heldQty: 5 })).allowed,
    true,
  );
  assert.equal(findDuplicate({ ticker: 'nvda', side: 'BUY' }, open)?.orderId, 'O-1');
});

test('주문가능수량: 넘으면 ORDERABLE_QTY_EXCEEDED, 확인 실패는 실계좌에서 차단', () => {
  // KIS 처럼 정수 주만 받는 브로커 기준(integerQty) — 10주
  const order = { ticker: 'AAPL', side: 'BUY' as const, price: 200, notional: 2_000, integerQty: true };
  assert.equal(evaluateRisk(order, ctx({ orderableQty: 10 })).allowed, true);
  assert.equal(evaluateRisk(order, ctx({ orderableQty: 9 })).code, 'ORDERABLE_QTY_EXCEEDED');
  assert.equal(evaluateRisk(order, ctx({ orderableQty: null })).code, 'ORDERABLE_UNAVAILABLE');
  // 모의계좌는 확인 실패를 허용(현금 검사로 대체)
  assert.equal(evaluateRisk(order, ctx({ orderableQty: null, realMoney: false })).allowed, true);
  // 정책을 끄면 실계좌도 허용
  assert.equal(
    evaluateRisk(order, ctx({ orderableQty: null }), limits({ requireOrderableQty: false })).allowed,
    true,
  );
});

test('현금·보유 초과', () => {
  assert.equal(
    evaluateRisk({ ticker: 'AAPL', side: 'BUY', price: 200, notional: 2_000 }, ctx({ cashUsd: 1_000 })).code,
    'INSUFFICIENT_CASH',
  );
  assert.equal(
    evaluateRisk(
      { ticker: 'AAPL', side: 'SELL', price: 200, notional: 2_000, qty: 10 },
      ctx({ heldQty: 5 }),
    ).code,
    'INSUFFICIENT_POSITION',
  );
});

test('종목 비중 상한은 설정했을 때만 작동한다', () => {
  const order = { ticker: 'AAPL', side: 'BUY' as const, price: 200, notional: 30_000 };
  assert.equal(evaluateRisk(order, ctx()).allowed, true); // 기본은 꺼짐
  assert.equal(evaluateRisk(order, ctx(), limits({ maxSymbolWeight: 0.25 })).code, 'ABOVE_SYMBOL_WEIGHT');
  assert.equal(
    evaluateRisk(order, ctx({ navUsd: 200_000 }), limits({ maxSymbolWeight: 0.25 })).allowed,
    true,
  );
});

test('게이트 카운터: 통과한 주문만 일일 한도를 태운다', () => {
  const gate = new RiskGate(limits({ maxDailyOrders: 2 }), '2026-12-14');
  const order = { ticker: 'AAPL', side: 'BUY' as const, price: 200, notional: 2_000 };
  assert.equal(gate.check(order, ctx()).allowed, true);
  assert.equal(gate.check({ ...order, ticker: 'MSFT' }, ctx()).allowed, true);
  const third = gate.check({ ...order, ticker: 'PFE' }, ctx());
  assert.equal(third.code, 'DAILY_ORDER_LIMIT');
  assert.equal(gate.state.orders, 2);
  assert.equal(gate.state.notionalUsd, 4_000);
  // 날짜가 바뀌면 새로 시작
  gate.roll('2026-12-15');
  assert.equal(gate.state.orders, 0);
  assert.equal(gate.check({ ...order, ticker: 'PFE' }, ctx()).allowed, true);
});

test('환경변수 → 한도 · LIVE 확인 문구', () => {
  const l = riskLimitsFromEnv({
    MIN_ORDER_USD: '50',
    MAX_ORDER_USD: '5000',
    MAX_ORDER_QTY: '10',
    MAX_DAILY_ORDERS: '3',
    MAX_DAILY_NOTIONAL_USD: '20000',
    MAX_SYMBOL_WEIGHT: '0.2',
    MAX_PRICE_BAND_PCT: '0.02',
    REQUIRE_ORDERABLE: '0',
    RISK_KILL_SWITCH: '1',
    TICK_ROUNDING: 'reject',
  });
  assert.deepEqual(l, {
    minOrderNotionalUsd: 50,
    maxOrderNotionalUsd: 5_000,
    maxOrderQty: 10,
    maxDailyOrders: 3,
    maxDailyNotionalUsd: 20_000,
    maxSymbolWeight: 0.2,
    priceBandPct: 0.02,
    tickRounding: 'reject',
    requireOrderableQty: false,
    killSwitch: true,
  });
  assert.deepEqual(riskLimitsFromEnv({}), DEFAULT_RISK_LIMITS);
  assert.equal(isLiveConfirmed({ LIVE_CONFIRM: '1' }), true);
  assert.equal(isLiveConfirmed({ CONFIRM_LIVE: 'yes' }), true);
  assert.equal(isLiveConfirmed({ LIVE_CONFIRM: '0' }), false);
  assert.equal(isLiveConfirmed({}), false);
});
