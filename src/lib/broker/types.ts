/**
 * BYO-API 브로커 어댑터 계약.
 *
 * 앱은 주문 의도(OrderIntent)만 만들고, 어댑터가 증권사 REST 로 옮긴다.
 * 키가 없거나 형식이 틀리면 네트워크를 타지 않고 QUEUED/INVALID 로 돌려준다.
 */
export type BrokerId = 'ALPACA_PAPER' | 'ALPACA_LIVE' | 'KIS_PAPER' | 'KIS_LIVE';

export interface OrderIntent {
  broker: BrokerId;
  ticker: string;
  side: 'BUY' | 'SELL';
  notionalAmount: number;
  track: string;
  reason: string;
}

export type OrderStatus = 'SUBMITTED' | 'QUEUED' | 'INVALID' | 'REJECTED';

export interface OrderResult {
  ok: boolean;
  status: OrderStatus;
  broker: BrokerId;
  orderId?: string;
  message: string;
}

export interface BrokerAdapter {
  readonly broker: BrokerId;
  submitOrder(intent: OrderIntent): Promise<OrderResult>;
}

export function isLiveBroker(broker: BrokerId): boolean {
  return broker === 'ALPACA_LIVE' || broker === 'KIS_LIVE';
}

/** 어댑터 공통 — 응답 본문을 안전하게 읽는다(비밀값은 로그에 남기지 않는다). */
export async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const text = await res.text();
    if (!text) return null;
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  ms = 12_000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function describeError(e: unknown, status?: number): string {
  if (status) return `HTTP ${status}`;
  if (e instanceof Error) {
    if (e.name === 'AbortError') return 'Request timed out';
    return e.message;
  }
  return 'Network error';
}
