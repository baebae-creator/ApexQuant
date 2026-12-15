/**
 * 자산 배분 게이지 — 주식 / 금 / 현금·MMF 세 바구니의 현재 비중과 목표 비중.
 *
 * 목표 모델(설계 근거)
 * · 주식 = '5x Long 상한'(longMaxPct)이 코어 목표다. 급락 반등·백신 트랙은 현금 대기
 *   풀에서 집행되므로, 집행되면 주식이 목표를 넘고 현금이 그만큼 줄어드는 것이 정상이다.
 * · 금 = 15% 고정. 워터폴의 두 번째 방어선이고 깊은 할인 진입에만 꺼낸다.
 * · 현금/MMF = 나머지. 연 3.5% 이자를 받는 대기 자금이다(최소 5%는 남긴다).
 */
export const GOLD_TARGET_PCT = 15;
export const CASH_MIN_TARGET_PCT = 5;

export type AllocationKey = 'stock' | 'gold' | 'cash';

export interface AllocationBucket {
  key: AllocationKey;
  value: number;
  /** 현재 비중(%) — 총자산 대비. */
  currentPct: number;
  /** 목표 비중(%). 세 바구니의 합은 100. */
  targetPct: number;
  /** 현재 − 목표(%p). 양수면 목표 초과. */
  driftPct: number;
}

export interface AllocationInput {
  nav: number;
  stockValue: number;
  goldValue: number;
  cashValue: number;
  /** 5x Long 트랙 상한(0.65 = 65%). */
  longMaxPct: number;
  /**
   * 목표 비중 직접 지정(%) — '13F 클론 + 방어·급락' 모드처럼 주식/금/현금 목표가 다른 전략이 쓴다.
   * 주지 않으면 기존 규칙(longMaxPct·금 15%·현금 나머지) 그대로다.
   */
  stockTargetPct?: number;
  goldTargetPct?: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const safe = (v: number) => (Number.isFinite(v) ? v : 0);

/** 세 바구니의 현재 비중과 목표 비중. 합이 100 이 되도록 목표를 맞춘다. */
export function allocationPlan(input: AllocationInput): AllocationBucket[] {
  const nav = safe(input.nav);
  const total = nav > 0 ? nav : 0;

  const stockTarget =
    input.stockTargetPct !== undefined
      ? clamp(Math.round(safe(input.stockTargetPct)), 0, 100)
      : clamp(Math.round(safe(input.longMaxPct) * 100), CASH_MIN_TARGET_PCT + GOLD_TARGET_PCT, 90);
  const goldTarget =
    input.goldTargetPct !== undefined
      ? clamp(Math.round(safe(input.goldTargetPct)), 0, Math.max(0, 100 - stockTarget))
      : Math.min(GOLD_TARGET_PCT, Math.max(0, 100 - stockTarget - CASH_MIN_TARGET_PCT));
  const cashTarget = Math.max(0, 100 - stockTarget - goldTarget);

  const rows: { key: AllocationKey; value: number; targetPct: number }[] = [
    { key: 'stock', value: Math.max(0, safe(input.stockValue)), targetPct: stockTarget },
    { key: 'gold', value: Math.max(0, safe(input.goldValue)), targetPct: goldTarget },
    { key: 'cash', value: Math.max(0, safe(input.cashValue)), targetPct: cashTarget },
  ];

  return rows.map((r) => {
    const currentPct = total > 0 ? (r.value / total) * 100 : 0;
    return {
      key: r.key,
      value: r.value,
      currentPct,
      targetPct: r.targetPct,
      driftPct: total > 0 ? currentPct - r.targetPct : 0,
    };
  });
}

/** 게이지 아래 한 줄 — 가장 크게 벗어난 바구니. 없으면 null. */
export function largestDrift(buckets: AllocationBucket[], minAbsPct = 1): AllocationBucket | null {
  let best: AllocationBucket | null = null;
  for (const b of buckets) {
    if (Math.abs(b.driftPct) < minAbsPct) continue;
    if (!best || Math.abs(b.driftPct) > Math.abs(best.driftPct)) best = b;
  }
  return best;
}
