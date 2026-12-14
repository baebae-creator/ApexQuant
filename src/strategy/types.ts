/**
 * 전략 인터페이스 — 백테스트와 실거래가 **같은 판단 코드**를 타게 하는 얇은 계약.
 *
 *   evaluate(context) → signal[]
 *
 * 신호(signal)는 브로커·체결·수수료를 모른다. "무엇을 얼마나 사고팔지"까지만 말하고,
 * 집행(주문 스펙·드라이런·리스크 게이트)은 실행 계층(src/execution)이 맡는다.
 * LEAN·Nautilus 같은 엔진으로 갈아탈 때도 이 경계만 유지하면 판단 코드는 그대로 쓸 수 있다.
 *
 * 2026-12-14 도입 — 근거: NautilusTrader/LEAN 의 "백테스트=실거래 동일 경로" 설계를
 * 참고해 자체 인터페이스로 정리했다(코드 이식 아님).
 */
import type { EngineEvent } from '../engine/tripleEngine';
import type { AllInOrder, Sleeve } from '../engine/allIn';

export type StrategyId = 'TRIPLE' | 'ALLIN';

/** 브로커와 무관한 주문 의도. */
export interface StrategySignal {
  ticker: string;
  side: 'BUY' | 'SELL';
  /** 엔진 액션 코드(BUY_LONG_400X 등) — 로그·요약에 그대로 쓴다. */
  action: string;
  /** 트랙(전략 슬리브). */
  track: string;
  /** 판단 기준 가격. */
  price: number;
  /** 매수: 배정 금액(USD), 매도: 정리 대상 금액(USD). */
  notional: number;
  /** 매도 정수 주가 있으면. */
  qty?: number;
  /** 사람이 읽는 사유. */
  reason?: string;
  /** 원천 엔진 이벤트 — 백테스트가 applySignal 에 그대로 넘긴다. */
  raw?: EngineEvent;
  /** ALLIN 전용: 슬리브를 그대로 보존한다. */
  sleeve?: Sleeve;
}

export interface StrategyResult {
  signals: StrategySignal[];
  notes: string[];
}

/** 모든 전략이 따르는 계약. 입력 타입은 전략마다 다르다(시장 데이터 모양이 다르므로). */
export interface Strategy<Input, Result extends StrategyResult = StrategyResult> {
  readonly id: StrategyId;
  evaluate(input: Input): Result;
}

/** ALLIN 신호를 심볼 주문과 같은 모양으로 바꾼다(요약·게이트 공용). */
export function allInSignal(o: AllInOrder, notional: number, price: number): StrategySignal {
  return {
    ticker: o.ticker,
    side: o.side,
    action: o.reason,
    track: `ALLIN_${o.sleeve}`,
    price,
    notional,
    reason: o.reason,
    sleeve: o.sleeve,
  };
}
