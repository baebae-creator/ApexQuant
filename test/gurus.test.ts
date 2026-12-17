/// <reference types="node" />
/**
 * 구루 전략 데이터 검증 (2026-12-17 구루픽 수준 확장).
 *
 * · SEC 13F 공시 기반 구루가 80명 이상, 보유 종목·비중·13F 금액이 성립하는지
 * · Form 4 내부자 40명, 컨센서스·행동주의 13D 합성 모드가 만들어지는지
 * · 목표 비중 — 상위 15종목 재정규화 × 투자 비중(%) 이고 방어 슬리브(SGOV/GLD)가 없는지
 * · 투자 비중 선택지(25/50/75/100)와 저장값 보정
 * · 사진 매칭(실사 사진이 있는 구루)과 이니셜 폴백
 * · 백테스트 스냅샷은 100% 순수 수치, 없는 구루는 13F 수익률로 대체되는지
 * 실행: npm test
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CLONE_TOP_N,
  DEFAULT_GURU_ALLOCATION,
  DEFAULT_GURU_ID,
  FORM4_DATA,
  GURU_ALLOCATION_CHOICES,
  GURU_ALLOCATION_MAX,
  GURU_ALLOCATION_MIN,
  GURU_BACKTESTS,
  GURU_DATA,
  GURU_IDS,
  GURU_KINDS,
  GURU_PROFILES,
  cloneHoldings,
  clampGuruAllocation,
  guruById,
  guruTargets,
  guruTargetWeightSum,
  guruTickers,
  holdersOf,
  overlapTickers,
  searchGurus,
} from '../src/data/gurus';
import { GURU_PHOTO_IDS } from '../src/data/guruPhotos';
import fs from 'node:fs';
import path from 'node:path';
import { allocationRun, pureRun } from '../src/lib/backtestView';

const TICKER = /^[A-Z][A-Z0-9.-]{0,6}$/;

test('구루: 13F 구루가 80명 이상이고 보유 데이터가 성립한다', () => {
  const funds = GURU_PROFILES.filter((p) => p.kind === '13F');
  assert.ok(funds.length >= 80, `13F 구루 ${funds.length}명`);
  assert.ok(GURU_IDS.includes(DEFAULT_GURU_ID));

  for (const p of funds) {
    assert.ok(p.holdings.length > 0, `${p.id} 종목 없음`);
    assert.ok(p.reportDate, `${p.id} 기준일 없음`);
    for (const h of p.holdings) {
      assert.match(h.ticker, TICKER, `${p.id} ${h.ticker}`);
      assert.ok(h.weightPct >= 0 && h.weightPct <= 100, `${p.id} ${h.ticker} 비중 ${h.weightPct}`);
      assert.ok(h.valueUsd > 0, `${p.id} ${h.ticker} 금액 ${h.valueUsd}`);
    }
    // 같은 티커가 여러 줄(주식 클래스·옵션 라인)로 나올 수 있다 — 목표 비중은 합쳐서 쓴다.
    for (const h of p.holdings) assert.ok(h.ticker.length > 0);
    // 13F 금액 큰 순서
    for (let i = 1; i < p.holdings.length; i += 1) {
      assert.ok(p.holdings[i - 1].valueUsd >= p.holdings[i].valueUsd, `${p.id} 정렬`);
    }
  }
});

test('구루: 종류 4종(13F·행동주의·내부자·컨센서스)이 모두 있다', () => {
  for (const k of GURU_KINDS) {
    assert.ok(GURU_PROFILES.some((p) => p.kind === k.key), `${k.key} 없음`);
  }
  const cons = GURU_PROFILES.find((p) => p.kind === 'CONSENSUS');
  assert.ok(cons && cons.holdings.length > 0 && cons.holdings.length <= 10);
  const w = cons!.holdings[0].weightPct;
  for (const h of cons!.holdings) assert.ok(Math.abs(h.weightPct - w) < 1e-9, '컨센서스는 동일가중');
  const act = GURU_PROFILES.find((p) => p.kind === 'ACTIVIST');
  assert.ok(act && act.holdings.length > 0, '행동주의 13D 모드');
  assert.ok((act!.members ?? []).length > 0);
  const ins = GURU_PROFILES.find((p) => p.id === 'insider');
  assert.ok(ins, '내부자 장내 매수 합성 모드');
});

test('구루: Form 4 내부자 40명이 들어오고 거래 내역이 있다', () => {
  assert.ok(FORM4_DATA.gurus.length >= 40, `내부자 ${FORM4_DATA.gurus.length}명`);
  const insiders = GURU_PROFILES.filter((p) => p.kind === 'INSIDER');
  assert.ok(insiders.length >= 40, `내부자 프로필 ${insiders.length}개`);
  const withForm4 = GURU_PROFILES.filter((p) => p.form4);
  assert.ok(withForm4.length >= 40);
  for (const p of withForm4) {
    assert.ok((p.form4?.transactions ?? []).length > 0, `${p.id} 거래 없음`);
  }
  // 합성 '내부자 장내 매수'는 코드 P 만 담는다(있을 때).
  const synth = GURU_PROFILES.find((p) => p.id === 'insider');
  for (const b of synth?.insiderBook ?? []) assert.ok(b.people.length > 0, `${b.ticker} 매수자 없음`);
});

test('구루: 검색은 이름·펀드·티커로 동작하고 종류 필터가 맞다', () => {
  assert.ok(searchGurus('AAPL', 'ALL').some((p) => p.id === 'buffett'), 'AAPL 보유 구루 검색');
  assert.ok(searchGurus('berkshire', 'ALL').some((p) => p.id === 'buffett'));
  for (const k of GURU_KINDS) {
    assert.ok(searchGurus('', k.key).every((p) => p.kind === k.key));
  }
  assert.equal(searchGurus('zzzz-none', 'ALL').length, 0);
  assert.ok(searchGurus('', 'ALL').length === GURU_PROFILES.length);
});

test('구루: 투자 비중 선택지와 저장값 보정', () => {
  assert.deepEqual([...GURU_ALLOCATION_CHOICES], [25, 50, 75, 100]);
  assert.equal(DEFAULT_GURU_ALLOCATION, 100);
  assert.equal(clampGuruAllocation(undefined), 100);
  assert.equal(clampGuruAllocation(-5), GURU_ALLOCATION_MIN);
  assert.equal(clampGuruAllocation(300), GURU_ALLOCATION_MAX);
  assert.equal(clampGuruAllocation(37.4), 37);
  assert.equal(clampGuruAllocation('50'), 50);
});

test('구루: 목표 비중 합 = 투자 비중(%) 이고 방어 슬리브(SGOV·GLD)가 없다', () => {
  for (const p of GURU_PROFILES) {
    for (const alloc of GURU_ALLOCATION_CHOICES) {
      if (!p.holdings.length) {
        assert.equal(guruTargets(p, alloc).length, 0, `${p.id} 종목 없는데 목표가 있다`);
        continue;
      }
      const targets = guruTargets(p, alloc);
      const sum = guruTargetWeightSum(p, alloc);
      assert.ok(Math.abs(sum - alloc / 100) < 1e-9, `${p.id} ${alloc}% 합 ${sum}`);
      assert.ok(targets.length <= CLONE_TOP_N, `${p.id} 목표 ${targets.length}종목 — 상위 ${CLONE_TOP_N} 초과`);
      const tickers = targets.map((t) => t.ticker);
      assert.equal(new Set(tickers).size, tickers.length, `${p.id} 목표 중복`);
      assert.ok(!tickers.includes('SGOV'), `${p.id} SGOV 목표가 남아 있다`);
      assert.ok(!targets.some((t) => t.track !== 'GURU_CLONE'), `${p.id} 다른 트랙 목표`);
    }
  }
});

test('구루: 상위 N종목은 100%로 재정규화되고, 원래 비중(coverage)은 따로 남는다', () => {
  const buffett = guruById('buffett');
  const targets = guruTargets(buffett, 100);
  assert.equal(targets.length, Math.min(CLONE_TOP_N, buffett.holdings.length));
  const top = cloneHoldings(buffett);
  const tot = top.reduce((s, h) => s + h.weightPct, 0);
  for (const t of targets) {
    const raw = top.find((h) => h.ticker === t.ticker)!;
    assert.ok(Math.abs(t.weight - raw.weightPct / tot) < 1e-9);
  }
  // 실제 13F 비중 합이 100%가 아니라는 사실이 화면에 쓰인다.
  assert.ok(buffett.coveragePct < 100);
  assert.ok(Math.abs(buffett.coveragePct - buffett.holdings.reduce((s, h) => s + h.weightPct, 0)) < 0.01);

  // 50% 비중이면 종목 목표가 정확히 절반이 된다.
  const half = guruTargets(buffett, 50);
  for (const t of half) {
    const full = targets.find((x) => x.ticker === t.ticker)!;
    assert.ok(Math.abs(t.weight - full.weight / 2) < 1e-9);
  }
});

test('구루: 시세 대상은 추종 상위 종목뿐(전체 보유를 다 받지 않는다)', () => {
  const simons = guruById('simons');
  assert.ok(simons.holdings.length >= 10);
  const t = guruTickers(simons, 50);
  assert.ok(t.length <= CLONE_TOP_N, `${t.length}종목`);
  assert.ok(!t.includes('SGOV') && !t.includes('GLD'));
  for (const ticker of t) assert.ok(simons.holdings.some((h) => h.ticker === ticker));
});

test('구루: 실사 사진 파일이 실제로 있고, 없는 구루는 폴백 대상이다', () => {
  assert.ok(GURU_PHOTO_IDS.length >= 60, `사진 ${GURU_PHOTO_IDS.length}장`);
  const dir = path.join(process.cwd(), 'assets', 'gurus');
  for (const id of ['buffett', 'wood', 'marks', 'asness', 'dimon', 'pichai', 'simons']) {
    assert.ok(GURU_PHOTO_IDS.includes(id), `${id} 사진 매핑 없음`);
    const file = path.join(dir, `${id}.jpg`);
    assert.ok(fs.existsSync(file), `${id} 사진 파일 없음`);
    assert.ok(fs.statSync(file).size > 3000, `${id} 사진이 너무 작다`);
  }
  // 사진이 없는 구루도 프로필은 정상이다(아바타가 이니셜로 폴백).
  const missing = GURU_PROFILES.filter((p) => !GURU_PHOTO_IDS.includes(p.id));
  assert.ok(missing.length > 0);
  for (const p of missing.slice(0, 5)) assert.ok(p.name.ko.length > 0);
});

test('구루: 모든 13F·컨센서스·13D 북에 장기 백테스트가 있고, 개별 내부자만 없다', () => {
  assert.ok(GURU_BACKTESTS.start < GURU_BACKTESTS.end);
  assert.ok(GURU_BACKTESTS.spy, 'S&P 500 비교값');
  assert.ok(GURU_BACKTESTS.end > '2026-12-01', `백테스트 끝 ${GURU_BACKTESTS.end}`);

  // 13F 구루 전원 + 컨센서스 + 행동주의 13D + 내부자 매수 합성 북 — 실측 백테스트가 있다.
  const funds = GURU_PROFILES.filter((p) => p.kind === '13F');
  const withBt = funds.filter((p) => p.bt?.pure);
  assert.equal(withBt.length, funds.length, `백테스트 있는 13F ${withBt.length}/${funds.length}`);
  for (const id of ['consensus', 'activist', 'insider']) {
    const p = GURU_PROFILES.find((x) => x.id === id);
    assert.ok(p, `${id} 프로필 없음`);
    assert.ok(p!.bt?.pure, `${id} 백테스트 없음`);
  }

  for (const p of GURU_PROFILES) {
    const run = p.bt?.pure;
    if (!run) continue;
    assert.ok(Number.isFinite(run.cagrPct), `${p.id} cagr`);
    assert.ok(Number.isFinite(run.sharpe), `${p.id} sharpe`);
    assert.ok(run.mddPct <= 0, `${p.id} mdd ${run.mddPct}`);
    assert.ok(run.years > 10, `${p.id} 기간 ${run.years}`);
    assert.ok(Object.keys(run.annual).length >= 10, `${p.id} 연도별 ${Object.keys(run.annual).length}`);
    assert.ok(Object.keys(run.weights).length > 0 && Object.keys(run.weights).length <= CLONE_TOP_N, `${p.id} 종목 수`);
  }

  // 개별 Form 4 내부자(40명)는 한 사람의 최근 거래라 백테스트하지 않는다 — 정직하게 미제공.
  const solo = GURU_PROFILES.filter((p) => p.kind === 'INSIDER' && p.id !== 'insider');
  assert.ok(solo.length >= 40, `개별 내부자 ${solo.length}`);
  for (const p of solo) assert.equal(p.bt?.pure, undefined, `${p.id} 는 백테스트가 없어야 한다`);

  assert.match(GURU_BACKTESTS.note, /사후 편향|look-ahead/);
});

test('구루: 백테스트 북의 종목·비중이 앱이 실제로 따라가는 목표와 같다', () => {
  let checked = 0;
  for (const p of GURU_PROFILES) {
    const run = p.bt?.pure;
    if (!run) continue;
    const targets = guruTargets(p, 100);
    const a = Object.keys(run.weights).sort();
    const b = targets.map((t) => t.ticker).sort();
    assert.deepEqual(a, b, `${p.id} 종목 불일치`);
    for (const t of targets) {
      assert.ok(
        Math.abs(run.weights[t.ticker] - t.weight) < 1e-3,
        `${p.id} ${t.ticker} 비중 ${run.weights[t.ticker]} vs ${t.weight}`,
      );
    }
    checked += 1;
  }
  assert.ok(checked >= 80, `검증한 북 ${checked}`);
});

test('구루: 6분기 이력과 예상 평단가·괴리율이 채워져 있다', () => {
  const buffett = guruById('buffett');
  assert.ok(buffett.historySeries.length >= 4, '분기 이력');
  const withEst = buffett.holdings.filter((h) => h.estAvg !== null);
  assert.ok(withEst.length > 0, '예상 평단가');
  for (const h of withEst) {
    assert.ok(h.estAvg! > 0);
    if (h.price !== null && h.premiumPct !== null) {
      assert.ok(Math.abs(((h.price - h.estAvg!) / h.estAvg!) * 100 - h.premiumPct) < 1.5, `${h.ticker} 괴리율`);
    }
  }
  assert.ok(buffett.holdings.some((h) => h.trend.length >= 2), '6분기 비중 추이');
});

test('구루: 종목별 보유 구루(overlap)를 셀 수 있고 비교도 된다', () => {
  const holders = holdersOf('AAPL');
  assert.ok(holders.length > 0);
  for (const h of holders) assert.ok(GURU_IDS.includes(h.guruId));
  const a = guruById('tepper');
  const b = guruById('coleman');
  const common = overlapTickers(a, b);
  for (const t of common) {
    assert.ok(a.holdings.some((h) => h.ticker === t));
    assert.ok(b.holdings.some((h) => h.ticker === t));
  }
  assert.equal(new Set(common).size, common.length);
});

test('투자 비중 환산: 100%는 원본 그대로, 낮추면 수익·낙폭이 비례해 줄어든다', () => {
  const pure = guruById('buffett').bt?.pure;
  assert.ok(pure);
  const full = pureRun(pure);
  assert.ok(full && full.cagrPct === pure!.cagrPct);

  const half = allocationRun(pure, 50);
  assert.ok(half);
  assert.ok(Math.abs(half!.cagrPct - pure!.cagrPct * 0.5) < 0.6, `half cagr ${half!.cagrPct}`);
  assert.ok(Math.abs(half!.mddPct - pure!.mddPct * 0.5) < 1e-9);
  const y = Object.keys(pure!.annual)[0];
  assert.ok(Math.abs((half!.annual[y] ?? 0) - pure!.annual[y] / 2) < 0.01);

  const none = allocationRun(pure, 0);
  assert.ok(none);
  assert.ok(Math.abs(none!.finalUsd - 100_000) < 1, '0%면 현금 그대로');
  assert.ok(Math.abs(none!.mddPct) < 1e-9);
});
