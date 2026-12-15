/**
 * Yahoo Finance 차트 API 시세 + 기술 지표 계산.
 *
 * · 앱(네이티브)에서는 Yahoo 를 직접 부른다. 웹은 CORS 로 막히므로
 *   EXPO_PUBLIC_QUOTE_BASE 로 프록시를 지정할 수 있다(검수·스크린샷용).
 * · 429/타임아웃이면 query2 로 한 번 더, 그래도 안 되면 캐시/예시 시세로 내려간다.
 * · 5분 메모리 캐시 + 동시 3개 제한으로 탭을 오가도 호출이 늘지 않는다.
 */
import { BY_TICKER, UNIVERSE, WATCHLIST } from '../data/universe';
import { DEFAULT_USD_KRW } from './fx';

export interface Quote {
  symbol: string;
  name: string;
  price: number;
  prevClose: number;
  changePct: number;
  currency: string;
  closes: number[];
  highs: number[];
  lows: number[];
  ma20: number;
  ma200: number;
  rsi14: number;
  peak1y: number;
  /** 52주 **종가** 고점 — 급락 판정(종가 기준 −12%)은 이 값을 쓴다(peak1y 는 장중 고가 기준). */
  peakClose1y: number;
  recentLow: number;
  prevHigh: number;
  ret1m: number;
  ret3m: number;
  ret6m: number;
  ret12m: number;
  source: 'yahoo' | 'fallback';
  asOf: number;
}

export interface MarketData {
  quotes: Record<string, Quote>;
  spx: Quote;
  vix: Quote;
  usdKrw: number;
  offline: boolean;
  fetchedAt: number;
}

const BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_QUOTE_BASE) ||
  'https://query1.finance.yahoo.com';
const CACHE_MS = 5 * 60_000;

const cache = new Map<string, { quote: Quote; at: number }>();
/** 429/네트워크 차단 뒤에는 잠시 Yahoo 를 건너뛰고 바로 캐시 시세로 간다. */
let blockedUntil = 0;

function yahooUrl(host: string, symbol: string): string {
  return `${host}/v8/finance/chart/${encodeURIComponent(symbol)}?range=1y&interval=1d&includePrePost=false`;
}

interface ChartJson {
  chart?: {
    result?: {
      meta?: Record<string, unknown>;
      timestamp?: number[];
      indicators?: {
        quote?: { close?: (number | null)[]; high?: (number | null)[]; low?: (number | null)[] }[];
      };
    }[];
    error?: { code?: string; description?: string } | null;
  };
}

async function fetchChart(symbol: string): Promise<Quote | null> {
  if (Date.now() < blockedUntil) return null;
  const hosts = BASE.includes('127.0.0.1') || BASE.includes('localhost')
    ? [BASE]
    : [BASE, 'https://query2.finance.yahoo.com'];
  for (const host of hosts) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6500);
      const res = await fetch(yahooUrl(host, symbol), { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) {
        if (res.status === 429 || res.status >= 500) blockedUntil = Date.now() + 3 * 60_000;
        continue;
      }
      const json = (await res.json()) as ChartJson;
      const result = json.chart?.result?.[0];
      if (!result) continue;
      const raw = result.indicators?.quote?.[0] ?? {};
      const closes: number[] = [];
      const highs: number[] = [];
      const lows: number[] = [];
      const n = raw.close?.length ?? 0;
      for (let i = 0; i < n; i++) {
        const c = raw.close?.[i];
        if (typeof c !== 'number' || !Number.isFinite(c) || c <= 0) continue;
        closes.push(c);
        highs.push(typeof raw.high?.[i] === 'number' ? (raw.high![i] as number) : c);
        lows.push(typeof raw.low?.[i] === 'number' ? (raw.low![i] as number) : c);
      }
      if (closes.length < 2) continue;
      const meta = result.meta ?? {};
      const price = Number(meta.regularMarketPrice ?? closes[closes.length - 1]);
      // chartPreviousClose 는 1년 전 종가라 일간 등락에 쓰면 안 된다.
      const prevClose = closes[closes.length - 2] ?? price;
      const seed = BY_TICKER[symbol];
      const computed = computeIndicators(closes, highs, lows, price);
      blockedUntil = 0;
      return {
        symbol,
        name: seed?.name ?? String(meta.shortName ?? meta.longName ?? symbol),
        price,
        prevClose,
        changePct: prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0,
        currency: String(meta.currency ?? 'USD'),
        closes,
        highs,
        lows,
        ...computed,
        source: 'yahoo',
        asOf: Date.now(),
      };
    } catch {
      blockedUntil = Date.now() + 60_000;
      // 다음 호스트로
    }
  }
  return null;
}

/** Python 백테스트가 쓰는 지표와 같은 방식(단순 이동평균·RSI14·52주 고점·10일 저점). */
export function computeIndicators(
  closes: number[],
  highs: number[],
  lows: number[],
  price: number,
): Pick<
  Quote,
  | 'ma20'
  | 'ma200'
  | 'rsi14'
  | 'peak1y'
  | 'peakClose1y'
  | 'recentLow'
  | 'prevHigh'
  | 'ret1m'
  | 'ret3m'
  | 'ret6m'
  | 'ret12m'
> {
  const last = (arr: number[], n: number) => arr.slice(Math.max(0, arr.length - n));
  const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

  const ma20 = avg(last(closes, 20));
  const ma200 = avg(last(closes, 200));

  let gain = 0;
  let loss = 0;
  const last15 = last(closes, 15);
  for (let i = 1; i < last15.length; i++) {
    const d = last15[i] - last15[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  const periods = Math.max(1, last15.length - 1);
  const rs = loss === 0 ? 100 : gain / periods / (loss / periods);
  const rsi14 = loss === 0 ? 100 : 100 - 100 / (1 + rs);

  const peak1y = Math.max(...last(highs, 252), price);
  // 종가 기준 52주 고점 — '종가가 고점 대비 −12%' 판정에 쓴다(장중 고가가 아니라 종가).
  const peakClose1y = last(closes, 252).reduce((m, c) => (c > m ? c : m), 0);
  // 직전 저점은 '오늘 봉을 제외한' 10일 최저가다. 오늘 가격을 넣으면 저점 이탈이 항상 참이 된다.
  const lowsBeforeToday = lows.slice(0, -1);
  const recentLow = lowsBeforeToday.length
    ? Math.min(...last(lowsBeforeToday, 10))
    : price;
  const prevHigh = highs.length >= 2 ? highs[highs.length - 2] : price;

  const ret = (days: number) => {
    if (closes.length <= days) return 0;
    const past = closes[closes.length - 1 - days];
    return past > 0 ? (closes[closes.length - 1] - past) / past : 0;
  };

  return {
    ma20,
    ma200,
    rsi14,
    peak1y,
    peakClose1y: peakClose1y > 0 ? peakClose1y : peak1y,
    recentLow,
    prevHigh,
    ret1m: ret(21),
    ret3m: ret(63),
    ret6m: ret(126),
    ret12m: ret(252),
  };
}

// ---------------------------------------------------------------------------
// 오프라인 대체 시세 — 결정적 난수로 1년 일봉을 만든다.
// ---------------------------------------------------------------------------
function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function synthSeries(symbol: string, endPrice: number, rs12m: number): { closes: number[]; highs: number[]; lows: number[] } {
  const rand = mulberry32(hashSeed(symbol));
  const n = 260;
  const dailyDrift = Math.pow(1 + Math.max(-0.6, Math.min(1.2, rs12m)), 1 / n) - 1;
  const vol = 0.012 + (hashSeed(symbol) % 12) / 1000;
  const closes: number[] = [];
  let price = endPrice / Math.pow(1 + dailyDrift, n);
  for (let i = 0; i < n; i++) {
    const shock = (rand() + rand() + rand() - 1.5) * vol;
    price = Math.max(0.5, price * (1 + dailyDrift + shock));
    closes.push(price);
  }
  // 마지막 값을 현재가로 고정한다(앞쪽만 스케일).
  const scale = endPrice / closes[closes.length - 1];
  for (let i = 0; i < closes.length; i++) closes[i] *= scale;
  const highs = closes.map((c, i) => c * (1 + 0.004 + (rand() * 0.01 + (i % 3) * 0.001)));
  const lows = closes.map((c) => c * (1 - 0.004 - rand() * 0.01));
  return { closes, highs, lows };
}

function fallbackQuote(symbol: string): Quote {
  const seed = BY_TICKER[symbol];
  const price = seed?.fallbackPrice ?? 100;
  const rs = seed?.fallbackRs ?? { m1: 0, m3: 0, m6: 0, m12: 0 };
  const { closes, highs, lows } = synthSeries(symbol, price, rs.m12);
  const prevClose = closes[closes.length - 2] ?? price;
  return {
    symbol,
    name: seed?.name ?? symbol,
    price,
    prevClose,
    changePct: prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0,
    currency: 'USD',
    closes,
    highs,
    lows,
    ...computeIndicators(closes, highs, lows, price),
    source: 'fallback',
    asOf: Date.now(),
  };
}

function fallbackIndex(symbol: string, price: number, vol: number): Quote {
  const rand = mulberry32(hashSeed(symbol));
  const n = 260;
  const closes: number[] = [];
  let p = price * 0.9;
  for (let i = 0; i < n; i++) {
    p *= 1 + (rand() + rand() + rand() - 1.5) * vol;
    closes.push(p);
  }
  closes[closes.length - 1] = price;
  const highs = closes.map((c) => c * 1.002);
  const lows = closes.map((c) => c * 0.998);
  const prevClose = closes[closes.length - 2] ?? price;
  return {
    symbol,
    name: symbol,
    price,
    prevClose,
    changePct: prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0,
    currency: 'USD',
    closes,
    highs,
    lows,
    ...computeIndicators(closes, highs, lows, price),
    source: 'fallback',
    asOf: Date.now(),
  };
}

const FALLBACK_SPX = () => fallbackIndex('^GSPC', 6915, 0.008);
const FALLBACK_VIX = () => fallbackIndex('^VIX', 16.4, 0.03);

// ---------------------------------------------------------------------------
// 공개 API
// ---------------------------------------------------------------------------
export async function loadQuote(symbol: string, opts: { force?: boolean } = {}): Promise<Quote> {
  const cached = cache.get(symbol);
  if (!opts.force && cached && Date.now() - cached.at < CACHE_MS) return cached.quote;
  const live = await fetchChart(symbol);
  if (live) {
    cache.set(symbol, { quote: live, at: Date.now() });
    return live;
  }
  // 마지막으로 성공한 실제 시세가 있으면 그대로 쓴다. 합성 시세로 갈아치우면
  // 화면이 갑자기 OFFLINE 으로 바뀌고 가짜 가격을 보여 주게 된다.
  if (cached) return cached.quote;
  const quote = symbol === '^GSPC' ? FALLBACK_SPX() : symbol === '^VIX' ? FALLBACK_VIX() : fallbackQuote(symbol);
  cache.set(symbol, { quote, at: Date.now() });
  return quote;
}

export async function loadMarket(
  symbols: string[] = WATCHLIST,
  opts: {
    force?: boolean;
    /** 관심 종목·지수만 새로 받는다(60초 자동 갱신용 — 유니버스 30여 종목은 건너뛴다). */
    light?: boolean;
    onProgress?: (done: number, total: number) => void;
  } = {},
): Promise<MarketData> {
  const all = opts.light
    ? [...new Set([...symbols, '^GSPC', '^VIX'])]
    : [...new Set([...symbols, ...UNIVERSE.map((u) => u.ticker), '^GSPC', '^VIX'])];
  const quotes: Record<string, Quote> = {};
  const total = all.length;
  let done = 0;

  // 3개씩 끊어 호출한다(429 방지).
  for (let i = 0; i < all.length; i += 3) {
    const chunk = all.slice(i, i + 3);
    const results = await Promise.all(chunk.map((s) => loadQuote(s, opts)));
    chunk.forEach((s, idx) => {
      quotes[s] = results[idx];
    });
    done += chunk.length;
    opts.onProgress?.(Math.min(done, total), total);
    if (i + 3 < all.length) await new Promise((r) => setTimeout(r, 120));
  }

  const spx = quotes['^GSPC'] ?? FALLBACK_SPX();
  const vix = quotes['^VIX'] ?? FALLBACK_VIX();

  // 환율 — Yahoo 의 KRW=X. 없으면 공용 기본값(DEFAULT_USD_KRW).
  let usdKrw = DEFAULT_USD_KRW;
  try {
    const krw = await loadQuote('KRW=X', opts);
    if (krw.source === 'yahoo' && krw.price > 500) usdKrw = krw.price;
  } catch {
    // 기본값 유지
  }

  const offline = Object.values(quotes).some((q) => q.source === 'fallback');
  // 화면의 `LIVE · HH:MM:SS` 는 마지막으로 실제 시세를 받은 시각을 보여 준다(캐시면 그 시각 그대로).
  const fetchedAt = Object.values(quotes).reduce((max, q) => Math.max(max, q.asOf), 0) || Date.now();
  return { quotes, spx, vix, usdKrw, offline, fetchedAt };
}

export function quoteFor(market: MarketData | null, symbol: string): Quote | null {
  return market?.quotes[symbol] ?? null;
}

/** 캐시만 읽는다(스캔 직후 화면 갱신용). */
export function cachedQuote(symbol: string): Quote | null {
  return cache.get(symbol)?.quote ?? null;
}
