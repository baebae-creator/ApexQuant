/**
 * 올빵(ALLIN) 전략 어댑터 — 판단은 src/engine/allIn.ts 의 decideAllIn 하나뿐이고,
 * 무인 러너(src/lib/autoTrade/allInRunner.ts)와 백테스트(scripts/backtest/allin.ts)가
 * 모두 이 함수를 지나간다. 집행(다음날 시가 체결 vs 브로커 주문)만 다르다.
 *
 * 신호는 "무엇을 얼마나"까지 말하고, 현금 0 규칙(SPY 매도 → 매수 → 남은 현금 SPY)은
 * 집행부가 자기 사정에 맞게 푼다(백테스트는 체결 모델, 러너는 브로커 주문).
 */
import {
  decideAllIn,
  type AllInHolding,
  type AllInMemory,
  type AllInOrder,
  type AllInRules,
  type DayView,
  type DecideResult,
} from '../engine/allIn';
import { allInSignal } from './types';
import type { Strategy, StrategyResult } from './types';

export interface AllInEvaluateInput {
  holdings: AllInHolding[];
  memory: AllInMemory;
  /** decideAllIn 에 그대로 넘기는 시장 입력(종가 판단). */
  view: DayView;
  rules?: AllInRules;
}

export interface AllInEvaluation extends StrategyResult, DecideResult {}

/** 판단 1회 — 러너·백테스트 공용. */
export function evaluateAllIn(input: AllInEvaluateInput): AllInEvaluation {
  const decision = decideAllIn(input.holdings, input.memory, input.view, input.rules);
  const signals = decision.orders.map((o: AllInOrder) =>
    allInSignal(o, o.allPark ? 0 : Number(o.amount ?? 0), input.view.prices[o.ticker] ?? 0),
  );
  return { ...decision, signals, notes: decision.checks.notes };
}

export class AllInStrategy implements Strategy<AllInEvaluateInput, AllInEvaluation> {
  readonly id = 'ALLIN' as const;
  evaluate(input: AllInEvaluateInput): AllInEvaluation {
    return evaluateAllIn(input);
  }
}
