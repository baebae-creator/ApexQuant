/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allocationPlan, largestDrift } from '../src/lib/allocation';

const sumTargets = (rows: ReturnType<typeof allocationPlan>) => rows.reduce((s, r) => s + r.targetPct, 0);

test('allocationPlan: 주식 목표는 5x 롱 상한, 금 15%, 나머지 현금', () => {
  const rows = allocationPlan({ nav: 100, stockValue: 0, goldValue: 0, cashValue: 100, longMaxPct: 0.65 });
  assert.deepEqual(
    rows.map((r) => [r.key, r.targetPct]),
    [
      ['stock', 65],
      ['gold', 15],
      ['cash', 20],
    ],
  );
  assert.equal(sumTargets(rows), 100);
});

test('allocationPlan: 공격적(80%)이면 현금 목표는 최소 5%', () => {
  const rows = allocationPlan({ nav: 100, stockValue: 0, goldValue: 0, cashValue: 100, longMaxPct: 0.8 });
  assert.equal(rows[0].targetPct, 80);
  assert.equal(rows[1].targetPct, 15);
  assert.equal(rows[2].targetPct, 5);
  assert.equal(sumTargets(rows), 100);
});

test('allocationPlan: 방어적(45%)이면 현금 40%', () => {
  const rows = allocationPlan({ nav: 100, stockValue: 0, goldValue: 0, cashValue: 100, longMaxPct: 0.45 });
  assert.equal(rows[0].targetPct, 45);
  assert.equal(rows[2].targetPct, 40);
});

test('allocationPlan: 극단 상한도 합 100 과 최소 현금을 지킨다', () => {
  const high = allocationPlan({ nav: 100, stockValue: 0, goldValue: 0, cashValue: 100, longMaxPct: 0.98 });
  assert.equal(high[0].targetPct, 90, '주식 목표는 90%에서 멈춘다');
  assert.equal(sumTargets(high), 100);
  assert.ok(high[2].targetPct >= 5);

  const low = allocationPlan({ nav: 100, stockValue: 0, goldValue: 0, cashValue: 100, longMaxPct: 0.05 });
  assert.equal(sumTargets(low), 100);
  assert.ok(low[2].targetPct >= 5);
});

test('allocationPlan: 현재 비중과 목표 대비 드리프트', () => {
  const rows = allocationPlan({ nav: 100_000, stockValue: 50_000, goldValue: 10_000, cashValue: 40_000, longMaxPct: 0.65 });
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(by.stock.currentPct, 50);
  assert.equal(by.gold.currentPct, 10);
  assert.equal(by.cash.currentPct, 40);
  assert.equal(round(by.stock.driftPct), -15);
  assert.equal(round(by.gold.driftPct), -5);
  assert.equal(round(by.cash.driftPct), 20);
  assert.equal(by.cash.value, 40_000);
});

test('allocationPlan: 총자산이 0 이면 비중·드리프트는 0', () => {
  const rows = allocationPlan({ nav: 0, stockValue: 0, goldValue: 0, cashValue: 0, longMaxPct: 0.65 });
  for (const r of rows) {
    assert.equal(r.currentPct, 0);
    assert.equal(r.driftPct, 0);
  }
});

test('allocationPlan: NaN 값은 0으로 다룬다', () => {
  const rows = allocationPlan({
    nav: Number.NaN,
    stockValue: Number.NaN,
    goldValue: Number.NaN,
    cashValue: Number.NaN,
    longMaxPct: Number.NaN,
  });
  assert.equal(sumTargets(rows), 100);
  for (const r of rows) assert.equal(r.value, 0);
});

test('largestDrift: 1%p 미만은 무시하고 가장 큰 드리프트를 고른다', () => {
  const rows = allocationPlan({ nav: 100, stockValue: 50, goldValue: 10, cashValue: 40, longMaxPct: 0.65 });
  assert.equal(largestDrift(rows)?.key, 'cash');
  assert.equal(largestDrift(rows, 1), rows[2]);

  const flat = allocationPlan({ nav: 100, stockValue: 65, goldValue: 15, cashValue: 20, longMaxPct: 0.65 });
  assert.equal(largestDrift(flat), null, '목표와 같으면 null');
});

function round(v: number): number {
  return Math.round(v * 10) / 10;
}
