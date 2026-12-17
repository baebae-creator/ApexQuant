/// <reference types="node" />
/**
 * 리스크 가드 검증 (2026-12-17) — 손절선 · 계좌 MDD 서킷브레이커 · 손절 쿨다운.
 *
 * · clampRiskSettings — 저장값이 깨져도 기본값(−15% / −20%)으로 돌아온다
 * · drawdownPct — 고점 대비 낙폭은 0 또는 음수
 * · riskStatus — 한도 도달 여부(양수 %p 비교)
 * · isStopLossHit — 평단 대비 정확히 한도에서 발동
 * · activeCooldowns — 30일이 지난 손절 기록은 버린다
 * · planGuruClone(risk) — 손절 매도 → 같은 스캔 재매수 금지(쿨다운) · MDD 는 매수만 차단
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Position } from '../src/engine/portfolio';
import { planGuruClone, type GuruQuoteView } from '../src/engine/guruClone';
import type { GuruTarget } from '../src/data/gurus';
import {
  DEFAULT_RISK,
  STOP_COOLDOWN_DAYS,
  activeCooldowns,
  clampRiskSettings,
  drawdownPct,
  isStopLossHit,
  riskStatus,
} from '../src/lib/strategy';

function pos(ticker: string, shares: number, entryPrice: number): Position {
  return {
    id: `pos_${ticker}`,
    track: 'GURU_CLONE',
    ticker,
    assetClass: 'EQUITY',
    sector: 'GENERAL',
    shares,
    entryPrice,
    stopLow: 0,
    trancheStep: 1,
  };
}

function quotes(prices: Record<string, number>): Record<string, GuruQuoteView> {
  return Object.fromEntries(Object.entries(prices).map(([t, p]) => [t, { price: p }]));
}

const TWO: GuruTarget[] = [
  { ticker: 'AAPL', track: 'GURU_CLONE', weight: 0.5 },
  { ticker: 'KO', track: 'GURU_CLONE', weight: 0.5 },
];

test('clampRiskSettings: 기본값은 −15% 손절 · −20% MDD 이고 켜져 있다', () => {
  const r = clampRiskSettings(undefined);
  assert.equal(r.stopLoss.enabled, true);
  assert.equal(r.stopLoss.pct, 15);
  assert.equal(r.mdd.enabled, true);
  assert.equal(r.mdd.pct, 20);
  assert.deepEqual(r, DEFAULT_RISK);
});

test('clampRiskSettings: 깨진 값·범위 밖 값은 기본값과 경계로 접힌다', () => {
  const r = clampRiskSettings({ stopLoss: { enabled: false, pct: 999 }, mdd: { enabled: true, pct: 1 } });
  assert.equal(r.stopLoss.enabled, false);
  assert.equal(r.stopLoss.pct, 50); // STOP_LOSS_MAX
  assert.equal(r.mdd.pct, 10); // MDD_MIN
  const junk = clampRiskSettings({ stopLoss: { enabled: 'yes', pct: 'abc' }, mdd: null });
  assert.equal(junk.stopLoss.enabled, true);
  assert.equal(junk.stopLoss.pct, 15);
  assert.equal(junk.mdd.pct, 20);
});

test('clampRiskSettings: 옛 이름(mddGuard)도 읽는다', () => {
  const r = clampRiskSettings({ mddGuard: { enabled: false, pct: 30 } } as unknown);
  assert.equal(r.mdd.enabled, false);
  assert.equal(r.mdd.pct, 30);
});

test('drawdownPct: 고점 대비 낙폭은 0 또는 음수', () => {
  assert.equal(drawdownPct(100_000, 100_000), 0);
  assert.equal(drawdownPct(120_000, 100_000), 0);
  assert.equal(Math.round(drawdownPct(80_000, 100_000) * 100) / 100, -20);
  assert.equal(drawdownPct(50_000, 0), 0);
});

test('riskStatus: 낙폭이 한도에 닿으면 서킷브레이커가 켜진다', () => {
  const risk = clampRiskSettings({ stopLoss: { enabled: true, pct: 15 }, mdd: { enabled: true, pct: 20 } });
  assert.equal(riskStatus(81_000, 100_000, risk).breached, false);
  assert.equal(riskStatus(80_000, 100_000, risk).breached, true);
  assert.equal(riskStatus(70_000, 100_000, risk).breached, true);
  // 꺼 두면 낙폭이 커도 차단하지 않는다.
  const off = clampRiskSettings({ stopLoss: { enabled: true, pct: 15 }, mdd: { enabled: false, pct: 20 } });
  assert.equal(riskStatus(10_000, 100_000, off).breached, false);
  assert.equal(riskStatus(10_000, 100_000, off).mddLimitPct, null);
});

test('isStopLossHit: 평단 대비 한도에서 정확히 발동한다', () => {
  assert.equal(isStopLossHit(100, 85, 15), true);
  assert.equal(isStopLossHit(100, 85.01, 15), false);
  assert.equal(isStopLossHit(100, 50, null), false);
  assert.equal(isStopLossHit(0, 50, 15), false);
});

test('activeCooldowns: 30일이 지난 손절 기록은 버린다', () => {
  const now = Date.parse('2026-12-17T00:00:00Z');
  const day = 24 * 3600 * 1000;
  const list = activeCooldowns(
    { AAPL: { at: now - 5 * day }, KO: { at: now - (STOP_COOLDOWN_DAYS + 1) * day } },
    now,
  );
  assert.deepEqual(list.map((c) => c.ticker), ['AAPL']);
  assert.deepEqual(activeCooldowns(undefined, now), []);
});

test('planGuruClone: 손절선을 밑돈 종목은 팔고, 같은 스캔에서 다시 사지 않는다', () => {
  const plan = planGuruClone({
    cash: 50_000,
    positions: [pos('AAPL', 100, 100)],
    quotes: quotes({ AAPL: 70, KO: 50 }), // AAPL −30% (손절선 −15%)
    targets: TWO,
    risk: { stopLossPct: 15 },
  });
  const sells = plan.signals.filter((s) => s.side === 'SELL');
  assert.equal(sells.length, 1);
  assert.equal(sells[0].ticker, 'AAPL');
  assert.equal(sells[0].reasonCode, 'GURU_STOP_LOSS');
  assert.equal(plan.risk.stopLoss.length, 1);
  // 손절 직후 되사면 손절이 무의미하다 — 이번 스캔에서 AAPL 매수는 없다.
  assert.equal(plan.signals.filter((s) => s.side === 'BUY' && s.ticker === 'AAPL').length, 0);
  assert.deepEqual(plan.risk.cooldownSkipped, ['AAPL']);
  // 다른 종목(KO)은 정상적으로 산다.
  assert.equal(plan.signals.filter((s) => s.side === 'BUY' && s.ticker === 'KO').length, 1);
});

test('planGuruClone: 손절선이 꺼져 있으면(−null) 팔지 않는다', () => {
  const plan = planGuruClone({
    cash: 50_000,
    positions: [pos('AAPL', 100, 100)],
    quotes: quotes({ AAPL: 40, KO: 50 }),
    targets: TWO,
    risk: { stopLossPct: null },
  });
  assert.equal(plan.signals.filter((s) => s.reasonCode === 'GURU_STOP_LOSS').length, 0);
  assert.equal(plan.risk.stopLoss.length, 0);
});

test('planGuruClone: MDD 서킷브레이커는 신규 매수만 막고 매도는그대로 둔다', () => {
  const plan = planGuruClone({
    cash: 20_000,
    positions: [pos('TSLA', 100, 100)], // 목표에 없는 종목 → 청산 매도
    quotes: quotes({ AAPL: 100, KO: 50, TSLA: 90 }),
    targets: TWO,
    risk: { blockBuys: true, stopLossPct: null },
  });
  const sells = plan.signals.filter((s) => s.side === 'SELL');
  assert.equal(sells.length, 1);
  assert.equal(sells[0].reasonCode, 'GURU_SWITCH_EXIT');
  assert.equal(plan.signals.filter((s) => s.side === 'BUY').length, 0);
  assert.ok(plan.risk.blockedBuyCount >= 1);
  assert.ok(plan.risk.blockedBuyUsd > 0);
});

test('planGuruClone: 쿨다운 종목은 목표에서 빠져 매수도 매도도 만들지 않는다', () => {
  const plan = planGuruClone({
    cash: 100_000,
    positions: [],
    quotes: quotes({ AAPL: 100, KO: 50 }),
    targets: TWO,
    risk: { noBuy: ['AAPL'] },
  });
  assert.equal(plan.signals.filter((s) => s.ticker === 'AAPL').length, 0);
  assert.equal(plan.signals.filter((s) => s.ticker === 'KO').length, 1);
});
