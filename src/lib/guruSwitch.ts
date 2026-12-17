/**
 * 구루 전환 계획 — 2026-12-17 사용자 요구('선택할 때 기존 종목 매도 동의').
 *
 * '따라가기'를 누르면 새 구루의 북에 없는 기존 보유는 매도된다. 그 목록·금액을 미리 계산해
 * 확인 창에 보여 주고, 동의를 받은 뒤에만 전환한다. 순수 함수라 단위 테스트로 검증한다.
 *
 * · 0주·0달러 유령 줄은 매도 대상으로 세지 않는다(src/engine/portfolio.ts isGhostPosition).
 * · 가격은 시세 → 없으면 평단가 순으로 쓴다(매도 시그널과 같은 규칙).
 * · keepCount 는 새 북에도 있어 그대로 두는 기존 보유 수, buyCount 는 새 북의 목표 종목 수다.
 */
import { guruById, guruTargets } from '../data/gurus';
import { isGhostPosition, round2, type Position } from '../engine/portfolio';

export interface GuruSwitchSell {
  ticker: string;
  shares: number;
  /** 현재가(없으면 평단가)로 평가한 금액(USD). */
  value: number;
  price: number;
}

export interface GuruSwitchPlan {
  fromId: string;
  toId: string;
  /** 새 구루 목표에 없어 매도될 기존 보유(0주 제외). */
  sells: GuruSwitchSell[];
  sellTotal: number;
  /** 새 구루에도 있어 그대로 두는 기존 보유 종목 수. */
  keepCount: number;
  /** 새 구루에서 새로 살 종목 수. */
  buyCount: number;
  /** 지금 모의 계좌 총자산(USD). */
  nav: number;
}

export interface GuruSwitchInput {
  fromId: string;
  toId: string;
  positions: Position[];
  prices: Record<string, number>;
  /** 투자 비중(%) — 새 북의 목표 종목 수를 셀 때 쓴다. */
  allocPct: number;
  nav: number;
}

export function planGuruSwitch(input: GuruSwitchInput): GuruSwitchPlan {
  const prices = input.prices ?? {};
  const held = (input.positions ?? []).filter((p) => !isGhostPosition(p, prices[p.ticker]));
  const targets = guruTargets(guruById(input.toId), input.allocPct);
  const targetTickers = new Set(targets.map((t) => t.ticker));
  const sells: GuruSwitchSell[] = held
    .filter((p) => !targetTickers.has(p.ticker))
    .map((p) => {
      const price = prices[p.ticker] ?? p.entryPrice;
      return { ticker: p.ticker, shares: Number(p.shares) || 0, value: round2((Number(p.shares) || 0) * price), price };
    })
    .sort((a, b) => b.value - a.value);
  return {
    fromId: input.fromId,
    toId: input.toId,
    sells,
    sellTotal: round2(sells.reduce((s, x) => s + x.value, 0)),
    keepCount: held.length - sells.length,
    buyCount: targets.length,
    nav: input.nav,
  };
}
