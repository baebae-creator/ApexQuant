/**
 * 구루 클론 백테스트 표기 — 100% 순수 수치와 '내 투자 비중' 적용 수치.
 *
 * 원본 실행(`guruBacktests.generated.json` 의 `pure`)은 그 구루 북을 **100%** 따라간 결과다.
 * 앱은 사용자가 고른 투자 비중(allocPct)만큼만 태우고 나머지를 현금으로 두므로,
 * 그 경우의 참고 수치를 **단순 비례로 환산**해 같이 보여 준다.
 *
 * 환산 방식(정직하게 밝힌다)
 * · 연도별 수익률 × (allocPct/100), 현금 수익률 0%.
 * · 복리로 최종 자산·CAGR 을 다시 계산한다.
 * · MDD·변동성은 비중만큼 줄어든 것으로 근사한다(현금이 흔들리지 않으므로 실제와 거의 같다).
 * · 실제 실행의 리밸런싱·체결 단가·세금은 반영되지 않는다 — 참고값이다.
 */
import type { GuruBtRun } from '../data/gurus';

export interface AllocRun extends GuruBtRun {
  /** 이 수치가 어떤 투자 비중으로 환산된 것인지(%). */
  allocPct: number;
}

export const BT_START_CAPITAL = 100_000;

/** 순수 100% 실행을 그대로 돌려준다. */
export function pureRun(run: GuruBtRun | undefined): AllocRun | null {
  if (!run) return null;
  return { ...run, allocPct: 100 };
}

/**
 * 투자 비중(%)을 적용한 참고 수치 — 현금은 0% 수익으로 남는다.
 * 100%면 원본과 같다(반올림 오차만).
 */
export function allocationRun(run: GuruBtRun | undefined, allocPct: number): AllocRun | null {
  if (!run) return null;
  const pct = Math.max(0, Math.min(100, Number(allocPct)));
  if (pct === 100) return { ...run, allocPct: 100 };
  const ratio = pct / 100;
  const years = run.years > 0 ? run.years : 1;

  const annual: Record<string, number> = {};
  let equity = 1;
  for (const [year, r] of Object.entries(run.annual ?? {})) {
    const scaled = (Number(r) || 0) * ratio;
    annual[year] = Math.round(scaled * 100) / 100;
    equity *= 1 + scaled / 100;
  }
  // 연도별 값이 비어 있으면 최종 자산에서 역산한다.
  const finalFromAnnual = BT_START_CAPITAL * equity;
  const finalUsd = Object.keys(annual).length
    ? finalFromAnnual
    : BT_START_CAPITAL * Math.pow(1 + (run.cagrPct / 100) * ratio, years);
  const cagrPct = (Math.pow(finalUsd / BT_START_CAPITAL, 1 / years) - 1) * 100;
  const volPct = run.volPct * ratio;
  const mddPct = run.mddPct * ratio;
  return {
    cagrPct,
    mddPct,
    sharpe: volPct > 0 ? cagrPct / volPct : run.sharpe,
    volPct,
    finalUsd,
    years,
    annual,
    weights: run.weights,
    allocPct: pct,
  };
}

/** '100% 순수'와 '내 비중' 두 줄을 한 번에 — 화면이 그대로 그린다. */
export function backtestPair(run: GuruBtRun | undefined, allocPct: number): { pure: AllocRun | null; mine: AllocRun | null } {
  return { pure: pureRun(run), mine: allocationRun(run, allocPct) };
}
