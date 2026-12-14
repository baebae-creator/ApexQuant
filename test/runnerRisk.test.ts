/// <reference types="node" />
/**
 * 러너 + 리스크 게이트 통합 — "위험한 주문은 실제로 나가지 않는가".
 * 가짜 브로커(어댑터)로 계좌·주문가능수량·미체결을 흉내 내고, 주문이 전송됐는지 센다.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  emptyState,
  renderSummary,
  runAutoTrade,
  type AutoTradeState,
  type BrokerSnapshot,
} from '../src/lib/autoTrade/runner';
import type {
  BrokerAdapter,
  BrokerId,
  BrokerRiskCapabilities,
  OrderIntent,
  OrderResult,
  OrderableInfo,
  OrderableRequest,
} from '../src/lib/broker';
import { DEFAULT_RISK_LIMITS, type RiskLimits } from '../src/lib/risk';
import { marketFixture } from './fixtures';

const OPEN_MONDAY = new Date('2026-12-14T14:40:00Z'); // 09:40 ET
const NVDA_DIP = { NVDA: { price: 50, ma200: 200, peak1y: 250, prevHigh: 49, recentLow: 45, rsi14: 20 } };

interface FakeOptions {
  orderable?: number;
  openOrders?: { ticker: string; side: 'BUY' | 'SELL'; qty: number; orderId?: string }[];
}

class FakeBroker implements BrokerAdapter, BrokerRiskCapabilities {
  readonly broker: BrokerId;
  sent: OrderIntent[] = [];
  constructor(
    broker: BrokerId = 'ALPACA_LIVE',
    private readonly opts: FakeOptions = {},
  ) {
    this.broker = broker;
  }
  async submitOrder(intent: OrderIntent): Promise<OrderResult> {
    this.sent.push(intent);
    return { ok: true, status: 'SUBMITTED', broker: this.broker, orderId: `O-${this.sent.length}`, message: 'ok', notional: intent.notionalAmount };
  }
  async getOrderableQty(_req: OrderableRequest): Promise<{ ok: boolean; info?: OrderableInfo; error?: string }> {
    return { ok: true, info: { qty: this.opts.orderable ?? 10_000, source: 'fake' } };
  }
  async getOpenOrders() {
    return { ok: true, orders: this.opts.openOrders ?? [] };
  }
}

const snapshot: BrokerSnapshot = { cashUsd: 100_000, equityUsd: 100_000, positions: [] };
const state = (over: Partial<AutoTradeState> = {}): AutoTradeState => ({ ...emptyState(100_000, OPEN_MONDAY), ...over });

async function run(opts: {
  adapter: BrokerAdapter;
  liveConfirmed?: boolean;
  limits?: Partial<RiskLimits>;
  state?: AutoTradeState;
  provider?: 'alpaca_live' | 'alpaca_paper';
}) {
  return runAutoTrade({
    now: OPEN_MONDAY,
    provider: opts.provider ?? 'alpaca_live',
    tradeMode: 'LIVE',
    force: false,
    state: opts.state ?? state(),
    market: marketFixture(NVDA_DIP),
    broker: snapshot,
    adapter: opts.adapter,
    caps: { minOrderNotional: 10, maxOrderUsd: 0 },
    risk: {
      limits: { ...DEFAULT_RISK_LIMITS, ...(opts.limits ?? {}) },
      liveConfirmed: opts.liveConfirmed ?? false,
    },
  });
}

test('LIVE 실계좌인데 확인이 없으면 주문이 0건, 사유는 LIVE_NOT_CONFIRMED', async () => {
  const adapter = new FakeBroker();
  const { report, state: next } = await run({ adapter });
  assert.equal(adapter.sent.length, 0);
  assert.equal(report.intents.length, 0);
  assert.equal(report.rejectedOrders.length, 1);
  assert.equal(report.rejectedOrders[0].code, 'LIVE_NOT_CONFIRMED');
  assert.match(renderSummary(report), /위험 거부/);
  // 거부된 주문은 일일 카운터를 태우지 않는다
  assert.equal(next.risk?.orders ?? 0, 0);
});

test('확인을 넣으면 같은 조건에서 주문이 나가고 카운터가 오른다', async () => {
  const adapter = new FakeBroker();
  const { report, state: next } = await run({ adapter, liveConfirmed: true });
  assert.equal(adapter.sent.length, 1);
  assert.equal(adapter.sent[0].ticker, 'NVDA');
  assert.equal(report.rejectedOrders.length, 0);
  assert.equal(next.risk?.orders, 1);
  assert.equal(next.risk?.day, '2026-12-14');
});

test('같은 종목 같은 방향 미체결이 있으면 DUPLICATE_OPEN_ORDER 로 막는다', async () => {
  const adapter = new FakeBroker('ALPACA_LIVE', { openOrders: [{ ticker: 'NVDA', side: 'BUY', qty: 5, orderId: 'O-9' }] });
  const { report } = await run({ adapter, liveConfirmed: true });
  assert.equal(adapter.sent.length, 0);
  assert.equal(report.rejectedOrders[0].code, 'DUPLICATE_OPEN_ORDER');
  assert.match(report.rejectedOrders[0].detail, /O-9/);
});

test('브로커 주문가능수량보다 많으면 ORDERABLE_QTY_EXCEEDED', async () => {
  const adapter = new FakeBroker('ALPACA_LIVE', { orderable: 2 });
  const { report } = await run({ adapter, liveConfirmed: true });
  assert.equal(adapter.sent.length, 0);
  assert.equal(report.rejectedOrders[0].code, 'ORDERABLE_QTY_EXCEEDED');
});

test('일일 건수 한도에 걸리면 DAILY_ORDER_LIMIT', async () => {
  const adapter = new FakeBroker();
  const { report } = await run({
    adapter,
    liveConfirmed: true,
    limits: { maxDailyOrders: 1 },
    state: state({ risk: { day: '2026-12-14', orders: 1, notionalUsd: 20_000 } }),
  });
  assert.equal(adapter.sent.length, 0);
  assert.equal(report.rejectedOrders[0].code, 'DAILY_ORDER_LIMIT');
});

test('킬 스위치는 모든 주문을 막는다', async () => {
  const adapter = new FakeBroker();
  const { report } = await run({ adapter, liveConfirmed: true, limits: { killSwitch: true } });
  assert.equal(adapter.sent.length, 0);
  assert.equal(report.rejectedOrders[0].code, 'KILL_SWITCH');
});

test('모의계좌(alpaca_paper)는 확인 없이도 LIVE 실행된다', async () => {
  const adapter = new FakeBroker('ALPACA_PAPER');
  const { report } = await run({ adapter, provider: 'alpaca_paper' });
  assert.equal(adapter.sent.length, 1);
  assert.equal(report.rejectedOrders.length, 0);
});

test('DRY_RUN 은 확인 없이도 주문을 만들되 보내지 않는다', async () => {
  const adapter = new FakeBroker();
  const { report } = await runAutoTrade({
    now: OPEN_MONDAY,
    provider: 'alpaca_live',
    tradeMode: 'DRY_RUN',
    force: false,
    state: state(),
    market: marketFixture(NVDA_DIP),
    caps: { minOrderNotional: 10, maxOrderUsd: 0 },
  });
  assert.equal(adapter.sent.length, 0);
  assert.equal(report.intents.length, 1);
  assert.equal(report.intents[0].status, 'SIMULATED');
});
