/**
 * 2026-12-13 사용자 규칙 검증.
 *  ① 비트코인 4년 주기 — 하락한 해(2018·2022·2026…) 다음 해 1월 매수, 주기 마지막 해
 *     (2017·2021·2025…) 12월 20일 이후 매도, 하락한 해는 STRICT_NO_HOLD, 자금 20% 한도.
 *  ② 신기술 주도주 영구 보유 — 그 해 이익의 25%를 신기술 섹터 1위에 넣고 팔지 않는다.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BitcoinCyclePolicy,
  GuruPickTripleEngine,
  defaultStrategyConfig,
  pickForeverTechLeader,
  type MarketSnapshot,
  type Position,
  type StrategyConfig,
} from '../src/engine/tripleEngine';

function cfg(overrides: Partial<StrategyConfig> = {}): StrategyConfig {
  return { ...defaultStrategyConfig(100_000), ...overrides };
}

function snap(overrides: Partial<MarketSnapshot> = {}): MarketSnapshot {
  return {
    ticker: 'TEST',
    assetClass: 'EQUITY',
    sector: 'SEMICONDUCTOR',
    price: 100,
    prevHigh: 99,
    recentLow: 90,
    ma20: 98,
    rsi14: 50,
    peakPrice1y: 120,
    fairValue: 110,
    qualityScore: 85,
    cashRunwayYears: 3,
    coreMoatIntact: true,
    isStructurallyBroken: false,
    yearsSinceLastPandemic: 6.8,
    narrativeHypeSpike: false,
    marketOverheat: false,
    ...overrides,
  };
}

const btcPos = (overrides: Partial<Position> = {}): Position => ({
  id: 'btc1',
  track: 'LONG_400X',
  ticker: 'IBIT',
  assetClass: 'CRYPTO_BTC',
  sector: 'CRYPTO',
  shares: 10,
  entryPrice: 100,
  stopLow: 0,
  trancheStep: 1,
  ...overrides,
});

// ---------------------------------------------------------------------------
// ① 비트코인 4년 주기
// ---------------------------------------------------------------------------
test('BTC 주기 라벨: 하락한 해 다음 해 1월 매수 · 주기 마지막 해 12월 매도', () => {
  const p = new BitcoinCyclePolicy();
  // 주기 마지막 해 = 다음 해가 하락한 해
  assert.equal(p.getActionForYear(2017), 'SELL_EXIT');
  assert.equal(p.getActionForYear(2021), 'SELL_EXIT');
  assert.equal(p.getActionForYear(2025), 'SELL_EXIT');
  assert.equal(p.getActionForYear(2029), 'SELL_EXIT');
  // 하락한 해
  assert.equal(p.getActionForYear(2018), 'STRICT_NO_HOLD');
  assert.equal(p.getActionForYear(2022), 'STRICT_NO_HOLD');
  assert.equal(p.getActionForYear(2026), 'STRICT_NO_HOLD');
  assert.equal(p.getActionForYear(2030), 'STRICT_NO_HOLD');
  // 매수 다음 해·그다음 해
  assert.equal(p.getActionForYear(2019), 'HOLD');
  assert.equal(p.getActionForYear(2020), 'HOLD');
  assert.equal(p.getActionForYear(2023), 'HOLD');
  assert.equal(p.getActionForYear(2024), 'HOLD');
  assert.equal(p.getActionForYear(2027), 'HOLD');
});

test('BTC 매도는 주기 마지막 해 12월 20일 이후에만 — 그 전에는 들고 있는다', () => {
  const p = new BitcoinCyclePolicy();
  assert.equal(p.getActionForDate('2025-06-15'), 'HOLD');
  assert.equal(p.getActionForDate('2025-12-19'), 'HOLD');
  assert.equal(p.getActionForDate('2025-12-20'), 'SELL_EXIT');
  assert.equal(p.getActionForDate('2025-12-31'), 'SELL_EXIT');

  assert.equal(p.requiresForcedExit(2025, 'IBIT', 'CRYPTO_BTC', '2025-06-15'), null);
  assert.equal(p.requiresForcedExit(2025, 'IBIT', 'CRYPTO_BTC', '2025-12-20')?.action, 'SELL_EXIT');
  // 하락한 해는 날짜와 무관하게 미보유
  assert.equal(p.requiresForcedExit(2026, 'IBIT', 'CRYPTO_BTC', '2026-03-02')?.action, 'STRICT_NO_HOLD');
});

test('BTC 신규 진입은 하락한 해 다음 해 1월에만', () => {
  const p = new BitcoinCyclePolicy();
  assert.equal(p.allowsEntry(2027, 'IBIT', 'CRYPTO_BTC', '2027-01-04'), true);
  assert.equal(p.allowsEntry(2027, 'IBIT', 'CRYPTO_BTC', '2027-02-01'), false);
  assert.equal(p.allowsEntry(2023, 'IBIT', 'CRYPTO_BTC', '2023-01-03'), true);
  assert.equal(p.allowsEntry(2023, 'IBIT', 'CRYPTO_BTC', '2023-06-01'), false);
  // 하락한 해(2026) 1월은 매수 창이 아니다
  assert.equal(p.allowsEntry(2026, 'IBIT', 'CRYPTO_BTC', '2026-01-05'), false);
  // 주식은 영향 없음
  assert.equal(p.allowsEntry(2027, 'AAPL', 'EQUITY', '2027-02-01'), true);
});

test('엔진: 2025년 6월에는 BTC 를 팔지 않고, 12월 20일 이후에 청산한다', () => {
  const engine = new GuruPickTripleEngine(cfg());
  engine.positions = [btcPos()];
  engine.cash = 0;
  const s = snap({ ticker: 'IBIT', assetClass: 'CRYPTO_BTC', sector: 'CRYPTO', price: 150 });

  const june = engine.managePositions(s, 2025, new Date('2025-06-15T14:00:00Z'));
  assert.equal(june.length, 0);
  assert.equal(engine.positions.length, 1);

  const dec = engine.managePositions(s, 2025, new Date('2025-12-22T14:00:00Z'));
  assert.equal(dec.length, 1);
  assert.equal(dec[0].action, 'BTC_CYCLE_FORCE_EXIT');
  assert.equal(dec[0].reasonCode, 'BTC_SELL_EXIT');
  assert.equal(engine.positions.length, 0);
});

test('엔진: 비트코인 슬리브는 자금의 20%까지만 산다', () => {
  const engine = new GuruPickTripleEngine(cfg());
  engine.universeMgr.activeTickers = new Set(['IBIT']);
  engine.cash = 100_000;
  const s = snap({ ticker: 'IBIT', assetClass: 'CRYPTO_BTC', sector: 'CRYPTO', price: 50, fairValue: 100, peakPrice1y: 120 });

  const first = engine.evaluateEntries(s, { IBIT: 50 }, 2023, new Date('2023-01-10T14:00:00Z'));
  const buy = first.find((e) => e.action === 'BUY_LONG_400X');
  assert.ok(buy, '1월 매수 창에서는 산다');
  assert.ok(Number(buy!.amount) <= 20_000 + 1e-6, `20% 한도 ${buy!.amount}`);

  // 이미 25% 들고 있으면 더 사지 않는다
  const full = new GuruPickTripleEngine(cfg());
  full.universeMgr.activeTickers = new Set(['IBIT']);
  full.cash = 75_000;
  full.positions = [btcPos({ shares: 500 })];
  const second = full.evaluateEntries(s, { IBIT: 50 }, 2023, new Date('2023-01-10T14:00:00Z'));
  assert.equal(second.some((e) => e.action === 'BUY_LONG_400X'), false);
});

// ---------------------------------------------------------------------------
// ② 신기술 주도주 영구 보유
// ---------------------------------------------------------------------------
test('신기술 주도주: 신기술 섹터 중 모멘텀 1위만 고른다', () => {
  const pick = pickForeverTechLeader([
    { ticker: 'PLTR', sector: 'AI_SOFTWARE', growthMomentumScore: 82, qualityScore: 70 },
    { ticker: 'NVDA', sector: 'SEMICONDUCTOR', growthMomentumScore: 91, qualityScore: 88 },
    { ticker: 'COST', sector: 'CONSUMER', growthMomentumScore: 99, qualityScore: 95 },
    { ticker: 'SYM', sector: 'ROBOTICS', growthMomentumScore: 87, qualityScore: 62 },
  ]);
  assert.deepEqual(pick, { ticker: 'NVDA', sector: 'SEMICONDUCTOR' });
  assert.equal(pickForeverTechLeader([{ ticker: 'COST', sector: 'CONSUMER', growthMomentumScore: 99, qualityScore: 95 }]), null);
});

test('영구 보유 기본 비율은 이익의 25% (0.25)', () => {
  assert.equal(defaultStrategyConfig(100_000).foreverTechSeedRatio, 0.25);
});

test('영구 보유 씨앗: 그 해 이익의 25%만, 이익이 없으면 심지 않는다', () => {
  const engine = new GuruPickTripleEngine(cfg());
  const prices = { NVDA: 100 };

  assert.equal(
    engine.seedForeverTech({ year: 2026, annualProfit: 0, alreadyThisYear: false, leaderTicker: 'NVDA' }, prices),
    null,
  );
  assert.equal(
    engine.seedForeverTech({ year: 2026, annualProfit: -5_000, alreadyThisYear: false, leaderTicker: 'NVDA' }, prices),
    null,
  );

  const event = engine.seedForeverTech({ year: 2026, annualProfit: 10_000, alreadyThisYear: false, leaderTicker: 'NVDA', leaderSector: 'SEMICONDUCTOR' }, prices);
  assert.ok(event);
  assert.equal(event!.action, 'SEED_FOREVER_TECH');
  assert.equal(event!.amount, 2_500); // 10,000 × 25%
  assert.equal(event!.reasonParams?.pct, 25);
  assert.equal(engine.positions.length, 1);
  assert.equal(engine.positions[0].track, 'FOREVER_TECH');
  assert.equal(engine.positions[0].openedYear, 2026);
  assert.equal(engine.cash, 100_000 - 2_500);

  // 같은 해에 두 번 심지 않는다
  assert.equal(
    engine.seedForeverTech({ year: 2026, annualProfit: 10_000, alreadyThisYear: false, leaderTicker: 'NVDA' }, prices),
    null,
  );
  // 저장된 연도로도 막힌다
  assert.equal(
    engine.seedForeverTech({ year: 2026, annualProfit: 10_000, alreadyThisYear: true, leaderTicker: 'NVDA' }, prices),
    null,
  );
});

test('영구 보유 포지션은 익절·손절·구조적 청산·BTC 게이트에서 팔지 않는다', () => {
  const engine = new GuruPickTripleEngine(cfg());
  engine.positions = [
    {
      id: 'forever1',
      track: 'FOREVER_TECH',
      ticker: 'NVDA',
      assetClass: 'EQUITY',
      sector: 'SEMICONDUCTOR',
      shares: 10,
      entryPrice: 10,
      stopLow: 0,
      trancheStep: 1,
      openedYear: 2026,
    },
  ];
  engine.cash = 0;
  // +900% 이고 해자가 깨진 것처럼 보여도 그대로 둔다
  const events = engine.managePositions(
    snap({ ticker: 'NVDA', price: 100, isStructurallyBroken: true, coreMoatIntact: false }),
    2026,
    new Date('2026-12-13T14:00:00Z'),
  );
  assert.equal(events.length, 0);
  assert.equal(engine.positions.length, 1);
  assert.equal(engine.positions[0].track, 'FOREVER_TECH');
});

test('step(): 영구 보유 씨앗이 이벤트로 나오고 applySignal 로 집행된다', () => {
  const engine = new GuruPickTripleEngine(cfg());
  const s = snap({ ticker: 'NVDA', price: 100, fairValue: 90 });
  const res = engine.step([s], 2026, undefined, false, undefined, {
    accrueInterest: false,
    now: new Date('2026-12-13T14:00:00Z'),
    foreverTech: { year: 2026, annualProfit: 20_000, alreadyThisYear: false, leaderTicker: 'NVDA', leaderSector: 'SEMICONDUCTOR' },
  });
  const seed = res.events.find((e) => e.action === 'SEED_FOREVER_TECH');
  assert.ok(seed, res.events.map((e) => e.action).join(','));
  assert.equal(seed!.amount, 5_000); // 20,000 × 25%

  const live = new GuruPickTripleEngine(cfg());
  const applied = live.applySignal(seed!, 100, { NVDA: 100 });
  assert.equal(applied.applied, true);
  assert.equal(live.positions[0].track, 'FOREVER_TECH');
  assert.equal(live.positions[0].openedYear, 2026);
});
