/**
 * BYO-API 브로커 어댑터 계약.
 *
 * 앱은 주문 의도(OrderIntent)만 만들고, 어댑터가 증권사 REST 로 옮긴다.
 * 키가 없거나 형식이 틀리면 네트워크를 타지 않고 QUEUED/INVALID 로 돌려준다.
 */
export type BrokerId = 'ALPACA_PAPER' | 'ALPACA_LIVE' | 'KIS_PAPER' | 'KIS_LIVE';

export type { OpenOrderInfo } from '../risk/types';
import type { OpenOrderInfo } from '../risk/types';

export interface OrderIntent {
  broker: BrokerId;
  ticker: string;
  side: 'BUY' | 'SELL';
  notionalAmount: number;
  track: string;
  reason: string;
  /** 주 수량을 직접 지정할 때(정수 주 — KIS 해외는 소수점 불가). 없으면 금액으로 계산한다. */
  qty?: number;
  /** KIS 해외 지정가를 직접 지정할 때. 없으면 현재가 ±버퍼로 만든다. */
  limitPrice?: number;
  /** KIS 해외 거래소 코드 힌트(NASD/NYSE/AMEX). 없으면 시세 조회로 찾는다. */
  exchange?: string;
}

export type OrderStatus = 'SUBMITTED' | 'QUEUED' | 'INVALID' | 'REJECTED';

export interface OrderResult {
  ok: boolean;
  status: OrderStatus;
  broker: BrokerId;
  orderId?: string;
  message: string;
  /** 감사용 — 실제로 보낸 수량·가격(모의/실전 공통). */
  qty?: number;
  price?: number;
  notional?: number;
}

export interface BrokerAdapter {
  readonly broker: BrokerId;
  submitOrder(intent: OrderIntent): Promise<OrderResult>;
}

// ---------------------------------------------------------------------------
// 리스크 계층이 쓰는 부가 조회 — 어댑터가 지원하면 주문 전에 실제로 확인한다.
//   · 주문가능수량(KIS: 해외 psamount / 국내 psbl-order)
//   · 미체결 주문(KIS: 해외 nccs / Alpaca: GET /v2/orders?status=open)
// 지원하지 않는 브로커는 이 인터페이스를 구현하지 않는다 → 게이트가 '조회 불가'로 처리한다.
// ---------------------------------------------------------------------------
export interface OrderableRequest {
  ticker: string;
  side: 'BUY' | 'SELL';
  /** 지정가(또는 기준가). 주문가능수량 계산에 쓰인다. */
  price: number;
  /** KIS 해외 거래소 힌트(NASD/NYSE/AMEX). */
  exchange?: string;
}

export interface OrderableInfo {
  /** 주문가능 수량(정수 주). */
  qty: number;
  /** 주문가능 금액(USD/KRW). 모르면 undefined. */
  notional?: number;
  /** 실제로 사용한 거래소 코드(NASD 등). */
  exchange?: string;
  /** 어느 필드에서 읽었는지(감사 로그용). */
  source: string;
}

export interface BrokerRiskCapabilities {
  /** 주문가능수량. 실패하면 ok:false + error. */
  getOrderableQty(req: OrderableRequest): Promise<{ ok: boolean; info?: OrderableInfo; error?: string }>;
  /** 미체결 주문. 실패하면 ok:false (게이트는 중복 검사를 건너뛰고 경고를 남긴다). */
  getOpenOrders(ticker?: string): Promise<{ ok: boolean; orders: OpenOrderInfo[]; error?: string }>;
}

/** 런타임 판별 — 어댑터가 리스크 조회를 지원하는가. */
export function hasRiskCapabilities(adapter: unknown): adapter is BrokerAdapter & BrokerRiskCapabilities {
  const a = adapter as Partial<BrokerRiskCapabilities> | null;
  return !!a && typeof a.getOrderableQty === 'function' && typeof a.getOpenOrders === 'function';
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
