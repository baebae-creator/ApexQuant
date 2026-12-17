/**
 * 실행 모드 — 엔진 계산이 아니라 **앱의 집행 정책**이다.
 *
 * · SIGNAL_ONLY : 신호만 만들고 사용자가 '집행'을 누른다(기본).
 * · PAPER_AUTO  : 스캔이 신호를 만드는 즉시 모의 계좌에 반영한다.
 * · BYO_CONFIRM : 모의 계좌에 반영하되, 연결한 증권사로 보낼 때는 확인을 받는다.
 */
export type ExecutionMode = 'SIGNAL_ONLY' | 'PAPER_AUTO' | 'BYO_CONFIRM';

export const EXECUTION_MODES: { id: ExecutionMode; labelKey: string; noteKey: string }[] = [
  { id: 'SIGNAL_ONLY', labelKey: 'rules.execSignal', noteKey: 'rules.execSignalNote' },
  { id: 'PAPER_AUTO', labelKey: 'rules.execPaper', noteKey: 'rules.execPaperNote' },
  { id: 'BYO_CONFIRM', labelKey: 'rules.execByo', noteKey: 'rules.execByoNote' },
];

export function isExecutionMode(v: unknown): v is ExecutionMode {
  return v === 'SIGNAL_ONLY' || v === 'PAPER_AUTO' || v === 'BYO_CONFIRM';
}
