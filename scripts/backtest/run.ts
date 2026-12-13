/**
 * 정직한 백테스트 실행기.
 *
 *   npx tsx scripts/backtest/run.ts fetch          # Yahoo 일봉 받기 → backtest-data/
 *   npx tsx scripts/backtest/run.ts run            # 세 가지 조건 × 세 기간 실행 → backtest-results/
 *   npx tsx scripts/backtest/run.ts run --data qa/fixtures --smoke   # 1년치 예시 데이터로 동작 확인
 *
 * GitHub Actions 'backtest' 워크플로가 둘 다 실행하고 결과를 작업 요약에 붙인다.
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchSymbol, loadBars } from './data';
import { DEFAULT_OPTIONS, buyAndHold, metrics, simulate, type Bars, type MarketHistory, type Metrics, type Seed, type SimOptions } from './sim';
import { APP_SEEDS, APP_STOCKS, INFRA_2015, VACCINES_2020, Y2015_SEEDS, allSymbols, fundamentalTickers } from './universes';
import { ALLIN_DEFAULTS, simulateAllIn, yearlyReturns, type AllInData, type AllInOptions } from './allin';
import { fetchFundamentals, loadFundamentals } from './fundamentals';

const args = process.argv.slice(2);
const cmd = args[0] ?? 'run';
const flag = (name: string, def: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const dataDir = flag('data', 'backtest-data');
const outDir = flag('out', 'backtest-results');
const smoke = args.includes('--smoke');

async function doFetch() {
  const failed: string[] = [];
  for (const s of allSymbols()) {
    const ok = await fetchSymbol(dataDir, s);
    console.log(`${ok ? '✓' : '✗'} ${s}`);
    if (!ok) failed.push(s);
  }
  if (failed.length) console.log(`받지 못한 종목: ${failed.join(', ')}`);
  try {
    const miss = await fetchFundamentals(join(dataDir, 'fundamentals'), fundamentalTickers());
    console.log(`재무(SEC) 받기 완료. 없는 종목: ${miss.join(', ') || '없음'}`);
  } catch (e) {
    console.log(`재무(SEC) 받기 실패: ${String(e)}`);
  }
  if (failed.some((s) => ['^GSPC', '^VIX', 'SPY'].includes(s))) process.exit(1);
}

function loadHistory(seeds: Seed[]): MarketHistory {
  const must = (s: string) => {
    const b = loadBars(dataDir, s);
    if (!b) throw new Error(`${s} 데이터가 없습니다. 먼저 fetch 를 실행하세요.`);
    return b;
  };
  const bars: Record<string, Bars> = {};
  for (const s of seeds) {
    const b = loadBars(dataDir, s.ticker);
    if (b) bars[s.ticker] = b;
  }
  // IBIT(2024 상장) 자리에 BTC-USD(2014-09~) 가격을 넣어 비트코인 사이클 전체를 계산한다.
  // 실전 주문은 IBIT 이므로 수수료·세금은 미국주식 기준 그대로 둔다.
  const btc = loadBars(dataDir, 'BTC-USD');
  if (btc && bars.IBIT) bars.IBIT = btc;
  return { bars, spx: must('^GSPC'), vix: must('^VIX'), spy: must('SPY'), irx: loadBars(dataDir, '^IRX'), fx: loadBars(dataDir, 'KRW=X') };
}

interface Variant {
  key: string;
  label: string;
  seeds: Seed[];
  opt: Partial<SimOptions>;
}

const VARIANTS: Variant[] = [
  {
    key: 'app',
    label: '① 앱 방식 그대로 (2026년 종목·재무, 당일 종가 체결, 비용·세금 0, 현금 3.5%)',
    seeds: APP_SEEDS,
    opt: { fill: 'sameClose', commissionPct: 0, slippagePct: 0, cashRate: 'fixed', pandemicClock: 'app', tax: false },
  },
  {
    key: 'real',
    label: '② 현실 보정 (같은 종목, 다음날 시가 체결, 수수료·슬리피지·세금, 그때 금리)',
    seeds: APP_SEEDS,
    opt: {},
  },
  {
    key: 'y2015',
    label: '③ 현실 보정 + 2015년 당시 대형주 30 (결과를 모르고 고른 종목)',
    seeds: Y2015_SEEDS,
    opt: {},
  },
];

function windows(lastDate: string) {
  if (smoke) return [{ key: 'all', label: '예시 데이터 전체', start: '2000-01-01', end: lastDate }];
  return [
    { key: 'all', label: '전체 2015~', start: '2015-01-02', end: lastDate },
    { key: 'early', label: '앞 구간 2015~2020', start: '2015-01-02', end: '2020-12-31' },
    { key: 'late', label: '뒤 구간 2021~', start: '2021-01-04', end: lastDate },
  ];
}

const f1 = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;

function doRun() {
  const base: SimOptions = { ...DEFAULT_OPTIONS, ...(smoke ? { minHistory: 60, start: '2000-01-01' } : {}) };
  const hist = loadHistory([...APP_SEEDS, ...Y2015_SEEDS]);
  const lastDate = hist.spx.dates[hist.spx.dates.length - 1];
  const rows: { variant: string; window: string; m: Metrics; trades: number; costs: number; tax: number }[] = [];
  const bench: Record<string, Metrics> = {};
  const yearlyAll: Record<string, Record<number, number>> = {};

  for (const w of windows(lastDate)) {
    const opt = { ...base, start: w.start, end: w.end };
    const b = buyAndHold(hist, opt);
    bench[w.key] = metrics(b, opt.capital);
    if (w.key === 'all') yearlyAll['SPY 보유'] = bench[w.key].yearly;
    for (const v of VARIANTS) {
      const r = simulate(hist, v.seeds, { ...opt, ...v.opt });
      const m = metrics(r, opt.capital);
      rows.push({ variant: v.key, window: w.key, m, trades: r.trades, costs: r.commissionPaid, tax: r.taxPaid });
      if (w.key === 'all') yearlyAll[v.label.slice(0, 1)] = m.yearly;
      if (w.key === 'all' && v.key !== 'app') {
        console.log(`진단 ${v.key} | 주식 평균 비중 ${(r.investedAvg * 100).toFixed(0)}%`);
        for (const [t, k] of Object.entries(r.byTrack)) console.log(`진단 ${v.key} | ${t} | 매수 ${k.buys} 매도 ${k.sells} 손익 $${Math.round(k.pnl).toLocaleString()} | ${k.tickers.join(',')}`);
      }
      console.log(`${w.label} | ${v.key} | CAGR ${f1(m.cagrPct)} 세후 ${f1(m.cagrAfterTaxPct)} MDD ${f1(m.mddPct)} 샤프 ${m.sharpe.toFixed(2)} 거래 ${r.trades}`);
    }
    console.log(`${w.label} | SPY 보유 | CAGR ${f1(bench[w.key].cagrPct)} 세후 ${f1(bench[w.key].cagrAfterTaxPct)} MDD ${f1(bench[w.key].mddPct)}`);
  }

  // 판정: 결과를 모르고 고른 ③ 의 뒤 구간이 SPY 를 세후·낙폭·샤프 모두 이기는지
  const pick = (v: string, w: string) => rows.find((r) => r.variant === v && r.window === w);
  const judgeWindow = smoke ? 'all' : 'late';
  const j = pick('y2015', judgeWindow)!;
  const bj = bench[judgeWindow];
  const checks = [
    { name: '세후 연 수익률이 SPY 보유 이상', ok: j.m.cagrAfterTaxPct >= bj.cagrAfterTaxPct },
    { name: '최대 낙폭이 SPY 보다 작음', ok: j.m.mddPct > bj.mddPct },
    { name: '샤프 지수가 SPY 보다 높음', ok: j.m.sharpe > bj.sharpe },
  ];

  const md: string[] = [];
  md.push(`# ApexQuant 정직한 백테스트`, '');
  md.push(`데이터 마지막 날: ${lastDate} · 시작 자본 $${base.capital.toLocaleString()} · 수수료 ${(base.commissionPct * 100).toFixed(2)}% · 슬리피지 ${(base.slippagePct * 100).toFixed(2)}% · 양도세 ${base.taxRate * 100}% (연 ${base.taxAllowanceKrw.toLocaleString()}원 공제)`, '');
  for (const v of VARIANTS) md.push(`- ${v.label}`);
  md.push('- SPY 보유: 첫날 사서 끝까지 보유, 수수료·세금 같은 기준', '- 비트코인(IBIT)은 2014-09 부터 BTC-USD 가격으로 계산(실주문은 IBIT, 미국주식 수수료·세금)', '');
  for (const w of windows(lastDate)) {
    md.push(`## ${w.label}`, '', '| 조건 | 연 수익률 | 세후 | 최대 낙폭 | 샤프 | 거래 수 |', '|---|---:|---:|---:|---:|---:|');
    for (const v of VARIANTS) {
      const r = pick(v.key, w.key)!;
      md.push(`| ${v.label.slice(0, 1)} | ${f1(r.m.cagrPct)} | ${f1(r.m.cagrAfterTaxPct)} | ${f1(r.m.mddPct)} | ${r.m.sharpe.toFixed(2)} | ${r.trades} |`);
    }
    const bm = bench[w.key];
    md.push(`| SPY 보유 | ${f1(bm.cagrPct)} | ${f1(bm.cagrAfterTaxPct)} | ${f1(bm.mddPct)} | ${bm.sharpe.toFixed(2)} | 1 |`, '');
  }
  const years = [...new Set(Object.values(yearlyAll).flatMap((y) => Object.keys(y).map(Number)))].sort();
  const cols = Object.keys(yearlyAll);
  md.push('## 연도별 수익률 (전체 기간)', '', `| 연도 | ${cols.join(' | ')} |`, `|---|${cols.map(() => '---:').join('|')}|`);
  for (const y of years) md.push(`| ${y} | ${cols.map((c) => (yearlyAll[c][y] !== undefined ? f1(yearlyAll[c][y]) : '-')).join(' | ')} |`);
  md.push('', `## 판정 (③, ${smoke ? '예시 데이터' : '뒤 구간 2021~'} 기준)`, '');
  for (const c of checks) md.push(`- ${c.ok ? '✅' : '❌'} ${c.name}`);
  md.push('', checks.every((c) => c.ok) ? '**세 가지를 모두 통과했어요. 소액 실전 운용으로 넘어갈 수 있어요.**' : '**하나라도 못 넘으면 실전 자동매매보다 SPY 보유가 낫다는 뜻이에요.**');
  md.push('', '> 한계: ③의 재무 값은 중립값이라 엔진의 재무 점수는 쓰이지 않아요. 배당은 조정 가격에 포함되고 배당 원천징수는 반영하지 않았어요(SPY도 같은 조건). 환전 비용은 두 쪽에 똑같이 들어서 빼고 비교했어요.');

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'report.md'), md.join('\n') + '\n');
  writeFileSync(join(outDir, 'report.json'), JSON.stringify({ lastDate, options: base, rows, bench, checks }, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md.join('\n') + '\n');
  console.log(`\n결과: ${join(outDir, 'report.md')}`);
}

function doAllIn() {
  const must = (s: string) => {
    const b = loadBars(dataDir, s);
    if (!b) throw new Error(`${s} 데이터가 없습니다.`);
    return b;
  };
  const spx = must('^GSPC');
  const spy = must('SPY');
  const irx = loadBars(dataDir, '^IRX');
  const fxb = loadBars(dataDir, 'KRW=X');
  const pick = (list: string[]) => {
    const stocks: Record<string, Bars> = {};
    const fundamentals: AllInData['fundamentals'] = {};
    for (const t of list) {
      const b = loadBars(dataDir, t);
      if (b) stocks[t] = b;
      const f = loadFundamentals(join(dataDir, 'fundamentals'), t);
      if (f) fundamentals[t] = f;
    }
    return { stocks, fundamentals };
  };
  const vaccines: Record<string, Bars> = {};
  for (const t of VACCINES_2020) {
    const b = loadBars(dataDir, t);
    if (b) vaccines[t] = b;
  }
  const base = { spx, spy, btc: loadBars(dataDir, 'BTC-USD'), xrp: loadBars(dataDir, 'XRP-USD'), vaccines, fx: fxb };
  const infra = { ...base, ...pick(INFRA_2015) };
  const app = { ...base, ...pick(APP_STOCKS) };
  const lastDate = spx.dates[spx.dates.length - 1];

  const variants: { key: string; label: string; data: AllInData; opt: Partial<AllInOptions> }[] = [
    { key: 'full-infra', label: 'A 전체 전략 · 2015년 당시 인프라주', data: infra, opt: {} },
    { key: 'full-app', label: 'B 전체 전략 · 앱 종목(결과 알고 고름)', data: app, opt: {} },
    { key: 'stock-infra', label: 'C 주식 매집만 · 2015년 당시 인프라주', data: infra, opt: { btcShare: 0, pandemics: [] } },
    { key: 'full-halving', label: 'E 전체 전략 · 비트코인 반감기에 매도', data: infra, opt: { btcSellAt: 'halving' } },
    { key: 'noori-infra', label: 'D 주식 매집만 · 과잉하락 지수 없이(-50%만)', data: infra, opt: { btcShare: 0, pandemics: [], requireFundamentals: false } },
  ];
  const wins = [
    { key: 'all', label: '전체 2015~', start: '2015-01-02', end: lastDate },
    { key: 'early', label: '앞 2015~2020', start: '2015-01-02', end: '2020-12-31' },
    { key: 'late', label: '뒤 2021~', start: '2021-01-04', end: lastDate },
  ];
  const rfOf = (dates: string[]) => {
    const idx = new Map(irx?.dates.map((d, i) => [d, i]) ?? []);
    let last = 3.5;
    return dates.map((d) => {
      const i = idx.get(d);
      if (i !== undefined) last = irx!.close[i];
      return Math.max(0, last) / 100 / 252;
    });
  };
  const md: string[] = ['# 올빵 전략 백테스트 (현금 0 · 주식 매집 80% · 비트코인 20% · 팬데믹)', '', `데이터 마지막 날: ${lastDate} · 시작 $${ALLIN_DEFAULTS.capital.toLocaleString()} · 주식 수수료 0.25% · 코인 0.05% · 미국주식 양도세 22%(250만 원 공제, 코인은 2027년 전 비과세)`, ''];
  const benchOpt = { ...DEFAULT_OPTIONS };
  const hist: MarketHistory = { bars: {}, spx, vix: spx, spy, irx, fx: fxb };
  for (const w of wins) {
    md.push(`## ${w.label}`, '', '| 조건 | 연 수익률 | 세후 | 최대 낙폭 | 샤프 |', '|---|---:|---:|---:|---:|');
    for (const v of variants) {
      const r = simulateAllIn(v.data, { ...ALLIN_DEFAULTS, ...v.opt, start: w.start, end: w.end });
      const m = metrics({ dates: r.dates, nav: r.nav, rf: rfOf(r.dates), trades: 0, commissionPaid: r.fees, taxPaid: r.taxPaid, finalPreTax: r.finalPreTax, finalAfterTax: r.finalAfterTax, investedAvg: 1, byTrack: {} }, ALLIN_DEFAULTS.capital);
      md.push(`| ${v.label} | ${f1(m.cagrPct)} | ${f1(m.cagrAfterTaxPct)} | ${f1(m.mddPct)} | ${m.sharpe.toFixed(2)} |`);
      console.log(`${w.label} | ${v.key} | CAGR ${f1(m.cagrPct)} 세후 ${f1(m.cagrAfterTaxPct)} MDD ${f1(m.mddPct)} 샤프 ${m.sharpe.toFixed(2)}`);
      if (w.key === 'all') {
        for (const [s, k] of Object.entries(r.sleeves)) if (k.buys) console.log(`진단 ${v.key} | ${s} | 매수 ${k.buys} 매도 ${k.sells} 실현 $${Math.round(k.realized).toLocaleString()} 보유평가 $${Math.round(k.open).toLocaleString()} | ${k.tickers.join(',')}`);
        console.log(`진단 ${v.key} | 지수 통과 ${r.oriChecks.passed} · 실적 탓에 막힘 ${r.oriChecks.blockedByFundamentals} · 재무 없음 ${r.oriChecks.noData}`);
        if (v.key === 'full-infra') console.log(`연도별 full-infra ${JSON.stringify(Object.fromEntries(Object.entries(yearlyReturns(r, ALLIN_DEFAULTS.capital)).map(([y, p]) => [y, Math.round(p * 10) / 10])))} 최종 $${Math.round(r.finalAfterTax).toLocaleString()} 세후`);
        if (v.key === 'full-infra') for (const l of r.log.filter((x) => / (BTC|XRP) /.test(x))) console.log(`기록 ${l}`);
      }
    }
    const bres = buyAndHold(hist, { ...benchOpt, start: w.start, end: w.end, minHistory: 1 });
    const bm = metrics(bres, benchOpt.capital);
    if (w.key === 'all') console.log(`연도별 SPY ${JSON.stringify(Object.fromEntries(Object.entries(bm.yearly).map(([y, p]) => [y, Math.round(p * 10) / 10])))}`);
    md.push(`| SPY 보유 | ${f1(bm.cagrPct)} | ${f1(bm.cagrAfterTaxPct)} | ${f1(bm.mddPct)} | ${bm.sharpe.toFixed(2)} |`, '');
    console.log(`${w.label} | SPY | CAGR ${f1(bm.cagrPct)} 세후 ${f1(bm.cagrAfterTaxPct)} MDD ${f1(bm.mddPct)} 샤프 ${bm.sharpe.toFixed(2)}`);
  }
  md.push('> 코인 사이클과 팬데믹 규칙은 과거 패턴을 보고 만든 규칙이라 백테스트에 유리해요. 팬데믹은 표본이 2020년 한 번뿐이에요.');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'allin.md'), md.join('\n') + '\n');
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md.join('\n') + '\n');
}

/** 데이터 점검: 1년 고점(날짜)·최근 종가·조정 전 종가 */
function doInspect() {
  for (const t of args.slice(1).filter((a) => !a.startsWith('--'))) {
    const raw = JSON.parse(readFileSync(join(dataDir, `${encodeURIComponent(t)}.json`), 'utf8'));
    const r = raw.chart.result[0];
    const b = loadBars(dataDir, t)!;
    const n = b.dates.length - 1;
    let pk = 0;
    let pi = 0;
    for (let i = Math.max(0, n - 251); i <= n; i++) if (b.high[i] > pk) ((pk = b.high[i]), (pi = i));
    const rawClose: number[] = r.indicators.quote[0].close;
    const rawHigh: number[] = r.indicators.quote[0].high;
    const last = rawClose.length - 1;
    console.log(`점검 ${t} | 1년 고점 ${b.dates[pi]} ${pk.toFixed(2)} | 최근 ${b.dates[n]} 종가 ${b.close[n].toFixed(2)} (${((b.close[n] / pk - 1) * 100).toFixed(0)}%) | 조정전 종가 ${rawClose[last]} | 최근 30일 조정전 최고 ${Math.max(...rawHigh.slice(-30).filter((x) => x != null)).toFixed(2)} | 분할 ${JSON.stringify(r.events?.splits ?? {}).slice(0, 120)}`);
  }
}

if (cmd === 'inspect') doInspect();
else if (cmd === 'fetch') doFetch();
else if (cmd === 'allin') doAllIn();
else doRun();
