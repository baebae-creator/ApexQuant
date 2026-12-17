/**
 * 모의 계좌의 기본 연산 — 2026-12-17 '구루 전략 전용' 개편 뒤 남은 유일한 원장 계층.
 *
 * 앱에는 전략이 하나뿐이다(구루 클론). 그래서 여기에는 전략 규칙이 없고,
 * **포지션을 어떻게 합치고·평가하고·매수 한 건을 어떻게 반영하는가**만 있다.
 * 구루 목표 비중과 리밸런싱은 `src/engine/guruClone.ts`, 구루 데이터는 `src/data/gurus.ts`.
 *
 * · 트랙은 `GURU_CLONE` 하나다. 옛 저장본의 다른 트랙(트리플·13F) 포지션은
 *   불러올 때 이 트랙으로 옮겨, 다음 스캔에서 그 구루의 북에 없으면 매도된다(`GURU_SWITCH_EXIT`).
 * · 금액은 전부 USD 기준이다.
 */

export type AssetClass = 'EQUITY' | 'CRYPTO_BTC' | 'GOLD' | 'CASH_MMF';

/** 앱이 쓰는 트랙 — 구루 클론 하나. */
export type Track = 'GURU_CLONE';

export interface Position {
  id: string;
  track: Track;
  ticker: string;
  assetClass: AssetClass;
  sector: string;
  shares: number;
  entryPrice: number;
  /** 옛 엔진의 손절선 자리 — 구루 모드에서는 쓰지 않는다(저장 호환용). */
  stopLow: number;
  /** 옛 엔진의 분할 매수 단계 — 저장 호환용. */
  trancheStep: number;
  /** 진입 시각(ISO). */
  openedAt?: string;
}

// ---------------------------------------------------------------------------
// 미세 변동 주문 가드 — 수수료 누수 방지 (2026-12-13)
// ---------------------------------------------------------------------------
/**
 * · MIN_ORDER_USD — 이 금액 미만 주문은 수수료·최소 단위 문제로 기대 이익이 없다.
 * · DRIFT_THRESHOLD — 포트폴리오의 2% 미만을 움직이는 매수는 "미세 변동"으로 보고 건너뛴다.
 * · 두 기준 모두 매수(BUY)에 적용하고, 매도(SELL)는 금액 하한만 본다.
 */
export const MIN_ORDER_USD = 50;
export const DRIFT_THRESHOLD = 0.02;

/** 매수 주문이 포트폴리오 대비 2% 미만인가(미세 변동). navUsd 가 0 이하면 검사하지 않는다. */
export function isDriftOrder(notional: number, navUsd: number): boolean {
  if (!(navUsd > 0)) return false;
  if (!(notional > 0)) return true;
  return notional < DRIFT_THRESHOLD * navUsd;
}

export function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

// ---------------------------------------------------------------------------
// 유령 포지션 정리 — 2026-12-17 사용자 신고
// ---------------------------------------------------------------------------
/**
 * 전량 매도 뒤 부동소수점 잔여 주식(1e-12주)이 남아 홈 화면에 `수량 0.00 · $0.00` 줄이
 * 계속 보이는 문제가 있었다. 그런 줄은 보유가 아니므로 즉시 지운다.
 *
 * · POSITION_EPS_SHARES — 이보다 적은 주식 수는 '0주'로 본다.
 * · POSITION_MIN_VALUE_USD — 평가액이 1센트 이하인 줄도 '0주'로 본다.
 */
export const POSITION_EPS_SHARES = 1e-6;
export const POSITION_MIN_VALUE_USD = 0.01;

/** 보유가 아닌 줄(0주 또는 평가액 1센트 이하)인가. price 를 주면 그 가격으로 평가한다. */
export function isGhostPosition(p: Position, price?: number): boolean {
  const shares = Number(p?.shares) || 0;
  if (!(shares > POSITION_EPS_SHARES)) return true;
  const px = Number(price ?? p?.entryPrice) || 0;
  return shares * px <= POSITION_MIN_VALUE_USD;
}

/** 0주·0달러 줄을 지운다. prices 가 없으면 평단가로 평가한다. */
export function prunePositions(positions: Position[], prices: Record<string, number> = {}): Position[] {
  return positions.filter((p) => !isGhostPosition(p, prices[p.ticker]));
}

// ---------------------------------------------------------------------------
// 포지션 합산 — 같은 (종목, 트랙) 은 한 줄로
// ---------------------------------------------------------------------------
export type PositionKey = `${string}::${Track}`;

function earlierIso(a?: string, b?: string): string | undefined {
  const ta = a ? Date.parse(a) : NaN;
  const tb = b ? Date.parse(b) : NaN;
  if (Number.isFinite(ta) && Number.isFinite(tb)) return ta <= tb ? a : b;
  return a ?? b;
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
    stopLow: Math.max(Number(base.stopLow) || 0, Number(add.stopLow) || 0),
    trancheStep: Math.max(Number(base.trancheStep) || 1, Number(add.trancheStep) || 1),
    openedAt: earlierIso(base.openedAt, add.openedAt),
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

let seq = 0;
function nextPositionId(): string {
  seq += 1;
  return `pos_${Date.now().toString(36)}_${seq}`;
}

/**
 * 모의 매수 한 건을 포지션 배열에 반영한다(순수 함수).
 * 같은 (ticker, track) 이 있으면 주식 수를 더하고 평단을 가중평균하고, 없으면 새 포지션을 만든다.
 */
export function applyPaperBuy(positions: Position[], input: PaperBuyInput): Position[] {
  const price = Number(input.price);
  const funded = Number(input.funded);
  if (!(price > 0) || !(funded > 0)) return positions.map((p) => ({ ...p }));
  positions = prunePositions(positions);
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

// ---------------------------------------------------------------------------
// 평가 — 현금 + 보유 평가액
// ---------------------------------------------------------------------------
function positionValue(p: Position, prices: Record<string, number>): number {
  const price = prices[p.ticker] ?? p.entryPrice;
  return (Number(p.shares) || 0) * (Number(price) || 0);
}

/** 모의 계좌 총자산(USD) — 현금 + 보유 평가액. */
export function portfolioValue(cash: number, positions: Position[], prices: Record<string, number>): number {
  const held = positions.reduce((s, p) => s + positionValue(p, prices), 0);
  return (Number(cash) || 0) + held;
}

/** 보유(주식) 평가액만. */
export function holdingsValue(positions: Position[], prices: Record<string, number>): number {
  return positions.reduce((s, p) => s + positionValue(p, prices), 0);
}

/** (종목, 트랙) 평가액. */
export function positionValueOf(
  positions: Position[],
  ticker: string,
  track: Track,
  prices: Record<string, number>,
): number {
  return positions
    .filter((p) => p.ticker === ticker && p.track === track)
    .reduce((s, p) => s + positionValue(p, prices), 0);
}
