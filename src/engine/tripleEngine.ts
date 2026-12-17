/**
 * ApexQuant — `GuruPickTripleEngine` 전략 엔진의 TypeScript 포트.
 *
 * ■ 이 파일이 '지금 출시되는 전략'이다 (apk-15/apk-16 · Triple Engine + BTC + Buffett Exits).
 *   · 모바일 앱: src/store.tsx 의 scan()·executeSignal() 이 이 엔진을 돌린다.
 *   · 기본 무인 자동매매: scripts/auto_trade.ts (STRATEGY 미지정 또는 TRIPLE) →
 *     src/lib/autoTrade/runner.ts → 이 엔진. `.github/workflows/auto-trade.yml` 이 부른다.
 *   · 백테스트 카드(src/data/backtest.ts) 수치도 이 엔진 기준이다.
 *   · 이 파일의 규칙(비중·임계값·매도 기준)은 사용자 확정 사항이므로 리뷰·버그 수정 외에는 바꾸지 않는다.
 *
 * ■ `src/engine/allIn.ts` 는 다른 엔진이다 — 실험·배치 전용(STRATEGY=ALLIN).
 *   앱을 구동하지 않고, 기본 자동매매도 이 파일을 쓰지 않는다. 경계 설명은 allIn.ts 머리말 참고.
 *
 * 원본: 사용자의 Python `GuruPickTripleEngine` (2026-12-12 최종 사양,
 * attachments/2026-12-12/Pasted text-ddc0d34bbe7545b3b41c3380ba56658c.txt).
 *
 * 원본의 규칙·계산식·판정 순서를 그대로 옮겼다.
 * 앱에 맞춘 차이(문서화):
 *  · 통화/자본 기본값은 USD($100,000). 최소 주문 금액은 `minOrderNotional`(기본 $10).
 *  · Python 이벤트의 한국어 문장 대신 `reasonCode` + 숫자 파라미터를 돌려주고,
 *    화면(i18n)이 영어/한국어 문장으로 만든다.
 *  · 수수료 출금 로그는 문자열 대신 `FundingLine[]` 구조로 돌려준다.
 *  · 포지션에 UI 키용 `id` 를 더했다(계산에는 쓰지 않는다).
 */

export type AssetClass = 'EQUITY' | 'CRYPTO_BTC' | 'GOLD' | 'CASH_MMF';
/** 마지막 `FOREVER_TECH` 는 2026-12-13 폐지된 영구 보유 트랙 — 저장된 옛 포지션 표시용으로만 남긴다. */
export type Track =
  | 'LONG_400X'
  | 'CRASH_BOUNCE'
  | 'PANDEMIC_VACCINE'
  | 'DEFENSE_PARKING'
  | 'FOREVER_TECH'
  // 2026-12-14 추가 — '13F 클론 + 방어·급락' 모드의 보유(엔진은 src/engine/thirteenF.ts 가 맡는다).
  | 'TF_CLONE'
  | 'TF_DIP'
  // 2026-12-17 추가 — 구루별 전략 모드의 보유(엔진은 src/engine/guruClone.ts 가 맡는다).
  | 'GURU_CLONE'
  | 'GURU_DEFENSE';
export type ExperimentalTrack = 'EARLY_BREAKOUT_STAGED';
export type EventTrack = Track | ExperimentalTrack | 'UNIVERSE_AND_SECTOR_REFRESH' | 'HWM_SETTLEMENT';
export type BtcCycleAction = 'HOLD' | 'SELL_EXIT' | 'STRICT_NO_HOLD';

// ---------------------------------------------------------------------------
// 실행 계층 공통 — 미세 변동 주문 가드 (2026-12-13)
// ---------------------------------------------------------------------------
/**
 * 수수료 누수를 막는 주문 하한 — 엔진의 판단 규칙(비중·임계값·백테스트 수치)은 건드리지 않고,
 * **주문을 실제로 내는 순간에만** 적용한다.
 *
 * · MIN_ORDER_USD — 이 금액 미만 주문은 수수료·최소 단위 문제로 기대 이익이 없다.
 * · DRIFT_THRESHOLD — 포트폴리오의 2% 미만을 움직이는 매수는 "미세 변동"으로 보고 건너뛴다
 *   (같은 종목을 조금씩 계속 더 사고팔면 수수료만 쌓인다).
 * · 두 기준 모두 매수(BUY)에 적용하고, 매도(SELL)는 금액 하한만 본다 — 리스크를 줄이는
 *   청산을 크기 때문에 미루면 손실이 커지므로 비중 2% 기준으로 막지 않는다.
 *
 * 실제 적용: `src/lib/autoTrade/runner.ts` 의 planOrders(), 앱의 증권사 전송(mirrorToBroker).
 */
export const MIN_ORDER_USD = 50;
export const DRIFT_THRESHOLD = 0.02;

/** 매수 주문이 포트폴리오 대비 2% 미만인가(미세 변동). navUsd 가 0 이하면 검사하지 않는다. */
export function isDriftOrder(notional: number, navUsd: number): boolean {
  if (!(navUsd > 0)) return false;
  if (!(notional > 0)) return true;
  return notional < DRIFT_THRESHOLD * navUsd;
}

export interface RawMarketRecord {
  ticker: string;
  assetClass: AssetClass;
  sector: string;
  marketCap: number;
  avgDailyDollarVol: number;
  relStrength1m: number;
  relStrength3m: number;
  relStrength6m: number;
  relStrength12m: number;
  revenueGrowthYoy: number;
  earningsGrowthYoy: number;
  cashRunwayYears: number;
  coreMoatIntact: boolean;
  isStructurallyBroken: boolean;
  isCoreAnchor: boolean;
}

export interface UniverseCandidate {
  ticker: string;
  assetClass: AssetClass;
  sector: string;
  marketCap: number;
  avgDailyDollarVol: number;
  growthMomentumScore: number;
  qualityScore: number;
  cashRunwayYears: number;
  coreMoatIntact: boolean;
  isStructurallyBroken: boolean;
  isCoreAnchor: boolean;
  sectorBonus: number;
}

export interface MarketSnapshot {
  ticker: string;
  assetClass: AssetClass;
  sector: string;
  price: number;
  prevHigh: number;
  recentLow: number;
  ma20: number;
  rsi14: number;
  peakPrice1y: number;
  fairValue: number;
  qualityScore: number;
  cashRunwayYears: number;
  coreMoatIntact: boolean;
  isStructurallyBroken: boolean;
  yearsSinceLastPandemic: number;
  narrativeHypeSpike: boolean;
  marketOverheat: boolean;
  // 버핏식 매도 판정용 — 라이브 스캔은 Yahoo 일봉에서 채운다(없으면 버핏 규칙은 작동하지 않는다).
  /** 200일 단순이동평균. */
  ma200?: number;
  /** 최근 12개월 수익률(-0.2 = -20%). */
  return12m?: number;
  // StagedBreakoutScaler 입력(라이브/테스트에서 채운다. 없으면 보수적 기본값)
  prevLow?: number;
  relStrength1m?: number;
  relStrength3m?: number;
  relStrength6m?: number;
  volumeRatio20d?: number;
  closeRangePos?: number;
  retestHeld?: boolean;
}

export interface Position {
  id: string;
  track: Track;
  ticker: string;
  assetClass: AssetClass;
  sector: string;
  shares: number;
  entryPrice: number;
  stopLow: number;
  trancheStep: number;
  /** 영구 보유(FOREVER_TECH, 폐지) 씨앗을 심은 해 — 저장된 옛 포지션에만 남아 있다. */
  openedYear?: number;
  /** 버핏 고평가 절반 익절을 이미 했는가 — 포지션당 한 번만 한다. */
  trimmed?: boolean;
  /** 진입 시각(ISO). 버핏 해자 붕괴 청산의 '1년 이상 보유' 판정에 쓴다. */
  openedAt?: string;
}

// ---------------------------------------------------------------------------
// 포지션 합산 — 같은 (종목, 트랙) 은 한 줄로 (2026-12-14)
//
// '모의 매수 · $1,000' 을 누를 때마다 같은 종목 행이 새로 생겨 홈 화면에
// NVDA $16,252 + NVDA $1,000 × 6 처럼 중복 표시되던 문제를 없앤다.
//   · 새 매수는 기존 포지션에 주식을 더하고 평단을 가중평균한다.
//   · 저장된 옛 중복 행은 불러올 때 한 줄로 접는다.
// ---------------------------------------------------------------------------

export type PositionKey = `${string}::${Track}`;

function earlierIso(a?: string, b?: string): string | undefined {
  const ta = a ? Date.parse(a) : NaN;
  const tb = b ? Date.parse(b) : NaN;
  if (Number.isFinite(ta) && Number.isFinite(tb)) return ta <= tb ? a : b;
  return a ?? b;
}

function earlierYear(a?: number, b?: number): number | undefined {
  if (Number.isFinite(a) && Number.isFinite(b)) return Math.min(a as number, b as number);
  return Number.isFinite(a) ? a : Number.isFinite(b) ? b : undefined;
}

/** 두 포지션을 하나로 — 주식 수는 합, 평단은 (원가 합 / 주식 수) 가중평균. */
export function mergePositionPair(base: Position, add: Position): Position {
  const baseShares = Number(base.shares) || 0;
  const addShares = Number(add.shares) || 0;
  const baseCost = baseShares * (Number(base.entryPrice) || 0);
  const addCost = addShares * (Number(add.entryPrice) || 0);
  const shares = baseShares + addShares;
  return {
    ...base,
    shares,
    entryPrice: shares > 0 ? (baseCost + addCost) / shares : base.entryPrice,
    // 손절선·추가매수 간격은 더 넓은 쪽을 남긴다(이미 잡아 둔 여유를 좁히지 않는다).
    stopLow: Math.max(Number(base.stopLow) || 0, Number(add.stopLow) || 0),
    trancheStep: Math.max(Number(base.trancheStep) || 1, Number(add.trancheStep) || 1),
    // 한 번이라도 절반 익절했으면 합친 포지션도 그 상태를 유지한다.
    trimmed: base.trimmed || add.trimmed ? true : undefined,
    openedAt: earlierIso(base.openedAt, add.openedAt),
    openedYear: earlierYear(base.openedYear, add.openedYear),
  };
}

/** 같은 (ticker, track) 포지션을 한 줄로 접는다. 순서·첫 id 는 그대로 둔다. */
export function mergeDuplicatePositions(positions: Position[]): Position[] {
  const out: Position[] = [];
  const indexByKey = new Map<PositionKey, number>();
  for (const p of positions) {
    if (!p || !p.ticker || !p.track) continue;
    const key: PositionKey = `${p.ticker}::${p.track}`;
    const at = indexByKey.get(key);
    if (at === undefined) {
      indexByKey.set(key, out.length);
      out.push({ ...p });
      continue;
    }
    // 같은 키는 앞 줄에 합쳐 원가·평단을 다시 계산한다.
    out[at] = mergePositionPair(out[at], p);
  }
  return out;
}

export interface PaperBuyInput {
  ticker: string;
  track: Track;
  assetClass: AssetClass;
  sector?: string;
  /** 실제로 빠져나간 현금(달러). 주식 수는 funded / price. */
  funded: number;
  price: number;
  id?: string;
  openedAt?: string;
}

/**
 * 모의 매수 한 건을 포지션 배열에 반영한다(순수 함수).
 * 같은 (ticker, track) 이 있으면 주식 수를 더하고 평단을 가중평균하고,
 * 없으면 새 포지션을 만든다.
 */
export function applyPaperBuy(positions: Position[], input: PaperBuyInput): Position[] {
  const price = Number(input.price);
  const funded = Number(input.funded);
  if (!(price > 0) || !(funded > 0)) return positions.map((p) => ({ ...p }));
  const shares = funded / price;
  const idx = positions.findIndex((p) => p.ticker === input.ticker && p.track === input.track);
  if (idx >= 0) {
    const existing = positions[idx];
    const oldShares = Number(existing.shares) || 0;
    const newShares = oldShares + shares;
    const next: Position = {
      ...existing,
      shares: newShares,
      entryPrice: newShares > 0 ? (oldShares * (Number(existing.entryPrice) || 0) + funded) / newShares : existing.entryPrice,
      openedAt: existing.openedAt ?? input.openedAt,
    };
    // 혹시 메모리에 옛 중복 줄이 남아 있으면 같은 키가 더 생기지 않게 함께 접는다.
    return mergeDuplicatePositions(positions.map((p, i) => (i === idx ? next : p)));
  }
  return [
    ...positions.map((p) => ({ ...p })),
    {
      id: input.id ?? nextPositionId(),
      track: input.track,
      ticker: input.ticker,
      assetClass: input.assetClass,
      sector: input.sector ?? 'GENERAL',
      shares,
      entryPrice: price,
      stopLow: 0,
      trancheStep: 1,
      openedAt: input.openedAt,
    },
  ];
}

export interface StrategyConfig {
  /**
   * 실행 정책 메타데이터(엔진 계산에는 쓰지 않는다).
   * SIGNAL_ONLY: 알림만 · PAPER_AUTO: 스캔 즉시 모의 집행 · BYO_CONFIRM: 증권사 확인 후 전송.
   */
  executionMode: 'SIGNAL_ONLY' | 'PAPER_AUTO' | 'BYO_CONFIRM';
  defaultLocale: 'en' | 'ko';
  currency: 'USD' | 'KRW';
  totalCapital: number;
  tradingDaysPerYear: number;
  cashMmfAnnualRate: number;
  performanceFeeRate: number;
  minMarketCap: number;
  minAvgDollarVol: number;
  minCashRunwayForUniverse: number;
  minMomentumToEnter: number;
  maxActiveUniverseSize: number;
  maxVaccinePoolSize: number;
  minVaccineCashRunwayYears: number;
  wRelStrength: number;
  wGrowth: number;
  wCashRunway: number;
  wScaleLiquidity: number;
  maxRsSpread: number;
  minRsSpread: number;
  maxGrowthRate: number;
  minGrowthRate: number;
  targetCashRunway: number;
  sectorW1m: number;
  sectorW3m: number;
  sectorW6m: number;
  sectorLeaderBonus: number;
  sectorRunnerUpBonus: number;
  sectorMinLeadMargin: number;
  long400xMaxAllocRatio: number;
  bounceMaxAllocRatio: number;
  pandemicMaxAllocRatio: number;
  preCycleStartYears: number;
  cycleEndYears: number;
  pandemicTranches: number[];
  pandemicTakeProfitPct: number;
  pandemicStopLossPct: number;
  longDiscountThreshold: number;
  longDeepDiscountThreshold: number;
  longTrancheRatio: number;
  longTakeProfitPct: number;
  goldMaxTapRatioForLong: number;
  crashDrawdownThreshold: number;
  /** 급락·백신 트랙 손절선 사용 여부(사용자 규칙). */
  stopLossEnabled: boolean;
  /** BTC 4년 주기 게이트 사용 여부(사용자 규칙). */
  btcCycleGateEnabled: boolean;
  minQualityForBounce: number;
  minCashRunwayYears: number;
  minBounceRsi: number;
  bounceTrancheRatio: number;
  bounceTakeProfitPct: number;
  bounceStopLossPct: number;
  withdrawalOrder: ('CASH_MMF' | 'GOLD')[];
  /** 앱 적응값 — Python 의 `funded >= 10_000`(원) 을 USD 계좌에 맞게 바꾼 값. */
  minOrderNotional: number;
  /**
   * 신기술 주도주 영구 보유 씨앗 비율 — 2026-12-13 사용자 결정으로 폐지(0).
   * 0 이면 `seedForeverTech` 가 아무 것도 사지 않는다. 옛 저장값 호환용 필드다.
   */
  foreverTechSeedRatio: number;
}

/** 원본 StrategyConfig 의 기본값. 자본만 계좌에 맞게 바꿔 쓴다. */
export function defaultStrategyConfig(totalCapital = 100_000): StrategyConfig {
  return {
    executionMode: 'SIGNAL_ONLY',
    defaultLocale: 'en',
    currency: 'USD',
    totalCapital,
    tradingDaysPerYear: 252,
    cashMmfAnnualRate: 0.035,
    performanceFeeRate: 0.15,
    minMarketCap: 500_000_000,
    minAvgDollarVol: 5_000_000,
    minCashRunwayForUniverse: 1.0,
    minMomentumToEnter: 65.0,
    maxActiveUniverseSize: 80,
    maxVaccinePoolSize: 20,
    minVaccineCashRunwayYears: 1.0,
    wRelStrength: 0.35,
    wGrowth: 0.35,
    wCashRunway: 0.15,
    wScaleLiquidity: 0.15,
    maxRsSpread: 0.5,
    minRsSpread: -0.3,
    maxGrowthRate: 0.6,
    minGrowthRate: -0.2,
    targetCashRunway: 3.0,
    sectorW1m: 0.25,
    sectorW3m: 0.45,
    sectorW6m: 0.3,
    sectorLeaderBonus: 10.0,
    sectorRunnerUpBonus: 5.0,
    sectorMinLeadMargin: 2.0,
    long400xMaxAllocRatio: 0.65,
    bounceMaxAllocRatio: 0.15,
    pandemicMaxAllocRatio: 0.15,
    preCycleStartYears: 11.0,
    cycleEndYears: 15.0,
    pandemicTranches: [0.3, 0.35, 0.35],
    pandemicTakeProfitPct: 7.0,
    pandemicStopLossPct: -0.18,
    longDiscountThreshold: 0.2,
    longDeepDiscountThreshold: 0.35,
    longTrancheRatio: 0.25,
    longTakeProfitPct: 4.0,
    goldMaxTapRatioForLong: 0.25,
    crashDrawdownThreshold: -0.5,
    stopLossEnabled: true,
    btcCycleGateEnabled: true,
    minQualityForBounce: 70.0,
    minCashRunwayYears: 1.5,
    minBounceRsi: 25.0,
    bounceTrancheRatio: 0.5,
    bounceTakeProfitPct: 0.25,
    bounceStopLossPct: -0.15,
    withdrawalOrder: ['CASH_MMF', 'GOLD'],
    minOrderNotional: 10,
    foreverTechSeedRatio: 0,
  };
}

// =============================================================================
// 1-1. 버핏식 매도 기준 — LONG_400X (2026-12-13 사용자 확정)
// =============================================================================
//
// "각 기술주들 파는 타이밍도 기준이 필요할듯 워랜버핏이 매도를 결정할때랑 비슷한 기준으로"
//  · ① +400%(5배) 전량 익절  — 기존 규칙 그대로(고평가가 아니라 가격 목표)
//  · ② 극단적 고평가 절반 익절 — 수익 2배 이상 & 주가가 200일선의 1.8배 이상. 포지션당 한 번.
//  · ③ 해자 붕괴 전량 청산 — 1년 이상 보유 & 원금 대비 -25% 이하 & 200일선의 0.85배 미만 &
//       최근 12개월 수익률 -15% 미만(실적·성장 스토리가 꺾인 추락주: HPQ·NOK·BB·PTON·ZM).
//
// 1970~2026 · 2015~2026 백테스트(scratch/run_buffett_pinned2.py)에서 2015~2026 최대낙폭이
// -33.39% → -27.38% 로 줄었다(S&P500 보유 -33.92%, 카드는 -33.7% 로 적는다).
// 같은 데이터의 수익률은 1970~2026 +23.11% / -51.11%, 2015~2026 +41.86% / -27.38%.
export const BUFFETT_EXIT_RULES = {
  /** 절반 익절: 평가액이 원금의 이 배수 이상. */
  halfTrimGainMultiple: 2.0,
  /** 절반 익절: 주가가 200일선의 이 배수 이상. */
  halfTrimMa200Multiple: 1.8,
  /** 해자 붕괴 청산: 이 일수 이상 보유. */
  moatHoldDays: 365,
  /** 해자 붕괴 청산: 평가액이 원금의 이 비율 이하. */
  moatLossFraction: 0.75,
  /** 해자 붕괴 청산: 주가가 200일선의 이 배수 미만. */
  moatMa200Multiple: 0.85,
  /** 해자 붕괴 청산: 최근 12개월 수익률이 이 값 미만. */
  moatReturn12mFloor: -0.15,
} as const;

/** 포지션 보유 일수 — `openedAt` 이 없으면 0(모르는 보유 기간으로 팔지 않는다). */
export function heldDaysOf(pos: Position, at?: Date): number {
  if (!pos.openedAt) return 0;
  const opened = new Date(pos.openedAt).getTime();
  if (!Number.isFinite(opened)) return 0;
  const nowMs = at ? at.getTime() : Date.now();
  return Math.max(0, (nowMs - opened) / 86_400_000);
}

// =============================================================================
// 2. 비트코인 4년 주기 정책
// =============================================================================
//
// 올빵 전략(src/engine/allIn.ts)과 같은 달력이다(사용자 확정 2026-12-13).
//  · 하락한 해 2014·2018·2022·2026·2030… 다음 해 1월에 매수 — 비트코인 자금은 20% 한도
//  · 4년 주기 마지막 해 2017·2021·2025·2029… 12월 20일 이후 전량 매도
//  · 하락한 해(2026 등)는 STRICT_NO_HOLD — 신규 진입·보유 금지
//
// `at`(날짜)을 주면 월 단위까지 본다. 안 주면 연 단위 라벨만 쓴다(예전 호출·요약 화면).
export const BTC_DOWN_YEARS = [2014, 2018, 2022, 2026, 2030, 2034];

/** 날짜 → 연·월·일. 'YYYY-MM-DD' 문자열도 받는다. */
function ymd(at: Date | string): { year: number; month: number; day: number } {
  if (typeof at === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(at);
    if (m) return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
    const d = new Date(at);
    return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
  }
  return { year: at.getFullYear(), month: at.getMonth() + 1, day: at.getDate() };
}

export class BitcoinCyclePolicy {
  explicitYearActions: Record<number, BtcCycleAction> = {
    2023: 'HOLD',
    2024: 'HOLD',
    2025: 'SELL_EXIT',
    2026: 'STRICT_NO_HOLD',
  };
  btcTickers = ['BTC', 'BTC-USD', 'BTC/KRW', 'IBIT'];
  /** 주기 마지막 해 매도 개시일 — 12월 20일 이후. */
  sellMonth = 12;
  sellDay = 20;
  /** 비트코인 슬리브 최대 비중(자금의 20%). */
  maxAllocRatio = 0.2;

  isBtc(ticker: string, assetClass = ''): boolean {
    return this.btcTickers.includes(ticker.toUpperCase()) || assetClass.toUpperCase() === 'CRYPTO_BTC';
  }

  /** 하락한 해 — 다음 해 1월이 매수 창. */
  isDownYear(year: number): boolean {
    if (BTC_DOWN_YEARS.includes(year)) return true;
    return (((year - 2018) % 4) + 4) % 4 === 0;
  }

  /** 4년 주기 마지막 해 — 12월 20일 이후 매도. */
  isCycleEndYear(year: number): boolean {
    return this.isDownYear(year + 1);
  }

  /** 매수 창: 하락한 해 다음 해 1월. */
  isBuyMonth(year: number, month: number): boolean {
    return month === 1 && this.isDownYear(year - 1);
  }

  /** 12월 20일 이후인가. */
  inSellWindow(at: Date | string): boolean {
    const d = ymd(at);
    return d.month > this.sellMonth || (d.month === this.sellMonth && d.day >= this.sellDay);
  }

  getActionForYear(year: number): BtcCycleAction {
    const explicit = this.explicitYearActions[year];
    if (explicit) return explicit;
    if (this.isCycleEndYear(year)) return 'SELL_EXIT';
    if (this.isDownYear(year)) return 'STRICT_NO_HOLD';
    return 'HOLD';
  }

  /** 오늘 날짜 기준 실효 행동 — 12월 20일 전 주기 마지막 해는 아직 '보유'다. */
  getActionForDate(at: Date | string): BtcCycleAction {
    const year = ymd(at).year;
    const action = this.getActionForYear(year);
    if (action === 'SELL_EXIT' && !this.inSellWindow(at)) return 'HOLD';
    return action;
  }

  /** 신규 진입 — HOLD 해의 매수 창(하락한 해 다음 해 1월)에만. 날짜가 없으면 연 단위. */
  allowsEntry(year: number, ticker: string, assetClass = '', at?: Date | string): boolean {
    if (!this.isBtc(ticker, assetClass)) return true;
    if (this.getActionForYear(year) !== 'HOLD') return false;
    if (at === undefined) return true;
    const d = ymd(at);
    return this.isBuyMonth(d.year, d.month);
  }

  /** 강제 청산 — 하락한 해는 즉시, 주기 마지막 해는 12월 20일 이후에만. */
  requiresForcedExit(
    year: number,
    ticker: string,
    assetClass = '',
    at?: Date | string,
  ): { action: BtcCycleAction } | null {
    if (!this.isBtc(ticker, assetClass)) return null;
    const action = this.getActionForYear(year);
    if (action === 'STRICT_NO_HOLD') return { action };
    if (action === 'SELL_EXIT') {
      if (at !== undefined && !this.inSellWindow(at)) return null;
      return { action };
    }
    return null;
  }

  /** 4년 주기 전체 — UI 배지용. */
  cycleRow(year: number) {
    return [0, 1, 2, 3].map((offset) => {
      const y = year + offset;
      return { year: y, action: this.getActionForYear(y) };
    });
  }
}

// =============================================================================
// 2-1. 신기술 주도주 영구 보유 — 폐지(2026-12-13)
// =============================================================================
//
// 사용자 결정(2026-12-13): "평생 안파는거를 빼자". 25% 영구 보유 씨앗은 더 심지 않고
// (`foreverTechSeedRatio = 0`), 저장된 옛 FOREVER_TECH 포지션만 팔지 않은 채 화면에 남긴다.
// 새 자금은 버핏식 매도 규칙이 붙은 LONG_400X 로만 들어간다.

/** 신기술 섹터 — 폐지된 영구 보유 규칙이 쓰던 섹터 목록(고르기 함수만 남겨 둠). */
export const EMERGING_TECH_SECTORS = [
  'AI_SOFTWARE',
  'SEMICONDUCTOR',
  'ROBOTICS',
  'BCI',
  'GENETICS_BIO',
  'SMR_FOUNDRY_POWER',
];

export interface ForeverTechSeedInput {
  year: number;
  /** 그 해 이익(연초 NAV 대비). 0 이하면 심지 않는다. */
  annualProfit: number;
  /** 올해 이미 심었는가(저장된 씨앗 연도). */
  alreadyThisYear: boolean;
  leaderTicker: string | null;
  leaderSector?: string;
}

/** 후보 중 신기술 섹터의 모멘텀 1위. 없으면 null — 씨앗 심기는 폐지됐고 선택 로직만 남아 있다. */
export function pickForeverTechLeader(
  candidates: {
    ticker: string;
    sector: string;
    growthMomentumScore: number;
    qualityScore: number;
    isStructurallyBroken?: boolean;
  }[],
): { ticker: string; sector: string } | null {
  const pool = candidates.filter((c) => EMERGING_TECH_SECTORS.includes(c.sector) && !c.isStructurallyBroken);
  if (!pool.length) return null;
  const best = [...pool].sort(
    (a, b) => b.growthMomentumScore - a.growthMomentumScore || b.qualityScore - a.qualityScore,
  )[0];
  return { ticker: best.ticker, sector: best.sector };
}

// =============================================================================
// 3. 실제 RS 기반 동적 섹터 리더
// =============================================================================
export interface SectorLeadership {
  currentLeader: string | null;
  runnerUp: string | null;
  switched: boolean;
  sectorScores: Record<string, number>;
}

export class DynamicSectorLeaderTracker {
  currentLeader: string | null = null;
  runnerUp: string | null = null;
  sectorScores: Record<string, number> = {};

  constructor(private cfg: StrategyConfig) {}

  updateFromRecords(records: RawMarketRecord[]): SectorLeadership {
    const buckets: Record<string, number[]> = {};
    const span = Math.max(1e-9, this.cfg.maxRsSpread - this.cfg.minRsSpread);

    for (const r of records) {
      if (r.assetClass === 'CASH_MMF' || r.assetClass === 'GOLD') continue;
      if (r.isStructurallyBroken) continue;
      if (!r.sector || r.sector === 'VACCINE_BIO') continue;
      const blendedRs =
        this.cfg.sectorW1m * r.relStrength1m +
        this.cfg.sectorW3m * r.relStrength3m +
        this.cfg.sectorW6m * r.relStrength6m;
      const norm = clamp((blendedRs - this.cfg.minRsSpread) / span, 0, 1) * 100;
      (buckets[r.sector] ??= []).push(norm);
    }

    const scores: Record<string, number> = {};
    for (const [sec, vals] of Object.entries(buckets)) {
      if (vals.length) scores[sec] = round2(vals.reduce((a, b) => a + b, 0) / vals.length);
    }
    this.sectorScores = scores;

    const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
    let switched = false;

    if (ranked.length) {
      const [topSec, topSc] = ranked[0];
      if (this.currentLeader === null || !(this.currentLeader in scores)) {
        this.currentLeader = topSec;
        switched = true;
      } else {
        const prevSc = scores[this.currentLeader] ?? 0;
        if (topSec !== this.currentLeader && topSc >= prevSc + this.cfg.sectorMinLeadMargin) {
          this.currentLeader = topSec;
          switched = true;
        }
      }
      this.runnerUp =
        ranked.length > 1 && ranked[1][0] !== this.currentLeader
          ? ranked[1][0]
          : ranked.length > 1
            ? ranked[0][0]
            : null;
    } else {
      this.currentLeader = null;
      this.runnerUp = null;
    }

    return {
      currentLeader: this.currentLeader,
      runnerUp: this.runnerUp,
      switched,
      sectorScores: scores,
    };
  }

  bonusForSector(sector: string): number {
    if (this.currentLeader && sector === this.currentLeader) return this.cfg.sectorLeaderBonus;
    if (this.runnerUp && sector === this.runnerUp) return this.cfg.sectorRunnerUpBonus;
    return 0;
  }
}

// =============================================================================
// 3-B. StagedBreakoutScaler — 35% / 35% / 30% 분할 돌파 + 추세 추가
// =============================================================================
export interface StagedPositionState {
  ticker: string;
  sector: string;
  stage: number;
  avgEntryPrice: number;
  lastAddPrice: number;
  invalidStopPrice: number;
  maxBudget: number;
  allocatedAmount: number;
}

export interface TrendCheckInput {
  price: number;
  prevLow: number;
  ma20: number;
  prevHigh: number;
  volumeRatio20d: number;
  rsAccel: number;
  isLeaderOrRunnerUp: boolean;
  isStructurallyBroken: boolean;
}

/**
 * 초기 돌파에서 35%만 정찰 진입하고, 추세가 유지되면 35%·30%를 더한다.
 * `invalidStopPrice` 아래로 내려가거나 구조적 붕괴면 전량 청산한다.
 */
export class StagedBreakoutScaler {
  static readonly STAGE_WEIGHTS: readonly [number, number, number] = [0.35, 0.35, 0.3];

  constructor(public minOrderAmount = 100) {}

  initialScoutEntry(
    ticker: string,
    sector: string,
    price: number,
    stopPrice: number,
    maxBudget: number,
    breakoutPassed: boolean,
  ): [StagedPositionState | null, EngineEvent | null] {
    if (!breakoutPassed || price <= 0 || maxBudget <= 0) return [null, null];
    const firstAmt = round2(maxBudget * StagedBreakoutScaler.STAGE_WEIGHTS[0]);
    if (firstAmt < this.minOrderAmount) return [null, null];

    const state: StagedPositionState = {
      ticker,
      sector,
      stage: 1,
      avgEntryPrice: price,
      lastAddPrice: price,
      invalidStopPrice: stopPrice,
      maxBudget,
      allocatedAmount: firstAmt,
    };
    const event: EngineEvent = {
      track: 'EARLY_BREAKOUT_STAGED',
      ticker,
      sector,
      action: 'STAGE_1_SCOUT_BUY',
      stage: 1,
      amount: firstAmt,
      invalidStopPrice: stopPrice,
    };
    return [state, event];
  }

  evaluateNextTranche(state: StagedPositionState, trend: TrendCheckInput): EngineEvent | null {
    if (trend.isStructurallyBroken || trend.price <= state.invalidStopPrice) {
      return {
        track: 'EARLY_BREAKOUT_STAGED',
        ticker: state.ticker,
        sector: state.sector,
        action: 'INVALIDATED_EXIT',
        stage: state.stage,
        reason: 'STRUCTURAL_BREAK_OR_STOP_BROKEN',
      };
    }

    if (state.stage === 1) {
      const trendIntactS2 =
        trend.price >= trend.ma20 &&
        trend.price >= trend.prevLow &&
        trend.rsAccel > 0.02 &&
        trend.volumeRatio20d >= 1.3;
      if (trendIntactS2) {
        const targetCum =
          state.maxBudget * (StagedBreakoutScaler.STAGE_WEIGHTS[0] + StagedBreakoutScaler.STAGE_WEIGHTS[1]);
        const addAmt = round2(Math.max(0, targetCum - state.allocatedAmount));
        if (addAmt >= this.minOrderAmount) {
          const prevShares = state.allocatedAmount / state.avgEntryPrice;
          const addedShares = addAmt / trend.price;
          const totalShares = prevShares + addedShares;
          state.allocatedAmount = round2(state.allocatedAmount + addAmt);
          state.avgEntryPrice = round4(state.allocatedAmount / totalShares);
          state.lastAddPrice = trend.price;
          state.invalidStopPrice = round4(Math.max(state.invalidStopPrice, trend.ma20 * 0.98));
          state.stage = 2;
          return {
            track: 'EARLY_BREAKOUT_STAGED',
            ticker: state.ticker,
            sector: state.sector,
            action: 'STAGE_2_TREND_ADD',
            stage: 2,
            amount: addAmt,
            newAvgPrice: state.avgEntryPrice,
            invalidStopPrice: state.invalidStopPrice,
          };
        }
      }
    } else if (state.stage === 2) {
      const trendIntactS3 =
        trend.price >= trend.ma20 &&
        trend.price >= state.lastAddPrice * 0.98 &&
        (trend.price > trend.prevHigh || trend.isLeaderOrRunnerUp);
      if (trendIntactS3) {
        const addAmt = round2(Math.max(0, state.maxBudget - state.allocatedAmount));
        if (addAmt >= this.minOrderAmount) {
          const prevShares = state.allocatedAmount / state.avgEntryPrice;
          const addedShares = addAmt / trend.price;
          const totalShares = prevShares + addedShares;
          state.allocatedAmount = round2(state.allocatedAmount + addAmt);
          state.avgEntryPrice = round4(state.allocatedAmount / totalShares);
          state.lastAddPrice = trend.price;
          state.invalidStopPrice = round4(Math.max(state.invalidStopPrice, trend.ma20 * 0.99));
          state.stage = 3;
          return {
            track: 'EARLY_BREAKOUT_STAGED',
            ticker: state.ticker,
            sector: state.sector,
            action: 'STAGE_3_FULL_ALLOCATION',
            stage: 3,
            amount: addAmt,
            newAvgPrice: state.avgEntryPrice,
            invalidStopPrice: state.invalidStopPrice,
          };
        }
      }
    }
    return null;
  }
}

// =============================================================================
// 4. 주도주 스코어링 / 백신 풀 / 동적 유니버스
// =============================================================================
export class LeadStockScorer {
  constructor(
    private cfg: StrategyConfig,
    private sectorTracker: DynamicSectorLeaderTracker,
  ) {}

  passesHardGate(rec: RawMarketRecord): boolean {
    if (rec.isStructurallyBroken) return false;
    if (rec.isCoreAnchor) return true;
    return (
      rec.marketCap >= this.cfg.minMarketCap &&
      rec.avgDailyDollarVol >= this.cfg.minAvgDollarVol &&
      rec.cashRunwayYears >= this.cfg.minCashRunwayForUniverse
    );
  }

  calcRelativeStrengthScore(rec: RawMarketRecord): number {
    const blendedRs =
      0.45 * rec.relStrength3m + 0.35 * rec.relStrength6m + 0.2 * rec.relStrength12m;
    return normalizeLinear(blendedRs, this.cfg.minRsSpread, this.cfg.maxRsSpread);
  }

  calcGrowthScore(rec: RawMarketRecord): number {
    const blendedGrowth = 0.55 * rec.revenueGrowthYoy + 0.45 * rec.earningsGrowthYoy;
    return normalizeLinear(blendedGrowth, this.cfg.minGrowthRate, this.cfg.maxGrowthRate);
  }

  calcCashRunwayScore(rec: RawMarketRecord): number {
    return normalizeLinear(rec.cashRunwayYears, 0, this.cfg.targetCashRunway);
  }

  calcScaleLiquidityScore(rec: RawMarketRecord): number {
    const mcapNorm = normalizeLinear(
      Math.log10(Math.max(rec.marketCap, 1)),
      Math.log10(Math.max(this.cfg.minMarketCap, 1)),
      Math.log10(Math.max(this.cfg.minMarketCap * 100, 10)),
    );
    const liqNorm = normalizeLinear(
      Math.log10(Math.max(rec.avgDailyDollarVol, 1)),
      Math.log10(Math.max(this.cfg.minAvgDollarVol, 1)),
      Math.log10(Math.max(this.cfg.minAvgDollarVol * 50, 10)),
    );
    return 0.5 * mcapNorm + 0.5 * liqNorm;
  }

  scoreRecord(rec: RawMarketRecord): UniverseCandidate | null {
    if (!this.passesHardGate(rec)) return null;

    const rsScore = this.calcRelativeStrengthScore(rec);
    const growthScore = this.calcGrowthScore(rec);
    const runwayScore = this.calcCashRunwayScore(rec);
    const scaleScore = this.calcScaleLiquidityScore(rec);
    const sectorBonus = this.sectorTracker.bonusForSector(rec.sector);

    const momentumScore =
      this.cfg.wRelStrength * rsScore +
      this.cfg.wGrowth * growthScore +
      this.cfg.wCashRunway * runwayScore +
      this.cfg.wScaleLiquidity * scaleScore +
      sectorBonus;

    const moatBonus = rec.coreMoatIntact ? 12 : -15;
    const qualityScore = clamp(
      0.45 * growthScore + 0.35 * runwayScore + 0.2 * scaleScore + moatBonus,
      0,
      100,
    );

    return {
      ticker: rec.ticker,
      assetClass: rec.assetClass,
      sector: rec.sector,
      marketCap: rec.marketCap,
      avgDailyDollarVol: rec.avgDailyDollarVol,
      growthMomentumScore: round2(momentumScore),
      qualityScore: round2(qualityScore),
      cashRunwayYears: rec.cashRunwayYears,
      coreMoatIntact: rec.coreMoatIntact,
      isStructurallyBroken: rec.isStructurallyBroken,
      isCoreAnchor: rec.isCoreAnchor,
      sectorBonus,
    };
  }

  selectTopCandidates(records: RawMarketRecord[]): UniverseCandidate[] {
    const scored: UniverseCandidate[] = [];
    for (const rec of records) {
      const cand = this.scoreRecord(rec);
      if (!cand) continue;
      if (cand.isCoreAnchor || cand.growthMomentumScore >= this.cfg.minMomentumToEnter) {
        scored.push(cand);
      }
    }
    scored.sort(
      (a, b) =>
        Number(b.isCoreAnchor) - Number(a.isCoreAnchor) ||
        b.growthMomentumScore - a.growthMomentumScore ||
        b.qualityScore - a.qualityScore,
    );
    return scored.slice(0, this.cfg.maxActiveUniverseSize);
  }
}

export class VaccineBioPoolManager {
  vaccineTickers = new Set<string>();
  constructor(private cfg: StrategyConfig) {}

  refreshVaccinePool(records: RawMarketRecord[]) {
    const eligible = records.filter(
      (r) =>
        r.sector === 'VACCINE_BIO' &&
        !r.isStructurallyBroken &&
        (r.isCoreAnchor || r.cashRunwayYears >= this.cfg.minVaccineCashRunwayYears),
    );
    eligible.sort(
      (a, b) =>
        Number(b.isCoreAnchor) - Number(a.isCoreAnchor) ||
        Number(b.coreMoatIntact) - Number(a.coreMoatIntact) ||
        b.cashRunwayYears - a.cashRunwayYears ||
        b.relStrength6m - a.relStrength6m,
    );
    const selected = eligible.slice(0, this.cfg.maxVaccinePoolSize);
    const nextSet = new Set(selected.map((r) => r.ticker));
    const added = [...nextSet].filter((t) => !this.vaccineTickers.has(t)).sort();
    const removed = [...this.vaccineTickers].filter((t) => !nextSet.has(t)).sort();
    this.vaccineTickers = nextSet;
    return { vaccinePoolCount: this.vaccineTickers.size, vaccineAdded: added, vaccineRemoved: removed };
  }
}

export class DynamicUniverseManager {
  activeTickers = new Set<string>();
  constructor(private cfg: StrategyConfig) {}

  refreshWithVaccinePool(
    generalCandidates: UniverseCandidate[],
    allRawRecords: RawMarketRecord[],
    vaccineMgr: VaccineBioPoolManager,
  ) {
    const vaxDiff = vaccineMgr.refreshVaccinePool(allRawRecords);
    const nonVax = generalCandidates
      .filter((c) => !vaccineMgr.vaccineTickers.has(c.ticker) && !c.isStructurallyBroken)
      .sort(
        (a, b) =>
          Number(b.isCoreAnchor) - Number(a.isCoreAnchor) ||
          b.growthMomentumScore - a.growthMomentumScore ||
          b.qualityScore - a.qualityScore,
      );
    const prevActive = new Set(this.activeTickers);
    const protectedSet = new Set(vaccineMgr.vaccineTickers);
    const generalSlots = Math.max(0, this.cfg.maxActiveUniverseSize - protectedSet.size);
    const selectedGeneral = new Set(nonVax.slice(0, generalSlots).map((c) => c.ticker));
    const mergedActive = new Set([...selectedGeneral, ...protectedSet]);
    this.activeTickers = mergedActive;

    return {
      activeCount: this.activeTickers.size,
      added: [...mergedActive].filter((t) => !prevActive.has(t)).sort(),
      removed: [...prevActive].filter((t) => !mergedActive.has(t)).sort(),
      ...vaxDiff,
    };
  }
}

// =============================================================================
// 5. 고워터마크(HWM) 분기 성과보수
// =============================================================================
export interface HwmRecord {
  quarter: string;
  navBeforeFee: number;
  hwmBefore: number;
  excessProfit: number;
  feeCharged: number;
  hwmAfter: number;
  status: 'WAIVED_BELOW_HWM' | 'SETTLED_NEW_HWM';
}

export class QuarterlyHwmSettlement {
  highWaterMark: number;
  cumulativeFeesPaid = 0;
  settlementHistory: HwmRecord[] = [];
  constructor(initialHwm: number, public feeRate = 0.15) {
    this.highWaterMark = initialHwm;
  }

  settleQuarter(
    quarterLabel: string,
    currentNav: number,
    withdrawFeeFn: (amount: number) => number,
  ): HwmRecord {
    if (currentNav <= this.highWaterMark) {
      const record: HwmRecord = {
        quarter: quarterLabel,
        navBeforeFee: round2(currentNav),
        hwmBefore: round2(this.highWaterMark),
        excessProfit: 0,
        feeCharged: 0,
        hwmAfter: round2(this.highWaterMark),
        status: 'WAIVED_BELOW_HWM',
      };
      this.settlementHistory.push(record);
      return record;
    }

    const excessProfit = currentNav - this.highWaterMark;
    const rawFee = excessProfit * this.feeRate;
    const actualPaid = withdrawFeeFn(rawFee);

    this.highWaterMark = currentNav;
    this.cumulativeFeesPaid += actualPaid;

    const record: HwmRecord = {
      quarter: quarterLabel,
      navBeforeFee: round2(currentNav),
      hwmBefore: round2(currentNav - excessProfit),
      excessProfit: round2(excessProfit),
      feeCharged: round2(actualPaid),
      hwmAfter: round2(this.highWaterMark),
      status: 'SETTLED_NEW_HWM',
    };
    this.settlementHistory.push(record);
    return record;
  }
}

// =============================================================================
// 6. 통합 엔진
// =============================================================================
export type FundingAsset = 'CASH' | 'CASH_MMF' | 'GOLD';
export interface FundingLine {
  asset: FundingAsset;
  ticker: string;
  amount: number;
}

export type ReasonCode =
  | 'CASH_DRAW'
  | 'VACCINE_TRACK_SEPARATE'
  | 'STRUCTURALLY_BROKEN'
  | 'MOAT_BROKEN'
  | 'RUNWAY_LOW'
  | 'QUALITY_LOW'
  | 'DRAWDOWN_NOT_MET'
  | 'LOW_BREACHED'
  | 'NO_REBOUND'
  | 'BOUNCE_PASS'
  | 'BTC_SELL_EXIT'
  | 'BTC_STRICT_NO_HOLD'
  | 'TAKE_PROFIT_400X'
  | 'BUFFETT_HALF_TRIM'
  | 'BUFFETT_MOAT_EXIT'
  | 'BOUNCE_TAKE_PROFIT'
  | 'BOUNCE_STOP_LOSS'
  | 'VACCINE_8X'
  | 'VACCINE_STOP_LOSS'
  | 'STRUCTURAL_EXIT';

export interface EngineEvent {
  track: EventTrack;
  ticker: string;
  action: string;
  amount?: number;
  shares?: number;
  price?: number;
  pnlPct?: number;
  step?: number;
  reasonCode?: ReasonCode;
  reasonParams?: Record<string, number | string>;
  funding?: FundingLine[];
  quarter?: string;
  status?: HwmRecord['status'];
  [key: string]: unknown;
}

export interface PortfolioSummary {
  cash: number;
  totalNav: number;
  highWaterMark: number;
  cumulativeFeesPaid: number;
  vaccinePool: string[];
}

export interface StepResult {
  year: number;
  quarter: string | null;
  btcCycleRule: BtcCycleAction;
  sectorLeadership: { currentLeader: string | null; runnerUp: string | null; scores: Record<string, number> };
  portfolioSummary: PortfolioSummary;
  events: EngineEvent[];
  hwmSettlement: HwmRecord | null;
}

let positionSeq = 0;
const nextPositionId = () => `pos_${Date.now().toString(36)}_${(positionSeq++).toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

export class GuruPickTripleEngine {
  cash: number;
  positions: Position[] = [];
  btcPolicy = new BitcoinCyclePolicy();
  sectorTracker: DynamicSectorLeaderTracker;
  scorer: LeadStockScorer;
  vaccineMgr: VaccineBioPoolManager;
  universeMgr: DynamicUniverseManager;
  hwmEngine: QuarterlyHwmSettlement;

  constructor(public cfg: StrategyConfig) {
    this.cash = cfg.totalCapital;
    this.sectorTracker = new DynamicSectorLeaderTracker(cfg);
    this.scorer = new LeadStockScorer(cfg, this.sectorTracker);
    this.vaccineMgr = new VaccineBioPoolManager(cfg);
    this.universeMgr = new DynamicUniverseManager(cfg);
    this.hwmEngine = new QuarterlyHwmSettlement(cfg.totalCapital, cfg.performanceFeeRate);
  }

  /** 저장된 종이계좌 상태로 엔진을 복원한다. */
  static fromState(cfg: StrategyConfig, cash: number, positions: Position[]): GuruPickTripleEngine {
    const engine = new GuruPickTripleEngine(cfg);
    engine.cash = cash;
    engine.positions = positions.map((p) => ({ ...p }));
    return engine;
  }

  clone(): GuruPickTripleEngine {
    const engine = GuruPickTripleEngine.fromState(this.cfg, this.cash, this.positions);
    engine.hwmEngine = new QuarterlyHwmSettlement(this.hwmEngine.highWaterMark, this.hwmEngine.feeRate);
    engine.hwmEngine.cumulativeFeesPaid = this.hwmEngine.cumulativeFeesPaid;
    engine.hwmEngine.settlementHistory = this.hwmEngine.settlementHistory.map((r) => ({ ...r }));
    engine.vaccineMgr.vaccineTickers = new Set(this.vaccineMgr.vaccineTickers);
    engine.universeMgr.activeTickers = new Set(this.universeMgr.activeTickers);
    engine.sectorTracker.currentLeader = this.sectorTracker.currentLeader;
    engine.sectorTracker.runnerUp = this.sectorTracker.runnerUp;
    engine.sectorTracker.sectorScores = { ...this.sectorTracker.sectorScores };
    return engine;
  }

  refreshFromRawRecords(records: RawMarketRecord[]) {
    const sectorInfo = this.sectorTracker.updateFromRecords(records);
    const generalCandidates = this.scorer.selectTopCandidates(records);
    const uniInfo = this.universeMgr.refreshWithVaccinePool(
      generalCandidates,
      records,
      this.vaccineMgr,
    );
    return { ...sectorInfo, ...uniInfo };
  }

  accrueCashMmfInterest(): number {
    const dailyRate = this.cfg.cashMmfAnnualRate / this.cfg.tradingDaysPerYear;
    let interestEarned = 0;
    if (this.cash > 0) {
      const cashInt = this.cash * dailyRate;
      this.cash += cashInt;
      interestEarned += cashInt;
    }
    for (const pos of this.positions) {
      if (pos.track === 'DEFENSE_PARKING' && pos.assetClass === 'CASH_MMF') {
        const mmfInt = pos.shares * dailyRate;
        pos.shares += mmfInt;
        interestEarned += mmfInt;
      }
    }
    return interestEarned;
  }

  trackValue(track: Track, prices: Record<string, number>): number {
    return this.positions
      .filter((p) => p.track === track)
      .reduce(
        (sum, p) => sum + p.shares * (p.assetClass === 'CASH_MMF' ? 1 : prices[p.ticker] ?? p.entryPrice),
        0,
      );
  }

  portfolioValue(prices: Record<string, number>): number {
    const invested = this.positions.reduce(
      (sum, p) => sum + p.shares * (p.assetClass === 'CASH_MMF' ? 1 : prices[p.ticker] ?? p.entryPrice),
      0,
    );
    return this.cash + invested;
  }

  /** 비트코인 슬리브 평가액(BTC·IBIT 등) — 20% 한도 검사용. */
  btcSleeveValue(prices: Record<string, number>): number {
    return this.positions
      .filter((p) => this.btcPolicy.isBtc(p.ticker, p.assetClass))
      .reduce((sum, p) => sum + p.shares * (prices[p.ticker] ?? p.entryPrice), 0);
  }

  static isParkingAsset(assetClass: AssetClass): boolean {
    return assetClass === 'CASH_MMF' || assetClass === 'GOLD';
  }

  drawCashAndGold(
    neededAmount: number,
    prices: Record<string, number>,
    allowGold = false,
    logs?: FundingLine[],
  ): number {
    if (neededAmount <= 0) return 0;
    let raised = 0;

    if (this.cash > 0) {
      const take = Math.min(this.cash, neededAmount - raised);
      this.cash -= take;
      raised += take;
      if (logs && take > 0) logs.push({ asset: 'CASH', ticker: 'CASH', amount: take });
    }

    for (const assetType of this.cfg.withdrawalOrder) {
      if (raised >= neededAmount) break;
      if (assetType === 'GOLD' && !allowGold) continue;

      for (const pos of [...this.positions]) {
        if (raised >= neededAmount) break;
        if (pos.track !== 'DEFENSE_PARKING' || pos.assetClass !== assetType) continue;

        const unitPrice = assetType === 'CASH_MMF' ? 1 : prices[pos.ticker] ?? pos.entryPrice;
        if (unitPrice <= 0 || pos.shares <= 0) continue;

        const posVal = pos.shares * unitPrice;
        const maxSellVal =
          assetType === 'GOLD' ? posVal * this.cfg.goldMaxTapRatioForLong : posVal;
        const wantVal = Math.min(neededAmount - raised, maxSellVal);
        if (wantVal <= 0) continue;

        const sellShares = wantVal / unitPrice;
        const proceeds = sellShares * unitPrice;
        pos.shares -= sellShares;
        raised += proceeds;
        logs?.push({ asset: assetType, ticker: pos.ticker, amount: proceeds });
        if (pos.shares <= 1e-8) this.positions = this.positions.filter((p) => p !== pos);
      }
    }
    return raised;
  }

  withdrawFee(feeAmount: number, prices: Record<string, number>): number {
    if (feeAmount <= 0) return 0;
    if (this.cash >= feeAmount) {
      this.cash -= feeAmount;
      return feeAmount;
    }
    let paid = this.cash;
    this.cash = 0;
    let rem = feeAmount - paid;

    for (const pos of [...this.positions]) {
      if (rem <= 0) break;
      if (pos.track !== 'DEFENSE_PARKING' || (pos.assetClass !== 'CASH_MMF' && pos.assetClass !== 'GOLD')) {
        continue;
      }
      const unitPrice = pos.assetClass === 'CASH_MMF' ? 1 : prices[pos.ticker] ?? pos.entryPrice;
      if (unitPrice <= 0 || pos.shares <= 0) continue;
      const posVal = pos.shares * unitPrice;
      const takeVal = Math.min(posVal, rem);
      pos.shares -= takeVal / unitPrice;
      paid += takeVal;
      rem -= takeVal;
      if (pos.shares <= 1e-8) this.positions = this.positions.filter((p) => p !== pos);
    }
    return paid;
  }

  passesCrashBounceGate(snap: MarketSnapshot): {
    ok: boolean;
    code: ReasonCode;
    drawdownPct?: number;
  } {
    if (snap.sector === 'VACCINE_BIO') return { ok: false, code: 'VACCINE_TRACK_SEPARATE' };
    if (snap.isStructurallyBroken) return { ok: false, code: 'STRUCTURALLY_BROKEN' };
    if (!snap.coreMoatIntact) return { ok: false, code: 'MOAT_BROKEN' };
    if (snap.cashRunwayYears < this.cfg.minCashRunwayYears) return { ok: false, code: 'RUNWAY_LOW' };
    if (snap.qualityScore < this.cfg.minQualityForBounce) return { ok: false, code: 'QUALITY_LOW' };

    const dd =
      snap.peakPrice1y > 0 ? (snap.price - snap.peakPrice1y) / snap.peakPrice1y : 0;
    if (dd > this.cfg.crashDrawdownThreshold) return { ok: false, code: 'DRAWDOWN_NOT_MET' };

    const lowDefended = snap.recentLow > 0 && snap.price >= snap.recentLow;
    const reboundConfirmed = snap.price > snap.prevHigh && snap.rsi14 >= this.cfg.minBounceRsi;
    if (!lowDefended) return { ok: false, code: 'LOW_BREACHED' };
    if (!reboundConfirmed) return { ok: false, code: 'NO_REBOUND' };

    return { ok: true, code: 'BOUNCE_PASS', drawdownPct: dd * 100 };
  }

  canPreAccumulateVaccine(snap: MarketSnapshot): boolean {
    const inWindow =
      this.cfg.preCycleStartYears <= snap.yearsSinceLastPandemic &&
      snap.yearsSinceLastPandemic <= this.cfg.cycleEndYears;
    const notChasingSpike = !snap.narrativeHypeSpike && snap.rsi14 < 65;
    return (
      this.vaccineMgr.vaccineTickers.has(snap.ticker) &&
      snap.sector === 'VACCINE_BIO' &&
      inWindow &&
      notChasingSpike
    );
  }

  /**
   * 신기술 주도주 영구 보유 씨앗 — 2026-12-13 폐지. `foreverTechSeedRatio` 가 0 이하이면
   * 어떤 경우에도 사지 않는다(옛 25% 규칙은 더 이상 작동하지 않는다).
   */
  seedForeverTech(input: ForeverTechSeedInput, prices: Record<string, number>): EngineEvent | null {
    if (!(this.cfg.foreverTechSeedRatio > 0)) return null;
    if (input.alreadyThisYear || !input.leaderTicker) return null;
    if (!(input.annualProfit > 0)) return null;
    if (this.positions.some((p) => p.track === 'FOREVER_TECH' && p.openedYear === input.year)) return null;
    const price = prices[input.leaderTicker] ?? 0;
    if (price <= 0) return null;
    const want = input.annualProfit * this.cfg.foreverTechSeedRatio;
    if (want < this.cfg.minOrderNotional) return null;
    const funded = this.drawCashAndGold(want, prices, false);
    if (funded < this.cfg.minOrderNotional) return null;
    this.positions.push({
      id: nextPositionId(),
      track: 'FOREVER_TECH',
      ticker: input.leaderTicker,
      assetClass: 'EQUITY',
      sector: input.leaderSector ?? 'GENERAL',
      shares: funded / price,
      entryPrice: price,
      stopLow: 0,
      trancheStep: 1,
      openedYear: input.year,
    });
    return {
      track: 'FOREVER_TECH',
      ticker: input.leaderTicker,
      action: 'SEED_FOREVER_TECH',
      amount: round2(funded),
      shares: funded / price,
      price,
      sector: input.leaderSector,
      reasonParams: {
        year: input.year,
        pct: Math.round(this.cfg.foreverTechSeedRatio * 100),
        profit: round2(input.annualProfit),
      },
    };
  }

  managePositions(snap: MarketSnapshot, year: number, at?: Date): EngineEvent[] {
    const signals: EngineEvent[] = [];
    const kept: Position[] = [];

    for (const pos of this.positions) {
      // 영구 보유는 팔지 않는다 — 익절·손절·구조적 청산·BTC 게이트 모두 적용하지 않는다.
      if (pos.ticker !== snap.ticker || pos.track === 'DEFENSE_PARKING' || pos.track === 'FOREVER_TECH') {
        kept.push(pos);
        continue;
      }
      const pnl = (snap.price - pos.entryPrice) / pos.entryPrice;

      const btcForce = this.cfg.btcCycleGateEnabled
        ? this.btcPolicy.requiresForcedExit(year, pos.ticker, pos.assetClass, at)
        : null;
      if (btcForce) {
        this.cash += pos.shares * snap.price;
        signals.push({
          track: pos.track,
          ticker: pos.ticker,
          action: 'BTC_CYCLE_FORCE_EXIT',
          reasonCode: btcForce.action === 'SELL_EXIT' ? 'BTC_SELL_EXIT' : 'BTC_STRICT_NO_HOLD',
          reasonParams: { year },
          pnlPct: round2(pnl * 100),
          shares: pos.shares,
          price: snap.price,
        });
        continue;
      }

      if (snap.isStructurallyBroken) {
        this.cash += pos.shares * snap.price;
        signals.push({
          track: pos.track,
          ticker: pos.ticker,
          action: 'SELL_ALL',
          reasonCode: 'STRUCTURAL_EXIT',
          pnlPct: round2(pnl * 100),
          shares: pos.shares,
          price: snap.price,
        });
        continue;
      }

      if (pos.track === 'LONG_400X') {
        const value = pos.shares * snap.price;
        const costBasis = pos.shares * pos.entryPrice;
        const ma200 = snap.ma200 ?? 0;
        if (pnl >= this.cfg.longTakeProfitPct) {
          // ① +400%(5배) 전량 익절 — 이후 -50% 재진입 대기로 넘긴다.
          this.cash += value;
          signals.push({
            track: pos.track,
            ticker: pos.ticker,
            action: 'TAKE_PROFIT_400X',
            reasonCode: 'TAKE_PROFIT_400X',
            reasonParams: {
              pnlPct: round2(pnl * 100),
              targetPct: round2(this.cfg.longTakeProfitPct * 100),
            },
            pnlPct: round2(pnl * 100),
            shares: pos.shares,
            price: snap.price,
          });
        } else if (
          // ② 극단적 고평가 — 수익 2배 & 200일선 1.8배. 포지션당 한 번.
          !pos.trimmed &&
          ma200 > 0 &&
          value >= costBasis * BUFFETT_EXIT_RULES.halfTrimGainMultiple &&
          snap.price >= ma200 * BUFFETT_EXIT_RULES.halfTrimMa200Multiple
        ) {
          const sellShares = pos.shares * 0.5;
          const proceeds = sellShares * snap.price;
          this.cash += proceeds;
          pos.shares -= sellShares;
          pos.trimmed = true;
          kept.push(pos);
          signals.push({
            track: pos.track,
            ticker: pos.ticker,
            action: 'BUFFETT_HALF_TRIM',
            reasonCode: 'BUFFETT_HALF_TRIM',
            reasonParams: {
              pnlPct: round2(pnl * 100),
              ma200PremiumPct: round2((snap.price / ma200 - 1) * 100),
            },
            pnlPct: round2(pnl * 100),
            shares: sellShares,
            price: snap.price,
            amount: round2(proceeds),
          });
        } else if (
          // ③ 해자 붕괴 — 1년 이상 보유 & 원금 -25% 이하 & 200일선 0.85배 미만 & 12개월 -15% 미만.
          heldDaysOf(pos, at) >= BUFFETT_EXIT_RULES.moatHoldDays &&
          value <= costBasis * BUFFETT_EXIT_RULES.moatLossFraction &&
          ma200 > 0 &&
          snap.price < ma200 * BUFFETT_EXIT_RULES.moatMa200Multiple &&
          snap.return12m !== undefined &&
          snap.return12m < BUFFETT_EXIT_RULES.moatReturn12mFloor
        ) {
          this.cash += value;
          signals.push({
            track: pos.track,
            ticker: pos.ticker,
            action: 'BUFFETT_MOAT_EXIT',
            reasonCode: 'BUFFETT_MOAT_EXIT',
            reasonParams: {
              pnlPct: round2(pnl * 100),
              heldDays: Math.round(heldDaysOf(pos, at)),
              return12mPct: round2((snap.return12m ?? 0) * 100),
            },
            pnlPct: round2(pnl * 100),
            shares: pos.shares,
            price: snap.price,
            amount: round2(value),
          });
        } else {
          kept.push(pos);
        }
      } else if (pos.track === 'CRASH_BOUNCE') {
        const hitTp = pnl >= this.cfg.bounceTakeProfitPct || (snap.price >= snap.ma20 && pnl >= 0.15);
        const brokeStopLow = this.cfg.stopLossEnabled && pos.stopLow > 0 && snap.price < pos.stopLow;
        const hitSl = this.cfg.stopLossEnabled && (pnl <= this.cfg.bounceStopLossPct || brokeStopLow);

        if (hitTp || hitSl) {
          this.cash += pos.shares * snap.price;
          signals.push({
            track: pos.track,
            ticker: pos.ticker,
            action: 'EXIT_BOUNCE',
            reasonCode: hitTp ? 'BOUNCE_TAKE_PROFIT' : 'BOUNCE_STOP_LOSS',
            reasonParams: { pnlPct: round2(pnl * 100) },
            pnlPct: round2(pnl * 100),
            shares: pos.shares,
            price: snap.price,
          });
        } else {
          kept.push(pos);
        }
      } else if (pos.track === 'PANDEMIC_VACCINE') {
        const hit8x = pnl >= this.cfg.pandemicTakeProfitPct;
        const hitSl = this.cfg.stopLossEnabled && pnl <= this.cfg.pandemicStopLossPct;
        if (hit8x || hitSl) {
          this.cash += pos.shares * snap.price;
          signals.push({
            track: pos.track,
            ticker: pos.ticker,
            action: hit8x ? 'TAKE_PROFIT_8X' : 'STOP_LOSS_VACCINE',
            reasonCode: hit8x ? 'VACCINE_8X' : 'VACCINE_STOP_LOSS',
            reasonParams: { pnlPct: round2(pnl * 100) },
            pnlPct: round2(pnl * 100),
            shares: pos.shares,
            price: snap.price,
            step: pos.trancheStep,
          });
        } else {
          kept.push(pos);
        }
      } else {
        kept.push(pos);
      }
    }

    this.positions = kept;
    return signals;
  }

  evaluateEntries(
    snap: MarketSnapshot,
    prices: Record<string, number>,
    year: number,
    at?: Date,
  ): EngineEvent[] {
    const signals: EngineEvent[] = [];
    if (
      !this.universeMgr.activeTickers.has(snap.ticker) ||
      snap.isStructurallyBroken ||
      snap.price <= 0 ||
      GuruPickTripleEngine.isParkingAsset(snap.assetClass)
    ) {
      return signals;
    }

    if (
      this.cfg.btcCycleGateEnabled &&
      !this.btcPolicy.allowsEntry(year, snap.ticker, snap.assetClass, at)
    ) {
      return signals;
    }

    const portVal = this.portfolioValue(prices);
    // 비트코인은 자금의 20% 까지만 — 올빵 전략의 코인 슬리브와 같은 한도.
    const btcSleeve = this.btcPolicy.isBtc(snap.ticker, snap.assetClass);
    const btcRoom = btcSleeve ? Math.max(0, portVal * this.btcPolicy.maxAllocRatio - this.btcSleeveValue(prices)) : Number.POSITIVE_INFINITY;

    // [트랙 3] 팬데믹 백신 15% 한도 선행 분할 누적 (8배 = +700% 익절)
    if (this.canPreAccumulateVaccine(snap)) {
      const maxAmt = portVal * this.cfg.pandemicMaxAllocRatio;
      const usedAmt = this.trackValue('PANDEMIC_VACCINE', prices);
      const room = Math.max(0, maxAmt - usedAmt);
      const existing = this.positions.filter(
        (p) => p.track === 'PANDEMIC_VACCINE' && p.ticker === snap.ticker,
      );
      const stepIdx = existing.length;
      if (stepIdx < this.cfg.pandemicTranches.length && room > 0) {
        const targetAmt = Math.min(room, maxAmt * this.cfg.pandemicTranches[stepIdx]);
        const fundingLogs: FundingLine[] = [];
        const funded = this.drawCashAndGold(targetAmt, prices, false, fundingLogs);
        if (funded >= this.cfg.minOrderNotional) {
          this.positions.push({
            id: nextPositionId(),
            track: 'PANDEMIC_VACCINE',
            ticker: snap.ticker,
            assetClass: snap.assetClass,
            sector: snap.sector,
            shares: funded / snap.price,
            entryPrice: snap.price,
            stopLow: 0,
            trancheStep: stepIdx + 1,
          });
          signals.push({
            track: 'PANDEMIC_VACCINE',
            ticker: snap.ticker,
            action: `ACCUMULATE_VACCINE_${stepIdx + 1}`,
            amount: Math.round(funded),
            shares: funded / snap.price,
            price: snap.price,
            funding: fundingLogs,
          });
        }
      }
    }

    if (snap.marketOverheat) return signals;

    // [트랙 1] LONG_400X (65% 상한, -20% 이상 할인 진입, +400% 익절)
    if (snap.fairValue > 0 && snap.price <= snap.fairValue * (1 - this.cfg.longDiscountThreshold)) {
      const discountRatio = (snap.fairValue - snap.price) / snap.fairValue;
      const allowGold = discountRatio >= this.cfg.longDeepDiscountThreshold;
      const maxAmt = portVal * this.cfg.long400xMaxAllocRatio;
      const usedAmt = this.trackValue('LONG_400X', prices);
      const room = Math.max(0, maxAmt - usedAmt);
      const btcCap = Math.min(room, btcRoom);
      if (btcCap > 0) {
        const targetAmt = Math.min(btcCap, maxAmt * this.cfg.longTrancheRatio);
        const fundingLogs: FundingLine[] = [];
        const funded = this.drawCashAndGold(targetAmt, prices, allowGold, fundingLogs);
        if (funded >= this.cfg.minOrderNotional) {
          this.positions.push({
            id: nextPositionId(),
            track: 'LONG_400X',
            ticker: snap.ticker,
            assetClass: snap.assetClass,
            sector: snap.sector,
            shares: funded / snap.price,
            entryPrice: snap.price,
            stopLow: 0,
            trancheStep: 1,
            trimmed: false,
            openedAt: (at ?? new Date()).toISOString(),
          });
          signals.push({
            track: 'LONG_400X',
            ticker: snap.ticker,
            action: 'BUY_LONG_400X',
            amount: Math.round(funded),
            shares: funded / snap.price,
            price: snap.price,
            reasonParams: { discountPct: round2(discountRatio * 100) },
            funding: fundingLogs,
          });
        }
      }
    }

    // [트랙 2] CRASH_BOUNCE (15% 상한, -50% 급락 + 우량성 + 해자 + 저점 방어 + 반등)
    const alreadyBounce = this.positions.some(
      (p) => p.track === 'CRASH_BOUNCE' && p.ticker === snap.ticker,
    );
    const gate = this.passesCrashBounceGate(snap);
    if (gate.ok && !alreadyBounce) {
      const maxAmt = portVal * this.cfg.bounceMaxAllocRatio;
      const usedAmt = this.trackValue('CRASH_BOUNCE', prices);
      const room = Math.max(0, maxAmt - usedAmt);
      const btcCap = Math.min(room, btcRoom);
      if (btcCap > 0) {
        const targetAmt = Math.min(btcCap, maxAmt * this.cfg.bounceTrancheRatio);
        const fundingLogs: FundingLine[] = [];
        const funded = this.drawCashAndGold(targetAmt, prices, false, fundingLogs);
        if (funded >= this.cfg.minOrderNotional) {
          this.positions.push({
            id: nextPositionId(),
            track: 'CRASH_BOUNCE',
            ticker: snap.ticker,
            assetClass: snap.assetClass,
            sector: snap.sector,
            shares: funded / snap.price,
            entryPrice: snap.price,
            stopLow: snap.recentLow,
            trancheStep: 1,
          });
          signals.push({
            track: 'CRASH_BOUNCE',
            ticker: snap.ticker,
            action: 'BUY_CRASH_BOUNCE',
            amount: Math.round(funded),
            shares: funded / snap.price,
            price: snap.price,
            reasonCode: 'BOUNCE_PASS',
            reasonParams: {
              drawdownPct: round2(gate.drawdownPct ?? 0),
              runway: snap.cashRunwayYears,
            },
            funding: fundingLogs,
          });
        }
      }
    }

    return signals;
  }

  /**
   * 원본 step(). year 필수, 반환은 요약 페이로드.
   * `accrueInterest=false` 는 앱이 같은 거래일 중복 이자를 피할 때만 쓴다.
   */
  step(
    snapshots: MarketSnapshot[],
    year: number,
    quarterLabel?: string,
    isQuarterEnd = false,
    rawRecordsForRefresh?: RawMarketRecord[],
    options: { accrueInterest?: boolean; now?: Date; foreverTech?: ForeverTechSeedInput } = {},
  ): StepResult {
    const events: EngineEvent[] = [];

    if (isQuarterEnd && quarterLabel && rawRecordsForRefresh) {
      const refreshInfo = this.refreshFromRawRecords(rawRecordsForRefresh);
      events.push({
        track: 'UNIVERSE_AND_SECTOR_REFRESH',
        ticker: 'ALL',
        action: 'AUTO_REFRESH_DYNAMIC_RS',
        quarter: quarterLabel,
        ...refreshInfo,
      });
    }

    if (options.accrueInterest !== false) {
      const interest = this.accrueCashMmfInterest();
      if (interest > 0) {
        events.push({
          track: 'DEFENSE_PARKING',
          ticker: 'CASH_MMF',
          action: 'ACCRUE_INTEREST',
          amount: round2(interest),
        });
      }
    }

    const prices: Record<string, number> = {};
    for (const s of snapshots) prices[s.ticker] = s.price;

    for (const s of snapshots) events.push(...this.managePositions(s, year, options.now));
    for (const s of snapshots) events.push(...this.evaluateEntries(s, prices, year, options.now));
    // 신기술 주도주 영구 보유 — 그 해 이익의 25%, 한 해에 한 번만.
    if (options.foreverTech) {
      const seed = this.seedForeverTech(options.foreverTech, prices);
      if (seed) events.push(seed);
    }

    let settlement: HwmRecord | null = null;
    if (isQuarterEnd && quarterLabel) {
      const navBefore = this.portfolioValue(prices);
      settlement = this.hwmEngine.settleQuarter(quarterLabel, navBefore, (amt) =>
        this.withdrawFee(amt, prices),
      );
      events.push({
        ...settlement,
        track: 'HWM_SETTLEMENT',
        ticker: 'PORTFOLIO',
        action: settlement.status,
      });
    }

    return {
      year,
      quarter: quarterLabel ?? null,
      btcCycleRule: options.now ? this.btcPolicy.getActionForDate(options.now) : this.btcPolicy.getActionForYear(year),
      sectorLeadership: {
        currentLeader: this.sectorTracker.currentLeader,
        runnerUp: this.sectorTracker.runnerUp,
        scores: this.sectorTracker.sectorScores,
      },
      portfolioSummary: {
        cash: Math.round(this.cash),
        totalNav: Math.round(this.portfolioValue(prices)),
        highWaterMark: Math.round(this.hwmEngine.highWaterMark),
        cumulativeFeesPaid: Math.round(this.hwmEngine.cumulativeFeesPaid),
        vaccinePool: [...this.vaccineMgr.vaccineTickers].sort(),
      },
      events,
      hwmSettlement: settlement,
    };
  }

  /**
   * UI에서 시그널을 한 번에 집행할 때 쓰는 북키핑 헬퍼.
   * 원본 엔진의 진입/청산 규칙을 이미 통과한 이벤트만 받는다.
   */
  applySignal(
    signal: EngineEvent,
    price: number,
    prices?: Record<string, number>,
  ): { applied: boolean; amount: number } {
    if (!price || price <= 0) return { applied: false, amount: 0 };

    if (signal.action.startsWith('BUY_') || signal.action.startsWith('ACCUMULATE_') || signal.action.startsWith('SEED_')) {
      const wanted = Math.max(0, signal.amount ?? 0);
      if (wanted < this.cfg.minOrderNotional) return { applied: false, amount: 0 };
      const track: Track =
        signal.track === 'PANDEMIC_VACCINE' ? 'PANDEMIC_VACCINE' : (signal.track as Track);
      if (
        track !== 'LONG_400X' &&
        track !== 'CRASH_BOUNCE' &&
        track !== 'PANDEMIC_VACCINE' &&
        track !== 'FOREVER_TECH'
      ) {
        return { applied: false, amount: 0 };
      }
      // 깊은 할인(35% 이상)일 때만 금을 꺼내는 원본 워터폴을 그대로 쓴다.
      const discountPct = Number(signal.reasonParams?.discountPct ?? 0);
      const allowGold = discountPct >= this.cfg.longDeepDiscountThreshold * 100;
      const map = prices ?? { [signal.ticker]: price };
      const funded = this.drawCashAndGold(wanted, map, allowGold) || 0;
      if (funded < this.cfg.minOrderNotional) return { applied: false, amount: 0 };
      this.positions.push({
        id: nextPositionId(),
        track,
        ticker: signal.ticker,
        assetClass: String(signal.assetClass ?? 'EQUITY') as AssetClass,
        sector: String(signal.sector ?? 'GENERAL'),
        shares: funded / price,
        entryPrice: price,
        stopLow: Number(signal.stopLow ?? 0),
        trancheStep: Number(signal.step ?? 1),
        openedYear:
          track === 'FOREVER_TECH' ? Number(signal.reasonParams?.year ?? new Date().getFullYear()) : undefined,
        trimmed: track === 'LONG_400X' ? false : undefined,
        openedAt: new Date().toISOString(),
      });
      return { applied: true, amount: funded };
    }

    if (
      signal.action === 'BTC_CYCLE_FORCE_EXIT' ||
      signal.action === 'SELL_ALL' ||
      signal.action === 'TAKE_PROFIT_400X' ||
      signal.action === 'BUFFETT_MOAT_EXIT' ||
      signal.action === 'EXIT_BOUNCE' ||
      signal.action === 'TAKE_PROFIT_8X' ||
      signal.action === 'STOP_LOSS_VACCINE'
    ) {
      const match = this.positions.filter(
        (p) => p.ticker === signal.ticker && p.track === signal.track,
      );
      if (!match.length) return { applied: false, amount: 0 };
      let proceeds = 0;
      for (const pos of match) {
        proceeds += pos.shares * price;
        this.cash += pos.shares * price;
      }
      this.positions = this.positions.filter((p) => !match.includes(p));
      return { applied: true, amount: proceeds };
    }

    // 버핏 절반 익절 — LONG_400X 포지션의 절반만 팔고 `trimmed` 를 남긴다.
    if (signal.action === 'BUFFETT_HALF_TRIM') {
      const match = this.positions.filter(
        (p) => p.ticker === signal.ticker && p.track === signal.track && !p.trimmed,
      );
      if (!match.length) return { applied: false, amount: 0 };
      let proceeds = 0;
      for (const pos of match) {
        const sellShares = pos.shares * 0.5;
        proceeds += sellShares * price;
        this.cash += sellShares * price;
        pos.shares -= sellShares;
        pos.trimmed = true;
      }
      return { applied: true, amount: proceeds };
    }

    return { applied: false, amount: 0 };
  }

  toJSON() {
    return {
      cash: this.cash,
      positions: this.positions,
      highWaterMark: this.hwmEngine.highWaterMark,
      btcCycleRule: this.btcPolicy.getActionForYear(new Date().getFullYear()),
    };
  }
}

// =============================================================================
// 7. 시장 국면 (백테스트 스크립트의 overheat/panic 가드)
// =============================================================================
export type MarketRegime = 'OVERHEAT' | 'NORMAL' | 'PANIC';

export function computeMarketRegime(
  spxPrice: number,
  spxMa200: number,
  vix: number,
): { regime: MarketRegime; overheat: boolean; panic: boolean; spxVsMa200Pct: number } {
  const spxRatio = spxMa200 > 0 ? (spxPrice - spxMa200) / spxMa200 : 0;
  let regime: MarketRegime = 'NORMAL';
  if (spxRatio >= 0.3 || vix < 12.5) regime = 'OVERHEAT';
  else if (spxRatio <= -0.15 || vix >= 28) regime = 'PANIC';
  return {
    regime,
    overheat: regime === 'OVERHEAT',
    panic: regime === 'PANIC',
    spxVsMa200Pct: spxRatio * 100,
  };
}

export function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeLinear(v: number, lo: number, hi: number): number {
  if (hi <= lo) return 50;
  return clamp((v - lo) / (hi - lo), 0, 1) * 100;
}
