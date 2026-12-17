/// <reference types="node" />
/**
 * 자산 배분 게이지 검증 (2026-12-17 개편 — 주식/현금 두 바구니).
 * 목표는 사용자가 고른 투자 비중(%), 현금 목표는 그 나머지다.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allocationPlan, largestDrift } from '../src/lib/allocation';

const targets = (rows: ReturnType<typeof allocationPlan>) => rows.map((r) => [r.key, r.targetPct]);

test('allocationPlan: 투자 비중 100%면 주식 100 · 현금 0', () => {
  const rows = allocationPlan({ nav: 100, stockValue: 100, cashValue: 0, investPct: 100 });
  assert.deepEqual(targets(rows), [
    ['stock', 100],
    ['cash', 0],
  ]);
  assert.equal(rows[0].currentPct, 100);
  assert.equal(rows[1].currentPct, 0);
});

test('allocationPlan: 투자 비중 50%면 목표도 50/50, 합은 100', () => {
  const rows = allocationPlan({ nav: 100, stockValue: 80, cashValue: 20, investPct: 50 });
  assert.deepEqual(targets(rows), [
    ['stock', 50],
    ['cash', 50],
  ]);
  assert.deepEqual(
    rows.map((r) => Math.round(r.driftPct)),
    [30, -30],
  );
  assert.equal(rows.reduce((s, r) => s + r.targetPct, 0), 100);
});

test('allocationPlan: 입력 범위를 벗어난 비중도 0~100 으로 접는다', () => {
  const high = allocationPlan({ nav: 10, stockValue: 0, cashValue: 10, investPct: 240 });
  assert.equal(high[0].targetPct, 100);
  const low = allocationPlan({ nav: 10, stockValue: 0, cashValue: 10, investPct: -20 });
  assert.equal(low[0].targetPct, 0);
  assert.equal(low[1].targetPct, 100);
});

test('allocationPlan: 평가액이 0이면 현재 비중은 0, 드리프트도 0', () => {
  const rows = allocationPlan({ nav: 0, stockValue: 0, cashValue: 0, investPct: 75 });
  assert.equal(rows[0].currentPct, 0);
  assert.equal(rows[0].driftPct, 0);
  assert.equal(largestDrift(rows), null);
});

test('largestDrift: 1%p 이상 벗어난 바구니 중 가장 큰 쪽', () => {
  const rows = allocationPlan({ nav: 100, stockValue: 90, cashValue: 10, investPct: 50 });
  const drift = largestDrift(rows, 1);
  assert.equal(drift?.key, 'stock');
  assert.ok(Math.abs((drift?.driftPct ?? 0) - 40) < 1e-9);
  assert.equal(largestDrift(rows, 50), null);
});
