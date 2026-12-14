/**
 * 주문 전 리스크 사전검사 — 타입 정의.
 *
 * 근거: freqtrade 의 주문 전 사전검사(잔고·최소주문·수수료)와 "드라이런 기본" 운영 규칙을
 * ApexQuant 구조에 맞게 옮긴 것(2026-12-14). 코드는 옮기지 않고 규칙만 자체 구현했다.
 *
 * 이 모듈은 순수 계산만 한다(네트워크·파일 없음). 브로커 상태(주문가능수량·미체결)는
 * 호출부가 읽어서 넣어 준다 — 그래야 거부 사유를 테스트로 고정할 수 있다.
 */

/** 주문이 막힌 이유 — 로그·Actions 요약·상태 파일에 그대로 남긴다. */
export type RiskRejectCode =
  /** TRADE_MODE=LIVE 인데 명시적 확인(LIVE_CONFIRM)이 없다. */
  | 'LIVE_NOT_CONFIRMED'
  /** 킬 스위치가 켜져 있다. */
  | 'KILL_SWITCH'
  /** 수량·가격·금액이 0 이하이거나 단위가 틀렸다. */
  | 'INVALID_ORDER'
  /** 거래소 호가단위에 맞지 않는 가격(반올림이 꺼져 있을 때). */
  | 'PRICE_NOT_ON_TICK'
  /** 기준가 대비 너무 벌어진 지정가(오타·급등락 방어). */
  | 'PRICE_BAND'
  /** 최소 주문금액 미만. */
  | 'BELOW_MIN_NOTIONAL'
  /** 1회 주문 상한 초과. */
  | 'ABOVE_MAX_ORDER_NOTIONAL'
  /** 1회 최대 수량 초과. */
  | 'ABOVE_MAX_ORDER_QTY'
  /** 종목 비중 상한 초과. */
  | 'ABOVE_SYMBOL_WEIGHT'
  /** 하루 최대 주문 건수 초과. */
  | 'DAILY_ORDER_LIMIT'
  /** 하루 최대 주문 금액 초과. */
  | 'DAILY_NOTIONAL_LIMIT'
  /** 같은 종목에 같은 방향 미체결 주문이 이미 있다. */
  | 'DUPLICATE_OPEN_ORDER'
  /** 브로커 주문가능수량보다 많이 주문하려 했다. */
  | 'ORDERABLE_QTY_EXCEEDED'
  /** 주문가능수량을 확인하지 못했다(확인 필수 모드). */
  | 'ORDERABLE_UNAVAILABLE'
  /** 보유 수량보다 많이 팔려고 했다. */
  | 'INSUFFICIENT_POSITION'
  /** 현금보다 큰 매수. */
  | 'INSUFFICIENT_CASH';

/** 통과 가능한 주문으로 정규화한 값(호가단위 반올림 반영). */
export interface RiskLimits {
  /** 최소 주문금액(USD). 기본 10. */
  minOrderNotionalUsd: number;
  /** 1회 주문 상한(USD). 0 이면 상한 없음. */
  maxOrderNotionalUsd: number;
  /** 1회 최대 수량. 0 이면 상한 없음. */
  maxOrderQty: number;
  /** 하루 최대 주문 건수. 0 이면 상한 없음. */
  maxDailyOrders: number;
  /** 하루 최대 주문 금액(USD). 0 이면 상한 없음. */
  maxDailyNotionalUsd: number;
  /** 종목 1개 비중 상한(0~1). 0 이면 검사 안 함. */
  maxSymbolWeight: number;
  /** 기준가 대비 지정가 허용 폭(0.05 = ±5%). 0 이면 검사 안 함. */
  priceBandPct: number;
  /** 호가단위 처리 — snap: 반올림, reject: 거부. */
  tickRounding: 'snap' | 'reject';
  /** 실계좌에서 주문가능수량 확인이 실패하면 주문을 막는다. */
  requireOrderableQty: boolean;
  /** 운영 킬 스위치 — 켜져 있으면 모든 주문을 막는다. */
  killSwitch: boolean;
}

export const DEFAULT_RISK_LIMITS: RiskLimits = {
  minOrderNotionalUsd: 10,
  maxOrderNotionalUsd: 0,
  maxOrderQty: 0,
  maxDailyOrders: 20,
  maxDailyNotionalUsd: 0,
  maxSymbolWeight: 0,
  priceBandPct: 0.05,
  tickRounding: 'snap',
  requireOrderableQty: true,
  killSwitch: false,
};

/** 브로커가 알려 주는 미체결 주문(중복 주문 방지용). */
export interface OpenOrderInfo {
  ticker: string;
  side: 'BUY' | 'SELL';
  qty: number;
  price?: number;
  orderId?: string;
}

/** 하루 주문 카운터 — 상태 파일에 저장해 다음 실행으로 이어진다. */
export interface RiskLedger {
  /** 'YYYY-MM-DD' (미국장이면 ET 날짜). */
  day: string;
  orders: number;
  notionalUsd: number;
}

export function emptyLedger(day: string): RiskLedger {
  return { day, orders: 0, notionalUsd: 0 };
}

/** 검사할 주문 — 실행 직전 형태(수량·가격·금액). */
export interface RiskOrderInput {
  ticker: string;
  side: 'BUY' | 'SELL';
  /** 정수 주(해외 주식). 없으면 금액으로 계산한 값이 들어온다. */
  qty?: number;
  price: number;
  notional: number;
  /** 시세 기준가 — 지정가 밴드 검사용. 없으면 price. */
  referencePrice?: number;
  /** 'US' | 'KR' — 호가단위 사다리가 다르다. 기본 US. */
  market?: 'US' | 'KR';
  /** 브로커가 정수 주만 받는가(KIS 해외/국내). true 면 수량을 내림해 검사한다. */
  integerQty?: boolean;
}

export interface RiskContext {
  mode: 'DRY_RUN' | 'LIVE';
  /** LIVE 에서 사용자가 명시적으로 확인했는가(TRADE_MODE=LIVE + LIVE_CONFIRM=1). */
  liveConfirmed: boolean;
  /** 실계좌(진짜 돈)인가 — 모의계좌는 확인 필수가 아니다. */
  realMoney?: boolean;
  navUsd: number;
  cashUsd: number;
  /** 해당 종목 보유 수량(매도 검증). 모르면 undefined → 검사 생략. */
  heldQty?: number;
  /** 해당 종목 보유 평가액(USD) — 종목 비중 상한 검사용. 모르면 0. */
  heldValueUsd?: number;
  /** 브로커 주문가능수량. null = 조회했지만 못 읽음, undefined = 조회 안 함. */
  orderableQty?: number | null;
  /** 미체결 주문(중복 방지). */
  openOrders?: OpenOrderInfo[];
  ledger?: RiskLedger;
}

export interface RiskDecision {
  allowed: boolean;
  code?: RiskRejectCode;
  /** 사람이 읽는 한 줄 사유(로그·요약용). */
  detail: string;
  /** 통과 시 정규화된 값(호가단위 반올림 결과). */
  qty?: number;
  price?: number;
  notional?: number;
}

export function reject(code: RiskRejectCode, detail: string): RiskDecision {
  return { allowed: false, code, detail };
}
