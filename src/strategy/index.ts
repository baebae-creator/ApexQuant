/**
 * 전략 계층 — 판단은 여기, 집행은 src/execution, 안전은 src/lib/risk.
 *
 * TRIPLE (기본·출시): TripleStrategy — 앱·백테스트·무인 러너 공용.
 * ALLIN  (레거시·실험): AllInStrategy — decideAllIn 을 감싼 얇은 어댑터.
 */
export * from './types';
export {
  TripleStrategy,
  planFromSignals,
  signalsFromEvents,
  type PlannedOrder,
  type PlanOptions,
  type SkippedOrder,
  type SkipReason,
  type TripleEvaluateInput,
  type TripleEvaluation,
  type TripleSnapshotsInput,
} from './triple';
export { AllInStrategy, evaluateAllIn, type AllInEvaluateInput, type AllInEvaluation } from './allIn';
