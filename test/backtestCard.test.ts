import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ANNUAL_RETURNS, BACKTESTS } from '../src/data/backtest';

/**
 * 엔진 탭 '백테스트 요약' 카드 — 3중 엔진 + BTC + 버핏 매도(2026-12-13 실행, 영구 보유 폐지).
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
  assert.equal(full.cagrPct, 23.11);
  assert.equal(full.mddPct, -51.11);
  assert.equal(full.spyCagrPct, 9.04);
  assert.equal(full.labelKey, 'engine.full');

  assert.equal(recent.startYear, 2015);
  assert.equal(recent.endYear, 2026);
  assert.equal(recent.years, 11);
  assert.equal(recent.cagrPct, 41.86);
  assert.equal(recent.mddPct, -27.38);
  assert.equal(recent.spyCagrPct, 12.7);
  assert.equal(recent.labelKey, 'engine.recent');

  // 버핏식 매도가 11년 최대낙폭을 S&P500(-33.7%) 아래로 낮췄다 — 카드 설명의 근거.
  assert.ok(recent.mddPct > -33.72, `11년 MDD ${recent.mddPct}% 가 S&P500 보다 얕아야 한다`);
});

test('백테스트 세부 지표: 샤프·승률·손익비는 일간 NAV와 체결 기록 실측값', () => {
  const full = BACKTESTS.find((b) => b.key === 'full')!;
  const recent = BACKTESTS.find((b) => b.key === 'recent')!;

  // 2015~2026 버핏 매도 실행(buffett_metrics.json, 2026-12-13 재계산)
  assert.equal(recent.metrics.sharpe, 1.35);
  assert.equal(recent.metrics.winRatePct, 81.1);
  assert.equal(recent.metrics.payoffRatio, 2.17);
  assert.equal(recent.metrics.closedTrades, 90);

  assert.equal(full.metrics.sharpe, 0.91);
  assert.equal(full.metrics.winRatePct, 83.7);
  assert.equal(full.metrics.payoffRatio, 3.17);
  assert.equal(full.metrics.closedTrades, 337);

  for (const run of [full, recent]) {
    assert.ok(run.metrics.sharpe > 0.3 && run.metrics.sharpe < 3, `샤프 ${run.metrics.sharpe} 범위 확인`);
    assert.ok(run.metrics.winRatePct > 0 && run.metrics.winRatePct <= 100);
    assert.ok(run.metrics.payoffRatio > 1);
    assert.ok(run.metrics.closedTrades > 0);
  }

  // 카드에 새 지표 문구가 KO/EN 모두 있어야 한다.
  const i18n = readFileSync('src/i18n.tsx', 'utf8');
  for (const key of ['engine.sharpe', 'engine.winRate', 'engine.payoff', 'engine.metricsBasis']) {
    assert.equal(i18n.split(`'${key}'`).length - 1, 2, `${key} 가 KO/EN 두 번 있어야 한다`);
  }
});

test('연도별 막대: 2015~2026 12개, 복리로 41.86% 가 된다', () => {
  assert.deepEqual(
    ANNUAL_RETURNS.map((a) => a.year),
    [2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026],
  );
  assert.deepEqual(
    ANNUAL_RETURNS.map((a) => a.pct),
    [29.0, 48.3, 537.3, -5.9, 47.8, 86.2, 20.3, -12.2, 24.3, 16.0, 14.2, 18.3],
  );
  const product = ANNUAL_RETURNS.reduce((acc, a) => acc * (1 + a.pct / 100), 1);
  const cagr = (Math.pow(product, 1 / 11.9) - 1) * 100;
  assert.ok(Math.abs(cagr - 41.86) < 1.2, `12개 막대 복리 ${cagr.toFixed(2)}% 가 41.86% 와 맞아야 한다`);
});

test('엔진 탭 문구에 올빵·영구 보유 전략이 남아 있지 않다', () => {
  const src = readFileSync('src/i18n.tsx', 'utf8');
  assert.ok(!src.includes('올빵'), '올빵 전략 문구가 남아 있음');
  assert.ok(!src.includes('all-in strategy'), 'all-in strategy 문구가 남아 있음');
  assert.ok(!src.includes('62.10'), '옛 62.10% 가 남아 있음');
  assert.ok(src.includes('3중 엔진 + BTC + 버핏 매도'), '한국어 전략 이름이 있어야 한다');
  assert.ok(src.includes('Triple Engine + BTC + Buffett Exits'), '영어 전략 이름이 있어야 한다');
  assert.ok(!src.includes('영구 25%'), '옛 영구 25% 전략 이름이 남아 있음');
  assert.ok(!src.includes('25% Forever'), '옛 25% Forever 이름이 남아 있음');
  assert.ok(!src.includes('이익의 25%'), '폐지된 이익의 25% 규칙이 남아 있음');
  assert.ok(!src.includes('25% of profit'), '폐지된 25% of profit 규칙이 남아 있음');
  assert.ok(src.includes('버핏식 매도 기준'), '한국어 버핏 매도 카드가 있어야 한다');
});
