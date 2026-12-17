/**
 * 홈 맨 위 'AI 한 줄 브리핑'.
 *
 * 별도 LLM 호출 없이, 앱이 이미 받아 둔 라이브 시세(S&P 200일선·VIX)를 규칙이 한 문장으로 요약한다.
 * 기기 밖으로 나가는 데이터가 없고, 문장은 i18n 사전 키 + 숫자 파라미터로 만들어 언어 토글에 즉시 따라간다.
 *
 * 판단 축(문장의 어조) — 참고 정보이며 매매 규칙이 아니다(앱은 구루 북만 따라간다).
 * · PANIC    : S&P 500 ≤ −15% vs 200일선 또는 VIX ≥ 28 → 위험 회피
 * · OVERHEAT : S&P 500 ≥ +30% vs 200일선 또는 VIX < 12.5 → 과열 주의
 * · RISK-ON  : 200일선 위(+0% 이상)이고 VIX < 20 → 위험 선호
 * · 그 외     : 중립
 */
import type { MarketRegime } from './strategy';

export type BriefingTone = 'riskOn' | 'neutral' | 'caution' | 'riskOff';

export interface BriefingInput {
  regime: MarketRegime;
  /** S&P 500 이 200일선 대비 몇 % 위/아래인지. */
  spxVsMa200Pct: number;
  vix: number;
}

export interface Briefing {
  tone: BriefingTone;
  /** 어조 배지 문구 키 — briefing.verdict.* */
  verdictKey: string;
  /** 한 줄 문장 키 — briefing.guru.* */
  lineKey: string;
  /** 문장에 들어가는 숫자 파라미터. */
  params: { spx: string; vix: string };
}

export function briefingTone(regime: MarketRegime, spxVsMa200Pct: number, vix: number): BriefingTone {
  if (!Number.isFinite(spxVsMa200Pct) || !Number.isFinite(vix)) return 'neutral';
  if (regime === 'PANIC') return 'riskOff';
  if (regime === 'OVERHEAT') return 'caution';
  if (spxVsMa200Pct >= 0 && vix < 20) return 'riskOn';
  return 'neutral';
}

const LINE_KEY: Record<BriefingTone, string> = {
  riskOn: 'briefing.guru.riskOn',
  neutral: 'briefing.guru.neutral',
  caution: 'briefing.guru.caution',
  riskOff: 'briefing.guru.riskOff',
};

const VERDICT_KEY: Record<BriefingTone, string> = {
  riskOn: 'briefing.verdict.riskOn',
  neutral: 'briefing.verdict.neutral',
  caution: 'briefing.verdict.caution',
  riskOff: 'briefing.verdict.riskOff',
};

/** 부호가 있는 한 자리 퍼센트 — `+24.1%`. */
export function signedPct(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

export function buildBriefing(input: BriefingInput): Briefing {
  const tone = briefingTone(input.regime, input.spxVsMa200Pct, input.vix);
  return {
    tone,
    verdictKey: VERDICT_KEY[tone],
    lineKey: LINE_KEY[tone],
    params: {
      spx: signedPct(input.spxVsMa200Pct, 1),
      vix: Number.isFinite(input.vix) ? input.vix.toFixed(1) : '—',
    },
  };
}
