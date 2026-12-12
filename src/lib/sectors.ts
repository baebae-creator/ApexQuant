/**
 * 미국 테마(섹터) 히트맵 — 라이브 시세로 12칸을 채운다(3열 × 4행).
 *
 * · RS 점수는 엔진의 `DynamicSectorLeaderTracker` 와 **같은 공식**을 쓴다
 *   (1m 25% · 3m 45% · 6m 30%, S&P 대비 상대강도를 0~100 으로 정규화).
 *   그래서 히트맵 1위와 엔진의 '주도 섹터'가 어긋나지 않는다.
 * · 당일 등락률은 구성 종목의 단순 평균이다(색 농도).
 * · 12칸 = 기술 8(반도체·AI 소프트웨어·SMR/전력·로보틱스·유전체·BCI·핀테크·소비자테크)
 *   + 로테이션 4(에너지·원자재 / 방산·우주 / 금융 / 헬스케어·필수소비).
 *   하락·인플레·금리 상승 국면에서도 실제 로테이션이 보이도록 한 구성이다.
 * · 백신·바이오는 엔진이 리더십 계산에서 빼고 따로 풀을 관리하므로 타일에서도 빼고,
 *   크립토(IBIT)는 BTC 4년 주기 카드가 맡는다. 금(GLD)은 섹터가 아니라 방어 자산이다.
 */
import { SECTORS, UNIVERSE } from '../data/universe';
import {
  DynamicSectorLeaderTracker,
  type RawMarketRecord,
  type StrategyConfig,
} from '../engine/tripleEngine';
import type { MarketData } from './quotes';
import { buildRecords } from './strategy';

export const HEAT_SECTORS: readonly string[] = [...SECTORS];

export interface HeatMember {
  ticker: string;
  name: string;
  price: number;
  changePct: number;
  /** 3개월 상대강도(S&P 대비, %). */
  rs3m: number;
}

export interface SectorHeatRow {
  sector: string;
  /** 엔진과 같은 RS 점수(0~100). 시세가 없으면 0. */
  score: number;
  /** 1 = RS 1위. */
  rank: number;
  /** 구성 종목의 당일 등락률 평균(%). */
  changePct: number;
  memberCount: number;
  /** 상대강도 순 구성 종목. */
  leaders: HeatMember[];
}

/** 섹터 점수만 계산한다(테스트·재사용용 — 리더 상태는 만들지 않는다). */
export function sectorScoresFor(records: RawMarketRecord[], cfg: StrategyConfig): Record<string, number> {
  return new DynamicSectorLeaderTracker(cfg).updateFromRecords(records).sectorScores;
}

export function sectorHeat(market: MarketData | null, cfg: StrategyConfig, records?: RawMarketRecord[]): SectorHeatRow[] {
  const recs = records ?? (market ? buildRecords(market) : null);
  const scores: Record<string, number> = recs ? sectorScoresFor(recs, cfg) : {};

  const spx = market?.spx ?? null;
  const rows: SectorHeatRow[] = HEAT_SECTORS.map((sector) => {
    const seeds = UNIVERSE.filter((u) => u.sector === sector);
    const members: HeatMember[] = seeds.map((seed) => {
      const q = market?.quotes[seed.ticker];
      return {
        ticker: seed.ticker,
        name: seed.name,
        price: q?.price ?? seed.fallbackPrice,
        changePct: q?.changePct ?? 0,
        rs3m: q && spx ? (q.ret3m - spx.ret3m) * 100 : seed.fallbackRs.m3 * 100,
      };
    });
    members.sort((a, b) => b.rs3m - a.rs3m);
    // 당일 등락 평균은 '시세가 있는 종목'만 — 일부만 로드된 시장에서 색이 흐려지지 않게.
    const live = members.filter((m) => market?.quotes[m.ticker]);
    const changePct = live.length ? live.reduce((s, m) => s + m.changePct, 0) / live.length : 0;
    return {
      sector,
      score: scores[sector] ?? 0,
      rank: 0,
      changePct,
      memberCount: members.length,
      leaders: members,
    };
  });

  const ranked = [...rows].sort((a, b) => b.score - a.score || b.changePct - a.changePct || a.sector.localeCompare(b.sector));
  ranked.forEach((r, i) => {
    r.rank = i + 1;
  });
  return ranked;
}

/** 등락률 → 타일 배경색. 3% 이상은 최대 농도로 고정한다. */
export function heatBg(changePct: number): string {
  if (!Number.isFinite(changePct)) return 'rgba(255,255,255,0.04)';
  const mag = Math.min(1, Math.abs(changePct) / 3);
  const alpha = 0.06 + mag * 0.3;
  return changePct >= 0 ? `rgba(34,197,94,${alpha.toFixed(3)})` : `rgba(239,68,68,${alpha.toFixed(3)})`;
}

/** 등락률 → 타일 테두리색(리더 강조에도 같이 쓴다). */
export function heatBorder(changePct: number): string {
  const mag = Number.isFinite(changePct) ? Math.min(1, Math.abs(changePct) / 3) : 0;
  const alpha = 0.18 + mag * 0.4;
  return changePct >= 0 ? `rgba(34,197,94,${alpha.toFixed(3)})` : `rgba(239,68,68,${alpha.toFixed(3)})`;
}
