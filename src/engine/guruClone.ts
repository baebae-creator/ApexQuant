/**
 * 구루 클론 엔진 — 2026-12-17 추가.
 *
 * '13F 클론 + 방어·급락'(`src/engine/thirteenF.ts`)과 **나란히** 존재하는 범용 엔진이다.
 *   · `THIRTEEN_F` 모드: 드러켄밀러+르네상스 고정 북 + 급락 슬리브 (기존 그대로)
 *   · `GURU` 모드: 사용자가 고른 구루의 최신 13F 상위 종목 + 선택한 방어 슬리브
 *
 * 규칙
 *   1) 목표 비중 = 구루 상위 종목을 100%로 재정규화 × (1 − 방어%) + 방어 슬리브(SGOV/GLD).
 *   2) 총자산 1%(최소 $50) 이상 벗어나면 매도 → 매수 순서로 다시 맞춘다.
 *   3) 모드를 바꿔 이전 구루의 종목이 목표에 없으면 전량 매도한다(GURU_SWITCH_EXIT).
 *      그렇지 않으면 옛 종목과 새 종목이 섞여 '그 구루를 따른다'는 말이 거짓이 된다.
 *   4) 급락 매수는 없다 — 이 모드는 공시된 북을 따라가는 것이 목적이다.
 *
 * 정직한 표기: 13F 는 분기 말 기준이고 공시까지 최대 45일 걸린다. 카드에 기준일을 같이 띄운다.
 */
import {
  MIN_ORDER_USD,
  applyPaperBuy,
  round2,
  round4,
  type AssetClass,
  type Position,
} from './tripleEngine';
import { guruAssetClassOf, guruSectorOf, type GuruTarget } from '../data/gurus';

export type GuruTrack = 'GURU_CLONE' | 'GURU_DEFENSE';

export type GuruAction = 'BUY_GURU_CLONE' | 'SELL_GURU_CLONE' | 'BUY_GURU_DEFENSE' | 'SELL_GURU_DEFENSE';

export type GuruReasonCode = 'GURU_BUILD' | 'GURU_REBALANCE' | 'GURU_SWITCH_EXIT';

export interface GuruQuoteView {
  price: number;
}

export interface GuruSignal {
  action: GuruAction;
  track: GuruTrack;
  ticker: string;
  side: 'BUY' | 'SELL';
  amount: number;
  price: number;
  shares: number;
  reasonCode: GuruReasonCode;
  reasonParams?: Record<string, number | string>;
  assetClass: AssetClass;
  sector: string;
  at: string;
}

export interface GuruBook {
  cash: number;
  positions: Position[];
}

export interface GuruApplyInput {
  side: 'BUY' | 'SELL';
  track: GuruTrack;
  ticker: string;
  amount: number;
  price: number;
  assetClass?: AssetClass;
  sector?: string;
  at?: string;
  prices?: Record<string, number>;
}

export interface GuruApplyResult {
  ok: boolean;
  cash: number;
  positions: Position[];
  amount: number;
  /** 매수 대금 중 SGOV 대기 자금에서 판 금액. */
  fundedFromDefense: number;
}

export interface GuruPlanInput {
  cash: number;
  positions: Position[];
  quotes: Record<string, GuruQuoteView | undefined>;
  targets: GuruTarget[];
  now?: Date;
}

export interface GuruPlanResult {
  signals: GuruSignal[];
  /** 이 모드가 관리하는 자산(현금 + 클론 + SGOV/GLD)의 평가액. */
  nav: number;
  /** 목표 비중 합(1.0) — 데이터가 비면 0. */
  targetSum: number;
}

/** 이 모드가 관리하는 트랙인가. */
export function isGuruTrack(track: string | undefined | null): track is GuruTrack {
  return track === 'GURU_CLONE' || track === 'GURU_DEFENSE';
}

function isGuruPosition(p: Position): boolean {
  return isGuruTrack(p.track);
}

function clonePositions(positions: Position[]): Position[] {
  return positions.map((p) => ({ ...p }));
}

function positionValue(p: Position, prices: Record<string, number>): number {
  const price = prices[p.ticker] ?? p.entryPrice;
  return (Number(p.shares) || 0) * (Number(price) || 0);
}

/** (종목, 트랙) 평가액. */
export function guruValueOf(
  positions: Position[],
  ticker: string,
  track: string,
  prices: Record<string, number>,
): number {
  return positions
    .filter((p) => p.ticker === ticker && p.track === track)
    .reduce((s, p) => s + positionValue(p, prices), 0);
}

/** 이 모드가 관리하는 자산의 총 평가액 — 다른 트랙(트리플·13F)은 제외한다. */
export function guruNav(book: GuruBook, prices: Record<string, number>): number {
  const cash = Number(book.cash) || 0;
  const held = book.positions.filter(isGuruPosition).reduce((s, p) => s + positionValue(p, prices), 0);
  return cash + held;
}

/**
 * 시그널 한 건을 모의 계좌에 반영한다(순수 함수 — 원본 book 을 바꾸지 않는다).
 *
 * · 매수: 현금이 모자라면 방어 슬리브의 SGOV 대기 자금을 먼저 판다.
 * · 매도: 해당 (종목, 트랙) 을 신호 가격으로 판다.
 * · $50(MIN_ORDER_USD) 미만 매수는 수수료 손해라 건너뛴다.
 */
export function applyGuruSignal(book: GuruBook, input: GuruApplyInput): GuruApplyResult {
  const price = Number(input.price);
  const requested = Number(input.amount);
  const prices = input.prices ?? {};
  const startCash = Number(book.cash) || 0;
  const startPositions = clonePositions(book.positions);

  const fail = (): GuruApplyResult => ({
    ok: false,
    cash: startCash,
    positions: startPositions,
    amount: 0,
    fundedFromDefense: 0,
  });

  if (!(price > 0) || !(requested > 0)) return fail();

  if (input.side === 'SELL') {
    let left = requested;
    let proceeds = 0;
    const kept: Position[] = [];
    for (const p of startPositions) {
      if (left <= 1e-9 || p.ticker !== input.ticker || p.track !== input.track) {
        kept.push(p);
        continue;
      }
      const value = (Number(p.shares) || 0) * price;
      const take = Math.min(value, left);
      const sellShares = take / price;
      const remain = (Number(p.shares) || 0) - sellShares;
      proceeds += take;
      left -= take;
      if (remain > 1e-8) kept.push({ ...p, shares: remain });
    }
    if (!(proceeds > 0)) return fail();
    return { ok: true, cash: startCash + proceeds, positions: kept, amount: proceeds, fundedFromDefense: 0 };
  }

  // ---- BUY ----
  let cash = startCash;
  let positions = clonePositions(startPositions);
  let fundedFromDefense = 0;

  if (cash < requested) {
    const shortfall = requested - cash;
    const kept: Position[] = [];
    let raised = 0;
    for (const p of positions) {
      if (raised >= shortfall - 1e-9 || p.track !== 'GURU_DEFENSE' || p.ticker !== 'SGOV') {
        kept.push(p);
        continue;
      }
      const unit = prices[p.ticker] ?? p.entryPrice;
      if (!(unit > 0)) {
        kept.push(p);
        continue;
      }
      const room = shortfall - raised;
      const takeValue = Math.min((Number(p.shares) || 0) * unit, room);
      if (!(takeValue > 0)) {
        kept.push(p);
        continue;
      }
      const sellShares = takeValue / unit;
      raised += takeValue;
      const remain = (Number(p.shares) || 0) - sellShares;
      if (remain > 1e-8) kept.push({ ...p, shares: remain });
    }
    if (raised > 0) {
      cash += raised;
      fundedFromDefense = raised;
      positions = kept;
    }
  }

  const take = Math.min(requested, cash);
  if (!(take >= MIN_ORDER_USD)) return fail();

  const next = applyPaperBuy(positions, {
    ticker: input.ticker,
    track: input.track as Position['track'],
    assetClass: input.assetClass ?? guruAssetClassOf(input.ticker),
    sector: input.sector ?? guruSectorOf(input.ticker),
    funded: take,
    price,
    openedAt: input.at ?? new Date().toISOString(),
  });

  return { ok: true, cash: cash - take, positions: next, amount: take, fundedFromDefense };
}

/**
 * 한 번의 스캔에서 만들 시그널 목록.
 * 순서: ① 목표에 없는 이전 구루 종목 청산 ② 목표 초과 매도 ③ 부족 매수(방어 슬리브 먼저).
 * 각 시그널은 계획 안에서 즉시 book 에 반영해 뒤 시그널의 금액이 앞 시그널과 겹치지 않는다.
 */
export function planGuruClone(input: GuruPlanInput): GuruPlanResult {
  const now = input.now ?? new Date();
  const at = now.toISOString();
  const prices: Record<string, number> = {};
  for (const [ticker, q] of Object.entries(input.quotes)) {
    if (q && Number(q.price) > 0) prices[ticker] = Number(q.price);
  }

  let book: GuruBook = { cash: Number(input.cash) || 0, positions: clonePositions(input.positions) };
  const signals: GuruSignal[] = [];
  const nav = guruNav(book, prices);
  const targetSum = input.targets.reduce((s, t) => s + t.weight, 0);
  const band = Math.max(0.01 * nav, MIN_ORDER_USD);

  const push = (draft: {
    action: GuruAction;
    track: GuruTrack;
    ticker: string;
    side: 'BUY' | 'SELL';
    amount: number;
    reasonCode: GuruReasonCode;
    reasonParams?: Record<string, number | string>;
  }) => {
    const price = prices[draft.ticker];
    if (!(price > 0) || !(draft.amount > 0)) return false;
    const res = applyGuruSignal(book, {
      side: draft.side,
      track: draft.track,
      ticker: draft.ticker,
      amount: draft.amount,
      price,
      at,
      prices,
    });
    if (!res.ok || !(res.amount > 0)) return false;
    const reasonParams: Record<string, number | string> = { ...(draft.reasonParams ?? {}) };
    if (res.fundedFromDefense > 0) reasonParams.defenseUsd = round2(res.fundedFromDefense);
    signals.push({
      action: draft.action,
      track: draft.track,
      ticker: draft.ticker,
      side: draft.side,
      amount: round2(res.amount),
      price,
      shares: round4(res.amount / price),
      reasonCode: draft.reasonCode,
      reasonParams,
      assetClass: guruAssetClassOf(draft.ticker),
      sector: guruSectorOf(draft.ticker),
      at,
    });
    book = { cash: res.cash, positions: res.positions };
    return true;
  };

  const targetOf = (ticker: string, track: GuruTrack) =>
    input.targets.find((t) => t.ticker === ticker && t.track === track);

  // ---- ① 목표에 없는 이전 구루 종목 청산(모드·구루 전환) ----
  for (const pos of clonePositions(book.positions)) {
    if (pos.track !== 'GURU_CLONE') continue;
    if (targetOf(pos.ticker, 'GURU_CLONE')) continue;
    const price = prices[pos.ticker];
    if (!(price > 0)) continue;
    push({
      action: 'SELL_GURU_CLONE',
      track: 'GURU_CLONE',
      ticker: pos.ticker,
      side: 'SELL',
      amount: (Number(pos.shares) || 0) * price,
      reasonCode: 'GURU_SWITCH_EXIT',
    });
  }

  if (!input.targets.length) return { signals, nav, targetSum };

  // ---- ② 초과분 매도 ----
  for (const t of input.targets) {
    const current = guruValueOf(book.positions, t.ticker, t.track, prices);
    const target = nav * t.weight;
    const over = current - target;
    if (over < band) continue;
    push({
      action: t.track === 'GURU_CLONE' ? 'SELL_GURU_CLONE' : 'SELL_GURU_DEFENSE',
      track: t.track,
      ticker: t.ticker,
      side: 'SELL',
      amount: over,
      reasonCode: 'GURU_REBALANCE',
      reasonParams: { targetPct: round2(t.weight * 100), driftPct: round2((over / Math.max(1, nav)) * 100) },
    });
  }

  // ---- ③ 부족분 매수 — 방어 슬리브(SGOV·GLD)를 먼저 채워 대기 자금을 만든다 ----
  const buyOrder = [...input.targets].sort((a, b) => {
    const rank = (t: GuruTarget) => (t.track === 'GURU_DEFENSE' ? 0 : 1);
    return rank(a) - rank(b);
  });
  for (const t of buyOrder) {
    const current = guruValueOf(book.positions, t.ticker, t.track, prices);
    const shortfall = nav * t.weight - current;
    if (shortfall < band) continue;
    push({
      action: t.track === 'GURU_CLONE' ? 'BUY_GURU_CLONE' : 'BUY_GURU_DEFENSE',
      track: t.track,
      ticker: t.ticker,
      side: 'BUY',
      amount: shortfall,
      reasonCode: current > 0 ? 'GURU_REBALANCE' : 'GURU_BUILD',
      reasonParams: { targetPct: round2(t.weight * 100) },
    });
  }

  return { signals, nav, targetSum };
}
