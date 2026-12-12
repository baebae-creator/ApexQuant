/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeIndicators } from '../src/lib/quotes';

test('computeIndicators: 직전 저점은 오늘 봉을 제외한 10일 최저', () => {
  const lows = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0.5];
  const closes = lows.map((v) => v + 1);
  const highs = lows.map((v) => v + 2);
  const out = computeIndicators(closes, highs, lows, 0.5);
  assert.equal(out.recentLow, 1, '오늘 0.5 가 아니라 직전 10일 최저 1');
  assert.equal(out.prevHigh, highs[highs.length - 2]);
});

test('computeIndicators: 12개월 고점과 이동평균', () => {
  const closes = Array.from({ length: 30 }, (_, i) => 100 + i);
  const highs = closes.map((c) => c + 1);
  const lows = closes.map((c) => c - 1);
  const out = computeIndicators(closes, highs, lows, 129);
  assert.equal(out.ma20, (110 + 129) / 2);
  assert.equal(out.peak1y, 130);
  assert.ok(out.rsi14 > 99);
});
