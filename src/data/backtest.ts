/**
 * 검증된 백테스트 결과 — 사용자의 GuruPickTripleEngine(최종 사양)을
 * 2015~2026 · 1970~2026 실제 Yahoo Finance 데이터로 돌린 값.
 *
 * 2015~2026: 50억 원 시작 · 보수 0% · 16종목 + 백신 3종목 + 금/MMF
 * 1970~2026: 56년 · 같은 엔진
 * 연도별 수익률은 2015~2026 실행의 연 단위 NAV 변화.
 *
 * 주의: 이 값은 코드가 계산하지 않은 고정 숫자다. 2026년에 고른 종목·재무 값,
 * 당일 종가 체결, 비용·세금 0 조건이라 실전보다 높게 나온다.
 * 현실 조건 재검증은 scripts/backtest (GitHub Actions 'backtest') 로 한다.
 */

export interface BacktestRun {
  key: 'recent' | 'longrun';
  labelKey: string;
  startYear: number;
  endYear: number;
  years: number;
  cagrPct: number;
  mddPct: number;
  finalKrw: number;
  startKrw: number;
  longEntries: number;
  longExits: number;
  bounceWins: number;
  bounceLosses: number;
}

export const BACKTESTS: BacktestRun[] = [
  {
    key: 'recent',
    labelKey: 'engine.recent',
    startYear: 2015,
    endYear: 2026,
    years: 10.9,
    cagrPct: 30.87,
    mddPct: -31.32,
    finalKrw: 93_960_581_977,
    startKrw: 5_000_000_000,
    longEntries: 44,
    longExits: 31,
    bounceWins: 5,
    bounceLosses: 4,
  },
  {
    key: 'longrun',
    labelKey: 'engine.longrun',
    startYear: 1970,
    endYear: 2026,
    years: 56,
    cagrPct: 12.18,
    mddPct: -56.7,
    finalKrw: 3_095_900_000_000,
    startKrw: 5_000_000_000,
    longEntries: 221,
    longExits: 183,
    bounceWins: 26,
    bounceLosses: 20,
  },
];

export interface AnnualReturn {
  year: number;
  pct: number;
  navKrw: number;
}

export const ANNUAL_RETURNS: AnnualReturn[] = [
  { year: 2016, pct: 15.72, navKrw: 5_790_000_000 },
  { year: 2017, pct: 37.8, navKrw: 7_970_000_000 },
  { year: 2018, pct: -3.39, navKrw: 7_700_000_000 },
  { year: 2019, pct: 71.14, navKrw: 13_180_000_000 },
  { year: 2020, pct: 68.79, navKrw: 22_250_000_000 },
  { year: 2021, pct: 40.94, navKrw: 31_360_000_000 },
  { year: 2022, pct: 64.86, navKrw: 51_690_000_000 },
  { year: 2023, pct: -4.93, navKrw: 49_150_000_000 },
  { year: 2024, pct: 11.22, navKrw: 54_660_000_000 },
  { year: 2025, pct: 18.5, navKrw: 64_770_000_000 },
  { year: 2026, pct: 45.06, navKrw: 93_960_000_000 },
];

/** 같은 기간 S&P 500 단순 보유(2015~2026) — 비교 기준. */
export const SPX_BENCHMARK = { cagrPct: 12.25, mddPct: -33.92 };
