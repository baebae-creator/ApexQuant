/**
 * 주문 전 리스크 게이트 — 잔고·최소주문·호가단위·수량·일일 한도·중복주문을 한 곳에서 검사한다.
 *
 * 실행 경로 어디서든(러너·CLI·앱) 주문 직전에 `evaluateRisk` 하나만 통과하면 되고,
 * 거부는 사유 코드와 함께 돌아온다. 순수 함수라 단위 테스트로 전부 고정할 수 있다.
 *
 * 검사 순서는 "돈이 나가기 전에 알 수 있는 것부터"다:
 *   모드 확인 → 킬 스위치 → 값 유효성 → 호가단위 → 가격 밴드 → 최소/최대 금액·수량
 *   → 종목 비중 → 일일 한도 → 중복 미체결 → 주문가능수량(브로커) → 현금/보유
 */
import {
  DEFAULT_RISK_LIMITS,
  emptyLedger,
  reject,
  type OpenOrderInfo,
  type RiskContext,
  type RiskDecision,
  type RiskLedger,
  type RiskLimits,
  type RiskOrderInput,
} from './types';

/** 미국 주식 호가단위 — $1 이상 1¢, $1 미만 0.0001¢ 단위(0.0001달러). */
export function usTickSize(price: number): number {
  return price >= 1 ? 0.01 : 0.0001;
}

/** 한국 주식 호가단위 — 2023-01-25 이후 통합 사다리. */
export function krTickSize(price: number): number {
  if (price < 2_000) return 1;
  if (price < 5_000) return 5;
  if (price < 20_000) return 10;
  if (price < 50_000) return 50;
  if (price < 200_000) return 100;
  if (price < 500_000) return 500;
  return 1_000;
}

export function tickSizeFor(market: 'US' | 'KR', price: number): number {
  return market === 'KR' ? krTickSize(price) : usTickSize(price);
}

/** 호가단위에 맞는가(부동소수 오차 허용). */
export function isOnTick(price: number, tick: number): boolean {
  if (!(tick > 0)) return false;
  const steps = price / tick;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
}

/** 호가단위로 반올림 — 매수는 위로(체결 우선), 매도는 아래로. */
export function snapToTick(price: number, tick: number, side: 'BUY' | 'SELL'): number {
  if (!(tick > 0)) return price;
  const steps = price / tick;
  const rounded = side === 'BUY' ? Math.ceil(steps - 1e-9) : Math.floor(steps + 1e-9);
  const out = rounded * tick;
  // 0.1+0.2 오차 정리 — 틱의 소수 자릿수로 맞춘다.
  const decimals = Math.max(0, Math.round(-Math.log10(tick)));
  return Number(out.toFixed(decimals));
}

/** 같은 종목·같은 방향 미체결 주문이 있는가. */
export function findDuplicate(
  order: Pick<RiskOrderInput, 'ticker' | 'side'>,
  open: OpenOrderInfo[] | undefined,
): OpenOrderInfo | undefined {
  if (!open?.length) return undefined;
  const ticker = order.ticker.trim().toUpperCase();
  return open.find((o) => o.ticker.trim().toUpperCase() === ticker && o.side === order.side && o.qty > 0);
}

/** 일일 카운터가 오늘 것이 아니면 0으로 되돌린다. */
export function rollLedger(ledger: RiskLedger | undefined, day: string): RiskLedger {
  if (!ledger || ledger.day !== day) return emptyLedger(day);
  return ledger;
}

/**
 * 주문 1건 검사. 통과하면 정규화된 가격·수량·금액을 함께 돌려준다.
 *
 * `ctx.mode === 'LIVE'` 이고 `liveConfirmed === false` 이면 무조건 막는다 —
 * TRADE_MODE 만 LIVE 로 바꾸고 확인 절차를 건너뛰는 사고를 코드 레벨에서 막기 위해서다.
 */
export function evaluateRisk(
  order: RiskOrderInput,
  ctx: RiskContext,
  limits: RiskLimits = DEFAULT_RISK_LIMITS,
): RiskDecision {
  // 1) 모드 확인 — 실계좌는 환경변수 + 명시 확인이 모두 있어야 한다.
  if (ctx.mode === 'LIVE' && !ctx.liveConfirmed && (ctx.realMoney ?? true)) {
    return reject('LIVE_NOT_CONFIRMED', 'TRADE_MODE=LIVE 이지만 명시적 확인(LIVE_CONFIRM)이 없어 주문을 막았습니다.');
  }
  if (limits.killSwitch) {
    return reject('KILL_SWITCH', '킬 스위치가 켜져 있어 주문을 막았습니다(RISK_KILL_SWITCH=1).');
  }

  // 2) 값 유효성
  const market = order.market ?? 'US';
  const priceIn = Number(order.price);
  const qtyIn = order.qty === undefined ? undefined : Math.floor(Number(order.qty));
  const notionalIn = Number(order.notional);
  if (!(priceIn > 0) || !Number.isFinite(priceIn)) {
    return reject('INVALID_ORDER', `${order.ticker}: 가격이 0 이하입니다(${order.price}).`);
  }
  if (qtyIn !== undefined && !(qtyIn >= 1)) {
    return reject('INVALID_ORDER', `${order.ticker}: 수량이 1주 미만입니다(${order.qty}).`);
  }
  if (qtyIn === undefined && !(notionalIn > 0)) {
    return reject('INVALID_ORDER', `${order.ticker}: 주문 금액이 0 이하입니다(${order.notional}).`);
  }

  // 3) 호가단위
  const tick = tickSizeFor(market, priceIn);
  let price = priceIn;
  if (!isOnTick(priceIn, tick)) {
    if (limits.tickRounding === 'reject') {
      return reject('PRICE_NOT_ON_TICK', `${order.ticker}: ${priceIn} 는 호가단위 ${tick} 에 맞지 않습니다.`);
    }
    price = snapToTick(priceIn, tick, order.side);
    if (!(price > 0)) return reject('INVALID_ORDER', `${order.ticker}: 호가단위 반올림 후 가격이 0이 됩니다.`);
  }

  // 4) 가격 밴드 — 기준가에서 너무 벌어진 지정가(오타·급등락 방어)
  if (limits.priceBandPct > 0) {
    const ref = Number(order.referencePrice ?? priceIn);
    if (ref > 0) {
      const dev = Math.abs(price / ref - 1);
      if (dev > limits.priceBandPct) {
        return reject(
          'PRICE_BAND',
          `${order.ticker}: 지정가 ${price} 가 기준가 ${ref} 대비 ${(dev * 100).toFixed(1)}% 벌어졌습니다(한도 ${(limits.priceBandPct * 100).toFixed(0)}%).`,
        );
      }
    }
  }

  // 5) 수량·금액 — KIS 처럼 정수 주만 받는 브로커면 내림해서 실제 나갈 수량으로 본다.
  const integer = order.integerQty ?? qtyIn !== undefined;
  const qty = qtyIn ?? (integer ? Math.floor(notionalIn / price) : undefined);
  if (integer && !((qty ?? 0) >= 1)) {
    return reject('BELOW_MIN_NOTIONAL', `${order.ticker}: 1주($${price})보다 주문 금액($${notionalIn})이 작습니다.`);
  }
  const notional = qty !== undefined ? Math.round(qty * price * 100) / 100 : notionalIn;
  if (notional < limits.minOrderNotionalUsd) {
    return reject(
      'BELOW_MIN_NOTIONAL',
      `${order.ticker}: 주문 금액 $${notional} 가 최소 $${limits.minOrderNotionalUsd} 미만입니다.`,
    );
  }
  if (limits.maxOrderNotionalUsd > 0 && notional > limits.maxOrderNotionalUsd) {
    return reject(
      'ABOVE_MAX_ORDER_NOTIONAL',
      `${order.ticker}: 주문 금액 $${notional} 가 1회 상한 $${limits.maxOrderNotionalUsd} 를 넘습니다.`,
    );
  }
  if (limits.maxOrderQty > 0 && qty !== undefined && qty > limits.maxOrderQty) {
    return reject('ABOVE_MAX_ORDER_QTY', `${order.ticker}: 수량 ${qty}주가 1회 상한 ${limits.maxOrderQty}주를 넘습니다.`);
  }
  if (order.side === 'BUY' && limits.maxSymbolWeight > 0 && ctx.navUsd > 0) {
    const heldValue = Number(ctx.heldValueUsd ?? 0);
    const after = (heldValue + notional) / ctx.navUsd;
    if (after > limits.maxSymbolWeight + 1e-9) {
      return reject(
        'ABOVE_SYMBOL_WEIGHT',
        `${order.ticker}: 주문 후 비중 ${(after * 100).toFixed(1)}% 가 종목 상한 ${(limits.maxSymbolWeight * 100).toFixed(0)}% 를 넘습니다.`,
      );
    }
  }

  // 6) 일일 한도
  const ledger = ctx.ledger;
  if (limits.maxDailyOrders > 0 && ledger && ledger.orders >= limits.maxDailyOrders) {
    return reject(
      'DAILY_ORDER_LIMIT',
      `오늘 주문 ${ledger.orders}건으로 일일 상한 ${limits.maxDailyOrders}건에 도달했습니다.`,
    );
  }
  if (limits.maxDailyNotionalUsd > 0 && ledger && ledger.notionalUsd + notional > limits.maxDailyNotionalUsd) {
    return reject(
      'DAILY_NOTIONAL_LIMIT',
      `오늘 주문 $${Math.round(ledger.notionalUsd)} + $${notional} 가 일일 상한 $${limits.maxDailyNotionalUsd} 를 넘습니다.`,
    );
  }

  // 7) 중복 주문 — 같은 종목 같은 방향 미체결이 있으면 재시도 사고로 본다.
  const dup = findDuplicate(order, ctx.openOrders);
  if (dup) {
    return reject(
      'DUPLICATE_OPEN_ORDER',
      `${order.ticker}: 같은 방향 미체결 주문이 이미 있습니다(${dup.side} ${dup.qty}주${dup.orderId ? ` · ${dup.orderId}` : ''}).`,
    );
  }

  // 8) 브로커 주문가능수량 — 읽었으면 반드시 비교하고, 못 읽었으면 정책을 따른다.
  if (order.side === 'BUY') {
    if (ctx.orderableQty === null) {
      // 실계좌(진짜 돈)에서만 '확인 실패 = 차단'을 강제한다. 모의계좌는 API 가 없을 수 있다.
      if (limits.requireOrderableQty && (ctx.realMoney ?? true)) {
        return reject('ORDERABLE_UNAVAILABLE', `${order.ticker}: 브로커 주문가능수량을 확인하지 못해 주문을 막았습니다.`);
      }
    } else if (typeof ctx.orderableQty === 'number' && qty !== undefined && qty > ctx.orderableQty) {
      return reject(
        'ORDERABLE_QTY_EXCEEDED',
        `${order.ticker}: ${qty}주 주문이 주문가능수량 ${ctx.orderableQty}주를 넘습니다.`,
      );
    }
    const cashCap = Number(ctx.cashUsd ?? 0);
    if (!(cashCap > 0) || notional > cashCap + 1e-6) {
      return reject('INSUFFICIENT_CASH', `${order.ticker}: 주문 $${notional} 가 현금 $${Math.round(cashCap)} 를 넘습니다.`);
    }
  } else if (typeof ctx.heldQty === 'number' && qty !== undefined && qty > ctx.heldQty) {
    return reject('INSUFFICIENT_POSITION', `${order.ticker}: ${qty}주 매도가 보유 ${ctx.heldQty}주를 넘습니다.`);
  }

  return { allowed: true, detail: 'ok', qty, price, notional };
}

/**
 * 러너가 쓰는 상태 있는 게이트 — 일일 카운터를 들고 다니며 통과한 주문만 센다.
 * 거부된 주문은 카운터에 들어가지 않는다(막힌 주문이 한도를 태우면 재시도가 영영 막힌다).
 */
export class RiskGate {
  private ledger: RiskLedger;

  constructor(
    readonly limits: RiskLimits = DEFAULT_RISK_LIMITS,
    day: string = new Date().toISOString().slice(0, 10),
    ledger?: RiskLedger,
  ) {
    this.ledger = rollLedger(ledger, day);
  }

  get state(): RiskLedger {
    return { ...this.ledger };
  }

  /** 날짜가 바뀌면 카운터를 새로 시작한다. */
  roll(day: string): RiskLedger {
    this.ledger = rollLedger(this.ledger, day);
    return this.state;
  }

  check(order: RiskOrderInput, ctx: Omit<RiskContext, 'ledger'>): RiskDecision {
    const decision = evaluateRisk(order, { ...ctx, ledger: this.ledger }, this.limits);
    if (decision.allowed) {
      this.ledger.orders += 1;
      this.ledger.notionalUsd = Math.round((this.ledger.notionalUsd + (decision.notional ?? 0)) * 100) / 100;
    }
    return decision;
  }
}

/** 환경변수 → 리스크 한도. 값이 없거나 이상하면 기본값을 쓴다. */
export function riskLimitsFromEnv(
  env: Record<string, string | undefined>,
  base: RiskLimits = DEFAULT_RISK_LIMITS,
): RiskLimits {
  const num = (name: string, fallback: number): number => {
    const raw = env[name];
    if (raw === undefined || raw === '') return fallback;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  const flag = (name: string, fallback: boolean): boolean => {
    const raw = (env[name] ?? '').trim().toLowerCase();
    if (!raw) return fallback;
    return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'y';
  };
  return {
    minOrderNotionalUsd: num('MIN_ORDER_USD', base.minOrderNotionalUsd),
    maxOrderNotionalUsd: num('MAX_ORDER_USD', base.maxOrderNotionalUsd),
    maxOrderQty: num('MAX_ORDER_QTY', base.maxOrderQty),
    maxDailyOrders: num('MAX_DAILY_ORDERS', base.maxDailyOrders),
    maxDailyNotionalUsd: num('MAX_DAILY_NOTIONAL_USD', base.maxDailyNotionalUsd),
    maxSymbolWeight: num('MAX_SYMBOL_WEIGHT', base.maxSymbolWeight),
    priceBandPct: num('MAX_PRICE_BAND_PCT', base.priceBandPct),
    tickRounding: (env.TICK_ROUNDING ?? '').toLowerCase() === 'reject' ? 'reject' : base.tickRounding,
    requireOrderableQty: flag('REQUIRE_ORDERABLE', base.requireOrderableQty),
    killSwitch: flag('RISK_KILL_SWITCH', base.killSwitch),
  };
}

/** LIVE 실행에 필요한 명시적 확인 — TRADE_MODE=LIVE 와 이 값이 모두 있어야 실주문이 나간다. */
export function isLiveConfirmed(env: Record<string, string | undefined>): boolean {
  const raw = (env.LIVE_CONFIRM ?? env.CONFIRM_LIVE ?? '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'i-understand-the-risk';
}
