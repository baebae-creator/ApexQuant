/// <reference types="node" />
/**
 * 구루 전환 확인 + 0주 유령 포지션 정리 (2026-12-17 사용자 신고·요구).
 *
 * 신고: 전량 매도한 종목이 홈 보유 목록에 `수량 0.00 · $0.00` 으로 남았다.
 * 요구: '따라가기'를 누를 때 새 구루에 없는 기존 보유의 **매도에 동의**를 체크받고,
 *       동의하면 바로 매도·매수까지 집행돼 보유가 새 북으로 바뀐다.
 *
 * 여기서는 그 두 가지의 순수 함수 부분을 검증한다.
 * · prunePositions / isGhostPosition — 0주·0달러 줄 제거
 * · applyGuruSignal 전량 매도 · planGuruClone 청산 — 잔여 0주가 남지 않는지
 * · planGuruSwitch — 매도 대상·유지·매수 종목 수 산출
 * 실행: npm test
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  POSITION_EPS_SHARES,
  applyPaperBuy,
  isGhostPosition,
  prunePositions,
  type Position,
} from '../src/engine/portfolio';
import { applyGuruSignal, planGuruClone } from '../src/engine/guruClone';
import { guruById, guruTargets } from '../src/data/gurus';
import { planGuruSwitch } from '../src/lib/guruSwitch';

function pos(ticker: string, shares: number, entryPrice: number, id = `pos_${ticker}`): Position {
  return {
    id,
    track: 'GURU_CLONE',
    ticker,
    assetClass: 'EQUITY',
    sector: 'GENERAL',
    shares,
    entryPrice,
    stopLow: 0,
    trancheStep: 1,
    openedAt: new Date('2026-01-02T00:00:00Z').toISOString(),
  };
}

const quotes = (prices: Record<string, number>) =>
  Object.fromEntries(Object.entries(prices).map(([t, p]) => [t, { price: p }]));

test('유령 포지션: 0주·1센트 이하 줄은 보유가 아니다', () => {
  assert.equal(isGhostPosition(pos('CEG', 0, 300)), true);
  assert.equal(isGhostPosition(pos('CEG', 1e-9, 300)), true);
  assert.equal(isGhostPosition(pos('CEG', 0.00001, 1)), true); // $0.00001 — 1센트 이하
  assert.equal(isGhostPosition(pos('CEG', 1, 300)), false);
  // 시세를 주면 그 가격으로 평가한다(평단가보다 낮아도 1센트 넘으면 보유).
  assert.equal(isGhostPosition(pos('CEG', 0.001, 300), 300), false);
  assert.ok(POSITION_EPS_SHARES <= 1e-6);
});

test('유령 포지션: 저장본을 불러올 때 prunes 되고 순서·실보유는 유지된다', () => {
  const rows = [
    pos('CEG', 0, 300, 'a'),
    pos('NVDA', 10, 200, 'b'),
    pos('TSM', 4.2e-12, 250, 'c'),
    pos('PFE', 2, 25, 'd'),
    pos('SGOV', 0.000001, 100, 'e'),
  ];
  const kept = prunePositions(rows);
  assert.deepEqual(kept.map((p) => p.ticker), ['NVDA', 'PFE']);
  assert.deepEqual(kept.map((p) => p.id), ['b', 'd']);
});

test('유령 포지션: 전량 매도 시 잔여 주식이 남지 않고 보유 목록에서 사라진다', () => {
  // 65.008주 × $250 처럼 소수점이 있는 보유를 현재가로 전량 매도.
  const book = { cash: 0, positions: [pos('CEG', 65.008, 250), pos('KO', 10, 60)] };
  const value = 65.008 * 250;
  const res = applyGuruSignal(book, {
    side: 'SELL',
    track: 'GURU_CLONE',
    ticker: 'CEG',
    amount: value,
    price: 250,
  });
  assert.equal(res.ok, true);
  assert.equal(res.positions.filter((p) => p.ticker === 'CEG').length, 0);
  assert.equal(res.positions.length, 1);
  assert.equal(res.positions[0].ticker, 'KO');

  // 몇 번을 팔아도 0주 줄이 생기지 않는다.
  const res2 = applyGuruSignal(res, {
    side: 'SELL',
    track: 'GURU_CLONE',
    ticker: 'CEG',
    amount: value,
    price: 250,
  });
  assert.equal(res2.ok, false);
  assert.equal(res2.positions.filter((p) => p.ticker === 'CEG').length, 0);
});

test('유령 포지션: 0주 줄은 새 스캔의 매도·매수 시그널을 만들지 않는다', () => {
  const plan = planGuruClone({
    cash: 10_000,
    positions: [pos('CEG', 1e-9, 300), pos('NVDA', 10, 100)],
    quotes: quotes({ CEG: 300, NVDA: 100, AAPL: 50 }),
    targets: [{ ticker: 'AAPL', track: 'GURU_CLONE', weight: 1 }],
  });
  assert.equal(plan.signals.some((s) => s.ticker === 'CEG'), false, '0주 CEG 매도 시그널');
  assert.ok(plan.signals.every((s) => (s.amount ?? 0) > 0.01), '$0.00 시그널');
  const exit = plan.signals.find((s) => s.ticker === 'NVDA')!;
  assert.equal(exit.reasonCode, 'GURU_SWITCH_EXIT');
});

test('유령 포지션: 매수 합산도 0주 줄을 남기지 않는다', () => {
  const rows = [pos('AAPL', 0, 100, 'gone'), pos('AAPL', 2, 50, 'live')];
  const next = applyPaperBuy(rows, {
    ticker: 'AAPL',
    track: 'GURU_CLONE',
    assetClass: 'EQUITY',
    funded: 100,
    price: 50,
  });
  assert.equal(next.length, 1);
  assert.ok(Math.abs(next[0].shares - 4) < 1e-9);
});

test('구루 전환 계획: 새 구루에 없는 종목만 매도 대상으로 잡는다', () => {
  const buffett = guruById('buffett');
  const targets = guruTargets(buffett, 100);
  assert.ok(targets.length >= 5);
  const keep = targets[0].ticker;
  const alsoKeep = targets[1].ticker;
  const prices = Object.fromEntries(targets.map((t) => [t.ticker, 100]));
  const rows = [
    pos(keep, 10, 100), // 새 북에 있음 — 유지
    pos('CEG', 5, 300), // 새 북에 없음 — 매도
    pos('TSM', 2, 250), // 새 북에 없음 — 매도
    pos(alsoKeep, 1, 100), // 유지
    pos('PFE', 0, 25), // 0주 — 세지 않는다
  ];
  const plan = planGuruSwitch({
    fromId: 'telecom',
    toId: buffett.id,
    positions: rows,
    prices: { ...prices, CEG: 300, TSM: 250 },
    allocPct: 100,
    nav: 100_000,
  });
  assert.deepEqual(plan.sells.map((s) => s.ticker).sort(), ['CEG', 'TSM']);
  assert.equal(plan.keepCount, 2);
  assert.equal(plan.sellTotal, 5 * 300 + 2 * 250);
  assert.equal(plan.buyCount, targets.length);
  assert.equal(plan.fromId, 'telecom');
  assert.equal(plan.toId, buffett.id);
  // 매도액 큰 순서
  assert.equal(plan.sells[0].ticker, 'CEG');
});

test('구루 전환 계획: 보유가 모두 새 북에 있으면 매도 동의가 필요 없다', () => {
  const buffett = guruById('buffett');
  const targets = guruTargets(buffett, 100);
  const prices = Object.fromEntries(targets.map((t) => [t.ticker, 50]));
  const rows = targets.slice(0, 3).map((t) => pos(t.ticker, 2, 50));
  const plan = planGuruSwitch({
    fromId: 'simons',
    toId: buffett.id,
    positions: rows,
    prices,
    allocPct: 100,
    nav: 1_000,
  });
  assert.equal(plan.sells.length, 0);
  assert.equal(plan.keepCount, 3);
});

test('구루 전환 계획: 빈 계좌면 매도 대상이 없고 매수 종목만 있다', () => {
  const plan = planGuruSwitch({
    fromId: 'simons',
    toId: 'buffett',
    positions: [],
    prices: {},
    allocPct: 50,
    nav: 100_000,
  });
  assert.equal(plan.sells.length, 0);
  assert.equal(plan.sellTotal, 0);
  assert.equal(plan.keepCount, 0);
  assert.ok(plan.buyCount > 0);
});

test('구루 전환 계획: 동의 후 전량 집행하면 보유가 새 북 종목만 남는다', () => {
  const buffett = guruById('buffett');
  const targets = guruTargets(buffett, 100);
  const prices: Record<string, number> = Object.fromEntries(targets.map((t) => [t.ticker, 100]));
  const rows = [
    pos('CEG', 100, 300), // 30,000
    pos('TSM', 100, 250), // 25,000
    pos('NVDA', 100, 150), // 15,000
    pos('PFE', 1_200, 25), // 30,000 — 합계 100,000
  ];
  Object.assign(prices, { CEG: 300, TSM: 250, NVDA: 150, PFE: 25 });
  const nav = 100_000;
  const book = { cash: 0, positions: rows };
  assert.ok(Math.abs(rows.reduce((s, p) => s + p.shares * prices[p.ticker], 0) - nav) < 1e-9);

  const plan = planGuruClone({ cash: book.cash, positions: book.positions, quotes: quotes(prices), targets });
  let live = book;
  for (const s of plan.signals) {
    const r = applyGuruSignal(live, {
      side: s.side,
      track: 'GURU_CLONE',
      ticker: s.ticker,
      amount: s.amount,
      price: s.price,
      prices,
    });
    if (r.ok) live = { cash: r.cash, positions: r.positions };
  }
  const held = live.positions.map((p) => p.ticker).sort();
  const targetSet = new Set(targets.map((t) => t.ticker));
  // 옛 구루 종목(CEG·TSM·NVDA·PFE)은 하나도 남지 않고, 남은 건 모두 새 북 종목이다.
  for (const t of ['CEG', 'TSM', 'NVDA', 'PFE']) assert.equal(held.includes(t), false, `${t} 잔존`);
  for (const t of held) assert.ok(targetSet.has(t), `${t} 는 새 북에 없다`);
  // 1%p 밴드($1,000)보다 작은 꼬리 종목은 설계대로 건너뛸 수 있다.
  assert.ok(held.length >= targets.length - 2, `산 종목 ${held.length}/${targets.length}`);
  assert.equal(live.positions.some((p) => p.shares <= POSITION_EPS_SHARES), false);
  assert.ok(Math.abs(live.cash) < nav * 0.02, `남은 현금 ${live.cash}`);
});
