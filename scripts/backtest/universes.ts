/**
 * 백테스트에 쓰는 두 종목 묶음.
 *
 * APP_SEEDS     — 앱 기본 유니버스 그대로(2026년에 고른 종목 + 2026년 재무 값).
 *                 결과를 알고 고른 묶음이라 수익률이 부풀 수 있다.
 * Y2015_SEEDS   — 2014년 말 기준 미국 시가총액 상위 대형주 30개 + 금.
 *                 그때 누구나 고를 수 있었던 묶음. 재무 값은 모두 같은 중립값으로 두어
 *                 미래 실적을 쓰지 않는다(엔진은 가격 흐름만으로 고른다).
 */
import { UNIVERSE } from '../../src/data/universe';
import type { Seed } from './sim';

export const APP_SEEDS: Seed[] = UNIVERSE.map((u) => ({
  ticker: u.ticker,
  sector: u.sector,
  assetClass: u.assetClass,
  marketCap: u.marketCap,
  avgDailyDollarVol: u.avgDailyDollarVol,
  revenueGrowthYoy: u.revenueGrowthYoy,
  earningsGrowthYoy: u.earningsGrowthYoy,
  cashRunwayYears: u.cashRunwayYears,
  coreMoatIntact: u.coreMoatIntact,
  isCoreAnchor: u.isCoreAnchor,
}));

const neutral = (ticker: string, sector: string): Seed => ({
  ticker,
  sector,
  assetClass: 'EQUITY',
  marketCap: 200_000_000_000,
  avgDailyDollarVol: 2_000_000_000,
  revenueGrowthYoy: 0.08,
  earningsGrowthYoy: 0.08,
  cashRunwayYears: 4,
  coreMoatIntact: true,
  isCoreAnchor: false,
});

export const Y2015_SEEDS: Seed[] = [
  ...['INTC', 'QCOM'].map((t) => neutral(t, 'SEMICONDUCTOR')),
  ...['MSFT', 'GOOGL', 'META', 'ORCL', 'IBM', 'CSCO'].map((t) => neutral(t, 'AI_SOFTWARE')),
  ...['AAPL', 'AMZN', 'DIS', 'VZ', 'T'].map((t) => neutral(t, 'CONSUMER_TECH')),
  neutral('V', 'FINTECH'),
  ...['BRK-B', 'WFC', 'JPM', 'BAC'].map((t) => neutral(t, 'FINANCIALS')),
  ...['XOM', 'CVX'].map((t) => neutral(t, 'ENERGY_MATERIALS')),
  neutral('GE', 'DEFENSE_SPACE'),
  ...['JNJ', 'PG', 'WMT', 'KO', 'PEP', 'HD', 'GILD'].map((t) => neutral(t, 'HEALTHCARE_STAPLES')),
  ...['PFE', 'MRK'].map((t) => neutral(t, 'VACCINE_BIO')), // 2015년에도 백신 회사였던 곳만
  { ...neutral('GLD', 'DEFENSE'), assetClass: 'GOLD' },
];

/** 2015년 1월에 이미 대형주였던 인프라(반도체·네트워크·전력·산업·에너지). 결과를 모르고 고른 묶음. */
export const INFRA_2015 = ['INTC', 'QCOM', 'TXN', 'AVGO', 'MU', 'AMAT', 'LRCX', 'CSCO', 'ORCL', 'IBM', 'NEE', 'DUK', 'SO', 'EXC', 'D', 'AEP', 'GE', 'HON', 'CAT', 'UNP', 'EMR', 'ETN', 'XOM', 'CVX'];

/** 앱 종목 중 주식(코인·금·백신 제외) — 결과를 알고 고른 비교용 묶음 */
export const APP_STOCKS = APP_SEEDS.filter((s) => s.assetClass === 'EQUITY' && s.sector !== 'VACCINE_BIO').map((s) => s.ticker);

/** 2020년 3월 팬데믹 선언 당시 백신 후보 순수 기업(그때 알 수 있던 후보) */
export const VACCINES_2020 = ['MRNA', 'NVAX', 'BNTX', 'INO', 'VXRT'];

export const CRYPTO_SYMBOLS = ['BTC-USD', 'XRP-USD'];

export const INDEX_SYMBOLS = ['^GSPC', '^VIX', '^IRX', 'KRW=X', 'SPY'];

export function fundamentalTickers(): string[] {
  return [...new Set([...INFRA_2015, ...APP_STOCKS])];
}

export function allSymbols(): string[] {
  return [...new Set([...APP_SEEDS, ...Y2015_SEEDS].map((s) => s.ticker).concat(INFRA_2015, VACCINES_2020, CRYPTO_SYMBOLS, INDEX_SYMBOLS))];
}
