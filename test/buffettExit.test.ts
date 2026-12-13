/**
 * 2026-12-13 사용자 결정 검증 — 영구 보유 폐지 + 버핏식 매도.
 *
 *  · 영구 보유(FOREVER_TECH): 이익의 25% 씨앗 폐지 — 비율 0, 어떤 경우에도 새로 사지 않는다.
 *  · LONG_400X 버핏식 매도
 *    ① +400%(5배) 전량 익절 — 기존 규칙
 *    ② 극단적 고평가 절반 익절 — 수익 2배 & 200일선 1.8배, 포지션당 한 번
 *    ③ 해자 붕괴 전량 청산 — 1년 이상 보유 & 원금 -25% & 200일선 0.85배 밑 & 12개월 -15% 미만
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BUFFETT_EXIT_RULES,
  GuruPickTripleEngine,
  defaultStrategyConfig,
  heldDaysOf,
  type MarketSnapshot,
  type Position,
  type StrategyConfig,
} from '../src/engine/tripleEngine';
import { buildSnapshots, regimeOf } from '../src/lib/strategy';
import { marketFixture } from './fixtures';

function cfg(overrides: Partial<StrategyConfig> = {}): StrategyConfig {
  return { ...defaultStrategyConfig(100_000), ...overrides };
}

function snap(overrides: Partial<MarketSnapshot> = {}): MarketSnapshot {
  return {
    ticker: 'NVDA',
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
    ma200: 100,
    return12m: 0.2,
    ...overrides,
  };
}

const longPos = (overrides: Partial<Position> = {}): Position => ({
  id: 'long1',
  track: 'LONG_400X',
  ticker: 'NVDA',
  assetClass: 'EQUITY',
  sector: 'SEMICONDUCTOR',
  shares: 100,
  entryPrice: 100,
  stopLow: 0,
  trancheStep: 1,
  trimmed: false,
  openedAt: '2025-01-02T00:00:00.000Z',
  ...overrides,
});

const at = (iso: string) => new Date(iso);

// ---------------------------------------------------------------------------
// ① 영구 보유 폐지
// ---------------------------------------------------------------------------
test('영구 보유 폐지: 씨앗 비율은 0 — 이익이 커도 FOREVER_TECH 를 사지 않는다', () => {
  assert.equal(defaultStrategyConfig(100_000).foreverTechSeedRatio, 0);

  const engine = new GuruPickTripleEngine(cfg());
  const prices = { NVDA: 100 };
  const seed = engine.seedForeverTech(
    { year: 2026, annualProfit: 500_000, alreadyThisYear: false, leaderTicker: 'NVDA', leaderSector: 'SEMICONDUCTOR' },
    prices,
  );
  assert.equal(seed, null);
  assert.equal(engine.positions.length, 0);
  assert.equal(engine.cash, 100_000);

  // 프리셋·설정을 거쳐도 0 을 유지한다.
  const tuned = cfg({ foreverTechSeedRatio: 0 });
  assert.equal(new GuruPickTripleEngine(tuned).cfg.foreverTechSeedRatio, 0);
});

test('영구 보유 폐지: step() 이 씨앗 시그널을 만들지 않는다', () => {
  const engine = new GuruPickTripleEngine(cfg());
  const s = snap({ ticker: 'NVDA', price: 100, fairValue: 200 });
  const res = engine.step([s], 2026, undefined, false, undefined, {
    accrueInterest: false,
    now: at('2026-12-13T14:00:00Z'),
    foreverTech: { year: 2026, annualProfit: 40_000, alreadyThisYear: false, leaderTicker: 'NVDA', leaderSector: 'SEMICONDUCTOR' },
  });
  assert.equal(res.events.some((e) => e.action === 'SEED_FOREVER_TECH'), false);
  assert.equal(engine.positions.some((p) => p.track === 'FOREVER_TECH'), false);
});

test('옛 영구 보유 포지션은 계속 들고 있는다(폐지 뒤 저장값 호환)', () => {
  const engine = new GuruPickTripleEngine(cfg());
  engine.positions = [
    {
      id: 'legacy1',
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
  const events = engine.managePositions(snap({ ticker: 'NVDA', price: 100, isStructurallyBroken: true }), 2026, at('2026-12-13T14:00:00Z'));
  assert.equal(events.length, 0);
  assert.equal(engine.positions.length, 1);
});

// ---------------------------------------------------------------------------
// ② 극단적 고평가 절반 익절
// ---------------------------------------------------------------------------
test('버핏 절반 익절: 수익 2배 & 200일선 1.8배면 절반만 팔고 trimmed 를 남긴다', () => {
  const engine = new GuruPickTripleEngine(cfg());
  engine.cash = 0;
  engine.positions = [longPos()];

  const events = engine.managePositions(
    snap({ price: 230, ma200: 100, return12m: 0.4 }),
    2026,
    at('2026-06-01T14:00:00Z'),
  );
  assert.equal(events.length, 1);
  assert.equal(events[0].action, 'BUFFETT_HALF_TRIM');
  assert.equal(events[0].reasonCode, 'BUFFETT_HALF_TRIM');
  assert.equal(events[0].shares, 50);
  assert.equal(engine.positions[0].shares, 50);
  assert.equal(engine.positions[0].trimmed, true);
  assert.equal(engine.cash, 50 * 230);

  // 두 번째 날에도 같은 조건이면 더 팔지 않는다 — 포지션당 한 번.
  const again = engine.managePositions(snap({ price: 230, ma200: 100 }), 2026, at('2026-06-02T14:00:00Z'));
  assert.equal(again.length, 0);
  assert.equal(engine.positions[0].shares, 50);
});

test('버핏 절반 익절: 2배 미만이거나 200일선 1.8배 미만이면 팔지 않는다', () => {
  const belowGain = new GuruPickTripleEngine(cfg());
  belowGain.positions = [longPos()];
  // +90% — 아직 2배가 아니다.
  assert.equal(
    belowGain.managePositions(snap({ price: 190, ma200: 100 }), 2026, at('2026-06-01T14:00:00Z')).length,
    0,
  );

  const belowMa = new GuruPickTripleEngine(cfg());
  belowMa.positions = [longPos()];
  // 수익 2배(300)지만 200일선(200)의 1.8배(360) 아래다.
  assert.equal(
    belowMa.managePositions(snap({ price: 300, ma200: 200 }), 2026, at('2026-06-01T14:00:00Z')).length,
    0,
  );

  const noMa = new GuruPickTripleEngine(cfg());
  noMa.positions = [longPos()];
  // 200일선이 없으면 고평가 판정을 하지 않는다.
  assert.equal(
    noMa.managePositions(snap({ price: 300, ma200: undefined }), 2026, at('2026-06-01T14:00:00Z')).length,
    0,
  );
});

test('버핏 절반 익절: 5배 익절이 먼저 오면 절반이 아니라 전량 판다', () => {
  const engine = new GuruPickTripleEngine(cfg());
  engine.positions = [longPos()];
  const events = engine.managePositions(snap({ price: 500, ma200: 100 }), 2026, at('2026-06-01T14:00:00Z'));
  assert.equal(events.length, 1);
  assert.equal(events[0].action, 'TAKE_PROFIT_400X');
  assert.equal(engine.positions.length, 0);
});

// ---------------------------------------------------------------------------
// ③ 해자 붕괴 전량 청산
// ---------------------------------------------------------------------------
test('버핏 해자 청산: 1년 이상 · 원금 -25% · 200일선 0.85배 밑 · 12개월 -15%면 전량 판다', () => {
  const engine = new GuruPickTripleEngine(cfg());
  engine.positions = [longPos()];
  const events = engine.managePositions(
    snap({ price: 70, ma200: 90, return12m: -0.2 }),
    2026,
    at('2026-06-01T14:00:00Z'),
  );
  assert.equal(events.length, 1);
  assert.equal(events[0].action, 'BUFFETT_MOAT_EXIT');
  assert.equal(events[0].reasonCode, 'BUFFETT_MOAT_EXIT');
  assert.equal(events[0].reasonParams?.heldDays, 516);
  assert.equal(engine.positions.length, 0);
});

test('버핏 해자 청산: 한 조건이라도 빠지면 팔지 않는다', () => {
  const cases: { name: string; pos: Position; s: MarketSnapshot; atIso: string }[] = [
    { name: '1년 미만', pos: longPos({ openedAt: '2026-03-01T00:00:00.000Z' }), s: snap({ price: 70, ma200: 90, return12m: -0.2 }), atIso: '2026-06-01T14:00:00Z' },
    { name: '원금 -25% 보다 위', pos: longPos(), s: snap({ price: 80, ma200: 90, return12m: -0.2 }), atIso: '2026-06-01T14:00:00Z' },
    { name: '200일선 0.85배 위', pos: longPos(), s: snap({ price: 70, ma200: 80, return12m: -0.2 }), atIso: '2026-06-01T14:00:00Z' },
    { name: '12개월 -15% 보다 나음', pos: longPos(), s: snap({ price: 70, ma200: 90, return12m: -0.1 }), atIso: '2026-06-01T14:00:00Z' },
    { name: '12개월 수익률 없음', pos: longPos(), s: snap({ price: 70, ma200: 90, return12m: undefined }), atIso: '2026-06-01T14:00:00Z' },
    { name: '진입일 모름', pos: longPos({ openedAt: undefined }), s: snap({ price: 70, ma200: 90, return12m: -0.2 }), atIso: '2026-06-01T14:00:00Z' },
  ];
  for (const c of cases) {
    const engine = new GuruPickTripleEngine(cfg());
    engine.positions = [c.pos];
    const events = engine.managePositions(c.s, 2026, at(c.atIso));
    assert.equal(events.length, 0, c.name);
    assert.equal(engine.positions.length, 1, c.name);
  }
});

test('버핏 규칙 상수: 2배 · 1.8배 · 1년 · 0.75 · 0.85 · -15%', () => {
  assert.deepEqual(BUFFETT_EXIT_RULES, {
    halfTrimGainMultiple: 2.0,
    halfTrimMa200Multiple: 1.8,
    moatHoldDays: 365,
    moatLossFraction: 0.75,
    moatMa200Multiple: 0.85,
    moatReturn12mFloor: -0.15,
  });
  assert.equal(heldDaysOf(longPos(), at('2026-01-02T00:00:00.000Z')), 365);
  assert.equal(heldDaysOf(longPos({ openedAt: undefined }), at('2026-01-02T00:00:00.000Z')), 0);
});

// ---------------------------------------------------------------------------
// 시그널 집행 · 라이브 스냅샷 배선
// ---------------------------------------------------------------------------
test('applySignal: 절반 익절은 절반만, 해자 청산은 전량을 현금으로 바꾼다', () => {
  const engine = new GuruPickTripleEngine(cfg());
  engine.cash = 0;
  engine.positions = [longPos()];
  const trim = engine.applySignal(
    { track: 'LONG_400X', ticker: 'NVDA', action: 'BUFFETT_HALF_TRIM', shares: 50, price: 230 },
    230,
  );
  assert.equal(trim.applied, true);
  assert.equal(trim.amount, 50 * 230);
  assert.equal(engine.positions[0].shares, 50);
  assert.equal(engine.positions[0].trimmed, true);
  // 같은 시그널을 다시 집행해도 이미 trimmed 라 아무 것도 팔지 않는다.
  assert.equal(
    engine.applySignal({ track: 'LONG_400X', ticker: 'NVDA', action: 'BUFFETT_HALF_TRIM' }, 230).applied,
    false,
  );

  const exit = engine.applySignal(
    { track: 'LONG_400X', ticker: 'NVDA', action: 'BUFFETT_MOAT_EXIT', shares: 50, price: 70 },
    70,
  );
  assert.equal(exit.applied, true);
  assert.equal(engine.positions.length, 0);
  assert.equal(engine.cash, 50 * 230 + 50 * 70);
});

test('라이브 스냅샷: 200일선과 12개월 수익률을 Yahoo 시세에서 채운다', () => {
  const market = marketFixture();
  const seed = market.quotes['NVDA'] ?? Object.values(market.quotes)[0];
  const snapshots = buildSnapshots(market, [], regimeOf(market));
  const s = snapshots.find((x) => x.ticker === seed.symbol)!;
  assert.equal(s.ma200, seed.ma200);
  assert.equal(s.return12m, seed.ret12m);
});
