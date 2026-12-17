/**
 * 무인 엔진(auto-trade.yml) 설정 — 앱 화면과 저장소 파일이 같은 모양을 쓴다(2026-12-17).
 *
 * 저장소의 `auto-trade.config.json` 은 예전에 `{guruId, allocationPct}` 두 값만 있어서
 * 앱에서 고른 구루·비중은 반영되지 않고 항상 `buffett · 100%` 로 돌았다.
 * 이제 앱과 같은 값(구루·투자 비중·손절선·MDD 한도)을 내보내 그 파일에 그대로 붙여 넣을 수 있다.
 *
 * · 파일이 진실이고, Secret(`GURU_ID`·`ALLOC_PCT`)이 있으면 Secret 이 우선한다(scripts/auto_trade.ts).
 * · 앱은 실계좌로 자동 전환하지 않는다 — 설정만 맞춘다. `TRADE_MODE` 는 여전히 DRY_RUN 기본이다.
 */
import type { RiskSettings } from './strategy';

export interface AutoTradeConfig {
  _note?: string;
  guruId: string;
  allocationPct: number;
  risk: {
    stopLoss: { enabled: boolean; pct: number };
    mdd: { enabled: boolean; pct: number };
  };
  /** 앱에서 내보낸 시각(참고용) — 실행에는 쓰지 않는다. */
  exportedAt?: string;
}

export const AUTO_TRADE_NOTE =
  '무인 자동매매 러너(auto-trade.yml)가 읽는 구루·비중·리스크 가드. GURU_ID·ALLOC_PCT 등 Secret 이 있으면 그쪽이 우선.';

/** 저장소에서 이 설정이 사는 곳 — 화면 안내와 문서에 같이 쓴다. */
export const AUTO_TRADE_FILE = 'auto-trade.config.json';
export const AUTO_TRADE_WORKFLOW = '.github/workflows/auto-trade.yml';

export function buildAutoTradeConfig(input: {
  guruId: string;
  allocationPct: number;
  risk: RiskSettings;
  now?: Date;
}): AutoTradeConfig {
  return {
    _note: AUTO_TRADE_NOTE,
    guruId: input.guruId,
    allocationPct: Math.round(input.allocationPct),
    risk: {
      stopLoss: { enabled: !!input.risk.stopLoss.enabled, pct: Math.round(input.risk.stopLoss.pct) },
      mdd: { enabled: !!input.risk.mdd.enabled, pct: Math.round(input.risk.mdd.pct) },
    },
    exportedAt: (input.now ?? new Date()).toISOString(),
  };
}

/** 저장소 파일에 붙여 넣을 JSON — 2칸 들여쓰기, 끝에 줄바꿈. */
export function autoTradeConfigJson(cfg: AutoTradeConfig): string {
  return `${JSON.stringify(cfg, null, 2)}\n`;
}

/**
 * 저장소 파일 → 앱 설정(읽기). 무인 엔진이 도는 값과 화면을 맞춰 보여 줄 때 쓴다.
 * 형식이 틀리면 null — 화면은 '내보내기'만 보여 준다.
 */
export function parseAutoTradeConfig(raw: unknown): AutoTradeConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.guruId !== 'string' || !r.guruId) return null;
  const pct = Number(r.allocationPct);
  if (!Number.isFinite(pct)) return null;
  const risk = (r.risk ?? {}) as Record<string, unknown>;
  const sl = (risk.stopLoss ?? {}) as Record<string, unknown>;
  const md = (risk.mdd ?? {}) as Record<string, unknown>;
  return {
    guruId: r.guruId,
    allocationPct: pct,
    risk: {
      stopLoss: { enabled: sl.enabled !== false, pct: Number(sl.pct) || 15 },
      mdd: { enabled: md.enabled !== false, pct: Number(md.pct) || 20 },
    },
  };
}
