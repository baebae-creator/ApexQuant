import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseChart } from '../scripts/backtest/data';
import { DEFAULT_OPTIONS, buyAndHold, metrics, pandemicYears, simulate, type Bars, type MarketHistory } from '../scripts/backtest/sim';
import { APP_SEEDS } from '../scripts/backtest/universes';

const load = (f: string) => parseChart(JSON.parse(readFileSync(`qa/fixtures/${encodeURIComponent(f)}.json`, 'utf8')));

function history(): MarketHistory {
  const bars: Record<string, Bars> = {};
  for (const s of APP_SEEDS) {
    try {
      bars[s.ticker] = load(s.ticker);
    } catch {
      // 예시 데이터에 없는 종목
    }
  }
  const spx = load('^GSPC');
  return { bars, spx, vix: load('^VIX'), spy: spx, fx: load('KRW=X') };
}

const cut = (b: Bars, last: string): Bars => {
  const n = b.dates.filter((d) => d <= last).length;
  return { dates: b.dates.slice(0, n), open: b.open.slice(0, n), high: b.high.slice(0, n), low: b.low.slice(0, n), close: b.close.slice(0, n) };
};

const opt = { ...DEFAULT_OPTIONS, start: '2000-01-01', minHistory: 60 };

test('미래 데이터를 지워도 과거 결과가 그대로다(미래 정보 사용 없음)', () => {
  const h = history();
  const full = simulate(h, APP_SEEDS, opt);
  const k = Math.floor(full.dates.length * 0.6);
  const last = full.dates[k];
  const bars: Record<string, Bars> = {};
  for (const t in h.bars) bars[t] = cut(h.bars[t], last);
  const part = simulate({ ...h, bars, spx: cut(h.spx, last), vix: cut(h.vix, last), spy: cut(h.spy, last) }, APP_SEEDS, opt);
  assert.ok(full.trades > 0, '예시 데이터에서 거래가 있어야 시험이 의미 있다');
  for (let i = 0; i <= k; i++) assert.equal(part.nav[i], full.nav[i], `${full.dates[i]} NAV 가 미래 데이터에 따라 바뀜`);
});

test('수수료·슬리피지를 넣으면 결과가 나빠진다', () => {
  const h = history();
  const free = simulate(h, APP_SEEDS, { ...opt, commissionPct: 0, slippagePct: 0, tax: false });
  const paid = simulate(h, APP_SEEDS, { ...opt, commissionPct: 0.01, slippagePct: 0.005, tax: false });
  assert.ok(paid.commissionPaid > 0);
  assert.ok(paid.finalPreTax < free.finalPreTax);
});

test('SPY 보유: 공제 넘는 이익에만 22% 세금', () => {
  const dates = Array.from({ length: 70 }, (_, i) => `2020-01-${String(i + 1).padStart(2, '0')}`).map((d, i) => (i < 31 ? d : `2020-02-${String(i - 30).padStart(2, '0')}`));
  const flat = (v: number) => dates.map(() => v);
  const spy: Bars = { dates, open: flat(100), high: flat(100), low: flat(100), close: dates.map((_, i) => (i === dates.length - 1 ? 200 : 100)) };
  const fx: Bars = { ...spy, close: flat(1000), open: flat(1000) };
  const r = buyAndHold({ bars: {}, spx: spy, vix: spy, spy, fx }, { ...DEFAULT_OPTIONS, start: '2020-01-01', minHistory: 1, commissionPct: 0, slippagePct: 0, capital: 10_000 });
  // 이익 $10,000 = 1,000만 원 → (1,000만 − 250만) × 22% = 165만 원 = $1,650
  assert.equal(Math.round(r.finalPreTax), 20_000);
  assert.equal(Math.round(r.finalAfterTax), 20_000 - 1_650);
});

test('연 수익률·최대 낙폭 계산', () => {
  const m = metrics({ dates: ['2020-01-01', '2020-07-01', '2021-01-01'], nav: [100, 50, 121], rf: [0, 0, 0], trades: 0, commissionPaid: 0, taxPaid: 0, finalPreTax: 121, finalAfterTax: 121, investedAvg: 0, byTrack: {} }, 100);
  assert.ok(Math.abs(m.cagrPct - 21) < 0.2);
  assert.equal(Math.round(m.mddPct), -50);
});

test('팬데믹 시계: 그 시점에 알려진 마지막 팬데믹 기준', () => {
  assert.ok(Math.abs(pandemicYears('2015-06-11', 'pointInTime') - 6) < 0.01); // 2009 신종플루 기준
  assert.ok(pandemicYears('2015-06-11', 'app') < 0); // 앱 공식은 2020 을 미리 안다
  assert.ok(Math.abs(pandemicYears('2025-03-11', 'pointInTime') - 5) < 0.01);
});
