/**
 * '13F 클론 + 방어·급락' 전략 엔진 (2026-12-14 추가).
 *
 * ■ 이 모드는 기존 3중 엔진(`src/engine/tripleEngine.ts`)과 **나란히** 존재한다.
 *   · 사용자가 전략 모드를 `THIRTEEN_F` 로 고르면 앱의 스캔이 이 파일의 `planThirteenF()` 를 돌려
 *     시그널을 만들고, 집행은 `applyTfSignal()` 이 모의 계좌(book)에 반영한다.
 *   · 모드를 `TRIPLE`(기본)로 두면 이 파일은 아무 것도 하지 않는다 — 기존 전략·백테스트 수치는 그대로다.
 *
 * ■ 규칙
 *   1) 13F 클론 70% — Duquesne 35% + Renaissance 35%, 종목·비중은 `src/data/thirteenF.ts` 고정값.
 *      목표에서 총자산 1% 이상 벗어나면 다시 맞춘다(매도 먼저, 그다음 매수).
 *   2) 방어·급락 30% — 평소 SGOV 24% + GLD 6% 로 대기.
 *   3) 급락 매수 — 클론 종목의 종가가 52주 고점 대비 -12% 이하이면 대기 자금(SGOV)에서
 *      총자산의 8% 를 꺼내 산다. +5% 익절 / -7% 손절 / 10일 초과 청산(동시 3건까지).
 *   4) 청산 대금은 현금으로 들어오고, 다음 스캔에서 SGOV 목표(24%)를 다시 채운다.
 *
 * ■ 정직한 표기
 *   종목·비중은 **최신 13F 고정 기준**이다. 과거 성과를 돌리려면 그때는 몰랐던 지금의 종목을
 *   미리 알고 샀다고 가정해야 하므로 사후 편향이 섞인다. 그래서 이 모드는 과거 수익률을
 *   근거로 내세우지 않고 모의계좌로 앞으로 검증한다(엔진 탭 카드에 같은 문장을 띄운다).
 */
import {
  MIN_ORDER_USD,
  applyPaperBuy,
  heldDaysOf,
  round2,
  round4,
  type AssetClass,
  type Position,
} from './tripleEngine';
import {
  TF_CLONE_TICKERS,
  TF_DIP_RULES,
  TF_STANDBY_TICKER,
  tfAssetClassOf,
  tfSectorOf,
  tfTargets,
} from '../data/thirteenF';

export type TfTrack = 'TF_CLONE' | 'TF_DIP';
export type TfSignalTrack = TfTrack | 'DEFENSE_PARKING';

export type TfReasonCode =
  | 'TF_BUILD'
  | 'TF_REBALANCE'
  | 'TF_DIP_ENTRY'
  | 'TF_DIP_TAKE_PROFIT'
  | 'TF_DIP_STOP_LOSS'
  | 'TF_DIP_TIME_EXIT';

export type TfAction =
  | 'BUY_TF_CLONE'
  | 'SELL_TF_CLONE'
  | 'BUY_TF_DEFENSE'
  | 'SELL_TF_DEFENSE'
  | 'BUY_TF_DIP'
  | 'SELL_TF_DIP_TAKE_PROFIT'
  | 'SELL_TF_DIP_STOP_LOSS'
  | 'SELL_TF_DIP_TIME_EXIT';

export interface TfQuoteView {
  price: number;
  /** 52주 고점(장중 고가 기준) — peakClose1y 가 없을 때만 쓴다. */
  peak1y?: number;
  /** 52주 종가 고점 — 급락 판정은 이 값(종가 기준)을 쓴다. */
  peakClose1y?: number;
}

export interface TfSignal {
  action: TfAction;
  track: TfSignalTrack;
  ticker: string;
  side: 'BUY' | 'SELL';
  /** 체결 금액(달러). */
  amount: number;
  price: number;
  shares: number;
  reasonCode: TfReasonCode;
  reasonParams?: Record<string, number | string>;
  assetClass: AssetClass;
  sector: string;
  at: string;
  pnlPct?: number;
}

export interface TfBook {
  cash: number;
  positions: Position[];
}

export interface TfApplyInput {
  side: 'BUY' | 'SELL';
  track: TfSignalTrack;
  ticker: string;
  amount: number;
  price: number;
  assetClass?: AssetClass;
  sector?: string;
  at?: string;
  prices?: Record<string, number>;
}

export interface TfApplyResult {
  ok: boolean;
  cash: number;
  positions: Position[];
  /** 실제로 움직인 금액(현금 부족으로 깎였을 수 있다). */
  amount: number;
  /** 매수 대금 중 SGOV 대기 자금에서 판 금액. */
  fundedFromStandby: number;
}

export interface TfPlanInput {
  cash: number;
  positions: Position[];
  quotes: Record<string, TfQuoteView | undefined>;
  now?: Date;
}

export interface TfPlanResult {
  signals: TfSignal[];
  /** 이 모드가 관리하는 자산(현금 + 클론 + 급락 + SGOV/GLD)의 평가액. */
  nav: number;
  /** 급락 포지션을 뺀 금액 — 참고값. 목표 비중은 총자산(nav) 기준으로 계산한다. */
  investableNav: number;
}

/** 이 모드가 관리하는 트랙인가. */
export function isTfTrack(track: string | undefined | null): track is TfSignalTrack {
  return track === 'TF_CLONE' || track === 'TF_DIP' || track === 'DEFENSE_PARKING';
}

/** 이 모드가 다루는 보유인가 — SGOV/GLD 대기 자산까지 포함한다. */
function isTfPosition(p: Position): boolean {
  if (p.track === 'TF_CLONE' || p.track === 'TF_DIP') return true;
  return p.track === 'DEFENSE_PARKING' && (p.ticker === TF_STANDBY_TICKER || p.ticker === 'GLD');
}

function clonePositions(positions: Position[]): Position[] {
  return positions.map((p) => ({ ...p }));
}

function positionValue(p: Position, prices: Record<string, number>): number {
  const price = prices[p.ticker] ?? p.entryPrice;
  return (Number(p.shares) || 0) * (Number(price) || 0);
}

/** (종목, 트랙) 평가액. */
export function tfValueOf(
  positions: Position[],
  ticker: string,
  track: string,
  prices: Record<string, number>,
): number {
  return positions
    .filter((p) => p.ticker === ticker && p.track === track)
    .reduce((s, p) => s + positionValue(p, prices), 0);
}

/** 이 모드가 관리하는 자산의 총 평가액 — 모의 계좌 전체 NAV 와 다를 수 있다(다른 트랙 제외). */
export function tfNav(book: TfBook, prices: Record<string, number>): number {
  const cash = Number(book.cash) || 0;
  const held = book.positions
    .filter(isTfPosition)
    .reduce((s, p) => s + positionValue(p, prices), 0);
  return cash + held;
}

/**
 * 시그널 한 건을 모의 계좌에 반영한다(순수 함수 — 원본 book 을 바꾸지 않는다).
 *
 * · 매수: 현금이 모자라면 SGOV 대기 자금을 먼저 판다(급락 매수의 재원).
 * · 매도: 해당 (종목, 트랙) 을 신호 가격으로 판다.
 * · $50(MIN_ORDER_USD) 미만 매수는 수수료 손해라 건너뛴다.
 */
export function applyTfSignal(book: TfBook, input: TfApplyInput): TfApplyResult {
  const price = Number(input.price);
  const requested = Number(input.amount);
  const prices = input.prices ?? {};
  const startCash = Number(book.cash) || 0;
  const startPositions = clonePositions(book.positions);

  const fail = (): TfApplyResult => ({
    ok: false,
    cash: startCash,
    positions: startPositions,
    amount: 0,
    fundedFromStandby: 0,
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
    return {
      ok: true,
      cash: startCash + proceeds,
      positions: kept,
      amount: proceeds,
      fundedFromStandby: 0,
    };
  }

  // ---- BUY ----
  let cash = startCash;
  let positions = clonePositions(startPositions);
  let fundedFromStandby = 0;

  if (cash < requested) {
    // 재원 1순위: SGOV 대기 자금(방어·급락 슬리브).
    const shortfall = requested - cash;
    let raised = 0;
    const kept: Position[] = [];
    for (const p of positions) {
      if (raised >= shortfall - 1e-9) {
        kept.push(p);
        continue;
      }
      if (p.track !== 'DEFENSE_PARKING' || p.ticker !== TF_STANDBY_TICKER) {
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
      fundedFromStandby = raised;
      positions = kept;
    }
  }

  const take = Math.min(requested, cash);
  if (!(take >= MIN_ORDER_USD)) return fail();

  const next = applyPaperBuy(positions, {
    ticker: input.ticker,
    track: input.track as Position['track'],
    assetClass: input.assetClass ?? tfAssetClassOf(input.ticker),
    sector: input.sector ?? tfSectorOf(input.ticker),
    funded: take,
    price,
    openedAt: input.at ?? new Date().toISOString(),
  });

  return {
    ok: true,
    cash: cash - take,
    positions: next,
    amount: take,
    fundedFromStandby,
  };
}

/**
 * 한 번의 스캔에서 만들 시그널 목록.
 * 순서: ① 급락 청산 ② 급락 신규 매수 ③ 목표 비중 재조정(매도 → 매수).
 * 각 시그널은 계획 안에서 즉시 book 에 반영해, 뒤 시그널의 금액이 앞 시그널과 겹치지 않는다.
 */
export function planThirteenF(input: TfPlanInput): TfPlanResult {
  const now = input.now ?? new Date();
  const at = now.toISOString();
  const prices: Record<string, number> = {};
  for (const [ticker, q] of Object.entries(input.quotes)) {
    if (q && Number(q.price) > 0) prices[ticker] = Number(q.price);
  }

  let book: TfBook = { cash: Number(input.cash) || 0, positions: clonePositions(input.positions) };
  const signals: TfSignal[] = [];
  const nav = tfNav(book, prices);

  const push = (draft: {
    action: TfAction;
    track: TfSignalTrack;
    ticker: string;
    side: 'BUY' | 'SELL';
    amount: number;
    reasonCode: TfReasonCode;
    reasonParams?: Record<string, number | string>;
    pnlPct?: number;
  }) => {
    const price = prices[draft.ticker];
    if (!(price > 0) || !(draft.amount > 0)) return false;
    const res = applyTfSignal(book, {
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
    if (res.fundedFromStandby > 0) reasonParams.standbyUsd = round2(res.fundedFromStandby);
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
      assetClass: tfAssetClassOf(draft.ticker),
      sector: tfSectorOf(draft.ticker),
      at,
      pnlPct: draft.pnlPct,
    });
    book = { cash: res.cash, positions: res.positions };
    return true;
  };

  // ---- ① 급락 포지션 청산: +5% 익절 / -7% 손절 / 10일 초과 ----
  for (const pos of clonePositions(book.positions)) {
    if (pos.track !== 'TF_DIP') continue;
    const price = prices[pos.ticker];
    if (!(price > 0) || !(Number(pos.entryPrice) > 0)) continue;
    const pnl = (price - pos.entryPrice) / pos.entryPrice;
    const held = heldDaysOf(pos, now);
    let action: TfAction | null = null;
    let reasonCode: TfReasonCode | null = null;
    if (pnl >= TF_DIP_RULES.takeProfitPct) {
      action = 'SELL_TF_DIP_TAKE_PROFIT';
      reasonCode = 'TF_DIP_TAKE_PROFIT';
    } else if (pnl <= TF_DIP_RULES.stopLossPct) {
      action = 'SELL_TF_DIP_STOP_LOSS';
      reasonCode = 'TF_DIP_STOP_LOSS';
    } else if (held >= TF_DIP_RULES.maxHoldDays) {
      action = 'SELL_TF_DIP_TIME_EXIT';
      reasonCode = 'TF_DIP_TIME_EXIT';
    }
    if (!action || !reasonCode) continue;
    push({
      action,
      track: 'TF_DIP',
      ticker: pos.ticker,
      side: 'SELL',
      amount: (Number(pos.shares) || 0) * price,
      reasonCode,
      reasonParams: { pnlPct: round2(pnl * 100), heldDays: Math.round(held) },
      pnlPct: round2(pnl * 100),
    });
  }

  const standbyValue = () => tfValueOf(book.positions, TF_STANDBY_TICKER, 'DEFENSE_PARKING', prices);

  // ---- ② 급락 신규 매수: 종가가 52주 고점 대비 -12% 이하 ----
  const openDipTickers = new Set(
    book.positions.filter((p) => p.track === 'TF_DIP').map((p) => p.ticker),
  );
  let slots = TF_DIP_RULES.maxConcurrent - openDipTickers.size;
  if (slots > 0) {
    for (const ticker of TF_CLONE_TICKERS) {
      if (slots <= 0) break;
      if (openDipTickers.has(ticker)) continue;
      const q = input.quotes[ticker];
      if (!q || !(Number(q.price) > 0)) continue;
      // 종가 기준 낙폭 — 52주 종가 고점을 우선 쓰고, 없으면 고점(고가 기준)으로 대신한다.
      const peak = Number(q.peakClose1y ?? q.peak1y);
      if (!(peak > 0)) continue;
      const drawdown = q.price / peak - 1;
      if (drawdown > TF_DIP_RULES.entryDrawdownPct) continue;
      const amount = Math.min(nav * TF_DIP_RULES.perEntryPct, standbyValue());
      if (!(amount >= MIN_ORDER_USD)) continue;
      const done = push({
        action: 'BUY_TF_DIP',
        track: 'TF_DIP',
        ticker,
        side: 'BUY',
        amount,
        reasonCode: 'TF_DIP_ENTRY',
        reasonParams: {
          drawdownPct: round2(drawdown * 100),
          peak: round2(peak),
          maxHoldDays: TF_DIP_RULES.maxHoldDays,
        },
      });
      if (done) {
        openDipTickers.add(ticker);
        slots -= 1;
      }
    }
  }

  // ---- ③ 목표 비중 재조정: 클론 70% + SGOV/GLD 30% ----
  //   급락 포지션은 방어 슬리브(30%) 안에서 SGOV 대기 자금을 대신한다. 그래서 클론 목표는
  //   총자산 기준 그대로 두고, SGOV 목표만 급락에 들어간 금액만큼 줄인다 — 급락이 났다고
  //   13F 클론을 팔아 재원을 만들지 않는다(그건 이 모드의 규칙이 아니다).
  const dipValue = book.positions
    .filter((p) => p.track === 'TF_DIP')
    .reduce((s, p) => s + positionValue(p, prices), 0);
  const investableNav = Math.max(0, nav - dipValue);
  // 목표에서 총자산 1%(최소 $50) 이상 벗어났을 때만 거래한다 — 잦은 소액 주문은 수수료만 쌓인다.
  const band = Math.max(0.01 * nav, MIN_ORDER_USD);
  const targets = tfTargets().map((t) => ({
    ...t,
    target:
      t.track === 'DEFENSE_PARKING' && t.ticker === TF_STANDBY_TICKER
        ? Math.max(0, nav * t.weight - dipValue)
        : nav * t.weight,
  }));

  // 매도 먼저 — 초과분을 팔아 현금을 만든다.
  for (const t of targets) {
    const current = tfValueOf(book.positions, t.ticker, t.track, prices);
    if (current - t.target < band) continue;
    push({
      action: t.track === 'TF_CLONE' ? 'SELL_TF_CLONE' : 'SELL_TF_DEFENSE',
      track: t.track,
      ticker: t.ticker,
      side: 'SELL',
      amount: current - t.target,
      reasonCode: 'TF_REBALANCE',
      reasonParams: { targetPct: round2(t.weight * 100), driftPct: round2(((current - t.target) / Math.max(1, nav)) * 100) },
    });
  }

  // 그다음 매수 — 대기 자금(SGOV·GLD)을 먼저 채우고, 클론을 채운다.
  const buyOrder = [...targets].sort((a, b) => {
    const rank = (t: { track: string }) => (t.track === 'DEFENSE_PARKING' ? 0 : 1);
    return rank(a) - rank(b);
  });
  for (const t of buyOrder) {
    const current = tfValueOf(book.positions, t.ticker, t.track, prices);
    const shortfall = t.target - current;
    if (shortfall < band) continue;
    push({
      action: t.track === 'TF_CLONE' ? 'BUY_TF_CLONE' : 'BUY_TF_DEFENSE',
      track: t.track,
      ticker: t.ticker,
      side: 'BUY',
      amount: shortfall,
      reasonCode: current > 0 ? 'TF_REBALANCE' : 'TF_BUILD',
      reasonParams: { targetPct: round2(t.weight * 100) },
    });
  }

  return { signals, nav, investableNav };
}
