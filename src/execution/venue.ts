/**
 * 실행 계층(execution adapter) — 전략 신호를 주문으로 옮기는 얇은 집합층.
 *
 *   전략(Triple/AllIn)  →  리스크 게이트(src/lib/risk)  →  ExecutionVenue  →  브로커 REST
 *
 * 지금 붙어 있는 venue 는 셋이다.
 *   · DryRunVenue   : 아무것도 보내지 않고 기록만(기본값)
 *   · BrokerVenue   : 기존 BYO-API 어댑터(KIS/Alpaca)를 감싼다. 리스크 조회(주문가능수량·미체결)도 중계.
 *   · LeanVenue     : LEAN/QuantConnect 로 갈아탈 자리(아직 미구현 — 붙이지 않고 호출하면 명확히 실패)
 *
 * LEAN 이식은 과한 작업이라 하지 않는다(2026-12-14 판단). 대신 이 경계만 유지하면
 * 나중에 LEAN 을 서버 실행 엔진으로 붙일 때 전략·리스크 코드를 그대로 재사용할 수 있다.
 */
import type {
  BrokerAdapter,
  BrokerRiskCapabilities,
  OpenOrderInfo,
  OrderableInfo,
  OrderableRequest,
} from '../lib/broker';
import { hasRiskCapabilities } from '../lib/broker';
import type { BrokerProvider } from '../lib/autoTrade/runner';

export interface VenueOrder {
  ticker: string;
  side: 'BUY' | 'SELL';
  /** 정수 주. 없으면 브로커가 금액으로 계산한다(Alpaca notional). */
  qty?: number;
  notional: number;
  price: number;
  /** KIS 해외 지정가(직접 지정). 없으면 브로커가 ±버퍼로 만든다. */
  limitPrice?: number;
  exchange?: string;
  track: string;
  reason: string;
}

export interface VenueResult {
  ok: boolean;
  status: 'SUBMITTED' | 'QUEUED' | 'INVALID' | 'REJECTED' | 'SIMULATED';
  message: string;
  orderId?: string;
  qty?: number;
  price?: number;
  notional?: number;
}

export interface ExecutionVenue {
  readonly name: string;
  /** 실주문이 실제 계좌로 나가는가. */
  readonly live: boolean;
  /** 정수 주만 받는 브로커인가(KIS=true, Alpaca=false). */
  readonly integerShares: boolean;
  submit(order: VenueOrder): Promise<VenueResult>;
  orderableQty?(req: OrderableRequest): Promise<{ ok: boolean; info?: OrderableInfo; error?: string }>;
  openOrders?(ticker?: string): Promise<{ ok: boolean; orders: OpenOrderInfo[]; error?: string }>;
}

/** 드라이런 — 주문을 보내지 않고 기록만 남긴다. 모든 실행의 기본값. */
export class DryRunVenue implements ExecutionVenue {
  readonly name = 'dry-run';
  readonly live = false;
  readonly integerShares = false;
  async submit(order: VenueOrder): Promise<VenueResult> {
    return {
      ok: true,
      status: 'SIMULATED',
      message: `DRY_RUN — ${order.side} ${order.ticker} $${order.notional} 주문을 보내지 않았습니다.`,
      qty: order.qty,
      price: order.price,
      notional: order.notional,
    };
  }
}

/** 기존 브로커 어댑터(KIS/Alpaca)를 venue 로 감싼다. 리스크 조회도 함께 넘긴다. */
export class BrokerVenue implements ExecutionVenue {
  readonly name: string;
  readonly live: boolean;
  readonly integerShares: boolean;
  private readonly caps: (BrokerAdapter & BrokerRiskCapabilities) | null;

  constructor(private readonly adapter: BrokerAdapter) {
    this.name = adapter.broker.toLowerCase();
    this.live = adapter.broker === 'KIS_LIVE' || adapter.broker === 'ALPACA_LIVE';
    this.integerShares = adapter.broker.startsWith('KIS');
    this.caps = hasRiskCapabilities(adapter) ? adapter : null;
  }

  async submit(order: VenueOrder): Promise<VenueResult> {
    const r = await this.adapter.submitOrder({
      broker: this.adapter.broker,
      ticker: order.ticker,
      side: order.side,
      notionalAmount: order.notional,
      qty: order.qty,
      limitPrice: order.limitPrice,
      exchange: order.exchange,
      track: order.track,
      reason: order.reason,
    });
    return {
      ok: r.ok,
      status: r.status,
      message: r.message,
      orderId: r.orderId,
      qty: r.qty,
      price: r.price,
      notional: r.notional,
    };
  }

  async orderableQty(req: OrderableRequest) {
    if (!this.caps) return { ok: false, error: `${this.name}: 주문가능수량 조회 미지원` };
    return this.caps.getOrderableQty(req);
  }

  async openOrders(ticker?: string) {
    if (!this.caps) return { ok: false, orders: [], error: `${this.name}: 미체결 조회 미지원` };
    return this.caps.getOpenOrders(ticker);
  }
}

/**
 * LEAN/QuantConnect 집합 지점 — 아직 붙이지 않았다.
 * 붙일 때 필요한 매핑(주문 타입·상태 코드·체결 모델)만 여기 적어 두고, 호출되면 명확히 실패한다.
 */
export class LeanVenue implements ExecutionVenue {
  readonly name = 'lean';
  readonly live = true;
  readonly integerShares = true;
  async submit(): Promise<VenueResult> {
    throw new Error(
      'LeanVenue 는 아직 연결되지 않았습니다. LEAN 서버(도커)와 알고리즘 배포 경로를 먼저 붙이고, ' +
        'VenueOrder → LEAN OrderTicket 매핑(지정가/시장가·TimeInForce)을 채우세요.',
    );
  }
}

/** 테스트·주입용 — 임의 함수를 venue 로 감싼다. */
export function venueFromSubmit(
  submit: (order: VenueOrder) => Promise<VenueResult>,
  opts: { name?: string; live?: boolean; integerShares?: boolean } = {},
): ExecutionVenue {
  return {
    name: opts.name ?? 'injected',
    live: opts.live ?? false,
    integerShares: opts.integerShares ?? false,
    submit,
  };
}

/** provider + 어댑터 → 실행 venue. 어댑터가 없으면 드라이런. */
export function resolveVenue(provider: BrokerProvider, adapter?: BrokerAdapter | null): ExecutionVenue {
  if (!adapter) return new DryRunVenue();
  if (provider === 'kis_live' || provider === 'kis_paper' || provider === 'alpaca_live' || provider === 'alpaca_paper') {
    if ((provider === 'kis_live' || provider === 'alpaca_live') && !(adapter.broker === 'KIS_LIVE' || adapter.broker === 'ALPACA_LIVE')) {
      // provider 는 실계좌인데 어댑터가 모의계좌면 조용히 넘기지 않는다.
      throw new Error(`venue 불일치: provider=${provider} 인데 어댑터는 ${adapter.broker} 입니다.`);
    }
    return new BrokerVenue(adapter);
  }
  return new DryRunVenue();
}

export { hasRiskCapabilities } from '../lib/broker';
