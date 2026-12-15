/**
 * 백테스트 결과 — 3중 엔진 + BTC 4년 주기 + 버핏식 매도(영구 보유 폐지).
 *
 * 전략: 현금 MMF 3.5%/년 + 금 20% 방어 · 12섹터 순환매 · 5x Long(고점 대비 −15% 매수)
 *       · Crash Bounce(−50% 매수, +20% 익절) · Pandemic Vaccine · 비트코인 4년 주기(자금 20% 한도)
 *       · 5x Long 매도 = 버핏식 3기준(+400% 전량 익절 · 수익 2배 & 200일선 1.8배면 한 번만 절반 익절
 *         · 1년 이상 보유 & 원금 -25% & 200일선 0.85배 밑 & 12개월 -15%면 전량 청산).
 *       2026-12-13 사용자 결정으로 '매년 이익의 25% 신기술 주도주 영구 보유'는 폐지했다.
 *
 * 출처: 2026-12-13 실행 — Yahoo 조정 일봉(^GSPC 1970~, SPY 1993~, GLD 2004~, BTC-USD 2014~),
 *       주식 수수료 0.25% · 코인 0.05% · MMF 3.5%/년을 반영하고, 세금과 슬리피지는 반영하지 않았다.
 *       모든 수치는 세전이다. 시작 $100,000.
 *       고정 데이터 스냅샷(scratch/run_buffett_pinned2.py, 2026-12-13 pull):
 *       1970~2026 케이그 23.11% · MDD -51.11% · 최종 $13,823,737,878 (절반익절 23회, 해자손절 55회)
 *       2015~2026 케이그 41.86% · MDD -27.38% · 최종 $6,498,676 (절반익절 4회, 해자손절 17회)
 *       같은 데이터의 '영구 폐지 + 기존 5배 익절만'은 2015~2026 41.98% / -33.39%.
 *       카드의 세부 지표는 같은 실행의 일간 NAV·체결 기록으로 다시 계산했다
 *       (scratch/run_buffett_metrics_base.py, 2026-12-13 — 1970 샤프 0.91·승률 83.7%·손익비 3.17(337건),
 *        2015 샤프 1.35·승률 81.1%·손익비 2.17(90건), 변동성 25.79%/년·소르티노 1.99).
 *
 * 주의: 지금의 대형주 위주 유니버스(생존 편향)와 2017년 비트코인 폭등(+565%)이 2015~2026
 *       원수치를 부풀린다. 위 수치에 세금·슬리피지까지 빼면 실전 기대치는 연 15~25%다.
 *       (화면 고지 disclaimer.long 과 engine.disclaimerBacktest 도 같은 기준을 말한다.)
 */

export interface BacktestRun {
  key: 'full' | 'recent';
  labelKey: string;
  startYear: number;
  endYear: number;
  years: number;
  cagrPct: number;
  mddPct: number;
  /** 같은 기간 S&P 500 보유 */
  spyCagrPct: number;
  spyMddPct: number;
  metrics: BacktestMetrics;
}

/** 위 실행의 일간 NAV·체결 기록에서 다시 계산한 세부 지표(2026-12-13 재계산). */
export interface BacktestMetrics {
  /** 일간 NAV 수익률의 (수익률 - 무위험 3.5% MMF) / 표준편차 × √252. */
  sharpe: number;
  /** 청산 체결 기준 승률(%). */
  winRatePct: number;
  /** 평균 이익 / 평균 손실(절댓값). */
  payoffRatio: number;
  /** 승률·손익비를 센 청산 건수(반등 +20%·5배 익절·절반 익절·해자 청산·BTC 매도). */
  closedTrades: number;
}

export const BACKTESTS: BacktestRun[] = [
  {
    key: 'full',
    labelKey: 'engine.full',
    startYear: 1970,
    endYear: 2026,
    years: 57,
    cagrPct: 23.11,
    mddPct: -51.11,
    spyCagrPct: 9.04,
    spyMddPct: -55.19,
    metrics: { sharpe: 0.91, winRatePct: 83.7, payoffRatio: 3.17, closedTrades: 337 },
  },
  {
    key: 'recent',
    labelKey: 'engine.recent',
    startYear: 2015,
    endYear: 2026,
    years: 11,
    cagrPct: 41.86,
    mddPct: -27.38,
    spyCagrPct: 12.7,
    spyMddPct: -33.72,
    metrics: { sharpe: 1.35, winRatePct: 81.1, payoffRatio: 2.17, closedTrades: 90 },
  },
];

export interface AnnualReturn {
  year: number;
  pct: number;
}

/** 2015~2026 연도별 수익률(3중 엔진 + BTC + 버핏 매도, 세전) — 12개 막대가 위 41.86% 로 복리된다. */
export const ANNUAL_RETURNS: AnnualReturn[] = [
  { year: 2015, pct: 29.0 },
  { year: 2016, pct: 48.3 },
  { year: 2017, pct: 537.3 },
  { year: 2018, pct: -5.9 },
  { year: 2019, pct: 47.8 },
  { year: 2020, pct: 86.2 },
  { year: 2021, pct: 20.3 },
  { year: 2022, pct: -12.2 },
  { year: 2023, pct: 24.3 },
  { year: 2024, pct: 16.0 },
  { year: 2025, pct: 14.2 },
  { year: 2026, pct: 18.3 },
];

/** 같은 기간 S&P 500(^GSPC) 사서 보유 — 수수료 0.25% 반영, 세전. */
export const SPX_BENCHMARK = { cagrPct: 9.04, mddPct: -55.19, recentCagrPct: 12.7, recentMddPct: -33.72 };

// ===========================================================================
// '13F 클론 70% + 방어·급락 30%' — 2026-12-15 메인 전략 백테스트
// ===========================================================================
//
// 실행: scratch/tf_backtest.py (2026-12-15, Yahoo 조정 일봉 period1/period2 일봉)
//   · 기간 2015-01-02 ~ 2026-12-14 (11.9년), 시작 $100,000, 수수료 0.05%/거래, 세금·슬리피지 없음
//   · 70% 클론(Duquesne 35% · Renaissance 35% 고정 비중) + SGOV 24% + GLD 6%
//     목표에서 총자산 1% 이상 벌어지면 매도 → 매수 순서로 재조정(앱과 같은 규칙)
//   · 급락: 종가가 52주 고점 대비 -12% 이하면 대기 자산에서 총자산 8% 매수,
//     +5% 익절 / -7% 손절 / 10거래일 초과 청산, 동시 3건·종목당 1건
//   · SGOV 상장 전(2020-06 이전)은 BIL(초단기 국채)을 대기 자산으로 썼다.
//
// ■ 반드시 함께 읽어야 하는 한계 — '최신 13F 종목 고정 기준(사후 편향 주의)'
//   종목·비중은 지금의 최신 공시다. 과거에 이 종목들을 미리 알고 샀다고 가정한 결과라
//   사후 편향과 생존 편향이 들어간다. 상장 전 구간(NTRA 2015-07, CRWD 2019-06,
//   PLTR 2020-09)은 그 종목을 보유하지 않고 비중이 대기 자산으로 갔다.
//   그래서 이 숫자는 성과 근거가 아니라 규칙의 성격을 보는 참고값이고,
//   앱의 모의계좌($100,000)가 앞으로의 검증을 맡는다.

export interface TfBacktestRun {
  key: 'tf_full' | 'tf_recent';
  labelKey: string;
  start: string;
  end: string;
  years: number;
  cagrPct: number;
  mddPct: number;
  spyCagrPct: number;
  spyMddPct: number;
  sharpe: number;
  finalUsd: number;
}

export const TF_BACKTESTS: TfBacktestRun[] = [
  {
    key: 'tf_full',
    labelKey: 'tf.btFull',
    start: '2015-01-02',
    end: '2026-12-14',
    years: 11.9,
    cagrPct: 25.46,
    mddPct: -40.8,
    spyCagrPct: 12.58,
    spyMddPct: -33.72,
    sharpe: 0.99,
    finalUsd: 1_502_904,
  },
  {
    key: 'tf_recent',
    labelKey: 'tf.btRecent',
    start: '2020-06-01',
    end: '2026-12-14',
    years: 6.5,
    cagrPct: 34.79,
    mddPct: -40.8,
    spyCagrPct: 15.02,
    spyMddPct: -24.5,
    sharpe: 1.2,
    finalUsd: 1_502_904,
  },
];

/** 같은 실행의 연도별 수익률(%) — 12개 막대가 위 25.46% 로 복리된다. */
export const TF_ANNUAL_RETURNS: AnnualReturn[] = [
  { year: 2015, pct: -6.5 },
  { year: 2016, pct: 20.2 },
  { year: 2017, pct: 10.5 },
  { year: 2018, pct: 9.5 },
  { year: 2019, pct: 36.6 },
  { year: 2020, pct: 77.6 },
  { year: 2021, pct: 17.5 },
  { year: 2022, pct: -36.3 },
  { year: 2023, pct: 57.6 },
  { year: 2024, pct: 54.5 },
  { year: 2025, pct: 77.9 },
  { year: 2026, pct: 40.7 },
];

/** 급락 매매 통계 — 같은 2015~2026 실행. */
export const TF_DIP_STATS = {
  trades: 1_409,
  winRatePct: 57.6,
  takeProfit: 655,
  stopLoss: 398,
  timeExit: 356,
} as const;

/**
 * 비교값 — 같은 계좌에서 급락 규칙만 끄고 대기 자산(SGOV/GLD 30%)을 그대로 둔 실행.
 * 급락 매매가 수익률은 올렸지만(+25.46% ↔ +23.59%) 낙폭도 키웠다(-33.30% → -40.80%).
 * 카드에 둘 다 적는다 — 좋게만 보이지 않게 하기 위해서다.
 */
export const TF_STATIC_ONLY = { cagrPct: 23.59, mddPct: -33.3, sharpe: 1.04 } as const;
