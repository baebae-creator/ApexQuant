/**
 * ApexQuant 무인 자동매매 CLI — GitHub Actions `.github/workflows/auto-trade.yml` 이 실행한다.
 *
 *   npx tsx scripts/auto_trade.ts
 *
 * 읽는 환경변수(전부 GitHub Actions Secrets/Variables):
 *   BROKER_PROVIDER  alpaca_paper | alpaca_live | kis_paper | kis_live   (기본 alpaca_paper)
 *   TRADE_MODE       DRY_RUN | LIVE                                     (기본 DRY_RUN)
 *   LIVE_CONFIRM     실계좌(*_live)에서 LIVE 주문에 필요한 명시 확인(1). 없으면 주문이 나가지 않는다.
 *   RISK_KILL_SWITCH 1 이면 모든 주문 차단(긴급 정지)
 *   MAX_DAILY_ORDERS / MAX_DAILY_NOTIONAL_USD / MAX_ORDER_QTY / MAX_ORDER_USD
 *   REQUIRE_ORDERABLE (기본 1) 실계좌에서 주문가능수량 확인 실패 시 주문 차단
 *   MAX_PRICE_BAND_PCT (기본 0.05) 기준가 대비 지정가 허용 폭
 *   KIS_PAPER_SELL_TR (선택) 모의계좌 미국 매도 TR 덮어쓰기(기본 VTTT1001U)
 *   ALPACA_KEY_ID / ALPACA_SECRET_KEY
 *   KIS_APP_KEY / KIS_APP_SECRET / KIS_ACCOUNT_NO / KIS_PRODUCT_CODE(기본 01)
 *   TRADE_CAPITAL    (선택) 첫 실행 자본(USD). 없으면 브로커 현금을 쓴다.
 *   MAX_ORDER_USD    (선택) 1회 주문 상한(USD). 0 이면 엔진 상한만 적용.
 *   FORCE_RUN        (선택) 1 이면 장외·중복 슬롯 검사를 건너뛴다(수동 점검용).
 *   AUTO_TRADE_STATE (선택) 상태 파일 경로. 기본 .state/auto_trade.json (올빵은 .state/auto_trade_allin.json)
 *   STRATEGY         (선택) TRIPLE(기본, 기존 엔진) | ALLIN(올빵 전략: 현금 0·과잉하락 매집·비트코인 사이클·팬데믹)
 *   SEC_USER_AGENT   (ALLIN) SEC 공시 재무 요청용 연락처 "영문이름 이메일"
 *   PANDEMIC_DECLARED(ALLIN, 선택) WHO 팬데믹 선언일 YYYY-MM-DD. 넣으면 30일 안에 백신 바스켓 매수
 *   VACCINE_TICKERS  (ALLIN, 선택) 백신 후보 쉼표 목록. 기본 MRNA,NVAX,BNTX,INO,VXRT
 *
 * 비밀값은 절대 출력하지 않는다. 상태 파일에는 주문·포지션만 남는다.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { UNIVERSE } from '../src/data/universe';
import { loadMarket } from '../src/lib/quotes';
import { AlpacaByoAdapter, KisByoAdapter } from '../src/lib/broker';
import { isLiveConfirmed, riskLimitsFromEnv, type RiskLimits } from '../src/lib/risk';
import type { BrokerAdapter, OrderIntent, OrderResult } from '../src/lib/broker';
import { emptyAllInState, renderAllInSummary, runAllIn, type AllInTradeState } from '../src/lib/autoTrade/allInRunner';
import { ALLIN_INFRA, ALLIN_RULES, ALLIN_VACCINES } from '../src/engine/allIn';
import type { Bars } from '../src/engine/bars';
import { fetchBarsLive } from './backtest/data';
import { fetchFundamentalsMap } from './backtest/fundamentals';
import {
  emptyState,
  renderSummary,
  runAutoTrade,
  type AutoTradeState,
  type BrokerProvider,
  type BrokerSnapshot,
  type RunReport,
  type TradeMode,
} from '../src/lib/autoTrade/runner';

const env = process.env;
const STATE_SECRET = env.STATE_SECRET ?? '';
const SUMMARY_DETAIL: 'full' | 'minimal' = (env.SUMMARY_DETAIL ?? '').toLowerCase() === 'minimal' ? 'minimal' : 'full';
const STRATEGY = (env.STRATEGY ?? 'TRIPLE').toUpperCase() === 'ALLIN' ? 'ALLIN' : 'TRIPLE';
const BASE_STATE_PATH = env.AUTO_TRADE_STATE || path.join('.state', STRATEGY === 'ALLIN' ? 'auto_trade_allin.json' : 'auto_trade.json');
const STATE_PATH = STATE_SECRET ? `${BASE_STATE_PATH}.enc` : BASE_STATE_PATH;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fail(message: string): never {
  const summary = env.GITHUB_STEP_SUMMARY;
  if (summary) {
    try {
      fs.appendFileSync(summary, `# ApexQuant auto-trade · ❌ FAILED\n\n${message}\n`);
    } catch {
      // 요약 파일을 못 써도 종료는 한다.
    }
  }
  console.error(`FAILED: ${message}`);
  process.exit(1);
}

function parseProvider(raw: string | undefined): BrokerProvider {
  const value = (raw ?? 'alpaca_paper').trim().toLowerCase();
  const allowed: BrokerProvider[] = ['alpaca_paper', 'alpaca_live', 'kis_paper', 'kis_live'];
  if (!allowed.includes(value as BrokerProvider)) {
    fail(`BROKER_PROVIDER 값이 올바르지 않습니다: '${value}' (${allowed.join(' / ')})`);
  }
  return value as BrokerProvider;
}

function parseMode(raw: string | undefined): TradeMode {
  const value = (raw ?? 'DRY_RUN').trim().toUpperCase();
  if (value !== 'DRY_RUN' && value !== 'LIVE') fail(`TRADE_MODE 은 DRY_RUN 또는 LIVE 입니다: '${value}'`);
  return value;
}

/** 실계좌 여부 — *_live 만 진짜 돈이 나간다. */
function isRealMoney(provider: BrokerProvider): boolean {
  return provider === 'kis_live' || provider === 'alpaca_live';
}

/**
 * LIVE 실행 확인 — 실계좌는 TRADE_MODE=LIVE 만으로는 부족하다.
 * (2026-12-14) TRADE_MODE 를 잘못 바꿔 실주문이 나가는 사고를 막는 두 번째 잠금장치.
 */
function riskFor(tradeMode: TradeMode, provider: BrokerProvider): { limits: RiskLimits; liveConfirmed: boolean; realMoney: boolean } {
  const limits = riskLimitsFromEnv(env);
  const confirmed = isLiveConfirmed(env);
  const realMoney = isRealMoney(provider);
  if (tradeMode === 'LIVE' && realMoney && !confirmed) {
    fail(
      `실계좌(${provider}) LIVE 주문은 명시적 확인이 필요합니다. ` +
        'GitHub Secrets 에 LIVE_CONFIRM=1 을 넣고 다시 실행하세요. (DRY_RUN 은 확인 없이 돌아갑니다)',
    );
  }
  if (tradeMode === 'LIVE' && !realMoney) {
    console.log(`[safe] ${provider} 는 모의계좌입니다 — 실주문이 아닙니다.`);
  }
  return { limits, liveConfirmed: confirmed, realMoney };
}

function numberEnv(name: string, fallback: number): number {
  const raw = env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function buildAdapter(provider: BrokerProvider): BrokerAdapter | null {
  if (provider.startsWith('alpaca')) {
    const keyId = env.ALPACA_KEY_ID ?? '';
    const secret = env.ALPACA_SECRET_KEY ?? '';
    if (!keyId || !secret) return null;
    return new AlpacaByoAdapter(provider === 'alpaca_live' ? 'live' : 'paper', keyId, secret);
  }
  const key = env.KIS_APP_KEY ?? '';
  const secret = env.KIS_APP_SECRET ?? '';
  const account = env.KIS_ACCOUNT_NO ?? '';
  if (!key || !secret || !account) return null;
  return new KisByoAdapter(
    provider === 'kis_live' ? 'real' : 'virtual',
    key,
    secret,
    account,
    env.KIS_PRODUCT_CODE || '01',
    (url, init) => fetch(url, init),
    env.KIS_PAPER_SELL_TR || '',
  );
}

/** 브로커가 말하는 현금·평가·보유 — LIVE 의 유일한 진실. */
async function readBrokerSnapshot(adapter: BrokerAdapter, provider: BrokerProvider): Promise<BrokerSnapshot> {
  if (adapter instanceof AlpacaByoAdapter) {
    const [account, positions] = await Promise.all([adapter.getAccount(), adapter.getPositions()]);
    if (!account.ok || !account.account) throw new Error(`Alpaca 계좌를 읽지 못했습니다: ${account.error ?? 'unknown'}`);
    if (!positions.ok) throw new Error(`Alpaca 보유를 읽지 못했습니다: ${positions.error ?? 'unknown'}`);
    return {
      cashUsd: account.account.cash,
      equityUsd: account.account.equity,
      positions: positions.positions.map((p) => ({
        ticker: p.symbol,
        qty: p.qty,
        avgPrice: p.avgEntryPrice,
        marketValue: p.marketValue,
      })),
    };
  }
  if (adapter instanceof KisByoAdapter) {
    const balance = await adapter.getBalance();
    if (!balance.ok || !balance.account) throw new Error(`KIS 잔고를 읽지 못했습니다: ${balance.error ?? 'unknown'}`);
    const usdCash = balance.account.usdCash ?? 0;
    const usdEval = balance.account.usdEvaluation ?? 0;
    for (const w of balance.warnings) console.error(`[warn] ${w}`);
    if (usdCash + usdEval <= 0) {
      throw new Error(
        'KIS 해외(미국) 예수금·평가가 0입니다. KIS 앱에서 달러로 환전했는지, 해외주식 서비스가 신청됐는지 확인하세요.',
      );
    }
    return {
      cashUsd: usdCash,
      equityUsd: usdCash + usdEval,
      positions: balance.positions
        .filter((p) => p.market === 'US')
        .map((p) => ({ ticker: p.ticker, qty: p.qty, avgPrice: p.avgPrice, marketValue: p.marketValue })),
    };
  }
  throw new Error(`지원하지 않는 브로커: ${provider}`);
}

function readState(): AutoTradeState | null {
  const parse = (json: string): AutoTradeState | null => {
    try {
      const parsed = JSON.parse(json) as AutoTradeState;
      if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.positions)) return null;
      return { ...emptyState(0), ...parsed, version: 1 };
    } catch {
      return null;
    }
  };
  try {
    const raw = fs.readFileSync(STATE_PATH, 'utf8');
    const state = parse(STATE_SECRET ? decryptState(raw) : raw);
    if (state) return state;
  } catch {
    // 다음 경로(암호화 전 평문 파일)를 시도한다.
  }
  if (STATE_SECRET && STATE_PATH !== BASE_STATE_PATH) {
    try {
      const plain = fs.readFileSync(BASE_STATE_PATH, 'utf8');
      const migrated = parse(plain);
      if (migrated) console.error('[state] 기존 평문 상태를 읽어 암호화 상태로 이어갑니다.');
      return migrated;
    } catch {
      return null;
    }
  }
  return null;
}

function writeState(state: AutoTradeState): void {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  const json = `${JSON.stringify(state, null, 2)}\n`;
  const payload = STATE_SECRET ? encryptState(json) : json;
  const tmp = `${STATE_PATH}.tmp`;
  fs.writeFileSync(tmp, payload, 'utf8');
  fs.renameSync(tmp, STATE_PATH);
  // STATE_SECRET 을 나중에 켠 경우, 평문 파일이 캐시에 남지 않게 지운다.
  if (STATE_SECRET && STATE_PATH !== BASE_STATE_PATH) {
    try {
      fs.rmSync(BASE_STATE_PATH, { force: true });
    } catch {
      // 무시
    }
  }
}

/** 공개 저장소의 Actions 캐시는 누구나 내려받을 수 있다 — 상태는 STATE_SECRET 으로 암호화한다. */
function encryptState(plain: string): string {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(STATE_SECRET, salt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return JSON.stringify({
    v: 1,
    alg: 'aes-256-gcm',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  });
}

function decryptState(raw: string): string {
  const envlp = JSON.parse(raw) as { salt: string; iv: string; tag: string; data: string };
  const salt = Buffer.from(envlp.salt, 'base64');
  const iv = Buffer.from(envlp.iv, 'base64');
  const key = crypto.scryptSync(STATE_SECRET, salt, 32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(Buffer.from(envlp.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(envlp.data, 'base64')), decipher.final()]).toString('utf8');
}

async function fetchMarket() {
  attemptLoop: for (let attempt = 0; attempt < 2; attempt++) {
    const market = await loadMarket(
      UNIVERSE.map((u) => u.ticker),
      { force: true, light: false },
    );
    if (!market.offline) {
      const missing = UNIVERSE.filter((u) => {
        const q = market.quotes[u.ticker];
        return !q || q.source !== 'yahoo' || !(q.price > 0);
      }).map((u) => u.ticker);
      if (missing.length) throw new Error(`Yahoo 시세가 비어 있습니다: ${missing.join(', ')}`);
      if (market.spx.source !== 'yahoo' || market.vix.source !== 'yahoo') {
        throw new Error('S&P500 / VIX 시세를 받지 못했습니다.');
      }
      return market;
    }
    if (attempt === 0) {
      console.error('[warn] Yahoo 시세 일부 실패 — 8초 뒤 한 번 더 시도합니다.');
      await sleep(8000);
      continue attemptLoop;
    }
  }
  throw new Error('Yahoo 시세를 받지 못했습니다(부분 실패 또는 차단). 시세 없는 상태로는 주문하지 않습니다.');
}

/** Alpaca 시장가 주문은 몇 초 안에 체결된다 — 체결가를 확인해 로그에 남긴다. */
async function submitWithPolling(adapter: BrokerAdapter, intent: OrderIntent): Promise<OrderResult> {
  const result = await adapter.submitOrder(intent);
  if (!(result.ok && result.orderId && adapter instanceof AlpacaByoAdapter)) return result;
  for (let i = 0; i < 6; i++) {
    await sleep(1000);
    const order = await adapter.getOrder(result.orderId);
    if (!order.ok || !order.order) break;
    if (order.order.status === 'filled') {
      return {
        ...result,
        qty: order.order.filledQty || result.qty,
        price: order.order.filledAvgPrice || result.price,
        notional:
          order.order.filledQty && order.order.filledAvgPrice
            ? Math.round(order.order.filledQty * order.order.filledAvgPrice * 100) / 100
            : result.notional,
        message: `Alpaca filled ${order.order.filledQty} @ $${order.order.filledAvgPrice.toFixed(2)}.`,
      };
    }
    if (['canceled', 'expired', 'rejected'].includes(order.order.status)) {
      return { ...result, ok: false, status: 'REJECTED', message: `Alpaca order ${order.order.status}.` };
    }
  }
  return { ...result, message: `${result.message} (체결 확인 대기 — 다음 실행에서 잔고로 확인)` };
}

// ---------------------------------------------------------------------------
// 올빵 전략(STRATEGY=ALLIN)
// ---------------------------------------------------------------------------
function readAllInState(): AllInTradeState | null {
  try {
    const raw = fs.readFileSync(STATE_PATH, 'utf8');
    const parsed = JSON.parse(STATE_SECRET ? decryptState(raw) : raw) as AllInTradeState;
    return parsed?.version === 2 && parsed.strategy === 'ALLIN' ? parsed : null;
  } catch {
    return null;
  }
}

function writeAllInState(state: AllInTradeState): void {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  const json = `${JSON.stringify(state, null, 2)}\n`;
  fs.writeFileSync(`${STATE_PATH}.tmp`, STATE_SECRET ? encryptState(json) : json, 'utf8');
  fs.renameSync(`${STATE_PATH}.tmp`, STATE_PATH);
}

async function mainAllIn(): Promise<void> {
  const provider = parseProvider(env.BROKER_PROVIDER);
  const tradeMode = parseMode(env.TRADE_MODE);
  const force = env.FORCE_RUN === '1' || env.FORCE_RUN === 'true';
  const now = new Date();
  console.log(`ApexQuant 올빵 전략 · provider=${provider} · mode=${tradeMode} · ${now.toISOString()}`);

  const adapter = buildAdapter(provider);
  if (tradeMode === 'LIVE' && !adapter) fail('LIVE 실행인데 브로커 키가 없습니다.');
  const broker = tradeMode === 'LIVE' ? await readBrokerSnapshot(adapter!, provider) : null;

  let state = readAllInState();
  if (!state) {
    if (broker && broker.positions.length > 0) {
      fail(`올빵 상태 파일이 없는데 브로커에 보유 ${broker.positions.length}종목이 있습니다. 어떤 트랙인지 알 수 없어 자동 편입하지 않습니다. 먼저 DRY_RUN 으로 확인하거나 보유를 정리하세요.`);
    }
    const capital = broker?.cashUsd && broker.cashUsd > 0 ? broker.cashUsd : numberEnv('TRADE_CAPITAL', tradeMode === 'DRY_RUN' ? 100_000 : 0);
    if (!(capital > 0)) fail('첫 실행 자본이 0입니다. TRADE_CAPITAL(USD) 을 넣거나 브로커에 현금이 있어야 합니다.');
    state = emptyAllInState(capital, now);
  }

  // 일봉(1년 반) · 비트코인 · 재무
  const vaccines = (env.VACCINE_TICKERS || ALLIN_VACCINES.join(',')).split(",").map((s: string) => s.trim().toUpperCase()).filter(Boolean);
  const from = new Date(now.getTime() - 550 * 86_400_000).toISOString().slice(0, 10);
  const symbols = [...new Set([ALLIN_RULES.parkTicker, 'IBIT', ...ALLIN_INFRA, ...vaccines])];
  const bars: Record<string, Bars> = {};
  const prices: Record<string, number> = {};
  const missing: string[] = [];
  for (const s of symbols) {
    const b = await fetchBarsLive(s, from);
    if (!b || !b.dates.length) {
      missing.push(s);
      continue;
    }
    bars[s] = b;
    prices[s] = b.close[b.close.length - 1];
  }
  if (!bars[ALLIN_RULES.parkTicker]) fail('SPY 시세를 받지 못했습니다. 시세 없이 주문하지 않습니다.');
  if (missing.length) console.error(`[warn] 시세 없음: ${missing.join(', ')}`);
  const btc = await fetchBarsLive('BTC-USD', from);
  const fundamentals = await fetchFundamentalsMap(ALLIN_INFRA).catch((e) => {
    console.error(`[warn] SEC 재무를 받지 못했습니다(${String(e)}). 오늘은 주식 매집 판단을 하지 않습니다.`);
    return { data: {}, missing: ALLIN_INFRA };
  });

  const pandemic = env.PANDEMIC_DECLARED && /^\d{4}-\d{2}-\d{2}$/.test(env.PANDEMIC_DECLARED) ? [env.PANDEMIC_DECLARED] : [];
  const risk = riskFor(tradeMode, provider);
  const result = await runAllIn({
    now,
    provider,
    tradeMode,
    force,
    state,
    market: { bars, fundamentals: fundamentals.data, btc, prices },
    broker,
    adapter,
    submit: tradeMode === 'LIVE' && adapter ? (intent) => submitWithPolling(adapter, intent) : undefined,
    caps: { minOrderNotional: risk.limits.minOrderNotionalUsd, maxOrderUsd: risk.limits.maxOrderNotionalUsd },
    risk,
    rules: { pandemics: [...ALLIN_RULES.pandemics, ...pandemic] },
    vaccines,
    log: SUMMARY_DETAIL === 'minimal' ? () => undefined : (line) => console.log(line),
  });
  writeAllInState(result.state);
  const summary = renderAllInSummary(result.report);
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `${summary}\n`);
}

async function main(): Promise<void> {
  if (STRATEGY === 'ALLIN') return mainAllIn();
  const provider = parseProvider(env.BROKER_PROVIDER);
  const tradeMode = parseMode(env.TRADE_MODE);
  const force = env.FORCE_RUN === '1' || env.FORCE_RUN === 'true';
  const now = new Date();

  console.log(`ApexQuant auto-trade · provider=${provider} · mode=${tradeMode} · ${now.toISOString()}`);

  const adapter = buildAdapter(provider);
  if (tradeMode === 'LIVE' && !adapter) {
    fail(
      provider.startsWith('alpaca')
        ? 'LIVE 실행인데 ALPACA_KEY_ID / ALPACA_SECRET_KEY 가 없습니다.'
        : 'LIVE 실행인데 KIS_APP_KEY / KIS_APP_SECRET / KIS_ACCOUNT_NO 가 없습니다.',
    );
  }

  let broker: BrokerSnapshot | null = null;
  if (tradeMode === 'LIVE') {
    broker = await readBrokerSnapshot(adapter!, provider);
    console.log(
      SUMMARY_DETAIL === 'minimal'
        ? `[broker] positions=${broker.positions.length}`
        : `[broker] cash=$${broker.cashUsd.toFixed(2)} equity=$${broker.equityUsd.toFixed(2)} positions=${broker.positions.length}`,
    );
  }

  let state = readState();
  if (!state) {
    if (broker && broker.positions.length > 0) {
      fail(
        `상태 파일이 없는데 브로커에 보유 ${broker.positions.length}종목이 있습니다. ` +
          '어떤 트랙(5x Long/급락반등/백신)인지 알 수 없어 자동 편입하지 않습니다. ' +
          '먼저 DRY_RUN 으로 상태를 만들거나, 보유를 정리한 뒤 다시 실행하세요.',
      );
    }
    const capital = broker?.cashUsd && broker.cashUsd > 0 ? broker.cashUsd : numberEnv('TRADE_CAPITAL', tradeMode === 'DRY_RUN' ? 100_000 : 0);
    if (!(capital > 0)) {
      fail('첫 실행 자본이 0입니다. TRADE_CAPITAL(USD) 을 넣거나 브로커에 현금이 있어야 합니다.');
    }
    state = emptyState(capital, now);
    console.log(SUMMARY_DETAIL === 'minimal' ? '[state] 새 상태 생성' : `[state] 새 상태 생성 · cash=$${capital.toFixed(2)}`);
  }

  const market = await fetchMarket();
  console.log(`[market] quotes=${Object.keys(market.quotes).length} · usdKrw=${market.usdKrw.toFixed(1)}`);
  const risk = riskFor(tradeMode, provider);
  console.log(
    `[risk] min=$${risk.limits.minOrderNotionalUsd} max=$${risk.limits.maxOrderNotionalUsd || '—'} · ` +
      `daily=${risk.limits.maxDailyOrders}건/$${risk.limits.maxDailyNotionalUsd || '—'} · ` +
      `kill=${risk.limits.killSwitch ? 'ON' : 'off'} · confirmed=${risk.liveConfirmed ? 'yes' : 'no'}`,
  );
  const result = await runAutoTrade({
    now,
    provider,
    tradeMode,
    force,
    state,
    market,
    broker,
    adapter,
    submit: tradeMode === 'LIVE' && adapter ? (intent) => submitWithPolling(adapter, intent) : undefined,
    risk,
    caps: {
      minOrderNotional: risk.limits.minOrderNotionalUsd,
      maxOrderUsd: risk.limits.maxOrderNotionalUsd,
    },
    log: SUMMARY_DETAIL === 'minimal' ? () => undefined : (line) => console.log(line),
  });

  writeState(result.state);
  const summary = renderSummary(result.report, SUMMARY_DETAIL);
  if (env.GITHUB_STEP_SUMMARY) {
    try {
      fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `${summary}\n`);
    } catch (e) {
      console.error(`[warn] step summary 쓰기 실패: ${(e as Error).message}`);
    }
  }
  if (env.GITHUB_OUTPUT) {
    try {
      fs.appendFileSync(
        env.GITHUB_OUTPUT,
        `skipped=${result.report.skipped ? 'true' : 'false'}\nintents=${result.report.intents.length}\nnav=${result.report.nav}\n`,
      );
    } catch {
      // 무시
    }
  }

  const report: RunReport = result.report;
  const detail =
    SUMMARY_DETAIL === 'minimal'
      ? {
          skipped: report.skipped,
          provider: report.provider,
          mode: report.mode,
          session: report.session,
          eventCount: report.events,
          positionCount: report.positions.length,
          intents: report.intents.map((i) => ({ side: i.side, status: i.status, ok: i.ok })),
          rejected: report.rejectedOrders.map((r) => ({ side: r.side, code: r.code })),
          warningCount: report.warnings.length,
        }
      : {
          skipped: report.skipped,
          provider: report.provider,
          mode: report.mode,
          session: report.session,
          nav: report.nav,
          cash: report.cash,
          positions: report.positions.length,
          intents: report.intents.map((i) => ({
            side: i.side,
            ticker: i.ticker,
            notional: i.notional,
            status: i.status,
            orderId: i.orderId ?? null,
            ok: i.ok,
          })),
          rejectedOrders: report.rejectedOrders,
          risk: result.state.risk ?? null,
          warnings: report.warnings,
        };
  console.log(JSON.stringify(detail, null, 2));
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
