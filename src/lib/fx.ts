/**
 * 환율 기본값 — 한 곳에서만 정한다.
 *
 * · 시세(Yahoo `KRW=X`)가 오면 그 값을 쓰고, 없을 때만 이 값으로 대체한다.
 * · 증권사(KIS) 잔고의 환율 조회가 실패해도 미국 보유를 0원으로 표시하지 않도록 같은 값으로 계산한다.
 * · 화면 표시(fmtMoney의 KRW 토글)도 같은 기본값에서 시작한다.
 * 예전에는 1385(앱)와 1400(KIS 잔고)이 섞여 같은 화면에서 원화 금액이 달라 보였다.
 */
export const DEFAULT_USD_KRW = 1385;

/** 0·음수·NaN 같은 쓸 수 없는 값이면 기본값으로 돌려준다. */
export function usdKrwOr(rate: number | null | undefined): number {
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 100 ? rate : DEFAULT_USD_KRW;
}
