/**
 * 자산 배분 — 주식(구루 클론)과 현금 두 바구니.
 *
 * 앱에는 방어 슬리브가 없다(2026-12-17). 사용자가 고른 **투자 비중(%)** 이 곧 주식 목표 비중이고,
 * 나머지는 SGOV·GLD 없이 순수 현금(USD)으로 남는다. 그래서 바구니는 둘뿐이고 합은 100이다.
 */
export type AllocationKey = 'stock' | 'cash';

export interface AllocationBucket {
  key: AllocationKey;
  value: number;
  /** 현재 비중(%) — 총자산 대비. */
  currentPct: number;
  /** 목표 비중(%). 두 바구니의 합은 100. */
  targetPct: number;
  /** 현재 − 목표(%p). 양수면 목표 초과. */
  driftPct: number;
}

export interface AllocationInput {
  nav: number;
  stockValue: number;
  cashValue: number;
  /** 투자 비중(%) — 내 자금 중 구루 전략에 넣는 비율. */
  investPct: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const safe = (v: number) => (Number.isFinite(v) ? v : 0);

/** 두 바구니의 현재 비중과 목표 비중. 목표의 합은 100 이다. */
export function allocationPlan(input: AllocationInput): AllocationBucket[] {
  const total = Math.max(0, safe(input.nav));
  const stockTarget = clamp(Math.round(safe(input.investPct)), 0, 100);
  const cashTarget = 100 - stockTarget;
  const rows: { key: AllocationKey; value: number; targetPct: number }[] = [
    { key: 'stock', value: Math.max(0, safe(input.stockValue)), targetPct: stockTarget },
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
