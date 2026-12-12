/** ApexQuant Pro 플랜과 데모 결제. 실제 청구는 스토어 빌드에서 붙인다. */
export type PlanId = 'monthly' | 'yearly' | 'lifetime';

export interface Plan {
  id: PlanId;
  labelKey: string;
  priceUsd: number;
  perKey: 'pro.perMonth' | 'pro.perYear' | 'pro.once';
  badgeKey?: string;
  trialDays: number;
}

export const PLANS: Plan[] = [
  { id: 'monthly', labelKey: 'pro.monthly', priceUsd: 4.99, perKey: 'pro.perMonth', trialDays: 7 },
  { id: 'yearly', labelKey: 'pro.yearly', priceUsd: 29.99, perKey: 'pro.perYear', badgeKey: 'pro.save50', trialDays: 7 },
  { id: 'lifetime', labelKey: 'pro.lifetime', priceUsd: 59.99, perKey: 'pro.once', trialDays: 0 },
];

export const PLAN_BY_ID: Record<PlanId, Plan> = Object.fromEntries(
  PLANS.map((p) => [p.id, p]),
) as Record<PlanId, Plan>;

export const YEARLY_LIST_USD = 59.88;

/** 데모 빌드 — 실제 결제 없이 이 기기에서만 Pro 를 켠다. */
export async function purchaseDemoPro(): Promise<'ok'> {
  await new Promise((r) => setTimeout(r, 450));
  return 'ok';
}
