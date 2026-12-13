/// <reference types="node" />
/**
 * Alpaca 주문 검증 — 소수점(notional) vs 정수 주(qty) 폴백, 전량 매도, 거절 사유.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AlpacaByoAdapter } from '../src/lib/broker/alpaca';

interface Call {
  url: string;
  method: string;
  body: Record<string, unknown> | null;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function fakeAlpaca(cfg: {
  fractionable?: boolean;
  assetStatus?: number;
  price?: number;
  position?: { qty: number; avg: number; mv: number } | null;
  rejectNotional?: boolean;
  /** notional 주문 거부 문구를 바꿔 본다(소수점 거절이 아닌 오류까지 재시도하지 않는지 확인). */
  rejectMessage?: string;
  rejectStatus?: number;
} = {}) {
  const calls: Call[] = [];
  let orders = 0;
  const fetchImpl = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const u = new URL(url);
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ url, method: String(init.method ?? 'GET'), body });

    if (u.pathname === '/v2/account') {
      return json({ equity: '10000', cash: '5000', buying_power: '10000', currency: 'USD', status: 'ACTIVE' });
    }
    if (u.pathname === '/v2/clock') return json({ is_open: true, next_open: '', next_close: '', timestamp: '' });
    if (u.pathname.startsWith('/v2/positions/')) {
      if (!cfg.position) return json({ message: 'position does not exist' }, 404);
      return json({
        symbol: decodeURIComponent(u.pathname.split('/').pop() ?? ''),
        qty: String(cfg.position.qty),
        avg_entry_price: String(cfg.position.avg),
        market_value: String(cfg.position.mv),
        unrealized_pl: '0',
      });
    }
    if (u.pathname === '/v2/positions') return json([]);
    if (u.pathname.startsWith('/v2/assets/')) {
      if (cfg.assetStatus === 404) return json({ message: 'asset not found' }, 404);
      return json({
        symbol: decodeURIComponent(u.pathname.split('/').pop() ?? ''),
        fractionable: cfg.fractionable ?? true,
        tradable: true,
        status: 'active',
        exchange: 'NASDAQ',
      });
    }
    if (u.pathname.endsWith('/trades/latest')) {
      return json({ trade: { p: cfg.price ?? 50 } });
    }
    if (u.pathname === '/v2/orders' && init.method === 'POST') {
      orders += 1;
      // 소수점·notional 거절은 notional 주문에만 난다 — qty 재시도는 통과해야 한다.
      if (cfg.rejectMessage && body?.notional) {
        return json({ message: cfg.rejectMessage }, cfg.rejectStatus ?? 422);
      }
      if (cfg.rejectNotional && body?.notional) {
        return json({ message: 'notional orders are not supported for this asset' }, 422);
      }
      return json({
        id: `order-${orders}`,
        status: 'accepted',
        qty: body?.qty ?? null,
        notional: body?.notional ?? null,
        filled_qty: body?.qty ?? '0',
        filled_avg_price: cfg.price ? String(cfg.price) : null,
      });
    }
    return json({ message: `unexpected ${u.pathname}` }, 404);
  };
  return { calls, fetchImpl, orderCalls: () => calls.filter((c) => c.url.endsWith('/v2/orders')) };
}

const intent = {
  broker: 'ALPACA_PAPER' as const,
  ticker: 'AAPL',
  side: 'BUY' as const,
  notionalAmount: 1000,
  track: 'LONG_400X',
  reason: 'BUY_LONG_400X',
};

test('Alpaca: 소수점 가능 종목은 notional 주문', async () => {
  const { fetchImpl, orderCalls } = fakeAlpaca({ fractionable: true });
  const a = new AlpacaByoAdapter('paper', 'k', 's', fetchImpl);
  const r = await a.submitOrder(intent);
  assert.equal(r.ok, true);
  assert.equal(orderCalls().length, 1);
  assert.deepEqual(orderCalls()[0].body, {
    symbol: 'AAPL',
    side: 'buy',
    type: 'market',
    time_in_force: 'day',
    notional: '1000.00',
  });
});

test('Alpaca: 소수점 불가 종목은 최신가로 정수 주(qty) 폴백', async () => {
  const { fetchImpl, orderCalls } = fakeAlpaca({ fractionable: false, price: 120 });
  const a = new AlpacaByoAdapter('paper', 'k', 's', fetchImpl);
  const r = await a.submitOrder({ ...intent, notionalAmount: 500 });
  assert.equal(r.ok, true);
  assert.equal(orderCalls()[0].body?.qty, '4'); // floor(500/120)
  assert.equal(orderCalls()[0].body?.notional, undefined);
});

test('Alpaca: 소수점 불가 + 1주 미만 금액은 INVALID (주문 안 보냄)', async () => {
  const { fetchImpl, orderCalls } = fakeAlpaca({ fractionable: false, price: 500 });
  const a = new AlpacaByoAdapter('paper', 'k', 's', fetchImpl);
  const r = await a.submitOrder({ ...intent, notionalAmount: 100 });
  assert.equal(r.ok, false);
  assert.equal(r.status, 'INVALID');
  assert.equal(orderCalls().length, 0);
});

test('Alpaca: 전량 매도 요청은 보유 수량 그대로 qty 매도', async () => {
  const { fetchImpl, orderCalls } = fakeAlpaca({
    fractionable: true,
    position: { qty: 2.5, avg: 100, mv: 250 },
  });
  const a = new AlpacaByoAdapter('paper', 'k', 's', fetchImpl);
  const r = await a.submitOrder({ ...intent, side: 'SELL', notionalAmount: 260 });
  assert.equal(r.ok, true);
  assert.equal(orderCalls()[0].body?.qty, '2.5');
  assert.equal(orderCalls()[0].body?.side, 'sell');
});

test('Alpaca: 부분 매도는 notional', async () => {
  const { fetchImpl, orderCalls } = fakeAlpaca({
    fractionable: true,
    position: { qty: 10, avg: 100, mv: 1000 },
  });
  const a = new AlpacaByoAdapter('paper', 'k', 's', fetchImpl);
  await a.submitOrder({ ...intent, side: 'SELL', notionalAmount: 400 });
  assert.equal(orderCalls()[0].body?.notional, '400.00');
});

test('Alpaca: 자산 조회 404 + notional 거절이면 qty 로 한 번 재시도', async () => {
  const { fetchImpl, orderCalls } = fakeAlpaca({ assetStatus: 404, price: 100, rejectNotional: true });
  const a = new AlpacaByoAdapter('paper', 'k', 's', fetchImpl);
  const r = await a.submitOrder({ ...intent, notionalAmount: 300 });
  assert.equal(r.ok, true);
  assert.equal(orderCalls().length, 2);
  assert.equal(orderCalls()[0].body?.notional, '300.00');
  assert.equal(orderCalls()[1].body?.qty, '3');
});

test('Alpaca: 소수점 거절이 아닌 오류는 정수 주로 재시도하지 않는다', async () => {
  // 'qty' 가 들어간 다른 거절(수량 부족 등)까지 재시도하면 같은 주문이 두 번 나갈 수 있다.
  const { fetchImpl, orderCalls } = fakeAlpaca({ assetStatus: 404, price: 100, rejectMessage: 'insufficient qty available for order' });
  const a = new AlpacaByoAdapter('paper', 'k', 's', fetchImpl);
  const r = await a.submitOrder({ ...intent, notionalAmount: 300 });
  assert.equal(r.ok, false);
  assert.equal(r.status, 'REJECTED');
  assert.equal(orderCalls().length, 1);
  assert.equal(orderCalls()[0].body?.notional, '300.00');
});

test('Alpaca: 소수점 거절 문구(fractional)면 정수 주로 재시도한다', async () => {
  const { fetchImpl, orderCalls } = fakeAlpaca({ assetStatus: 404, price: 100, rejectMessage: 'fractional orders are not supported for this asset' });
  const a = new AlpacaByoAdapter('paper', 'k', 's', fetchImpl);
  const r = await a.submitOrder({ ...intent, notionalAmount: 300 });
  assert.equal(r.ok, true);
  assert.equal(orderCalls().length, 2);
  assert.equal(orderCalls()[1].body?.qty, '3');
});

test('Alpaca: 키가 없으면 QUEUED', async () => {
  const a = new AlpacaByoAdapter('live', '', '');
  const r = await a.submitOrder({ ...intent, broker: 'ALPACA_LIVE' });
  assert.equal(r.status, 'QUEUED');
  assert.equal(r.broker, 'ALPACA_LIVE');
});

test('Alpaca: 계좌·포지션·시계 읽기', async () => {
  const { fetchImpl } = fakeAlpaca({ position: { qty: 1, avg: 10, mv: 10 } });
  const a = new AlpacaByoAdapter('paper', 'k', 's', fetchImpl);
  const account = await a.getAccount();
  assert.equal(account.account?.cash, 5000);
  const clock = await a.getClock();
  assert.equal(clock.clock?.isOpen, true);
});
