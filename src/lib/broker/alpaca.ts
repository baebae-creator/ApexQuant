/**
 * Alpaca Markets BYO-API 어댑터.
 *  · ALPACA_PAPER → https://paper-api.alpaca.markets
 *  · ALPACA_LIVE  → https://api.alpaca.markets
 *  · 시세       → https://data.alpaca.markets
 *  · 헤더: APCA-API-KEY-ID / APCA-API-SECRET-KEY
 *
 * 주문은 기본적으로 notional 시장가. 소수점 매매가 안 되는 종목은
 * 최신 체결가로 정수 주 수를 계산해 qty 주문으로 내려간다.
 * 키가 없으면 네트워크를 타지 않고 QUEUED.
 */
import {
  type BrokerAdapter,
  type BrokerId,
  type BrokerRiskCapabilities,
  type OpenOrderInfo,
  type OrderIntent,
  type OrderResult,
  type OrderableInfo,
  type OrderableRequest,
  describeError,
  readJson,
} from './types';

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

async function timedFetch(f: FetchFn, url: string, init: RequestInit = {}, ms = 12_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await f(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export interface AlpacaAccount {
  equity: number;
  cash: number;
  buyingPower: number;
  currency: string;
  status: string;
}

export interface AlpacaPosition {
  symbol: string;
  qty: number;
  avgEntryPrice: number;
  marketValue: number;
  unrealizedPl: number;
}

export interface AlpacaAsset {
  symbol: string;
  fractionable: boolean;
  tradable: boolean;
  status: string;
  exchange: string;
}

export interface AlpacaClock {
  isOpen: boolean;
  nextOpen: string;
  nextClose: string;
  timestamp: string;
}

export class AlpacaByoAdapter implements BrokerAdapter, BrokerRiskCapabilities {
  readonly broker: BrokerId;
  private readonly baseUrl: string;
  private readonly dataUrl = 'https://data.alpaca.markets';
  private readonly assetCache = new Map<string, AlpacaAsset | null>();

  constructor(
    private readonly mode: 'paper' | 'live',
    private readonly keyId: string,
    private readonly secretKey: string,
    private readonly fetchImpl: FetchFn = (url, init) => fetch(url, init),
  ) {
    this.broker = mode === 'live' ? 'ALPACA_LIVE' : 'ALPACA_PAPER';
    this.baseUrl = mode === 'live' ? 'https://api.alpaca.markets' : 'https://paper-api.alpaca.markets';
  }

  get hasKeys(): boolean {
    return this.keyId.trim().length > 0 && this.secretKey.trim().length > 0;
  }

  private headers(): Record<string, string> {
    return {
      'APCA-API-KEY-ID': this.keyId.trim(),
      'APCA-API-SECRET-KEY': this.secretKey.trim(),
      'Content-Type': 'application/json',
    };
  }

  private async request(
    path: string,
    init: RequestInit = {},
    base = this.baseUrl,
  ): Promise<{ res: Response; body: Record<string, unknown> | null; list: unknown[] | null }> {
    const res = await timedFetch(this.fetchImpl, `${base}${path}`, {
      ...init,
      headers: { ...this.headers(), ...(init.headers as Record<string, string> | undefined) },
    });
    const text = await res.clone().text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    const body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
    const list = Array.isArray(parsed) ? (parsed as unknown[]) : null;
    return { res, body, list };
  }

  /** 연결 테스트 — 계좌 한 건을 읽어 온다. */
  async getAccount(): Promise<{ ok: boolean; account?: AlpacaAccount; error?: string; status?: number }> {
    if (!this.hasKeys) return { ok: false, error: 'Missing API keys' };
    try {
      const { res, body } = await this.request('/v2/account');
      if (!res.ok || !body) {
        return { ok: false, status: res.status, error: messageOf(body) ?? describeError(null, res.status) };
      }
      return {
        ok: true,
        account: {
          equity: Number(body.equity ?? 0),
          cash: Number(body.cash ?? 0),
          buyingPower: Number(body.buying_power ?? 0),
          currency: String(body.currency ?? 'USD'),
          status: String(body.status ?? ''),
        },
      };
    } catch (e) {
      return { ok: false, error: describeError(e) };
    }
  }

  async getPositions(): Promise<{ ok: boolean; positions: AlpacaPosition[]; error?: string }> {
    if (!this.hasKeys) return { ok: false, positions: [], error: 'Missing API keys' };
    try {
      const { res, list, body } = await this.request('/v2/positions');
      if (!res.ok) return { ok: false, positions: [], error: messageOf(body) ?? describeError(null, res.status) };
      return {
        ok: true,
        positions: (list ?? [])
          .map((raw) => {
            const p = raw as Record<string, unknown>;
            return {
              symbol: String(p.symbol ?? ''),
              qty: Number(p.qty ?? 0),
              avgEntryPrice: Number(p.avg_entry_price ?? 0),
              marketValue: Number(p.market_value ?? 0),
              unrealizedPl: Number(p.unrealized_pl ?? 0),
            };
          })
          .filter((p) => p.symbol),
      };
    } catch (e) {
      return { ok: false, positions: [], error: describeError(e) };
    }
  }

  /** 종목 한 건 — 수량·평단. 없으면 ok:false + 404. */
  async getPosition(symbol: string): Promise<{ ok: boolean; position?: AlpacaPosition; error?: string; status?: number }> {
    if (!this.hasKeys) return { ok: false, error: 'Missing API keys' };
    try {
      const { res, body } = await this.request(`/v2/positions/${encodeURIComponent(symbol)}`);
      if (!res.ok || !body) {
        return { ok: false, status: res.status, error: messageOf(body) ?? describeError(null, res.status) };
      }
      return {
        ok: true,
        position: {
          symbol: String(body.symbol ?? symbol),
          qty: Number(body.qty ?? 0),
          avgEntryPrice: Number(body.avg_entry_price ?? 0),
          marketValue: Number(body.market_value ?? 0),
          unrealizedPl: Number(body.unrealized_pl ?? 0),
        },
      };
    } catch (e) {
      return { ok: false, error: describeError(e) };
    }
  }

  /** 주문 상태 — 시장가 체결가를 감사 로그에 남길 때 쓴다. */
  async getOrder(orderId: string): Promise<{
    ok: boolean;
    order?: { id: string; status: string; filledQty: number; filledAvgPrice: number };
    error?: string;
  }> {
    if (!this.hasKeys) return { ok: false, error: 'Missing API keys' };
    try {
      const { res, body } = await this.request(`/v2/orders/${encodeURIComponent(orderId)}`);
      if (!res.ok || !body) return { ok: false, error: messageOf(body) ?? describeError(null, res.status) };
      return {
        ok: true,
        order: {
          id: String(body.id ?? orderId),
          status: String(body.status ?? ''),
          filledQty: Number(body.filled_qty ?? 0),
          filledAvgPrice: Number(body.filled_avg_price ?? 0),
        },
      };
    } catch (e) {
      return { ok: false, error: describeError(e) };
    }
  }

  /** 장 운영 여부(휴장일·조기폐장 반영). */
  async getClock(): Promise<{ ok: boolean; clock?: AlpacaClock; error?: string }> {
    if (!this.hasKeys) return { ok: false, error: 'Missing API keys' };
    try {
      const { res, body } = await this.request('/v2/clock');
      if (!res.ok || !body) return { ok: false, error: messageOf(body) ?? describeError(null, res.status) };
      return {
        ok: true,
        clock: {
          isOpen: Boolean(body.is_open),
          nextOpen: String(body.next_open ?? ''),
          nextClose: String(body.next_close ?? ''),
          timestamp: String(body.timestamp ?? ''),
        },
      };
    } catch (e) {
      return { ok: false, error: describeError(e) };
    }
  }

  /**
   * 주문가능수량 — Alpaca 는 종목별 '주문가능수량' API 가 없어 매수여력(buying_power)으로 계산한다.
   * 소수점 매매가 가능한 종목은 정수로 내리지 않는다(주문은 notional 로 나간다).
   */
  async getOrderableQty(req: OrderableRequest): Promise<{ ok: boolean; info?: OrderableInfo; error?: string }> {
    if (!this.hasKeys) return { ok: false, error: 'Missing API keys' };
    if (!(req.price > 0)) return { ok: false, error: 'Price is required for orderable check.' };
    const account = await this.getAccount();
    if (!account.ok || !account.account) return { ok: false, error: account.error ?? 'account unavailable' };
    const power = Math.max(0, account.account.buyingPower || account.account.cash);
    return {
      ok: true,
      info: {
        qty: Math.floor(power / req.price),
        notional: power,
        source: 'alpaca:buying_power',
      },
    };
  }

  /** 미체결 주문 — GET /v2/orders?status=open. 중복 주문 방지용. */
  async getOpenOrders(ticker?: string): Promise<{ ok: boolean; orders: OpenOrderInfo[]; error?: string }> {
    if (!this.hasKeys) return { ok: false, orders: [], error: 'Missing API keys' };
    const qs = new URLSearchParams({ status: 'open', limit: '100', direction: 'desc' });
    if (ticker) qs.set('symbols', ticker.trim().toUpperCase());
    try {
      const { res, list, body } = await this.request(`/v2/orders?${qs.toString()}`);
      if (!res.ok) return { ok: false, orders: [], error: messageOf(body) ?? describeError(null, res.status) };
      const orders = (list ?? [])
        .map((raw) => {
          const o = raw as Record<string, unknown>;
          return {
            ticker: String(o.symbol ?? ''),
            side: String(o.side ?? '').toLowerCase() === 'buy' ? ('BUY' as const) : ('SELL' as const),
            qty: Number(o.qty ?? o.notional ?? 0),
            price: Number(o.limit_price ?? 0) || undefined,
            orderId: o.id ? String(o.id) : undefined,
          };
        })
        .filter((o) => o.ticker && o.qty > 0);
      return { ok: true, orders };
    } catch (e) {
      return { ok: false, orders: [], error: describeError(e) };
    }
  }

  /** 소수점 매매 가능 여부·거래 가능 여부. 404 는 null 로 캐시한다. */
  async getAsset(symbol: string): Promise<{ ok: boolean; asset?: AlpacaAsset; error?: string; status?: number }> {
    const cached = this.assetCache.get(symbol);
    if (cached !== undefined) {
      return cached ? { ok: true, asset: cached } : { ok: false, status: 404, error: 'Asset not found' };
    }
    if (!this.hasKeys) return { ok: false, error: 'Missing API keys' };
    try {
      const { res, body } = await this.request(`/v2/assets/${encodeURIComponent(symbol)}`);
      if (!res.ok || !body) {
        if (res.status === 404) this.assetCache.set(symbol, null);
        return { ok: false, status: res.status, error: messageOf(body) ?? describeError(null, res.status) };
      }
      const asset: AlpacaAsset = {
        symbol: String(body.symbol ?? symbol),
        fractionable: Boolean(body.fractionable),
        tradable: Boolean(body.tradable),
        status: String(body.status ?? ''),
        exchange: String(body.exchange ?? ''),
      };
      this.assetCache.set(symbol, asset);
      return { ok: true, asset };
    } catch (e) {
      return { ok: false, error: describeError(e) };
    }
  }

  /** 최신 체결가 — 정수 주 계산용(IEX 무료 피드). 실패하면 일봉 종가. */
  async getLatestPrice(symbol: string): Promise<{ ok: boolean; price?: number; error?: string }> {
    if (!this.hasKeys) return { ok: false, error: 'Missing API keys' };
    try {
      const trade = await this.request(`/v2/stocks/${encodeURIComponent(symbol)}/trades/latest?feed=iex`, {}, this.dataUrl);
      const tradeObj = trade.body?.trade as Record<string, unknown> | undefined;
      const p = Number(tradeObj?.p ?? 0);
      if (trade.res.ok && p > 0) return { ok: true, price: p };

      const snap = await this.request(`/v2/stocks/${encodeURIComponent(symbol)}/snapshot?feed=iex`, {}, this.dataUrl);
      const daily = snap.body?.dailyBar as Record<string, unknown> | undefined;
      const prev = snap.body?.prevDailyBar as Record<string, unknown> | undefined;
      const close = Number(daily?.c ?? prev?.c ?? 0);
      if (snap.res.ok && close > 0) return { ok: true, price: close };
      return { ok: false, error: messageOf(snap.body) ?? describeError(null, snap.res.status) };
    } catch (e) {
      return { ok: false, error: describeError(e) };
    }
  }

  private async resolveSpec(
    intent: OrderIntent,
    position: AlpacaPosition | null,
  ): Promise<{ ok: true; body: Record<string, string> } | { ok: false; status: OrderResult['status']; message: string }> {
    const ticker = intent.ticker.trim().toUpperCase();
    const notional = Number(intent.notionalAmount);
    const qtyHint = Number(intent.qty ?? 0);

    if (qtyHint > 0) {
      if (qtyHint < 1e-6) return { ok: false, status: 'INVALID', message: 'Quantity must be positive.' };
      return { ok: true, body: { qty: trimQty(qtyHint) } };
    }
    if (!(notional > 0)) {
      return { ok: false, status: 'INVALID', message: 'Ticker and positive notional are required.' };
    }

    const asset = await this.getAsset(ticker);
    if (asset.ok && asset.asset && !asset.asset.tradable) {
      return { ok: false, status: 'INVALID', message: `${ticker} is not tradable on Alpaca right now.` };
    }
    // 자산 조회 자체가 네트워크 오류면 일단 notional 로 시도하고, 거절되면 qty 로 재시도한다.
    const fractionable = asset.ok ? Boolean(asset.asset?.fractionable) : true;

    if (intent.side === 'BUY') {
      if (fractionable) return { ok: true, body: { notional: notional.toFixed(2) } };
      const px = await this.getLatestPrice(ticker);
      if (!px.ok || !px.price) {
        return { ok: false, status: 'REJECTED', message: `Could not read a price for ${ticker}: ${px.error ?? 'unknown'}` };
      }
      const qty = Math.floor(notional / px.price);
      if (qty < 1) {
        return { ok: false, status: 'INVALID', message: `Notional is smaller than one share of ${ticker} ($${px.price.toFixed(2)}).` };
      }
      return { ok: true, body: { qty: String(qty) } };
    }

    // SELL — 보유 수량을 넘지 않게. 전량 청산 요청이면 보유 수량 그대로.
    if (!position || !(position.qty > 0)) {
      return { ok: false, status: 'REJECTED', message: `No open Alpaca position in ${ticker} to sell.` };
    }
    if (notional >= position.marketValue * 0.98) {
      return { ok: true, body: { qty: trimQty(position.qty) } };
    }
    if (fractionable) {
      return { ok: true, body: { notional: Math.min(notional, position.marketValue).toFixed(2) } };
    }
    const px = await this.getLatestPrice(ticker);
    if (!px.ok || !px.price) {
      return { ok: false, status: 'REJECTED', message: `Could not read a price for ${ticker}: ${px.error ?? 'unknown'}` };
    }
    const qty = Math.min(Math.floor(notional / px.price), Math.floor(position.qty));
    if (qty < 1) {
      return { ok: false, status: 'INVALID', message: `Notional is smaller than one share of ${ticker}.` };
    }
    return { ok: true, body: { qty: String(qty) } };
  }

  async submitOrder(intent: OrderIntent): Promise<OrderResult> {
    if (!this.hasKeys) {
      return {
        ok: false,
        status: 'QUEUED',
        broker: this.broker,
        message: 'Alpaca keys are not set on this device — order queued locally.',
      };
    }
    const ticker = intent.ticker.trim().toUpperCase();
    if (!ticker) {
      return { ok: false, status: 'INVALID', broker: this.broker, message: 'Ticker is required.' };
    }

    let position: AlpacaPosition | null = null;
    if (intent.side === 'SELL') {
      const pos = await this.getPosition(ticker);
      if (!pos.ok && pos.status !== 404) {
        return {
          ok: false,
          status: 'REJECTED',
          broker: this.broker,
          message: `Could not read the Alpaca position for ${ticker}: ${pos.error ?? 'unknown'}`,
        };
      }
      if (pos.ok && pos.position) position = pos.position;
    }

    const spec = await this.resolveSpec({ ...intent, ticker }, position);
    if (!spec.ok) return { ok: false, status: spec.status, broker: this.broker, message: spec.message };

    const send = async (body: Record<string, string>) =>
      this.request('/v2/orders', {
        method: 'POST',
        body: JSON.stringify({
          symbol: ticker,
          side: intent.side.toLowerCase(),
          type: 'market',
          time_in_force: 'day',
          ...body,
        }),
      });

    try {
      let { res, body } = await send(spec.body);
      // notional 이 소수점 불가로 거절되면 정수 주로 한 번만 재시도한다(명시적 거절 → 중복 위험 없음).
      if (!res.ok && spec.body.notional && isFractionRejection(body)) {
        const px = await this.getLatestPrice(ticker);
        const qty = px.ok && px.price ? Math.floor(Number(spec.body.notional) / px.price) : 0;
        if (qty >= 1) {
          ({ res, body } = await send({ qty: String(qty) }));
        }
      }
      if (!res.ok) {
        return {
          ok: false,
          status: 'REJECTED',
          broker: this.broker,
          message: messageOf(body) ?? describeError(null, res.status),
        };
      }
      const filledQty = Number(body?.filled_qty ?? body?.qty ?? 0);
      const filledPrice = Number(body?.filled_avg_price ?? 0);
      const orderNotional = filledPrice > 0 && filledQty > 0 ? filledQty * filledPrice : Number(spec.body.notional ?? 0);
      return {
        ok: true,
        status: 'SUBMITTED',
        broker: this.broker,
        orderId: body?.id ? String(body.id) : undefined,
        message:
          spec.body.notional
            ? `Order submitted to Alpaca (notional $${spec.body.notional}).`
            : `Order submitted to Alpaca (${spec.body.qty} shares).`,
        qty: filledQty || Number(spec.body.qty ?? 0) || undefined,
        price: filledPrice || undefined,
        notional: orderNotional || undefined,
      };
    } catch (e) {
      return { ok: false, status: 'REJECTED', broker: this.broker, message: describeError(e) };
    }
  }
}

function messageOf(body: Record<string, unknown> | null): string | null {
  if (!body) return null;
  const msg = body.message ?? body.error;
  return typeof msg === 'string' && msg.length ? msg : null;
}

/** Alpaca 가 소수점·notional 거절에 실제로 쓰는 문구들(소문자). */
const FRACTION_REJECTIONS = [
  'fraction',
  'notional',
  'whole share',
  'whole number of shares',
  'must be an integer',
  'cannot be traded in fractional',
];

function isFractionRejection(body: Record<string, unknown> | null): boolean {
  const msg = (messageOf(body) ?? '').toLowerCase();
  if (!msg) return false;
  // 소수점·금액(notional) 주문 자체가 막혔다는 문장만 잡는다.
  // 'qty' 한 단어만으로는 반응하지 않는다 — 수량 부족·정수 위반 같은 다른 거절까지 다시 보내면
  // 같은 주문을 두 번 낼 수 있기 때문이다.
  return FRACTION_REJECTIONS.some((needle) => msg.includes(needle));
}

function trimQty(qty: number): string {
  // Alpaca 는 소수 9자리까지 받는다. 불필요한 0 은 떼어 낸다.
  return qty.toFixed(9).replace(/\.?0+$/, '');
}
