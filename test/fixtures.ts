/** 테스트 공용 — 유니버스 전체의 '라이브처럼 보이는' 시세를 만든다(네트워크 없음). */
import { UNIVERSE } from '../src/data/universe';
import { computeIndicators, type MarketData, type Quote } from '../src/lib/quotes';

export function quoteFor(
  symbol: string,
  price: number,
  opts: { ma200?: number; rsi14?: number; prevHigh?: number; recentLow?: number; peak1y?: number } = {},
): Quote {
  const n = 260;
  const closes = Array.from({ length: n }, (_, i) => price * (0.9 + (0.1 * i) / (n - 1)));
  const highs = closes.map((c) => c * 1.01);
  const lows = closes.map((c) => c * 0.99);
  const computed = computeIndicators(closes, highs, lows, price);
  return {
    symbol,
    name: symbol,
    price,
    prevClose: price,
    changePct: 0,
    currency: 'USD',
    closes,
    highs,
    lows,
    ...computed,
    ma200: opts.ma200 ?? computed.ma200,
    rsi14: opts.rsi14 ?? computed.rsi14,
    prevHigh: opts.prevHigh ?? computed.prevHigh,
    recentLow: opts.recentLow ?? computed.recentLow,
    peak1y: opts.peak1y ?? computed.peak1y,
    source: 'yahoo',
    asOf: Date.UTC(2026, 11, 14, 14, 40),
  };
}

export function marketFixture(
  overrides: Record<string, Partial<Quote>> = {},
  /** 유니버스에 없는 종목(구루 13F 종목 등)의 가격 — 실시간 시세처럼 채운다. */
  extraPrices: Record<string, number> = {},
): MarketData {
  const quotes: Record<string, Quote> = {};
  for (const seed of UNIVERSE) {
    const base = quoteFor(seed.ticker, seed.fallbackPrice, {
      ma200: seed.fallbackPrice * 1.1,
      rsi14: 50,
      prevHigh: seed.fallbackPrice * 0.99,
      recentLow: seed.fallbackPrice * 0.95,
      peak1y: seed.fallbackPrice * 1.05,
    });
    quotes[seed.ticker] = { ...base, ...(overrides[seed.ticker] ?? {}) };
  }
  // 유니버스에 없는 종목(구루 13F 종목 등)은 지정가로 채운다 — 유니버스 값보다 우선한다.
  for (const [ticker, price] of Object.entries(extraPrices)) {
    quotes[ticker] = { ...quoteFor(ticker, price), ...(overrides[ticker] ?? {}) };
  }
  const spx = quoteFor('^GSPC', 5000, { ma200: 5000, rsi14: 50 });
  const vix = quoteFor('^VIX', 18, { ma200: 18, rsi14: 50 });
  return {
    quotes,
    spx,
    vix,
    usdKrw: 1400,
    offline: false,
    fetchedAt: Date.UTC(2026, 11, 14, 14, 40),
  };
}
