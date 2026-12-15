/**
 * 앱의 기본 유니버스.
 *
 * 가격·상대강도는 Yahoo Finance 차트에서 실시간으로 계산하고,
 * 여기의 재무 값(시총·거래대금·성장률·현금 버팀력·해자)은 전략 스코어링용
 * 정적 스냅샷이다. 오프라인일 때만 fallbackPrice/fallbackRs 로 화면을 채운다.
 */
import type { AssetClass } from '../engine/tripleEngine';
import { TF_BY_TICKER } from './thirteenF';

export interface UniverseSeed {
  ticker: string;
  name: string;
  sector: SectorKey;
  assetClass: AssetClass;
  marketCap: number;
  avgDailyDollarVol: number;
  revenueGrowthYoy: number;
  earningsGrowthYoy: number;
  cashRunwayYears: number;
  coreMoatIntact: boolean;
  isCoreAnchor: boolean;
  fallbackPrice: number;
  fallbackRs: { m1: number; m3: number; m6: number; m12: number };
}

export type SectorKey =
  | 'SEMICONDUCTOR'
  | 'SMR_FOUNDRY_POWER'
  | 'ROBOTICS'
  | 'BCI'
  | 'GENETICS_BIO'
  | 'VACCINE_BIO'
  | 'AI_SOFTWARE'
  | 'CONSUMER_TECH'
  | 'FINTECH'
  | 'CRYPTO'
  | 'DEFENSE'
  | 'ENERGY_MATERIALS'
  | 'DEFENSE_SPACE'
  | 'FINANCIALS'
  | 'HEALTHCARE_STAPLES';

/** 로테이션 타일 12칸 — 히트맵과 RS 막대가 같은 순서를 쓴다. */
export const SECTORS: SectorKey[] = [
  'SEMICONDUCTOR',
  'AI_SOFTWARE',
  'SMR_FOUNDRY_POWER',
  'ROBOTICS',
  'GENETICS_BIO',
  'BCI',
  'FINTECH',
  'CONSUMER_TECH',
  'ENERGY_MATERIALS',
  'DEFENSE_SPACE',
  'FINANCIALS',
  'HEALTHCARE_STAPLES',
];

/** 화면 기본 관심 종목(홈). GLD 는 금 대기 자산 확인용. */
export const WATCHLIST = ['NVDA', 'MSFT', 'AAPL', 'PFE', 'IBIT', 'GLD'];

export const UNIVERSE: UniverseSeed[] = [
  // --- SEMICONDUCTOR ---
  {
    ticker: 'NVDA', name: 'NVIDIA', sector: 'SEMICONDUCTOR', assetClass: 'EQUITY',
    marketCap: 4_500_000_000_000, avgDailyDollarVol: 42_000_000_000,
    revenueGrowthYoy: 0.42, earningsGrowthYoy: 0.48, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 186.4, fallbackRs: { m1: 0.03, m3: 0.11, m6: 0.24, m12: 0.38 },
  },
  {
    ticker: 'AMD', name: 'Advanced Micro Devices', sector: 'SEMICONDUCTOR', assetClass: 'EQUITY',
    marketCap: 410_000_000_000, avgDailyDollarVol: 8_000_000_000,
    revenueGrowthYoy: 0.26, earningsGrowthYoy: 0.38, cashRunwayYears: 4.5,
    coreMoatIntact: true, isCoreAnchor: false,
    fallbackPrice: 168.2, fallbackRs: { m1: -0.01, m3: 0.04, m6: 0.12, m12: 0.19 },
  },
  {
    ticker: 'AVGO', name: 'Broadcom', sector: 'SEMICONDUCTOR', assetClass: 'EQUITY',
    marketCap: 1_650_000_000_000, avgDailyDollarVol: 12_000_000_000,
    revenueGrowthYoy: 0.3, earningsGrowthYoy: 0.36, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 392.5, fallbackRs: { m1: 0.02, m3: 0.08, m6: 0.18, m12: 0.3 },
  },
  {
    ticker: 'TSM', name: 'TSMC', sector: 'SEMICONDUCTOR', assetClass: 'EQUITY',
    marketCap: 1_200_000_000_000, avgDailyDollarVol: 14_000_000_000,
    revenueGrowthYoy: 0.25, earningsGrowthYoy: 0.31, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 298.1, fallbackRs: { m1: 0.02, m3: 0.07, m6: 0.16, m12: 0.27 },
  },

  // --- SMR_FOUNDRY_POWER ---
  {
    ticker: 'SMR', name: 'NuScale Power', sector: 'SMR_FOUNDRY_POWER', assetClass: 'EQUITY',
    marketCap: 2_800_000_000, avgDailyDollarVol: 260_000_000,
    revenueGrowthYoy: 0.15, earningsGrowthYoy: 0.05, cashRunwayYears: 2.2,
    coreMoatIntact: false, isCoreAnchor: false,
    fallbackPrice: 36.4, fallbackRs: { m1: 0.08, m3: 0.22, m6: 0.41, m12: 0.55 },
  },
  {
    ticker: 'CEG', name: 'Constellation Energy', sector: 'SMR_FOUNDRY_POWER', assetClass: 'EQUITY',
    marketCap: 112_000_000_000, avgDailyDollarVol: 6_000_000_000,
    revenueGrowthYoy: 0.12, earningsGrowthYoy: 0.2, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 384.7, fallbackRs: { m1: 0.04, m3: 0.12, m6: 0.23, m12: 0.34 },
  },
  {
    ticker: 'VST', name: 'Vistra', sector: 'SMR_FOUNDRY_POWER', assetClass: 'EQUITY',
    marketCap: 52_000_000_000, avgDailyDollarVol: 3_200_000_000,
    revenueGrowthYoy: 0.15, earningsGrowthYoy: 0.25, cashRunwayYears: 3.5,
    coreMoatIntact: true, isCoreAnchor: false,
    fallbackPrice: 214.9, fallbackRs: { m1: 0.05, m3: 0.14, m6: 0.27, m12: 0.4 },
  },

  // --- ROBOTICS ---
  {
    ticker: 'ISRG', name: 'Intuitive Surgical', sector: 'ROBOTICS', assetClass: 'EQUITY',
    marketCap: 225_000_000_000, avgDailyDollarVol: 2_200_000_000,
    revenueGrowthYoy: 0.18, earningsGrowthYoy: 0.22, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 624.3, fallbackRs: { m1: 0.01, m3: 0.05, m6: 0.11, m12: 0.17 },
  },
  {
    ticker: 'SYM', name: 'Symbotic', sector: 'ROBOTICS', assetClass: 'EQUITY',
    marketCap: 6_500_000_000, avgDailyDollarVol: 420_000_000,
    revenueGrowthYoy: 0.3, earningsGrowthYoy: 0.2, cashRunwayYears: 2.6,
    coreMoatIntact: false, isCoreAnchor: false,
    fallbackPrice: 56.8, fallbackRs: { m1: -0.03, m3: 0.02, m6: 0.09, m12: 0.14 },
  },
  {
    ticker: 'TSLA', name: 'Tesla', sector: 'ROBOTICS', assetClass: 'EQUITY',
    marketCap: 1_420_000_000_000, avgDailyDollarVol: 32_000_000_000,
    revenueGrowthYoy: 0.14, earningsGrowthYoy: 0.1, cashRunwayYears: 4,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 428.6, fallbackRs: { m1: 0.02, m3: 0.09, m6: 0.19, m12: 0.28 },
  },

  // --- BCI ---
  {
    ticker: 'NPCE', name: 'NeuroPace', sector: 'BCI', assetClass: 'EQUITY',
    marketCap: 760_000_000, avgDailyDollarVol: 32_000_000,
    revenueGrowthYoy: 0.21, earningsGrowthYoy: 0.1, cashRunwayYears: 2.1,
    coreMoatIntact: false, isCoreAnchor: false,
    fallbackPrice: 15.2, fallbackRs: { m1: 0.06, m3: 0.18, m6: 0.33, m12: 0.48 },
  },
  {
    ticker: 'MDT', name: 'Medtronic', sector: 'BCI', assetClass: 'EQUITY',
    marketCap: 132_000_000_000, avgDailyDollarVol: 1_600_000_000,
    revenueGrowthYoy: 0.05, earningsGrowthYoy: 0.06, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 96.4, fallbackRs: { m1: 0.0, m3: 0.02, m6: 0.06, m12: 0.1 },
  },

  // --- GENETICS_BIO ---
  {
    ticker: 'CRSP', name: 'CRISPR Therapeutics', sector: 'GENETICS_BIO', assetClass: 'EQUITY',
    marketCap: 6_200_000_000, avgDailyDollarVol: 310_000_000,
    revenueGrowthYoy: 0.3, earningsGrowthYoy: 0.2, cashRunwayYears: 3.6,
    coreMoatIntact: true, isCoreAnchor: false,
    fallbackPrice: 66.3, fallbackRs: { m1: 0.04, m3: 0.12, m6: 0.22, m12: 0.31 },
  },
  {
    ticker: 'NTLA', name: 'Intellia Therapeutics', sector: 'GENETICS_BIO', assetClass: 'EQUITY',
    marketCap: 2_400_000_000, avgDailyDollarVol: 190_000_000,
    revenueGrowthYoy: 0.25, earningsGrowthYoy: 0.15, cashRunwayYears: 2.9,
    coreMoatIntact: true, isCoreAnchor: false,
    fallbackPrice: 18.4, fallbackRs: { m1: -0.02, m3: 0.05, m6: 0.13, m12: 0.2 },
  },
  {
    ticker: 'ILMN', name: 'Illumina', sector: 'GENETICS_BIO', assetClass: 'EQUITY',
    marketCap: 22_000_000_000, avgDailyDollarVol: 520_000_000,
    revenueGrowthYoy: 0.05, earningsGrowthYoy: 0.08, cashRunwayYears: 3,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 132.7, fallbackRs: { m1: 0.01, m3: 0.04, m6: 0.09, m12: 0.15 },
  },

  // --- VACCINE_BIO ---
  {
    ticker: 'PFE', name: 'Pfizer', sector: 'VACCINE_BIO', assetClass: 'EQUITY',
    marketCap: 162_000_000_000, avgDailyDollarVol: 2_100_000_000,
    revenueGrowthYoy: 0.02, earningsGrowthYoy: 0.03, cashRunwayYears: 4.2,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 26.8, fallbackRs: { m1: 0.0, m3: 0.02, m6: 0.04, m12: 0.06 },
  },
  {
    ticker: 'JNJ', name: 'Johnson & Johnson', sector: 'VACCINE_BIO', assetClass: 'EQUITY',
    marketCap: 402_000_000_000, avgDailyDollarVol: 3_100_000_000,
    revenueGrowthYoy: 0.04, earningsGrowthYoy: 0.05, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 168.5, fallbackRs: { m1: 0.01, m3: 0.03, m6: 0.05, m12: 0.08 },
  },
  {
    ticker: 'MRNA', name: 'Moderna', sector: 'VACCINE_BIO', assetClass: 'EQUITY',
    marketCap: 15_000_000_000, avgDailyDollarVol: 820_000_000,
    revenueGrowthYoy: -0.08, earningsGrowthYoy: -0.12, cashRunwayYears: 2.0,
    coreMoatIntact: true, isCoreAnchor: false,
    fallbackPrice: 35.6, fallbackRs: { m1: -0.04, m3: -0.02, m6: 0.03, m12: 0.05 },
  },
  {
    ticker: 'BNTX', name: 'BioNTech', sector: 'VACCINE_BIO', assetClass: 'EQUITY',
    marketCap: 25_000_000_000, avgDailyDollarVol: 310_000_000,
    revenueGrowthYoy: 0.1, earningsGrowthYoy: 0.06, cashRunwayYears: 3.8,
    coreMoatIntact: true, isCoreAnchor: false,
    fallbackPrice: 112.4, fallbackRs: { m1: 0.01, m3: 0.04, m6: 0.07, m12: 0.1 },
  },

  // --- AI_SOFTWARE ---
  {
    ticker: 'MSFT', name: 'Microsoft', sector: 'AI_SOFTWARE', assetClass: 'EQUITY',
    marketCap: 4_050_000_000_000, avgDailyDollarVol: 32_000_000_000,
    revenueGrowthYoy: 0.18, earningsGrowthYoy: 0.22, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 524.3, fallbackRs: { m1: 0.02, m3: 0.07, m6: 0.14, m12: 0.22 },
  },
  {
    ticker: 'PLTR', name: 'Palantir', sector: 'AI_SOFTWARE', assetClass: 'EQUITY',
    marketCap: 410_000_000_000, avgDailyDollarVol: 12_500_000_000,
    revenueGrowthYoy: 0.36, earningsGrowthYoy: 0.42, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: false,
    fallbackPrice: 192.8, fallbackRs: { m1: 0.07, m3: 0.2, m6: 0.38, m12: 0.6 },
  },

  // --- CONSUMER_TECH ---
  {
    ticker: 'AAPL', name: 'Apple', sector: 'CONSUMER_TECH', assetClass: 'EQUITY',
    marketCap: 3_800_000_000_000, avgDailyDollarVol: 22_000_000_000,
    revenueGrowthYoy: 0.08, earningsGrowthYoy: 0.1, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 286.4, fallbackRs: { m1: 0.01, m3: 0.04, m6: 0.09, m12: 0.14 },
  },

  // --- FINTECH (결제·가상자산 외 금융은 FINANCIALS 로 따로 둔다) ---
  {
    ticker: 'V', name: 'Visa', sector: 'FINTECH', assetClass: 'EQUITY',
    marketCap: 610_000_000_000, avgDailyDollarVol: 8_000_000_000,
    revenueGrowthYoy: 0.1, earningsGrowthYoy: 0.12, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 342.1, fallbackRs: { m1: 0.0, m3: 0.03, m6: 0.07, m12: 0.12 },
  },

  // --- ENERGY_MATERIALS (하락·인플레 국면의 로테이션 수혜) ---
  {
    ticker: 'XOM', name: 'Exxon Mobil', sector: 'ENERGY_MATERIALS', assetClass: 'EQUITY',
    marketCap: 650_000_000_000, avgDailyDollarVol: 10_000_000_000,
    revenueGrowthYoy: -0.02, earningsGrowthYoy: -0.05, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 152.5, fallbackRs: { m1: -0.02, m3: -0.05, m6: -0.1, m12: -0.15 },
  },
  {
    ticker: 'CVX', name: 'Chevron', sector: 'ENERGY_MATERIALS', assetClass: 'EQUITY',
    marketCap: 355_000_000_000, avgDailyDollarVol: 7_000_000_000,
    revenueGrowthYoy: -0.03, earningsGrowthYoy: -0.06, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 198.5, fallbackRs: { m1: -0.02, m3: -0.06, m6: -0.12, m12: -0.18 },
  },
  {
    ticker: 'FCX', name: 'Freeport-McMoRan', sector: 'ENERGY_MATERIALS', assetClass: 'EQUITY',
    marketCap: 73_000_000_000, avgDailyDollarVol: 1_600_000_000,
    revenueGrowthYoy: 0.06, earningsGrowthYoy: 0.1, cashRunwayYears: 3,
    coreMoatIntact: false, isCoreAnchor: false,
    fallbackPrice: 51.0, fallbackRs: { m1: -0.04, m3: -0.1, m6: -0.18, m12: -0.22 },
  },

  // --- DEFENSE_SPACE (지정학 리스크 국면의 방어 로테이션) ---
  {
    ticker: 'LMT', name: 'Lockheed Martin', sector: 'DEFENSE_SPACE', assetClass: 'EQUITY',
    marketCap: 145_000_000_000, avgDailyDollarVol: 2_400_000_000,
    revenueGrowthYoy: 0.05, earningsGrowthYoy: 0.05, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 610.3, fallbackRs: { m1: 0.01, m3: 0.05, m6: 0.1, m12: 0.14 },
  },
  {
    ticker: 'RTX', name: 'RTX Corp', sector: 'DEFENSE_SPACE', assetClass: 'EQUITY',
    marketCap: 275_000_000_000, avgDailyDollarVol: 4_000_000_000,
    revenueGrowthYoy: 0.08, earningsGrowthYoy: 0.1, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 206.0, fallbackRs: { m1: 0.02, m3: 0.06, m6: 0.12, m12: 0.18 },
  },
  {
    ticker: 'NOC', name: 'Northrop Grumman', sector: 'DEFENSE_SPACE', assetClass: 'EQUITY',
    marketCap: 83_000_000_000, avgDailyDollarVol: 1_300_000_000,
    revenueGrowthYoy: 0.03, earningsGrowthYoy: 0.04, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: false,
    fallbackPrice: 568.5, fallbackRs: { m1: 0.0, m3: 0.02, m6: 0.05, m12: 0.08 },
  },

  // --- FINANCIALS (금리 상승·가치 로테이션) ---
  {
    ticker: 'JPM', name: 'JPMorgan Chase', sector: 'FINANCIALS', assetClass: 'EQUITY',
    marketCap: 820_000_000_000, avgDailyDollarVol: 10_000_000_000,
    revenueGrowthYoy: 0.08, earningsGrowthYoy: 0.1, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 302.9, fallbackRs: { m1: 0.01, m3: 0.05, m6: 0.1, m12: 0.16 },
  },
  {
    ticker: 'BRK-B', name: 'Berkshire Hathaway', sector: 'FINANCIALS', assetClass: 'EQUITY',
    marketCap: 1_210_000_000_000, avgDailyDollarVol: 6_000_000_000,
    revenueGrowthYoy: 0.05, earningsGrowthYoy: 0.09, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 560.7, fallbackRs: { m1: 0.01, m3: 0.06, m6: 0.1, m12: 0.16 },
  },
  {
    ticker: 'GS', name: 'Goldman Sachs', sector: 'FINANCIALS', assetClass: 'EQUITY',
    marketCap: 250_000_000_000, avgDailyDollarVol: 3_500_000_000,
    revenueGrowthYoy: 0.12, earningsGrowthYoy: 0.18, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: false,
    fallbackPrice: 792.5, fallbackRs: { m1: -0.03, m3: -0.08, m6: -0.12, m12: -0.1 },
  },

  // --- HEALTHCARE_STAPLES (수비 로테이션 — 금리·경기 둔화 국면) ---
  {
    ticker: 'LLY', name: 'Eli Lilly', sector: 'HEALTHCARE_STAPLES', assetClass: 'EQUITY',
    marketCap: 1_310_000_000_000, avgDailyDollarVol: 6_000_000_000,
    revenueGrowthYoy: 0.32, earningsGrowthYoy: 0.5, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 1_374.9, fallbackRs: { m1: 0.05, m3: 0.12, m6: 0.22, m12: 0.35 },
  },
  {
    ticker: 'COST', name: 'Costco', sector: 'HEALTHCARE_STAPLES', assetClass: 'EQUITY',
    marketCap: 465_000_000_000, avgDailyDollarVol: 3_200_000_000,
    revenueGrowthYoy: 0.08, earningsGrowthYoy: 0.11, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 1_048.9, fallbackRs: { m1: 0.01, m3: 0.04, m6: 0.07, m12: 0.1 },
  },
  {
    ticker: 'PG', name: 'Procter & Gamble', sector: 'HEALTHCARE_STAPLES', assetClass: 'EQUITY',
    marketCap: 405_000_000_000, avgDailyDollarVol: 2_600_000_000,
    revenueGrowthYoy: 0.02, earningsGrowthYoy: 0.03, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: false,
    fallbackPrice: 173.1, fallbackRs: { m1: 0.02, m3: 0.05, m6: 0.06, m12: 0.08 },
  },

  // --- CRYPTO / DEFENSE ---
  {
    ticker: 'IBIT', name: 'iShares Bitcoin', sector: 'CRYPTO', assetClass: 'CRYPTO_BTC',
    marketCap: 82_000_000_000, avgDailyDollarVol: 4_200_000_000,
    revenueGrowthYoy: 0, earningsGrowthYoy: 0, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 66.2, fallbackRs: { m1: 0.04, m3: 0.12, m6: 0.2, m12: 0.3 },
  },
  {
    ticker: 'GLD', name: 'SPDR Gold', sector: 'DEFENSE', assetClass: 'GOLD',
    marketCap: 310_000_000_000, avgDailyDollarVol: 8_500_000_000,
    revenueGrowthYoy: 0, earningsGrowthYoy: 0, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 392.8, fallbackRs: { m1: 0.02, m3: 0.08, m6: 0.15, m12: 0.24 },
  },
];

// '13F 클론 + 방어·급락' 모드 종목(NTRA·STX·AMZN·TEVA·MU·GOOGL·CRWD·SGOV)도 시세 폴백과
// 종목 시트를 쓰도록 티커 표에만 더한다. `UNIVERSE` 는 그대로다 — 3중 엔진의 스캔·섹터
// 순환매·백테스트가 바뀌지 않게 하기 위해서다(UNIVERSE 쪽 값이 있으면 그것을 쓴다).
export const BY_TICKER: Record<string, UniverseSeed> = {
  ...TF_BY_TICKER,
  ...Object.fromEntries(UNIVERSE.map((u) => [u.ticker, u])),
};

export const SECTOR_LABEL_KEY: Record<string, string> = {
  SEMICONDUCTOR: 'sector.SEMICONDUCTOR',
  SMR_FOUNDRY_POWER: 'sector.SMR_FOUNDRY_POWER',
  ROBOTICS: 'sector.ROBOTICS',
  BCI: 'sector.BCI',
  GENETICS_BIO: 'sector.GENETICS_BIO',
  VACCINE_BIO: 'sector.VACCINE_BIO',
  AI_SOFTWARE: 'sector.AI_SOFTWARE',
  CONSUMER_TECH: 'sector.CONSUMER_TECH',
  FINTECH: 'sector.FINTECH',
  CRYPTO: 'sector.CRYPTO',
  DEFENSE: 'sector.DEFENSE',
  ENERGY_MATERIALS: 'sector.ENERGY_MATERIALS',
  DEFENSE_SPACE: 'sector.DEFENSE_SPACE',
  FINANCIALS: 'sector.FINANCIALS',
  HEALTHCARE_STAPLES: 'sector.HEALTHCARE_STAPLES',
};

/** 2020-03-11 WHO 팬데믹 선언 이후 경과 연수(전략의 11~15년 창). */
export function yearsSinceLastPandemic(now = new Date()): number {
  const start = Date.UTC(2020, 2, 11);
  return (now.getTime() - start) / (365.25 * 24 * 3600 * 1000);
}
