/**
 * ApexQuant 앱 상태 — 2026-12-17 '구루 전략 라이브러리 전용' 개편.
 *
 * 앱에는 전략이 하나다: 고른 구루의 최신 공시 북을 **투자 비중(%)** 만큼 따라간다.
 *   · 나머지 자금은 SGOV·GLD 같은 상품을 사지 않고 순수 현금(USD)으로 둔다.
 *   · 비중을 낮추면 다음 스캔에서 초과분을 팔아 현금을 만들고, 높이면 현금으로 더 산다.
 *   · 트리플 엔진·13F 클론·방어 슬리브는 코드에서 제거됐다.
 *
 * · 모의 계좌(book)는 AsyncStorage 에, 증권사 API 키는 SecureStore 에 둔다.
 * · 스캔은 저장된 계좌를 복제한 계획(planGuruClone)으로 시그널만 만들고,
 *   '집행'할 때 실제 모의 계좌에 반영한다(자동 집행을 켜면 스캔 즉시 반영).
 * · 보유·설정·시그널은 기기를 떠나지 않는다.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  MIN_ORDER_USD,
  applyPaperBuy,
  isDriftOrder,
  mergeDuplicatePositions,
  portfolioValue,
  prunePositions,
  round2,
  type Position,
  type Track,
} from './engine/portfolio';
import { translate, I18nProvider, type Lang } from './i18n';
import {
  AlpacaByoAdapter,
  KisByoAdapter,
  type BrokerAdapter,
  type AlpacaAccount,
  type KisAccount,
  type KisPosition,
  type OrderIntent,
  type OrderResult,
} from './lib/broker';
import { EMPTY_KEYS, clearKeys, loadKeys, saveKey, type BrokerKeys } from './lib/keys';
import { loadMarket, type MarketData } from './lib/quotes';
import { fmtMoney, setKrwRate } from './lib/format';
import { DEFAULT_USD_KRW } from './lib/fx';
import { dispatchPatch, orderDispatchNeedsPro, type OrderDispatchMode } from './lib/dispatch';
import { isExecutionMode, type ExecutionMode } from './lib/execution';
import {
  DEFAULT_GURU_ALLOCATION,
  DEFAULT_GURU_ID,
  GURU_IDS,
  clampGuruAllocation,
  guruById,
  guruTargets,
  guruTickers,
  normalizeGuruId,
  type GuruProfile,
} from './data/gurus';
import { planGuruSwitch, type GuruSwitchPlan } from './lib/guruSwitch';
import {
  applyGuruSignal,
  guruNav,
  planGuruClone,
  type GuruQuoteView,
  type GuruSignal,
} from './engine/guruClone';
import {
  DEFAULT_RISK,
  activeCooldowns,
  clampRiskSettings,
  dayKey,
  isBuyEvent,
  mddPctOf,
  regimeOf,
  riskStatus,
  signalKey,
  stopLossPctOf,
  type RegimeInfo,
  type RiskSettings,
  type RiskStatus,
} from './lib/strategy';
import {
  advanceQueue,
  enqueueOrder,
  isQueued,
  makePendingOrder,
  queueHead,
  queueSummary,
  removeFromQueue,
  type PendingOrder,
} from './lib/orderQueue';
import { buildAutoTradeConfig, autoTradeConfigJson, type AutoTradeConfig } from './lib/autoTradeConfig';

const STORAGE_KEY = 'apexquant.state.v2';

/** 검수용 고정 시세 모드 — 웹 스크린샷 때 Yahoo 자동 호출을 멈춘다. */
const QA_OFFLINE = typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_QA_OFFLINE === '1';
/** 검수용 — 확인 시트(주문 큐)를 화면에 띄우기 위한 고정 큐. 배포 빌드에서는 꺼져 있다. */
const QA_QUEUE = typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_QA_QUEUE === '1';

export type Tab = 'home' | 'engine' | 'broker' | 'settings';
export type ProReason = 'general' | 'broker' | 'signals';

/** 구루 전환 확인 창의 계획 — 계산은 `src/lib/guruSwitch.ts`(순수 함수, 단위 테스트). */
export type { GuruSwitchPlan, GuruSwitchSell } from './lib/guruSwitch';

export interface StrategyTuning {
  /** 따라가는 구루 id (src/data/gurus.ts). */
  guruId: string;
  /** 내 전체 자금 중 이 전략에 넣는 비율(%) — 나머지는 순수 현금. */
  guruAllocationPct: number;
  executionMode: ExecutionMode;
  /** 리스크 가드 — 개별 손절선과 계좌 MDD 서킷브레이커(2026-12-17). */
  risk: RiskSettings;
}

export interface NavPoint {
  t: number;
  v: number;
}

/**
 * 시그널 한 건을 어디로 보낼지 — `planDispatch` 의 결정.
 *  · confirm: 실계좌(LIVE)라 확인 시트를 거친다(모의 계좌는 아직 그대로).
 *  · paper  : 모의 계좌에 바로 반영. `intent` 가 있으면 증권사(모의)로도 보낸다.
 *  · blocked: Pro 게이트에 걸렸다(아무것도 하지 않음).
 */
type DispatchPlan =
  | { kind: 'blocked' }
  | { kind: 'confirm'; intent: OrderIntent }
  | { kind: 'paper'; adapter: BrokerAdapter | null; intent: OrderIntent | null; toast?: string };

export interface TradeRecord {
  id: string;
  at: number;
  side: 'BUY' | 'SELL';
  ticker: string;
  track: string;
  amount: number;
  price: number;
  action: string;
}

export interface Book {
  cash: number;
  startCash: number;
  positions: Position[];
  hwm: number;
  createdAt: number;
  navHistory: NavPoint[];
  trades: TradeRecord[];
  /** 손절로 판 종목 — 쿨다운(30일) 동안 다시 사지 않는다. ticker → {at, price}. */
  stoppedOut?: Record<string, { at: number; price?: number }>;
}

export interface SignalItem {
  id: string;
  key: string;
  at: number;
  day: string;
  track: string;
  ticker: string;
  action: string;
  amount?: number;
  price?: number;
  shares?: number;
  reasonCode?: string;
  reasonParams?: Record<string, number | string>;
  assetClass?: string;
  sector?: string;
  status: 'pending' | 'executed' | 'dismissed';
}

export interface ScanInfo {
  at: number;
  regime: RegimeInfo;
  vix: number;
  offline: boolean;
  nav: number;
  /** 스캔에 쓴 구루와 투자 비중 — 화면이 '이 설정으로 돌았다'를 보여 준다. */
  guruId: string;
  allocationPct: number;
  /** 이번 계획 뒤의 주식·현금 비중(%). */
  plannedStockPct: number;
  plannedCashPct: number;
  /** 이번 스캔의 리스크 가드 결과 — 화면 고지용(2026-12-17). */
  risk?: {
    stopLossPct: number | null;
    mddLimitPct: number | null;
    drawdownPct: number;
    breached: boolean;
    stopLoss: { ticker: string; pnlPct: number }[];
    blockedBuys: number;
    cooldowns: string[];
  };
}

export interface BrokerState {
  alpacaMode: 'paper' | 'live';
  kisMode: 'virtual' | 'real';
  alpacaStatus: 'connected' | 'error' | null;
  kisStatus: 'connected' | 'error' | null;
  alpaca: AlpacaAccount | null;
  kis: KisAccount | null;
  alpacaPositions: number;
  kisPositions: number;
  kisPositionsList: KisPosition[];
  kisUsCount: number;
  kisKrCount: number;
  kisWarnings: string[];
  mirror: boolean;
  autoSync: boolean;
  lastError: string | null;
}

export interface Persisted {
  onboarded: boolean;
  riskAccepted: boolean;
  lang: Lang;
  currency: 'USD' | 'KRW';
  pro: boolean;
  autoExecute: boolean;
  tuning: StrategyTuning;
  book: Book;
  signals: SignalItem[];
  scan: ScanInfo | null;
  broker: BrokerState;
}

const defaultTuning: StrategyTuning = {
  guruId: DEFAULT_GURU_ID,
  guruAllocationPct: DEFAULT_GURU_ALLOCATION,
  executionMode: 'SIGNAL_ONLY',
  risk: { ...DEFAULT_RISK, stopLoss: { ...DEFAULT_RISK.stopLoss }, mdd: { ...DEFAULT_RISK.mdd } },
};

/** 저장값 검증 — 옛 저장본(전략 모드·방어 슬리브·규칙값)은 구루 전용 값으로 접는다. */
function sanitizeTuning(raw: Partial<StrategyTuning> | Record<string, unknown> | undefined): StrategyTuning {
  const base = { ...defaultTuning };
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  return {
    guruId:
      typeof r.guruId === 'string' && GURU_IDS.includes(normalizeGuruId(r.guruId))
        ? normalizeGuruId(r.guruId)
        : base.guruId,
    // 옛 '방어 슬리브 비중'은 무시하고 100%(순수 추종)에서 시작한다.
    guruAllocationPct: clampGuruAllocation(r.guruAllocationPct ?? base.guruAllocationPct),
    executionMode: isExecutionMode(r.executionMode) ? r.executionMode : base.executionMode,
    risk: clampRiskSettings(r.risk),
  };
}

export function defaultState(): Persisted {
  return {
    onboarded: false,
    riskAccepted: false,
    lang: 'en',
    currency: 'USD',
    pro: false,
    autoExecute: false,
    tuning: { ...defaultTuning },
    book: {
      cash: 100_000,
      startCash: 100_000,
      positions: [],
      hwm: 100_000,
      createdAt: Date.now(),
      navHistory: [{ t: Date.now(), v: 100_000 }],
      trades: [],
      stoppedOut: {},
    },
    signals: [],
    scan: null,
    broker: {
      alpacaMode: 'paper',
      kisMode: 'virtual',
      alpacaStatus: null,
      kisStatus: null,
      alpaca: null,
      kis: null,
      alpacaPositions: 0,
      kisPositions: 0,
      kisPositionsList: [],
      kisUsCount: 0,
      kisKrCount: 0,
      kisWarnings: [],
      mirror: false,
      autoSync: false,
      lastError: null,
    },
  };
}

function sanitize(raw: Partial<Persisted> | null): Persisted {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;
  const book = raw.book ?? base.book;
  return {
    ...base,
    ...raw,
    lang: raw.lang === 'ko' ? 'ko' : 'en',
    currency: raw.currency === 'KRW' ? 'KRW' : 'USD',
    tuning: sanitizeTuning(raw.tuning as unknown as Record<string, unknown>),
    autoExecute:
      typeof raw.autoExecute === 'boolean'
        ? raw.autoExecute
        : sanitizeTuning(raw.tuning as unknown as Record<string, unknown>).executionMode === 'PAPER_AUTO',
    book: {
      ...base.book,
      ...book,
      cash: Number.isFinite(book.cash) ? Number(book.cash) : base.book.cash,
      startCash: Number.isFinite(book.startCash) ? Number(book.startCash) : base.book.startCash,
      hwm: Number.isFinite(book.hwm) ? Number(book.hwm) : base.book.hwm,
      positions: Array.isArray(book.positions)
        ? prunePositions(
            mergeDuplicatePositions(
              book.positions.map((p, i) => ({
                id: p.id ?? `pos_loaded_${i}`,
                // 옛 모드(트리플·13F) 포지션은 구루 트랙으로 옮긴다 — 다음 스캔에서
                // 그 구루의 북에 없으면 매도돼 현금이 되고, 있으면 그 비중으로 다시 맞춘다.
                track: 'GURU_CLONE' as Track,
                ticker: p.ticker,
                assetClass: p.assetClass,
                sector: p.sector ?? 'GENERAL',
                shares: Number(p.shares) || 0,
                entryPrice: Number(p.entryPrice) || 0,
                stopLow: Number(p.stopLow) || 0,
                trancheStep: Number(p.trancheStep) || 1,
                openedAt: typeof p.openedAt === 'string' ? p.openedAt : undefined,
              })),
            ),
          )
        : [],
      navHistory: Array.isArray(book.navHistory) && book.navHistory.length ? book.navHistory.slice(-200) : base.book.navHistory,
      trades: Array.isArray(book.trades) ? book.trades.slice(-200) : [],
      // 손절 쿨다운 — 옛 저장본에는 없다(없으면 빈 목록).
      stoppedOut:
        book.stoppedOut && typeof book.stoppedOut === 'object'
          ? Object.fromEntries(
              Object.entries(book.stoppedOut).filter(
                ([, v]) => v && Number.isFinite(Number((v as { at?: number }).at)),
              ),
            )
          : {},
    },
    signals: Array.isArray(raw.signals) ? raw.signals.slice(0, 80) : [],
    broker: { ...base.broker, ...(raw.broker ?? {}) },
  };
}

interface StoreValue {
  state: Persisted;
  loaded: boolean;
  market: MarketData | null;
  marketLoading: boolean;
  marketProgress: { done: number; total: number } | null;
  scanning: boolean;
  scanError: string | null;
  keys: BrokerKeys;
  keysError: string | null;
  proModal: ProReason | null;
  toast: string | null;
  /** 실계좌 주문 큐 — 확인이 필요한 주문이 순서대로 쌓인다(맨 앞이 지금 확인할 1건). */
  pendingOrders: PendingOrder[];
  /** 지금 확인할 주문(큐 맨 앞). 없으면 null. */
  pendingOrder: PendingOrder | null;
  /** 구루 전환 확인 대기 — 매도 대상이 있을 때만 채워진다. */
  pendingGuruSwitch: GuruSwitchPlan | null;
  usdKrw: number;
  openPro: (reason?: ProReason) => void;
  closePro: () => void;
  setToast: (t: string | null) => void;
  setLang: (lang: Lang) => void;
  setCurrency: (c: 'USD' | 'KRW') => void;
  acceptRisk: () => void;
  replayOnboarding: () => void;
  setPro: (v: boolean) => void;
  /** 따라갈 구루 선택 — 다음 스캔에서 모의 계좌가 그 북으로 재조정된다. */
  setGuru: (id: string) => void;
  /**
   * 구루 '따라가기' — 기존 보유 중 새 구루에 없는 종목이 있으면 확인 창(매도 동의)을 띄우고,
   * 없으면 바로 전환한 뒤 한 번 스캔한다.
   */
  requestGuru: (id: string) => void;
  /** 확인 창에서 매도 동의 후 전환 — 즉시 스캔·집행해 보유를 새 북으로 바꾼다. */
  confirmGuruSwitch: () => Promise<void>;
  /** 확인 창 닫기 — 구루는 바꾸지 않는다. */
  cancelGuruSwitch: () => void;
  /** 투자 비중(%) — 내 자금 중 이 전략에 넣는 비율. */
  setAllocation: (pct: number) => void;
  guru: GuruProfile;
  guruId: string;
  allocationPct: number;
  setExecutionMode: (mode: ExecutionMode) => void;
  setAutoExecute: (v: boolean) => void;
  detailTicker: string | null;
  openDetail: (ticker: string) => void;
  closeDetail: () => void;
  scan: (force?: boolean, opts?: { execute?: boolean }) => Promise<number>;
  refreshQuotes: () => Promise<void>;
  executeSignal: (id: string) => Promise<void>;
  executeAll: () => Promise<void>;
  dismissSignal: (id: string) => void;
  resetBook: () => void;
  saveBrokerField: (field: keyof BrokerKeys, value: string) => void;
  setBrokerMode: (which: 'alpaca' | 'kis', mode: string) => void;
  connectAlpaca: () => Promise<void>;
  connectKis: () => Promise<void>;
  clearBroker: () => Promise<void>;
  setMirror: (v: boolean) => void;
  setAutoSync: (v: boolean) => void;
  setOrderDispatch: (mode: OrderDispatchMode) => void;
  /** 확인 시트 — 맨 앞 주문을 보낸다(성공하면 모의 계좌에 반영하고 다음 주문으로). */
  confirmPendingOrder: () => Promise<void>;
  /** 확인 시트 — 이 주문을 건너뛴다(모의 계좌·증권사 모두 건드리지 않는다). */
  skipPendingOrder: () => void;
  /** 남은 주문을 모두 보낸다(실패한 건만 남긴다). */
  confirmAllPendingOrders: () => Promise<void>;
  /** 확인 시트 닫기 — 남은 주문은 보내지 않고 큐를 비운다(시그널은 남는다). */
  cancelPendingOrders: () => void;
  /** 리스크 가드 설정 변경(손절선·MDD 한도). */
  setRisk: (next: RiskSettings) => void;
  risk: RiskSettings;
  /** 지금 계좌의 낙폭·서킷브레이커 상태. */
  riskStatus: RiskStatus;
  /** 무인 엔진(auto-trade.config.json)에 붙여 넣을설정 — 화면이 JSON 으로 보여 준다. */
  autoTradeConfig: AutoTradeConfig;
  autoTradeConfigJson: string;
  // derived
  nav: number;
  prices: Record<string, number>;
  todayPnl: number;
  totalReturnPct: number;
  /** 주식 평가액·현금·목표 비중 — 홈 배분 카드용. */
  stockValue: number;
  stockPct: number;
  cashPct: number;
  targetStockPct: number;
  /** 목표대로 맞췄을 때 들어갈 금액(USD) — 투자 비중 선택 카드용. */
  targetInvestUsd: number;
  regime: RegimeInfo;
  pendingSignals: SignalItem[];
  positionRows: { position: Position; price: number; value: number; pnlPct: number }[];
}

const Ctx = createContext<StoreValue | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<Persisted>(defaultState);
  const stateRef = useRef<Persisted>(state);
  const [loaded, setLoaded] = useState(false);
  const [market, setMarket] = useState<MarketData | null>(null);
  /** 비동기 작업(scan·executeSignal)이 60초 자동 갱신 뒤에도 같은 시세를 보도록 최신값을 들고 있다. */
  const marketRef = useRef<MarketData | null>(null);
  const [marketLoading, setMarketLoading] = useState(false);
  const [marketProgress, setMarketProgress] = useState<{ done: number; total: number } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [keys, setKeys] = useState<BrokerKeys>({ ...EMPTY_KEYS });
  const [keysError, setKeysError] = useState<string | null>(null);
  const [proModal, setProModal] = useState<ProReason | null>(null);
  const [toast, setToastState] = useState<string | null>(null);
  const [pendingOrders, setPendingOrdersState] = useState<PendingOrder[]>([]);
  /** 비동기 확인(confirm)·자동 집행이 같은 큐를 보도록 ref 로도 들고 있다. */
  const pendingOrdersRef = useRef<PendingOrder[]>([]);
  const setPendingOrders = useCallback((next: PendingOrder[] | ((prev: PendingOrder[]) => PendingOrder[])) => {
    const value = typeof next === 'function' ? next(pendingOrdersRef.current) : next;
    pendingOrdersRef.current = value;
    setPendingOrdersState(value);
  }, []);
  const [pendingGuruSwitch, setPendingGuruSwitch] = useState<GuruSwitchPlan | null>(null);
  const [detailTicker, setDetailTicker] = useState<string | null>(null);
  const quoteBusy = useRef(false);
  /** 스캔 중복 실행 방지 — state(scanning)는 비동기라 확인 창에서 쓰기 어렵다. */
  const scanBusy = useRef(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const update = useCallback((fn: (prev: Persisted) => Persisted) => {
    const next = fn(stateRef.current);
    stateRef.current = next;
    setState(next);
  }, []);

  /** 시세를 바꾸는 유일한 통로 — state 와 ref 를 같은 순간에 맞춘다. */
  const applyMarket = useCallback((m: MarketData) => {
    marketRef.current = m;
    setMarket(m);
  }, []);

  const setToast = useCallback((msg: string | null) => {
    setToastState(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    if (msg) toastTimer.current = setTimeout(() => setToastState(null), 2600);
  }, []);

  // 저장된 상태 + 키 불러오기
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        // v2 로 옮기기 전 저장본(v1)도 읽어 구루 전용으로 접는다.
        const raw = (await AsyncStorage.getItem(STORAGE_KEY)) ?? (await AsyncStorage.getItem('apexquant.state.v1'));
        if (alive && raw) {
          const parsed = JSON.parse(raw) as Partial<Persisted>;
          const next = sanitize(parsed);
          stateRef.current = next;
          setState(next);
        }
      } catch {
        // 손상된 저장값은 기본값으로
      }
      try {
        const k = await loadKeys();
        if (alive) setKeys(k);
      } catch {
        // 키를 못 읽어도 앱은 뜬다
      }
      if (alive) setLoaded(true);
    })();
    return () => {
      alive = false;
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  // 상태 저장(디바운스 없이 — 값이 작다)
  useEffect(() => {
    if (!loaded) return;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch(() => undefined);
  }, [state, loaded]);

  // 검수용 고정 큐 — 실계좌 주문 확인 시트를 웹 스크린샷으로 검증할 때만 쓴다.
  useEffect(() => {
    if (!QA_QUEUE || !loaded) return;
    if (pendingOrdersRef.current.length) return;
    const now = Date.now();
    const demoTickers = ['AAPL', 'MSFT', 'NVDA', 'KO', 'JPM', 'XOM', 'PG', 'V', 'LLY', 'COST', 'TSM', 'AVGO', 'JNJ', 'CVX'];
    setPendingOrders(
      demoTickers.map((ticker, i) =>
        makePendingOrder({
          intent: {
            broker: 'ALPACA_LIVE',
            ticker,
            side: i === 0 ? 'SELL' : 'BUY',
            notionalAmount: i === 0 ? 4_820.55 : 1_200 + i * 180,
            track: 'GURU_CLONE',
            reason: i === 0 ? 'SELL_GURU_CLONE' : 'BUY_GURU_CLONE',
          },
          signalId: `qa_sig_${i}`,
          price: 100 + i,
          now: now + i,
        }),
      ),
    );
  }, [loaded, setPendingOrders]);

  // 첫 시세 로드
  useEffect(() => {
    if (!loaded || market) return;
    setMarketLoading(true);
    loadMarket(symbolsForTuning(stateRef.current.tuning, stateRef.current.book.positions), {
      onProgress: (done, total) => setMarketProgress({ done, total }),
    })
      .then((m) => {
        applyMarket(m);
        setKrwRate(m.usdKrw);
      })
      .catch(() => undefined)
      .finally(() => setMarketLoading(false));
  }, [applyMarket, loaded, market]);
  const openPro = useCallback((reason: ProReason = 'general') => setProModal(reason), []);
  const closePro = useCallback(() => setProModal(null), []);

  const setLang = useCallback((lang: Lang) => update((p) => ({ ...p, lang })), [update]);
  const setCurrency = useCallback((currency: 'USD' | 'KRW') => update((p) => ({ ...p, currency })), [update]);
  const acceptRisk = useCallback(() => update((p) => ({ ...p, riskAccepted: true, onboarded: true })), [update]);
  const replayOnboarding = useCallback(() => update((p) => ({ ...p, onboarded: false })), [update]);
  const setPro = useCallback((pro: boolean) => update((p) => ({ ...p, pro })), [update]);

  const setGuru = useCallback(
    (id: string) =>
      update((p) => ({
        ...p,
        tuning: { ...p.tuning, guruId: GURU_IDS.includes(normalizeGuruId(id)) ? normalizeGuruId(id) : DEFAULT_GURU_ID },
        scan: null,
      })),
    [update],
  );
  const setAllocation = useCallback(
    (pct: number) =>
      update((p) => ({
        ...p,
        tuning: { ...p.tuning, guruAllocationPct: clampGuruAllocation(pct) },
        scan: null,
      })),
    [update],
  );
  const setExecutionMode = useCallback(
    (executionMode: ExecutionMode) =>
      update((p) => ({
        ...p,
        tuning: { ...p.tuning, executionMode },
        // 실행 모드와 기존 자동 집행 토글은 같은 뜻을 가리킨다.
        autoExecute: executionMode === 'PAPER_AUTO',
      })),
    [update],
  );
  const setAutoExecute = useCallback(
    (autoExecute: boolean) =>
      update((p) => ({
        ...p,
        autoExecute,
        tuning: { ...p.tuning, executionMode: autoExecute ? 'PAPER_AUTO' : 'SIGNAL_ONLY' },
      })),
    [update],
  );

  const refreshQuotes = useCallback(async () => {
    setMarketLoading(true);
    try {
      const m = await loadMarket(symbolsForTuning(stateRef.current.tuning, stateRef.current.book.positions), {
        force: true,
        onProgress: (done, total) => setMarketProgress({ done, total }),
      });
      applyMarket(m);
      setKrwRate(m.usdKrw);
    } catch {
      setToast('error.network');
    } finally {
      setMarketLoading(false);
      setMarketProgress(null);
    }
  }, [applyMarket, setToast]);

  /**
   * 포그라운드 자동 시세 갱신.
   * · full: 구루 북 전체 + 지수
   * · 아니면: 보유·지수만(60초 주기)
   */
  const autoRefresh = useCallback(async (full = false) => {
    if (QA_OFFLINE || quoteBusy.current) return;
    quoteBusy.current = true;
    try {
      const cur = stateRef.current;
      const held = cur.book.positions.map((p) => p.ticker);
      const m = await loadMarket(
        full
          ? symbolsForTuning(cur.tuning, cur.book.positions)
          : [...new Set([...held, ...guruTickers(guruById(cur.tuning.guruId), cur.tuning.guruAllocationPct).slice(0, 12)])],
        { force: true, light: !full },
      );
      setKrwRate(m.usdKrw);
      const prev = marketRef.current;
      applyMarket(
        prev
          ? {
              ...prev,
              quotes: { ...prev.quotes, ...m.quotes },
              spx: m.spx,
              vix: m.vix,
              usdKrw: m.usdKrw,
              offline: m.offline,
              fetchedAt: m.fetchedAt,
            }
          : m,
      );
    } catch {
      // 실패는 조용히 넘기고 다음 주기에 다시 시도한다(마지막 시세를 유지).
    } finally {
      quoteBusy.current = false;
    }
  }, [applyMarket]);

  // 앱이 앞에 있을 때만: 시작·복귀 시 전체, 그 뒤 60초마다 보유·지수.
  useEffect(() => {
    if (!loaded || QA_OFFLINE) return;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void autoRefresh(true);
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void autoRefresh(false);
    }, 60_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [loaded, autoRefresh]);

  const openDetail = useCallback((ticker: string) => setDetailTicker(ticker.toUpperCase()), []);
  const closeDetail = useCallback(() => setDetailTicker(null), []);

  /** 보유 종목의 실계좌 어댑터 — 국내 6자리는 KIS, 미국 티커는 연결된 쪽(Alpaca 우선). */
  const adapterFor = useCallback(
    (ticker: string): BrokerAdapter | null => {
      const b = stateRef.current.broker;
      if (/^\d{6}$/.test(ticker)) {
        if (b.kisStatus === 'connected' && keys.kisAppKey && keys.kisAppSecret) {
          return new KisByoAdapter(b.kisMode, keys.kisAppKey, keys.kisAppSecret, keys.kisAccountNo, keys.kisProductCode || '01');
        }
        return null;
      }
      if (b.alpacaStatus === 'connected' && keys.alpacaKeyId && keys.alpacaSecret) {
        return new AlpacaByoAdapter(b.alpacaMode, keys.alpacaKeyId, keys.alpacaSecret);
      }
      if (b.kisStatus === 'connected' && keys.kisAppKey && keys.kisAppSecret) {
        return new KisByoAdapter(b.kisMode, keys.kisAppKey, keys.kisAppSecret, keys.kisAccountNo, keys.kisProductCode || '01');
      }
      return null;
    },
    [keys],
  );

  /**
   * 이 시그널을 증권사로 보낼 방법을 정한다.
   *
   * · `confirm` — 실계좌(LIVE)는 **언제나** 사람이 확인한다(자동 전송 모드에서도).
   *   이 경우 모의 계좌는 아직 건드리지 않는다. 확인 후 전송이 성공해야 반영한다.
   * · `paper`   — 모의 계좌에 바로 반영하고, 필요하면 `intent` 로 종이 주문을 보낸다.
   * · `blocked` — Pro 게이트(모달을 열었다). 아무것도 하지 않는다.
   */
  const planDispatch = useCallback(
    (signal: SignalItem, notional: number): DispatchPlan => {
      const cur = stateRef.current;
      if (!cur.broker.mirror) return { kind: 'paper', adapter: null, intent: null };
      if (!cur.pro) {
        setProModal('broker');
        return { kind: 'blocked' };
      }
      // 미세 변동 가드 — $50 미만이거나 계좌의 2% 미만인 매수는 수수료가 더 커서 보내지 않는다.
      const navUsd = portfolioValue(cur.book.cash, cur.book.positions, pricesOf(marketRef.current));
      const tooSmall = !(notional >= MIN_ORDER_USD) || (isBuyEvent(signal) && isDriftOrder(notional, navUsd));
      if (tooSmall) return { kind: 'paper', adapter: null, intent: null, toast: 'broker.microSkipped' };
      const adapter = adapterFor(signal.ticker);
      if (!adapter) return { kind: 'paper', adapter: null, intent: null };
      const intent: OrderIntent = {
        broker: adapter.broker,
        ticker: signal.ticker,
        side: isBuyEvent(signal) ? 'BUY' : 'SELL',
        notionalAmount: round2(notional),
        track: signal.track,
        reason: signal.action,
      };
      if (adapter.broker === 'ALPACA_LIVE' || adapter.broker === 'KIS_LIVE') return { kind: 'confirm', intent };
      return { kind: 'paper', adapter, intent };
    },
    [adapterFor],
  );

  /**
   * 구루 스캔 — 고른 구루의 목표 비중(투자 비중 반영)과 지금 계좌를 비교해
   * 청산 → 손절 → 매도 → 매수 순서의 시그널을 만든다. 자동 집행이 켜져 있으면 즉시 반영한다.
   *
   * 리스크 가드(2026-12-17) — 손절선을 밑돈 종목은 GURU_STOP_LOSS 로 팔고 30일 쿨다운에 넣으며,
   * 계좌 낙폭이 MDD 한도를 넘으면 신규 매수를 만들지 않는다(매도·손절은 계속).
   *
   * opts.execute — 사용자가 구루 전환 확인 창에서 매도·전환에 **직접 동의**한 경우.
   *   자동 집행 설정과 상관없이 즉시 집행하고, 같은 날 이미 낸 시그널 중복 제한을 건너뛰며
   *   이전 구루의 대기 시그널은 모두 닫는다(나중에 눌러 옛 북을 다시 사는 일이 없게).
   * 반환값: 이번 스캔에서 집행한 시그널 건수(확인 대기에 쌓인 주문은 제외).
   */
  const scan = useCallback(
    async (force = false, opts?: { execute?: boolean }) => {
      if (scanBusy.current) return 0;
      scanBusy.current = true;
      setScanning(true);
      setScanError(null);
      let executedCount = 0;
      try {
        const current = marketRef.current;
        const m =
          force || !current
            ? await loadMarket(symbolsForTuning(stateRef.current.tuning, stateRef.current.book.positions), {
                force,
                onProgress: (done, total) => setMarketProgress({ done, total }),
              })
            : current;
        applyMarket(m);
        setKrwRate(m.usdKrw);

        const prev = stateRef.current;
        const now = new Date();
        const today = dayKey(now.getTime());
        const priceMap = pricesOf(m);
        const quotes: Record<string, GuruQuoteView | undefined> = {};
        for (const [ticker, q] of Object.entries(m.quotes)) {
          if (q && q.price > 0) quotes[ticker] = { price: q.price };
        }
        const profile = guruById(prev.tuning.guruId);

        // 리스크 가드 상태 — 손절선·MDD 서킷브레이커·손절 쿨다운
        const navPre = portfolioValue(prev.book.cash, prev.book.positions, priceMap);
        const rs = riskStatus(navPre, prev.book.hwm, prev.tuning.risk);
        const cooldowns = activeCooldowns(prev.book.stoppedOut, now.getTime());

        const plan = planGuruClone({
          cash: prev.book.cash,
          positions: prev.book.positions,
          quotes,
          targets: guruTargets(profile, prev.tuning.guruAllocationPct),
          allocationRatio: prev.tuning.guruAllocationPct / 100,
          now,
          risk: {
            stopLossPct: stopLossPctOf(prev.tuning.risk),
            blockBuys: rs.breached,
            noBuy: cooldowns.map((c) => c.ticker),
          },
        });

        const todayKeys = new Set(prev.signals.filter((s) => s.day === today).map((s) => s.key));
        const fresh: SignalItem[] = plan.signals
          .filter((s) => opts?.execute || !todayKeys.has(signalKey({ track: s.track, ticker: s.ticker, action: s.action }, today)))
          .map((s, i) => toGuruSignalItem(s, today, now.getTime() + i));

        let book = prev.book;
        const executedNow: SignalItem[] = [];
        const queuedNow: PendingOrder[] = [];
        const autoSend = prev.broker.autoSync && prev.broker.mirror && prev.pro;
        if ((prev.autoExecute || opts?.execute) && fresh.length) {
          let liveBook = book;
          for (const s of fresh) {
            const price = s.price ?? priceMap[s.ticker] ?? 0;
            const notional = s.amount ?? 0;
            const dispatch = planDispatch(s, notional);
            if (dispatch.kind === 'blocked') continue;
            // 실계좌는 모의 계좌에 먼저 반영하지 않는다 — 확인 후 전송이 성공해야 반영한다.
            if (dispatch.kind === 'confirm') {
              queuedNow.push(makePendingOrder({ intent: dispatch.intent, signalId: s.id, price, now: now.getTime() }));
              continue;
            }
            const applied = applySignalToBook(liveBook, s, price, priceMap, now.getTime());
            if (!applied.ok) continue;
            liveBook = applied.book;
            executedNow.push({ ...s, status: 'executed' });
            if (autoSend && dispatch.adapter && dispatch.intent) {
              await dispatch.adapter.submitOrder({ ...dispatch.intent, notionalAmount: round2(applied.amount) });
            }
          }
          if (executedNow.length) book = liveBook;
        }

        const carried = prev.signals.map((s) =>
          s.status === 'pending' && (opts?.execute || s.day !== today)
            ? { ...s, status: 'dismissed' as const }
            : s,
        );
        // 확인 대기로 넘긴 주문은 시그널을 pending 으로 남긴다(시트에서 건너뛰면 다시 집행할 수 있다).
        const queuedIds = new Set(queuedNow.map((q) => q.signalId));
        const mergedSignals = [...executedNow, ...fresh.filter((f) => !executedNow.some((e) => e.key === f.key) && !queuedIds.has(f.id)), ...carried]
          .filter((s, i, arr) => arr.findIndex((x) => x.id === s.id) === i)
          .slice(0, 80);

        const info: ScanInfo = {
          at: now.getTime(),
          regime: regimeOf(m),
          vix: m.vix.price,
          offline: m.offline,
          nav: guruNav({ cash: book.cash, positions: book.positions }, priceMap),
          guruId: profile.id,
          allocationPct: prev.tuning.guruAllocationPct,
          plannedStockPct: plan.plannedStockPct,
          plannedCashPct: plan.plannedCashPct,
          risk: {
            stopLossPct: rs.stopLossPct,
            mddLimitPct: rs.mddLimitPct,
            drawdownPct: round2(rs.drawdownPct),
            breached: rs.breached,
            stopLoss: plan.risk.stopLoss.map((x) => ({ ticker: x.ticker, pnlPct: x.pnlPct })),
            blockedBuys: plan.risk.blockedBuyCount,
            cooldowns: plan.risk.cooldownSkipped,
          },
        };

        update((cur) => ({ ...cur, book, signals: mergedSignals, scan: info }));

        if (queuedNow.length) {
          setPendingOrders((q) => queuedNow.reduce((acc, o) => enqueueOrder(acc, o), q));
        }

        executedCount = executedNow.length;
        if (executedNow.length || queuedNow.length) {
          const ko = prev.lang === 'ko';
          const parts: string[] = [];
          if (executedNow.length) parts.push(ko ? `${executedNow.length}건 집행` : `${executedNow.length} executed`);
          if (queuedNow.length) parts.push(ko ? `${queuedNow.length}건 확인 대기` : `${queuedNow.length} to confirm`);
          setToast(parts.join(' · '));
        }
        if (plan.risk.stopLoss.length) {
          const ko = prev.lang === 'ko';
          setToast(
            ko
              ? `손절 ${plan.risk.stopLoss.length}건 · ${plan.risk.stopLoss.map((x) => x.ticker).join(', ')}`
              : `${plan.risk.stopLoss.length} stop-loss exit(s) · ${plan.risk.stopLoss.map((x) => x.ticker).join(', ')}`,
          );
        }
      } catch {
        setScanError('engine.scanFailed');
      } finally {
        setScanning(false);
        setMarketProgress(null);
        scanBusy.current = false;
      }
      return executedCount;
    },
    [applyMarket, planDispatch, setPendingOrders, setToast, update],
  );

  /**
   * 구루 '따라가기' — 2026-12-17 사용자 요구.
   *
   * · 지금 보유 중 새 구루 북에 없는 종목이 있으면 **바로 바꾸지 않고** 확인 창을 띄운다
   *   (매도 목록·금액 + '기존 보유 매도 동의' 체크).
   * · 매도할 게 없으면(빈 계좌·종목이 모두 새 북에 있음) 바로 전환하고 한 번 스캔한다.
   * · 확인 창에서 동의하고 누르면 전환 + 즉시 스캔·집행까지 이어져 홈 보유가 바로 바뀐다.
   */
  const requestGuru = useCallback(
    (id: string) => {
      const nextId = GURU_IDS.includes(normalizeGuruId(id)) ? normalizeGuruId(id) : DEFAULT_GURU_ID;
      const cur = stateRef.current;
      if (nextId === cur.tuning.guruId) return;
      const prices = pricesOf(marketRef.current);
      const plan = planGuruSwitch({
        fromId: cur.tuning.guruId,
        toId: nextId,
        positions: cur.book.positions,
        prices,
        allocPct: cur.tuning.guruAllocationPct,
        nav: portfolioValue(cur.book.cash, cur.book.positions, prices),
      });

      if (!plan.sells.length) {
        // 매도가 없으니 동의를 받을 것이 없다 — 바로 전환하고 한 번 스캔한다.
        // 구루를 바꾸면 손절 쿨다운도 새로 시작한다(옛 북의 종목 기록을 끌고 가지 않는다).
        update((p) => ({
          ...p,
          tuning: { ...p.tuning, guruId: nextId },
          book: { ...p.book, stoppedOut: {} },
          scan: null,
        }));
        setToast('guru.switchedNoSell');
        void scan(false);
        return;
      }

      setPendingGuruSwitch(plan);
    },
    [scan, setToast, update],
  );

  const confirmGuruSwitch = useCallback(async () => {
    const plan = pendingGuruSwitch;
    if (!plan) return;
    setPendingGuruSwitch(null);
    update((p) => ({
      ...p,
      tuning: { ...p.tuning, guruId: plan.toId },
      book: { ...p.book, stoppedOut: {} },
      scan: null,
    }));
    // 다른 스캔이 돌고 있으면 끝날 때까지 잠깐 기다린다(그 스캔은 옛 구루 기준이다).
    for (let i = 0; i < 8 && scanBusy.current; i += 1) {
      await new Promise((r) => setTimeout(r, 600));
    }
    // 새 구루 종목·기존 보유 시세를 새로 받아, 매도 → 매수까지 즉시 집행한다.
    const n = await scan(true, { execute: true });
    if (n > 0) {
      setToast(
        stateRef.current.lang === 'ko'
          ? `구루를 바꾸고 ${n}건 집행했습니다`
          : `Switched guru · ${n} order(s) executed`,
      );
    }
  }, [pendingGuruSwitch, scan, setToast, update]);

  const cancelGuruSwitch = useCallback(() => setPendingGuruSwitch(null), []);

  const dismissSignal = useCallback(
    (id: string) => {
      // 확인 대기 중인 주문이면 큐에서도 뺀다 — 사용자가 닫은 시그널이 증권사로 나가면 안 된다.
      if (isQueued(pendingOrdersRef.current, id)) setPendingOrders((q) => q.filter((o) => o.signalId !== id));
      update((p) => ({
        ...p,
        signals: p.signals.map((s) => (s.id === id ? { ...s, status: 'dismissed' } : s)),
      }));
    },
    [setPendingOrders, update],
  );

  const executeSignal = useCallback(
    async (id: string) => {
      const cur = stateRef.current;
      const signal = cur.signals.find((s) => s.id === id && s.status === 'pending');
      if (!signal) return;
      // 이미 확인 대기에 있는 주문을 또 누르면 증권사로 두 번 나간다 — 막는다.
      if (isQueued(pendingOrdersRef.current, id)) {
        setToast('order.alreadyQueued');
        return;
      }
      const mkt = marketRef.current;
      const prices = pricesOf(mkt);
      const price = signal.price ?? mkt?.quotes[signal.ticker]?.price ?? 0;
      const notional = signal.amount ?? (signal.shares ?? 0) * price;

      const dispatch = planDispatch(signal, notional);
      if (dispatch.kind === 'blocked') return;
      if (dispatch.kind === 'confirm') {
        // 실계좌 — 확인 시트에 쌓기만 하고 모의 계좌는 그대로 둔다.
        setPendingOrders((q) =>
          enqueueOrder(q, makePendingOrder({ intent: dispatch.intent, signalId: signal.id, price })),
        );
        setToast('order.queued');
        return;
      }
      if (dispatch.toast) setToast(dispatch.toast);

      const applied = applySignalToBook(cur.book, signal, price, prices);
      if (!applied.ok) {
        setToast('signal.notApplied');
        return;
      }
      update((p) => ({
        ...p,
        book: applied.book,
        signals: p.signals.map((s) => (s.id === id ? { ...s, status: 'executed' } : s)),
      }));

      if (dispatch.adapter && dispatch.intent) {
        const result = await dispatch.adapter.submitOrder({ ...dispatch.intent, notionalAmount: round2(applied.amount) });
        setToast(result.message);
      }
    },
    [planDispatch, setPendingOrders, setToast, update],
  );

  const executeAll = useCallback(async () => {
    // 매도가 먼저 오도록 계획 순서를 지킨다(현금이 생긴 뒤 매수).
    const pending = stateRef.current.signals.filter(
      (s) => s.status === 'pending' && !isQueued(pendingOrdersRef.current, s.id),
    );
    const ordered = [...pending].sort((a, b) => Number(isBuyEvent(a)) - Number(isBuyEvent(b)));
    for (const s of ordered) {
      await executeSignal(s.id);
    }
    const q = queueSummary(pendingOrdersRef.current);
    if (q.count) {
      setToast(stateRef.current.lang === 'ko' ? `${q.count}건은 확인 후 전송합니다` : `${q.count} order(s) await your confirmation`);
    }
  }, [executeSignal, setToast]);

  const resetBook = useCallback(() => {
    update((p) => ({
      ...p,
      book: {
        cash: p.book.startCash,
        startCash: p.book.startCash,
        positions: [],
        hwm: p.book.startCash,
        createdAt: Date.now(),
        navHistory: [{ t: Date.now(), v: p.book.startCash }],
        trades: [],
        stoppedOut: {},
      },
      signals: [],
      scan: null,
    }));
    // 계좌를 비우면 확인 대기 주문도 함께 비운다(옛 계좌 기준 주문이 남지 않게).
    setPendingOrders([]);
    setToast('settings.resetDone');
  }, [setPendingOrders, setToast, update]);

  const saveBrokerField = useCallback(
    (field: keyof BrokerKeys, value: string) => {
      setKeys((k) => ({ ...k, [field]: value }));
      saveKey(field, value).then((ok) => {
        if (!ok) setKeysError('error.secureStore');
      });
      update((p) => ({
        ...p,
        broker: {
          ...p.broker,
          alpacaStatus: field.startsWith('alpaca') ? null : p.broker.alpacaStatus,
          kisStatus: field.startsWith('kis') ? null : p.broker.kisStatus,
        },
      }));
    },
    [update],
  );

  const setBrokerMode = useCallback(
    (which: 'alpaca' | 'kis', mode: string) =>
      update((p) => ({
        ...p,
        broker:
          which === 'alpaca'
            ? { ...p.broker, alpacaMode: mode === 'live' ? 'live' : 'paper', alpacaStatus: null, alpaca: null }
            : { ...p.broker, kisMode: mode === 'real' ? 'real' : 'virtual', kisStatus: null, kis: null },
      })),
    [update],
  );

  const connectAlpaca = useCallback(async () => {
    if (!keys.alpacaKeyId.trim() || !keys.alpacaSecret.trim()) {
      setToast('broker.needKeys');
      return;
    }
    const b = stateRef.current.broker;
    const adapter = new AlpacaByoAdapter(b.alpacaMode, keys.alpacaKeyId, keys.alpacaSecret);
    const res = await adapter.getAccount();
    if (!res.ok || !res.account) {
      update((p) => ({ ...p, broker: { ...p.broker, alpacaStatus: 'error', lastError: res.error ?? 'error' } }));
      setToast('broker.failed');
      return;
    }
    const pos = await adapter.getPositions();
    update((p) => ({
      ...p,
      broker: {
        ...p.broker,
        alpacaStatus: 'connected',
        alpaca: res.account ?? null,
        alpacaPositions: pos.positions.length,
        lastError: null,
      },
    }));
    setToast('broker.connectedOk');
  }, [keys, setToast, update]);

  const connectKis = useCallback(async () => {
    if (!keys.kisAppKey.trim() || !keys.kisAppSecret.trim() || !keys.kisAccountNo.trim()) {
      setToast('broker.needKeys');
      return;
    }
    const b = stateRef.current.broker;
    const adapter = new KisByoAdapter(b.kisMode, keys.kisAppKey, keys.kisAppSecret, keys.kisAccountNo, keys.kisProductCode || '01');
    const bal = await adapter.getBalance();
    if (!bal.ok || !bal.account) {
      update((p) => ({ ...p, broker: { ...p.broker, kisStatus: 'error', lastError: bal.error ?? 'error' } }));
      setToast('broker.failed');
      return;
    }
    update((p) => ({
      ...p,
      broker: {
        ...p.broker,
        kisStatus: 'connected',
        kis: bal.account ?? null,
        kisPositions: bal.positions.length,
        kisPositionsList: bal.positions.slice(0, 12),
        kisUsCount: bal.positions.filter((x) => x.market === 'US').length,
        kisKrCount: bal.positions.filter((x) => x.market === 'KR').length,
        kisWarnings: bal.warnings,
        lastError: null,
      },
    }));
    setToast('broker.connectedOk');
  }, [keys, setToast, update]);

  const clearBroker = useCallback(async () => {
    await clearKeys();
    setKeys({ ...EMPTY_KEYS });
    update((p) => ({
      ...p,
      broker: {
        ...p.broker,
        alpacaStatus: null,
        kisStatus: null,
        alpaca: null,
        kis: null,
        alpacaPositions: 0,
        kisPositions: 0,
        kisPositionsList: [],
        kisUsCount: 0,
        kisKrCount: 0,
        kisWarnings: [],
        mirror: false,
        lastError: null,
      },
    }));
    setPendingOrders([]);
    setToast('broker.cleared');
  }, [setPendingOrders, setToast, update]);

  const setMirror = useCallback(
    (v: boolean) => {
      if (v && !stateRef.current.pro) {
        setProModal('broker');
        return;
      }
      update((p) => ({ ...p, broker: { ...p.broker, mirror: v } }));
    },
    [update],
  );
  const setAutoSync = useCallback(
    (v: boolean) => {
      if (v && !stateRef.current.pro) {
        setProModal('broker');
        return;
      }
      update((p) => ({ ...p, broker: { ...p.broker, autoSync: v } }));
    },
    [update],
  );

  /**
   * 끔 = mirror OFF, 확인 후 전송 = mirror ON·autoSync OFF, 자동 전송 = 둘 다 ON.
   * setMirror·setAutoSync 와 같은 게이트를 쓴다 — Pro 가 아니면 Pro 모달을 열고 값은 그대로 두며,
   * 끄기(off)는 언제나 바로 된다.
   */
  const setOrderDispatch = useCallback(
    (mode: OrderDispatchMode) => {
      if (orderDispatchNeedsPro(mode) && !stateRef.current.pro) {
        setProModal('broker');
        return;
      }
      const patch = dispatchPatch(mode);
      update((p) => ({ ...p, broker: { ...p.broker, ...patch } }));
    },
    [update],
  );

  /** 확인 시트에서 보낼 어댑터 — 주문 의도의 broker 로 정해진다. */
  const submitIntent = useCallback(
    async (intent: OrderIntent): Promise<OrderResult> => {
      const adapter = intent.broker.startsWith('ALPACA')
        ? new AlpacaByoAdapter(intent.broker === 'ALPACA_LIVE' ? 'live' : 'paper', keys.alpacaKeyId, keys.alpacaSecret)
        : new KisByoAdapter(
            intent.broker === 'KIS_LIVE' ? 'real' : 'virtual',
            keys.kisAppKey,
            keys.kisAppSecret,
            keys.kisAccountNo,
            keys.kisProductCode || '01',
          );
      return adapter.submitOrder(intent);
    },
    [keys],
  );

  /**
   * 증권사가 받은 주문을 모의 계좌에 반영한다 — 확인 후 전송이 성공한 주문만.
   * 그래서 건너뛰기·취소를 해도 모의 계좌와 증권사 계좌가 어긋나지 않는다.
   */
  const applyQueuedOrder = useCallback(
    (order: PendingOrder) => {
      const cur = stateRef.current;
      const signal = cur.signals.find((s) => s.id === order.signalId && s.status === 'pending');
      if (!signal) return false;
      const prices = pricesOf(marketRef.current);
      const price = prices[order.intent.ticker] ?? order.price ?? signal.price ?? 0;
      const applied = applySignalToBook(cur.book, signal, price, prices);
      if (!applied.ok) return false;
      update((p) => ({
        ...p,
        book: applied.book,
        signals: p.signals.map((s) => (s.id === signal.id ? { ...s, status: 'executed' } : s)),
      }));
      return true;
    },
    [update],
  );

  const confirmPendingOrder = useCallback(async () => {
    const head = queueHead(pendingOrdersRef.current);
    if (!head) return;
    const result = await submitIntent(head.intent);
    if (result.ok) applyQueuedOrder(head);
    setPendingOrders((q) => removeFromQueue(q, head.id));
    setToast(result.ok ? result.message : result.message || 'broker.sendFailed');
  }, [applyQueuedOrder, setPendingOrders, setToast, submitIntent]);

  const skipPendingOrder = useCallback(() => {
    const head = queueHead(pendingOrdersRef.current);
    if (!head) return;
    setPendingOrders((q) => removeFromQueue(q, head.id));
    setToast('order.skipped');
  }, [setPendingOrders, setToast]);

  const confirmAllPendingOrders = useCallback(async () => {
    let sent = 0;
    let failed = 0;
    // 큐가 줄어드는 만큼만 돈다 — 실패한 주문은 큐에서 빼되 시그널은 pending 으로 남는다.
    for (let guard = 0; guard < 500; guard += 1) {
      const head = queueHead(pendingOrdersRef.current);
      if (!head) break;
      const result = await submitIntent(head.intent);
      if (result.ok) {
        applyQueuedOrder(head);
        sent += 1;
      } else {
        failed += 1;
      }
      setPendingOrders((q) => removeFromQueue(q, head.id));
    }
    setToast(
      stateRef.current.lang === 'ko'
        ? `${sent}건 전송${failed ? ` · 실패 ${failed}건` : ''}`
        : `${sent} order(s) sent${failed ? ` · ${failed} failed` : ''}`,
    );
  }, [applyQueuedOrder, setPendingOrders, setToast, submitIntent]);

  const cancelPendingOrders = useCallback(() => {
    setPendingOrders([]);
    setToast('order.cancelAll');
  }, [setPendingOrders, setToast]);

  /** 리스크 가드 설정 — 손절선·MDD 한도는 다음 스캔부터 적용된다. */
  const setRisk = useCallback(
    (next: RiskSettings) =>
      update((p) => ({
        ...p,
        tuning: { ...p.tuning, risk: clampRiskSettings(next) },
        scan: null,
      })),
    [update],
  );

  // ---- derived ----
  const prices = useMemo(() => pricesOf(market), [market]);
  const nav = useMemo(() => portfolioValue(state.book.cash, state.book.positions, prices), [state.book, prices]);
  const stockValue = useMemo(
    () => state.book.positions.reduce((s, p) => s + p.shares * (prices[p.ticker] ?? p.entryPrice), 0),
    [state.book.positions, prices],
  );
  const stockPct = nav > 0 ? (stockValue / nav) * 100 : 0;
  const cashPct = nav > 0 ? (state.book.cash / nav) * 100 : 100;
  const targetStockPct = state.tuning.guruAllocationPct;
  const targetInvestUsd = (nav * state.tuning.guruAllocationPct) / 100;

  const todayPnl = useMemo(() => {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const prior = [...state.book.navHistory].reverse().find((p) => p.t < startOfDay.getTime());
    const baseline = prior?.v ?? state.book.startCash;
    return nav - baseline;
  }, [nav, state.book.navHistory, state.book.startCash]);

  const totalReturnPct = useMemo(
    () => (state.book.startCash > 0 ? ((nav - state.book.startCash) / state.book.startCash) * 100 : 0),
    [nav, state.book.startCash],
  );

  const regime: RegimeInfo = useMemo(
    () => (market ? regimeOf(market) : { regime: 'NORMAL', overheat: false, panic: false, spxVsMa200Pct: 0 }),
    [market],
  );

  /** 지금 계좌의 낙폭·서킷브레이커 상태 — 홈·엔진 배지와 설정 카드가 쓴다. */
  const riskState: RiskStatus = useMemo(
    () => riskStatus(nav, state.book.hwm, state.tuning.risk),
    [nav, state.book.hwm, state.tuning.risk],
  );
  /** 무인 엔진에 붙여 넣을 설정 — 앱에서 고른 구루·비중·리스크 가드 그대로. */
  const autoTradeCfg = useMemo(
    () => buildAutoTradeConfig({
      guruId: state.tuning.guruId,
      allocationPct: state.tuning.guruAllocationPct,
      risk: state.tuning.risk,
    }),
    [state.tuning.guruId, state.tuning.guruAllocationPct, state.tuning.risk],
  );

  const pendingSignals = useMemo(
    () => state.signals.filter((s) => s.status === 'pending').sort((a, b) => b.at - a.at),
    [state.signals],
  );

  const positionRows = useMemo(
    () =>
      // 0주·0달러 유령 줄은 화면에 올리지 않는다(저장본·매도 잔여 주식 대비 2차 방어).
      prunePositions(state.book.positions, prices).map((position) => {
        const price = prices[position.ticker] ?? position.entryPrice;
        const value = position.shares * price;
        const pnlPct = position.entryPrice > 0 ? ((price - position.entryPrice) / position.entryPrice) * 100 : 0;
        return { position, price, value, pnlPct };
      }),
    [state.book.positions, prices],
  );

  const value: StoreValue = {
    state,
    loaded,
    market,
    marketLoading,
    marketProgress,
    scanning,
    scanError,
    keys,
    keysError,
    proModal,
    toast,
    pendingOrders,
    pendingOrder: queueHead(pendingOrders),
    usdKrw: market?.usdKrw ?? DEFAULT_USD_KRW,
    openPro,
    closePro,
    setToast,
    setLang,
    setCurrency,
    acceptRisk,
    replayOnboarding,
    setPro,
    setGuru,
    requestGuru,
    confirmGuruSwitch,
    cancelGuruSwitch,
    pendingGuruSwitch,
    setAllocation,
    guru: guruById(state.tuning.guruId),
    guruId: state.tuning.guruId,
    allocationPct: state.tuning.guruAllocationPct,
    setExecutionMode,
    setAutoExecute,
    detailTicker,
    openDetail,
    closeDetail,
    scan,
    refreshQuotes,
    executeSignal,
    executeAll,
    dismissSignal,
    resetBook,
    saveBrokerField,
    setBrokerMode,
    connectAlpaca,
    connectKis,
    clearBroker,
    setMirror,
    setAutoSync,
    setOrderDispatch,
    confirmPendingOrder,
    skipPendingOrder,
    confirmAllPendingOrders,
    cancelPendingOrders,
    setRisk,
    risk: state.tuning.risk,
    riskStatus: riskState,
    autoTradeConfig: autoTradeCfg,
    autoTradeConfigJson: autoTradeConfigJson(autoTradeCfg),
    nav,
    prices,
    todayPnl,
    totalReturnPct,
    stockValue,
    stockPct,
    cashPct,
    targetStockPct,
    targetInvestUsd,
    regime,
    pendingSignals,
    positionRows,
  };

  return (
    <Ctx.Provider value={value}>
      <I18nProvider lang={state.lang}>{children}</I18nProvider>
    </Ctx.Provider>
  );
}

export function useStore(): StoreValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore outside provider');
  return v;
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
/** 구루 북의 종목 + 보유 종목 시세를 받는다(구루를 바꾼 직후에도 옛 종목을 팔 수 있게). */
function symbolsForTuning(tuning: StrategyTuning, positions: Position[]): string[] {
  const tickers = guruTickers(guruById(tuning.guruId), tuning.guruAllocationPct);
  const held = positions.map((p) => p.ticker);
  return [...new Set([...tickers, ...held])];
}

function pricesOf(market: MarketData | null): Record<string, number> {
  const out: Record<string, number> = {};
  if (!market) return out;
  for (const [t, q] of Object.entries(market.quotes)) out[t] = q.price;
  return out;
}

function appendNav(history: NavPoint[], v: number): NavPoint[] {
  const now = Date.now();
  const last = history[history.length - 1];
  if (last && now - last.t < 60 * 60_000) {
    const copy = history.slice(0, -1);
    copy.push({ t: now, v });
    return copy.slice(-200);
  }
  return [...history, { t: now, v }].slice(-200);
}

/**
 * 시그널 한 건을 모의 계좌에 반영하고 거래·NAV 이력을 남긴다(순수 — 원본 book 은 그대로).
 * 손절 시그널이면 그 종목을 쿨다운 목록(`stoppedOut`)에 넣어 30일간 재매수를 막는다.
 * `scan`·`executeSignal`·확인 시트가 모두 이 한 길로 모의 계좌를 움직인다.
 */
function applySignalToBook(
  book: Book,
  signal: SignalItem,
  price: number,
  prices: Record<string, number>,
  now = Date.now(),
): { book: Book; ok: boolean; amount: number } {
  const res = applyGuruSignal(
    { cash: book.cash, positions: book.positions },
    {
      side: isBuyEvent(signal) ? 'BUY' : 'SELL',
      track: 'GURU_CLONE',
      ticker: signal.ticker,
      amount: signal.amount ?? 0,
      price,
      prices,
      at: new Date(now).toISOString(),
    },
  );
  if (!res.ok || !(res.amount > 0)) return { book, ok: false, amount: 0 };
  const navNow = portfolioValue(res.cash, res.positions, prices);
  const trade: TradeRecord = {
    id: `tr_${now}_${Math.random().toString(36).slice(2, 6)}`,
    at: now,
    side: isBuyEvent(signal) ? 'BUY' : 'SELL',
    ticker: signal.ticker,
    track: signal.track,
    amount: res.amount,
    price,
    action: signal.action,
  };
  const next: Book = {
    ...book,
    cash: res.cash,
    positions: res.positions,
    hwm: Math.max(book.hwm, navNow),
    trades: [...book.trades, trade].slice(-200),
    navHistory: appendNav(book.navHistory, navNow),
  };
  if (signal.reasonCode === 'GURU_STOP_LOSS') {
    next.stoppedOut = { ...(book.stoppedOut ?? {}), [signal.ticker]: { at: now, price } };
  }
  return { book: next, ok: true, amount: res.amount };
}

function toGuruSignalItem(s: GuruSignal, day: string, at: number): SignalItem {
  return {
    id: `sig_${at}_${Math.random().toString(36).slice(2, 7)}`,
    key: signalKey({ track: s.track, ticker: s.ticker, action: s.action }, day),
    at,
    day,
    track: s.track,
    ticker: s.ticker,
    action: s.action,
    amount: s.amount,
    price: s.price,
    shares: s.shares,
    reasonCode: s.reasonCode,
    reasonParams: s.reasonParams,
    assetClass: s.assetClass,
    sector: s.sector,
    status: 'pending',
  };
}
