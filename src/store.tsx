/**
 * ApexQuant 앱 상태.
 *
 * · 모의 계좌(book)는 AsyncStorage 에, 증권사 API 키는 SecureStore 에 둔다.
 * · 엔진 스캔은 저장된 계좌를 복제한 샌드박스에서 돌려 시그널만 남기고,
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
  BitcoinCyclePolicy,
  GuruPickTripleEngine,
  applyPaperBuy,
  defaultStrategyConfig,
  isDriftOrder,
  mergeDuplicatePositions,
  MIN_ORDER_USD,
  type BtcCycleAction,
  type EngineEvent,
  type Position,
  type StrategyConfig,
  type UniverseCandidate,
} from './engine/tripleEngine';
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
import {
  DEFAULT_MODE,
  DEFAULT_RULES,
  applyRulesToConfig,
  matchPreset,
  presetById,
  rulesOf,
  type ExecutionMode,
  type PresetBadge,
  type PresetId,
  type RuleSet,
  type StrategyMode,
} from './engine/presets';
import {
  applyTfSignal,
  isTfTrack,
  planThirteenF,
  tfNav,
  type TfQuoteView,
  type TfSignal,
} from './engine/thirteenF';
import { TF_TICKERS } from './data/thirteenF';
import {
  DEFAULT_GURU_DEFENSE,
  DEFAULT_GURU_ID,
  GURU_DEFENSE_CHOICES,
  GURU_IDS,
  guruById,
  guruTargets,
  guruTickers,
  type GuruProfile,
} from './data/gurus';
import {
  applyGuruSignal,
  guruNav,
  isGuruTrack,
  planGuruClone,
  type GuruQuoteView,
  type GuruSignal,
} from './engine/guruClone';
import {
  buildRecords,
  buildSnapshots,
  dayKey,
  isActionable,
  isBuyEvent,
  isQuarterEnd,
  quarterLabelOf,
  regimeOf,
  signalKey,
  signalTitleKey,
  type RegimeInfo,
} from './lib/strategy';
import { BY_TICKER, WATCHLIST } from './data/universe';

const STORAGE_KEY = 'apexquant.state.v1';

/** 검수용 고정 시세 모드 — 웹 스크린샷 때 Yahoo 자동 호출을 멈춘다. */
const QA_OFFLINE = typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_QA_OFFLINE === '1';

export type Tab = 'home' | 'engine' | 'broker' | 'settings';
export type ProReason = 'general' | 'broker' | 'signals';

export interface StrategyTuning extends RuleSet {
  /** 전략 모드 — 13F 클론(기본) / 트리플 엔진 / 구루별 전략. */
  mode: StrategyMode;
  /** GURU 모드에서 따라가는 구루 id (src/data/gurus.ts). */
  guruId: string;
  /** GURU 모드의 방어 슬리브 비중(0/20/30%) — SGOV 80 + GLD 20 비율. */
  guruDefensePct: number;
  bounceMaxPct: number;
  vaccineMaxPct: number;
  mmfRate: number;
  executionMode: ExecutionMode;
}

export interface NavPoint {
  t: number;
  v: number;
}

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
  lastAccrualDay: string;
  /** 폐지된 영구 보유 트랙(옛 저장값) — 새 씨앗은 심지 않는다. */
  foreverTechYear?: number;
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
  pnlPct?: number;
  step?: number;
  reasonCode?: string;
  reasonParams?: Record<string, number | string>;
  assetClass?: string;
  sector?: string;
  stopLow?: number;
  status: 'pending' | 'executed' | 'dismissed';
}

export interface ScanInfo {
  at: number;
  regime: RegimeInfo;
  vix: number;
  btcRule: BtcCycleAction;
  leader: string | null;
  runnerUp: string | null;
  sectorScores: Record<string, number>;
  candidates: UniverseCandidate[];
  vaccinePool: string[];
  offline: boolean;
  nav: number;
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
  ...DEFAULT_RULES,
  // 2026-12-15 사용자 결정 — 기본(메인) 전략은 '13F 클론 70% + 방어·급락 30%'.
  // 3중 엔진은 모드 선택에서 고르는 보조 프리셋으로 남긴다.
  mode: DEFAULT_MODE,
  guruId: DEFAULT_GURU_ID,
  guruDefensePct: DEFAULT_GURU_DEFENSE,
  bounceMaxPct: 0.15,
  vaccineMaxPct: 0.15,
  mmfRate: 0.035,
  executionMode: 'SIGNAL_ONLY',
};

/** 저장값 검증 — 예전 저장본에 없던 규칙 키는 기본값으로 채운다. */
function sanitizeTuning(raw: Partial<StrategyTuning> | undefined): StrategyTuning {
  const base = { ...defaultTuning };
  if (!raw || typeof raw !== 'object') return base;
  const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
  const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  const mode: ExecutionMode =
    raw.executionMode === 'PAPER_AUTO' || raw.executionMode === 'BYO_CONFIRM' || raw.executionMode === 'SIGNAL_ONLY'
      ? raw.executionMode
      : base.executionMode;
  return {
    // 저장값에 모드가 없거나(업데이트 직후) 알 수 없는 값이면 새 기본 전략으로 간다.
    // 명시적으로 'TRIPLE'·'GURU' 를 고른 사용자만 그 모드로 돌아간다.
    mode: raw.mode === 'TRIPLE' || raw.mode === 'GURU' ? raw.mode : DEFAULT_MODE,
    guruId: typeof raw.guruId === 'string' && GURU_IDS.includes(raw.guruId) ? raw.guruId : DEFAULT_GURU_ID,
    guruDefensePct: GURU_DEFENSE_CHOICES.includes(
      num(raw.guruDefensePct, DEFAULT_GURU_DEFENSE) as (typeof GURU_DEFENSE_CHOICES)[number],
    )
      ? num(raw.guruDefensePct, DEFAULT_GURU_DEFENSE)
      : DEFAULT_GURU_DEFENSE,
    longMaxPct: clampPct(num(raw.longMaxPct, base.longMaxPct), 0.1, 0.9),
    bounceMaxPct: clampPct(num(raw.bounceMaxPct, base.bounceMaxPct), 0.05, 0.4),
    vaccineMaxPct: clampPct(num(raw.vaccineMaxPct, base.vaccineMaxPct), 0.05, 0.4),
    discountPct: clampPct(num(raw.discountPct, base.discountPct), 0.05, 0.6),
    mmfRate: clampPct(num(raw.mmfRate, base.mmfRate), 0, 0.1),
    takeProfitPct: clampPct(num(raw.takeProfitPct, base.takeProfitPct), 1, 10),
    crashDrawdownPct: clampPct(num(raw.crashDrawdownPct, base.crashDrawdownPct), -0.8, -0.1),
    stopLossEnabled: bool(raw.stopLossEnabled, base.stopLossEnabled),
    stopLossPct: clampPct(num(raw.stopLossPct, base.stopLossPct), -0.5, -0.02),
    btcCycleGate: bool(raw.btcCycleGate, base.btcCycleGate),
    executionMode: mode,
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
      lastAccrualDay: '',
      foreverTechYear: 0,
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
    tuning: sanitizeTuning(raw.tuning),
    autoExecute:
      typeof raw.autoExecute === 'boolean'
        ? raw.autoExecute
        : sanitizeTuning(raw.tuning).executionMode === 'PAPER_AUTO',
    book: {
      ...base.book,
      ...book,
      cash: Number.isFinite(book.cash) ? Number(book.cash) : base.book.cash,
      startCash: Number.isFinite(book.startCash) ? Number(book.startCash) : base.book.startCash,
      hwm: Number.isFinite(book.hwm) ? Number(book.hwm) : base.book.hwm,
      positions: Array.isArray(book.positions)
        ? mergeDuplicatePositions(
            book.positions.map((p, i) => ({
              id: p.id ?? `pos_loaded_${i}`,
              track: p.track,
              ticker: p.ticker,
              assetClass: p.assetClass,
              sector: p.sector ?? 'GENERAL',
              shares: Number(p.shares) || 0,
              entryPrice: Number(p.entryPrice) || 0,
              stopLow: Number(p.stopLow) || 0,
              trancheStep: Number(p.trancheStep) || 1,
              openedYear: Number.isFinite(Number(p.openedYear)) ? Number(p.openedYear) : undefined,
              trimmed: p.trimmed === true ? true : undefined,
              openedAt: typeof p.openedAt === 'string' ? p.openedAt : undefined,
            })),
          )
        : [],
      navHistory: Array.isArray(book.navHistory) && book.navHistory.length ? book.navHistory.slice(-200) : base.book.navHistory,
      trades: Array.isArray(book.trades) ? book.trades.slice(-200) : [],
      foreverTechYear: Number.isFinite(Number(book.foreverTechYear)) ? Number(book.foreverTechYear) : 0,
    },
    signals: Array.isArray(raw.signals) ? raw.signals.slice(0, 80) : [],
    broker: { ...base.broker, ...(raw.broker ?? {}) },
  };
}

export function configFor(state: Persisted): StrategyConfig {
  const cfg = defaultStrategyConfig(state.book.startCash);
  // 프리셋·커스텀 규칙(5x 롱 비중·할인·급락선·익절·손절·BTC 게이트)을 그대로 옮긴다.
  applyRulesToConfig(cfg, rulesOf(state.tuning));
  cfg.bounceMaxAllocRatio = state.tuning.bounceMaxPct;
  cfg.pandemicMaxAllocRatio = state.tuning.vaccineMaxPct;
  cfg.cashMmfAnnualRate = state.tuning.mmfRate;
  cfg.executionMode = state.tuning.executionMode;
  return cfg;
}


export function engineFromBook(state: Persisted): GuruPickTripleEngine {
  const engine = GuruPickTripleEngine.fromState(configFor(state), state.book.cash, state.book.positions);
  engine.hwmEngine.highWaterMark = state.book.hwm;
  return engine;
}

interface ScenarioResult {
  labelKey: string;
  events: EngineEvent[];
  nav: number;
  cash: number;
  summary: string[];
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
  pendingOrder: { intent: OrderIntent; result?: OrderResult } | null;
  enginePaused: boolean;
  usdKrw: number;
  openPro: (reason?: ProReason) => void;
  closePro: () => void;
  setToast: (t: string | null) => void;
  setLang: (lang: Lang) => void;
  setCurrency: (c: 'USD' | 'KRW') => void;
  acceptRisk: () => void;
  replayOnboarding: () => void;
  setPro: (v: boolean) => void;
  setTuning: (patch: Partial<StrategyTuning>) => void;
  applyPreset: (id: PresetId) => void;
  /** 전략 모드 전환 — 트리플 엔진 ↔ 13F 클론 + 방어·급락 ↔ 구루별 전략. */
  setMode: (mode: StrategyMode) => void;
  mode: StrategyMode;
  /** GURU 모드에서 따라갈 구루 선택 — 고르면 모드도 GURU 로 바뀐다. */
  setGuru: (id: string) => void;
  /** GURU 모드 방어 슬리브 비중(0/20/30%). */
  setGuruDefense: (pct: number) => void;
  guru: GuruProfile;
  guruId: string;
  guruDefensePct: number;
  setExecutionMode: (mode: ExecutionMode) => void;
  setAutoExecute: (v: boolean) => void;
  detailTicker: string | null;
  openDetail: (ticker: string) => void;
  closeDetail: () => void;
  paperBuy: (ticker: string) => void;
  presetId: PresetBadge;
  scan: (force?: boolean) => Promise<void>;
  refreshQuotes: () => Promise<void>;
  executeSignal: (id: string) => Promise<void>;
  executeAll: () => Promise<void>;
  dismissSignal: (id: string) => void;
  loadSample: () => void;
  resetBook: () => void;
  saveBrokerField: (field: keyof BrokerKeys, value: string) => void;
  setBrokerMode: (which: 'alpaca' | 'kis', mode: string) => void;
  connectAlpaca: () => Promise<void>;
  connectKis: () => Promise<void>;
  clearBroker: () => Promise<void>;
  setMirror: (v: boolean) => void;
  setAutoSync: (v: boolean) => void;
  /** 주문 실행 방식 — 끔 / 확인 후 전송 / 자동 전송. */
  setOrderDispatch: (mode: OrderDispatchMode) => void;
  confirmPendingOrder: () => Promise<void>;
  cancelPendingOrder: () => void;
  runScenario: (kind: 'pandemic' | 'long' | 'bounce' | 'overheat' | 'btc') => ScenarioResult;
  // derived
  nav: number;
  prices: Record<string, number>;
  todayPnl: number;
  totalReturnPct: number;
  allocation: { track: string; value: number; pct: number; capPct?: number }[];
  waterfall: { cash: number; gold: number };
  regime: RegimeInfo;
  btcRule: BtcCycleAction;
  btcRow: { year: number; action: BtcCycleAction }[];
  pendingSignals: SignalItem[];
  positionRows: { position: Position; price: number; value: number; pnlPct: number }[];
}

const Ctx = createContext<StoreValue | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<Persisted>(defaultState);
  const stateRef = useRef<Persisted>(state);
  const [loaded, setLoaded] = useState(false);
  const [market, setMarket] = useState<MarketData | null>(null);
  /** 비동기 작업(scan·paperBuy·executeSignal)이 60초 자동 갱신 뒤에도 같은 시세를 보도록 최신값을 들고 있다. */
  const marketRef = useRef<MarketData | null>(null);
  const [marketLoading, setMarketLoading] = useState(false);
  const [marketProgress, setMarketProgress] = useState<{ done: number; total: number } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [keys, setKeys] = useState<BrokerKeys>({ ...EMPTY_KEYS });
  const [keysError, setKeysError] = useState<string | null>(null);
  const [proModal, setProModal] = useState<ProReason | null>(null);
  const [toast, setToastState] = useState<string | null>(null);
  const [pendingOrder, setPendingOrder] = useState<{ intent: OrderIntent; result?: OrderResult } | null>(null);
  const [detailTicker, setDetailTicker] = useState<string | null>(null);
  const quoteBusy = useRef(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mirrorRef = useRef<(signal: SignalItem, notional: number) => Promise<void>>(async () => undefined);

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
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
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

  // 첫 시세 로드
  useEffect(() => {
    if (!loaded || market) return;
    setMarketLoading(true);
    loadMarket(symbolsForMode(stateRef.current.tuning, stateRef.current.book.positions), { onProgress: (done, total) => setMarketProgress({ done, total }) })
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
  const setTuning = useCallback(
    (patch: Partial<StrategyTuning>) =>
      update((p) => ({
        ...p,
        tuning: {
          ...p.tuning,
          ...patch,
          longMaxPct: clampPct(patch.longMaxPct ?? p.tuning.longMaxPct, 0.1, 0.9),
          bounceMaxPct: clampPct(patch.bounceMaxPct ?? p.tuning.bounceMaxPct, 0.05, 0.4),
          vaccineMaxPct: clampPct(patch.vaccineMaxPct ?? p.tuning.vaccineMaxPct, 0.05, 0.4),
          discountPct: clampPct(patch.discountPct ?? p.tuning.discountPct, 0.05, 0.6),
          mmfRate: clampPct(patch.mmfRate ?? p.tuning.mmfRate, 0, 0.1),
          takeProfitPct: clampPct(patch.takeProfitPct ?? p.tuning.takeProfitPct, 1, 10),
          crashDrawdownPct: clampPct(patch.crashDrawdownPct ?? p.tuning.crashDrawdownPct, -0.8, -0.1),
          stopLossPct: clampPct(patch.stopLossPct ?? p.tuning.stopLossPct, -0.5, -0.02),
        },
      })),
    [update],
  );
  /** 프리셋 하나를 고르면 6개 규칙 값이 한 번에 바뀌고 배지도 그 프리셋으로 돌아간다. */
  const applyPreset = useCallback(
    (id: PresetId) =>
      update((p) => ({
        ...p,
        tuning: { ...p.tuning, ...rulesOf(presetById(id)) },
      })),
    [update],
  );
  /** 모드를 바꿀 때는 규칙값을 건드리지 않는다 — 각 모드의 설정이 그대로 남아 있다. */
  const setMode = useCallback(
    (mode: StrategyMode) =>
      update((p) => ({
        ...p,
        tuning: { ...p.tuning, mode },
        scan: null,
      })),
    [update],
  );
  /** 구루 선택 — 고르는 순간 그 구루를 따라가는 모드로 바뀐다(모의 계좌는 다음 스캔에서 재조정). */
  const setGuru = useCallback(
    (id: string) =>
      update((p) => ({
        ...p,
        tuning: { ...p.tuning, mode: 'GURU', guruId: GURU_IDS.includes(id) ? id : DEFAULT_GURU_ID },
        scan: null,
      })),
    [update],
  );
  const setGuruDefense = useCallback(
    (pct: number) =>
      update((p) => ({
        ...p,
        tuning: {
          ...p.tuning,
          guruDefensePct: GURU_DEFENSE_CHOICES.includes(pct as never) ? pct : DEFAULT_GURU_DEFENSE,
        },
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
      const m = await loadMarket(symbolsForMode(stateRef.current.tuning, stateRef.current.book.positions), { force: true, onProgress: (done, total) => setMarketProgress({ done, total }) });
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
   * · full: 관심종목 + 유니버스 + 지수 전체
   * · 아니면: 관심종목·지수만(60초 주기) — 나머지 종목은 직전 실시간 시세를 그대로 둔다.
   * 검수용 고정 시세 모드(EXPO_PUBLIC_QA_OFFLINE=1)에서는 Yahoo 를 부르지 않는다.
   */
  const autoRefresh = useCallback(async (full = false) => {
    if (QA_OFFLINE || quoteBusy.current) return;
    quoteBusy.current = true;
    try {
      const m = await loadMarket(full ? symbolsForMode(stateRef.current.tuning, stateRef.current.book.positions) : WATCHLIST, { force: true, light: !full });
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

  // 앱이 앞에 있을 때만: 시작·복귀 시 전체, 그 뒤 60초마다 관심종목·지수.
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

  /** 종목 시트의 빠른 모의 매수 — 현금에서 $1,000(또는 남은 현금)까지만.
   *  금·MMF 는 방어 트랙에, 주식은 5x 롱 트랙에 담는다(모의 계좌 전용). */
  const paperBuy = useCallback(
    (ticker: string) => {
      const cur = stateRef.current;
      // 렌더 시점의 market 이 아니라 지금 이 순간의 시세(자동 갱신 반영)로 계산한다.
      const mkt = marketRef.current;
      const prices = pricesOf(mkt);
      const price = mkt?.quotes[ticker]?.price ?? 0;
      if (!price) {
        setToast('detail.noQuote');
        return;
      }
      const engine = engineFromBook(cur);
      const want = Math.min(1_000, engine.cash);
      if (want < engine.cfg.minOrderNotional) {
        setToast('detail.needCash');
        return;
      }
      const funded = engine.drawCashAndGold(want, prices) || 0;
      if (funded < engine.cfg.minOrderNotional) {
        setToast('detail.needCash');
        return;
      }
      const seed = BY_TICKER[ticker];
      const parking = seed?.assetClass === 'GOLD' || seed?.assetClass === 'CASH_MMF';
      const track: 'DEFENSE_PARKING' | 'LONG_400X' = parking ? 'DEFENSE_PARKING' : 'LONG_400X';
      // 같은 (종목, 트랙) 이 이미 있으면 새 줄을 만들지 않고 주식 수·평단을 합친다.
      engine.positions = applyPaperBuy(engine.positions, {
        id: `manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        track,
        ticker,
        assetClass: seed?.assetClass ?? 'EQUITY',
        sector: seed?.sector ?? 'GENERAL',
        funded,
        price,
        openedAt: new Date().toISOString(),
      });
      const trade: TradeRecord = {
        id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        at: Date.now(),
        side: 'BUY',
        ticker,
        track,
        amount: funded,
        price,
        action: 'MANUAL_PAPER_BUY',
      };
      update((p) => ({
        ...p,
        book: {
          ...p.book,
          cash: engine.cash,
          positions: engine.positions,
          trades: [...p.book.trades, trade].slice(-200),
          navHistory: appendNav(p.book.navHistory, engine.portfolioValue(prices)),
        },
      }));
      setToast(
        translate(cur.lang, 'detail.bought', {
          amount: fmtMoney(funded, cur.currency),
          ticker,
        }),
      );
    },
    [setToast, update],
  );

  const scan = useCallback(
    async (force = false) => {
      if (scanning) return;
      setScanning(true);
      setScanError(null);
      try {
        // await 를 건넌 뒤에도 자동 갱신이 바꾼 최신 시세를 보도록 ref 에서 읽는다.
        const current = marketRef.current;
        const m =
          force || !current
            ? await loadMarket(symbolsForMode(stateRef.current.tuning, stateRef.current.book.positions), { force, onProgress: (done, total) => setMarketProgress({ done, total }) })
            : current;
        applyMarket(m);
        setKrwRate(m.usdKrw);

        const prev = stateRef.current;

        // ------------------------------------------------------------------
        // 구루별 전략 모드 — 고른 구루의 최신 13F 상위 종목 + 방어 슬리브.
        //   · 목표 비중은 재정규화한 상위 종목 × (1 − 방어%) + SGOV/GLD.
        //   · 구루를 바꾸면 이전 구루 종목은 planGuruClone 이 GURU_SWITCH_EXIT 로 정리한다.
        // ------------------------------------------------------------------
        if (prev.tuning.mode === 'GURU') {
          const now = new Date();
          const today = dayKey(now.getTime());
          const priceMap = pricesOf(m);
          const quotes: Record<string, GuruQuoteView | undefined> = {};
          for (const [ticker, q] of Object.entries(m.quotes)) {
            if (q && q.price > 0) quotes[ticker] = { price: q.price };
          }
          const profile = guruById(prev.tuning.guruId);
          const plan = planGuruClone({
            cash: prev.book.cash,
            positions: prev.book.positions,
            quotes,
            targets: guruTargets(profile, prev.tuning.guruDefensePct),
            now,
          });
          const todayKeys = new Set(prev.signals.filter((s) => s.day === today).map((s) => s.key));
          const fresh: SignalItem[] = plan.signals
            .filter((s) => !todayKeys.has(signalKey({ track: s.track, ticker: s.ticker, action: s.action }, today)))
            .map((s, i) => toGuruSignalItem(s, today, now.getTime() + i));

          let book = prev.book;
          const executedNow: SignalItem[] = [];
          if (prev.autoExecute && fresh.length) {
            let live = { cash: prev.book.cash, positions: prev.book.positions };
            const newTrades: TradeRecord[] = [];
            for (const s of fresh) {
              const res = applyGuruSignal(live, {
                side: isBuyEvent(s) ? 'BUY' : 'SELL',
                track: s.track as 'GURU_CLONE' | 'GURU_DEFENSE',
                ticker: s.ticker,
                amount: s.amount ?? 0,
                price: s.price ?? priceMap[s.ticker] ?? 0,
                prices: priceMap,
                at: now.toISOString(),
              });
              if (!res.ok || !(res.amount > 0)) continue;
              live = { cash: res.cash, positions: res.positions };
              executedNow.push({ ...s, status: 'executed' });
              newTrades.push({
                id: `tr_${now.getTime()}_${newTrades.length}`,
                at: now.getTime(),
                side: isBuyEvent(s) ? 'BUY' : 'SELL',
                ticker: s.ticker,
                track: s.track,
                amount: res.amount,
                price: s.price ?? priceMap[s.ticker] ?? 0,
                action: s.action,
              });
            }
            if (executedNow.length) {
              const navNow = GuruPickTripleEngine.fromState(configFor(prev), live.cash, live.positions).portfolioValue(priceMap);
              book = {
                ...prev.book,
                cash: live.cash,
                positions: live.positions,
                hwm: Math.max(prev.book.hwm, navNow),
                trades: [...prev.book.trades, ...newTrades].slice(-200),
                navHistory: appendNav(prev.book.navHistory, navNow),
              };
            }
          }

          const carried = prev.signals.map((s) =>
            s.status === 'pending' && s.day !== today ? { ...s, status: 'dismissed' as const } : s,
          );
          const mergedSignals = [
            ...executedNow,
            ...fresh.filter((f) => !executedNow.some((e) => e.key === f.key)),
            ...carried,
          ]
            .filter((s, i, arr) => arr.findIndex((x) => x.id === s.id) === i)
            .slice(0, 80);

          const info: ScanInfo = {
            at: now.getTime(),
            regime: regimeOf(m),
            vix: m.vix.price,
            btcRule: new BitcoinCyclePolicy().getActionForDate(now),
            leader: null,
            runnerUp: null,
            sectorScores: {},
            candidates: [],
            vaccinePool: [],
            offline: m.offline,
            nav: guruNav({ cash: book.cash, positions: book.positions }, priceMap),
          };

          update((cur) => ({ ...cur, book, signals: mergedSignals, scan: info }));

          if (executedNow.length) {
            setToast(
              prev.lang === 'ko'
                ? `${executedNow.length}건 집행했습니다`
                : `${executedNow.length} signal(s) executed`,
            );
          }
          return;
        }

        // ------------------------------------------------------------------
        // '13F 클론 + 방어·급락' 모드 — 기존 3중 엔진 대신 이 엔진만 돌린다.
        // ------------------------------------------------------------------
        if (prev.tuning.mode === 'THIRTEEN_F') {
          const now = new Date();
          const today = dayKey(now.getTime());
          const priceMap = pricesOf(m);
          const quotes: Record<string, TfQuoteView | undefined> = {};
          for (const [ticker, q] of Object.entries(m.quotes)) {
            if (q && q.price > 0) quotes[ticker] = { price: q.price, peak1y: q.peak1y, peakClose1y: q.peakClose1y };
          }
          const plan = planThirteenF({
            cash: prev.book.cash,
            positions: prev.book.positions,
            quotes,
            now,
          });
          const todayKeys = new Set(prev.signals.filter((s) => s.day === today).map((s) => s.key));
          const fresh: SignalItem[] = plan.signals
            .filter((s) => !todayKeys.has(signalKey({ track: s.track, ticker: s.ticker, action: s.action }, today)))
            .map((s, i) => toTfSignalItem(s, today, now.getTime() + i));

          let book = prev.book;
          const executedNow: SignalItem[] = [];
          if (prev.autoExecute && fresh.length) {
            let live = { cash: prev.book.cash, positions: prev.book.positions };
            const newTrades: TradeRecord[] = [];
            for (const s of fresh) {
              const res = applyTfSignal(live, {
                side: isBuyEvent(s) ? 'BUY' : 'SELL',
                track: s.track as 'TF_CLONE' | 'TF_DIP' | 'DEFENSE_PARKING',
                ticker: s.ticker,
                amount: s.amount ?? 0,
                price: s.price ?? priceMap[s.ticker] ?? 0,
                prices: priceMap,
                at: now.toISOString(),
              });
              if (!res.ok || !(res.amount > 0)) continue;
              live = { cash: res.cash, positions: res.positions };
              executedNow.push({ ...s, status: 'executed' });
              newTrades.push({
                id: `tr_${now.getTime()}_${newTrades.length}`,
                at: now.getTime(),
                side: isBuyEvent(s) ? 'BUY' : 'SELL',
                ticker: s.ticker,
                track: s.track,
                amount: res.amount,
                price: s.price ?? priceMap[s.ticker] ?? 0,
                action: s.action,
              });
            }
            if (executedNow.length) {
              const navNow = GuruPickTripleEngine.fromState(configFor(prev), live.cash, live.positions).portfolioValue(priceMap);
              book = {
                ...prev.book,
                cash: live.cash,
                positions: live.positions,
                hwm: Math.max(prev.book.hwm, navNow),
                trades: [...prev.book.trades, ...newTrades].slice(-200),
                navHistory: appendNav(prev.book.navHistory, navNow),
              };
            }
          }

          const carried = prev.signals.map((s) =>
            s.status === 'pending' && s.day !== today ? { ...s, status: 'dismissed' as const } : s,
          );
          const mergedSignals = [
            ...executedNow,
            ...fresh.filter((f) => !executedNow.some((e) => e.key === f.key)),
            ...carried,
          ]
            .filter((s, i, arr) => arr.findIndex((x) => x.id === s.id) === i)
            .slice(0, 80);

          const info: ScanInfo = {
            at: now.getTime(),
            regime: regimeOf(m),
            vix: m.vix.price,
            btcRule: new BitcoinCyclePolicy().getActionForDate(now),
            leader: null,
            runnerUp: null,
            sectorScores: {},
            candidates: [],
            vaccinePool: [],
            offline: m.offline,
            nav: tfNav({ cash: book.cash, positions: book.positions }, priceMap),
          };

          update((cur) => ({ ...cur, book, signals: mergedSignals, scan: info }));

          if (executedNow.length) {
            setToast(
              prev.lang === 'ko'
                ? `${executedNow.length}건 집행했습니다`
                : `${executedNow.length} signal(s) executed`,
            );
          }
          return;
        }

        const regime = regimeOf(m);
        const records = buildRecords(m);
        const cfg = configFor(prev);
        const sandbox = engineFromBook(prev);
        sandbox.refreshFromRawRecords(records);
        const candidates = sandbox.scorer.selectTopCandidates(records);
        const snapshots = buildSnapshots(m, candidates, regime);
        const now = new Date();
        const today = dayKey(now.getTime());
        const accrue = prev.book.lastAccrualDay !== today;
        const priceMap: Record<string, number> = {};
        for (const s of snapshots) priceMap[s.ticker] = s.price;

        // 버핏식 매도(5배 익절 · 고평가 절반 · 해자 붕괴)는 엔진이 끝마다 판정한다.
        // 2026-12-13 영구 보유 씨앗은 폐지 — 엔진 설정(foreverTechSeedRatio = 0)이 막는다.
        const year = now.getFullYear();
        const result = sandbox.step(
          snapshots,
          year,
          quarterLabelOf(now),
          isQuarterEnd(now),
          undefined,
          {
            accrueInterest: accrue,
            now,
          },
        );

        const todayKeys = new Set(prev.signals.filter((s) => s.day === today).map((s) => s.key));
        const fresh: SignalItem[] = result.events
          .filter(isActionable)
          .filter((e) => !todayKeys.has(signalKey(e, today)))
          .map((e, i) => toSignalItem(e, today, now.getTime() + i, priceMap));

        const executedNow: SignalItem[] = [];
        let book = prev.book;

        if (prev.autoExecute && fresh.length) {
          // 새 시그널만 실제 모의 계좌에 순서대로 집행한다(샌드박스 전체를 덮어쓰지 않는다).
          const live = engineFromBook(prev);
          const interest = accrue
            ? Number(result.events.find((e) => e.action === 'ACCRUE_INTEREST')?.amount ?? 0)
            : 0;
          live.cash += interest;
          const newTrades: TradeRecord[] = [];
          for (const s of fresh) {
            const r = live.applySignal(
              {
                track: s.track as Position['track'],
                ticker: s.ticker,
                action: s.action,
                amount: s.amount,
                price: s.price,
                assetClass: s.assetClass ?? 'EQUITY',
                sector: s.sector ?? 'GENERAL',
                stopLow: s.stopLow,
                step: s.step,
                reasonParams: s.reasonParams,
              },
              s.price ?? priceMap[s.ticker] ?? 0,
              priceMap,
            );
            if (!r.applied || r.amount <= 0) continue;
            executedNow.push({ ...s, status: 'executed' });
            newTrades.push({
              id: `tr_${now.getTime()}_${newTrades.length}`,
              at: now.getTime(),
              side: isBuyEvent(s) ? 'BUY' : 'SELL',
              ticker: s.ticker,
              track: s.track,
              amount: r.amount,
              price: s.price ?? priceMap[s.ticker] ?? 0,
              action: s.action,
            });
          }
          book = {
            ...prev.book,
            cash: live.cash,
            positions: live.positions,
            hwm: Math.max(prev.book.hwm, live.portfolioValue(priceMap)),
            trades: [...prev.book.trades, ...newTrades].slice(-200),
            lastAccrualDay: accrue ? today : prev.book.lastAccrualDay,
            navHistory: appendNav(prev.book.navHistory, live.portfolioValue(priceMap)),
          };
        } else {
          const interest = accrue
            ? Number(result.events.find((e) => e.action === 'ACCRUE_INTEREST')?.amount ?? 0)
            : 0;
          book = {
            ...prev.book,
            cash: prev.book.cash + interest,
            lastAccrualDay: accrue ? today : prev.book.lastAccrualDay,
            navHistory: appendNav(prev.book.navHistory, sandbox.portfolioValue(priceMap)),
          };
        }

        const carried = prev.signals.map((s) =>
          s.status === 'pending' && s.day !== today ? { ...s, status: 'dismissed' as const } : s,
        );
        const mergedSignals = [...executedNow, ...fresh.filter((f) => !executedNow.some((e) => e.key === f.key)), ...carried]
          .filter((s, i, arr) => arr.findIndex((x) => x.id === s.id) === i)
          .slice(0, 80);

        const info: ScanInfo = {
          at: now.getTime(),
          regime,
          vix: m.vix.price,
          btcRule: sandbox.btcPolicy.getActionForDate(now),
          leader: sandbox.sectorTracker.currentLeader,
          runnerUp: sandbox.sectorTracker.runnerUp,
          sectorScores: { ...sandbox.sectorTracker.sectorScores },
          candidates: candidates.slice(0, 14),
          vaccinePool: [...sandbox.vaccineMgr.vaccineTickers].sort(),
          offline: m.offline,
          nav: sandbox.portfolioValue(priceMap),
        };

        update((cur) => ({
          ...cur,
          book,
          signals: mergedSignals,
          scan: info,
        }));

        if (executedNow.length) {
          setToast(
            prev.lang === 'ko'
              ? `${executedNow.length}건 집행했습니다`
              : `${executedNow.length} signal(s) executed`,
          );
          // 자동 집행 + 자동 동기화가 켜져 있으면 종이 주문을 증권사로도 보낸다.
          if (prev.broker.autoSync && prev.broker.mirror && prev.pro) {
            for (const sig of executedNow) {
              await mirrorRef.current(sig, sig.amount ?? (sig.shares ?? 0) * (sig.price ?? 0));
            }
          }
        }
      } catch {
        setScanError('engine.scanFailed');
      } finally {
        setScanning(false);
        setMarketProgress(null);
      }
    },
    [applyMarket, scanning, setToast, update],
  );

  const dismissSignal = useCallback(
    (id: string) =>
      update((p) => ({
        ...p,
        signals: p.signals.map((s) => (s.id === id ? { ...s, status: 'dismissed' } : s)),
      })),
    [update],
  );

  const adapterFor = useCallback(
    (ticker: string): BrokerAdapter | null => {
      const b = stateRef.current.broker;
      // 국내 6자리는 KIS 만, 미국 티커는 연결된 쪽(Alpaca 우선)으로 보낸다.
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

  const mirrorToBroker = useCallback(
    async (signal: SignalItem, notional: number) => {
      const cur = stateRef.current;
      if (!cur.broker.mirror) return;
      if (!cur.pro) {
        setProModal('broker');
        return;
      }
      // 미세 변동 가드 — $50 미만이거나 계좌의 2% 미만인 매수는 수수료가 더 커서 보내지 않는다.
      const navUsd = engineFromBook(cur).portfolioValue(pricesOf(marketRef.current));
      const tooSmall = !(notional >= MIN_ORDER_USD) || (isBuyEvent(signal) && isDriftOrder(notional, navUsd));
      if (tooSmall) {
        setToast('broker.microSkipped');
        return;
      }
      const adapter = adapterFor(signal.ticker);
      if (!adapter) return;
      const intent: OrderIntent = {
        broker: adapter.broker,
        ticker: signal.ticker,
        side: isBuyEvent(signal) ? 'BUY' : 'SELL',
        notionalAmount: round2(notional),
        track: signal.track,
        reason: signal.action,
      };
      const live = adapter.broker === 'ALPACA_LIVE' || adapter.broker === 'KIS_LIVE';
      if (live) {
        setPendingOrder({ intent });
        return;
      }
      const result = await adapter.submitOrder(intent);
      setToast(result.message);
    },
    [adapterFor, setToast],
  );

  mirrorRef.current = mirrorToBroker;

  const executeSignal = useCallback(
    async (id: string) => {
      const cur = stateRef.current;
      const signal = cur.signals.find((s) => s.id === id && s.status === 'pending');
      if (!signal) return;
      const mkt = marketRef.current;
      const prices = pricesOf(mkt);
      const price = signal.price ?? mkt?.quotes[signal.ticker]?.price ?? 0;

      // 구루 모드 시그널 — 방어 슬리브(SGOV)까지 보는 자체 집행기를 쓴다.
      if (/^(BUY|SELL)_GURU_/.test(signal.action)) {
        const res = applyGuruSignal(
          { cash: cur.book.cash, positions: cur.book.positions },
          {
            side: isBuyEvent(signal) ? 'BUY' : 'SELL',
            track: signal.track as 'GURU_CLONE' | 'GURU_DEFENSE',
            ticker: signal.ticker,
            amount: signal.amount ?? 0,
            price,
            prices,
            at: new Date().toISOString(),
          },
        );
        if (!res.ok || !(res.amount > 0)) {
          setToast('signal.notApplied');
          return;
        }
        const guruTrade: TradeRecord = {
          id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          at: Date.now(),
          side: isBuyEvent(signal) ? 'BUY' : 'SELL',
          ticker: signal.ticker,
          track: signal.track,
          amount: res.amount,
          price,
          action: signal.action,
        };
        update((p) => ({
          ...p,
          book: {
            ...p.book,
            cash: res.cash,
            positions: res.positions,
            trades: [...p.book.trades, guruTrade].slice(-200),
            navHistory: appendNav(
              p.book.navHistory,
              GuruPickTripleEngine.fromState(configFor(p), res.cash, res.positions).portfolioValue(prices),
            ),
          },
          signals: p.signals.map((s) => (s.id === id ? { ...s, status: 'executed' } : s)),
        }));
        return;
      }

      // '13F 클론 + 방어·급락' 모드 시그널 — SGOV 대기 자금까지 보는 자체 집행기를 쓴다.
      if (/^(BUY|SELL)_TF_/.test(signal.action)) {
        const res = applyTfSignal(
          { cash: cur.book.cash, positions: cur.book.positions },
          {
            side: isBuyEvent(signal) ? 'BUY' : 'SELL',
            track: signal.track as 'TF_CLONE' | 'TF_DIP' | 'DEFENSE_PARKING',
            ticker: signal.ticker,
            amount: signal.amount ?? 0,
            price,
            prices,
            at: new Date().toISOString(),
          },
        );
        if (!res.ok || !(res.amount > 0)) {
          setToast('signal.notApplied');
          return;
        }
        const tfTrade: TradeRecord = {
          id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          at: Date.now(),
          side: isBuyEvent(signal) ? 'BUY' : 'SELL',
          ticker: signal.ticker,
          track: signal.track,
          amount: res.amount,
          price,
          action: signal.action,
        };
        update((p) => ({
          ...p,
          book: {
            ...p.book,
            cash: res.cash,
            positions: res.positions,
            trades: [...p.book.trades, tfTrade].slice(-200),
            navHistory: appendNav(
              p.book.navHistory,
              GuruPickTripleEngine.fromState(configFor(p), res.cash, res.positions).portfolioValue(prices),
            ),
          },
          signals: p.signals.map((s) => (s.id === id ? { ...s, status: 'executed' } : s)),
        }));
        return;
      }

      const engine = engineFromBook(cur);
      const applied = engine.applySignal(
        {
          track: signal.track as Position['track'],
          ticker: signal.ticker,
          action: signal.action,
          amount: signal.amount,
          price,
          assetClass: signal.assetClass ?? 'EQUITY',
          sector: signal.sector ?? 'GENERAL',
          stopLow: signal.stopLow,
          step: signal.step,
          reasonParams: signal.reasonParams,
        },
        price,
        prices,
      );
      if (!applied.applied || applied.amount <= 0) {
        setToast('signal.notApplied');
        return;
      }
      const trade: TradeRecord | null =
        applied.applied && applied.amount > 0
          ? {
              id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              at: Date.now(),
              side: isBuyEvent(signal) ? 'BUY' : 'SELL',
              ticker: signal.ticker,
              track: signal.track,
              amount: applied.amount,
              price,
              action: signal.action,
            }
          : null;

      update((p) => ({
        ...p,
        book: {
          ...p.book,
          cash: engine.cash,
          positions: engine.positions,
          trades: trade ? [...p.book.trades, trade].slice(-200) : p.book.trades,
          navHistory: appendNav(p.book.navHistory, engine.portfolioValue(prices)),
        },
        signals: p.signals.map((s) => (s.id === id ? { ...s, status: 'executed' } : s)),
      }));

      if (trade) await mirrorToBroker(signal, applied.amount);
    },
    [mirrorToBroker, setToast, update],
  );

  const executeAll = useCallback(async () => {
    const ids = stateRef.current.signals.filter((s) => s.status === 'pending').map((s) => s.id);
    for (const id of ids) {
      // stateRef 가 갱신되므로 순차 집행이 안전하다.
      await executeSignal(id);
    }
  }, [executeSignal]);

  const loadSample = useCallback(() => {
    const q = (t: string) => market?.quotes[t]?.price ?? fallbackPrice(t);
    // 매수 원금은 3만/0.9만/0.8만/1.1만 달러. 수량은 '진입가'로 나눠 지금 평가액이 손익을 보여 주게 한다.
    const lots: { track: Position['track']; ticker: string; sector: string; notional: number; entryMult: number; stopMult?: number }[] = [
      { track: 'LONG_400X', ticker: 'NVDA', sector: 'SEMICONDUCTOR', notional: 30_000, entryMult: 0.72 },
      { track: 'CRASH_BOUNCE', ticker: 'AMD', sector: 'SEMICONDUCTOR', notional: 9_000, entryMult: 1.22, stopMult: 0.86 },
      { track: 'PANDEMIC_VACCINE', ticker: 'PFE', sector: 'VACCINE_BIO', notional: 8_000, entryMult: 0.95 },
      { track: 'DEFENSE_PARKING', ticker: 'GLD', sector: 'DEFENSE', notional: 11_000, entryMult: 0.92 },
    ];
    const positions: Position[] = lots.map((l) =>
      samplePosition(
        l.track,
        l.ticker,
        l.sector,
        l.notional / (q(l.ticker) * l.entryMult),
        q(l.ticker) * l.entryMult,
        l.stopMult ? q(l.ticker) * l.stopMult : 0,
      ),
    );
    const nav = positions.reduce((s, p) => s + p.shares * q(p.ticker), 42_000);
    const history: NavPoint[] = Array.from({ length: 30 }, (_, i) => ({
      t: Date.now() - (29 - i) * 86_400_000,
      v: 94_000 + (nav - 94_000) * (i / 29) + Math.sin(i / 3) * 700,
    }));
    update((p) => ({
      ...p,
      book: {
        ...p.book,
        cash: 42_000,
        positions,
        hwm: nav,
        navHistory: history,
        trades: [
          { id: 'sample1', at: Date.now() - 20 * 86_400_000, side: 'BUY', ticker: 'NVDA', track: 'LONG_400X', amount: 30_000, price: q('NVDA') * 0.72, action: 'BUY_LONG_400X' },
          { id: 'sample2', at: Date.now() - 14 * 86_400_000, side: 'BUY', ticker: 'AMD', track: 'CRASH_BOUNCE', amount: 9_000, price: q('AMD') * 1.22, action: 'BUY_CRASH_BOUNCE' },
          { id: 'sample3', at: Date.now() - 9 * 86_400_000, side: 'BUY', ticker: 'PFE', track: 'PANDEMIC_VACCINE', amount: 8_000, price: q('PFE') * 0.95, action: 'ACCUMULATE_VACCINE_1' },
          { id: 'sample4', at: Date.now() - 5 * 86_400_000, side: 'BUY', ticker: 'GLD', track: 'DEFENSE_PARKING', amount: 11_000, price: q('GLD') * 0.92, action: 'GOLD_PARKING' },
        ],
      },
      autoExecute: false,
      signals: [],
    }));
    setToast('home.sampleNote');
  }, [market, setToast, update]);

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
        lastAccrualDay: '',
        foreverTechYear: 0,
      },
      signals: [],
      scan: null,
    }));
    setToast('settings.resetDone');
  }, [setToast, update]);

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
        kisUsCount: bal.positions.filter((p) => p.market === 'US').length,
        kisKrCount: bal.positions.filter((p) => p.market === 'KR').length,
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
    setToast('broker.cleared');
  }, [setToast, update]);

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

  const confirmPendingOrder = useCallback(async () => {
    const pending = pendingOrder;
    if (!pending) return;
    const adapter =
      pending.intent.broker.startsWith('ALPACA')
        ? new AlpacaByoAdapter(
            pending.intent.broker === 'ALPACA_LIVE' ? 'live' : 'paper',
            keys.alpacaKeyId,
            keys.alpacaSecret,
          )
        : new KisByoAdapter(
            pending.intent.broker === 'KIS_LIVE' ? 'real' : 'virtual',
            keys.kisAppKey,
            keys.kisAppSecret,
            keys.kisAccountNo,
            keys.kisProductCode || '01',
          );
    const result = await adapter.submitOrder(pending.intent);
    setPendingOrder(null);
    setToast(result.message);
  }, [keys, pendingOrder, setToast]);

  const cancelPendingOrder = useCallback(() => setPendingOrder(null), []);

  const runScenario = useCallback(
    (kind: 'pandemic' | 'long' | 'bounce' | 'overheat' | 'btc'): ScenarioResult => {
      const base = stateRef.current;
      const cfg = configFor(base);
      const engine = new GuruPickTripleEngine(cfg);
      const stamp = Date.now();
      const demoRecord = (
        ticker: string,
        sector: string,
        rel: [number, number, number, number],
      ) => ({
        ticker,
        assetClass: 'EQUITY' as const,
        sector,
        marketCap: 50_000_000_000,
        avgDailyDollarVol: 2_000_000_000,
        relStrength1m: rel[0],
        relStrength3m: rel[1],
        relStrength6m: rel[2],
        relStrength12m: rel[3],
        revenueGrowthYoy: 0.25,
        earningsGrowthYoy: 0.3,
        cashRunwayYears: 3.5,
        coreMoatIntact: true,
        isStructurallyBroken: false,
        isCoreAnchor: true,
      });
      const records = [
        demoRecord('NVDA', 'SEMICONDUCTOR', [0.2, 0.3, 0.35, 0.4]),
        demoRecord('AMD', 'SEMICONDUCTOR', [0.1, 0.15, 0.2, 0.25]),
        demoRecord('PFE', 'VACCINE_BIO', [0.02, 0.04, 0.05, 0.06]),
        demoRecord('IBIT', 'CRYPTO', [0.1, 0.2, 0.3, 0.4]),
      ];
      engine.refreshFromRawRecords(records);
      const baseSnap = {
        prevHigh: 0,
        recentLow: 0,
        ma20: 0,
        rsi14: 50,
        peakPrice1y: 0,
        fairValue: 0,
        qualityScore: 85,
        cashRunwayYears: 3.5,
        coreMoatIntact: true,
        isStructurallyBroken: false,
        yearsSinceLastPandemic: 6.8,
        narrativeHypeSpike: false,
        marketOverheat: false,
      };
      let snaps;
      if (kind === 'pandemic') {
        snaps = [{
          ...baseSnap,
          ticker: 'PFE', assetClass: 'EQUITY' as const, sector: 'VACCINE_BIO',
          price: 50, prevHigh: 49, recentLow: 45, ma20: 48, rsi14: 45,
          peakPrice1y: 60, fairValue: 55, qualityScore: 78,
          yearsSinceLastPandemic: 12.5,
        }];
      } else if (kind === 'long') {
        snaps = [{
          ...baseSnap,
          ticker: 'NVDA', assetClass: 'EQUITY' as const, sector: 'SEMICONDUCTOR',
          price: 80, prevHigh: 79, recentLow: 70, ma20: 76, rsi14: 55,
          peakPrice1y: 95, fairValue: 105,
        }];
      } else if (kind === 'bounce') {
        snaps = [{
          ...baseSnap,
          ticker: 'AMD', assetClass: 'EQUITY' as const, sector: 'SEMICONDUCTOR',
          price: 45, prevHigh: 44.5, recentLow: 44, ma20: 52, rsi14: 30,
          peakPrice1y: 100, fairValue: 45, qualityScore: 85, cashRunwayYears: 2,
        }];
      } else if (kind === 'overheat') {
        snaps = [{
          ...baseSnap,
          ticker: 'NVDA', assetClass: 'EQUITY' as const, sector: 'SEMICONDUCTOR',
          price: 80, prevHigh: 79, recentLow: 70, ma20: 76, rsi14: 55,
          peakPrice1y: 95, fairValue: 105, marketOverheat: true,
        }];
      } else {
        engine.positions = [
          { id: 'btc_demo', track: 'LONG_400X', ticker: 'IBIT', assetClass: 'CRYPTO_BTC', sector: 'CRYPTO', shares: 100, entryPrice: 50, stopLow: 0, trancheStep: 1 },
        ];
        engine.cash = 95_000;
        snaps = [{
          ...baseSnap,
          ticker: 'IBIT', assetClass: 'CRYPTO_BTC' as const, sector: 'CRYPTO',
          price: 66, prevHigh: 64, recentLow: 55, ma20: 62, rsi14: 60,
          peakPrice1y: 70, fairValue: 60,
        }];
      }
      const res = engine.step(snaps, 2026);
      const prices: Record<string, number> = {};
      for (const s of snaps) prices[s.ticker] = s.price;
      return {
        labelKey: `scenario.${kind}`,
        events: res.events.filter((e) => e.action !== 'ACCRUE_INTEREST'),
        nav: res.portfolioSummary.totalNav,
        cash: res.portfolioSummary.cash,
        summary: [
          `BTC ${res.year}: ${res.btcCycleRule}`,
          `${res.sectorLeadership.currentLeader ?? '—'} / ${res.sectorLeadership.runnerUp ?? '—'}`,
        ],
      };
    },
    [],
  );

  // ---- derived ----
  const prices = useMemo(() => pricesOf(market), [market]);
  const cfg = useMemo(() => configFor(state), [state]);
  const engine = useMemo(
    () => GuruPickTripleEngine.fromState(cfg, state.book.cash, state.book.positions),
    [cfg, state.book.cash, state.book.positions],
  );
  const nav = useMemo(() => engine.portfolioValue(prices), [engine, prices]);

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

  const allocation = useMemo(() => {
    const longV = engine.trackValue('LONG_400X', prices);
    const bounceV = engine.trackValue('CRASH_BOUNCE', prices);
    const vaxV = engine.trackValue('PANDEMIC_VACCINE', prices);
    const legacyForeverV = engine.trackValue('FOREVER_TECH', prices);
    // 13F 모드의 두 슬리브 — 대기 SGOV/GLD 는 기존 방어 트랙(DEFENSE_PARKING)에 들어간다.
    const tfCloneV = engine.trackValue('TF_CLONE', prices);
    const tfDipV = engine.trackValue('TF_DIP', prices);
    // 구루 모드의 두 슬리브 — 방어 슬리브(SGOV/GLD)는 별도 트랙으로 보여 준다.
    const guruCloneV = engine.trackValue('GURU_CLONE', prices);
    const guruDefenseV = engine.trackValue('GURU_DEFENSE', prices);
    const parkingV = engine.trackValue('DEFENSE_PARKING', prices) + engine.cash;
    const total = Math.max(1, nav);
    return [
      { track: 'LONG_400X', value: longV, pct: (longV / total) * 100, capPct: state.tuning.longMaxPct * 100 },
      { track: 'CRASH_BOUNCE', value: bounceV, pct: (bounceV / total) * 100, capPct: state.tuning.bounceMaxPct * 100 },
      { track: 'PANDEMIC_VACCINE', value: vaxV, pct: (vaxV / total) * 100, capPct: state.tuning.vaccineMaxPct * 100 },
      // 폐지된 영구 보유 트랙 — 옛 저장 포지션이 남아 있을 때만 주식 비중에 포함한다.
      ...(legacyForeverV > 0 ? [{ track: 'FOREVER_TECH', value: legacyForeverV, pct: (legacyForeverV / total) * 100 }] : []),
      ...(state.tuning.mode === 'THIRTEEN_F'
        ? [
            { track: 'TF_CLONE', value: tfCloneV, pct: (tfCloneV / total) * 100 },
            { track: 'TF_DIP', value: tfDipV, pct: (tfDipV / total) * 100 },
          ]
        : []),
      ...(state.tuning.mode === 'GURU'
        ? [
            { track: 'GURU_CLONE', value: guruCloneV, pct: (guruCloneV / total) * 100 },
            { track: 'GURU_DEFENSE', value: guruDefenseV, pct: (guruDefenseV / total) * 100 },
          ]
        : []),
      { track: 'DEFENSE_PARKING', value: parkingV, pct: (parkingV / total) * 100 },
    ];
  }, [engine, nav, prices, state.tuning]);

  const waterfall = useMemo(() => {
    const mmf = engine.positions
      .filter((p) => p.assetClass === 'CASH_MMF')
      .reduce((s, p) => s + p.shares, 0);
    const gold = engine.positions
      .filter((p) => p.assetClass === 'GOLD')
      .reduce((s, p) => s + p.shares * (prices[p.ticker] ?? p.entryPrice), 0);
    return { cash: engine.cash + mmf, gold };
  }, [engine, prices]);

  const regime: RegimeInfo = useMemo(
    () => (market ? regimeOf(market) : { regime: 'NORMAL', overheat: false, panic: false, spxVsMa200Pct: 0 }),
    [market],
  );

  const btcPolicy = useMemo(() => new BitcoinCyclePolicy(), []);
  const nowYear = new Date().getFullYear();
  const btcRule = btcPolicy.getActionForDate(new Date());
  const btcRow = useMemo(
    () => [0, 1, 2, 3].map((o) => ({ year: nowYear + o, action: btcPolicy.getActionForYear(nowYear + o) })),
    [btcPolicy, nowYear],
  );

  const pendingSignals = useMemo(
    () => state.signals.filter((s) => s.status === 'pending').sort((a, b) => b.at - a.at),
    [state.signals],
  );

  const presetId = useMemo(() => matchPreset(rulesOf(state.tuning)), [state.tuning]);

  const positionRows = useMemo(
    () =>
      state.book.positions.map((position) => {
        const price = prices[position.ticker] ?? position.entryPrice;
        const value = position.shares * (position.assetClass === 'CASH_MMF' ? 1 : price);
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
    pendingOrder,
    enginePaused: false,
    usdKrw: market?.usdKrw ?? DEFAULT_USD_KRW,
    openPro,
    closePro,
    setToast,
    setLang,
    setCurrency,
    acceptRisk,
    replayOnboarding,
    setPro,
    setTuning,
    applyPreset,
    setMode,
    mode: state.tuning.mode,
    setGuru,
    setGuruDefense,
    guru: guruById(state.tuning.guruId),
    guruId: state.tuning.guruId,
    guruDefensePct: state.tuning.guruDefensePct,
    setExecutionMode,
    setAutoExecute,
    detailTicker,
    openDetail,
    closeDetail,
    paperBuy,
    presetId,
    scan,
    refreshQuotes,
    executeSignal,
    executeAll,
    dismissSignal,
    loadSample,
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
    cancelPendingOrder,
    runScenario,
    nav,
    prices,
    todayPnl,
    totalReturnPct,
    allocation,
    waterfall,
    regime,
    btcRule,
    btcRow,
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
function clampPct(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** 모드별로 받아야 하는 시세 — 13F·구루 모드는 그 북의 종목 + SGOV/GLD 를 함께 받는다. */
function symbolsForMode(tuning: StrategyTuning, positions: Position[]): string[] {
  if (tuning.mode === 'THIRTEEN_F') return TF_TICKERS;
  if (tuning.mode === 'GURU') {
    const tickers = guruTickers(guruById(tuning.guruId), tuning.guruDefensePct);
    // 구루를 바꾼 직후에도 옛 종목을 팔 수 있도록 보유 종목 시세는 항상 포함한다.
    const held = positions.filter((p) => isGuruTrack(p.track)).map((p) => p.ticker);
    return [...new Set([...tickers, 'SGOV', 'GLD', ...held])];
  }
  return WATCHLIST;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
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

function toSignalItem(e: EngineEvent, day: string, at: number, prices: Record<string, number>): SignalItem {
  return {
    id: `sig_${at}_${Math.random().toString(36).slice(2, 7)}`,
    key: signalKey(e, day),
    at,
    day,
    track: String(e.track),
    ticker: e.ticker,
    action: e.action,
    amount: typeof e.amount === 'number' ? e.amount : undefined,
    price: typeof e.price === 'number' ? e.price : prices[e.ticker],
    shares: typeof e.shares === 'number' ? e.shares : undefined,
    pnlPct: typeof e.pnlPct === 'number' ? e.pnlPct : undefined,
    step: typeof e.step === 'number' ? e.step : undefined,
    reasonCode: typeof e.reasonCode === 'string' ? e.reasonCode : undefined,
    reasonParams: (e.reasonParams as Record<string, number | string> | undefined) ?? undefined,
    assetClass: typeof e.assetClass === 'string' ? e.assetClass : 'EQUITY',
    sector: typeof e.sector === 'string' ? e.sector : 'GENERAL',
    stopLow: typeof e.stopLow === 'number' ? e.stopLow : undefined,
    status: 'pending',
  };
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

function toTfSignalItem(s: TfSignal, day: string, at: number): SignalItem {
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
    pnlPct: s.pnlPct,
    reasonCode: s.reasonCode,
    reasonParams: s.reasonParams,
    assetClass: s.assetClass,
    sector: s.sector,
    status: 'pending',
  };
}

function samplePosition(
  track: Position['track'],
  ticker: string,
  sector: string,
  shares: number,
  entryPrice: number,
  stopLow = 0,
): Position {
  return {
    id: `sample_${ticker}_${track}`,
    track,
    ticker,
    assetClass: ticker === 'GLD' ? 'GOLD' : 'EQUITY',
    sector,
    shares,
    entryPrice,
    stopLow,
    trancheStep: 1,
  };
}

function fallbackPrice(ticker: string): number {
  const map: Record<string, number> = {
    NVDA: 186.4,
    AMD: 168.2,
    PFE: 26.8,
    GLD: 392.8,
    MSFT: 524.3,
    AAPL: 286.4,
    IBIT: 66.2,
  };
  return map[ticker] ?? 100;
}
