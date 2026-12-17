/**
 * 시그널 키·문구 매핑과 시장 국면 — 구루 전용(2026-12-17).
 *
 * 앱의 전략은 구루 클론 하나라서 여기에는 전략 판단이 없다.
 * · 시그널 중복 방지 키(같은 날 같은 행동은 한 번만)
 * · 시그널 문구 키(화면이 영어/한국어로 만든다)
 * · 홈 브리핑이 쓰는 시장 국면(S&P 200일선·VIX) — 참고 정보이고 매매 규칙이 아니다.
 */
import type { Quote } from './quotes';

export type MarketRegime = 'OVERHEAT' | 'NORMAL' | 'PANIC';

export interface RegimeInfo {
  regime: MarketRegime;
  overheat: boolean;
  panic: boolean;
  spxVsMa200Pct: number;
}

/** S&P 500 이 200일선 대비 얼마나 위/아래인지와 VIX 로 시장 온도를 매긴다(참고용). */
export function computeMarketRegime(
  spxPrice: number,
  spxMa200: number,
  vix: number,
): RegimeInfo {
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

export function regimeOf(market: { spx: Quote; vix: Quote }): RegimeInfo {
  return computeMarketRegime(market.spx.price, market.spx.ma200, market.vix.price);
}

/** 매수성 이벤트 — BUY_ 로 시작하면 매수다. */
export function isBuyEvent(e: { action: string }): boolean {
  return e.action.startsWith('BUY_');
}

/** 같은 날 같은 시그널을 두 번 만들지 않기 위한 키. */
export function signalKey(event: { track: string; ticker: string; action: string }, day: string): string {
  return `${day}|${event.track}|${event.ticker}|${event.action}`;
}

export function signalTitleKey(action: string): string {
  if (action === 'BUY_GURU_CLONE') return 'signal.guruClone';
  if (action === 'SELL_GURU_CLONE') return 'signal.guruCloneTrim';
  return 'signal.guruClone';
}

export function dayKey(ts = Date.now()): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
