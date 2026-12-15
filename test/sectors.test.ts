/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MarketData, Quote } from '../src/lib/quotes';
import { fmtCompactUsd } from '../src/lib/format';
import { HEAT_SECTORS, heatBg, sectorHeat } from '../src/lib/sectors';
import { defaultStrategyConfig } from '../src/engine/tripleEngine';
import { SECTORS, SECTOR_LABEL_KEY, UNIVERSE } from '../src/data/universe';
import { hasTranslation } from '../src/i18n';

function quote(symbol: string, price: number, changePct: number, ret3m: number): Quote {
  return {
    symbol,
    name: symbol,
    price,
    prevClose: price,
    changePct,
    currency: 'USD',
    closes: [price, price],
    highs: [price, price],
    lows: [price, price],
    ma20: price,
    ma200: price,
    rsi14: 50,
    peak1y: price,
    peakClose1y: price,
    recentLow: price,
    prevHigh: price,
    ret1m: 0,
    ret3m,
    ret6m: ret3m,
    ret12m: ret3m,
    source: 'yahoo',
    asOf: 1,
  };
}

function market(overrides: Record<string, Quote> = {}): MarketData {
  const spx = quote('^GSPC', 6000, 0.4, 0.02);
  const vix = quote('^VIX', 16.4, -1, 0);
  return {
    quotes: {
      '^GSPC': spx,
      '^VIX': vix,
      NVDA: quote('NVDA', 186, 2.0, 0.5),
      AMD: quote('AMD', 168, -1.0, 0.45),
      MSFT: quote('MSFT', 524, 0.5, 0.05),
      PLTR: quote('PLTR', 192, 1.5, 0.3),
      ...overrides,
    },
    spx,
    vix,
    usdKrw: 1385,
    offline: false,
    fetchedAt: 1,
  };
}

test('sectorHeat: 12칸·순위 1..12·백신/금 제외', () => {
  const rows = sectorHeat(market(), defaultStrategyConfig());
  assert.equal(rows.length, 12);
  assert.deepEqual(
    rows.map((r) => r.rank),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  );
  assert.deepEqual(
    [...rows.map((r) => r.sector)].sort(),
    [...HEAT_SECTORS].sort(),
  );
  assert.ok(!rows.some((r) => r.sector === 'VACCINE_BIO' || r.sector === 'CRYPTO' || r.sector === 'DEFENSE'), '엔진 리더십·BTC 카드와 역할 분담');
});

test('섹터 구성: 12섹터 모두 유니버스 종목과 한·영 라벨을 가짐', () => {
  assert.equal(HEAT_SECTORS.length, 12);
  assert.deepEqual([...HEAT_SECTORS], [...SECTORS]);
  for (const sector of SECTORS) {
    const members = UNIVERSE.filter((u) => u.sector === sector);
    assert.ok(members.length >= 1, `${sector} 종목 없음`);
    const key = SECTOR_LABEL_KEY[sector];
    assert.ok(key, `${sector} 라벨 키 없음`);
    assert.ok(hasTranslation('en', key), `EN 라벨 없음: ${key}`);
    assert.ok(hasTranslation('ko', key), `KO 라벨 없음: ${key}`);
  }
  // 로테이션 4섹터의 대표 종목
  const tickers = new Set(UNIVERSE.map((u) => u.ticker));
  for (const t of ['XOM', 'CVX', 'FCX', 'LMT', 'RTX', 'NOC', 'JPM', 'BRK-B', 'GS', 'LLY', 'COST', 'PG']) {
    assert.ok(tickers.has(t), `${t} 유니버스 누락`);
  }
});

test('sectorHeat: 반도체가 RS 1위, 당일 등락은 보유 종목 평균', () => {
  const rows = sectorHeat(market(), defaultStrategyConfig());
  const semi = rows.find((r) => r.sector === 'SEMICONDUCTOR')!;
  assert.equal(semi.rank, 1);
  assert.ok(semi.score > 0);
  // 시세가 있는 NVDA(+2.0%) · AMD(-1.0%) 만 평균 → 0.5% (AVGO·TSM 은 시세 없음)
  assert.equal(semi.changePct.toFixed(2), '0.50');
  assert.equal(semi.memberCount, 4, '유니버스 구성 종목 수는 전부 센다');
  assert.deepEqual(
    semi.leaders.slice(0, 2).map((m) => m.ticker),
    ['NVDA', 'AMD'],
    '3개월 상대강도 순',
  );
  assert.equal(semi.leaders[0].rs3m.toFixed(1), '48.0');
});

test('sectorHeat: 순위는 점수 내림차순과 일치', () => {
  const rows = sectorHeat(market(), defaultStrategyConfig());
  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i - 1].score >= rows[i].score, `${rows[i - 1].sector} ≥ ${rows[i].sector}`);
  }
  const ai = rows.find((r) => r.sector === 'AI_SOFTWARE')!;
  assert.equal(ai.changePct.toFixed(2), '1.00', 'MSFT +0.5 · PLTR +1.5 평균');
  assert.ok(ai.score > 0 && ai.score < 100);
});

test('sectorHeat: 시세가 없으면 0 점수·폴백 RS 로 채운다', () => {
  const rows = sectorHeat(null, defaultStrategyConfig());
  assert.equal(rows.length, 12);
  for (const r of rows) {
    assert.equal(r.score, 0);
    assert.equal(r.changePct, 0);
    assert.ok(r.leaders.length > 0, `${r.sector} 는 폴백 종목으로 채워진다`);
  }
});

test('heatBg: 등락 방향과 농도', () => {
  assert.ok(heatBg(0.4).startsWith('rgba(34,197,94'));
  assert.ok(heatBg(-1.2).startsWith('rgba(239,68,68'));
  const soft = Number(heatBg(0.5).split(',')[3].replace(')', ''));
  const hard = Number(heatBg(4).split(',')[3].replace(')', ''));
  assert.ok(hard > soft, '등락이 클수록 진하다');
  assert.equal(heatBg(4), heatBg(9), '3% 이상은 최대 농도로 고정');
  assert.ok(heatBg(Number.NaN).startsWith('rgba'));
});

test('fmtCompactUsd: 시총·거래대금 표기', () => {
  assert.equal(fmtCompactUsd(4_500_000_000_000), '$4.5T');
  assert.equal(fmtCompactUsd(112_000_000_000), '$112B');
  assert.equal(fmtCompactUsd(42_000_000_000), '$42.0B');
  assert.equal(fmtCompactUsd(2_800_000_000), '$2.8B');
  assert.equal(fmtCompactUsd(500_000_000), '$500M');
  assert.equal(fmtCompactUsd(310_000), '$310K');
  assert.equal(fmtCompactUsd(999), '$999');
  assert.equal(fmtCompactUsd(0), '—');
  assert.equal(fmtCompactUsd(Number.NaN), '—');
});
