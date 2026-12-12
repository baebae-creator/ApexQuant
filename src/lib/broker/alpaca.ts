/**
 * Alpaca Markets BYO-API 어댑터.
 *  · ALPACA_PAPER → https://paper-api.alpaca.markets
 *  · ALPACA_LIVE  → https://api.alpaca.markets
 *  · 헤더: APCA-API-KEY-ID / APCA-API-SECRET-KEY
 *
 * 주문은 notional 시장가로 보낸다. 키가 없으면 네트워크를 타지 않고 QUEUED.
 */
import {
  type BrokerAdapter,
  type BrokerId,
  type OrderIntent,
  type OrderResult,
  describeError,
  fetchWithTimeout,
  readJson,
} from './types';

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
  marketValue: number;
  unrealizedPl: number;
}

export class AlpacaByoAdapter implements BrokerAdapter {
  readonly broker: BrokerId;
  private readonly baseUrl: string;

  constructor(
    private readonly mode: 'paper' | 'live',
    private readonly keyId: string,
    private readonly secretKey: string,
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

  private async get(path: string): Promise<{ res: Response; body: Record<string, unknown> | null }> {
    const res = await fetchWithTimeout(`${this.baseUrl}${path}`, {
      method: 'GET',
      headers: this.headers(),
    });
    const body = await readJson(res);
    return { res, body };
  }

  /** 연결 테스트 — 계좌 한 건을 읽어 온다. */
  async getAccount(): Promise<{ ok: boolean; account?: AlpacaAccount; error?: string; status?: number }> {
    if (!this.hasKeys) return { ok: false, error: 'Missing API keys' };
    try {
      const { res, body } = await this.get('/v2/account');
      if (!res.ok || !body) return { ok: false, status: res.status, error: describeError(null, res.status) };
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
      const { res, body } = await this.get('/v2/positions');
      const list = Array.isArray(body) ? (body as unknown[]) : [];
      if (!res.ok) return { ok: false, positions: [], error: describeError(null, res.status) };
      return {
        ok: true,
        positions: list
          .map((raw) => {
            const p = raw as Record<string, unknown>;
            return {
              symbol: String(p.symbol ?? ''),
              qty: Number(p.qty ?? 0),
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

  async submitOrder(intent: OrderIntent): Promise<OrderResult> {
    if (!this.hasKeys) {
      return {
        ok: false,
        status: 'QUEUED',
        broker: this.broker,
        message: 'Alpaca keys are not set on this device — order queued locally.',
      };
    }
    if (!intent.ticker.trim() || !(intent.notionalAmount > 0)) {
      return { ok: false, status: 'INVALID', broker: this.broker, message: 'Ticker and positive notional are required.' };
    }
    try {
      const res = await fetchWithTimeout(`${this.baseUrl}/v2/orders`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({
          symbol: intent.ticker,
          notional: intent.notionalAmount.toFixed(2),
          side: intent.side.toLowerCase(),
          type: 'market',
          time_in_force: 'day',
        }),
      });
      const body = await readJson(res);
      if (!res.ok) {
        return {
          ok: false,
          status: 'REJECTED',
          broker: this.broker,
          message: String((body as { message?: string } | null)?.message ?? describeError(null, res.status)),
        };
      }
      return {
        ok: true,
        status: 'SUBMITTED',
        broker: this.broker,
        orderId: body?.id ? String(body.id) : undefined,
        message: 'Order submitted to Alpaca.',
      };
    } catch (e) {
      return { ok: false, status: 'REJECTED', broker: this.broker, message: describeError(e) };
    }
  }
}
