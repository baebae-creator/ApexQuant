/**
 * ApexQuant 무인 자동매매 CLI — GitHub Actions `.github/workflows/auto-trade.yml` 이 실행한다.
 *
 *   npx tsx scripts/auto_trade.ts
 *
 * 앱과 같은 구루 클론 엔진을 돌린다(다른 전략 없음).
 *
 * 읽는 환경변수(전부 GitHub Actions Secrets/Variables):
 *   GURU_ID          따라갈 구루 id (기본 buffett, 예: wood · simons · consensus · insider)
 *   ALLOC_PCT        내 자금 중 이 전략에 넣는 비율 % (기본 100, 나머지는 순수 현금)
 *   BROKER_PROVIDER  alpaca_paper | alpaca_live | kis_paper | kis_live   (기본 alpaca_paper)
 *   TRADE_MODE       DRY_RUN | LIVE                                     (기본 DRY_RUN)
 *   ALPACA_KEY_ID / ALPACA_SECRET_KEY
 *   KIS_APP_KEY / KIS_APP_SECRET / KIS_ACCOUNT_NO / KIS_PRODUCT_CODE(기본 01)
 *   TRADE_CAPITAL    (선택) 첫 실행 자본(USD). 없으면 브로커 현금을 쓴다.
 *   MAX_ORDER_USD    (선택) 1회 주문 상한(USD). 0 이면 엔진 상한만 적용.
 *   FORCE_RUN        (선택) 1 이면 장외·중복 슬롯 검사를 건너뛴다(수동 점검용).
 *   AUTO_TRADE_STATE (선택) 상태 파일 경로. 기본 .state/auto_trade.json
 *   STATE_SECRET     (선택) 넣으면 상태 파일을 암호화한다.
 *   SUMMARY_DETAIL   (선택) minimal 이면 요약에서 금액·종목을 감춘다.
 *
 * 비밀값은 절대 출력하지 않는다. 상태 파일에는 주문·포지션만 남는다.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadMarket } from '../src/lib/quotes';
import { AlpacaByoAdapter, KisByoAdapter } from '../src/lib/broker';
import type { BrokerAdapter, OrderIntent, OrderResult } from '../src/lib/broker';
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
import { DEFAULT_GURU_ID, GURU_IDS, clampGuruAllocation, guruById, guruTickers, normalizeGuruId } from '../src/data/gurus';
import { parseAutoTradeConfig, type AutoTradeConfig } from '../src/lib/autoTradeConfig';

const env = process.env;
const STATE_SECRET = env.STATE_SECRET ?? '';
const SUMMARY_DETAIL: 'full' | 'minimal' = (env.SUMMARY_DETAIL ?? '').toLowerCase() === 'minimal' ? 'minimal' : 'full';
/**
 * 저장소 설정(앱과 같은 모양) — 구루·투자 비중·리스크 가드.
 * 앱 엔진 화면/설정의 '설정 JSON 내보내기'가 이 파일에 그대로 붙는 형식을 만든다.
 */
function readRepoConfig(): Partial<AutoTradeConfig> {
  try {
    const raw = fs.readFileSync(path.join(process.cwd(), 'auto-trade.config.json'), 'utf8');
    return parseAutoTradeConfig(JSON.parse(raw)) ?? {};
  } catch {
    return {};
  }
}
const REPO_CONFIG = readRepoConfig();
const GURU_ID_RAW = normalizeGuruId((env.GURU_ID ?? REPO_CONFIG.guruId ?? DEFAULT_GURU_ID).trim());
const GURU_ID = GURU_IDS.includes(GURU_ID_RAW) ? GURU_ID_RAW : DEFAULT_GURU_ID;
const ALLOC_PCT = clampGuruAllocation(env.ALLOC_PCT ?? REPO_CONFIG.allocationPct ?? 100);
/** 리스크 가드 — Secret(STOP_LOSS_PCT / MDD_PCT)이 있으면 그쪽이 우선한다. */
const STOP_LOSS_PCT = numberOrNull(env.STOP_LOSS_PCT) ?? (REPO_CONFIG.risk?.stopLoss.enabled ? REPO_CONFIG.risk.stopLoss.pct : null);
const MDD_PCT = numberOrNull(env.MDD_PCT) ?? (REPO_CONFIG.risk?.mdd.enabled ? REPO_CONFIG.risk.mdd.pct : null);
const BASE_STATE_PATH = env.AUTO_TRADE_STATE || path.join('.state', 'auto_trade.json');
const STATE_PATH = STATE_SECRET ? `${BASE_STATE_PATH}.enc` : BASE_STATE_PATH;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 환경변수 숫자 — 비었거나 0 이하면 null(가드 끔). */
function numberOrNull(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function fail(message: string): never {
  const summary = env.GITHUB_STEP_SUMMARY;
  if (summary) {
    try {
      fs.appendFileSync(summary, `# ApexQuant guru auto-trade · ❌ FAILED\n\n${message}\n`);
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
  return value as TradeMode;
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
  if (!(adapter instanceof KisByoAdapter)) throw new Error(`지원하지 않는 브로커입니다: ${provider}`);
  const bal = await adapter.getBalance();
  if (!bal.ok || !bal.account) throw new Error(`KIS 잔고를 읽지 못했습니다: ${bal.error ?? 'unknown'}`);
  const rate = bal.account.usdKrw && bal.account.usdKrw > 0 ? bal.account.usdKrw : Number(env.USD_KRW || 0) || 1400;
  const usdCash = Number.isFinite(bal.account.usdCash) ? Number(bal.account.usdCash) : 0;
  const krwCash = (Number(bal.account.cash) || 0) / rate;
  const usdEval = Number.isFinite(bal.account.usdEvaluation) ? Number(bal.account.usdEvaluation) : 0;
  return {
    cashUsd: usdCash + krwCash,
    equityUsd: usdEval + usdCash + krwCash,
    positions: bal.positions
      .filter((p) => p.market === 'US')
      .map((p) => ({
        ticker: p.ticker,
        qty: p.qty,
        avgPrice: p.avgPrice,
        marketValue: p.marketValue,
      })),
  };
}

// ---------------------------------------------------------------------------
// 상태 파일 — 선택적으로 암호화(STATE_SECRET)
// ---------------------------------------------------------------------------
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

function readState(): AutoTradeState | null {
  try {
    const raw = fs.readFileSync(STATE_PATH, 'utf8');
    const parsed = JSON.parse(STATE_SECRET ? decryptState(raw) : raw) as AutoTradeState;
    return parsed?.version === 2 ? parsed : null;
  } catch {
    return null;
  }
}

function writeState(state: AutoTradeState): void {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  const json = `${JSON.stringify(state, null, 2)}\n`;
  fs.writeFileSync(`${STATE_PATH}.tmp`, STATE_SECRET ? encryptState(json) : json, 'utf8');
  fs.renameSync(`${STATE_PATH}.tmp`, STATE_PATH);
}

/** 구루 북 종목 + 보유 종목의 실시간 시세 — 하나라도 비면 주문하지 않는다. */
async function fetchMarket(symbols: string[]) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const market = await loadMarket(symbols, { force: true, light: false });
    if (!market.offline) {
      const missing = symbols.filter((t) => {
        const q = market.quotes[t];
        return !q || q.source !== 'yahoo' || !(q.price > 0);
      });
      if (missing.length) throw new Error(`Yahoo 시세가 비어 있습니다: ${missing.join(', ')}`);
      return market;
    }
    if (attempt === 0) {
      console.error('[warn] Yahoo 시세 일부 실패 — 8초 뒤 한 번 더 시도합니다.');
      await sleep(8000);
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

async function main(): Promise<void> {
  const provider = parseProvider(env.BROKER_PROVIDER);
  const tradeMode = parseMode(env.TRADE_MODE);
  const force = env.FORCE_RUN === '1' || env.FORCE_RUN === 'true';
  const now = new Date();
  const guru = guruById(GURU_ID);

  console.log(
    `ApexQuant guru auto-trade · guru=${guru.id} · alloc=${ALLOC_PCT}% · stopLoss=${STOP_LOSS_PCT ?? 'off'} · mdd=${MDD_PCT ?? 'off'} · provider=${provider} · mode=${tradeMode} · ${now.toISOString()}`,
  );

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
          '구루 클론으로 편입하려면 먼저 DRY_RUN 으로 상태를 만들거나, 보유를 정리한 뒤 다시 실행하세요.',
      );
    }
    const capital = broker?.cashUsd && broker.cashUsd > 0 ? broker.cashUsd : numberEnv('TRADE_CAPITAL', tradeMode === 'DRY_RUN' ? 100_000 : 0);
    if (!(capital > 0)) {
      fail('첫 실행 자본이 0입니다. TRADE_CAPITAL(USD) 을 넣거나 브로커에 현금이 있어야 합니다.');
    }
    state = emptyState(capital, now);
    console.log(SUMMARY_DETAIL === 'minimal' ? '[state] 새 상태 생성' : `[state] 새 상태 생성 · cash=$${capital.toFixed(2)}`);
  }

  const symbols = [
    ...new Set([
      ...guruTickers(guru, ALLOC_PCT),
      ...state.positions.map((p) => p.ticker),
      ...(broker?.positions.map((p) => p.ticker) ?? []),
    ]),
  ];
  const market = await fetchMarket(symbols);
  console.log(`[market] quotes=${Object.keys(market.quotes).length} · usdKrw=${market.usdKrw.toFixed(1)}`);

  const result = await runAutoTrade({
    now,
    provider,
    tradeMode,
    force,
    state,
    market,
    guru,
    allocationPct: ALLOC_PCT,
    risk: { stopLossPct: STOP_LOSS_PCT, mddPct: MDD_PCT },
    broker,
    adapter,
    submit: tradeMode === 'LIVE' && adapter ? (intent) => submitWithPolling(adapter, intent) : undefined,
    caps: {
      minOrderNotional: numberEnv('MIN_ORDER_USD', 10),
      maxOrderUsd: numberEnv('MAX_ORDER_USD', 0),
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
          guruId: report.guruId,
          allocationPct: report.allocationPct,
          provider: report.provider,
          mode: report.mode,
          session: report.session,
          signalCount: report.signals,
          positionCount: report.positions.length,
          intents: report.intents.map((i) => ({ side: i.side, status: i.status, ok: i.ok })),
          warningCount: report.warnings.length,
        }
      : {
          skipped: report.skipped,
          guruId: report.guruId,
          allocationPct: report.allocationPct,
          provider: report.provider,
          mode: report.mode,
          session: report.session,
          nav: report.nav,
          cash: report.cash,
          stockPct: report.stockPct,
          cashPct: report.cashPct,
          positions: report.positions.length,
          intents: report.intents.map((i) => ({
            side: i.side,
            ticker: i.ticker,
            notional: i.notional,
            status: i.status,
            orderId: i.orderId ?? null,
            ok: i.ok,
          })),
          warnings: report.warnings,
        };
  console.log(JSON.stringify(detail, null, 2));
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
