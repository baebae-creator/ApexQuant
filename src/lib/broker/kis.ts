/**
 * 한국투자증권(KIS) Open API BYO-API 어댑터.
 *  · KIS_PAPER → https://openapivts.koreainvestment.com:29443
 *  · KIS_LIVE  → https://openapi.koreainvestment.com:9443
 *
 * OAuth: POST /oauth2/tokenP (grant_type=client_credentials) → access_token
 * 국내 : GET  /uapi/domestic-stock/v1/trading/inquire-balance  (TTTC8434R/VTTC8434R)
 *        POST /uapi/domestic-stock/v1/trading/order-cash      (TTTC0012U 매수 / TTTC0011U 매도)
 * 해외 : GET  /uapi/overseas-stock/v1/trading/inquire-balance (TTTS3012R/VTTS3012R)
 *        GET  /uapi/overseas-stock/v1/trading/inquire-present-balance (CTRP6504R/VTRP6504R)
 *        POST /uapi/overseas-stock/v1/trading/order           (TTTT1002U 매수 / TTTT1006U 매도)
 *        POST /uapi/hashkey                                   (해외 주문 본문 변조 방지)
 *
 * 6자리 숫자 코드는 국내, 그 밖의 알파벳 티커(AAPL, BRK-B, GLD…)는 미국 해외주식으로 라우팅한다.
 * 미국 주문은 지정가만 지원되므로 현재가 ±0.4% 버퍼의 지정가로 시장가에 가깝게 보낸다.
 * 키가 없으면 네트워크를 타지 않고 QUEUED.
 */
import {
  type BrokerAdapter,
  type BrokerId,
  type OrderIntent,
  type OrderResult,
  describeError,
  readJson,
} from './types';
import { DEFAULT_USD_KRW } from '../fx';
import { snapToTick, usTickSize } from '../risk/gate';
import type { BrokerRiskCapabilities, OpenOrderInfo, OrderableInfo, OrderableRequest } from './types';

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

export type KisMarket = 'KR' | 'US';
export const KIS_US_EXCHANGES = ['NASD', 'NYSE', 'AMEX'] as const;
export type KisUsExchange = (typeof KIS_US_EXCHANGES)[number];

/**
 * 해외주식 주문 TR — 실전 TTTT1002U(매수)·TTTT1006U(매도), 모의 VTTT1002U·VTTT1001U.
 *
 * 주의: KIS 공식 샘플은 "tr_id 앞 V 치환"으로 모의 매도를 VTTT1006U 로 계산하는데,
 * 같은 파일의 주문구분 설명은 "모의투자 VTTT1001U(미국 매도)"라고 적고 있어 문구가 엇갈린다
 * (2026-12-14 확인, koreainvestment/open-trading-api examples_llm/overseas_stock/order).
 * 그래서 여기서는 문서 본문(VTTT1001U)을 기본값으로 두고, `KIS_PAPER_SELL_TR` 환경변수로
 * 모의계좌에서 실패할 때 바로 바꿀 수 있게 했다(자동 재시도는 이중 주문 위험이 있어 하지 않는다).
 */
export const KIS_US_ORDER_TR: Record<'real' | 'virtual', Record<'BUY' | 'SELL', string>> = {
  real: { BUY: 'TTTT1002U', SELL: 'TTTT1006U' },
  virtual: { BUY: 'VTTT1002U', SELL: 'VTTT1001U' },
};

/** 주문 TR 선택 — 모의 매도만 환경변수로 덮어쓸 수 있다. */
export function usOrderTrId(
  mode: 'real' | 'virtual',
  side: 'BUY' | 'SELL',
  override?: string,
): string {
  if (mode === 'virtual' && side === 'SELL' && override && /^V[A-Z]{3}\d{4}U$/.test(override.trim())) {
    return override.trim();
  }
  return KIS_US_ORDER_TR[mode][side];
}

/** 시세 API 는 3자리, 잔고/주문 API 는 4자리 거래소 코드를 쓴다. */
const PRICE_CODE: Record<KisUsExchange, string> = { NASD: 'NAS', NYSE: 'NYS', AMEX: 'AMS' };
const EXCHANGE_OF_PRICE: Record<string, KisUsExchange> = { NAS: 'NASD', NYS: 'NYSE', AMS: 'AMEX' };

/**
 * 유니버스 38종목의 거래소 힌트 — 없으면 시세 조회로 찾는다.
 * (KIS 시세 API 를 NAS→NYS→AMS 순으로 시도하므로 힌트는 속도용일 뿐이다.)
 */
const US_EXCHANGE_HINT: Record<string, KisUsExchange> = {
  NVDA: 'NASD', AMD: 'NASD', AVGO: 'NASD', TSM: 'NYSE', SMR: 'NYSE', CEG: 'NASD', VST: 'NYSE',
  ISRG: 'NASD', SYM: 'NASD', TSLA: 'NASD', NPCE: 'NASD', MDT: 'NYSE', CRSP: 'NASD', NTLA: 'NASD',
  ILMN: 'NASD', PFE: 'NYSE', JNJ: 'NYSE', MRNA: 'NASD', BNTX: 'NASD', MSFT: 'NASD', PLTR: 'NASD',
  AAPL: 'NASD', V: 'NYSE', XOM: 'NYSE', CVX: 'NYSE', FCX: 'NYSE', LMT: 'NYSE', RTX: 'NYSE',
  NOC: 'NYSE', JPM: 'NYSE', 'BRK-B': 'NYSE', GS: 'NYSE', LLY: 'NYSE', COST: 'NASD', PG: 'NYSE',
  IBIT: 'NASD', GLD: 'AMEX',
};

export interface KisAccount {
  /** 국내+해외를 원화로 합친 총평가(원). */
  totalEvaluation: number;
  /** 원화 예수금. */
  cash: number;
  pnl: number;
  currency: 'KRW';
  /** 해외(미국) 예수금·평가금액은 달러 기준. */
  usdCash?: number;
  usdEvaluation?: number;
  usdPnl?: number;
  /** 1 USD = ? KRW (KIS 최초고시환율). */
  usdKrw?: number;
  krwEvaluation?: number;
  domesticCash?: number;
}

export interface KisPosition {
  ticker: string;
  name: string;
  qty: number;
  /** 평균 매입 단가(미국은 USD, 국내는 KRW). */
  avgPrice: number;
  marketValue: number;
  pnl: number;
  market: KisMarket;
  currency: 'KRW' | 'USD';
  exchange?: string;
}

export interface KisUsQuote {
  ticker: string;
  exchange: KisUsExchange;
  price: number;
  prevClose: number;
  currency: 'USD';
}

interface TokenCache {
  token: string;
  expiresAt: number;
}

type Body = Record<string, unknown>;
const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const rowsOf = (v: unknown): Body[] =>
  Array.isArray(v) ? (v as Body[]) : v && typeof v === 'object' ? [v as Body] : [];
const pickNum = (rows: Body[], keys: string[]): number => {
  for (const row of rows) {
    for (const key of keys) {
      const n = num(row[key]);
      if (n !== 0) return n;
    }
  }
  return 0;
};

/** 미국 티커인가? 6자리 숫자는 국내, 나머지 영문 티커는 미국으로 본다. */
export function isUsTicker(ticker: string): boolean {
  const t = ticker.trim();
  if (!t || /^\d{6}$/.test(t)) return false;
  return /^[A-Za-z][A-Za-z0-9.\-]{0,9}$/.test(t);
}

/** Yahoo 'BRK-B' ↔ KIS 'BRK.B'. */
export function toKisUsSymbol(ticker: string): string {
  return ticker.trim().toUpperCase().replace(/-/g, '.');
}
export function toYahooUsSymbol(ticker: string): string {
  return ticker.trim().toUpperCase().replace(/\./g, '-');
}

function roundLimit(price: number, side: 'BUY' | 'SELL'): number {
  const buffered = side === 'BUY' ? price * 1.004 : price * 0.996;
  const tick = usTickSize(buffered);
  return snapToTick(buffered, tick, side);
}

function limitString(price: number): string {
  return price < 1 ? price.toFixed(4) : price.toFixed(2);
}

export class KisByoAdapter implements BrokerAdapter, BrokerRiskCapabilities {
  readonly broker: BrokerId;
  private readonly baseUrl: string;
  private token: TokenCache | null = null;
  private usHoldingsCache: { at: number; positions: KisPosition[] } | null = null;
  /** 시세·주문가능 캐시 — 같은 실행에서 주문 1건에 3번 조회하지 않게 한다. */
  private readonly usQuoteCache = new Map<string, { at: number; quote: KisUsQuote }>();
  private readonly orderableCache = new Map<string, { at: number; info: OrderableInfo }>();

  constructor(
    private readonly mode: 'virtual' | 'real',
    private readonly appKey: string,
    private readonly appSecret: string,
    private readonly accountNo: string,
    private readonly productCode: string,
    private readonly fetchImpl: FetchFn = (url, init) => fetch(url, init),
    /** 모의계좌 매도 TR 덮어쓰기(기본 VTTT1001U). 다르면 KIS_PAPER_SELL_TR 로 넣는다. */
    private readonly paperSellTr: string = '',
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

  private async call(
    path: string,
    init: RequestInit = {},
  ): Promise<{ res: Response; body: Body | null }> {
    const res = await timedFetch(this.fetchImpl, `${this.baseUrl}${path}`, init);
    const body = await readJson(res);
    return { res, body };
  }

  private async issueToken(): Promise<{ ok: boolean; error?: string; status?: number }> {
    if (!this.appKey.trim() || !this.appSecret.trim()) return { ok: false, error: 'Missing app key/secret' };
    try {
      const { res, body } = await this.call('/oauth2/tokenP', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'client_credentials',
          appkey: this.appKey.trim(),
          appsecret: this.appSecret.trim(),
        }),
      });
      if (!res.ok || !body?.access_token) {
        return {
          ok: false,
          status: res.status,
          error: errorOf(body) ?? describeError(null, res.status),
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

  private authHeaders(trId: string, extra: Record<string, string> = {}): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      authorization: `Bearer ${this.token?.token ?? ''}`,
      appkey: this.appKey.trim(),
      appsecret: this.appSecret.trim(),
      tr_id: trId,
      custtype: 'P',
      ...extra,
    };
  }

  private ok(body: Body | null): boolean {
    return String(body?.rt_cd ?? '1') === '0';
  }

  // ---------------------------------------------------------------------------
  // 잔고
  // ---------------------------------------------------------------------------
  /** 국내 잔고 — 원화 예수금·평가. 실패해도 해외 잔고는 따로 읽는다. */
  async getDomesticBalance(): Promise<{
    ok: boolean;
    account?: Pick<KisAccount, 'cash' | 'totalEvaluation' | 'pnl' | 'krwEvaluation'>;
    positions: KisPosition[];
    error?: string;
  }> {
    const token = await this.ensureToken();
    if (!token.ok) return { ok: false, positions: [], error: token.error };
    const { cano, product } = this.splitAccount();
    const trId = this.mode === 'real' ? 'TTTC8434R' : 'VTTC8434R';
    const qs = new URLSearchParams({
      CANO: cano,
      ACNT_PRDT_CD: product,
      AFS_DVSN: '01',
      CTX_AREA_FK100: '',
      CTX_AREA_NK100: '',
    });
    try {
      const { res, body } = await this.call(`/uapi/domestic-stock/v1/trading/inquire-balance?${qs.toString()}`, {
        method: 'GET',
        headers: this.authHeaders(trId),
      });
      if (!res.ok || !this.ok(body)) {
        return { ok: false, positions: [], error: errorOf(body) ?? describeError(null, res.status) };
      }
      const output1 = rowsOf(body?.output1);
      const summary = rowsOf(body?.output2)[0] ?? {};
      const krwEvaluation = num(summary.tot_evlu_amt ?? summary.scts_evlu_amt);
      return {
        ok: true,
        positions: output1
          .map((p) => ({
            ticker: String(p.pdno ?? ''),
            name: String(p.prdt_name ?? ''),
            qty: num(p.hldg_qty),
            avgPrice: num(p.pchs_avg_pric),
            marketValue: num(p.evlu_amt),
            pnl: num(p.evlu_pfls_amt),
            market: 'KR' as const,
            currency: 'KRW' as const,
          }))
          .filter((p) => p.ticker),
        account: {
          cash: num(summary.dnca_tot_amt),
          totalEvaluation: krwEvaluation,
          pnl: num(summary.evlu_pfls_smtl_amt),
          krwEvaluation,
        },
      };
    } catch (e) {
      return { ok: false, positions: [], error: describeError(e) };
    }
  }

  /** 미국 잔고 — 거래소 3곳을 합치고 중복 티커는 한 번만 남긴다. */
  async getUsPositions(force = false): Promise<{
    ok: boolean;
    positions: KisPosition[];
    errors: string[];
  }> {
    if (
      !force &&
      this.usHoldingsCache &&
      Date.now() - this.usHoldingsCache.at < 15_000
    ) {
      return { ok: true, positions: this.usHoldingsCache.positions, errors: [] };
    }
    const token = await this.ensureToken();
    if (!token.ok) return { ok: false, positions: [], errors: [token.error ?? 'token unavailable'] };
    const { cano, product } = this.splitAccount();
    const trId = this.mode === 'real' ? 'TTTS3012R' : 'VTTS3012R';
    const byTicker = new Map<string, KisPosition>();
    const errors: string[] = [];
    let anyOk = false;

    for (const exchange of KIS_US_EXCHANGES) {
      let fk = '';
      let nk = '';
      for (let page = 0; page < 5; page++) {
        const qs = new URLSearchParams({
          CANO: cano,
          ACNT_PRDT_CD: product,
          OVRS_EXCG_CD: exchange,
          TR_CRCY_CD: 'USD',
          CTX_AREA_FK200: fk,
          CTX_AREA_NK200: nk,
        });
        try {
          const { res, body } = await this.call(`/uapi/overseas-stock/v1/trading/inquire-balance?${qs.toString()}`, {
            method: 'GET',
            headers: this.authHeaders(trId),
          });
          if (!res.ok || !this.ok(body)) {
            errors.push(`${exchange}: ${errorOf(body) ?? describeError(null, res.status)}`);
            break;
          }
          anyOk = true;
          for (const p of rowsOf(body?.output1)) {
            const ticker = String(p.ovrs_pdno ?? p.pdno ?? '');
            if (!ticker) continue;
            const qty = num(p.ovrs_cblc_qty ?? p.cblc_qty13);
            if (qty <= 0) continue;
            const key = toYahooUsSymbol(ticker);
            if (!byTicker.has(key)) {
              byTicker.set(key, {
                ticker: key,
                name: String(p.ovrs_item_name ?? p.prdt_name ?? ticker),
                qty,
                avgPrice: num(p.pchs_avg_pric),
                marketValue: num(p.ovrs_stck_evlu_amt ?? p.frcr_evlu_amt2),
                pnl: num(p.frcr_evlu_pfls_amt ?? p.evlu_pfls_amt2),
                market: 'US',
                currency: 'USD',
                exchange: String(p.ovrs_excg_cd ?? exchange),
              });
            }
          }
          fk = String(body?.ctx_area_fk200 ?? '');
          nk = String(body?.ctx_area_nk200 ?? '');
          if (!(nk || fk)) break;
        } catch (e) {
          errors.push(`${exchange}: ${describeError(e)}`);
          break;
        }
      }
    }

    const positions = [...byTicker.values()];
    if (anyOk) this.usHoldingsCache = { at: Date.now(), positions };
    return { ok: anyOk, positions, errors };
  }

  /**
   * 해외 체결기준 현재잔고 — 달러 예수금·환율·원화 총자산.
   * inquire-balance 에는 예수금이 없어서 이 엔드포인트를 함께 쓴다.
   */
  async getUsSummary(): Promise<{
    ok: boolean;
    usdCash?: number;
    usdEvaluation?: number;
    usdPnl?: number;
    krwTotalAssets?: number;
    usdKrw?: number;
    error?: string;
  }> {
    const token = await this.ensureToken();
    if (!token.ok) return { ok: false, error: token.error };
    const { cano, product } = this.splitAccount();
    const trId = this.mode === 'real' ? 'CTRP6504R' : 'VTRP6504R';

    const query = async (wcrc: '01' | '02') => {
      const qs = new URLSearchParams({
        CANO: cano,
        ACNT_PRDT_CD: product,
        WCRC_FRCR_DVSN_CD: wcrc,
        NATN_CD: '840',
        TR_MKET_CD: '00',
        INQR_DVSN_CD: '00',
      });
      return this.call(`/uapi/overseas-stock/v1/trading/inquire-present-balance?${qs.toString()}`, {
        method: 'GET',
        headers: this.authHeaders(trId),
      });
    };

    try {
      const { res, body } = await query('01');
      if (!res.ok || !this.ok(body)) {
        return { ok: false, error: errorOf(body) ?? describeError(null, res.status) };
      }
      const parse = (b: Body | null) => {
        const rows = [...rowsOf(b?.output1), ...rowsOf(b?.output2), ...rowsOf(b?.output3)];
        return {
          usdCash: pickNum(rows, ['frcr_dncl_amt_2', 'frcr_drwg_psbl_amt_1', 'frcr_use_psbl_amt']),
          usdKrw: pickNum(rows, ['frst_bltn_exrt', 'bass_exrt']),
          krwTotalAssets: pickNum(rows, ['tot_asst_amt']),
          usdPnl: pickNum(rows, ['tot_evlu_pfls_amt']),
          usdEvaluation: pickNum(rows, ['frcr_evlu_tota', 'evlu_amt_smtl_amt']),
        };
      };
      let parsed = parse(body);
      // 원화 기준 조회에서 달러 예수금이 비면 외화 기준으로 한 번 더 읽는다.
      if (parsed.usdCash === 0) {
        const alt = await query('02');
        if (alt.res.ok && this.ok(alt.body)) {
          const fromFx = parse(alt.body);
          parsed = {
            ...parsed,
            usdCash: fromFx.usdCash || parsed.usdCash,
            usdKrw: parsed.usdKrw || fromFx.usdKrw,
            usdEvaluation: parsed.usdEvaluation || fromFx.usdEvaluation,
          };
        }
      }
      return { ok: true, ...parsed };
    } catch (e) {
      return { ok: false, error: describeError(e) };
    }
  }

  /** 연결 테스트·화면용 통합 잔고. 한쪽이 실패해도 다른 쪽 값은 살린다. */
  async getBalance(): Promise<{
    ok: boolean;
    account?: KisAccount;
    positions: KisPosition[];
    error?: string;
    warnings: string[];
  }> {
    const warnings: string[] = [];
    const domestic = await this.getDomesticBalance();
    if (!domestic.ok) warnings.push(`국내 잔고: ${domestic.error ?? 'unknown'}`);
    const us = await this.getUsPositions();
    if (!us.ok) warnings.push(`해외 잔고: ${us.errors[0] ?? 'unknown'}`);
    else if (us.errors.length) warnings.push(...us.errors.map((e) => `해외 잔고 일부: ${e}`));
    const summary = await this.getUsSummary();
    if (!summary.ok) warnings.push(`해외 예수금: ${summary.error ?? 'unknown'}`);

    if (!domestic.ok && !us.ok && !summary.ok) {
      return {
        ok: false,
        positions: [],
        error: domestic.error ?? us.errors[0] ?? summary.error ?? 'KIS balance unavailable',
        warnings,
      };
    }

    const usdKrw = summary.usdKrw && summary.usdKrw > 0 ? summary.usdKrw : 0;
    // 환율 조회가 실패해도 미국 보유를 0원으로 표시하지 않는다 — 앱 화면과 같은 기본값을 쓴다.
    const fx = usdKrw > 0 ? usdKrw : DEFAULT_USD_KRW;
    const usdCash = summary.usdCash ?? 0;
    const usPositionsValue = us.positions.reduce((s, p) => s + p.marketValue, 0);
    const usdEvaluation = summary.usdEvaluation && summary.usdEvaluation > 0 ? summary.usdEvaluation : usPositionsValue;
    const krwEvaluation = domestic.account?.krwEvaluation ?? 0;
    const krwCash = domestic.account?.cash ?? 0;
    const usKrwValue = (usdCash + usdEvaluation) * fx;

    return {
      ok: true,
      positions: [...us.positions, ...domestic.positions],
      account: {
        totalEvaluation: krwEvaluation + usKrwValue,
        cash: krwCash,
        pnl: (domestic.account?.pnl ?? 0) + (summary.usdPnl ?? 0) * fx,
        currency: 'KRW',
        usdCash,
        usdEvaluation,
        usdPnl: summary.usdPnl ?? 0,
        usdKrw: usdKrw || undefined,
        krwEvaluation,
        domesticCash: krwCash,
      },
      warnings,
    };
  }

  /** 연결 테스트 — 토큰 발급 후 통합 잔고 한 번. */
  async testConnection(): Promise<{ ok: boolean; account?: KisAccount; error?: string; status?: number; warnings?: string[] }> {
    if (!this.hasKeys) return { ok: false, error: 'Missing app key/secret/account' };
    const res = await this.getBalance();
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, account: res.account, warnings: res.warnings };
  }

  // ---------------------------------------------------------------------------
  // 리스크 조회 — 주문가능수량 · 미체결
  // ---------------------------------------------------------------------------
  /**
   * 해외주식 매수가능금액조회(psamount) — 실전 TTTS3007R / 모의 VTTS3007R.
   * 응답에서 주문가능수량을 읽는 순서: ord_psbl_qty → echm_af_ord_psbl_qty → max_ord_psbl_qty.
   * (echm_af_ 는 '환전 이후' — 통합증거금 계좌에서 원화를 끌어 쓸 때의 수량이라 뒤에 둔다.)
   */
  async getUsOrderableQty(
    ticker: string,
    price: number,
    exchangeHint?: string,
  ): Promise<{ ok: boolean; info?: OrderableInfo; error?: string }> {
    const token = await this.ensureToken();
    if (!token.ok) return { ok: false, error: token.error };

    const quote = await this.getUsQuote(ticker, exchangeHint);
    if (!quote.ok || !quote.quote) return { ok: false, error: quote.error ?? 'quote unavailable' };
    const exchange = quote.quote.exchange;
    const unit = price > 0 ? price : quote.quote.price;
    const key = `${toKisUsSymbol(ticker)}|${exchange}|${unit}`;
    const cached = this.orderableCache.get(key);
    if (cached && Date.now() - cached.at < 10_000) return { ok: true, info: cached.info };

    const { cano, product } = this.splitAccount();
    const trId = this.mode === 'real' ? 'TTTS3007R' : 'VTTS3007R';
    const qs = new URLSearchParams({
      CANO: cano,
      ACNT_PRDT_CD: product,
      OVRS_EXCG_CD: exchange,
      OVRS_ORD_UNPR: limitString(unit),
      ITEM_CD: toKisUsSymbol(ticker),
    });
    try {
      const { res, body } = await this.call(`/uapi/overseas-stock/v1/trading/inquire-psamount?${qs.toString()}`, {
        method: 'GET',
        headers: this.authHeaders(trId),
      });
      if (!res.ok || !this.ok(body)) {
        return { ok: false, error: errorOf(body) ?? describeError(null, res.status) };
      }
      const row = rowsOf(body?.output)[0] ?? {};
      const fields: [string, string][] = [
        ['ord_psbl_qty', '주문가능수량'],
        ['echm_af_ord_psbl_qty', '환전이후주문가능수량'],
        ['max_ord_psbl_qty', '최대주문가능수량'],
      ];
      for (const [field, label] of fields) {
        const qty = num(row[field]);
        if (row[field] !== undefined && row[field] !== null && row[field] !== '') {
          const info: OrderableInfo = {
            qty: Math.max(0, Math.floor(qty)),
            notional: pickNum([row], ['ovrs_ord_psbl_amt', 'frcr_ord_psbl_amt1', 'ord_psbl_frcr_amt']),
            exchange,
            source: `psamount:${field}(${label})`,
          };
          this.orderableCache.set(key, { at: Date.now(), info });
          return { ok: true, info };
        }
      }
      return { ok: false, error: 'psamount 응답에 주문가능수량 필드가 없습니다.' };
    } catch (e) {
      return { ok: false, error: describeError(e) };
    }
  }

  /** 국내 매수가능조회(psbl-order) — 실전 TTTC8908R / 모의 VTTC8908R. */
  async getDomesticOrderableQty(
    ticker: string,
    price: number,
  ): Promise<{ ok: boolean; info?: OrderableInfo; error?: string }> {
    const token = await this.ensureToken();
    if (!token.ok) return { ok: false, error: token.error };
    const unit = price > 0 ? price : 0;
    const key = `${ticker}|${unit}`;
    const cached = this.orderableCache.get(key);
    if (cached && Date.now() - cached.at < 10_000) return { ok: true, info: cached.info };

    const { cano, product } = this.splitAccount();
    const trId = this.mode === 'real' ? 'TTTC8908R' : 'VTTC8908R';
    // 시장가(01)로 물어야 증거금률이 반영된 수량이 나온다(KIS 문서 명시).
    const qs = new URLSearchParams({
      CANO: cano,
      ACNT_PRDT_CD: product,
      PDNO: ticker,
      ORD_UNPR: unit > 0 ? String(Math.round(unit)) : '0',
      ORD_DVSN: '01',
      CMA_EVLU_AMT_ICLD_YN: 'N',
      OVRS_ICLD_YN: 'N',
    });
    try {
      const { res, body } = await this.call(`/uapi/domestic-stock/v1/trading/inquire-psbl-order?${qs.toString()}`, {
        method: 'GET',
        headers: this.authHeaders(trId),
      });
      if (!res.ok || !this.ok(body)) {
        return { ok: false, error: errorOf(body) ?? describeError(null, res.status) };
      }
      const row = rowsOf(body?.output)[0] ?? {};
      const fields: [string, string][] = [
        ['nrcvb_buy_qty', '미수없는매수수량'],
        ['max_buy_qty', '최대매수수량'],
        ['ord_psbl_qty', '주문가능수량'],
      ];
      for (const [field, label] of fields) {
        if (row[field] === undefined || row[field] === null || row[field] === '') continue;
        const info: OrderableInfo = {
          qty: Math.max(0, Math.floor(num(row[field]))),
          notional: pickNum([row], ['nrcvb_buy_amt', 'max_buy_amt', 'ord_psbl_cash']),
          source: `psbl-order:${field}(${label})`,
        };
        this.orderableCache.set(key, { at: Date.now(), info });
        return { ok: true, info };
      }
      return { ok: false, error: 'psbl-order 응답에 주문가능수량 필드가 없습니다.' };
    } catch (e) {
      return { ok: false, error: describeError(e) };
    }
  }

  /** 시장('US'/'KR')에 맞는 주문가능수량 조회. */
  async getOrderableQty(req: OrderableRequest): Promise<{ ok: boolean; info?: OrderableInfo; error?: string }> {
    if (!this.hasKeys) return { ok: false, error: 'KIS keys are not set.' };
    const ticker = req.ticker.trim();
    if (!ticker) return { ok: false, error: 'Ticker is required.' };
    if (isUsTicker(ticker)) return this.getUsOrderableQty(ticker, req.price, req.exchange);
    if (!/^\d{6}$/.test(ticker)) return { ok: false, error: `주문가능수량 조회 대상이 아닙니다: ${ticker}` };
    return this.getDomesticOrderableQty(ticker, req.price);
  }

  /**
   * 해외 미체결내역(nccs) — 실전 TTTS3018R / 모의 VTTS3018R.
   * OVRS_EXCG_CD 를 NASD 로 넣으면 미국 전체가 한 번에 조회된다(KIS 문서).
   * 국내 미체결 조회는 아직 붙이지 않았다 — ok:false 로 돌려 중복 검사만 건너뛰게 한다.
   */
  async getOpenOrders(ticker?: string): Promise<{ ok: boolean; orders: OpenOrderInfo[]; error?: string }> {
    if (!this.hasKeys) return { ok: false, orders: [], error: 'KIS keys are not set.' };
    if (ticker && !isUsTicker(ticker)) {
      return { ok: false, orders: [], error: '국내 미체결 조회는 아직 지원하지 않습니다.' };
    }
    const token = await this.ensureToken();
    if (!token.ok) return { ok: false, orders: [], error: token.error };
    const { cano, product } = this.splitAccount();
    const trId = this.mode === 'real' ? 'TTTS3018R' : 'VTTS3018R';
    const target = ticker ? toKisUsSymbol(ticker) : '';
    const orders: OpenOrderInfo[] = [];
    let fk = '';
    let nk = '';
    for (let page = 0; page < 4; page++) {
      const qs = new URLSearchParams({
        CANO: cano,
        ACNT_PRDT_CD: product,
        OVRS_EXCG_CD: 'NASD',
        SORT_SQN: 'DS',
        CTX_AREA_FK200: fk,
        CTX_AREA_NK200: nk,
      });
      try {
        const { res, body } = await this.call(`/uapi/overseas-stock/v1/trading/inquire-nccs?${qs.toString()}`, {
          method: 'GET',
          headers: this.authHeaders(trId),
        });
        if (!res.ok || !this.ok(body)) {
          return { ok: false, orders, error: errorOf(body) ?? describeError(null, res.status) };
        }
        for (const row of rowsOf(body?.output)) {
          const sym = String(row.pdno ?? row.ovrs_pdno ?? '');
          const qty = num(row.nccs_qty ?? row.ord_qty);
          if (!sym || qty <= 0) continue;
          const side: 'BUY' | 'SELL' = String(row.sll_buy_dvsn_cd ?? '') === '02' ? 'BUY' : 'SELL';
          orders.push({
            ticker: toYahooUsSymbol(sym),
            side,
            qty,
            price: num(row.ovrs_ord_unpr ?? row.ord_unpr) || undefined,
            orderId: row.odno ? String(row.odno) : undefined,
          });
        }
        fk = String(body?.ctx_area_fk200 ?? '');
        nk = String(body?.ctx_area_nk200 ?? '');
        if (!(nk || fk)) break;
      } catch (e) {
        return { ok: false, orders, error: describeError(e) };
      }
    }
    return { ok: true, orders: target ? orders.filter((o) => o.ticker === toYahooUsSymbol(target)) : orders };
  }

  // ---------------------------------------------------------------------------
  // 시세
  // ---------------------------------------------------------------------------
  /** 미국 현재가 — 거래소를 찾아 함께 돌려준다(주문의 OVRS_EXCG_CD). 같은 실행에서는 10초 캐시. */
  async getUsQuote(ticker: string, hint?: string): Promise<{ ok: boolean; quote?: KisUsQuote; error?: string }> {
    const yahoo = toYahooUsSymbol(ticker);
    const hit = this.usQuoteCache.get(yahoo);
    if (hit && Date.now() - hit.at < 10_000) return { ok: true, quote: hit.quote };
    const token = await this.ensureToken();
    if (!token.ok) return { ok: false, error: token.error };
    const symb = toKisUsSymbol(ticker);
    const preferred = US_EXCHANGE_HINT[yahoo.toUpperCase()];
    const order = [...KIS_US_EXCHANGES].sort((a, b) => {
      const rank = (x: KisUsExchange) => (x === hint ? 0 : x === preferred ? 1 : 2);
      return rank(a) - rank(b);
    });
    const errors: string[] = [];
    for (const exchange of order) {
      const qs = new URLSearchParams({ AUTH: '', EXCD: PRICE_CODE[exchange], SYMB: symb });
      try {
        const { res, body } = await this.call(`/uapi/overseas-price/v1/quotations/price?${qs.toString()}`, {
          method: 'GET',
          headers: this.authHeaders('HHDFS00000300'),
        });
        if (!res.ok || !this.ok(body)) {
          errors.push(`${exchange}: ${errorOf(body) ?? describeError(null, res.status)}`);
          continue;
        }
        const output = rowsOf(body?.output)[0] ?? {};
        const price = num(output.last);
        if (price > 0) {
          const found: KisUsQuote = {
            ticker: yahoo,
            exchange,
            price,
            prevClose: num(output.base),
            currency: 'USD',
          };
          this.usQuoteCache.set(yahoo, { at: Date.now(), quote: found });
          return { ok: true, quote: found };
        }
      } catch (e) {
        errors.push(`${exchange}: ${describeError(e)}`);
      }
    }
    return { ok: false, error: errors[0] ?? `No KIS quote for ${ticker}` };
  }

  /** 국내 현재가 — 시장가 주문 수량 계산에만 쓴다. */
  private async domesticPrice(ticker: string): Promise<number | null> {
    const qs = new URLSearchParams({ FID_COND_MRKT_DIV_CODE: 'J', FID_INPUT_ISCD: ticker });
    try {
      const { res, body } = await this.call(`/uapi/domestic-stock/v1/quotations/inquire-price?${qs.toString()}`, {
        method: 'GET',
        headers: this.authHeaders('FHKST01010100'),
      });
      if (!res.ok || !this.ok(body)) return null;
      const output = rowsOf(body?.output)[0] ?? {};
      const price = num(output.stck_prpr);
      return price > 0 ? price : null;
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // 주문
  // ---------------------------------------------------------------------------
  private async hashkey(body: Body, trId: string): Promise<string | null> {
    try {
      const { res, body: resBody } = await this.call('/uapi/hashkey', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          appkey: this.appKey.trim(),
          appsecret: this.appSecret.trim(),
          tr_id: trId,
          custtype: 'P',
        },
        body: JSON.stringify(body),
      });
      if (!res.ok || !resBody) return null;
      const hash = resBody.HASH ?? (resBody.hash as unknown);
      return hash ? String(hash) : null;
    } catch {
      return null;
    }
  }

  private async submitUsOrder(intent: OrderIntent): Promise<OrderResult> {
    const ticker = toYahooUsSymbol(intent.ticker);
    const quote = await this.getUsQuote(ticker, intent.exchange);
    if (!quote.ok || !quote.quote) {
      return {
        ok: false,
        status: 'REJECTED',
        broker: this.broker,
        message: `Could not read a KIS US quote for ${ticker}: ${quote.error ?? 'unknown'}`,
      };
    }
    const price = intent.limitPrice && intent.limitPrice > 0 ? intent.limitPrice : roundLimit(quote.quote.price, intent.side);
    let qty = Number(intent.qty ?? 0);

    if (!(qty > 0)) {
      if (!(intent.notionalAmount > 0)) {
        return { ok: false, status: 'INVALID', broker: this.broker, message: 'Positive notional or qty is required.' };
      }
      if (intent.side === 'SELL') {
        // 전량 청산 요청이면 KIS 잔고의 정수 주를 그대로 판다.
        const holdings = await this.getUsPositions(true);
        const held = holdings.positions.find((p) => p.ticker === ticker);
        if (!held || held.qty <= 0) {
          return { ok: false, status: 'REJECTED', broker: this.broker, message: `No KIS US position in ${ticker} to sell.` };
        }
        qty =
          intent.notionalAmount >= held.qty * price * 0.98
            ? Math.floor(held.qty)
            : Math.floor(intent.notionalAmount / price);
      } else {
        qty = Math.floor(intent.notionalAmount / price);
      }
    }
    qty = Math.floor(qty);
    if (qty < 1) {
      return {
        ok: false,
        status: 'INVALID',
        broker: this.broker,
        message: `Notional is smaller than one share of ${ticker} ($${price.toFixed(2)}).`,
      };
    }

    // 주문 직전 브로커 주문가능수량으로 검증 — 우리 계산과 브로커가 다르면 주문하지 않는다.
    if (intent.side === 'BUY') {
      const orderable = await this.getOrderableQty({ ticker, side: 'BUY', price, exchange: quote.quote.exchange });
      if (orderable.ok && orderable.info) {
        if (qty > orderable.info.qty) {
          return {
            ok: false,
            status: 'REJECTED',
            broker: this.broker,
            message: `주문가능수량 초과 — ${ticker} ${qty}주 요청, 브로커 가능 ${orderable.info.qty}주 (${orderable.info.source}). 주문을 보내지 않았습니다.`,
          };
        }
      } else if (this.mode === 'real') {
        // 실계좌는 '확인 못 했으니 그냥 보낸다'를 하지 않는다.
        return {
          ok: false,
          status: 'REJECTED',
          broker: this.broker,
          message: `주문가능수량을 확인하지 못해 주문을 막았습니다: ${orderable.error ?? 'unknown'} (REQUIRE_ORDERABLE=0 으로 풀 수 있습니다).`,
        };
      }
    } else {
      const holdings = await this.getUsPositions(true);
      const held = holdings.positions.find((p) => p.ticker === ticker);
      if (!held || held.qty < qty) {
        return {
          ok: false,
          status: 'REJECTED',
          broker: this.broker,
          message: `보유수량 초과 — ${ticker} ${qty}주 매도 요청, 브로커 보유 ${held?.qty ?? 0}주. 주문을 보내지 않았습니다.`,
        };
      }
    }

    const { cano, product } = this.splitAccount();
    const live = this.mode === 'real';
    const trId = usOrderTrId(this.mode, intent.side, this.paperSellTr);

    const body: Body = {
      CANO: cano,
      ACNT_PRDT_CD: product,
      OVRS_EXCG_CD: quote.quote.exchange,
      PDNO: toKisUsSymbol(ticker),
      ORD_QTY: String(qty),
      OVRS_ORD_UNPR: limitString(price),
      CTAC_TLNO: '',
      MGCO_APTM_ODNO: '',
      SLL_TYPE: intent.side === 'SELL' ? '00' : '',
      ORD_SVR_DVSN_CD: '0',
      ORD_DVSN: '00',
    };

    // 해외 주문은 hashkey 를 붙이면 본문 변조를 막을 수 있다. 발급 실패 시 생략하고 진행한다.
    const hash = await this.hashkey(body, trId);
    try {
      const { res, body: resBody } = await this.call('/uapi/overseas-stock/v1/trading/order', {
        method: 'POST',
        headers: this.authHeaders(trId, hash ? { hashkey: hash } : {}),
        body: JSON.stringify(body),
      });
      if (!res.ok || !this.ok(resBody)) {
        return {
          ok: false,
          status: 'REJECTED',
          broker: this.broker,
          message: errorOf(resBody) ?? describeError(null, res.status),
        };
      }
      const output = rowsOf(resBody?.output)[0] ?? {};
      return {
        ok: true,
        status: 'SUBMITTED',
        broker: this.broker,
        orderId: output.ODNO ? String(output.ODNO) : undefined,
        message: `KIS US order submitted (${intent.side} ${qty} ${ticker} @ limit $${limitString(price)}, ${quote.quote.exchange}).`,
        qty,
        price,
        notional: qty * price,
      };
    } catch (e) {
      return { ok: false, status: 'REJECTED', broker: this.broker, message: describeError(e) };
    }
  }

  private async submitDomesticOrder(intent: OrderIntent): Promise<OrderResult> {
    const ticker = intent.ticker.trim();
    const price = await this.domesticPrice(ticker);
    if (!price) {
      return { ok: false, status: 'REJECTED', broker: this.broker, message: 'Could not read the current price for this ticker.' };
    }
    let qty = Number(intent.qty ?? 0);
    if (!(qty > 0)) {
      if (!(intent.notionalAmount > 0)) {
        return { ok: false, status: 'INVALID', broker: this.broker, message: 'Positive notional or qty is required.' };
      }
      qty = Math.floor(intent.notionalAmount / price);
    }
    qty = Math.floor(qty);
    if (qty < 1) {
      return { ok: false, status: 'INVALID', broker: this.broker, message: 'Notional is smaller than one share.' };
    }

    // 국내도 주문 직전 주문가능수량을 확인한다(증거금을 반영한 값).
    const orderable = await this.getOrderableQty({ ticker, side: intent.side, price });
    if (orderable.ok && orderable.info && intent.side === 'BUY' && qty > orderable.info.qty) {
      return {
        ok: false,
        status: 'REJECTED',
        broker: this.broker,
        message: `주문가능수량 초과 — ${ticker} ${qty}주 요청, 브로커 가능 ${orderable.info.qty}주 (${orderable.info.source}). 주문을 보내지 않았습니다.`,
      };
    }
    if (!orderable.ok && this.mode === 'real' && intent.side === 'BUY') {
      return {
        ok: false,
        status: 'REJECTED',
        broker: this.broker,
        message: `주문가능수량을 확인하지 못해 주문을 막았습니다: ${orderable.error ?? 'unknown'}.`,
      };
    }

    const { cano, product } = this.splitAccount();
    const live = this.mode === 'real';
    const trId = live
      ? intent.side === 'BUY'
        ? 'TTTC0012U'
        : 'TTTC0011U'
      : intent.side === 'BUY'
        ? 'VTTC0012U'
        : 'VTTC0011U';

    try {
      const { res, body } = await this.call('/uapi/domestic-stock/v1/trading/order-cash', {
        method: 'POST',
        headers: this.authHeaders(trId),
        body: JSON.stringify({
          CANO: cano,
          ACNT_PRDT_CD: product,
          PDNO: ticker,
          ORD_DVSN: '01',
          ORD_QTY: String(qty),
          ORD_UNPR: '0',
          EXCG_ID_DVSN_CD: 'KRX',
          // 국내 매도유형은 01(일반매도) — 00 은 유효한 코드가 아니다(KIS 주식주문(현금) 스펙).
          SLL_TYPE: intent.side === 'SELL' ? '01' : '',
          CNDT_PRIC: '',
        }),
      });
      if (!res.ok || !this.ok(body)) {
        return {
          ok: false,
          status: 'REJECTED',
          broker: this.broker,
          message: errorOf(body) ?? describeError(null, res.status),
        };
      }
      const output = rowsOf(body?.output)[0] ?? {};
      return {
        ok: true,
        status: 'SUBMITTED',
        broker: this.broker,
        orderId: output.ODNO ? String(output.ODNO) : undefined,
        message: `Order submitted to KIS (${intent.side} ${qty} shares).`,
        qty,
        price,
        notional: qty * price,
      };
    } catch (e) {
      return { ok: false, status: 'REJECTED', broker: this.broker, message: describeError(e) };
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
    if (!ticker) {
      return { ok: false, status: 'INVALID', broker: this.broker, message: 'Ticker is required.' };
    }
    if (isUsTicker(ticker)) {
      return this.submitUsOrder({ ...intent, ticker });
    }
    if (!/^\d{6}$/.test(ticker)) {
      return {
        ok: false,
        status: 'INVALID',
        broker: this.broker,
        message: 'KIS routing expects a 6-digit Korean code or a US ticker (e.g. AAPL, BRK-B).',
      };
    }
    return this.submitDomesticOrder({ ...intent, ticker });
  }
}

function errorOf(body: Body | null): string | null {
  if (!body) return null;
  if (String(body.rt_cd ?? '0') === '0') return null;
  const code = String(body.msg_cd ?? '').trim();
  const msg = String(body.msg1 ?? body.error_description ?? '').trim();
  if (!code && !msg) return null;
  return [code, msg].filter(Boolean).join(' ');
}
