/** 시세 → 엔진 입력(레코드·스냅샷) 변환과 시그널 매핑. */
import {
  computeMarketRegime,
  type EngineEvent,
  type MarketRegime,
  type MarketSnapshot,
  type RawMarketRecord,
  type UniverseCandidate,
} from '../engine/tripleEngine';
import { UNIVERSE, yearsSinceLastPandemic } from '../data/universe';
import type { MarketData, Quote } from './quotes';

export interface RegimeInfo {
  regime: MarketRegime;
  overheat: boolean;
  panic: boolean;
  spxVsMa200Pct: number;
}

export function regimeOf(market: MarketData): RegimeInfo {
  const r = computeMarketRegime(market.spx.price, market.spx.ma200, market.vix.price);
  return { regime: r.regime, overheat: r.overheat, panic: r.panic, spxVsMa200Pct: r.spxVsMa200Pct };
}

export function buildRecords(market: MarketData): RawMarketRecord[] {
  const spx = market.spx;
  return UNIVERSE.map((seed) => {
    const q = market.quotes[seed.ticker];
    const live = q?.source === 'yahoo';
    return {
      ticker: seed.ticker,
      assetClass: seed.assetClass,
      sector: seed.sector,
      marketCap: seed.marketCap,
      avgDailyDollarVol: seed.avgDailyDollarVol,
      relStrength1m: live ? q.ret1m - spx.ret1m : seed.fallbackRs.m1,
      relStrength3m: live ? q.ret3m - spx.ret3m : seed.fallbackRs.m3,
      relStrength6m: live ? q.ret6m - spx.ret6m : seed.fallbackRs.m6,
      relStrength12m: live ? q.ret12m - spx.ret12m : seed.fallbackRs.m12,
      revenueGrowthYoy: seed.revenueGrowthYoy,
      earningsGrowthYoy: seed.earningsGrowthYoy,
      cashRunwayYears: seed.cashRunwayYears,
      coreMoatIntact: seed.coreMoatIntact,
      isStructurallyBroken: false,
      isCoreAnchor: seed.isCoreAnchor,
    };
  });
}

export function buildSnapshots(
  market: MarketData,
  candidates: UniverseCandidate[],
  regime: RegimeInfo,
  now = new Date(),
): MarketSnapshot[] {
  const candMap = new Map(candidates.map((c) => [c.ticker, c]));
  const years = yearsSinceLastPandemic(now);
  return UNIVERSE.map((seed) => {
    const q: Quote = market.quotes[seed.ticker];
    const price = q?.price ?? seed.fallbackPrice;
    const cand = candMap.get(seed.ticker);
    const quality = cand?.isStructurallyBroken ? 0 : cand?.qualityScore ?? (seed.coreMoatIntact ? 60 : 45);
    return {
      ticker: seed.ticker,
      assetClass: seed.assetClass,
      sector: seed.sector,
      price,
      prevHigh: q?.prevHigh ?? price,
      recentLow: q?.recentLow ?? price * 0.9,
      ma20: q?.ma20 ?? price,
      // 버핏식 매도 판정용 — Yahoo 일봉의 200일선과 12개월 수익률.
      ma200: q?.ma200,
      return12m: q?.ret12m,
      rsi14: q?.rsi14 ?? 50,
      peakPrice1y: q?.peak1y ?? price * 1.2,
      fairValue: (q?.ma200 ?? price) * 1.08,
      qualityScore: quality,
      cashRunwayYears: seed.cashRunwayYears,
      coreMoatIntact: seed.coreMoatIntact,
      isStructurallyBroken: false,
      yearsSinceLastPandemic: years,
      narrativeHypeSpike: (q?.rsi14 ?? 0) >= 75 && price >= (q?.peak1y ?? price) * 0.97,
      marketOverheat: regime.overheat,
    };
  });
}

const ACTIONABLE = [
  'BUY_LONG_400X',
  'BUY_CRASH_BOUNCE',
  'TAKE_PROFIT_400X',
  'BUFFETT_HALF_TRIM',
  'BUFFETT_MOAT_EXIT',
  'EXIT_BOUNCE',
  'TAKE_PROFIT_8X',
  'STOP_LOSS_VACCINE',
  'SELL_ALL',
  'BTC_CYCLE_FORCE_EXIT',
  'SEED_FOREVER_TECH',
];

export function isActionable(event: EngineEvent): boolean {
  return ACTIONABLE.includes(event.action) || event.action.startsWith('ACCUMULATE_VACCINE_');
}

/** 매수성 이벤트 — BUY_/ACCUMULATE_/SEED_(신기술 주도주 영구 보유 씨앗). */
export function isBuyEvent(e: { action: string }): boolean {
  return e.action.startsWith('BUY_') || e.action.startsWith('ACCUMULATE_') || e.action.startsWith('SEED_');
}

export function signalKey(event: EngineEvent, day: string): string {
  return `${day}|${event.track}|${event.ticker}|${event.action}`;
}

export function signalTitleKey(action: string): string {
  if (action === 'BUY_LONG_400X') return 'signal.buyLong';
  if (action === 'BUY_CRASH_BOUNCE') return 'signal.buyBounce';
  if (action.startsWith('ACCUMULATE_VACCINE_')) return 'signal.vaccineAccum';
  if (action === 'TAKE_PROFIT_400X') return 'signal.takeProfit400x';
  if (action === 'BUFFETT_HALF_TRIM') return 'signal.buffettHalfTrim';
  if (action === 'BUFFETT_MOAT_EXIT') return 'signal.buffettMoatExit';
  if (action === 'EXIT_BOUNCE') return 'signal.exitBounce';
  if (action === 'TAKE_PROFIT_8X') return 'signal.takeProfit8x';
  if (action === 'STOP_LOSS_VACCINE') return 'signal.stopLossVaccine';
  if (action === 'SELL_ALL') return 'signal.sellAll';
  if (action === 'BTC_CYCLE_FORCE_EXIT') return 'signal.btcExit';
  if (action === 'SEED_FOREVER_TECH') return 'signal.foreverTech';
  // '13F 클론 + 방어·급락' 모드 시그널
  if (action === 'BUY_TF_CLONE') return 'signal.tfClone';
  if (action === 'SELL_TF_CLONE') return 'signal.tfCloneTrim';
  if (action === 'BUY_TF_DEFENSE') return 'signal.tfDefense';
  if (action === 'SELL_TF_DEFENSE') return 'signal.tfDefenseTrim';
  if (action === 'BUY_TF_DIP') return 'signal.tfDipBuy';
  if (action === 'SELL_TF_DIP_TAKE_PROFIT') return 'signal.tfDipTakeProfit';
  if (action === 'SELL_TF_DIP_STOP_LOSS') return 'signal.tfDipStopLoss';
  if (action === 'SELL_TF_DIP_TIME_EXIT') return 'signal.tfDipTimeExit';
  // 구루별 전략 모드 시그널
  if (action === 'BUY_GURU_CLONE') return 'signal.guruClone';
  if (action === 'SELL_GURU_CLONE') return 'signal.guruCloneTrim';
  if (action === 'BUY_GURU_DEFENSE') return 'signal.guruDefense';
  if (action === 'SELL_GURU_DEFENSE') return 'signal.guruDefenseTrim';
  return 'signal.buyLong';
}

export function dayKey(ts = Date.now()): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function quarterLabelOf(d = new Date()): string {
  return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
}

/** 분기 마지막 거래일 근사 — 3·6·9·12월의 마지막 날. */
export function isQuarterEnd(d = new Date()): boolean {
  if (![2, 5, 8, 11].includes(d.getMonth())) return false;
  const tomorrow = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return tomorrow.getMonth() !== d.getMonth();
}
