/// <reference types="node" />
/**
 * 중복 포지션 합산 테스트 (2026-12-14).
 *
 * '모의 매수 · $1,000' 을 여러 번 눌러도 같은 (종목, 트랙) 은 한 줄로 유지되고,
 * 저장된 옛 중복 행은 불러올 때 한 줄로 접히는지 숫자로 확인한다.
 * 실행: npm test
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyPaperBuy,
  mergeDuplicatePositions,
  mergePositionPair,
  type Position,
} from '../src/engine/tripleEngine';

function pos(overrides: Partial<Position> = {}): Position {
  return {
    id: 'p1',
    track: 'LONG_400X',
    ticker: 'NVDA',
    assetClass: 'EQUITY',
    sector: 'SEMICONDUCTOR',
    shares: 10,
    entryPrice: 100,
    stopLow: 0,
    trancheStep: 1,
    ...overrides,
  };
}

const costOf = (ps: Position[]) => ps.reduce((s, p) => s + p.shares * p.entryPrice, 0);
const sharesOf = (ps: Position[]) => ps.reduce((s, p) => s + p.shares, 0);

test('mergeDuplicatePositions: 같은 (종목, 트랙) 6줄이 1줄로 접히고 원가는 보존된다', () => {
  // 사용자 홈 화면에 있던 모양: NVDA $16,252 한 줄 + NVDA $1,000 여섯 줄
  const big = pos({ id: 'big', shares: 65.008, entryPrice: 250 });
  const taps = Array.from({ length: 6 }, (_, i) => pos({ id: `tap_${i}`, shares: 4, entryPrice: 250 }));
  const merged = mergeDuplicatePositions([big, ...taps]);

  assert.equal(merged.length, 1);
  assert.equal(merged[0].ticker, 'NVDA');
  assert.equal(merged[0].track, 'LONG_400X');
  // 주식 수는 단순 합
  assert.ok(Math.abs(merged[0].shares - (65.008 + 24)) < 1e-9);
  // 평단은 가중평균 → 같은 가격이면 250 그대로
  assert.ok(Math.abs(merged[0].entryPrice - 250) < 1e-9);
  // 총 매입원가는 반올림 없이 보존
  assert.ok(Math.abs(costOf(merged) - costOf([big, ...taps])) < 1e-6);
  // 첫 줄의 id·순서는 그대로 둔다(상세 화면 링크가 흔들리지 않게)
  assert.equal(merged[0].id, 'big');
});

test('mergeDuplicatePositions: 평단은 (원가 합 / 주식 수) 가중평균이다', () => {
  const a = pos({ id: 'a', shares: 10, entryPrice: 100 }); // 원가 1,000
  const b = pos({ id: 'b', shares: 5, entryPrice: 200 }); // 원가 1,000
  const [merged] = mergeDuplicatePositions([a, b]);

  assert.equal(merged.shares, 15);
  assert.ok(Math.abs(merged.entryPrice - 2_000 / 15) < 1e-9);
  assert.equal(merged.entryPrice > 100 && merged.entryPrice < 200, true);
});

test('mergeDuplicatePositions: 트랙이 다르면 합치지 않는다 (LONG_400X vs CRASH_BOUNCE)', () => {
  const long = pos({ id: 'l', track: 'LONG_400X', shares: 10, entryPrice: 100 });
  const bounce = pos({ id: 'b', track: 'CRASH_BOUNCE', shares: 4, entryPrice: 80 });
  const merged = mergeDuplicatePositions([long, bounce]);

  assert.equal(merged.length, 2);
  assert.deepEqual(
    merged.map((p) => p.track).sort(),
    ['CRASH_BOUNCE', 'LONG_400X'],
  );
  assert.ok(Math.abs(merged[0].shares - 10) < 1e-9);
  assert.ok(Math.abs(merged[1].shares - 4) < 1e-9);
});

test('mergeDuplicatePositions: 종목이 다르면 당연히 따로 남는다', () => {
  const nvda = pos({ id: 'n', ticker: 'NVDA' });
  const pfe = pos({ id: 'f', ticker: 'PFE', shares: 30, entryPrice: 33.3 });
  const merged = mergeDuplicatePositions([nvda, pfe]);
  assert.deepEqual(
    merged.map((p) => p.ticker),
    ['NVDA', 'PFE'],
  );
});

test('mergeDuplicatePositions: trimmed · earliest openedAt · max stopLow/trancheStep 보존', () => {
  const older = pos({
    id: 'old',
    shares: 1,
    entryPrice: 100,
    trimmed: true,
    openedAt: '2026-12-01T00:00:00.000Z',
    stopLow: 90,
    trancheStep: 2,
  });
  const newer = pos({
    id: 'new',
    shares: 1,
    entryPrice: 120,
    openedAt: '2026-12-10T00:00:00.000Z',
    stopLow: 110,
    trancheStep: 4,
  });
  const [merged] = mergeDuplicatePositions([newer, older]);

  assert.equal(merged.trimmed, true);
  assert.equal(merged.openedAt, '2026-12-01T00:00:00.000Z');
  assert.equal(merged.stopLow, 110);
  assert.equal(merged.trancheStep, 4);
  // 절반 익절 여부는 '한 번이라도 했으면 유지' — 두 줄 다 false 면 undefined 로 남는다
  const [none] = mergeDuplicatePositions([pos({ id: 'x' }), pos({ id: 'y' })]);
  assert.equal(none.trimmed, undefined);
});

test('mergeDuplicatePositions: 이미 합쳐진 배열은 그대로다(멱등)', () => {
  const once = mergeDuplicatePositions([pos({ id: 'a' }), pos({ id: 'b' }), pos({ id: 'c', ticker: 'PFE' })]);
  const twice = mergeDuplicatePositions(once);
  assert.equal(twice.length, once.length);
  assert.deepEqual(
    twice.map((p) => [p.ticker, p.shares]),
    once.map((p) => [p.ticker, p.shares]),
  );
});

test('mergePositionPair: 두 포지션을 직접 합쳐도 같은 결과', () => {
  const merged = mergePositionPair(pos({ shares: 2, entryPrice: 50 }), pos({ shares: 3, entryPrice: 100 }));
  assert.equal(merged.shares, 5);
  assert.ok(Math.abs(merged.entryPrice - 400 / 5) < 1e-9); // (100 + 300) / 5
});

test('applyPaperBuy: 같은 (종목, 트랙) 두 번째 매수는 새 줄을 만들지 않는다', () => {
  let positions: Position[] = [];
  positions = applyPaperBuy(positions, {
    ticker: 'NVDA',
    track: 'LONG_400X',
    assetClass: 'EQUITY',
    sector: 'SEMICONDUCTOR',
    funded: 1_000,
    price: 100,
    id: 'buy_1',
    openedAt: '2026-12-14T01:00:00.000Z',
  });
  assert.equal(positions.length, 1);
  assert.equal(positions[0].shares, 10);
  assert.equal(positions[0].entryPrice, 100);
  assert.equal(positions[0].openedAt, '2026-12-14T01:00:00.000Z');
  assert.equal(positions[0].id, 'buy_1');

  positions = applyPaperBuy(positions, {
    ticker: 'NVDA',
    track: 'LONG_400X',
    assetClass: 'EQUITY',
    funded: 1_000,
    price: 200,
    id: 'buy_2',
    openedAt: '2026-12-14T02:00:00.000Z',
  });
  assert.equal(positions.length, 1);
  assert.equal(positions[0].shares, 15); // 10 + 5
  assert.ok(Math.abs(positions[0].entryPrice - 2_000 / 15) < 1e-9);
  // 첫 진입 시각과 첫 id 는 유지된다
  assert.equal(positions[0].openedAt, '2026-12-14T01:00:00.000Z');
  assert.equal(positions[0].id, 'buy_1');
});

test('applyPaperBuy: 트랙이 다르면 새 줄이 생긴다', () => {
  let positions = applyPaperBuy([], {
    ticker: 'GDX',
    track: 'LONG_400X',
    assetClass: 'EQUITY',
    funded: 1_000,
    price: 50,
  });
  positions = applyPaperBuy(positions, {
    ticker: 'GDX',
    track: 'CRASH_BOUNCE',
    assetClass: 'EQUITY',
    funded: 1_000,
    price: 50,
  });
  assert.equal(positions.length, 2);
  assert.deepEqual(
    positions.map((p) => p.track),
    ['LONG_400X', 'CRASH_BOUNCE'],
  );
});

test('applyPaperBuy: PFE 두 줄도 한 줄로 — 총 주식 수 보존', () => {
  let positions: Position[] = [
    pos({ id: 'pfe_1', ticker: 'PFE', shares: 30.03, entryPrice: 33.3 }),
    pos({ id: 'pfe_2', ticker: 'PFE', shares: 30.03, entryPrice: 33.3 }),
  ];
  positions = applyPaperBuy(positions, {
    ticker: 'PFE',
    track: 'LONG_400X',
    assetClass: 'EQUITY',
    funded: 999,
    price: 33.3,
  });
  assert.equal(positions.length, 1);
  assert.ok(Math.abs(positions[0].shares - (60.06 + 30)) < 1e-6);
  assert.ok(Math.abs(positions[0].entryPrice - 33.3) < 1e-6);
});

test('applyPaperBuy: 단가나 금액이 0 이면 아무 것도 바꾸지 않는다', () => {
  const before = [pos({ id: 'keep' })];
  const after = applyPaperBuy(before, {
    ticker: 'NVDA',
    track: 'LONG_400X',
    assetClass: 'EQUITY',
    funded: 0,
    price: 100,
  });
  assert.equal(after.length, 1);
  assert.equal(after[0].shares, 10);
  // 원본 배열은 건드리지 않는다(불변)
  assert.equal(before[0].shares, 10);
});

test('applyPaperBuy 로 6번 사도 합산 총액은 6,000달러어치와 같다', () => {
  let positions: Position[] = [];
  for (let i = 0; i < 6; i += 1) {
    positions = applyPaperBuy(positions, {
      ticker: 'NVDA',
      track: 'LONG_400X',
      assetClass: 'EQUITY',
      funded: 1_000,
      price: 250,
    });
  }
  assert.equal(positions.length, 1);
  assert.ok(Math.abs(sharesOf(positions) - 24) < 1e-9);
  assert.ok(Math.abs(costOf(positions) - 6_000) < 1e-6);
  assert.ok(Math.abs(positions[0].entryPrice - 250) < 1e-9);
});
