/**
 * 구루 클론 엔진 — 2026-12-17 개편(구루 전략 라이브러리 전용).
 *
 * 앱에는 이 엔진 하나만 있다. 다른 전략 모드(트리플·13F)와 방어 슬리브는 없다.
 *
 * 규칙
 *   1) 목표 비중 = 고른 구루의 상위 종목을 100%로 재정규화 × **투자 비중(allocPct/100)**.
 *      나머지 (1 − allocPct/100) 은 **순수 현금(USD)** 이다 — SGOV·GLD 같은 상품을 사지 않는다.
 *      그래서 목표 비중의 합은 1.0 이 아니라 allocPct/100 이고, 현금이 나머지를 들고 있는다.
 *   2) 총자산 1%(최소 $50) 이상 벗어나면 매도 → 매수 순서로 다시 맞춘다.
 *      비중을 낮추면 초과분만큼 팔아 현금이 늘고, 높이면 현금으로 더 산다.
 *   3) 구루를 바꿔 이전 구루의 종목이 목표에 없으면 전량 매도한다(GURU_SWITCH_EXIT).
 *      그렇지 않으면 옛 종목과 새 종목이 섞여 '그 구루를 따른다'는 말이 거짓이 된다.
 *   4) 급락 매수·익절 같은 자체 판단 규칙은 없다 — 공시된 북을 따라가는 것이 목적이다.
 *      다만 사용자가 켠 **리스크 가드** 두 개는 예외다(2026-12-17 추가).
 *        · 손절선(stopLossPct) — 평단 대비 그 % 아래로 내려온 종목은 그 종목만 매도(GURU_STOP_LOSS).
 *          판 종목은 쿨다운(noBuy) 동안 목표에서 빠져 다시 사지 않는다.
 *        · MDD 서킷브레이커(blockBuys) — 계좌 고점 대비 낙폭이 한도를 넘으면 신규 매수만 멈춘다.
 *          매도·손절은 계속 돈다(위험을 줄이는 주문은 막지 않는다).
 *
 * 예외 하나: 내부자 Form 4 모드처럼 **매수 공시가 0건**이면 목표가 비어 북이 자동으로
 * 현금 100%가 된다(사려는 종목이 없으므로). 매수 신호가 나오면 다음 스캔에서 그 종목을 산다.
 *
 * 정직한 표기: 13F 는 분기 말 기준이고 공시까지 최대 45일 걸린다. 카드에 기준일을 같이 띄운다.
 */
import {
  MIN_ORDER_USD,
  POSITION_EPS_SHARES,
  applyPaperBuy,
  prunePositions,
  round2,
  round4,
  positionValueOf,
  type AssetClass,
  type Position,
} from './portfolio';
import { guruAssetClassOf, guruSectorOf, type GuruTarget } from '../data/gurus';

export type GuruTrack = 'GURU_CLONE';

export type GuruAction = 'BUY_GURU_CLONE' | 'SELL_GURU_CLONE';

export type GuruReasonCode = 'GURU_BUILD' | 'GURU_REBALANCE' | 'GURU_SWITCH_EXIT' | 'GURU_RESIZE' | 'GURU_STOP_LOSS';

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
}

export interface GuruRiskInput {
  /** 켜져 있으면 이 % 하락 종목을 판다(예: 15). null·미지정이면 손절 없음. */
  stopLossPct?: number | null;
  /** true 면 신규 매수를 만들지 않는다(MDD 서킷브레이커). 매도는 그대로. */
  blockBuys?: boolean;
  /** 손절 뒤 재매수 금지 종목(쿨다운). 목표에서 빠진다. */
  noBuy?: string[];
}

export interface GuruRiskOutcome {
  /** 손절로 판 종목. */
  stopLoss: { ticker: string; pnlPct: number; amount: number; price: number }[];
  /** 서킷브레이커로 만들지 않은 매수 시그널 수와 금액 합. */
  blockedBuyCount: number;
  blockedBuyUsd: number;
  /** 쿨다운 때문에 목표에서 빠진 종목. */
  cooldownSkipped: string[];
}

export interface GuruPlanInput {
  cash: number;
  positions: Position[];
  quotes: Record<string, GuruQuoteView | undefined>;
  targets: GuruTarget[];
  /** 리스크 가드(손절·MDD 차단·쿨다운) — 없으면 예전과 같이 순수 추종. */
  risk?: GuruRiskInput;
  /**
   * 투자 비중(0~1). 시그널 사유 문구에만 쓴다 — 목표 비중 자체는 targets 에 이미 반영돼 있다.
   */
  allocationRatio?: number;
  now?: Date;
}

export interface GuruPlanResult {
  signals: GuruSignal[];
  /** 모의 계좌 총자산(현금 + 클론 보유). */
  nav: number;
  /** 목표 비중 합(= 투자 비중). 데이터가 비면 0. */
  targetSum: number;
  /** 목표대로 맞춘 뒤의 주식 평가액과 현금 비중(%) — 화면 표기용. */
  plannedStockPct: number;
  plannedCashPct: number;
  /** 리스크 가드가 실제로 한 일 — 화면·러너 보고서용. */
  risk: GuruRiskOutcome;
}

export function isGuruTrack(track: string | undefined | null): track is GuruTrack {
  return track === 'GURU_CLONE';
}

function clonePositions(positions: Position[]): Position[] {
  return positions.map((p) => ({ ...p }));
}

/** 모의 계좌 총자산 — 현금 + 클론 보유. */
export function guruNav(book: GuruBook, prices: Record<string, number>): number {
  const cash = Number(book.cash) || 0;
  const held = book.positions
    .filter((p) => isGuruTrack(p.track))
    .reduce((s, p) => {
      const price = prices[p.ticker] ?? p.entryPrice;
      return s + (Number(p.shares) || 0) * (Number(price) || 0);
    }, 0);
  return cash + held;
}

/** (종목) 평가액. */
export function guruValueOf(positions: Position[], ticker: string, prices: Record<string, number>): number {
  return positionValueOf(positions, ticker, 'GURU_CLONE', prices);
}

/**
 * 시그널 한 건을 모의 계좌에 반영한다(순수 함수 — 원본 book 을 바꾸지 않는다).
 *
 * · 매수: 현금이 모자라면 현금 한도까지만 산다(방어 슬리브에서 끌어오지 않는다).
 * · 매도: 해당 종목을 신호 가격으로 판다. 대금은 그대로 현금이 된다.
 * · $50(MIN_ORDER_USD) 미만 매수는 수수료 손해라 건너뛴다.
 */
export function applyGuruSignal(book: GuruBook, input: GuruApplyInput): GuruApplyResult {
  const price = Number(input.price);
  const requested = Number(input.amount);
  const startCash = Number(book.cash) || 0;
  const startPositions = clonePositions(book.positions);

  const fail = (): GuruApplyResult => ({ ok: false, cash: startCash, positions: startPositions, amount: 0 });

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
      // 전량 매도 뒤 남는 부동소수점 잔여 주식은 버린다 — `수량 0.00` 유령 줄 방지.
      if (remain > POSITION_EPS_SHARES) kept.push({ ...p, shares: remain });
    }
    if (!(proceeds > 0)) return fail();
    return { ok: true, cash: startCash + proceeds, positions: prunePositions(kept), amount: proceeds };
  }

  // ---- BUY ----
  const cash = startCash;
  const take = Math.min(requested, cash);
  if (!(take >= MIN_ORDER_USD)) return fail();

  const next = applyPaperBuy(prunePositions(startPositions), {
    ticker: input.ticker,
    track: input.track,
    assetClass: input.assetClass ?? guruAssetClassOf(input.ticker),
    sector: input.sector ?? guruSectorOf(input.ticker),
    funded: take,
    price,
    openedAt: input.at ?? new Date().toISOString(),
  });

  return { ok: true, cash: cash - take, positions: next, amount: take };
}

function riskOutcome(out: GuruRiskOutcome): GuruRiskOutcome {
  return { ...out, cooldownSkipped: [...new Set(out.cooldownSkipped.map((t) => t.toUpperCase()))] };
}

/**
 * 한 번의 스캔에서 만들 시그널 목록.
 * 순서: ① 목표에 없는 이전 구루 종목 청산 ② 목표 초과 매도 ③ 부족분 매수.
 * 각 시그널은 계획 안에서 즉시 book 에 반영해 뒤 시그널의 금액이 앞 시그널과 겹치지 않는다.
 */
export function planGuruClone(input: GuruPlanInput): GuruPlanResult {
  const now = input.now ?? new Date();
  const at = now.toISOString();
  const prices: Record<string, number> = {};
  for (const [ticker, q] of Object.entries(input.quotes)) {
    if (q && Number(q.price) > 0) prices[ticker] = Number(q.price);
  }

  // 0주·0달러 유령 줄은 계획 전에 지운다(매도 금액 0인 시그널이 생기지 않게).
  let book: GuruBook = { cash: Number(input.cash) || 0, positions: prunePositions(clonePositions(input.positions), prices) };
  const signals: GuruSignal[] = [];
  const nav = guruNav(book, prices);

  // ---- 리스크 가드 설정 ----
  const riskOut: GuruRiskOutcome = { stopLoss: [], blockedBuyCount: 0, blockedBuyUsd: 0, cooldownSkipped: [] };
  const stopLossPct = Number.isFinite(input.risk?.stopLossPct) ? Number(input.risk?.stopLossPct) : null;
  const noBuy = new Set((input.risk?.noBuy ?? []).map((t) => t.toUpperCase()));
  // 쿨다운 종목은 목표에서 뺀다 — 목표에 남겨 두면 다음 스캔이 그 종목을 다시 산다.
  const targets = input.targets.filter((t) => {
    if (!noBuy.has(t.ticker.toUpperCase())) return true;
    riskOut.cooldownSkipped.push(t.ticker);
    return false;
  });
  const targetSum = targets.reduce((s, t) => s + t.weight, 0);
  const band = Math.max(0.01 * nav, MIN_ORDER_USD);

  const push = (draft: {
    action: GuruAction;
    ticker: string;
    side: 'BUY' | 'SELL';
    amount: number;
    reasonCode: GuruReasonCode;
    reasonParams?: Record<string, number | string>;
  }) => {
    const price = prices[draft.ticker];
    // 1센트 미만 주문은 화면에 $0.00 으로만 보인다 — 시그널로 만들지 않는다.
    if (!(price > 0) || !(draft.amount > 0.01)) return false;
    const res = applyGuruSignal(book, {
      side: draft.side,
      track: 'GURU_CLONE',
      ticker: draft.ticker,
      amount: draft.amount,
      price,
      at,
      prices,
    });
    if (!res.ok || !(res.amount > 0)) return false;
    signals.push({
      action: draft.action,
      track: 'GURU_CLONE',
      ticker: draft.ticker,
      side: draft.side,
      amount: round2(res.amount),
      price,
      shares: round4(res.amount / price),
      reasonCode: draft.reasonCode,
      reasonParams: { ...(draft.reasonParams ?? {}) },
      assetClass: guruAssetClassOf(draft.ticker),
      sector: guruSectorOf(draft.ticker),
      at,
    });
    book = { cash: res.cash, positions: res.positions };
    return true;
  };

  const targetOf = (ticker: string) => targets.find((t) => t.ticker === ticker);

  // ---- ⓪ 손절 — 평단 대비 stopLossPct% 아래로 내려온 종목만 판다 ----
  if (stopLossPct !== null && stopLossPct > 0) {
    for (const pos of clonePositions(book.positions)) {
      const price = prices[pos.ticker];
      const entry = Number(pos.entryPrice) || 0;
      if (!(price > 0) || !(entry > 0)) continue;
      const pnlPct = (price / entry - 1) * 100;
      if (pnlPct > -stopLossPct + 1e-9) continue;
      const amount = (Number(pos.shares) || 0) * price;
      const sold = push({
        action: 'SELL_GURU_CLONE',
        ticker: pos.ticker,
        side: 'SELL',
        amount,
        reasonCode: 'GURU_STOP_LOSS',
        reasonParams: { pnlPct: round2(pnlPct), stopPct: round2(stopLossPct) },
      });
      if (sold) riskOut.stopLoss.push({ ticker: pos.ticker, pnlPct: round2(pnlPct), amount: round2(amount), price });
    }
    // 방금 판 종목을 같은 스캔에서 다시 사면 손절이 무의미하다 — 이번 스캔은 매수 제외.
    for (const s of riskOut.stopLoss) noBuy.add(s.ticker.toUpperCase());
  }

  // ---- ① 목표에 없는 이전 구루 종목 청산(구루 전환 · 목표에서 빠진 종목) ----
  for (const pos of clonePositions(book.positions)) {
    if (targetOf(pos.ticker)) continue;
    const price = prices[pos.ticker];
    if (!(price > 0)) continue;
    push({
      action: 'SELL_GURU_CLONE',
      ticker: pos.ticker,
      side: 'SELL',
      amount: (Number(pos.shares) || 0) * price,
      reasonCode: 'GURU_SWITCH_EXIT',
    });
  }

  if (!targets.length) {
    const held = guruNav({ cash: 0, positions: book.positions }, prices);
    const navNow = Math.max(1e-9, nav);
    return {
      signals,
      nav,
      targetSum,
      plannedStockPct: (held / navNow) * 100,
      plannedCashPct: ((book.cash / navNow) * 100),
      risk: riskOutcome(riskOut),
    };
  }

  // ---- ② 초과분 매도 ----
  for (const t of targets) {
    const current = guruValueOf(book.positions, t.ticker, prices);
    const target = nav * t.weight;
    const over = current - target;
    if (over < band) continue;
    push({
      action: 'SELL_GURU_CLONE',
      ticker: t.ticker,
      side: 'SELL',
      amount: over,
      reasonCode: 'GURU_REBALANCE',
      reasonParams: {
        targetPct: round2(t.weight * 100),
        driftPct: round2((over / Math.max(1, nav)) * 100),
        allocPct: round2((input.allocationRatio ?? targetSum) * 100),
      },
    });
  }

  // ---- ③ 부족분 매수 — 현금이 재원이다(현금이 모자라면 현금 한도까지만) ----
  for (const t of targets) {
    const current = guruValueOf(book.positions, t.ticker, prices);
    const shortfall = nav * t.weight - current;
    if (shortfall < band) continue;
    // 손절 쿨다운·재매수 금지 종목은 이번에도 사지 않는다.
    if (noBuy.has(t.ticker.toUpperCase())) {
      riskOut.cooldownSkipped.push(t.ticker);
      continue;
    }
    // MDD 서킷브레이커 — 신규 매수만 막는다(파는 주문은 위에서 이미 나갔다).
    if (input.risk?.blockBuys) {
      riskOut.blockedBuyCount += 1;
      riskOut.blockedBuyUsd += shortfall;
      continue;
    }
    push({
      action: 'BUY_GURU_CLONE',
      ticker: t.ticker,
      side: 'BUY',
      amount: shortfall,
      reasonCode: current > 0 ? 'GURU_REBALANCE' : 'GURU_BUILD',
      reasonParams: {
        targetPct: round2(t.weight * 100),
        allocPct: round2((input.allocationRatio ?? targetSum) * 100),
      },
    });
  }

  const stock = guruNav({ cash: 0, positions: book.positions }, prices);
  const navNow = Math.max(1e-9, nav);
  return {
    signals,
    nav,
    targetSum,
    plannedStockPct: (stock / navNow) * 100,
    plannedCashPct: (book.cash / navNow) * 100,
    risk: riskOutcome(riskOut),
  };
}
