import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCompanyFacts, ttmAt, type Quarter } from '../scripts/backtest/fundamentals';
import { ALLIN_DEFAULTS, simulateAllIn } from '../scripts/backtest/allin';
import { overreaction } from '../src/engine/allIn';
import type { Bars } from '../scripts/backtest/sim';

// 거래일 달력(주말 제외)
function calendar(from: string, to: string) {
  const out: string[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() % 6 !== 0) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}
const bars = (dates: string[], f: (i: number, d: string) => number): Bars => {
  const c = dates.map((d, i) => f(i, d));
  return { dates, open: c, high: c, low: c, close: c };
};

test('재무: 분기 값은 공시일 이후에만 보이고, 4분기는 연간에서 뺀다', () => {
  const json = {
    facts: {
      'us-gaap': {
        Revenues: {
          units: {
            USD: [
              { start: '2019-01-01', end: '2019-03-31', val: 10, filed: '2019-05-01' },
              { start: '2019-04-01', end: '2019-06-30', val: 10, filed: '2019-08-01' },
              { start: '2019-07-01', end: '2019-09-30', val: 10, filed: '2019-11-01' },
              { start: '2019-01-01', end: '2019-12-31', val: 50, filed: '2020-02-15' }, // 4분기 = 20
              { start: '2019-07-01', end: '2019-09-30', val: 99, filed: '2020-11-01' }, // 나중 정정 → 무시
            ],
          },
        },
        NetIncomeLoss: {
          units: {
            USD: [
              { start: '2019-01-01', end: '2019-03-31', val: 1, filed: '2019-05-01' },
              { start: '2019-04-01', end: '2019-06-30', val: 1, filed: '2019-08-01' },
              { start: '2019-07-01', end: '2019-09-30', val: 1, filed: '2019-11-01' },
              { start: '2019-01-01', end: '2019-12-31', val: 5, filed: '2020-02-15' },
            ],
          },
        },
      },
    },
  };
  const q = parseCompanyFacts(json);
  assert.equal(ttmAt(q, '2020-02-14'), undefined, '연간 공시 전에는 4분기가 없다');
  const t = ttmAt(q, '2020-02-15')!;
  assert.equal(t.revenue, 50);
  assert.equal(t.netIncome, 5);
});

test('과잉하락 지수: 매출은 늘었는데 주가가 반토막 → 높은 점수, 매출도 줄면 탈락', () => {
  const dates = calendar('2019-01-01', '2020-06-30');
  const b = bars(dates, (i) => (i < 200 ? 100 : 45)); // 고점 100 → 45 (-55%)
  const q = (growth: number): Quarter[] =>
    ['2018-03-31', '2018-06-30', '2018-09-30', '2018-12-31', '2019-03-31', '2019-06-30', '2019-09-30', '2019-12-31', '2020-03-31'].map((end, k) => ({
      end,
      filed: end,
      revenue: 100 * Math.pow(1 + growth, k),
      netIncome: 10,
    }));
  const i = dates.length - 1;
  const good = overreaction(b, i, q(0.02));
  assert.ok(good.ok && good.ori > 55, `점수 ${good.ori}`);
  const bad = overreaction(b, i, q(-0.05));
  assert.equal(bad.ok, false);
});

test('비트코인: 하락한 해 다음 1월에 사고 4년 주기 마지막 해 연말에 판다(리플 기본 꺼짐)', () => {
  const dates = calendar('2015-01-01', '2018-06-30');
  const spy = bars(dates, () => 100);
  const all = calendar('2014-06-01', '2018-06-30');
  const btc = bars(all, (_, d) => (d < '2016-01-01' ? 200 : 400));
  const xrp = bars(all, () => 1);
  const r = simulateAllIn(
    { spx: spy, spy, stocks: {}, fundamentals: {}, btc, xrp, vaccines: {} },
    { ...ALLIN_DEFAULTS, start: '2015-01-02', stockFee: 0, stockSlip: 0, cryptoFee: 0, cryptoSlip: 0, pandemics: [] },
  );
  assert.ok(r.log.some((l) => /^2015-01-0\d 매수 BTC/.test(l)), r.log.join('\n'));
  assert.ok(r.log.some((l) => /^2017-12-2\d 매도 BTC 4년 주기/.test(l)), r.log.join('\n'));
  assert.ok(!r.log.some((l) => /^2016-07.*매도 BTC/.test(l)), '반감기에는 팔지 않는다');
  assert.equal(r.sleeves.XRP.buys, 0);
  assert.ok(Math.abs(r.finalPreTax / 100_000 - 1.2) < 0.01, `${r.finalPreTax}`); // 20% 를 넣고 2배
});

test('주식 매집: -50% 매수 → 5배면 매도 → 다시 50% 떨어질 때까지 안 산다', () => {
  const dates = calendar('2014-01-01', '2019-12-31');
  const startI = dates.indexOf('2015-01-02');
  // 100 → 40(매수) → 260(5배 이상) → 계속 260 (다시 안 떨어짐)
  const px = (i: number) => (i < startI + 300 ? 100 : i < startI + 400 ? 40 : 260);
  const stock = bars(dates, px);
  const spy = bars(dates, () => 100);
  const r = simulateAllIn(
    { spx: spy, spy, stocks: { X: stock }, fundamentals: {}, vaccines: {} },
    { ...ALLIN_DEFAULTS, start: '2015-01-02', requireFundamentals: false, btcShare: 0, pandemics: [], stockFee: 0, stockSlip: 0, dipLevels: [0.5] },
  );
  assert.equal(r.sleeves.DIP.buys, 1);
  assert.equal(r.sleeves.DIP.sells, 1);
  assert.ok(r.sleeves.DIP.realized > 0);
});
