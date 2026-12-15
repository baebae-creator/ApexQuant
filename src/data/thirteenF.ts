/**
 * '13F 클론 + 방어·급락' 전략의 고정 데이터 — 2026-12-14 추가.
 *
 * ■ 구조 (총자산 100%)
 *   · 70% 13F 클론 슬리브 — 최신 13F 공시(Duquesne 35% · Renaissance 35%)의 상위 보유 종목을
 *     그 비중대로 고정 보유한다.
 *       Duquesne 35%   : NTRA 25% · STX 20% · AMZN 20% · TSM 20% · TEVA 15%  (슬리브 안 비중)
 *       Renaissance 35%: MU 25% · AMD 20% · GOOGL 20% · PLTR 20% · CRWD 15%   (슬리브 안 비중)
 *     → 총자산 대비로는 NTRA 8.75% … CRWD 5.25% (아래 tfCloneTargets()).
 *   · 30% 방어·급락 슬리브 — 평소에는 단기채 SGOV 24% + 금 GLD 6%로 대기하고,
 *     급락 조건이 뜨면 SGOV 대기 자금에서 사들인다(규칙은 TF_DIP_RULES).
 *
 * ■ 정직하게 밝히는 한계 — '최신 13F 종목 고정 기준(사후 편향 주의)'
 *   여기 적힌 종목·비중은 **지금(최신 공시) 기준**이다. 과거로 돌려 보려면 "그때는 몰랐던
 *   지금의 13F 보유 종목을 미리 알고 샀다"고 가정해야 하므로 사후 편향(look-ahead bias)과
 *   생존 편향이 들어간다. 그래서 이 모드의 과거 수익률은 성과 근거로 쓰지 않고,
 *   앱의 모의계좌($100,000)로 **앞으로** 검증한다.
 *
 * 이 파일은 값만 둔다(가격·판정은 src/engine/thirteenF.ts).
 */
import type { AssetClass } from '../engine/tripleEngine';
import type { SectorKey, UniverseSeed } from './universe';

/** 13F 클론 슬리브가 총자산에서 차지하는 비중(%). */
export const TF_CLONE_PCT = 70;
/** 방어·급락 슬리브가 총자산에서 차지하는 비중(%). */
export const TF_DEFENSE_PCT = 30;

export interface TfHolding {
  ticker: string;
  /** 슬리브 안 비중(%). 슬리브 안에서 합이 100. */
  weightPct: number;
}

export interface TfSleeve {
  id: 'DUQUESNE' | 'RENAISSANCE';
  name: string;
  /** 총자산 대비 슬리브 비중(%). */
  weightPct: number;
  holdings: TfHolding[];
}

export const TF_SLEEVES: TfSleeve[] = [
  {
    id: 'DUQUESNE',
    name: 'Duquesne',
    weightPct: 35,
    holdings: [
      { ticker: 'NTRA', weightPct: 25 },
      { ticker: 'STX', weightPct: 20 },
      { ticker: 'AMZN', weightPct: 20 },
      { ticker: 'TSM', weightPct: 20 },
      { ticker: 'TEVA', weightPct: 15 },
    ],
  },
  {
    id: 'RENAISSANCE',
    name: 'Renaissance',
    weightPct: 35,
    holdings: [
      { ticker: 'MU', weightPct: 25 },
      { ticker: 'AMD', weightPct: 20 },
      { ticker: 'GOOGL', weightPct: 20 },
      { ticker: 'PLTR', weightPct: 20 },
      { ticker: 'CRWD', weightPct: 15 },
    ],
  },
];

/** 방어·급락 슬리브의 평시 배분 — 단기채(대기 자금) 24% + 금 6%. */
export const TF_DEFENSE_ALLOC = { SGOV: 24, GLD: 6 } as const;

/** 급락 매수 규칙 — 종가가 고점 대비 -12% 이하면 진입, +5% 익절 / -7% 손절 / 10일 초과 청산. */
export const TF_DIP_RULES = {
  /** 진입 낙폭(52주 고점 대비). -0.12 = -12% 이하. */
  entryDrawdownPct: -0.12,
  takeProfitPct: 0.05,
  stopLossPct: -0.07,
  maxHoldDays: 10,
  /** 급락 1건에 쓰는 대기 자금(총자산 대비 8%). 24% 대기 자금을 3건으로 나눠 쓴다. */
  perEntryPct: 0.08,
  /** 동시에 들고 있을 수 있는 급락 포지션 수(종목당 1건). */
  maxConcurrent: 3,
} as const;

/** 13F 클론 종목 10개 — 순서는 슬리브 순서 그대로. */
export const TF_CLONE_TICKERS: string[] = TF_SLEEVES.flatMap((s) => s.holdings.map((h) => h.ticker));

/** 앱이 시세를 받아야 하는 티커 — 클론 10종 + 대기 SGOV + 금 GLD. */
export const TF_TICKERS: string[] = [...TF_CLONE_TICKERS, 'SGOV', 'GLD'];

/** 급락 대기 자금으로 쓰는 단기채 티커. */
export const TF_STANDBY_TICKER = 'SGOV';

/**
 * 13F 클론 종목의 정적 정보 — 시세 폴백·종목 시트·모의 매수에서 쓴다.
 * 삼중 엔진의 UNIVERSE 에는 넣지 않는다(엔진 스캔·섹터 순환매를 바꾸지 않기 위해).
 */
export const TF_SEEDS: UniverseSeed[] = [
  {
    ticker: 'NTRA', name: 'Natera', sector: 'HEALTHCARE_STAPLES', assetClass: 'EQUITY',
    marketCap: 24_000_000_000, avgDailyDollarVol: 520_000_000,
    revenueGrowthYoy: 0.32, earningsGrowthYoy: 0.2, cashRunwayYears: 4,
    coreMoatIntact: true, isCoreAnchor: false,
    fallbackPrice: 168.4, fallbackRs: { m1: 0.03, m3: 0.09, m6: 0.18, m12: 0.27 },
  },
  {
    ticker: 'STX', name: 'Seagate Technology', sector: 'CONSUMER_TECH', assetClass: 'EQUITY',
    marketCap: 62_000_000_000, avgDailyDollarVol: 1_900_000_000,
    revenueGrowthYoy: 0.24, earningsGrowthYoy: 0.35, cashRunwayYears: 4,
    coreMoatIntact: true, isCoreAnchor: false,
    fallbackPrice: 268.5, fallbackRs: { m1: 0.05, m3: 0.16, m6: 0.3, m12: 0.45 },
  },
  {
    ticker: 'AMZN', name: 'Amazon', sector: 'CONSUMER_TECH', assetClass: 'EQUITY',
    marketCap: 2_450_000_000_000, avgDailyDollarVol: 18_000_000_000,
    revenueGrowthYoy: 0.11, earningsGrowthYoy: 0.18, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 232.6, fallbackRs: { m1: 0.01, m3: 0.05, m6: 0.11, m12: 0.17 },
  },
  {
    ticker: 'TEVA', name: 'Teva Pharmaceutical', sector: 'HEALTHCARE_STAPLES', assetClass: 'EQUITY',
    marketCap: 32_000_000_000, avgDailyDollarVol: 780_000_000,
    revenueGrowthYoy: 0.04, earningsGrowthYoy: 0.08, cashRunwayYears: 3,
    coreMoatIntact: false, isCoreAnchor: false,
    fallbackPrice: 29.4, fallbackRs: { m1: 0.02, m3: 0.07, m6: 0.14, m12: 0.22 },
  },
  {
    ticker: 'MU', name: 'Micron Technology', sector: 'SEMICONDUCTOR', assetClass: 'EQUITY',
    marketCap: 268_000_000_000, avgDailyDollarVol: 9_500_000_000,
    revenueGrowthYoy: 0.45, earningsGrowthYoy: 0.6, cashRunwayYears: 4.5,
    coreMoatIntact: true, isCoreAnchor: false,
    fallbackPrice: 246.8, fallbackRs: { m1: 0.06, m3: 0.19, m6: 0.36, m12: 0.52 },
  },
  {
    ticker: 'GOOGL', name: 'Alphabet', sector: 'AI_SOFTWARE', assetClass: 'EQUITY',
    marketCap: 3_600_000_000_000, avgDailyDollarVol: 16_000_000_000,
    revenueGrowthYoy: 0.14, earningsGrowthYoy: 0.2, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: true,
    fallbackPrice: 288.9, fallbackRs: { m1: 0.02, m3: 0.08, m6: 0.16, m12: 0.25 },
  },
  {
    ticker: 'CRWD', name: 'CrowdStrike', sector: 'AI_SOFTWARE', assetClass: 'EQUITY',
    marketCap: 128_000_000_000, avgDailyDollarVol: 2_600_000_000,
    revenueGrowthYoy: 0.28, earningsGrowthYoy: 0.33, cashRunwayYears: 4.5,
    coreMoatIntact: true, isCoreAnchor: false,
    fallbackPrice: 548.2, fallbackRs: { m1: 0.02, m3: 0.07, m6: 0.15, m12: 0.24 },
  },
  {
    ticker: 'SGOV', name: 'iShares 0-3 Month Treasury', sector: 'DEFENSE', assetClass: 'EQUITY',
    marketCap: 48_000_000_000, avgDailyDollarVol: 3_000_000_000,
    revenueGrowthYoy: 0, earningsGrowthYoy: 0, cashRunwayYears: 5,
    coreMoatIntact: true, isCoreAnchor: false,
    fallbackPrice: 100.4, fallbackRs: { m1: 0.004, m3: 0.011, m6: 0.022, m12: 0.044 },
  },
];

/** 13F 종목은 시총·거래대금을 엔진 스코어링에 쓰지 않지만, 시세 폴백용으로만 참고한다. */
export const TF_BY_TICKER: Record<string, UniverseSeed> = Object.fromEntries(
  TF_SEEDS.map((s) => [s.ticker, s]),
);

/** 13F 종목의 자산 분류 — 모의 매수·포지션 표시에 쓴다. */
export function tfAssetClassOf(ticker: string): AssetClass {
  if (ticker === 'GLD') return 'GOLD';
  return 'EQUITY';
}

export function tfSectorOf(ticker: string): string {
  return (TF_BY_TICKER[ticker]?.sector as SectorKey | undefined) ?? 'GENERAL';
}

export interface TfTarget {
  ticker: string;
  track: 'TF_CLONE' | 'DEFENSE_PARKING';
  /** 총자산(대기 자금 포함) 대비 목표 비중(0.0875 = 8.75%). */
  weight: number;
}

/**
 * 목표 비중 — 클론 10종목(합 70%) + SGOV 24% + GLD 6%.
 * 클론 비중 = 슬리브 비중 × 슬리브 안 비중 (예: NTRA = 35% × 25% = 8.75%).
 * 슬리브 비중 합이 곰 TF_CLONE_PCT(70) 이므로 전체를 다시 곱하지 않는다.
 */
export function tfTargets(): TfTarget[] {
  const out: TfTarget[] = [];
  for (const sleeve of TF_SLEEVES) {
    for (const h of sleeve.holdings) {
      const weight = (sleeve.weightPct / 100) * (h.weightPct / 100);
      out.push({ ticker: h.ticker, track: 'TF_CLONE', weight });
    }
  }
  out.push({ ticker: 'SGOV', track: 'DEFENSE_PARKING', weight: TF_DEFENSE_ALLOC.SGOV / 100 });
  out.push({ ticker: 'GLD', track: 'DEFENSE_PARKING', weight: TF_DEFENSE_ALLOC.GLD / 100 });
  return out;
}

/** 목표 비중 합(1.0 이어야 한다 — 테스트가 확인한다). */
export function tfTargetWeightSum(): number {
  return tfTargets().reduce((s, t) => s + t.weight, 0);
}

/** 슬리브 안 비중 합(100 이어야 한다 — 테스트가 확인한다). */
export function tfSleeveHoldingSum(sleeve: TfSleeve): number {
  return sleeve.holdings.reduce((s, h) => s + h.weightPct, 0);
}

/** 슬리브 비중 합(= 13F 클론 몫, 70 이어야 한다 — 테스트가 확인한다). */
export function tfSleeveWeightSum(): number {
  return TF_SLEEVES.reduce((s, x) => s + x.weightPct, 0);
}
