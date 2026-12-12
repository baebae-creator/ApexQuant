/**
 * 한국투자증권(KIS) Open API BYO-API 어댑터.
 *  · KIS_PAPER → https://openapivts.koreainvestment.com:29443
 *  · KIS_LIVE  → https://openapi.koreainvestment.com:9443
 *
 * OAuth: POST /oauth2/tokenP (grant_type=client_credentials) → access_token
 * 잔고 : GET  /uapi/domestic-stock/v1/trading/inquire-balance
 * 주문 : POST /uapi/domestic-stock/v1/trading/order-cash (시장가 ORD_DVSN=01)
 *
 * 키가 없으면 네트워크를 타지 않고 QUEUED. 국내 6자리 코드만 주문 라우팅한다.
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

export interface KisAccount {
  totalEvaluation: number;
  cash: number;
  pnl: number;
  currency: string;
}

export interface KisPosition {
  ticker: string;
  name: string;
  qty: number;
  marketValue: number;
  pnl: number;
}

interface TokenCache {
  token: string;
  expiresAt: number;
}

export class KisByoAdapter implements BrokerAdapter {
  readonly broker: BrokerId;
  private readonly baseUrl: string;
  private token: TokenCache | null = null;

  constructor(
    private readonly mode: 'virtual' | 'real',
    private readonly appKey: string,
    private readonly appSecret: string,
    private readonly accountNo: string,
    private readonly productCode: string,
  ) {
    this.broker = mode === 'real' ? 'KIS_LIVE' : 'KIS_PAPER';
    this.baseUrl =
      mode === 'real'
        ? 'https://openapi.koreainvestment.com:9443'
        : 'https://openapivts.koreainvestment.com:29443';
  }

  get hasKeys(): boolean {
    return (
      this.appKey.trim().length > 0 &&
      this.appSecret.trim().length > 0 &&
      this.accountNo.trim().length >= 8
    );
  }

  private splitAccount(): { cano: string; product: string } {
    const raw = this.accountNo.replace(/[^0-9]/g, '');
    // '12345678-01' 또는 '1234567801' 둘 다 받는다.
    if (raw.length >= 10) return { cano: raw.slice(0, 8), product: this.productCode || raw.slice(8, 10) };
    return { cano: raw.slice(0, 8), product: this.productCode || '01' };
  }

  private async issueToken(): Promise<{ ok: boolean; error?: string; status?: number }> {
    if (!this.appKey.trim() || !this.appSecret.trim()) return { ok: false, error: 'Missing app key/secret' };
    try {
      const res = await fetchWithTimeout(`${this.baseUrl}/oauth2/tokenP`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'client_credentials',
          appkey: this.appKey.trim(),
          appsecret: this.appSecret.trim(),
        }),
      });
      const body = await readJson(res);
      if (!res.ok || !body?.access_token) {
        return {
          ok: false,
          status: res.status,
          error: String(body?.error_description ?? body?.msg1 ?? describeError(null, res.status)),
        };
      }
      const expiresIn = Number(body.expires_in ?? 86_400);
      this.token = { token: String(body.access_token), expiresAt: Date.now() + Math.max(60, expiresIn - 120) * 1000 };
      return { ok: true };
    } catch (e) {
      return { ok: false, error: describeError(e) };
    }
  }

  private async ensureToken(): Promise<{ ok: boolean; error?: string; status?: number }> {
    if (this.token && this.token.expiresAt > Date.now()) return { ok: true };
    return this.issueToken();
  }

  private authHeaders(trId: string): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      authorization: `Bearer ${this.token?.token ?? ''}`,
      appkey: this.appKey.trim(),
      appsecret: this.appSecret.trim(),
      tr_id: trId,
      custtype: 'P',
    };
  }

  /** 연결 테스트 — 토큰 발급 후 잔고 한 번. */
  async testConnection(): Promise<{ ok: boolean; account?: KisAccount; error?: string; status?: number }> {
    if (!this.hasKeys) return { ok: false, error: 'Missing app key/secret/account' };
    const token = await this.ensureToken();
    if (!token.ok) return token;
    return this.getBalance();
  }

  async getBalance(): Promise<{ ok: boolean; account?: KisAccount; positions: KisPosition[]; error?: string }> {
    const token = await this.ensureToken();
    if (!token.ok) return { ok: false, positions: [], error: token.error };
    const { cano, product } = this.splitAccount();
    const trId = this.mode === 'real' ? 'TTTC8434R' : 'VTTC8434R';
    const qs = new URLSearchParams({
      CANO: cano,
      ACNT_PRKM_CD: product,
      AFS_DVSN: '01',
      CTX_AREA_FK100: '',
      CTX_AREA_NK100: '',
    });
    try {
      const res = await fetchWithTimeout(
        `${this.baseUrl}/uapi/domestic-stock/v1/trading/inquire-balance?${qs.toString()}`,
        { method: 'GET', headers: this.authHeaders(trId) },
      );
      const body = await readJson(res);
      if (!res.ok || !body || String(body.rt_cd ?? '1') !== '0') {
        return {
          ok: false,
          positions: [],
          error: String(body?.msg1 ?? describeError(null, res.status)),
        };
      }
      const output1 = Array.isArray(body.output1) ? (body.output1 as Record<string, unknown>[]) : [];
      const summary = (Array.isArray(body.output2) ? body.output2[0] : body.output2) as Record<string, unknown> | undefined;
      return {
        ok: true,
        positions: output1
          .map((p) => ({
            ticker: String(p.pdno ?? ''),
            name: String(p.prdt_name ?? ''),
            qty: Number(p.hldg_qty ?? 0),
            marketValue: Number(p.evlu_amt ?? 0),
            pnl: Number(p.evlu_pfls_amt ?? 0),
          }))
          .filter((p) => p.ticker),
        account: {
          totalEvaluation: Number(summary?.tot_evlu_amt ?? summary?.scts_evlu_amt ?? 0),
          cash: Number(summary?.dnca_tot_amt ?? 0),
          pnl: Number(summary?.evlu_pfls_smtl_amt ?? 0),
          currency: 'KRW',
        },
      };
    } catch (e) {
      return { ok: false, positions: [], error: describeError(e) };
    }
  }

  /** 국내 현재가 — 시장가 주문 수량 계산에만 쓴다. */
  private async currentPrice(ticker: string): Promise<number | null> {
    const qs = new URLSearchParams({ FID_COND_MRKT_DIV_CODE: 'J', FID_INPUT_ISCD: ticker });
    try {
      const res = await fetchWithTimeout(
        `${this.baseUrl}/uapi/domestic-stock/v1/quotations/inquire-price?${qs.toString()}`,
        { method: 'GET', headers: this.authHeaders('FHKST01010100') },
      );
      const body = await readJson(res);
      if (!res.ok || !body || String(body.rt_cd ?? '1') !== '0') return null;
      const output = body.output as Record<string, unknown> | undefined;
      const price = Number(output?.stck_prpr ?? 0);
      return price > 0 ? price : null;
    } catch {
      return null;
    }
  }

  async submitOrder(intent: OrderIntent): Promise<OrderResult> {
    if (!this.hasKeys) {
      return {
        ok: false,
        status: 'QUEUED',
        broker: this.broker,
        message: 'KIS keys are not set on this device — order queued locally.',
      };
    }
    const ticker = intent.ticker.trim();
    if (!/^\d{6}$/.test(ticker)) {
      return {
        ok: false,
        status: 'INVALID',
        broker: this.broker,
        message: 'KIS domestic order routing expects a 6-digit Korean stock code.',
      };
    }
    if (!(intent.notionalAmount > 0)) {
      return { ok: false, status: 'INVALID', broker: this.broker, message: 'Positive notional is required.' };
    }
    const token = await this.ensureToken();
    if (!token.ok) {
      return {
        ok: false,
        status: 'QUEUED',
        broker: this.broker,
        message: `KIS token unavailable: ${token.error ?? 'unknown'} — order queued locally.`,
      };
    }
    const price = await this.currentPrice(ticker);
    if (!price) {
      return { ok: false, status: 'REJECTED', broker: this.broker, message: 'Could not read the current price for this ticker.' };
    }
    const qty = Math.floor(intent.notionalAmount / price);
    if (qty < 1) {
      return { ok: false, status: 'INVALID', broker: this.broker, message: 'Notional is smaller than one share.' };
    }

    const { cano, product } = this.splitAccount();
    const trId =
      this.mode === 'real'
        ? intent.side === 'BUY'
          ? 'TTTC0802U'
          : 'TTTC0801U'
        : intent.side === 'BUY'
          ? 'VTTC0802U'
          : 'VTTC0801U';

    try {
      const res = await fetchWithTimeout(`${this.baseUrl}/uapi/domestic-stock/v1/trading/order-cash`, {
        method: 'POST',
        headers: this.authHeaders(trId),
        body: JSON.stringify({
          CANO: cano,
          ACNT_PRKM_CD: product,
          PDNO: ticker,
          ORD_DVSN: '01',
          ORD_QTY: String(qty),
          ORD_UNPR: '0',
        }),
      });
      const body = await readJson(res);
      if (!res.ok || !body || String(body.rt_cd ?? '1') !== '0') {
        return {
          ok: false,
          status: 'REJECTED',
          broker: this.broker,
          message: String(body?.msg1 ?? describeError(null, res.status)),
        };
      }
      const output = body.output as Record<string, unknown> | undefined;
      return {
        ok: true,
        status: 'SUBMITTED',
        broker: this.broker,
        orderId: output?.ODNO ? String(output.ODNO) : undefined,
        message: `Order submitted to KIS (${qty} shares).`,
      };
    } catch (e) {
      return { ok: false, status: 'REJECTED', broker: this.broker, message: describeError(e) };
    }
  }
}
