/// <reference types="node" />
/**
 * 구루별 전략 모드 데이터 검증 (2026-12-17 추가).
 *
 * · SEC 스냅샷(gurus.generated.json)이 15개 이상 구루를 담고, 종목·비중이 성립하는지
 * · 카테고리(가치·매크로·퀀트·행동주의·성장·내부자·컨센서스)가 모두 채워졌는지
 * · 목표 비중 — 재정규화 × (1 − 방어%) + SGOV/GLD 가 정확히 1.0 이 되는지
 * · 방어 슬리브 0/20/30% 선택지와 컨센서스(3명 이상 겹침) 규칙
 * · 백테스트 스냅샷이 모든 북에 대해 숫자를 갖고 있는지(사후 편향 고지와 함께 쓰인다)
 * 실행: npm test
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ALL_GURU_TICKERS,
  DEFAULT_GURU_DEFENSE,
  DEFAULT_GURU_ID,
  GURU_BACKTESTS,
  GURU_CATEGORIES,
  GURU_DATA,
  GURU_DEFENSE_CHOICES,
  GURU_DEFENSE_INNER,
  GURU_IDS,
  GURU_PROFILES,
  guruById,
  guruTargets,
  guruTargetWeightSum,
  guruTickers,
  overlapTickers,
  searchGurus,
} from '../src/data/gurus';
import { STRATEGY_MODES } from '../src/engine/presets';

const TICKER = /^[A-Z][A-Z0-9.-]{0,6}$/;

test('구루 모드: 15개 이상의 구루가 SEC 공시 종목을 갖고 있다', () => {
  assert.ok(GURU_PROFILES.length >= 15, `구루 ${GURU_PROFILES.length}명`);
  assert.ok(GURU_IDS.includes(DEFAULT_GURU_ID));
  assert.ok(STRATEGY_MODES.some((m) => m.id === 'GURU'));

  // META 해설이 빠진 구루는 목록에서 빠지므로, SEC 데이터의 모든 id 가 화면에 있어야 한다.
  for (const raw of Object.values(GURU_DATA.gurus)) {
    assert.ok(GURU_IDS.includes(raw.id), `${raw.id} 프로필 없음`);
  }
  for (const p of GURU_PROFILES) {
    if (p.category === 'INSIDER') continue; // 매수 신호가 없는 기간에는 북이 비어 있다.
    assert.ok(p.holdings.length > 0, `${p.id} 종목 없음`);
    assert.ok(p.reportDate, `${p.id} 기준일 없음`);
    for (const h of p.holdings) {
      assert.match(h.ticker, TICKER, `${p.id} ${h.ticker}`);
      assert.ok(h.weightPct > 0 && h.weightPct <= 100, `${p.id} ${h.ticker} 비중 ${h.weightPct}`);
    }
    const tickers = p.holdings.map((h) => h.ticker);
    assert.equal(new Set(tickers).size, tickers.length, `${p.id} 중복 티커`);
  }
});

test('구루 모드: 카테고리 7종이 모두 채워져 있고 검색·필터가 동작한다', () => {
  const cats = new Set(GURU_PROFILES.map((p) => p.category));
  for (const c of GURU_CATEGORIES) assert.ok(cats.has(c.key), `${c.key} 비어 있음`);

  assert.ok(searchGurus('', 'VALUE').every((p) => p.category === 'VALUE'));
  assert.ok(searchGurus('', 'ALL').length === GURU_PROFILES.length);
  const aapl = searchGurus('AAPL', 'ALL');
  assert.ok(aapl.some((p) => p.id === 'buffett'), 'AAPL 보유 구루 검색');
  assert.ok(searchGurus('woo', 'ALL').some((p) => p.id === 'wood'));
  assert.equal(searchGurus('zzzz-none', 'ALL').length, 0);
});

test('구루 모드: 방어 슬리브 0/20/30% 모두 목표 비중 합이 정확히 1.0', () => {
  assert.deepEqual([...GURU_DEFENSE_CHOICES], [0, 20, 30]);
  assert.equal(DEFAULT_GURU_DEFENSE, 30);
  for (const p of GURU_PROFILES) {
    for (const def of GURU_DEFENSE_CHOICES) {
      if (!p.holdings.length && def === 0) continue; // 종목도 방어도 없으면 목표가 없다
      const sum = guruTargetWeightSum(p, def);
      assert.ok(Math.abs(sum - 1) < 1e-9, `${p.id} 방어 ${def}% 합 ${sum}`);
      const tickers = guruTargets(p, def).map((t) => t.ticker);
      assert.equal(new Set(tickers).size, tickers.length, `${p.id} 목표 중복`);
      if (def > 0) {
        for (const t of Object.keys(GURU_DEFENSE_INNER)) assert.ok(tickers.includes(t));
      } else {
        assert.ok(!tickers.includes('SGOV'), `${p.id} 방어 0% 인데 SGOV`);
      }
    }
  }
});

test('구루 모드: 상위 N종목은 100%로 재정규화되고, 원래 비중(coverage)은 따로 남는다', () => {
  const buffett = guruById('buffett');
  const targets = guruTargets(buffett, 0);
  const clone = targets.filter((t) => t.track === 'GURU_CLONE');
  assert.equal(clone.length, buffett.holdings.length);
  for (const t of clone) {
    const raw = buffett.holdings.find((h) => h.ticker === t.ticker)!;
    const tot = buffett.holdings.reduce((s, h) => s + h.weightPct, 0);
    assert.ok(Math.abs(t.weight - raw.weightPct / tot) < 1e-9);
  }
  // 실제 13F 비중 합이 100%가 아니라는 사실이 화면에 쓰인다.
  assert.ok(buffett.coveragePct < 100);
  assert.ok(Math.abs(buffett.coveragePct - buffett.holdings.reduce((s, h) => s + h.weightPct, 0)) < 0.01);

  const withDefense = guruTargets(buffett, 30);
  const cloneSum = withDefense.filter((t) => t.track === 'GURU_CLONE').reduce((s, t) => s + t.weight, 0);
  assert.ok(Math.abs(cloneSum - 0.7) < 1e-9);
  const sgov = withDefense.find((t) => t.ticker === 'SGOV')!;
  const gld = withDefense.find((t) => t.ticker === 'GLD')!;
  assert.ok(Math.abs(sgov.weight - 0.24) < 1e-9);
  assert.ok(Math.abs(gld.weight - 0.06) < 1e-9);
});

test('구루 모드: 티커 목록은 목표 + 대기 자산(SGOV·GLD)을 포함한다', () => {
  const wood = guruById('wood');
  const t = guruTickers(wood, 30);
  assert.ok(t.includes('SGOV') && t.includes('GLD'));
  for (const h of wood.holdings) assert.ok(t.includes(h.ticker));
  assert.ok(ALL_GURU_TICKERS.length > 40);
  assert.equal(new Set(ALL_GURU_TICKERS).size, ALL_GURU_TICKERS.length);
});

test('구루 모드: 컨센서스는 3명 이상이 겹친 종목 상위 10, 동일가중', () => {
  const cons = guruById('consensus');
  assert.equal(cons.category, 'CONSENSUS');
  assert.ok(cons.holdings.length > 0 && cons.holdings.length <= 10);
  const w = cons.holdings[0].weightPct;
  for (const h of cons.holdings) assert.ok(Math.abs(h.weightPct - w) < 1e-9);
  for (const m of cons.members ?? []) assert.ok(m.gurus.length >= 3, `${m.ticker} ${m.gurus.length}명`);
  // 많이 겹친 순서
  const counts = (cons.members ?? []).map((m) => m.gurus.length);
  assert.deepEqual(counts, [...counts].sort((a, b) => b - a));
});

test('구루 모드: 내부자 Form 4 는 매수만 담고, 없으면 방어 자산으로 대기한다', () => {
  const ins = guruById('insider');
  assert.equal(ins.category, 'INSIDER');
  assert.equal(ins.positionCount, GURU_DATA.insiders.book.length);
  const booked = new Set(GURU_DATA.insiders.book.map((b) => b.ticker));
  for (const h of ins.holdings) assert.ok(booked.has(h.ticker));
  for (const p of GURU_DATA.insiders.people) {
    for (const buy of p.purchases) assert.ok((buy.ticker ?? '').length > 0);
  }
  // 매수 0건이어도 방어 30% 목표는 SGOV/GLD 로 채워진다(현금 대기).
  const onlyDefense = guruTargets({ ...ins, holdings: [] }, 30);
  assert.deepEqual(onlyDefense.map((t) => t.ticker).sort(), ['GLD', 'SGOV']);
});

test('구루 모드: 구루 비교 — 겹치는 종목을 셀 수 있다', () => {
  const a = guruById('tepper');
  const b = guruById('coleman');
  const common = overlapTickers(a, b);
  for (const t of common) {
    assert.ok(a.holdings.some((h) => h.ticker === t));
    assert.ok(b.holdings.some((h) => h.ticker === t));
  }
  assert.equal(new Set(common).size, common.length);
});

test('구루 모드: 백테스트 스냅샷은 모든 북에 순수·방어 30% 수치를 갖는다', () => {
  assert.ok(GURU_BACKTESTS.start < GURU_BACKTESTS.end);
  assert.ok(GURU_BACKTESTS.spy, 'S&P 500 비교값');
  for (const p of GURU_PROFILES) {
    if (p.category === 'INSIDER') continue; // 내부자 북은 시점별로 종목이 바뀌어 재현 백테스트가 없다
    const bt = GURU_BACKTESTS.books[p.id];
    assert.ok(bt?.pure && bt?.def30, `${p.id} 백테스트 없음`);
    for (const run of [bt.pure, bt.def30]) {
      assert.ok(Number.isFinite(run.cagrPct));
      assert.ok(run.mddPct <= 0);
      assert.ok(run.years > 5);
    }
    // 방어 슬리브가 있으면 낙폭은 줄고 수익도 줄어드는 게 정상이다.
    assert.ok(bt.def30!.mddPct >= bt.pure!.mddPct, `${p.id} 방어가 낙폭을 키웠다`);
  }
  assert.match(GURU_BACKTESTS.note, /사후 편향|look-ahead/);
});
