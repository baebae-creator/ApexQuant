/// <reference types="node" />
/**
 * 매매 프리셋·커스텀 규칙 검증.
 * · 프리셋 전환이 실제 엔진 판정(진입 할인·비중 상한·익절 목표)을 바꾸는지
 * · 손절 보호 OFF 가 급락·백신 손절을 멈추는지
 * · BTC 4년 게이트 OFF 가 진입을 열고 강제 청산을 멈추는지
 * · 커스텀 배지가 값 변화에 따라 Custom 으로 바뀌는지
 * 실행: npm test
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GuruPickTripleEngine,
  defaultStrategyConfig,
  type MarketSnapshot,
  type Position,
  type StrategyConfig,
} from '../src/engine/tripleEngine';
import {
  DEFAULT_RULES,
  PRESETS,
  applyRulesToConfig,
  matchPreset,
  presetById,
  type PresetId,
} from '../src/engine/presets';

function configForPreset(id: PresetId, overrides: Partial<StrategyConfig> = {}): StrategyConfig {
  const cfg = applyRulesToConfig(defaultStrategyConfig(100_000), presetById(id));
  return { ...cfg, ...overrides };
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

function engineFor(cfg: StrategyConfig, ticker = 'TEST'): GuruPickTripleEngine {
  const engine = new GuruPickTripleEngine(cfg);
  engine.universeMgr.activeTickers = new Set([ticker]);
  return engine;
}

function position(track: Position['track'], overrides: Partial<Position> = {}): Position {
  return {
    id: `pos_${track}`,
    track,
    ticker: 'TEST',
    assetClass: 'EQUITY',
    sector: 'SEMICONDUCTOR',
    shares: 100,
    entryPrice: 100,
    stopLow: 0,
    trancheStep: 1,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 프리셋 값과 배지
// ---------------------------------------------------------------------------
test('프리셋 3종: 값이 서로 다르고 기본은 Triple Engine Default', () => {
  assert.equal(PRESETS.length, 3);
  assert.deepEqual(PRESETS.map((p) => p.id), ['triple_default', 'aggressive', 'defensive']);
  assert.deepEqual(matchPreset(DEFAULT_RULES), 'triple_default');

  const d = presetById('triple_default');
  assert.equal(d.longMaxPct, 0.65);
  assert.equal(d.discountPct, 0.2);
  assert.equal(d.crashDrawdownPct, -0.5);
  assert.equal(d.takeProfitPct, 4);
  assert.equal(d.stopLossPct, -0.15);
  assert.equal(d.btcCycleGate, true);

  const a = presetById('aggressive');
  assert.equal(a.longMaxPct, 0.8);
  assert.equal(a.discountPct, 0.15);
  assert.equal(a.crashDrawdownPct, -0.35);
  assert.equal(a.stopLossPct, -0.2);

  const f = presetById('defensive');
  assert.equal(f.longMaxPct, 0.45);
  assert.equal(f.discountPct, 0.25);
  assert.equal(f.crashDrawdownPct, -0.55);
  assert.equal(f.takeProfitPct, 2);
  assert.equal(f.stopLossPct, -0.12);
});

test('커스텀 규칙을 바꾸면 배지가 Custom 이 된다', () => {
  const custom = { ...DEFAULT_RULES, takeProfitPct: 7 };
  assert.equal(matchPreset(custom), 'custom');
  assert.equal(matchPreset({ ...DEFAULT_RULES, btcCycleGate: false }), 'custom');
  assert.equal(matchPreset({ ...DEFAULT_RULES, stopLossEnabled: false }), 'custom');
  assert.equal(matchPreset({ ...DEFAULT_RULES, crashDrawdownPct: -0.6 }), 'custom');
  // 프리셋으로 되돌리면 다시 그 프리셋 배지
  assert.equal(matchPreset({ ...presetById('defensive') }), 'defensive');
});

test('applyRulesToConfig: 규칙 값이 StrategyConfig 로 그대로 옮겨진다', () => {
  const cfg = configForPreset('aggressive');
  assert.equal(cfg.long400xMaxAllocRatio, 0.8);
  assert.equal(cfg.longDiscountThreshold, 0.15);
  assert.equal(cfg.crashDrawdownThreshold, -0.35);
  assert.equal(cfg.longTakeProfitPct, 4);
  assert.equal(cfg.bounceStopLossPct, -0.2);
  assert.equal(cfg.stopLossEnabled, true);
  assert.equal(cfg.btcCycleGateEnabled, true);
  assert.equal(cfg.executionMode, 'SIGNAL_ONLY');
});

// ---------------------------------------------------------------------------
// 진입 할인 / 비중 상한이 프리셋에 따라 달라진다
// ---------------------------------------------------------------------------
test('공정가 -15%: 기본(20%)은 대기, 공격적(15%)은 5x 롱 진입', () => {
  // 공정가 100, 가격 85 → 할인 15%
  const snap = snapshot({ price: 85, fairValue: 100, peakPrice1y: 130, rsi14: 55 });

  const base = engineFor(configForPreset('triple_default'));
  assert.equal(base.evaluateEntries(snap, { TEST: 85 }, 2026).length, 0);

  const aggressive = engineFor(configForPreset('aggressive'));
  const signals = aggressive.evaluateEntries(snap, { TEST: 85 }, 2026);
  assert.equal(signals.length, 1);
  assert.equal(signals[0].action, 'BUY_LONG_400X');
  // 80% 상한 × 25% 트랜치 = $20,000
  assert.equal(signals[0].amount, 20_000);
});

test('5x 롱 비중 상한: 기본 65% → $16,250, 공격적 80% → $20,000', () => {
  const snap = snapshot({ price: 70, fairValue: 100, peakPrice1y: 130 });
  const base = engineFor(configForPreset('triple_default'));
  const s1 = base.evaluateEntries(snap, { TEST: 70 }, 2026);
  assert.equal(s1[0].amount, 16_250);

  const aggressive = engineFor(configForPreset('aggressive'));
  const s2 = aggressive.evaluateEntries(snap, { TEST: 70 }, 2026);
  assert.equal(s2[0].amount, 20_000);
});

test('급락 진입선 -30%: 커스텀 규칙을 -30%로 두면 -30% 낙폭에서 반등 매수가 난다', () => {
  const snap = snapshot({
    price: 70,
    fairValue: 70, // 5x 롱(할인) 진입은 걸리지 않게
    peakPrice1y: 100, // -30%
    prevHigh: 69.5,
    recentLow: 65,
    ma20: 75,
    rsi14: 30,
    cashRunwayYears: 2,
  });

  // 기본(-50%)에서는 낙폭 미달
  const base = engineFor(configForPreset('triple_default'));
  assert.equal(base.passesCrashBounceGate(snap).ok, false);
  assert.equal(base.evaluateEntries(snap, { TEST: 70 }, 2026).length, 0);

  // 프리셋은 -35%, 커스텀 규칙 선택지 중 -30% 로 바꾸면 통과
  const cfg = configForPreset('aggressive', { crashDrawdownThreshold: -0.3 });
  const custom = engineFor(cfg);
  assert.equal(custom.passesCrashBounceGate(snap).ok, true);
  const signals = custom.evaluateEntries(snap, { TEST: 70 }, 2026);
  assert.equal(signals[0].action, 'BUY_CRASH_BOUNCE');
});

// ---------------------------------------------------------------------------
// 익절 목표가 프리셋에 따라 달라진다
// ---------------------------------------------------------------------------
test('익절 목표: +210% 수익은 방어적(+200%)만 청산하고 기본(+400%)은 보유', () => {
  const snap = snapshot({ price: 310, fairValue: 320, prevHigh: 305, rsi14: 60 });

  const defensive = engineFor(configForPreset('defensive'));
  defensive.positions = [position('LONG_400X', { ticker: 'TEST', entryPrice: 100 })];
  const exited = defensive.managePositions(snap, 2026);
  assert.equal(exited.length, 1);
  assert.equal(exited[0].action, 'TAKE_PROFIT_400X');
  assert.equal(exited[0].reasonParams?.targetPct, 200);

  const base = engineFor(configForPreset('triple_default'));
  base.positions = [position('LONG_400X', { ticker: 'TEST', entryPrice: 100 })];
  assert.equal(base.managePositions(snap, 2026).length, 0);
  assert.equal(base.positions.length, 1);
});

test('익절 목표 +700% 커스텀: +450% 수익은 아직 보유, +720% 에서 청산', () => {
  const cfg = configForPreset('triple_default', { longTakeProfitPct: 7 });
  const engine = engineFor(cfg);

  engine.positions = [position('LONG_400X', { ticker: 'TEST', entryPrice: 100 })];
  assert.equal(
    engine.managePositions(snapshot({ price: 550, fairValue: 600, prevHigh: 540 }), 2026).length,
    0,
  );
  const exited = engine.managePositions(snapshot({ price: 820, fairValue: 900, prevHigh: 810 }), 2026);
  assert.equal(exited[0].action, 'TAKE_PROFIT_400X');
  assert.equal(exited[0].reasonParams?.targetPct, 700);
});

// ---------------------------------------------------------------------------
// 손절 보호 ON / OFF
// ---------------------------------------------------------------------------
test('손절 보호 OFF: 급락 -20%·백신 -20%에서도 청산하지 않는다', () => {
  const off = configForPreset('triple_default', { stopLossEnabled: false });

  const bounce = engineFor(off);
  bounce.positions = [position('CRASH_BOUNCE', { ticker: 'TEST', entryPrice: 100, stopLow: 0 })];
  const b = bounce.managePositions(snapshot({ price: 80, ma20: 0, prevHigh: 79 }), 2026);
  assert.equal(b.length, 0);
  assert.equal(bounce.positions.length, 1);

  const vaxOff = engineFor(configForPreset('triple_default', { stopLossEnabled: false }));
  vaxOff.positions = [position('PANDEMIC_VACCINE', { ticker: 'TEST', entryPrice: 100 })];
  assert.equal(vaxOff.managePositions(snapshot({ price: 80, ma20: 0, prevHigh: 79 }), 2026).length, 0);

  // 켜면 같은 가격에서 손절한다.
  const on = engineFor(configForPreset('triple_default'));
  on.positions = [position('CRASH_BOUNCE', { ticker: 'TEST', entryPrice: 100, stopLow: 0 })];
  const exits = on.managePositions(snapshot({ price: 80, ma20: 0, prevHigh: 79 }), 2026);
  assert.equal(exits.length, 1);
  assert.equal(exits[0].reasonCode, 'BOUNCE_STOP_LOSS');

  const vaxOn = engineFor(configForPreset('triple_default'));
  vaxOn.positions = [position('PANDEMIC_VACCINE', { ticker: 'TEST', entryPrice: 100 })];
  const vExit = vaxOn.managePositions(snapshot({ price: 80, ma20: 0, prevHigh: 79 }), 2026);
  assert.equal(vExit[0].reasonCode, 'VACCINE_STOP_LOSS');
});

// ---------------------------------------------------------------------------
// BTC 4년 주기 게이트 ON / OFF
// ---------------------------------------------------------------------------
test('BTC 게이트 OFF: 2026 STRICT_NO_HOLD 에도 IBIT 신규 진입이 열린다', () => {
  const snap = snapshot({
    ticker: 'IBIT',
    assetClass: 'CRYPTO_BTC',
    sector: 'CRYPTO',
    price: 50,
    fairValue: 100,
    peakPrice1y: 120,
  });

  // 기본(게이트 ON): 2026 은 진입 금지
  const on = engineFor(configForPreset('triple_default'), 'IBIT');
  assert.equal(on.evaluateEntries(snap, { IBIT: 50 }, 2026).length, 0);

  // 게이트 OFF: 진입 허용
  const off = engineFor(configForPreset('triple_default', { btcCycleGateEnabled: false }), 'IBIT');
  const signals = off.evaluateEntries(snap, { IBIT: 50 }, 2026);
  assert.equal(signals.length, 1);
  assert.equal(signals[0].action, 'BUY_LONG_400X');
});

test('BTC 게이트 OFF: 2026 강제 청산이 멈춘다', () => {
  const btcPos = position('LONG_400X', {
    ticker: 'IBIT',
    assetClass: 'CRYPTO_BTC',
    sector: 'CRYPTO',
    entryPrice: 50,
    shares: 100,
  });
  const snap = snapshot({ ticker: 'IBIT', assetClass: 'CRYPTO_BTC', sector: 'CRYPTO', price: 66, fairValue: 60 });

  const on = engineFor(configForPreset('triple_default'), 'IBIT');
  on.positions = [{ ...btcPos }];
  const forced = on.managePositions(snap, 2026);
  assert.equal(forced[0].action, 'BTC_CYCLE_FORCE_EXIT');
  assert.equal(forced[0].reasonCode, 'BTC_STRICT_NO_HOLD');

  const off = engineFor(configForPreset('triple_default', { btcCycleGateEnabled: false }), 'IBIT');
  off.positions = [{ ...btcPos }];
  assert.equal(off.managePositions(snap, 2026).length, 0);
  assert.equal(off.positions.length, 1);
});

// ---------------------------------------------------------------------------
// step() 전체 흐름에도 규칙이 반영된다
// ---------------------------------------------------------------------------
test('step(): 프리셋을 바꾸면 같은 시세에서 시나리오 결과(시그널)가 달라진다', () => {
  const snap = snapshot({ price: 85, fairValue: 100, peakPrice1y: 130 });

  const base = new GuruPickTripleEngine(configForPreset('triple_default'));
  base.universeMgr.activeTickers = new Set(['TEST']);
  const baseRes = base.step([snap], 2026, undefined, false, undefined, { accrueInterest: false });

  const aggressive = new GuruPickTripleEngine(configForPreset('aggressive'));
  aggressive.universeMgr.activeTickers = new Set(['TEST']);
  const aggRes = aggressive.step([snap], 2026, undefined, false, undefined, { accrueInterest: false });

  assert.equal(baseRes.events.filter((e) => e.action === 'BUY_LONG_400X').length, 0);
  assert.equal(aggRes.events.filter((e) => e.action === 'BUY_LONG_400X').length, 1);
});
