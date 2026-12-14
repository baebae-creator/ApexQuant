import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyAllInState, runAllIn, barsBefore, type AllInMarket } from '../src/lib/autoTrade/allInRunner';
import type { Bars } from '../src/engine/bars';
import type { OrderIntent, OrderResult } from '../src/lib/broker';

// 2026-12-14(월) 09:40 ET = 14:40 UTC → 개장 슬롯
const NOW = new Date('2026-12-14T14:40:00Z');

function calendar(from: string, to: string) {
  const out: string[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() % 6 !== 0) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}
const bars = (dates: string[], f: (i: number) => number): Bars => {
  const c = dates.map((_, i) => f(i));
  return { dates, open: c, high: c, low: c, close: c };
};

function market(dipTicker?: string): AllInMarket {
  const dates = calendar('2025-10-01', '2026-12-14'); // 마지막 날(오늘)은 장중 봉 → 잘려야 함
  const n = dates.length;
  const quarters = ['2024-12-31', '2025-03-31', '2025-06-30', '2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30', '2026-09-30'].map((end, k) => ({ end, filed: end, revenue: 100 + k * 5, netIncome: 10 }));
  const b: Record<string, Bars> = { SPY: bars(dates, () => 500) };
  if (dipTicker) b[dipTicker] = bars(dates, (i) => (i < n - 40 ? 100 : 40)); // 고점 대비 -60%
  return { bars: b, fundamentals: dipTicker ? { [dipTicker]: quarters } : {}, prices: { SPY: 500, IBIT: 50, ...(dipTicker ? { [dipTicker]: 40 } : {}) } };
}

const caps = { minOrderNotional: 10, maxOrderUsd: 0 };

test('오늘 진행 중인 봉은 판단에서 뺀다', () => {
  const b = bars(['2026-12-10', '2026-12-11', '2026-12-14'], () => 1);
  assert.deepEqual(barsBefore(b, '2026-12-14').dates, ['2026-12-10', '2026-12-11']);
});

test('DRY_RUN 첫 실행: 현금 전부 SPY 로(현금 0)', async () => {
  const { state, report } = await runAllIn({ now: NOW, provider: 'alpaca_paper', tradeMode: 'DRY_RUN', force: false, state: emptyAllInState(100_000), market: market(), caps, universe: [] });
  assert.equal(report.skipped, null);
  assert.equal(report.decidedOn, '2026-12-11');
  assert.equal(report.intents.length, 1);
  assert.equal(report.intents[0].ticker, 'SPY');
  assert.ok(state.cashUsd < 1);
  assert.equal(state.holdings[0].sleeve, 'PARK');
});

test('DRY_RUN: 과잉하락 종목이 오면 SPY 를 팔아 1차 매집, 같은 슬롯은 다시 안 돈다', async () => {
  const first = await runAllIn({ now: NOW, provider: 'alpaca_paper', tradeMode: 'DRY_RUN', force: true, state: emptyAllInState(100_000), market: market(), caps, universe: [] });
  const { state, report } = await runAllIn({ now: NOW, provider: 'alpaca_paper', tradeMode: 'DRY_RUN', force: false, state: { ...first.state, slotRuns: {} }, market: market('MU'), caps, universe: ['MU'] });
  const sides = report.intents.map((i) => `${i.side} ${i.ticker}`);
  assert.deepEqual(sides.slice(0, 2), ['SELL SPY', 'BUY MU'], sides.join(', '));
  const mu = state.holdings.find((h) => h.ticker === 'MU')!;
  assert.ok(Math.abs(mu.cost - (100_000 * 0.25) / 3) < 300, `${mu.cost}`); // 자금의 25% ÷ 3
  const again = await runAllIn({ now: NOW, provider: 'alpaca_paper', tradeMode: 'DRY_RUN', force: false, state, market: market('MU'), caps, universe: ['MU'] });
  assert.ok(again.report.skipped?.includes('이미 실행됨'));
});

test('LIVE: 매도가 매수보다 먼저 나가고, 비트코인 주문은 IBIT 으로 나간다', async () => {
  const sent: OrderIntent[] = [];
  const submit = async (i: OrderIntent): Promise<OrderResult> => {
    sent.push(i);
    return { ok: true, status: 'SUBMITTED', broker: i.broker, message: 'ok', notional: i.notionalAmount };
  };
  // 2027-01-04(월) 개장 → 2026 은 하락한 해 → 비트코인 매수
  const now = new Date('2027-01-04T14:40:00Z');
  const m = market('MU');
  const dates = calendar('2025-10-01', '2027-01-04');
  m.bars.SPY = bars(dates, () => 500);
  m.bars.MU = bars(dates, () => 100); // 매집 신호 없음
  m.btc = bars(dates, () => 90_000);
  const state = emptyAllInState(0);
  state.holdings = [{ ticker: 'SPY', sleeve: 'PARK', shares: 200, cost: 100_000, tranches: 1 }];
  const { report } = await runAllIn({
    now,
    provider: 'kis_live',
    tradeMode: 'LIVE',
    force: false,
    state,
    market: m,
    broker: { cashUsd: 0, equityUsd: 100_000, positions: [{ ticker: 'SPY', qty: 200, avgPrice: 500, marketValue: 100_000 }] },
    submit,
    caps,
    universe: ['MU'],
    // 2026-12-14부터 실계좌 LIVE 는 명시 확인이 있어야 주문이 나간다.
    risk: { liveConfirmed: true },
  });
  assert.equal(report.skipped, null, String(report.skipped));
  assert.deepEqual(sent.map((s) => `${s.side} ${s.ticker}`), ['SELL SPY', 'BUY IBIT']);
  assert.ok(Math.abs(sent[1].notionalAmount - 20_000) < 200, `${sent[1].notionalAmount}`);
});
