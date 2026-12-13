import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ANNUAL_RETURNS, BACKTESTS } from '../src/data/backtest';

/**
 * 엔진 탭 '백테스트 요약' 카드 — 3중 엔진 + BTC 4년 주기 + 신기술 25% 영구 보유(2026-12-13 실행).
 * 숫자는 카드에 그대로 찍히므로, 다시 계산·수정한 뒤에는 여기도 같이 고친다.
 */
test('백테스트 요약: 1970~2026 · 2015~2026 실제 수치', () => {
  const full = BACKTESTS.find((b) => b.key === 'full');
  const recent = BACKTESTS.find((b) => b.key === 'recent');
  assert.ok(full, '1970~2026 실행이 있어야 한다');
  assert.ok(recent, '2015~2026 실행이 있어야 한다');

  assert.equal(full.startYear, 1970);
  assert.equal(full.endYear, 2026);
  assert.equal(full.years, 57);
  assert.equal(full.cagrPct, 21.97);
  assert.equal(full.mddPct, -51.55);
  assert.equal(full.spyCagrPct, 9.04);
  assert.equal(full.labelKey, 'engine.full');

  assert.equal(recent.startYear, 2015);
  assert.equal(recent.endYear, 2026);
  assert.equal(recent.years, 11);
  assert.equal(recent.cagrPct, 62.06);
  assert.equal(recent.mddPct, -43.18);
  assert.equal(recent.spyCagrPct, 12.7);
  assert.equal(recent.labelKey, 'engine.recent');
});

test('연도별 막대: 2015~2026 12개, 2017 비트코인 폭등 포함', () => {
  assert.deepEqual(
    ANNUAL_RETURNS.map((a) => a.year),
    [2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026],
  );
  assert.deepEqual(
    ANNUAL_RETURNS.map((a) => a.pct),
    [7.2, 38.8, 673.1, -4.2, 33.7, 158.1, 60.8, -29.3, 100.9, 151.9, 48.8, -2.1],
  );
});

test('엔진 탭 문구에 올빵 전략·옛 수치가 남아 있지 않다', () => {
  const src = readFileSync('src/i18n.tsx', 'utf8');
  assert.ok(!src.includes('올빵'), '올빵 전략 문구가 남아 있음');
  assert.ok(!src.includes('all-in strategy'), 'all-in strategy 문구가 남아 있음');
  assert.ok(!src.includes('62.10'), '옛 62.10% 가 남아 있음');
  assert.ok(src.includes('3중 엔진 + BTC + 영구 25%'), '한국어 전략 이름이 있어야 한다');
  assert.ok(src.includes('Triple Engine + BTC + 25% Forever'), '영어 전략 이름이 있어야 한다');
  assert.ok(!src.includes('영구 2%'), '옛 2% 전략 이름이 남아 있음');
  assert.ok(!src.includes('2% Forever'), '옛 2% Forever 이름이 남아 있음');
});
