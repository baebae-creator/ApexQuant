/**
 * 올빵 전략 백테스트 결과 — scripts/backtest(GitHub Actions 'backtest')가 실제 Yahoo 일봉과
 * SEC 공시 재무로 계산한 값(2026-12-13 실행). 앱 자동매매와 같은 판단 코드(src/engine/allIn.ts)를 쓴다.
 *
 * 조건: 현금 0(쉬는 돈은 SPY) · 2015년 1월 당시 인프라 대형주 24개 · 과잉하락 지수 매집
 *       · 비트코인 20%(하락한 해 다음 1월 매수 → 4년 주기 마지막 해 연말 매도) · 팬데믹 백신
 *       · 다음날 시가 체결 · 수수료 0.25% · 슬리피지 0.05% · 미국주식 양도세 22%(250만 원 공제)
 *       · 코인은 2027년 과세 전이라 비과세로 계산.
 * 수익률은 세후. 시작 1억 원으로 환산해 보여 준다.
 *
 * 주의: 비트코인 사이클·팬데믹 규칙은 과거 고점·사건을 보고 만든 규칙이라 2015~2020 구간이 부풀어 있다.
 * 실전 기대치는 뒤 구간(2021~) 숫자를 기준으로 본다.
 */

export interface BacktestRun {
  key: 'recent' | 'late';
  labelKey: string;
  startYear: number;
  endYear: number;
  years: number;
  cagrPct: number;
  mddPct: number;
  finalKrw: number;
  startKrw: number;
  /** 매매 횟수는 전체 구간 실행에만 있다 */
  dipBuys?: number;
  dipSells?: number;
  btcCycles?: number;
  pandemicSells?: number;
  spyCagrPct: number;
  spyMddPct: number;
}

export const BACKTESTS: BacktestRun[] = [
  {
    key: 'recent',
    labelKey: 'engine.recent',
    startYear: 2015,
    endYear: 2026,
    years: 11.9,
    cagrPct: 62.1,
    mddPct: -40.9,
    finalKrw: 31_920_000_000,
    startKrw: 100_000_000,
    dipBuys: 15,
    dipSells: 7,
    btcCycles: 3,
    pandemicSells: 3,
    spyCagrPct: 10.9,
    spyMddPct: -33.7,
  },
  {
    key: 'late',
    labelKey: 'engine.late',
    startYear: 2021,
    endYear: 2026,
    years: 5.94,
    cagrPct: 27.3,
    mddPct: -24.6,
    finalKrw: 419_000_000,
    startKrw: 100_000_000,
    spyCagrPct: 10.4,
    spyMddPct: -24.5,
  },
];

export interface AnnualReturn {
  year: number;
  pct: number;
  navKrw: number;
}

/** 2015~2026 전체 실행의 연도별 수익률(세전 평가액 기준). */
export const ANNUAL_RETURNS: AnnualReturn[] = [
  { year: 2015, pct: 10, navKrw: 110_000_000 },
  { year: 2016, pct: 50.2, navKrw: 165_000_000 },
  { year: 2017, pct: 725, navKrw: 1_363_000_000 },
  { year: 2018, pct: -8.5, navKrw: 1_247_000_000 },
  { year: 2019, pct: 48.5, navKrw: 1_852_000_000 },
  { year: 2020, pct: 240.7, navKrw: 6_310_000_000 },
  { year: 2021, pct: 74.9, navKrw: 11_036_000_000 },
  { year: 2022, pct: -27.9, navKrw: 7_957_000_000 },
  { year: 2023, pct: 60.7, navKrw: 12_787_000_000 },
  { year: 2024, pct: 46.8, navKrw: 18_772_000_000 },
  { year: 2025, pct: 38.5, navKrw: 25_999_000_000 },
  { year: 2026, pct: 37.9, navKrw: 35_852_000_000 },
];

/** 같은 기간 S&P 500(SPY) 사서 보유 — 같은 수수료·세금 기준(세후). */
export const SPX_BENCHMARK = { cagrPct: 10.9, mddPct: -33.7, lateCagrPct: 10.4, lateMddPct: -24.5 };
