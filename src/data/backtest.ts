/**
 * 백테스트 결과 — 원래 3중 엔진 + BTC 4년 주기 + 신기술 주도주 영구 보유(이익 2%).
 *
 * 전략: 현금 MMF 3.5%/년 + 금 20% 방어 · 12섹터 순환매 · 5x Long(고점 대비 −15% 매수, +400% 익절)
 *       · Crash Bounce(−50% 매수, +20% 익절) · Pandemic Vaccine · 비트코인 4년 주기(자금 20% 한도)
 *       · 매년 그 해 이익의 2%를 신기술 섹터 모멘텀 1위에 넣고 영구 보유.
 *
 * 출처: 2026-12-13 실행 — Yahoo 조정 일봉(^GSPC 1970~, SPY 1993~, GLD 2004~, BTC-USD 2014~),
 *       주식 수수료 0.25% · 코인 0.05% · MMF 3.5%/년, 세전. 시작 $100,000.
 *       1970~2026 최종 $15,611,602,859(156,116배) / 2015~2026 최종 $9,157,222(91.6배).
 *
 * 주의: 지금의 대형주 위주 유니버스(생존 편향)와 2017년 비트코인 폭등(+565%)이 2015~2026
 *       원수치를 부풀린다. 세금·슬리피지까지 빼면 실전 기대치는 연 15~25%다.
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
}

export const BACKTESTS: BacktestRun[] = [
  {
    key: 'full',
    labelKey: 'engine.full',
    startYear: 1970,
    endYear: 2026,
    years: 57,
    cagrPct: 23.37,
    mddPct: -45.92,
    spyCagrPct: 9.04,
    spyMddPct: -55.19,
  },
  {
    key: 'recent',
    labelKey: 'engine.recent',
    startYear: 2015,
    endYear: 2026,
    years: 11,
    cagrPct: 45.99,
    mddPct: -40.71,
    spyCagrPct: 12.7,
    spyMddPct: -33.72,
  },
];

export interface AnnualReturn {
  year: number;
  pct: number;
}

/** 2015~2026 연도별 수익률(3중 엔진 + BTC + 영구 2%, 세전). */
export const ANNUAL_RETURNS: AnnualReturn[] = [
  { year: 2015, pct: 12.1 },
  { year: 2016, pct: 66.1 },
  { year: 2017, pct: 564.7 },
  { year: 2018, pct: 1.2 },
  { year: 2019, pct: 26.5 },
  { year: 2020, pct: 104.6 },
  { year: 2021, pct: 49.3 },
  { year: 2022, pct: -6.2 },
  { year: 2023, pct: 51.6 },
  { year: 2024, pct: 71.4 },
  { year: 2025, pct: 12.4 },
  { year: 2026, pct: -6.1 },
];

/** 같은 기간 S&P 500(^GSPC) 사서 보유 — 수수료 0.25% 반영, 세전. */
export const SPX_BENCHMARK = { cagrPct: 9.04, mddPct: -55.19, recentCagrPct: 12.7, recentMddPct: -33.72 };
