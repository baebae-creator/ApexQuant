/**
 * 매매 프리셋과 커스텀 규칙.
 *
 * · 프리셋 3종은 `GuruPickTripleEngine` 규칙 값의 묶음이다. 고르면 엔진 설정이 통째로 바뀐다.
 * · 커스텀 규칙(익절 목표·급락 진입선·손절 보호·BTC 4년 게이트)을 하나라도 바꾸면
 *   어떤 프리셋과도 값이 달라져 배지가 `Custom` 이 된다(파생 계산이라 저장값이 어긋나지 않는다).
 * · 실행 모드는 엔진 계산이 아니라 앱의 집행 정책이다(시그널 알림만 / 모의 자동 / BYO 확인).
 */
import type { StrategyConfig } from './tripleEngine';

export type PresetId = 'triple_default' | 'aggressive' | 'defensive';
export type PresetBadge = PresetId | 'custom';
export type ExecutionMode = 'SIGNAL_ONLY' | 'PAPER_AUTO' | 'BYO_CONFIRM';

/**
 * 전략 모드 — 프리셋(규칙 값 묶음)보다 위에 있는 선택이다(2026-12-14).
 *
 * · `TRIPLE`(기본): 기존 3중 엔진 + BTC 4년 주기 + 버핏식 매도. 아래 프리셋 3종·커스텀 규칙이
 *   이 모드의 규칙값이다. 앱을 처음 켠 상태의 기본값이라 지금까지의 동작이 그대로 유지된다.
 * · `THIRTEEN_F`: '13F 클론 70% + 방어·급락 30%' 모드. 고정 종목·비중으로 운용하고
 *   급락 규칙(−12% 진입 / +5% 익절 / −7% 손절 / 10일)으로 대기 자금을 쓴다.
 *   엔진은 `src/engine/thirteenF.ts`, 종목·비중은 `src/data/thirteenF.ts`.
 * · `GURU`: 구루별 전략 모드(2026-12-17). `tuning.guruId` 구루의 최신 13F 상위 종목을
 *   재정규화해 따라가고, `tuning.guruDefensePct`(0/20/30%)만큼 SGOV·GLD로 대기한다.
 *   엔진은 `src/engine/guruClone.ts`, 구루 목록·해설은 `src/data/gurus.ts`.
 */
export type StrategyMode = 'TRIPLE' | 'THIRTEEN_F' | 'GURU';

/**
 * 모드 목록 — 2026-12-15 사용자 결정("이거로 싹 바꾸자")으로 **13F 클론 모드가 기본(메인)** 이고,
 * 트리플 엔진은 선택 가능한 보조 프리셋으로 내려간다. 순서가 화면 순서이기도 하다.
 */
export const STRATEGY_MODES: { id: StrategyMode; labelKey: string; noteKey: string }[] = [
  { id: 'THIRTEEN_F', labelKey: 'mode.thirteenF', noteKey: 'mode.thirteenFNote' },
  { id: 'TRIPLE', labelKey: 'mode.triple', noteKey: 'mode.tripleNote' },
  { id: 'GURU', labelKey: 'mode.guru', noteKey: 'mode.guruNote' },
];

/** 앱의 기본 전략 — 새로 설치했거나 저장값에 모드가 없을 때 이 모드로 시작한다. */
export const DEFAULT_MODE: StrategyMode = 'THIRTEEN_F';

/** 화면이 읽고 쓰는 규칙 값. StrategyConfig 의 해당 필드와 1:1 로 대응한다. */
export interface RuleSet {
  /** LONG_400X 트랙 최대 비중(0.65 = 65%). */
  longMaxPct: number;
  /** LONG_400X 진입 할인 폭(0.2 = 공정가 대비 -20%). */
  discountPct: number;
  /** CRASH_BOUNCE 진입 낙폭 임계(-0.5 = 고점 대비 -50%). */
  crashDrawdownPct: number;
  /** LONG_400X 익절 배수(4 = +400%). */
  takeProfitPct: number;
  /** 손절 보호 스위치. 끄면 급락·백신 트랙의 손절선이 작동하지 않는다. */
  stopLossEnabled: boolean;
  /** 급락 트랙 손절선(-0.15 = -15%). 백신은 -18% 고정. */
  stopLossPct: number;
  /** BTC 4년 주기 게이트. 끄면 연도와 무관하게 진입 허용·강제 청산 없음. */
  btcCycleGate: boolean;
}

export interface StrategyPreset extends RuleSet {
  id: PresetId;
  nameKey: string;
  /** 프리셋 카드에 보여 줄 한 줄 요약(숫자만). */
  summaryKey: string;
  recommended?: boolean;
}

/** 백신 트랙 손절선은 프리셋과 무관하게 -18% 로 고정한다(원본 전략). */
export const VACCINE_STOP_LOSS_PCT = -0.18;

/** 커스텀 손절 스위치가 켜졌을 때의 급락 트랙 손절선. */
export const STOP_LOSS_ON_PCT = -0.15;

export const TAKE_PROFIT_CHOICES = [2, 4, 7] as const;
export const BOUNCE_CHOICES = [-0.3, -0.5, -0.6] as const;

export const PRESETS: StrategyPreset[] = [
  {
    id: 'triple_default',
    nameKey: 'rules.presetDefault',
    summaryKey: 'rules.presetDefaultBody',
    recommended: true,
    longMaxPct: 0.65,
    discountPct: 0.2,
    crashDrawdownPct: -0.5,
    takeProfitPct: 4,
    stopLossEnabled: true,
    stopLossPct: -0.15,
    btcCycleGate: true,
  },
  {
    id: 'aggressive',
    nameKey: 'rules.presetAggressive',
    summaryKey: 'rules.presetAggressiveBody',
    longMaxPct: 0.8,
    discountPct: 0.15,
    crashDrawdownPct: -0.35,
    takeProfitPct: 4,
    stopLossEnabled: true,
    stopLossPct: -0.2,
    btcCycleGate: true,
  },
  {
    id: 'defensive',
    nameKey: 'rules.presetDefensive',
    summaryKey: 'rules.presetDefensiveBody',
    longMaxPct: 0.45,
    discountPct: 0.25,
    crashDrawdownPct: -0.55,
    takeProfitPct: 2,
    stopLossEnabled: true,
    stopLossPct: -0.12,
    btcCycleGate: true,
  },
];

export function rulesOf(p: RuleSet): RuleSet {
  return {
    longMaxPct: p.longMaxPct,
    discountPct: p.discountPct,
    crashDrawdownPct: p.crashDrawdownPct,
    takeProfitPct: p.takeProfitPct,
    stopLossEnabled: p.stopLossEnabled,
    stopLossPct: p.stopLossPct,
    btcCycleGate: p.btcCycleGate,
  };
}

export const DEFAULT_RULES: RuleSet = rulesOf(PRESETS[0]);

/** 저장값은 스테퍼·토글로 조금씩 바뀌므로 부동소수 오차를 허용한다. */
const EPS = 1e-6;
const near = (a: number, b: number) => Math.abs(a - b) < EPS;

export function matchesPreset(rules: RuleSet, preset: StrategyPreset): boolean {
  return (
    near(rules.longMaxPct, preset.longMaxPct) &&
    near(rules.discountPct, preset.discountPct) &&
    near(rules.crashDrawdownPct, preset.crashDrawdownPct) &&
    near(rules.takeProfitPct, preset.takeProfitPct) &&
    rules.stopLossEnabled === preset.stopLossEnabled &&
    near(rules.stopLossPct, preset.stopLossPct) &&
    rules.btcCycleGate === preset.btcCycleGate
  );
}

/** 지금 값이 어떤 프리셋과 같은지 — 아니면 `custom`. */
export function matchPreset(rules: RuleSet): PresetBadge {
  for (const p of PRESETS) if (matchesPreset(rules, p)) return p.id;
  return 'custom';
}

export function presetById(id: PresetId): StrategyPreset {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[0];
}

/** 규칙 값을 StrategyConfig 에 그대로 옮긴다(자본·수수료 등 나머지는 기본값 유지). */
export function applyRulesToConfig(cfg: StrategyConfig, rules: RuleSet): StrategyConfig {
  cfg.long400xMaxAllocRatio = rules.longMaxPct;
  cfg.longDiscountThreshold = rules.discountPct;
  cfg.crashDrawdownThreshold = rules.crashDrawdownPct;
  cfg.longTakeProfitPct = rules.takeProfitPct;
  cfg.stopLossEnabled = rules.stopLossEnabled;
  cfg.bounceStopLossPct = rules.stopLossPct;
  cfg.btcCycleGateEnabled = rules.btcCycleGate;
  return cfg;
}

export const EXECUTION_MODES: { id: ExecutionMode; labelKey: string; noteKey: string }[] = [
  { id: 'SIGNAL_ONLY', labelKey: 'rules.execSignal', noteKey: 'rules.execSignalNote' },
  { id: 'PAPER_AUTO', labelKey: 'rules.execPaper', noteKey: 'rules.execPaperNote' },
  { id: 'BYO_CONFIRM', labelKey: 'rules.execByo', noteKey: 'rules.execByoNote' },
];

export function executionModeOf(cfg: StrategyConfig): ExecutionMode {
  return cfg.executionMode;
}

/** 프리셋 카드 한 줄: `5x Long 65% · Disc 20% · Bounce −50% · TP +400% · SL −15% · BTC 4Y ON` */
export function presetLine(p: RuleSet): string {
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const signed = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;
  return [
    `5x ${pct(p.longMaxPct)}`,
    `Disc ${pct(p.discountPct)}`,
    `Bounce ${signed(p.crashDrawdownPct)}`,
    `TP ${signed(p.takeProfitPct)}`,
    `SL ${p.stopLossEnabled ? signed(p.stopLossPct) : 'OFF'}`,
    `BTC 4Y ${p.btcCycleGate ? 'ON' : 'OFF'}`,
  ].join(' · ');
}
