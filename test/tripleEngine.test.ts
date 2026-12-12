/// <reference types="node" />
/**
 * GuruPickTripleEngine 포트 검증 테스트.
 * 원본 Python 규칙(비트코인 4년 주기 · 동적 섹터 RS · 3트랙 · 현금/금 워터폴 · HWM)을
 * 숫자로 확인한다. 실행: npm test
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BitcoinCyclePolicy,
  DynamicSectorLeaderTracker,
  GuruPickTripleEngine,
  LeadStockScorer,
  MarketSnapshot,
  Position,
  QuarterlyHwmSettlement,
  RawMarketRecord,
  computeMarketRegime,
  defaultStrategyConfig,
  StagedBreakoutScaler,
  type FundingLine,
  type StrategyConfig,
  type TrendCheckInput,
} from '../src/engine/tripleEngine';

function config(overrides: Partial<StrategyConfig> = {}): StrategyConfig {
  return { ...defaultStrategyConfig(100_000), ...overrides };
}

function record(overrides: Partial<RawMarketRecord> = {}): RawMarketRecord {
  return {
    ticker: 'TEST',
    assetClass: 'EQUITY',
    sector: 'SEMICONDUCTOR',
    marketCap: 50_000_000_000,
    avgDailyDollarVol: 2_000_000_000,
    relStrength1m: 0.02,
    relStrength3m: 0.05,
    relStrength6m: 0.08,
    relStrength12m: 0.1,
    revenueGrowthYoy: 0.2,
    earningsGrowthYoy: 0.2,
    cashRunwayYears: 3,
    coreMoatIntact: true,
    isStructurallyBroken: false,
    isCoreAnchor: false,
    ...overrides,
  };
}

function snapshot(overrides: Partial<MarketSnapshot> = {}): MarketSnapshot {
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

function engineWith(records: RawMarketRecord[], cfg = config()) {
  const engine = new GuruPickTripleEngine(cfg);
  engine.refreshFromRawRecords(records);
  return engine;
}

// ---------------------------------------------------------------------------
// English-default USD paper config
// ---------------------------------------------------------------------------
test('기본 설정: English-default USD paper ($100k · $500M · $5M)', () => {
  const cfg = defaultStrategyConfig();
  assert.equal(cfg.executionMode, 'SIGNAL_ONLY');
  assert.equal(cfg.defaultLocale, 'en');
  assert.equal(cfg.currency, 'USD');
  assert.equal(cfg.totalCapital, 100_000);
  assert.equal(cfg.minMarketCap, 500_000_000);
  assert.equal(cfg.minAvgDollarVol, 5_000_000);
  assert.equal(cfg.long400xMaxAllocRatio, 0.65);
  assert.equal(cfg.bounceMaxAllocRatio, 0.15);
  assert.equal(cfg.pandemicMaxAllocRatio, 0.15);
  assert.deepEqual(cfg.pandemicTranches, [0.3, 0.35, 0.35]);
  assert.equal(cfg.pandemicTakeProfitPct, 7);
});

// ---------------------------------------------------------------------------
// BitcoinCyclePolicy
// ---------------------------------------------------------------------------
test('BitcoinCyclePolicy: 2023-2026 명시 규칙과 4년 순환', () => {
  const p = new BitcoinCyclePolicy();
  assert.equal(p.getActionForYear(2023), 'HOLD');
  assert.equal(p.getActionForYear(2024), 'HOLD');
  assert.equal(p.getActionForYear(2025), 'SELL_EXIT');
  assert.equal(p.getActionForYear(2026), 'STRICT_NO_HOLD');
  // 2027 → (2027-2023)%4+1 = 1 → HOLD, 2028 → 2 → HOLD, 2029 → 3 → SELL_EXIT, 2030 → 4 → STRICT_NO_HOLD
  assert.equal(p.getActionForYear(2027), 'HOLD');
  assert.equal(p.getActionForYear(2028), 'HOLD');
  assert.equal(p.getActionForYear(2029), 'SELL_EXIT');
  assert.equal(p.getActionForYear(2030), 'STRICT_NO_HOLD');
  // 음수 나머지도 Python 과 같게 (2022 → 4년차 → STRICT_NO_HOLD)
  assert.equal(p.getActionForYear(2022), 'STRICT_NO_HOLD');
  assert.equal(p.getActionForYear(2021), 'SELL_EXIT');
});

test('BitcoinCyclePolicy: BTC/IBIT 진입 차단과 강제 청산 사유', () => {
  const p = new BitcoinCyclePolicy();
  assert.equal(p.isBtc('IBIT', ''), true);
  assert.equal(p.isBtc('BTC-USD', ''), true);
  assert.equal(p.isBtc('whatever', 'CRYPTO_BTC'), true);
  assert.equal(p.isBtc('AAPL', ''), false);

  assert.equal(p.allowsEntry(2023, 'IBIT', 'CRYPTO_BTC'), true);
  assert.equal(p.allowsEntry(2025, 'IBIT', 'CRYPTO_BTC'), false);
  assert.equal(p.allowsEntry(2026, 'IBIT', 'CRYPTO_BTC'), false);
  assert.equal(p.allowsEntry(2026, 'AAPL', 'EQUITY'), true);

  assert.equal(p.requiresForcedExit(2024, 'IBIT', 'CRYPTO_BTC'), null);
  assert.equal(p.requiresForcedExit(2025, 'IBIT', 'CRYPTO_BTC')?.action, 'SELL_EXIT');
  assert.equal(p.requiresForcedExit(2026, 'IBIT', 'CRYPTO_BTC')?.action, 'STRICT_NO_HOLD');
  assert.equal(p.requiresForcedExit(2026, 'AAPL', 'EQUITY'), null);
});

test('BTC 포지션은 2026년에 강제 청산된다', () => {
  const cfg = config();
  const engine = engineWith([record({ ticker: 'IBIT', assetClass: 'CRYPTO_BTC', sector: 'CRYPTO', isCoreAnchor: true })], cfg);
  engine.positions = [
    { id: 'p1', track: 'LONG_400X', ticker: 'IBIT', assetClass: 'CRYPTO_BTC', sector: 'CRYPTO', shares: 10, entryPrice: 100, stopLow: 0, trancheStep: 1 },
  ];
  engine.cash = 0;
  const events = engine.managePositions(snapshot({ ticker: 'IBIT', assetClass: 'CRYPTO_BTC', sector: 'CRYPTO', price: 150 }), 2026);
  assert.equal(events.length, 1);
  assert.equal(events[0].action, 'BTC_CYCLE_FORCE_EXIT');
  assert.equal(events[0].reasonCode, 'BTC_STRICT_NO_HOLD');
  assert.equal(engine.positions.length, 0);
  assert.equal(engine.cash, 1500);
});

test('BTC 신규 진입은 HOLD 연도가 아니면 막힌다', () => {
  const cfg = config();
  const engine = engineWith([record({ ticker: 'IBIT', assetClass: 'CRYPTO_BTC', sector: 'CRYPTO', isCoreAnchor: true })], cfg);
  const ev = engine.evaluateEntries(
    snapshot({ ticker: 'IBIT', assetClass: 'CRYPTO_BTC', sector: 'CRYPTO', price: 50, fairValue: 100 }),
    { IBIT: 50 },
    2026,
  );
  assert.deepEqual(ev, []);
  assert.equal(engine.positions.length, 0);
});

// ---------------------------------------------------------------------------
// DynamicSectorLeaderTracker
// ---------------------------------------------------------------------------
test('DynamicSectorLeaderTracker: 1m/3m/6m 가중 RS로 리더·2위 판정', () => {
  const cfg = config();
  const tracker = new DynamicSectorLeaderTracker(cfg);
  const records = [
    record({ ticker: 'NVDA', sector: 'SEMICONDUCTOR', relStrength1m: 0.2, relStrength3m: 0.3, relStrength6m: 0.3 }),
    record({ ticker: 'AMD', sector: 'SEMICONDUCTOR', relStrength1m: 0.15, relStrength3m: 0.25, relStrength6m: 0.28 }),
    record({ ticker: 'SMR', sector: 'SMR_FOUNDRY_POWER', relStrength1m: 0.1, relStrength3m: 0.15, relStrength6m: 0.18 }),
    record({ ticker: 'TSLA', sector: 'ROBOTICS', relStrength1m: 0.12, relStrength3m: 0.18, relStrength6m: 0.2 }),
    record({ ticker: 'NPCE', sector: 'BCI', relStrength1m: -0.1, relStrength3m: -0.05, relStrength6m: 0.02 }),
    record({ ticker: 'PFE', sector: 'VACCINE_BIO', relStrength1m: 0.5, relStrength3m: 0.5, relStrength6m: 0.5 }),
  ];
  const info = tracker.updateFromRecords(records);
  assert.equal(info.currentLeader, 'SEMICONDUCTOR');
  assert.equal(info.runnerUp, 'ROBOTICS');
  assert.ok(info.sectorScores.SEMICONDUCTOR > info.sectorScores.ROBOTICS);
  assert.equal(info.sectorScores.VACCINE_BIO, undefined, '백신은 섹터 순위에서 분리');
  assert.equal(tracker.bonusForSector('SEMICONDUCTOR'), 10);
  assert.equal(tracker.bonusForSector('ROBOTICS'), 5);
  assert.equal(tracker.bonusForSector('BCI'), 0);
});

test('DynamicSectorLeaderTracker: 2점 미만 차이는 리더 교체 없음, 넘으면 교체', () => {
  const cfg = config();
  const tracker = new DynamicSectorLeaderTracker(cfg);
  const leader = record({ ticker: 'A', sector: 'ALPHA', relStrength1m: 0.2, relStrength3m: 0.2, relStrength6m: 0.2 });
  const near = record({ ticker: 'B', sector: 'BETA', relStrength1m: 0.19, relStrength3m: 0.19, relStrength6m: 0.19 });
  tracker.updateFromRecords([leader, near]);
  assert.equal(tracker.currentLeader, 'ALPHA');

  // BETA 를 5%p 높여도 점수 차가 2점 미만이면 유지된다.
  const slightlyAhead = record({ ticker: 'B', sector: 'BETA', relStrength1m: 0.21, relStrength3m: 0.21, relStrength6m: 0.21 });
  const info = tracker.updateFromRecords([leader, slightlyAhead]);
  assert.equal(info.currentLeader, 'ALPHA');
  assert.equal(info.switched, false);

  const clearlyAhead = record({ ticker: 'B', sector: 'BETA', relStrength1m: 0.5, relStrength3m: 0.5, relStrength6m: 0.5 });
  const info2 = tracker.updateFromRecords([leader, clearlyAhead]);
  assert.equal(info2.currentLeader, 'BETA');
  assert.equal(info2.switched, true);
});

// ---------------------------------------------------------------------------
// LeadStockScorer
// ---------------------------------------------------------------------------
test('LeadStockScorer: 하드 게이트·가중치·해자 보너스·섹터 보너스', () => {
  const cfg = config();
  const tracker = new DynamicSectorLeaderTracker(cfg);
  tracker.updateFromRecords([
    record({ ticker: 'NVDA', sector: 'SEMICONDUCTOR', relStrength1m: 0.3, relStrength3m: 0.3, relStrength6m: 0.3 }),
    record({ ticker: 'SMR', sector: 'SMR_FOUNDRY_POWER' }),
  ]);
  const scorer = new LeadStockScorer(cfg, tracker);

  const broken = record({ isStructurallyBroken: true });
  assert.equal(scorer.passesHardGate(broken), false);

  const small = record({ marketCap: 100_000_000, avgDailyDollarVol: 1_000_000, cashRunwayYears: 0.5 });
  assert.equal(scorer.passesHardGate(small), false);
  assert.equal(scorer.passesHardGate(record({ isCoreAnchor: true, marketCap: 1, avgDailyDollarVol: 1, cashRunwayYears: 0 })), true);

  const strong = record({
    ticker: 'NVDA',
    relStrength3m: 0.3,
    relStrength6m: 0.35,
    relStrength12m: 0.4,
    revenueGrowthYoy: 0.45,
    earningsGrowthYoy: 0.5,
    cashRunwayYears: 3.5,
    marketCap: 15_000_000_000_000,
    avgDailyDollarVol: 60_000_000_000,
  });
  assert.ok(Math.abs(scorer.calcRelativeStrengthScore(strong) - 79.6875) < 1e-9);
  assert.ok(Math.abs(scorer.calcGrowthScore(strong) - 84.0625) < 1e-9);
  assert.equal(scorer.calcCashRunwayScore(strong), 100);
  assert.equal(scorer.calcScaleLiquidityScore(strong), 100);

  const cand = scorer.scoreRecord(strong);
  assert.ok(cand);
  // 0.35*79.6875 + 0.35*84.0625 + 0.15*100 + 0.15*100 + 10(리더 보너스)
  assert.equal(cand!.growthMomentumScore, 97.31);
  assert.equal(cand!.qualityScore, 100); // 104.83 → clamp 100
  assert.equal(cand!.sectorBonus, 10);

  const noMoat = scorer.scoreRecord(record({ ...strong, coreMoatIntact: false }));
  assert.ok(noMoat!.qualityScore < cand!.qualityScore);

  const ranked = scorer.selectTopCandidates([
    record({ ticker: 'LOW', relStrength3m: -0.25, relStrength6m: -0.2, relStrength12m: -0.1 }),
    strong,
    record({ ticker: 'ANCHOR', isCoreAnchor: true, relStrength3m: -0.2, relStrength6m: -0.2, relStrength12m: -0.2 }),
  ]);
  assert.equal(ranked[0].ticker, 'ANCHOR');
  assert.equal(ranked[1].ticker, 'NVDA');
  assert.ok(!ranked.some((c) => c.ticker === 'LOW' && c.growthMomentumScore < 65));
});

// ---------------------------------------------------------------------------
// 백신 풀 · 동적 유니버스
// ---------------------------------------------------------------------------
test('VaccineBioPoolManager: 백신 전용 풀 분리와 편입/제외 diff', () => {
  const cfg = config();
  const engine = new GuruPickTripleEngine(cfg);
  const records = [
    record({ ticker: 'PFE', sector: 'VACCINE_BIO', isCoreAnchor: true, cashRunwayYears: 4 }),
    record({ ticker: 'MRNA', sector: 'VACCINE_BIO', cashRunwayYears: 2.5, relStrength6m: 0.2 }),
    record({ ticker: 'TINYVAX', sector: 'VACCINE_BIO', cashRunwayYears: 0.4 }),
    record({ ticker: 'BROKENVAX', sector: 'VACCINE_BIO', cashRunwayYears: 5, isStructurallyBroken: true }),
    record({ ticker: 'NVDA', sector: 'SEMICONDUCTOR', isCoreAnchor: true }),
  ];
  const info = engine.refreshFromRawRecords(records);
  assert.deepEqual([...engine.vaccineMgr.vaccineTickers].sort(), ['MRNA', 'PFE']);
  assert.equal(info.vaccinePoolCount, 2);
  assert.equal(engine.universeMgr.activeTickers.has('PFE'), true);
  assert.equal(engine.universeMgr.activeTickers.has('TINYVAX'), false);
  assert.equal(engine.universeMgr.activeTickers.has('NVDA'), true);
});

test('DynamicUniverseManager: 활성 유니버스에서 백신은 보호되고 일반은 점수순', () => {
  const cfg = config({ maxActiveUniverseSize: 3 });
  const engine = new GuruPickTripleEngine(cfg);
  const records = [
    record({ ticker: 'PFE', sector: 'VACCINE_BIO', isCoreAnchor: true }),
    record({ ticker: 'NVDA', sector: 'SEMICONDUCTOR', isCoreAnchor: true, relStrength3m: 0.4, relStrength6m: 0.4, relStrength12m: 0.4 }),
    record({ ticker: 'SMR', sector: 'SMR_FOUNDRY_POWER', isCoreAnchor: true, relStrength3m: 0.2, relStrength6m: 0.2, relStrength12m: 0.2 }),
    record({ ticker: 'TSLA', sector: 'ROBOTICS', isCoreAnchor: true, relStrength3m: 0.1, relStrength6m: 0.1, relStrength12m: 0.1 }),
  ];
  const info = engine.refreshFromRawRecords(records);
  assert.equal(info.activeCount, 3);
  assert.ok(engine.universeMgr.activeTickers.has('PFE'));
  assert.ok(engine.universeMgr.activeTickers.has('NVDA'));
  assert.equal(engine.universeMgr.activeTickers.size, 3);
});

// ---------------------------------------------------------------------------
// LONG_400X
// ---------------------------------------------------------------------------
test('LONG_400X: -20% 할인 진입, 25% 트랜치, 65% 상한, +400% 익절', () => {
  const cfg = config();
  const engine = engineWith([record({ ticker: 'AAPL', isCoreAnchor: true })], cfg);
  const snap = snapshot({ ticker: 'AAPL', price: 80, fairValue: 105 });
  const events = engine.evaluateEntries(snap, { AAPL: 80 }, 2026);
  assert.equal(events.length, 1);
  assert.equal(events[0].action, 'BUY_LONG_400X');
  assert.equal(events[0].amount, 16_250); // 100,000 * 0.65 * 0.25
  assert.equal(engine.positions.length, 1);
  assert.equal(engine.positions[0].track, 'LONG_400X');
  assert.ok(Math.abs(engine.positions[0].shares - 203.125) < 1e-9);
  assert.equal(engine.cash, 83_750);

  // 65% 상한: 4번 더 사도 16,250 씩, 상한 근처에서 멈춘다.
  for (let i = 0; i < 3; i++) engine.evaluateEntries(snap, { AAPL: 80 }, 2026);
  const longValue = engine.trackValue('LONG_400X', { AAPL: 80 });
  assert.ok(longValue <= 65_000 + 1e-6);
  assert.ok(engine.cash >= 0);

  // +400% 도달 → 전량 익절
  const exit = engine.managePositions(snapshot({ ticker: 'AAPL', price: 400 }), 2026);
  assert.equal(exit.length, 4);
  assert.ok(exit.every((e) => e.action === 'TAKE_PROFIT_400X'));
  assert.equal(engine.positions.filter((p) => p.track === 'LONG_400X').length, 0);
  assert.ok(engine.cash > 80_000);
});

test('LONG_400X: 할인 기준 미달이면 진입하지 않는다', () => {
  const cfg = config();
  const engine = engineWith([record({ ticker: 'AAPL', isCoreAnchor: true })], cfg);
  const events = engine.evaluateEntries(snapshot({ ticker: 'AAPL', price: 90, fairValue: 105 }), { AAPL: 90 }, 2026);
  assert.deepEqual(events, []);
  assert.equal(engine.positions.length, 0);
});

test('MarketOverheat 잠금: 일반 트랙 진입은 막고 백신 선행 누적은 허용', () => {
  const cfg = config();
  const engine = engineWith([
    record({ ticker: 'AAPL', isCoreAnchor: true }),
    record({ ticker: 'PFE', sector: 'VACCINE_BIO', isCoreAnchor: true }),
  ], cfg);
  const hot = snapshot({ ticker: 'AAPL', price: 70, fairValue: 105, marketOverheat: true });
  assert.deepEqual(engine.evaluateEntries(hot, { AAPL: 70 }, 2026), []);

  const vax = snapshot({ ticker: 'PFE', sector: 'VACCINE_BIO', price: 50, fairValue: 55, yearsSinceLastPandemic: 12.5, marketOverheat: true, rsi14: 45 });
  const ev = engine.evaluateEntries(vax, { PFE: 50 }, 2026);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].action, 'ACCUMULATE_VACCINE_1');
  assert.equal(ev[0].amount, 4_500); // 100,000 * 0.15 * 0.30
});

// ---------------------------------------------------------------------------
// PANDEMIC_VACCINE
// ---------------------------------------------------------------------------
test('PANDEMIC_VACCINE: 12.5년 주기 1차 누적 후 8배(+700%) 익절', () => {
  const cfg = config();
  const engine = engineWith([record({ ticker: 'PFE', sector: 'VACCINE_BIO', isCoreAnchor: true })], cfg);
  const first = engine.step(
    [snapshot({ ticker: 'PFE', sector: 'VACCINE_BIO', price: 50, fairValue: 55, yearsSinceLastPandemic: 12.5, rsi14: 45 })],
    2026,
    undefined,
    false,
    undefined,
    { accrueInterest: false },
  );
  const acc = first.events.find((e) => e.action.startsWith('ACCUMULATE_VACCINE'));
  assert.ok(acc);
  assert.equal(acc!.amount, 4_500);
  assert.equal(first.btcCycleRule, 'STRICT_NO_HOLD');
  assert.equal(engine.positions[0].trancheStep, 1);

  const second = engine.step(
    [snapshot({ ticker: 'PFE', sector: 'VACCINE_BIO', price: 50, fairValue: 55, yearsSinceLastPandemic: 12.6, rsi14: 45 })],
    2026,
    undefined,
    false,
    undefined,
    { accrueInterest: false },
  );
  assert.equal(second.events.find((e) => e.action.startsWith('ACCUMULATE_VACCINE'))!.amount, 5_250); // 15,000*0.35

  const exit = engine.managePositions(
    snapshot({ ticker: 'PFE', sector: 'VACCINE_BIO', price: 400, yearsSinceLastPandemic: 13.5, narrativeHypeSpike: true }),
    2026,
  );
  assert.equal(exit.length, 2); // 1·2차 트랜치 모두 8배 도달
  assert.ok(exit.every((e) => e.action === 'TAKE_PROFIT_8X' && e.reasonCode === 'VACCINE_8X'));
  assert.equal(engine.positions.length, 0);
});

test('PANDEMIC_VACCINE: 주기 밖(6.8년)이면 누적하지 않는다', () => {
  const cfg = config();
  const engine = engineWith([record({ ticker: 'PFE', sector: 'VACCINE_BIO', isCoreAnchor: true })], cfg);
  const ev = engine.evaluateEntries(
    snapshot({ ticker: 'PFE', sector: 'VACCINE_BIO', price: 50, fairValue: 55, yearsSinceLastPandemic: 6.8 }),
    { PFE: 50 },
    2026,
  );
  assert.deepEqual(ev, []);
});

test('PANDEMIC_VACCINE: -18% 손절', () => {
  const cfg = config();
  const engine = engineWith([]);
  engine.positions = [
    { id: 'v1', track: 'PANDEMIC_VACCINE', ticker: 'PFE', assetClass: 'EQUITY', sector: 'VACCINE_BIO', shares: 100, entryPrice: 100, stopLow: 0, trancheStep: 1 },
  ];
  const ev = engine.managePositions(snapshot({ ticker: 'PFE', sector: 'VACCINE_BIO', price: 82 }), 2026);
  assert.equal(ev[0].action, 'STOP_LOSS_VACCINE');
  assert.equal(engine.positions.length, 0);
});

// ---------------------------------------------------------------------------
// CRASH_BOUNCE
// ---------------------------------------------------------------------------
test('CRASH_BOUNCE: -50%·우량성·현금런웨이·해자·저점 방어·반등 통과', () => {
  const cfg = config();
  const engine = engineWith([record({ ticker: 'INTC', sector: 'SEMICONDUCTOR' })], cfg);
  const snap = snapshot({
    ticker: 'INTC',
    sector: 'SEMICONDUCTOR',
    price: 45,
    peakPrice1y: 100,
    recentLow: 44,
    prevHigh: 44.5,
    rsi14: 30,
    qualityScore: 85,
    cashRunwayYears: 2,
    fairValue: 45,
  });
  const gate = engine.passesCrashBounceGate(snap);
  assert.equal(gate.ok, true);
  assert.equal(gate.code, 'BOUNCE_PASS');
  assert.ok(Math.abs(gate.drawdownPct! + 55) < 1e-9);

  const ev = engine.evaluateEntries(snap, { INTC: 45 }, 2026);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].action, 'BUY_CRASH_BOUNCE');
  assert.equal(ev[0].amount, 7_500); // 100,000 * 0.15 * 0.50
  assert.equal(engine.positions[0].stopLow, 44);

  const tp = engine.managePositions(snapshot({ ticker: 'INTC', price: 60, ma20: 55 }), 2026);
  assert.equal(tp[0].action, 'EXIT_BOUNCE');
  assert.equal(tp[0].reasonCode, 'BOUNCE_TAKE_PROFIT');
});

test('CRASH_BOUNCE: 각 실패 사유', () => {
  const cfg = config();
  const engine = new GuruPickTripleEngine(cfg);
  const base = {
    price: 45,
    peakPrice1y: 100,
    recentLow: 44,
    prevHigh: 44.5,
    rsi14: 30,
    qualityScore: 85,
    cashRunwayYears: 2,
  };
  assert.equal(engine.passesCrashBounceGate(snapshot({ ...base, sector: 'VACCINE_BIO' })).code, 'VACCINE_TRACK_SEPARATE');
  assert.equal(engine.passesCrashBounceGate(snapshot({ ...base, isStructurallyBroken: true })).code, 'STRUCTURALLY_BROKEN');
  assert.equal(engine.passesCrashBounceGate(snapshot({ ...base, coreMoatIntact: false })).code, 'MOAT_BROKEN');
  assert.equal(engine.passesCrashBounceGate(snapshot({ ...base, cashRunwayYears: 1 })).code, 'RUNWAY_LOW');
  assert.equal(engine.passesCrashBounceGate(snapshot({ ...base, qualityScore: 60 })).code, 'QUALITY_LOW');
  assert.equal(engine.passesCrashBounceGate(snapshot({ ...base, peakPrice1y: 80 })).code, 'DRAWDOWN_NOT_MET');
  assert.equal(engine.passesCrashBounceGate(snapshot({ ...base, price: 43, recentLow: 44 })).code, 'LOW_BREACHED');
  assert.equal(engine.passesCrashBounceGate(snapshot({ ...base, prevHigh: 46 })).code, 'NO_REBOUND');
});

test('CRASH_BOUNCE: 저점 이탈·-15% 손절', () => {
  const cfg = config();
  const engine = engineWith([]);
  engine.positions = [
    { id: 'b1', track: 'CRASH_BOUNCE', ticker: 'INTC', assetClass: 'EQUITY', sector: 'SEMICONDUCTOR', shares: 100, entryPrice: 50, stopLow: 44, trancheStep: 1 },
  ];
  const ev = engine.managePositions(snapshot({ ticker: 'INTC', price: 43, ma20: 45 }), 2026);
  assert.equal(ev[0].reasonCode, 'BOUNCE_STOP_LOSS');
  assert.equal(engine.positions.length, 0);

  engine.positions = [
    { id: 'b2', track: 'CRASH_BOUNCE', ticker: 'INTC', assetClass: 'EQUITY', sector: 'SEMICONDUCTOR', shares: 100, entryPrice: 100, stopLow: 0, trancheStep: 1 },
  ];
  const ev2 = engine.managePositions(snapshot({ ticker: 'INTC', price: 84 }), 2026);
  assert.equal(ev2[0].reasonCode, 'BOUNCE_STOP_LOSS');
});

// ---------------------------------------------------------------------------
// DEFENSE_PARKING / waterfall
// ---------------------------------------------------------------------------
test('DEFENSE_PARKING: 현금 MMF 일 이자 3.5%/252', () => {
  const cfg = config();
  const engine = new GuruPickTripleEngine(cfg);
  engine.cash = 0;
  engine.positions = [
    { id: 'c1', track: 'DEFENSE_PARKING', ticker: 'CASH_MMF', assetClass: 'CASH_MMF', sector: 'DEFENSE', shares: 10_000, entryPrice: 1, stopLow: 0, trancheStep: 1 },
  ];
  const interest = engine.accrueCashMmfInterest();
  assert.ok(Math.abs(interest - 1.3888888888888888) < 1e-9);
  assert.ok(Math.abs(engine.positions[0].shares - 10_001.388888888889) < 1e-6);
});

test('워터폴: 현금 → 금 순서, 금은 allow_gold 일 때만 25%까지', () => {
  const cfg = config();
  const engine = new GuruPickTripleEngine(cfg);
  engine.cash = 0;
  engine.positions = [
    { id: 'g1', track: 'DEFENSE_PARKING', ticker: 'GLD', assetClass: 'GOLD', sector: 'DEFENSE', shares: 1000, entryPrice: 100, stopLow: 0, trancheStep: 1 },
  ];
  const blocked = engine.drawCashAndGold(40_000, { GLD: 100 }, false);
  assert.equal(blocked, 0);
  assert.equal(engine.positions[0].shares, 1000);

  const logs: FundingLine[] = [];
  const raised = engine.drawCashAndGold(40_000, { GLD: 100 }, true, logs);
  assert.equal(raised, 25_000);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].asset, 'GOLD');
  assert.equal(engine.positions[0].shares, 750);

  engine.cash = 100_000;
  const fromCash = engine.drawCashAndGold(40_000, { GLD: 100 }, true);
  assert.equal(fromCash, 40_000);
  assert.equal(engine.cash, 60_000);
});

test('워터폴: 현금이 모자라면 금을 이어서 꺼낸다', () => {
  const cfg = config();
  const engine = new GuruPickTripleEngine(cfg);
  engine.cash = 10_000;
  engine.positions = [
    { id: 'g1', track: 'DEFENSE_PARKING', ticker: 'GLD', assetClass: 'GOLD', sector: 'DEFENSE', shares: 1000, entryPrice: 100, stopLow: 0, trancheStep: 1 },
  ];
  const raised = engine.drawCashAndGold(30_000, { GLD: 100 }, true);
  assert.equal(raised, 30_000);
  assert.equal(engine.cash, 0);
  assert.equal(engine.positions[0].shares, 800);
});

// ---------------------------------------------------------------------------
// HWM
// ---------------------------------------------------------------------------
test('QuarterlyHwmSettlement: HWM 아래는 면제, 위는 15% 정산', () => {
  const hwm = new QuarterlyHwmSettlement(100_000, 0.15);
  const waived = hwm.settleQuarter('2026-Q1', 95_000, () => 0);
  assert.equal(waived.status, 'WAIVED_BELOW_HWM');
  assert.equal(waived.feeCharged, 0);

  let withdrawn = 0;
  const settled = hwm.settleQuarter('2026-Q2', 120_000, (amt) => {
    withdrawn = amt;
    return amt;
  });
  assert.equal(settled.status, 'SETTLED_NEW_HWM');
  assert.equal(settled.excessProfit, 20_000);
  assert.equal(withdrawn, 3_000);
  assert.equal(hwm.highWaterMark, 120_000);
  assert.equal(hwm.cumulativeFeesPaid, 3_000);
});

test('step: 분기 말 HWM 정산이 현금에서 빠진다', () => {
  const cfg = config();
  const engine = new GuruPickTripleEngine(cfg);
  engine.cash = 120_000;
  const result = engine.step([], 2026, '2026-Q4', true, undefined, { accrueInterest: false });
  assert.equal(result.hwmSettlement?.status, 'SETTLED_NEW_HWM');
  assert.equal(result.hwmSettlement?.feeCharged, 3_000);
  assert.ok(Math.abs(engine.cash - 117_000) < 1e-6);
  assert.equal(result.portfolioSummary.cash, 117_000);
});

// ---------------------------------------------------------------------------
// step payload
// ---------------------------------------------------------------------------
test('step: 비트코인 주기·섹터 리더십·포트폴리오 요약 페이로드', () => {
  const cfg = config();
  const records = [
    record({ ticker: 'NVDA', sector: 'SEMICONDUCTOR', isCoreAnchor: true, relStrength1m: 0.2, relStrength3m: 0.3, relStrength6m: 0.3 }),
    record({ ticker: 'SMR', sector: 'SMR_FOUNDRY_POWER', isCoreAnchor: true, relStrength1m: 0.1, relStrength3m: 0.2, relStrength6m: 0.2 }),
    record({ ticker: 'PFE', sector: 'VACCINE_BIO', isCoreAnchor: true }),
  ];
  const engine = new GuruPickTripleEngine(cfg);
  const result = engine.step(
    [snapshot({ ticker: 'NVDA', price: 90, fairValue: 130 })],
    2026,
    '2026-Q4',
    true,
    records,
  );
  assert.equal(result.year, 2026);
  assert.equal(result.btcCycleRule, 'STRICT_NO_HOLD');
  assert.equal(result.sectorLeadership.currentLeader, 'SEMICONDUCTOR');
  assert.equal(result.sectorLeadership.runnerUp, 'SMR_FOUNDRY_POWER');
  assert.ok(result.sectorLeadership.scores.SEMICONDUCTOR > 0);
  assert.equal(result.portfolioSummary.vaccinePool.join(','), 'PFE');
  assert.equal(typeof result.portfolioSummary.totalNav, 'number');
  assert.ok(result.events.some((e) => e.action === 'AUTO_REFRESH_DYNAMIC_RS'));
  assert.ok(result.hwmSettlement);
});

test('step: 백신 3단계 트랜치가 15% 상한을 넘지 않는다', () => {
  const cfg = config();
  const engine = engineWith([record({ ticker: 'PFE', sector: 'VACCINE_BIO', isCoreAnchor: true })], cfg);
  for (let i = 0; i < 5; i++) {
    engine.step(
      [snapshot({ ticker: 'PFE', sector: 'VACCINE_BIO', price: 50, fairValue: 55, yearsSinceLastPandemic: 12.5, rsi14: 45 })],
      2026,
    );
  }
  const vaxValue = engine.trackValue('PANDEMIC_VACCINE', { PFE: 50 });
  assert.ok(Math.abs(vaxValue - 15_000) < 20, `vax value ${vaxValue}`);
  assert.equal(engine.positions.length, 3);
  assert.deepEqual(engine.positions.map((p) => p.trancheStep), [1, 2, 3]);
});

// ---------------------------------------------------------------------------
// StagedBreakoutScaler (실험 트랙 — 활성 엔진에는 연결하지 않는다)
// ---------------------------------------------------------------------------
function trend(overrides: Partial<TrendCheckInput> = {}): TrendCheckInput {
  return {
    price: 112,
    prevLow: 104,
    ma20: 103,
    prevHigh: 108,
    volumeRatio20d: 1.6,
    rsAccel: 0.16,
    isLeaderOrRunnerUp: true,
    isStructurallyBroken: false,
    ...overrides,
  };
}

test('StagedBreakoutScaler: 35/35/30 단계 누적과 invalidStop 상향', () => {
  const scaler = new StagedBreakoutScaler(100);
  const [state, entry] = scaler.initialScoutEntry(
    'AI_CORE',
    'SEMICONDUCTOR',
    105,
    94.08,
    20_000,
    true,
  );
  assert.ok(state && entry);
  assert.equal(entry!.action, 'STAGE_1_SCOUT_BUY');
  assert.equal(entry!.amount, 7_000); // 20,000 * 0.35
  assert.equal(entry!.invalidStopPrice, 94.08);
  assert.equal(state!.stage, 1);
  assert.equal(state!.allocatedAmount, 7_000);
  assert.equal(state!.avgEntryPrice, 105);

  const s2 = scaler.evaluateNextTranche(state!, trend());
  assert.ok(s2);
  assert.equal(s2!.action, 'STAGE_2_TREND_ADD');
  assert.equal(s2!.amount, 7_000); // cumulative 70% - 35%
  assert.equal(state!.stage, 2);
  assert.equal(state!.allocatedAmount, 14_000);
  assert.ok(Math.abs(state!.avgEntryPrice - 108.3871) < 1e-4);
  assert.equal(state!.invalidStopPrice, 100.94); // max(94.08, 103*0.98)

  const s3 = scaler.evaluateNextTranche(
    state!,
    trend({ price: 118, prevLow: 110, ma20: 108, prevHigh: 115, volumeRatio20d: 1.8, rsAccel: 0.18 }),
  );
  assert.ok(s3);
  assert.equal(s3!.action, 'STAGE_3_FULL_ALLOCATION');
  assert.equal(s3!.amount, 6_000); // 20,000 - 14,000
  assert.equal(state!.stage, 3);
  assert.equal(state!.allocatedAmount, 20_000);
  assert.equal(state!.invalidStopPrice, 106.92); // max(100.94, 108*0.99)
  assert.ok(Math.abs(state!.avgEntryPrice - 111.1024) < 1e-4);

  const exit = scaler.evaluateNextTranche(state!, trend({ price: 106.9, ma20: 108 }));
  assert.ok(exit);
  assert.equal(exit!.action, 'INVALIDATED_EXIT');
  assert.equal(exit!.reason, 'STRUCTURAL_BREAK_OR_STOP_BROKEN');
});

test('StagedBreakoutScaler: 추세 조건·최소 주문·구조 붕괴 가드', () => {
  const scaler = new StagedBreakoutScaler(100);

  // 최소 주문 미만이면 1차 진입도 없다.
  const [small] = scaler.initialScoutEntry('X', 'SEMICONDUCTOR', 10, 9, 200, true);
  assert.equal(small, null);

  // 돌파 미통과면 진입 없음.
  const [noBreak] = scaler.initialScoutEntry('X', 'SEMICONDUCTOR', 10, 9, 10_000, false);
  assert.equal(noBreak, null);

  // 2차는 거래량 1.3배 미만이면 보류.
  const [state] = scaler.initialScoutEntry('AI', 'SEMICONDUCTOR', 105, 94, 20_000, true);
  const blocked = scaler.evaluateNextTranche(state!, trend({ volumeRatio20d: 1.2 }));
  assert.equal(blocked, null);
  assert.equal(state!.stage, 1);

  // 3차는 직전 추가가 대비 -2% 이탈이면 보류.
  const [state2] = scaler.initialScoutEntry('AI2', 'SEMICONDUCTOR', 100, 90, 20_000, true);
  state2!.stage = 2;
  state2!.lastAddPrice = 120;
  state2!.allocatedAmount = 14_000;
  const blocked3 = scaler.evaluateNextTranche(
    state2!,
    trend({ price: 117, ma20: 110, prevHigh: 130, isLeaderOrRunnerUp: false }),
  );
  assert.equal(blocked3, null);

  // invalidStop 아래면 구조 붕괴가 아니어도 청산.
  const [state3] = scaler.initialScoutEntry('AI3', 'SEMICONDUCTOR', 100, 95, 20_000, true);
  const stop = scaler.evaluateNextTranche(state3!, trend({ price: 95, ma20: 90 }));
  assert.equal(stop!.action, 'INVALIDATED_EXIT');

  // 구조 붕괴는 가격과 무관하게 청산.
  const [state4] = scaler.initialScoutEntry('AI4', 'SEMICONDUCTOR', 100, 90, 20_000, true);
  const broken = scaler.evaluateNextTranche(
    state4!,
    trend({ price: 200, ma20: 90, isStructurallyBroken: true }),
  );
  assert.equal(broken!.action, 'INVALIDATED_EXIT');
});

test('활성 step() 은 StagedBreakoutScaler 를 호출하지 않는다', () => {
  const cfg = config();
  const engine = engineWith([record({ ticker: 'NVDA', sector: 'SEMICONDUCTOR', isCoreAnchor: true })], cfg);
  const res = engine.step(
    [
      snapshot({
        ticker: 'NVDA',
        sector: 'SEMICONDUCTOR',
        price: 105,
        prevHigh: 100,
        prevLow: 96,
        ma20: 98,
        volumeRatio20d: 2.4,
        closeRangePos: 0.82,
        retestHeld: true,
        relStrength1m: 0.22,
        relStrength3m: 0.1,
        relStrength6m: 0.05,
      }),
    ],
    2026,
    undefined,
    false,
    undefined,
    { accrueInterest: false },
  );
  assert.ok(!res.events.some((e) => e.track === 'EARLY_BREAKOUT_STAGED'));
  assert.ok(!engine.positions.some((p) => String(p.track) === 'EARLY_BREAKOUT_STAGED'));
  assert.equal((engine as unknown as { stagedStates?: unknown }).stagedStates, undefined);
});

// ---------------------------------------------------------------------------
// 시장 국면
// ---------------------------------------------------------------------------
test('computeMarketRegime: +30% / VIX 12.5 미만은 과열, -15% / VIX 28 이상은 패닉', () => {
  assert.equal(computeMarketRegime(130, 100, 18).regime, 'OVERHEAT');
  assert.equal(computeMarketRegime(110, 100, 11).regime, 'OVERHEAT');
  assert.equal(computeMarketRegime(85, 100, 18).regime, 'PANIC');
  assert.equal(computeMarketRegime(110, 100, 30).regime, 'PANIC');
  assert.equal(computeMarketRegime(110, 100, 18).regime, 'NORMAL');
  assert.equal(computeMarketRegime(130, 100, 18).overheat, true);
  assert.equal(computeMarketRegime(110, 100, 18).overheat, false);
});

// ---------------------------------------------------------------------------
// UI 집행 헬퍼
// ---------------------------------------------------------------------------
test('applySignal: 매수는 현금 한도, 매도는 해당 트랙 전량', () => {
  const cfg = config();
  const engine = new GuruPickTripleEngine(cfg);
  const applied = engine.applySignal(
    { track: 'LONG_400X', ticker: 'AAPL', action: 'BUY_LONG_400X', amount: 20_000, assetClass: 'EQUITY', sector: 'SEMICONDUCTOR' },
    100,
  );
  assert.equal(applied.applied, true);
  assert.equal(applied.amount, 20_000);
  assert.equal(engine.cash, 80_000);
  assert.equal(engine.positions[0].shares, 200);

  const oversized = engine.applySignal(
    { track: 'LONG_400X', ticker: 'AAPL', action: 'BUY_LONG_400X', amount: 200_000, assetClass: 'EQUITY', sector: 'SEMICONDUCTOR' },
    100,
  );
  assert.equal(oversized.amount, 80_000);
  assert.equal(engine.cash, 0);

  const sold = engine.applySignal({ track: 'LONG_400X', ticker: 'AAPL', action: 'TAKE_PROFIT_400X' }, 400);
  assert.equal(sold.applied, true);
  assert.ok(sold.amount > 0);
  assert.equal(engine.positions.length, 0);
});
