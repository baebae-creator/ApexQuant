/// <reference types="node" />
/**
 * 실계좌 주문 큐 검증 (2026-12-17) — 5개 이상 시그널을 한 번에 돌려도 전부 남는다.
 *
 * 예전에는 `pendingOrder` 가 단건이라 두 번째 주문이 첫 주문을 덮어써 마지막 1건만
 * 확인 창에 남았다(나머지는 증권사로 가지 않음). 여기서 큐 동작을 고정한다.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  advanceQueue,
  enqueueOrder,
  isQueued,
  makePendingOrder,
  queueHead,
  queuePosition,
  queueSummary,
  removeFromQueue,
  type PendingOrder,
} from '../src/lib/orderQueue';
import type { OrderIntent } from '../src/lib/broker';

function order(ticker: string, side: 'BUY' | 'SELL', notional: number, signalId: string, now = 1_700_000_000_000): PendingOrder {
  const intent: OrderIntent = {
    broker: 'ALPACA_LIVE',
    ticker,
    side,
    notionalAmount: notional,
    track: 'GURU_CLONE',
    reason: side === 'BUY' ? 'BUY_GURU_CLONE' : 'SELL_GURU_CLONE',
  };
  return makePendingOrder({ intent, signalId, price: notional, now });
}

test('큐: 시그널 14건을 넣으면 14건이 순서대로 남는다(마지막 1건만 남지 않는다)', () => {
  let q: PendingOrder[] = [];
  for (let i = 0; i < 14; i += 1) q = enqueueOrder(q, order(`T${i}`, 'BUY', 100 + i, `sig_${i}`));
  assert.equal(q.length, 14);
  assert.equal(queueHead(q)?.intent.ticker, 'T0');
  assert.equal(q[13].intent.ticker, 'T13');
  assert.equal(queueSummary(q).notional, 14 * 100 + (13 * 14) / 2);
});

test('큐: 같은 시그널을 두 번 넣어도 한 번만 들어간다(중복 전송 방지)', () => {
  const one = order('AAPL', 'BUY', 1000, 'sig_a');
  const two = order('AAPL', 'BUY', 1000, 'sig_a');
  let q: PendingOrder[] = [];
  q = enqueueOrder(q, one);
  q = enqueueOrder(q, two);
  assert.equal(q.length, 1);
  assert.equal(isQueued(q, 'sig_a'), true);
  assert.equal(isQueued(q, 'sig_b'), false);
});

test('큐: 보내기·건너뛰기는 맨 앞만 빼고 나머지 순서를 지킨다', () => {
  let q: PendingOrder[] = [];
  for (const t of ['A', 'B', 'C']) q = enqueueOrder(q, order(t, 'SELL', 10, `sig_${t}`));
  q = advanceQueue(q);
  assert.equal(q.map((x) => x.intent.ticker).join(''), 'BC');
  q = removeFromQueue(q, q[0].id);
  assert.equal(q.map((x) => x.intent.ticker).join(''), 'C');
  assert.equal(queuePosition(q, q[0].id), 1);
  assert.equal(queuePosition(q), 1);
  assert.equal(queuePosition([]), 0);
});

test('큐 요약: 남은 건수·금액·매수매도 건수를 한 번에 센다', () => {
  let q: PendingOrder[] = [];
  q = enqueueOrder(q, order('A', 'SELL', 500.5, 's1'));
  q = enqueueOrder(q, order('B', 'BUY', 250.25, 's2'));
  q = enqueueOrder(q, order('C', 'BUY', 100, 's3'));
  const s = queueSummary(q);
  assert.equal(s.count, 3);
  assert.equal(s.notional, 850.75);
  assert.equal(s.buys, 2);
  assert.equal(s.sells, 1);
});

test('큐: 3번째 주문의 위치 표시(주문 확인 3 / 14)', () => {
  let q: PendingOrder[] = [];
  for (let i = 0; i < 14; i += 1) q = enqueueOrder(q, order(`T${i}`, 'BUY', 100, `sig_${i}`));
  const third = q[2];
  assert.equal(queuePosition(q, third.id), 3);
  assert.equal(queuePosition(q, q[0].id), 1);
});
