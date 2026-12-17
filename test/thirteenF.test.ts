/// <reference types="node" />
/**
 * '13F 클론 + 방어·급락' 모드 검증 (2026-12-14 추가).
 * · 비중표 — 70% 클론(Duquesne 35 · Renaissance 35) + 30% 방어(SGOV 24 · GLD 6)
 * · 첫 구축 — $100,000 이 12개 목표로 정확히 나뉘는지
 * · 급락 규칙 — −12% 진입 / +5% 익절 / −7% 손절 / 10일 청산, 종목당 1건·동시 3건
 * · 재원 — 급락 매수는 SGOV 대기 자금에서 나가고, 모자라면 $50 미만 주문은 건너뛴다
 * · 재조정 — 목표에서 1%p 이상 벗어난 슬리브만 매도 → 매수 순서로 맞춘다
 * · 기존 트리플 엔진·프리셋은 건드리지 않는다(그쪽 테스트는 rules.test.ts 등에 있다)
 * 실행: npm test
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  defaultStrategyConfig,
  type Position,
} from '../src/engine/tripleEngine';
import {
  DEFAULT_MODE,
  DEFAULT_RULES,
  PRESETS,
  STRATEGY_MODES,
} from '../src/engine/presets';
import {
  TF_ANNUAL_RETURNS,
  TF_BACKTESTS,
  TF_DIP_STATS,
  TF_STATIC_ONLY,
} from '../src/data/backtest';
import {
  TF_CLONE_PCT,
  TF_DEFENSE_PCT,
  TF_DIP_RULES,
  TF_SLEEVES,
  TF_TICKERS,
  tfSleeveHoldingSum,
  tfSleeveWeightSum,
  tfTargetWeightSum,
  tfTargets,
} from '../src/data/thirteenF';
import {
  applyTfSignal,
  planThirteenF,
  tfNav,
  type TfQuoteView,
} from '../src/engine/thirteenF';

const START = 100_000;

/** 클론 10종목 + SGOV/GLD 를 모두 같은 가격으로 둔 시세표. */
function flatQuotes(price = 100, peak1y = 100): Record<string, TfQuoteView> {
  const out: Record<string, TfQuoteView> = {};
  for (const t of TF_TICKERS) out[t] = { price, peak1y };
  return out;
}

function position(track: Position['track'], ticker: string, shares: number, entryPrice: number, openedAt?: string): Position {
  return {
    id: `pos_${track}_${ticker}`,
    track,
    ticker,
    assetClass: ticker === 'GLD' ? 'GOLD' : 'EQUITY',
    sector: 'GENERAL',
    shares,
    entryPrice,
    stopLow: 0,
    trancheStep: 1,
    openedAt,
  };
}

// ---------------------------------------------------------------------------
// 비중표
// ---------------------------------------------------------------------------
test('13F 모드: 70% 클론 + 30% 방어, 슬리브 안 비중 합은 100', () => {
  assert.equal(TF_CLONE_PCT, 70);
  assert.equal(TF_DEFENSE_PCT, 30);
  assert.equal(TF_SLEEVES.length, 2);
  assert.deepEqual(TF_SLEEVES.map((s) => s.id), ['DUQUESNE', 'RENAISSANCE']);
  assert.deepEqual(TF_SLEEVES.map((s) => s.weightPct), [35, 35]);
  assert.equal(tfSleeveWeightSum(), TF_CLONE_PCT, '슬리브 비중 합이 곰 클론 몫 70%');
  for (const s of TF_SLEEVES) assert.equal(tfSleeveHoldingSum(s), 100);

  assert.deepEqual(TF_SLEEVES[0].holdings.map((h) => [h.ticker, h.weightPct]), [
    ['NTRA', 25],
    ['STX', 20],
    ['AMZN', 20],
    ['TSM', 20],
    ['TEVA', 15],
  ]);
  assert.deepEqual(TF_SLEEVES[1].holdings.map((h) => [h.ticker, h.weightPct]), [
    ['MU', 25],
    ['AMD', 20],
    ['GOOGL', 20],
    ['PLTR', 20],
    ['CRWD', 15],
  ]);
});

test('13F 모드: 목표 비중 = 클론 70%(NTRA 8.75% …) + SGOV 24% + GLD 6%', () => {
  const targets = tfTargets();
  assert.equal(targets.length, 12);
  const by = Object.fromEntries(targets.map((t) => [t.ticker, t]));
  assert.equal(round4(by.NTRA.weight), 0.0875); // 35% × 25%
  assert.equal(round4(by.STX.weight), 0.07);
  assert.equal(round4(by.TEVA.weight), 0.0525);
  assert.equal(round4(by.MU.weight), 0.0875);
  assert.equal(round4(by.CRWD.weight), 0.0525);
  assert.equal(round4(by.SGOV.weight), 0.24);
  assert.equal(by.SGOV.track, 'DEFENSE_PARKING');
  assert.equal(round4(by.GLD.weight), 0.06);
  assert.equal(by.GLD.track, 'DEFENSE_PARKING');

  assert.equal(round4(tfTargetWeightSum()), 1);
  const cloneSum = targets.filter((t) => t.track === 'TF_CLONE').reduce((s, t) => s + t.weight, 0);
  const defenseSum = targets.filter((t) => t.track === 'DEFENSE_PARKING').reduce((s, t) => s + t.weight, 0);
  assert.equal(round4(cloneSum), 0.7);
  assert.equal(round4(defenseSum), 0.3);
});

test('13F 모드: 급락 규칙은 −12% 진입 · +5% 익절 · −7% 손절 · 10일', () => {
  assert.equal(TF_DIP_RULES.entryDrawdownPct, -0.12);
  assert.equal(TF_DIP_RULES.takeProfitPct, 0.05);
  assert.equal(TF_DIP_RULES.stopLossPct, -0.07);
  assert.equal(TF_DIP_RULES.maxHoldDays, 10);
  assert.equal(TF_DIP_RULES.maxConcurrent, 3);
});

test('13F 모드: 13F 클론이 기본(메인) 전략이고 트리플 엔진은 보조 프리셋이다', () => {
  assert.equal(DEFAULT_MODE, 'THIRTEEN_F');
  assert.equal(STRATEGY_MODES[0].id, 'THIRTEEN_F');
  assert.equal(STRATEGY_MODES[1].id, 'TRIPLE');
  // 2026-12-17 구루별 전략 모드가 세 번째로 추가됐다(기본값은 여전히 13F).
  assert.equal(STRATEGY_MODES[2].id, 'GURU');
  assert.equal(STRATEGY_MODES.length, 3);
  // 트리플 엔진 프리셋 3종과 그 규칙값은 그대로 남아 있다(보조 프리셋).
  assert.equal(PRESETS.length, 3);
  assert.equal(DEFAULT_RULES.longMaxPct, 0.65);
  const cfg = defaultStrategyConfig(START);
  assert.equal(cfg.long400xMaxAllocRatio, 0.65);
  assert.equal(cfg.crashDrawdownThreshold, -0.5);
  assert.equal(cfg.btcCycleGateEnabled, true);
});

// ---------------------------------------------------------------------------
// 첫 구축 · 재조정
// ---------------------------------------------------------------------------
test('13F 첫 구축: $100,000 이 12개 목표(클론 70% + SGOV 24% + GLD 6%)로 나뉜다', () => {
  const plan = planThirteenF({
    cash: START,
    positions: [],
    quotes: flatQuotes(100, 100),
    now: new Date('2026-12-15T00:00:00Z'),
  });

  assert.equal(plan.nav, START);
  assert.equal(plan.signals.length, 12);

  // 대기 자금(SGOV·GLD)이 먼저, 그다음 클론이 채워진다.
  assert.equal(plan.signals[0].ticker, 'SGOV');
  assert.equal(plan.signals[0].track, 'DEFENSE_PARKING');
  assert.equal(plan.signals[0].amount, 24_000);
  assert.equal(plan.signals[1].ticker, 'GLD');
  assert.equal(plan.signals[1].amount, 6_000);
  assert.equal(plan.signals.filter((s) => s.track === 'TF_CLONE').length, 10);
  assert.equal(plan.signals.find((s) => s.ticker === 'NTRA')?.amount, 8_750);
  assert.equal(plan.signals.find((s) => s.ticker === 'CRWD')?.amount, 5_250);

  const spent = plan.signals.reduce((s, x) => s + x.amount, 0);
  assert.equal(round2(spent), START);
  for (const s of plan.signals) {
    assert.equal(s.side, 'BUY');
    assert.equal(s.reasonCode, 'TF_BUILD');
    assert.equal(s.price, 100);
  }
});

test('13F 재조정: 목표에서 1%p 이상 벗어난 슬리브를 매도 → 매수 순서로 맞춘다', () => {
  // NTRA 가 목표(8.75%)보다 커지고 SGOV 가 그만큼 모자란 상태.
  const positions = [
    position('TF_CLONE', 'NTRA', 200, 100), // $20,000 = 20%
    position('DEFENSE_PARKING', 'SGOV', 140, 100), // $14,000 = 14%
    position('DEFENSE_PARKING', 'GLD', 60, 100), // $6,000 = 6%
  ];
  const plan = planThirteenF({
    cash: 60_000,
    positions,
    quotes: flatQuotes(100, 100),
    now: new Date('2026-12-15T00:00:00Z'),
  });

  const sell = plan.signals.find((s) => s.action === 'SELL_TF_CLONE');
  assert.ok(sell, '넘친 NTRA 를 먼저 매도해야 한다');
  assert.equal(sell?.ticker, 'NTRA');
  assert.equal(sell?.amount, 11_250); // 20,000 − 8,750
  assert.equal(sell?.reasonCode, 'TF_REBALANCE');

  const sgov = plan.signals.find((s) => s.ticker === 'SGOV' && s.side === 'BUY');
  assert.ok(sgov, '모자란 SGOV 를 다시 채워야 한다');
  assert.equal(sgov?.amount, 10_000); // 24,000 − 14,000

  // 매도가 매수보다 앞선다.
  const sellIdx = plan.signals.findIndex((s) => s.side === 'SELL');
  const buyIdx = plan.signals.findIndex((s) => s.side === 'BUY');
  assert.ok(sellIdx < buyIdx, '매도가 먼저다');
});

test('13F 재조정: 1%p(=$1,000) 미만 드리프트는 건드리지 않는다', () => {
  // 모든 목표에 거의 맞는 계좌 — 시그널이 없어야 한다.
  const positions = tfTargets()
    .filter((t) => t.ticker !== 'GLD')
    .map((t) => position(t.track as Position['track'], t.ticker, (START * t.weight) / 100, 100));
  positions.push(position('DEFENSE_PARKING', 'GLD', (START * 0.055) / 100, 100)); // 5.5% (목표 6%)
  const plan = planThirteenF({
    cash: START - positions.reduce((s, p) => s + p.shares * 100, 0),
    positions,
    quotes: flatQuotes(100, 100),
    now: new Date('2026-12-15T00:00:00Z'),
  });
  assert.deepEqual(plan.signals, []);
});

// ---------------------------------------------------------------------------
// 급락 규칙
// ---------------------------------------------------------------------------
test('급락 진입: 종가 기준 52주 고점 대비 −12.1%면 8% 매수, −11.9%면 대기', () => {
  const base = {
    cash: 0,
    positions: [position('DEFENSE_PARKING', 'SGOV', 240, 100), position('DEFENSE_PARKING', 'GLD', 60, 100)],
  };

  // -12.1% — 진입
  const deep = planThirteenF({
    ...base,
    quotes: { ...flatQuotes(100, 100), NTRA: { price: 87.9, peak1y: 100 } },
    now: new Date('2026-12-15T00:00:00Z'),
  });
  const buy = deep.signals.find((s) => s.action === 'BUY_TF_DIP');
  assert.ok(buy, '−12.1% 는 급락 매수 대상이다');
  assert.equal(buy?.ticker, 'NTRA');
  assert.equal(buy?.track, 'TF_DIP');
  assert.equal(buy?.reasonCode, 'TF_DIP_ENTRY');
  // 총자산 30,000 × 8% = 2,400 — SGOV 대기 자금에서 나간다.
  assert.equal(buy?.amount, 2_400);
  assert.equal(buy?.reasonParams?.standbyUsd, 2_400);
  assert.equal(round2(buy?.reasonParams?.drawdownPct as number), -12.1);

  // -11.9% — 아직 아니다.
  const shallow = planThirteenF({
    ...base,
    quotes: { ...flatQuotes(100, 100), NTRA: { price: 88.1, peak1y: 100 } },
    now: new Date('2026-12-15T00:00:00Z'),
  });
  assert.equal(shallow.signals.filter((s) => s.action === 'BUY_TF_DIP').length, 0);
});

test('급락 진입: 장중 고가가 아니라 종가 고점을 기준으로 본다', () => {
  const base = {
    cash: 0,
    positions: [position('DEFENSE_PARKING', 'SGOV', 240, 100), position('DEFENSE_PARKING', 'GLD', 60, 100)],
  };
  // 장중 고가(peak1y 120)는 높지만 종가 고점은 100 — 종가 100 이면 낙폭 0% 라 진입하지 않는다.
  const noDip = planThirteenF({
    ...base,
    quotes: { ...flatQuotes(100, 100), NTRA: { price: 100, peak1y: 120, peakClose1y: 100 } },
    now: new Date('2026-12-15T00:00:00Z'),
  });
  assert.equal(noDip.signals.filter((s) => s.action === 'BUY_TF_DIP').length, 0);

  // 종가 고점 100 대비 87.9 는 −12.1% — 장중 고가(120)를 써도 결과는 같지만 기준은 종가다.
  const deep = planThirteenF({
    ...base,
    quotes: { ...flatQuotes(100, 100), NTRA: { price: 87.9, peak1y: 120, peakClose1y: 100 } },
    now: new Date('2026-12-15T00:00:00Z'),
  });
  const buy = deep.signals.find((s) => s.action === 'BUY_TF_DIP');
  assert.ok(buy);
  assert.equal(buy?.reasonParams?.peak, 100);
});

test('급락 진입: 대기 자금(SGOV)이 없으면 매수 시그널이 나가지 않는다', () => {
  const plan = planThirteenF({
    cash: 0,
    positions: [position('TF_CLONE', 'AMD', 100, 100)],
    quotes: { ...flatQuotes(100, 100), NTRA: { price: 80, peak1y: 100 } },
    now: new Date('2026-12-15T00:00:00Z'),
  });
  assert.equal(plan.signals.filter((s) => s.action === 'BUY_TF_DIP').length, 0);
});

test('급락 청산: +5% 익절 · −7% 손절 · 10일 초과', () => {
  const now = new Date('2026-12-15T00:00:00Z');
  const run = (price: number, openedAt?: string) =>
    planThirteenF({
      cash: 0,
      positions: [position('TF_DIP', 'NTRA', 80, 100, openedAt ?? now.toISOString())],
      quotes: { ...flatQuotes(100, 100), NTRA: { price, peak1y: 100 } },
      now,
    }).signals.filter((s) => s.track === 'TF_DIP' && s.side === 'SELL');

  const tp = run(105.5);
  assert.equal(tp.length, 1);
  assert.equal(tp[0].action, 'SELL_TF_DIP_TAKE_PROFIT');
  assert.equal(tp[0].reasonCode, 'TF_DIP_TAKE_PROFIT');
  assert.equal(tp[0].amount, 8_440); // 80주 × 105.5

  const sl = run(92.9);
  assert.equal(sl[0].action, 'SELL_TF_DIP_STOP_LOSS');
  assert.equal(sl[0].reasonCode, 'TF_DIP_STOP_LOSS');

  // 보유 11일 — 가격은 그대로여도 10일 한도로 청산한다.
  const old = new Date(now.getTime() - 11 * 86_400_000).toISOString();
  const time = run(100, old);
  assert.equal(time[0].action, 'SELL_TF_DIP_TIME_EXIT');
  assert.equal(time[0].reasonCode, 'TF_DIP_TIME_EXIT');

  // 9일째는 아직 보유.
  const recent = new Date(now.getTime() - 9 * 86_400_000).toISOString();
  assert.equal(run(100, recent).length, 0);
});

test('급락 매수는 종목당 1건 · 동시 3건까지만', () => {
  const quotes = flatQuotes(100, 100);
  for (const t of ['NTRA', 'STX', 'AMZN', 'TSM', 'TEVA']) quotes[t] = { price: 80, peak1y: 100 };
  const plan = planThirteenF({
    cash: 0,
    positions: [position('DEFENSE_PARKING', 'SGOV', 1_000, 100)],
    quotes,
    now: new Date('2026-12-15T00:00:00Z'),
  });
  const dips = plan.signals.filter((s) => s.action === 'BUY_TF_DIP');
  assert.equal(dips.length, 3, '동시 3건까지만 산다');
  assert.deepEqual(dips.map((d) => d.ticker), ['NTRA', 'STX', 'AMZN']);
  // 8% × 3건 = 대기 자금의 24%까지 쓴다.
  assert.equal(dips.reduce((s, d) => s + d.amount, 0), 24_000);
});

test('급락이 열려 있어도 13F 클론 목표는 그대로다 — SGOV 목표만 줄어든다', () => {
  const nav = 100_000;
  const positions = tfTargets()
    .filter((t) => t.ticker !== 'SGOV')
    .map((t) => position(t.track as Position['track'], t.ticker, (nav * t.weight) / 100, 100));
  // 급락 포지션 $8,000 — 방어 슬리브 안에서 SGOV 대기 자금을 대신한다.
  positions.push(position('TF_DIP', 'NTRA', 80, 100));
  positions.push(position('DEFENSE_PARKING', 'SGOV', (nav * 0.24 - 8_000) / 100, 100));

  const plan = planThirteenF({
    cash: 0,
    positions,
    quotes: flatQuotes(100, 100),
    now: new Date('2026-12-15T00:00:00Z'),
  });
  assert.deepEqual(plan.signals, [], '급락이 열려도 클론을 팔거나 더 사지 않는다');
  assert.equal(plan.investableNav, nav - 8_000);
});

// ---------------------------------------------------------------------------
// 집행기
// ---------------------------------------------------------------------------
test('applyTfSignal 매수: 현금이 모자라면 SGOV 대기 자금에서 꺼내 산다', () => {
  const book = {
    cash: 500,
    positions: [position('DEFENSE_PARKING', 'SGOV', 240, 100)],
  };
  const prices = { SGOV: 100, NTRA: 100 };
  const res = applyTfSignal(book, {
    side: 'BUY',
    track: 'TF_DIP',
    ticker: 'NTRA',
    amount: 8_000,
    price: 100,
    prices,
  });
  assert.equal(res.ok, true);
  assert.equal(res.amount, 8_000);
  assert.equal(res.fundedFromStandby, 7_500);
  assert.equal(res.cash, 0);
  const sgov = res.positions.find((p) => p.ticker === 'SGOV');
  assert.equal(sgov?.shares, 165); // 240 − 75
  const ntra = res.positions.find((p) => p.ticker === 'NTRA');
  assert.equal(ntra?.shares, 80);
  assert.equal(ntra?.track, 'TF_DIP');
  // 원본 book 은 그대로다(순수 함수).
  assert.equal(book.cash, 500);
  assert.equal(book.positions[0].shares, 240);
});

test('applyTfSignal 매수: $50 미만 주문은 집행하지 않는다', () => {
  const res = applyTfSignal({ cash: 40, positions: [] }, {
    side: 'BUY',
    track: 'TF_CLONE',
    ticker: 'NTRA',
    amount: 40,
    price: 100,
  });
  assert.equal(res.ok, false);
  assert.equal(res.amount, 0);
});

test('applyTfSignal 매도: 일부만 팔고 남은 주식은 남긴다 · 전량이면 줄을 없앤다', () => {
  const book = { cash: 0, positions: [position('TF_DIP', 'NTRA', 80, 100)] };
  const partial = applyTfSignal(book, {
    side: 'SELL',
    track: 'TF_DIP',
    ticker: 'NTRA',
    amount: 4_000,
    price: 100,
  });
  assert.equal(partial.ok, true);
  assert.equal(partial.amount, 4_000);
  assert.equal(partial.cash, 4_000);
  assert.equal(partial.positions[0].shares, 40);

  const all = applyTfSignal(book, {
    side: 'SELL',
    track: 'TF_DIP',
    ticker: 'NTRA',
    amount: 99_999,
    price: 100,
  });
  assert.equal(all.amount, 8_000);
  assert.equal(all.positions.length, 0);
});

test('applyTfSignal: 같은 (종목, 트랙) 매수는 한 줄로 합쳐 평단을 가중평균한다', () => {
  const first = applyTfSignal({ cash: 2_000, positions: [] }, {
    side: 'BUY',
    track: 'TF_CLONE',
    ticker: 'NTRA',
    amount: 1_000,
    price: 100,
  });
  const second = applyTfSignal(first, {
    side: 'BUY',
    track: 'TF_CLONE',
    ticker: 'NTRA',
    amount: 1_000,
    price: 50,
  });
  assert.equal(second.positions.filter((p) => p.ticker === 'NTRA').length, 1);
  const pos = second.positions[0];
  assert.equal(pos.shares, 30); // 10주 + 20주
  assert.equal(round2(pos.entryPrice), 66.67);
});

test('tfNav: 이 모드가 관리하는 자산만 센다(다른 트랙 포지션 제외)', () => {
  const book = {
    cash: 1_000,
    positions: [
      position('TF_CLONE', 'NTRA', 10, 100),
      position('TF_DIP', 'AMD', 5, 100),
      position('DEFENSE_PARKING', 'SGOV', 20, 100),
      position('DEFENSE_PARKING', 'GLD', 4, 100),
      position('LONG_400X', 'NVDA', 100, 100), // 트리플 엔진 포지션 — 세지 않는다
    ],
  };
  const prices = { NTRA: 100, AMD: 100, SGOV: 100, GLD: 100, NVDA: 100 };
  assert.equal(tfNav(book, prices), 1_000 + 1_000 + 500 + 2_000 + 400);
});

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

// ---------------------------------------------------------------------------
// 백테스트 카드 데이터
// ---------------------------------------------------------------------------
test('13F 백테스트: 2015~2026 케이그·MDD·연도별 막대가 서로 맞는다', () => {
  const full = TF_BACKTESTS.find((b) => b.key === 'tf_full');
  const recent = TF_BACKTESTS.find((b) => b.key === 'tf_recent');
  assert.ok(full && recent, '두 구간 실행이 있어야 한다');

  assert.equal(full.start, '2015-01-02');
  assert.equal(full.end, '2026-12-14');
  assert.equal(full.cagrPct, 25.46);
  assert.equal(full.mddPct, -40.8);
  assert.equal(full.spyCagrPct, 12.58);
  assert.equal(full.sharpe, 0.99);
  assert.equal(full.finalUsd, 1_502_904);

  assert.equal(recent.start, '2020-06-01');
  assert.equal(recent.cagrPct, 34.79);
  assert.equal(recent.spyCagrPct, 15.02);

  // 12개 막대가 11.9년 복리로 헤드라인 케이그와 맞아야 한다(반올림 오차 허용).
  const product = TF_ANNUAL_RETURNS.reduce((acc, a) => acc * (1 + a.pct / 100), 1);
  const cagr = (Math.pow(product, 1 / full.years) - 1) * 100;
  assert.ok(Math.abs(cagr - full.cagrPct) < 0.5, `막대 복리 ${cagr.toFixed(2)}% vs 카드 ${full.cagrPct}%`);
  assert.ok(Math.abs(START * product - full.finalUsd) < 5_000, '최종 계좌와 막대가 맞아야 한다');
  assert.deepEqual(
    TF_ANNUAL_RETURNS.map((a) => a.year),
    [2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026],
  );
});

test('13F 백테스트: 급락 규칙을 끈 비교값을 함께 보여 준다', () => {
  const full = TF_BACKTESTS[0];
  // 급락 매매는 수익률을 올리고 낙폭도 키웠다 — 카드에 둘 다 적는다.
  assert.ok(TF_STATIC_ONLY.cagrPct < full.cagrPct);
  assert.ok(TF_STATIC_ONLY.mddPct > full.mddPct, '급락을 끈 쪽 낙폭이 더 얇아야 한다');
  assert.equal(TF_STATIC_ONLY.cagrPct, 23.59);
  assert.equal(TF_STATIC_ONLY.mddPct, -33.3);

  // 급락 청산 사유의 합이 전체 건수와 맞아야 한다.
  assert.equal(TF_DIP_STATS.takeProfit + TF_DIP_STATS.stopLoss + TF_DIP_STATS.timeExit, TF_DIP_STATS.trades);
  assert.ok(TF_DIP_STATS.winRatePct > 0 && TF_DIP_STATS.winRatePct <= 100);
});
