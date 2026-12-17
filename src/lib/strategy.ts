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

// ---------------------------------------------------------------------------
// 리스크 가드 — 2026-12-17 사용자 요구('손절·계좌 MDD 낙폭 제한')
// ---------------------------------------------------------------------------
/**
 * 구루 추종은 '공시된 북을 따라간다'가 목적이라 자체 판단 규칙이 없었다. 그래서
 * 2026-11~12 의 급락장에서 −40% 를 그대로 맞는 구조였다. 여기서 두 가지 안전장치만 둔다.
 *
 *  · stopLoss — **개별 종목**이 평단 대비 이 % 아래로 내려가면 그 종목만 판다(기본 −15%).
 *     판 종목은 `STOP_COOLDOWN_DAYS` 동안 다시 사지 않는다(바로 되사면 손절이 무의미하다).
 *  · mdd      — **계좌 전체**가 고점(HWM) 대비 이 % 빠지면 신규 매수를 멈춘다(기본 −20%).
 *     매도·손절은 계속 돈다(위험을 줄이는 주문은 막지 않는다).
 *
 * 두 값 모두 사용자가 화면에서 끄거나 %를 바꿀 수 있다. 계산은 순수 함수라 단위 테스트한다.
 */
export interface RiskSettings {
  stopLoss: { enabled: boolean; pct: number };
  mdd: { enabled: boolean; pct: number };
}

export const STOP_LOSS_CHOICES = [10, 15, 20, 25, 30] as const;
export const MDD_CHOICES = [15, 20, 25, 30, 40] as const;
export const STOP_LOSS_MIN = 5;
export const STOP_LOSS_MAX = 50;
export const MDD_MIN = 10;
export const MDD_MAX = 60;
/** 손절한 종목의 재매수 금지 기간(일). */
export const STOP_COOLDOWN_DAYS = 30;

export const DEFAULT_RISK: RiskSettings = {
  stopLoss: { enabled: true, pct: 15 },
  mdd: { enabled: true, pct: 20 },
};

const clampPct = (v: unknown, fallback: number, lo: number, hi: number): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, Math.round(n)));
};

/** 저장값·입력값을 화면이 쓸 수 있는 리스크 설정으로 맞춘다(옛 저장본은 기본값). */
export function clampRiskSettings(raw: unknown): RiskSettings {
  const r = (raw ?? {}) as Partial<RiskSettings> & { mddGuard?: { enabled?: boolean; pct?: number } };
  const sl = (r.stopLoss ?? {}) as { enabled?: boolean; pct?: number };
  // 옛 이름(mddGuard)도 읽는다.
  const md = (r.mdd ?? r.mddGuard ?? {}) as { enabled?: boolean; pct?: number };
  return {
    stopLoss: {
      enabled: typeof sl.enabled === 'boolean' ? sl.enabled : DEFAULT_RISK.stopLoss.enabled,
      pct: clampPct(sl.pct, DEFAULT_RISK.stopLoss.pct, STOP_LOSS_MIN, STOP_LOSS_MAX),
    },
    mdd: {
      enabled: typeof md.enabled === 'boolean' ? md.enabled : DEFAULT_RISK.mdd.enabled,
      pct: clampPct(md.pct, DEFAULT_RISK.mdd.pct, MDD_MIN, MDD_MAX),
    },
  };
}

/** 엔진에 넘길 손절선 — 꺼져 있으면 null. */
export function stopLossPctOf(risk: RiskSettings): number | null {
  return risk.stopLoss.enabled ? risk.stopLoss.pct : null;
}

/** 엔진에 넘길 MDD 서킷브레이커 — 꺼져 있으면 null. */
export function mddPctOf(risk: RiskSettings): number | null {
  return risk.mdd.enabled ? risk.mdd.pct : null;
}

/** 고점 대비 낙폭(%) — 0 이거나 음수. hwm 이 0 이면 0. */
export function drawdownPct(nav: number, hwm: number): number {
  if (!(hwm > 0) || !Number.isFinite(nav)) return 0;
  return Math.min(0, (nav / hwm - 1) * 100);
}

export interface RiskStatus {
  /** 고점 대비 낙폭(%). 0 또는 음수. */
  drawdownPct: number;
  /** 켜져 있으면 낙폭 한도(%p, 양수). */
  mddLimitPct: number | null;
  /** 서킷브레이커 발동(= 신규 매수 차단). */
  breached: boolean;
  /** 켜져 있으면 손절선(%p, 양수). */
  stopLossPct: number | null;
}

/** 지금 계좌의 리스크 상태 — 홈·엔진 배지와 스캔 차단 판단에 쓴다. */
export function riskStatus(nav: number, hwm: number, risk: RiskSettings): RiskStatus {
  const dd = drawdownPct(nav, hwm);
  const limit = mddPctOf(risk);
  return {
    drawdownPct: dd,
    mddLimitPct: limit,
    // 부동소수점 오차로 −19.999999999999996 가 한도 −20 에 못 미치는 일을 막는다.
    breached: limit !== null && -dd >= limit - 1e-9,
    stopLossPct: stopLossPctOf(risk),
  };
}

/** 보유 종목이 손절선을 밑돌았나 — 엔진·화면이 같은 기준을 쓴다. */
export function isStopLossHit(entryPrice: number, price: number, stopLossPct: number | null): boolean {
  if (stopLossPct === null || !(entryPrice > 0) || !(price > 0)) return false;
  return (price / entryPrice - 1) * 100 <= -stopLossPct + 1e-9;
}

/** 손절 후 재매수 금지 목록 — 쿨다운이 지난 기록은 버린다. */
export function activeCooldowns(
  stoppedOut: Record<string, { at: number; price?: number }> | undefined,
  now = Date.now(),
): { ticker: string; at: number }[] {
  const cutoff = now - STOP_COOLDOWN_DAYS * 24 * 3600 * 1000;
  if (!stoppedOut) return [];
  return Object.entries(stoppedOut)
    .filter(([, v]) => Number.isFinite(v?.at) && v.at >= cutoff)
    .map(([ticker, v]) => ({ ticker, at: v.at }));
}

