/// <reference types="node" />
/**
 * 브로커 어댑터 계약 검증 — 네트워크를 타지 않는 검증/대기 경로만 확인한다.
 * (실계좌 호출은 키가 필요하므로 이 빌드에서 검증하지 않는다.)
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AlpacaByoAdapter, KisByoAdapter } from '../src/lib/broker';
import type { OrderIntent } from '../src/lib/broker';

const intent: OrderIntent = {
  broker: 'ALPACA_PAPER',
  ticker: 'AAPL',
  side: 'BUY',
  notionalAmount: 1000,
  track: 'LONG_400X',
  reason: 'BUY_LONG_400X',
};

test('OrderIntent 필드 이름이 계약과 같다', () => {
  assert.deepEqual(Object.keys(intent).sort(), [
    'broker',
    'notionalAmount',
    'reason',
    'side',
    'ticker',
    'track',
  ]);
});

test('Alpaca: 키가 없으면 네트워크 없이 QUEUED', async () => {
  const a = new AlpacaByoAdapter('paper', '', '');
  assert.equal(a.broker, 'ALPACA_PAPER');
  const r = await a.submitOrder(intent);
  assert.equal(r.ok, false);
  assert.equal(r.status, 'QUEUED');
  assert.equal(r.broker, 'ALPACA_PAPER');
});

test('Alpaca: live 어댑터의 broker id 는 ALPACA_LIVE', () => {
  const a = new AlpacaByoAdapter('live', '', '');
  assert.equal(a.broker, 'ALPACA_LIVE');
});

test('Alpaca: 금액이 0 이면 INVALID', async () => {
  const a = new AlpacaByoAdapter('paper', 'key', 'secret');
  const r = await a.submitOrder({ ...intent, notionalAmount: 0 });
  assert.equal(r.status, 'INVALID');
});

test('KIS: 키가 없으면 QUEUED (KIS_PAPER)', async () => {
  const k = new KisByoAdapter('virtual', '', '', '', '01');
  assert.equal(k.broker, 'KIS_PAPER');
  const r = await k.submitOrder({ ...intent, broker: 'KIS_PAPER', ticker: '005930' });
  assert.equal(r.status, 'QUEUED');
  assert.equal(r.broker, 'KIS_PAPER');
});

test('KIS: 6자리 국내 코드도 미국 티커도 아니면 INVALID', async () => {
  const k = new KisByoAdapter('real', 'app', 'secret', '12345678', '01');
  assert.equal(k.broker, 'KIS_LIVE');
  const r = await k.submitOrder({ ...intent, broker: 'KIS_LIVE', ticker: 'BAD!' });
  assert.equal(r.status, 'INVALID');
  assert.match(r.message, /6-digit/);
});

test('KIS: AAPL 은 국내 코드가 아니라 해외 주문으로 라우팅된다', async () => {
  const fake = async (url: string) =>
    url.includes('/oauth2/tokenP')
      ? new Response(JSON.stringify({ access_token: 't', expires_in: 86400 }), { status: 200 })
      : new Response(JSON.stringify({ rt_cd: '1', msg1: 'no data' }), { status: 200 });
  const k = new KisByoAdapter('real', 'app', 'secret', '12345678', '01', fake);
  const r = await k.submitOrder({ ...intent, broker: 'KIS_LIVE', ticker: 'AAPL' });
  assert.notEqual(r.status, 'INVALID');
  assert.equal(r.status, 'REJECTED');
  assert.match(r.message, /KIS US quote/);
});

test('KIS: live 어댑터의 broker id 는 KIS_LIVE', () => {
  const k = new KisByoAdapter('real', 'app', 'secret', '12345678-01', '01');
  assert.equal(k.broker, 'KIS_LIVE');
});
