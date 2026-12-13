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
 *       주식 수수료 0.25% · 코인 0.05% · MMF 3.5%/년, 세전. 시작 $100,000.
 *       고정 데이터 스냅샷(scratch/run_buffett_pinned2.py, 2026-12-13 pull):
 *       1970~2026 케이그 23.11% · MDD -51.11% · 최종 $13,823,737,878 (절반익절 23회, 해자손절 55회)
 *       2015~2026 케이그 41.86% · MDD -27.38% · 최종 $6,498,676 (절반익절 4회, 해자손절 17회)
 *       같은 데이터의 '영구 폐지 + 기존 5배 익절만'은 2015~2026 41.98% / -33.39%.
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
    cagrPct: 23.11,
    mddPct: -51.11,
    spyCagrPct: 9.04,
    spyMddPct: -55.19,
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
