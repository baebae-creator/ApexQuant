/**
 * 구루(투자 대가)별 전략 모드 — 2026-12-17 추가.
 *
 * ■ 데이터는 실제 SEC 공시다
 *   `gurus.generated.json` 은 `scripts/sec/guru_sync.py` 가 SEC EDGAR 무료 API에서 받아 만든
 *   스냅샷이다(13F-HR information table 상위 보유·비중, 행동주의 구루의 SC 13D, 기업가 Form 4 매수).
 *   `guruBacktests.generated.json` 은 `scripts/backtest/guru_clones.py` 가 그 종목을 현재 비중으로
 *   2015-01-02~오늘까지 돌린 결과다. 두 파일은 `.github/workflows/guru-sync.yml` 이 주기적으로 갱신한다.
 *
 * ■ 이 파일이 하는 일
 *   종목·비중(SEC 사실)에 구루의 철학·카테고리·공개 수익률 참고치(사람이 쓴 해설)를 붙여
 *   앱이 쓰는 `GURU_PROFILES` 를 만든다. 계산은 `src/engine/guruClone.ts` 가 한다.
 *
 * ■ 정직하게 밝히는 한계
 *   · 13F 는 분기 말 기준이고 공시까지 최대 45일 걸린다 — 지금 화면의 종목은 이미 바뀌었을 수 있다.
 *   · 상위 N종목을 100%로 재정규화한다. 원래 그 종목들이 구루 북에서 차지하던 비중(coveragePct)을
 *     카드에 같이 적는다 — 리네상스처럼 12%만 담긴 경우 100% 추종은 훨씬 집중된 베팅이 된다.
 *   · 클론 백테스트는 '지금의 13F 를 과거에 미리 알았다'고 가정한다(사후 편향·생존 편향).
 *     그래서 성과 약속이 아니라 규칙의 성격을 보는 참고값으로만 쓴다.
 */
import gurusJson from './gurus.generated.json';
import backtestsJson from './guruBacktests.generated.json';
import type { AssetClass } from '../engine/tripleEngine';
import { BY_TICKER } from './universe';

/** 화면 문구 — 영어/한국어를 데이터에 같이 둔다(구루 소개는 사전 키보다 표가 읽기 쉽다). */
export interface Bi {
  en: string;
  ko: string;
}
export const pickBi = (bi: Bi, lang: string): string => (lang === 'ko' ? bi.ko : bi.en);

export type GuruCategory = 'VALUE' | 'MACRO' | 'QUANT' | 'ACTIVIST' | 'GROWTH' | 'INSIDER' | 'CONSENSUS';

export const GURU_CATEGORIES: { key: GuruCategory; labelKey: string }[] = [
  { key: 'VALUE', labelKey: 'guru.catValue' },
  { key: 'MACRO', labelKey: 'guru.catMacro' },
  { key: 'QUANT', labelKey: 'guru.catQuant' },
  { key: 'ACTIVIST', labelKey: 'guru.catActivist' },
  { key: 'GROWTH', labelKey: 'guru.catGrowth' },
  { key: 'INSIDER', labelKey: 'guru.catInsider' },
  { key: 'CONSENSUS', labelKey: 'guru.catConsensus' },
];

export interface GuruHolding {
  ticker: string;
  issuer: string;
  /** 구루 북 전체에서 이 종목의 실제 비중(%). 상위 N개 합은 coveragePct. */
  weightPct: number;
  valueUsd: number;
}

export interface GuruEvent13D {
  form: string;
  filedAt: string;
  issuer: string | null;
  ticker: string | null;
  cusip: string | null;
}

export interface GuruRaw {
  id: string;
  en: string;
  ko: string;
  fund: string;
  cik: string;
  category: GuruCategory;
  secName?: string;
  form: string | null;
  reportDate: string | null;
  filedAt: string | null;
  totalValueUsd: number;
  positionCount: number;
  coveragePct: number;
  holdings: GuruHolding[];
  event13D: GuruEvent13D | null;
  warnings: string[];
}

export interface Industry13FRaw {
  generatedAt: string;
  source: string;
  warnings: string[];
  gurus: Record<string, GuruRaw>;
  insiders: {
    windowDays: number;
    people: {
      id: string;
      en: string;
      ko: string;
      cik: string;
      role: string;
      lastPurchase: { ticker: string | null; date: string; shares: number; price: number; valueUsd: number | null } | null;
      lastSale: { ticker: string | null; date: string; shares: number; price: number } | null;
      purchases: { ticker: string | null; date: string; shares: number; price: number; valueUsd: number | null }[];
      warnings: string[];
    }[];
    book: { ticker: string; people: string[]; valueUsd: number; lastDate: string }[];
  };
}

export interface GuruBtRun {
  cagrPct: number;
  mddPct: number;
  sharpe: number;
  volPct: number;
  finalUsd: number;
  years: number;
  annual: Record<string, number>;
  weights: Record<string, number>;
}

export interface GuruBacktestRaw {
  generatedAt: string;
  start: string;
  end: string;
  costPerTrade: number;
  rebalance: string;
  riskFreePct: number;
  spy: { cagrPct: number; mddPct: number } | null;
  books: Record<string, { pure?: GuruBtRun; def30?: GuruBtRun }>;
  note: string;
}

export const GURU_DATA = gurusJson as unknown as Industry13FRaw;
export const GURU_BACKTESTS = backtestsJson as unknown as GuruBacktestRaw;

/** 스타일·공개 역사 수익률 — 사람이 쓴 해설. 종목·날짜는 SEC 에서 온다. */
interface GuruMeta {
  style: Bi;
  tags: Bi;
  /** 공개 보도·서한 기준의 펀드 연평균. '이 모드의 기대수익'이 아니다. */
  history?: { cagrPct: number; period: string; basis: Bi };
  /** 이 구루를 따라 할 때 반드시 알아야 할 한 가지. */
  caveat?: Bi;
}

const META: Record<string, GuruMeta> = {
  buffett: {
    style: {
      en: 'Wide moat, fair price, held for years. Cash is a weapon, not a sin.',
      ko: '넓은 해자와 합리적 가격의 기업을 오래 보유. 현금도 무기다.',
    },
    tags: { en: 'Moat · Long hold · Concentrated', ko: '해자 · 장기보유 · 집중' },
    history: {
      cagrPct: 19.9,
      period: '1965–2024',
      basis: { en: 'Berkshire per-share book value CAGR (shareholder letters)', ko: '버크셔 주당 장부가 복리(주주서한 기준)' },
    },
    caveat: {
      en: '13F shows only US-listed equity. Insurance float, private subsidiaries and cash are outside the book.',
      ko: '13F에는 미국 상장주식만 나옵니다. 보험 플로트·비상장 자회사·현금은 빠져 있습니다.',
    },
  },
  klarman: {
    style: {
      en: 'Absolute return with a margin of safety — buy what others are forced to sell.',
      ko: '안전마진의 절대수익 — 남이 강제로 파는 자산을 산다.',
    },
    tags: { en: 'Deep value · Event-driven · Cash-heavy', ko: '딥밸류 · 이벤트 · 현금많음' },
    history: {
      cagrPct: 17.0,
      period: '1983–2024',
      basis: { en: 'Baupost net returns as reported', ko: '바우포스트 순수익률(보도 기준)' },
    },
    caveat: {
      en: 'Known for large cash and distressed-debt positions; the 13F equity book is only part of the fund.',
      ko: '현금·부실채권 비중이 큰 펀드입니다. 13F 주식 북은 펀드의 일부일 뿐입니다.',
    },
  },
  marks: {
    style: {
      en: 'The cycle and the price decide everything. A good asset at a bad price is a bad investment.',
      ko: '사이클과 가격이 전부. 좋은 자산도 비싸면 나쁜 투자.',
    },
    tags: { en: 'Cycle · Credit · Price discipline', ko: '사이클 · 신용 · 가격규율' },
    caveat: {
      en: 'Oaktree is mostly credit. The listed-equity sleeve in 13F is small and changes slowly.',
      ko: '오크트리는 대부분 신용 투자입니다. 13F 상장주식은 작고 천천히 바뀝니다.',
    },
  },
  lilu: {
    style: {
      en: 'A handful of wonderful companies, bought once and left alone — the Buffett–Munger way.',
      ko: '소수의 초우량 기업을 사서 오래 두는 버핏·멍거 방식.',
    },
    tags: { en: 'Concentrated · Asia · Very long hold', ko: '집중 · 아시아 · 초장기' },
    caveat: {
      en: 'Often holds one or two names at 20%+. A clone of ten names is less concentrated than the real fund.',
      ko: '한두 종목을 20% 넘게 담는 경우가 많습니다. 10종목 클론은 실제보다 분산됩니다.',
    },
  },
  druckenmiller: {
    style: {
      en: 'Read liquidity and trend, bet big when it is clear, cut instantly when wrong.',
      ko: '유동성과 추세를 읽고 확신이 서면 크게, 틀리면 즉시 자른다.',
    },
    tags: { en: 'Macro · Momentum · Asymmetric', ko: '매크로 · 모멘텀 · 비대칭' },
    history: {
      cagrPct: 30.0,
      period: '1986–2010',
      basis: { en: 'Duquesne annual returns as reported', ko: '듀케인 연평균(보도 기준)' },
    },
    caveat: {
      en: 'A quarterly 13F cannot show his speed. By the time it is public the position may be closed.',
      ko: '분기 13F로는 그의 속도를 담을 수 없습니다. 공시될 때엔 이미 청산했을 수 있습니다.',
    },
  },
  soros: {
    style: {
      en: 'Reflexivity — trade the market’s own misconception, then admit it fast.',
      ko: '반사성 — 시장의 착각 자체를 거래하고, 틀리면 빨리 인정한다.',
    },
    tags: { en: 'Macro · Reflexivity · Concentrated', ko: '매크로 · 반사성 · 집중' },
    history: {
      cagrPct: 30.0,
      period: '1969–2000',
      basis: { en: 'Quantum Fund annual returns as reported', ko: '퀀텀펀드 연평균(보도 기준)' },
    },
  },
  tudor: {
    style: {
      en: 'Price action first, risk second, opinion last. Small bets, huge when it works.',
      ko: '가격 행동이 먼저, 리스크가 다음, 의견은 마지막. 작게 걸고 맞으면 크게.',
    },
    tags: { en: 'Futures · Risk control · Tactical', ko: '선물 · 리스크관리 · 전술' },
    history: {
      cagrPct: 27.2,
      period: '1984–2010',
      basis: { en: 'Tudor Futures annual returns as reported', ko: '튜더 퓨처스 연평균(보도 기준)' },
    },
    caveat: {
      en: 'The 13F book mixes index hedges (SPY, IWM, IVV) with single names — not a stock-picking list.',
      ko: '13F에는 SPY·IWM·IVV 같은 지수 헤지가 섞여 있습니다. 종목 선정 목록이 아닙니다.',
    },
  },
  dalio: {
    style: {
      en: 'Systematic diversification and risk balance across everything that can be held.',
      ko: '보유할 수 있는 모든 자산에 체계적으로 분산하고 리스크를 균형 있게.',
    },
    tags: { en: 'All-weather · Risk parity · Macro', ko: '올웨더 · 리스크패리티 · 매크로' },
    history: {
      cagrPct: 13.0,
      period: '1991–2016',
      basis: { en: 'Pure Alpha annual returns as reported', ko: '퓨어알파 연평균(보도 기준)' },
    },
    caveat: {
      en: 'Pure Alpha is not in 13F — this is Bridgewater’s listed-equity holdings only.',
      ko: '13F에 퓨어알파는 없습니다. 브리지워터의 상장주식 보유분만 나옵니다.',
    },
  },
  simons: {
    style: {
      en: 'Statistical patterns spread over hundreds of names, held for days.',
      ko: '통계적 패턴을 수백 종목에 나눠 담고 며칠만 보유.',
    },
    tags: { en: 'Quant · High turnover · Diversified', ko: '퀀트 · 고회전 · 분산' },
    history: {
      cagrPct: 39.1,
      period: '1988–2018',
      basis: { en: 'Medallion net returns as reported', ko: '메달리온 순수익률(보도 기준)' },
    },
    caveat: {
      en: 'Medallion is not a 13F filer. Following this book is not following Medallion — the top 10 names are only ~12% of a huge book.',
      ko: '메달리온은 13F 공시 대상이 아닙니다. 이 북을 따라가는 것은 메달리온이 아니며, 상위 10종목은 거대한 북의 12% 정도입니다.',
    },
  },
  asness: {
    style: {
      en: 'Value, momentum, quality and low volatility combined — factors, not stories.',
      ko: '가치·모멘텀·퀄리티·저변동을 결합한 팩터 투자.',
    },
    tags: { en: 'Multi-factor · Global · Systematic', ko: '멀티팩터 · 글로벌 · 체계적' },
    caveat: {
      en: 'AQR runs hundreds of strategies; the 13F is one snapshot of a much larger, hedged book.',
      ko: 'AQR는 수백 개 전략을 돌립니다. 13F는 헤지된 거대한 북의 한 장면일 뿐입니다.',
    },
  },
  griffin: {
    style: {
      en: 'Many small edges, thousands of positions, risk capped per desk.',
      ko: '수천 포지션의 작은 엣지를 모으고 데스크별 리스크를 제한.',
    },
    tags: { en: 'Multi-manager · Hedged · High breadth', ko: '멀티매니저 · 헤지 · 광범위' },
    history: {
      cagrPct: 19.0,
      period: '1990–2024',
      basis: { en: 'Citadel flagship annual returns as reported', ko: '시타델 플래그십 연평균(보도 기준)' },
    },
    caveat: {
      en: 'The 13F book is hedged with index and options lines; copying the long side alone changes the risk completely.',
      ko: '13F 북은 지수·옵션으로 헤지돼 있습니다. 롱 쪽만 따라 하면 리스크 성격이 완전히 달라집니다.',
    },
  },
  ackman: {
    style: {
      en: 'Activist concentration — a few companies, pushed hard, often with derivatives.',
      ko: '행동주의 집중 — 소수 기업에 강하게, 때로는 파생으로.',
    },
    tags: { en: 'Activist · Concentrated · Event', ko: '행동주의 · 집중 · 이벤트' },
    history: {
      cagrPct: 16.9,
      period: '2004–2020',
      basis: { en: 'Pershing Square annual returns as reported', ko: '퍼싱스퀘어 연평균(보도 기준)' },
    },
    caveat: {
      en: 'This book is often 8 names at ~100%; swaps and options can hide exposure not shown in 13F.',
      ko: '이 북은 8종목이 100%에 가깝습니다. 스왑·옵션 노출은 13F에 안 보일 수 있습니다.',
    },
  },
  icahn: {
    style: {
      en: 'Buy enough to have a voice, then make management move.',
      ko: '목소리를 낼 만큼 사서 경영진을 움직인다.',
    },
    tags: { en: 'Activist · Holding company · Control', ko: '행동주의 · 지주회사 · 지배력' },
    history: {
      cagrPct: 10.0,
      period: '1994–2024',
      basis: { en: 'Icahn Enterprises shareholder return as reported', ko: '아이칸 엔터프라이즈 주주수익률(보도 기준)' },
    },
    caveat: {
      en: 'The book is dominated by Icahn Enterprises and CVI — holding companies, not pure operating bets.',
      ko: '북의 대부분이 아이칸 엔터프라이즈·CVI 같은 지주회사입니다. 순수 운영사 베팅이 아닙니다.',
    },
  },
  loeb: {
    style: {
      en: 'Activism plus event arbitrage, with a letter when it helps.',
      ko: '행동주의와 이벤트 차익 — 필요하면 공개 편지까지.',
    },
    tags: { en: 'Activist · Event · Opportunistic', ko: '행동주의 · 이벤트 · 기회주의' },
    history: {
      cagrPct: 20.0,
      period: '1995–2024',
      basis: { en: 'Third Point gross returns as reported', ko: '서드포인트 총수익률(비용 차감 전, 보도 기준)' },
    },
  },
  wood: {
    style: {
      en: 'Disruptive innovation on a five-year view — volatility is the price of the thesis.',
      ko: '5년 시야의 파괴적 혁신 — 변동성은 논리의 대가.',
    },
    tags: { en: 'Innovation · Growth · High beta', ko: '혁신 · 성장 · 고베타' },
    caveat: {
      en: 'ARK is an ETF issuer, so 13F is a long list of dozens of names; the top 10 are one third of it.',
      ko: 'ARK는 ETF 운용사라 13F에 수십 종목이 담깁니다. 상위 10종목이 3분의 1 정도입니다.',
    },
  },
  burry: {
    style: {
      en: 'Contrarian deep value — buy what nobody wants, leave when it is loved.',
      ko: '역발상 딥밸류 — 아무도 원하지 않을 때 사서 사랑받을 때 떠난다.',
    },
    tags: { en: 'Contrarian · Deep value · Concentrated', ko: '역발상 · 딥밸류 · 집중' },
    caveat: {
      en: 'Scion’s latest 13F-HR is 2025-09-30 — the book may be stale or unwound. Check the as-of badge.',
      ko: '시온의 최근 13F-HR은 2025-09-30입니다. 이미 청산했을 수 있으니 기준일 배지를 확인하세요.',
    },
  },
  tepper: {
    style: {
      en: 'Buy panic, sell euphoria, size it big.',
      ko: '공포에 사고 탐욕에 팔고, 크게 건다.',
    },
    tags: { en: 'Contrarian · Macro · Big size', ko: '역발상 · 매크로 · 대형베팅' },
    history: {
      cagrPct: 25.0,
      period: '1993–2024',
      basis: { en: 'Appaloosa annual returns as reported', ko: '아팔루사 연평균(보도 기준)' },
    },
  },
  hohn: {
    style: {
      en: 'Quality compounders, few names, held for years, occasionally activist.',
      ko: '퀄리티 컴파운더 소수 종목을 수년 보유, 가끔 행동주의.',
    },
    tags: { en: 'Quality · Concentrated · Long hold', ko: '퀄리티 · 집중 · 장기' },
  },
  coleman: {
    style: {
      en: 'Growth long/short on internet platforms and software.',
      ko: '인터넷 플랫폼·소프트웨어 성장주 롱/숏.',
    },
    tags: { en: 'Growth · Long/short · Tech', ko: '성장 · 롱숏 · 테크' },
  },
};

/** 합성 모드(구루 개인이 아닌 규칙)의 해설. */
const SYNTH_META: Record<'insider' | 'consensus', GuruMeta> = {
  insider: {
    style: {
      en: 'Follow only open-market purchases (Form 4 code P) by founders and CEOs. No purchase, no position.',
      ko: '창업자·CEO의 장내 매수(Form 4 code P)만 따라갑니다. 매수가 없으면 사지 않습니다.',
    },
    tags: { en: 'Insider buying · Equal weight · Cash when silent', ko: '내부자 매수 · 동일가중 · 신호없으면 현금' },
    caveat: {
      en: 'Insider sales and option grants are ignored — only purchases count. Recent purchases are rare, so this book is often tiny or in cash.',
      ko: '내부자 매도·스톡옵션 부여는 무시하고 매수만 봅니다. 최근 매수가 드물어 북이 작거나 현금인 경우가 많습니다.',
    },
  },
  consensus: {
    style: {
      en: 'Names held by three or more of the tracked gurus at the same time — the crowd of smart money.',
      ko: '추적 구루 셋 이상이 동시에 담은 종목 — 똑똑한 돈의 겹침.',
    },
    tags: { en: 'Overlap · Equal weight · Crowd', ko: '오버랩 · 동일가중 · 컨센서스' },
    caveat: {
      en: 'A name can be in several books for different reasons (hedge, index, legacy). Overlap is not a buy signal by itself.',
      ko: '같은 종목이 서로 다른 이유(헤지·지수·잔여 보유)로 담겼을 수 있습니다. 겹침 자체가 매수 신호는 아닙니다.',
    },
  },
};

export interface GuruProfile {
  id: string;
  name: Bi;
  fund: string;
  category: GuruCategory;
  style: Bi;
  tags: Bi;
  history?: GuruMeta['history'];
  caveat?: Bi;
  cik?: string;
  /** 13F 기준일(없으면 합성 모드). */
  reportDate: string | null;
  filedAt: string | null;
  holdings: GuruHolding[];
  coveragePct: number;
  positionCount: number;
  totalValueUsd: number;
  event13D: GuruEvent13D | null;
  /** 공시가 오래됐는가 — 180일 넘으면 카드에 경고를 띄운다. */
  stale: boolean;
  warnings: string[];
  /** 합성 모드 설명용 — 구성원(구루 id) 또는 내부자 목록. */
  members?: { ticker: string; gurus: string[] }[];
  insiderBook?: { ticker: string; people: string[]; lastDate: string; valueUsd: number }[];
  bt?: { pure?: GuruBtRun; def30?: GuruBtRun };
}

const STALE_DAYS = 180;

function isStale(filedAt: string | null): boolean {
  if (!filedAt) return false;
  const t = Date.parse(filedAt);
  if (!Number.isFinite(t)) return false;
  return Date.now() - t > STALE_DAYS * 24 * 3600 * 1000;
}

function fromSec(raw: GuruRaw): GuruProfile | null {
  const meta = META[raw.id];
  if (!meta) return null;
  return {
    id: raw.id,
    name: { en: raw.en, ko: raw.ko },
    fund: raw.fund,
    category: raw.category,
    style: meta.style,
    tags: meta.tags,
    history: meta.history,
    caveat: meta.caveat,
    cik: raw.cik,
    reportDate: raw.reportDate,
    filedAt: raw.filedAt,
    holdings: raw.holdings,
    coveragePct: raw.coveragePct,
    positionCount: raw.positionCount,
    totalValueUsd: raw.totalValueUsd,
    event13D: raw.event13D,
    stale: isStale(raw.filedAt),
    warnings: raw.warnings,
    bt: GURU_BACKTESTS.books[raw.id],
  };
}

/** SEC 13F 구루 — 데이터에 있는 것만, META 순서대로. */
const SEC_PROFILES: GuruProfile[] = Object.values(GURU_DATA.gurus)
  .map(fromSec)
  .filter((p): p is GuruProfile => !!p && p.holdings.length > 0);

/** 구루 컨센서스 — 3명 이상이 함께 담은 종목 상위 10, 동일가중. */
function buildConsensus(): GuruProfile | null {
  const tally = new Map<string, { n: number; w: number; gurus: string[]; issuer: string }>();
  for (const p of SEC_PROFILES) {
    for (const h of p.holdings) {
      const cur = tally.get(h.ticker) ?? { n: 0, w: 0, gurus: [], issuer: h.issuer };
      cur.n += 1;
      cur.w += h.weightPct;
      cur.gurus.push(p.id);
      tally.set(h.ticker, cur);
    }
  }
  const picks = [...tally.entries()]
    .filter(([, v]) => v.n >= 3)
    .sort((a, b) => b[1].n - a[1].n || b[1].w - a[1].w)
    .slice(0, 10);
  if (!picks.length) return null;
  const weight = 100 / picks.length;
  const bt = GURU_BACKTESTS.books.consensus;
  return {
    id: 'consensus',
    name: { en: 'Guru consensus', ko: '구루 컨센서스' },
    fund: 'Overlap Top 10',
    category: 'CONSENSUS',
    style: SYNTH_META.consensus.style,
    tags: SYNTH_META.consensus.tags,
    caveat: SYNTH_META.consensus.caveat,
    reportDate: mostRecentDate(SEC_PROFILES.map((p) => p.reportDate)),
    filedAt: mostRecentDate(SEC_PROFILES.map((p) => p.filedAt)),
    holdings: picks.map(([ticker, v]) => ({
      ticker,
      issuer: v.issuer,
      weightPct: weight,
      valueUsd: 0,
    })),
    coveragePct: 100,
    positionCount: picks.length,
    totalValueUsd: 0,
    event13D: null,
    stale: false,
    warnings: [],
    members: picks.map(([ticker, v]) => ({ ticker, gurus: v.gurus })),
    bt,
  };
}

/** 내부자 Form 4 — 최근 장내 매수 종목 동일가중. 매수가 없으면 북이 비고 방어 자산으로 대기한다. */
function buildInsider(): GuruProfile {
  const book = [...GURU_DATA.insiders.book];
  const weight = book.length ? 100 / book.length : 0;
  return {
    id: 'insider',
    name: { en: 'Insider buys (Form 4)', ko: '내부자 매수 (Form 4)' },
    fund: 'Founders & CEOs',
    category: 'INSIDER',
    style: SYNTH_META.insider.style,
    tags: SYNTH_META.insider.tags,
    caveat: SYNTH_META.insider.caveat,
    reportDate: mostRecentDate(book.map((b) => b.lastDate)),
    filedAt: mostRecentDate(book.map((b) => b.lastDate)),
    holdings: book.map((b) => ({ ticker: b.ticker, issuer: b.ticker, weightPct: weight, valueUsd: b.valueUsd })),
    coveragePct: 100,
    positionCount: book.length,
    totalValueUsd: book.reduce((s, b) => s + b.valueUsd, 0),
    event13D: null,
    stale: isStale(mostRecentDate(book.map((b) => b.lastDate))),
    warnings: [],
    insiderBook: book.map((b) => ({ ticker: b.ticker, people: b.people, lastDate: b.lastDate, valueUsd: b.valueUsd })),
  };
}

function mostRecentDate(dates: (string | null)[]): string | null {
  const valid = dates.filter((d): d is string => !!d && Number.isFinite(Date.parse(d)));
  if (!valid.length) return null;
  return valid.reduce((a, b) => (Date.parse(a) >= Date.parse(b) ? a : b));
}

const CONSENSUS = buildConsensus();
const INSIDER = buildInsider();

/** 화면·엔진이 쓰는 전체 목록 — 카테고리 순서(가치 → 매크로 → 퀀트 → 행동주의 → 성장 → 내부자 → 컨센서스). */
export const GURU_PROFILES: GuruProfile[] = (() => {
  const order: GuruCategory[] = ['VALUE', 'MACRO', 'QUANT', 'ACTIVIST', 'GROWTH', 'INSIDER', 'CONSENSUS'];
  const all = [...SEC_PROFILES, INSIDER, ...(CONSENSUS ? [CONSENSUS] : [])];
  return all.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
})();

export const GURU_IDS = GURU_PROFILES.map((p) => p.id);
export const DEFAULT_GURU_ID = 'buffett';

export function guruById(id: string): GuruProfile {
  return GURU_PROFILES.find((p) => p.id === id) ?? GURU_PROFILES[0];
}

/** 방어 슬리브 비중 선택지(%) — 순수 추종 / 20% / 30% 대기. */
export const GURU_DEFENSE_CHOICES = [0, 20, 30] as const;
export type GuruDefensePct = (typeof GURU_DEFENSE_CHOICES)[number];
export const DEFAULT_GURU_DEFENSE: GuruDefensePct = 30;
/** 방어 슬리브 안 배분 — 단기채 80% + 금 20%. */
export const GURU_DEFENSE_INNER = { SGOV: 80, GLD: 20 } as const;

export interface GuruTarget {
  ticker: string;
  track: 'GURU_CLONE' | 'GURU_DEFENSE';
  /** 총자산 대비 목표 비중(0.0875 = 8.75%). */
  weight: number;
}

/**
 * 목표 비중 — 상위 종목을 100%로 재정규화한 뒤 (1 - 방어%)를 나눠 담고,
 * 방어 슬리브는 단기채·금으로 채운다. 합은 1.0(테스트가 확인한다).
 */
export function guruTargets(profile: GuruProfile, defensePct: number): GuruTarget[] {
  const held = profile.holdings.filter((h) => h.weightPct > 0);
  const tot = held.reduce((s, h) => s + h.weightPct, 0);
  const def = Math.max(0, Math.min(100, defensePct)) / 100;
  const out: GuruTarget[] = [];
  // 종목이 없으면(내부자 매수 신호가 없는 구간 등) 방어 슬리브만 남는다 — 현금 대기.
  if (held.length && tot > 0) {
    const merged = new Map<string, number>();
    for (const h of held) merged.set(h.ticker, (merged.get(h.ticker) ?? 0) + h.weightPct);
    for (const [ticker, w] of merged) {
      out.push({ ticker, track: 'GURU_CLONE', weight: (w / tot) * (1 - def) });
    }
  }
  if (def > 0) {
    for (const [ticker, inner] of Object.entries(GURU_DEFENSE_INNER)) {
      out.push({ ticker, track: 'GURU_DEFENSE', weight: def * (inner / 100) });
    }
  }
  return out;
}

export function guruTargetWeightSum(profile: GuruProfile, defensePct: number): number {
  return guruTargets(profile, defensePct).reduce((s, t) => s + t.weight, 0);
}

/** 앱이 시세를 받아야 하는 티커 — 종목 + 대기(SGOV·GLD). */
export function guruTickers(profile: GuruProfile, defensePct: number): string[] {
  return [...new Set(guruTargets(profile, defensePct).map((t) => t.ticker))];
}

/** 여러 구루의 티커 합집합 — 라이브러리 비교·검색용. */
export const ALL_GURU_TICKERS: string[] = [...new Set(GURU_PROFILES.flatMap((p) => p.holdings.map((h) => h.ticker)))].sort();

/** 클론 종목의 자산 분류 — 시세 폴백·모의 매수에 쓴다(GLD만 금). */
export function guruAssetClassOf(ticker: string): AssetClass {
  if (ticker === 'GLD') return 'GOLD';
  return 'EQUITY';
}

/** 섹터 — 앱 유니버스에 있는 종목이면 그 섹터, 아니면 GENERAL. */
export function guruSectorOf(ticker: string): string {
  return BY_TICKER[ticker]?.sector ?? 'GENERAL';
}

/** 검색 — 이름·펀드·티커·태그. 대소문자 무시. */
export function searchGurus(query: string, category: GuruCategory | 'ALL'): GuruProfile[] {
  const q = query.trim().toLowerCase();
  return GURU_PROFILES.filter((p) => {
    if (category !== 'ALL' && p.category !== category) return false;
    if (!q) return true;
    const hay = [
      p.name.en, p.name.ko, p.fund, p.id,
      p.tags.en, p.tags.ko,
      ...p.holdings.map((h) => h.ticker),
      ...p.holdings.map((h) => h.issuer),
    ].join(' ').toLowerCase();
    return hay.includes(q);
  });
}

/** 비교표용 — 두 구루의 겹치는 종목. */
export function overlapTickers(a: GuruProfile, b: GuruProfile): string[] {
  const set = new Set(a.holdings.map((h) => h.ticker));
  return b.holdings.map((h) => h.ticker).filter((t) => set.has(t));
}
