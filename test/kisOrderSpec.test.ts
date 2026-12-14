/// <reference types="node" />
/**
 * KIS 주문 스펙 정합성 — 공식 샘플(koreainvestment/open-trading-api)의 TR·필드와 대조.
 *
 *   해외주식 주문   : 실전 TTTT1002U(매수)/TTTT1006U(매도), 모의 VTTT1002U/VTTT1001U, ORD_DVSN 00(지정가)
 *   해외 주문가능   : GET /trading/inquire-psamount (TTTS3007R / VTTS3007R)
 *   국내 주문       : order-cash TTTC0012U(매수)/TTTC0011U(매도), EXCG_ID_DVSN_CD=KRX, 매도 SLL_TYPE=01
 *   국내 주문가능   : GET /trading/inquire-psbl-order (TTTC8908R / VTTC8908R)
 *   해외 미체결     : GET /trading/inquire-nccs (TTTS3018R / VTTS3018R)
 *
 * 코드는 복사하지 않았다(라이선스 파일 없음). TR·필드 이름만 스펙으로 쓴다.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KisByoAdapter, KIS_US_ORDER_TR, usOrderTrId } from '../src/lib/broker/kis';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function fakeKis(opts: { psamount?: 'ok' | 'fail' | 'missing'; psamountQty?: number; psblQty?: number; nccsRows?: unknown[] } = {}) {
  const calls: Call[] = [];
  const fetchImpl = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const u = new URL(url);
    const headers = Object.fromEntries(
      Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), String(v)]),
    );
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ url, method: String(init.method ?? 'GET'), headers, body });

    if (u.pathname === '/oauth2/tokenP') return json({ access_token: 'tok', expires_in: 86400 });
    if (u.pathname === '/uapi/overseas-price/v1/quotations/price') {
      return json({ rt_cd: '0', output: { last: '100', base: '99' } });
    }
    if (u.pathname === '/uapi/overseas-stock/v1/trading/inquire-psamount') {
      if (opts.psamount === 'fail') return json({ rt_cd: '1', msg_cd: 'EGW00201', msg1: '조회 실패' });
      if (opts.psamount === 'missing') return json({ rt_cd: '0', output: { tr_crcy_cd: 'USD' } });
      const qty = String(opts.psamountQty ?? 10);
      return json({
        rt_cd: '0',
        output: {
          tr_crcy_cd: 'USD',
          ord_psbl_qty: qty,
          echm_af_ord_psbl_qty: '99',
          max_ord_psbl_qty: qty,
          ovrs_ord_psbl_amt: '1000',
          exrt: '1400',
        },
      });
    }
    if (u.pathname === '/uapi/domestic-stock/v1/trading/inquire-psbl-order') {
      const qty = String(opts.psblQty ?? 5);
      return json({ rt_cd: '0', output: { nrcvb_buy_qty: qty, max_buy_qty: qty, nrcvb_buy_amt: '350000' } });
    }
    if (u.pathname === '/uapi/overseas-stock/v1/trading/inquire-nccs') {
      return json({ rt_cd: '0', output: opts.nccsRows ?? [], ctx_area_fk200: '', ctx_area_nk200: '' });
    }
    if (u.pathname === '/uapi/overseas-stock/v1/trading/inquire-balance') {
      return json({
        rt_cd: '0',
        output1: [{ ovrs_pdno: 'AAPL', ovrs_cblc_qty: '5', ovrs_stck_evlu_amt: '500', pchs_avg_pric: '90' }],
        output2: [{}],
        ctx_area_fk200: '',
        ctx_area_nk200: '',
      });
    }
    if (u.pathname === '/uapi/domestic-stock/v1/quotations/inquire-price') {
      return json({ rt_cd: '0', output: { stck_prpr: '70000' } });
    }
    if (u.pathname === '/uapi/hashkey') return json({ HASH: 'h1' });
    if (u.pathname === '/uapi/overseas-stock/v1/trading/order') return json({ rt_cd: '0', output: { ODNO: 'US-1' } });
    if (u.pathname === '/uapi/domestic-stock/v1/trading/order-cash') return json({ rt_cd: '0', output: { ODNO: 'KR-1' } });
    return json({ rt_cd: '1', msg1: `unexpected ${u.pathname}` }, 404);
  };
  return { calls, fetchImpl };
}

const order = { ticker: 'AAPL', side: 'BUY' as const, notionalAmount: 500, track: 'LONG_400X', reason: 'BUY_LONG_400X' };

test('TR 표: 미국 해외주식 매수/매도 — 실전 TTTT1002U·TTTT1006U, 모의 VTTT1002U·VTTT1001U', () => {
  assert.deepEqual(KIS_US_ORDER_TR.real, { BUY: 'TTTT1002U', SELL: 'TTTT1006U' });
  assert.deepEqual(KIS_US_ORDER_TR.virtual, { BUY: 'VTTT1002U', SELL: 'VTTT1001U' });
  assert.equal(usOrderTrId('real', 'SELL'), 'TTTT1006U');
  assert.equal(usOrderTrId('virtual', 'SELL'), 'VTTT1001U');
  // 모의 매도만 덮어쓸 수 있다(공식 샘플의 V 치환 표기와 엇갈리는 지점 대비)
  assert.equal(usOrderTrId('virtual', 'SELL', 'VTTT1006U'), 'VTTT1006U');
  assert.equal(usOrderTrId('virtual', 'BUY', 'VTTT1006U'), 'VTTT1002U');
  assert.equal(usOrderTrId('virtual', 'SELL', 'nonsense'), 'VTTT1001U');
});

test('psamount 조회: TR·파라미터가 스펙과 같고 주문가능수량 필드를 읽는다', async () => {
  const { fetchImpl, calls } = fakeKis({ psamountQty: 7 });
  const k = new KisByoAdapter('real', 'app', 'secret', '12345678-01', '01', fetchImpl);
  const r = await k.getOrderableQty({ ticker: 'AAPL', side: 'BUY', price: 100 });
  assert.equal(r.ok, true);
  assert.equal(r.info?.qty, 7);
  assert.equal(r.info?.exchange, 'NASD');
  assert.match(String(r.info?.source), /psamount:ord_psbl_qty/);

  const call = calls.find((c) => c.url.includes('inquire-psamount'))!;
  assert.equal(call.method, 'GET');
  assert.equal(call.headers.tr_id, 'TTTS3007R');
  assert.equal(call.url.includes('CANO=12345678'), true);
  assert.equal(call.url.includes('ACNT_PRDT_CD=01'), true);
  assert.equal(call.url.includes('OVRS_EXCG_CD=NASD'), true);
  assert.equal(call.url.includes('ITEM_CD=AAPL'), true);
  assert.equal(call.url.includes('OVRS_ORD_UNPR=100.00'), true);
});

test('psamount 모의계좌는 VTTS3007R', async () => {
  const { fetchImpl, calls } = fakeKis();
  const k = new KisByoAdapter('virtual', 'app', 'secret', '12345678-01', '01', fetchImpl);
  await k.getOrderableQty({ ticker: 'AAPL', side: 'BUY', price: 100 });
  const call = calls.find((c) => c.url.includes('inquire-psamount'))!;
  assert.equal(call.headers.tr_id, 'VTTS3007R');
});

test('주문가능수량 초과면 주문을 보내지 않는다(실계좌)', async () => {
  const { fetchImpl, calls } = fakeKis({ psamountQty: 3 }); // 5주 요청 vs 3주 가능
  const k = new KisByoAdapter('real', 'app', 'secret', '12345678-01', '01', fetchImpl);
  const r = await k.submitOrder({ ...order, broker: 'KIS_LIVE', notionalAmount: 500 }); // price 100 → 5주
  assert.equal(r.ok, false);
  assert.equal(r.status, 'REJECTED');
  assert.match(r.message, /주문가능수량 초과/);
  assert.match(r.message, /3/);
  assert.equal(calls.some((c) => c.url.includes('/trading/order')), false, '주문 API 가 호출되면 안 된다');
});

test('실계좌에서 주문가능수량을 못 읽으면 주문을 막는다(모의계좌는 통과)', async () => {
  const real = fakeKis({ psamount: 'fail' });
  const kr = new KisByoAdapter('real', 'app', 'secret', '12345678-01', '01', real.fetchImpl);
  const blocked = await kr.submitOrder({ ...order, broker: 'KIS_LIVE' });
  assert.equal(blocked.ok, false);
  assert.match(blocked.message, /주문가능수량을 확인하지 못해/);

  const virt = fakeKis({ psamount: 'fail' });
  const kv = new KisByoAdapter('virtual', 'app', 'secret', '12345678-01', '01', virt.fetchImpl);
  const allowed = await kv.submitOrder({ ...order, broker: 'KIS_PAPER' });
  assert.equal(allowed.ok, true, allowed.message);
});

test('psamount 응답에 수량 필드가 없으면 ok:false', async () => {
  const { fetchImpl } = fakeKis({ psamount: 'missing' });
  const k = new KisByoAdapter('real', 'app', 'secret', '12345678-01', '01', fetchImpl);
  const r = await k.getOrderableQty({ ticker: 'AAPL', side: 'BUY', price: 100 });
  assert.equal(r.ok, false);
  assert.match(String(r.error), /주문가능수량 필드가 없습니다/);
});

test('국내 매수: psbl-order TTTC8908R + order-cash EXCG_ID_DVSN_CD=KRX', async () => {
  const { fetchImpl, calls } = fakeKis({ psblQty: 4 });
  const k = new KisByoAdapter('real', 'app', 'secret', '12345678-01', '01', fetchImpl);
  const r = await k.submitOrder({ ...order, broker: 'KIS_LIVE', ticker: '005930', notionalAmount: 140_000 });
  assert.equal(r.ok, true);
  const ps = calls.find((c) => c.url.includes('inquire-psbl-order'))!;
  assert.equal(ps.headers.tr_id, 'TTTC8908R');
  assert.equal(ps.url.includes('PDNO=005930'), true);
  assert.equal(ps.url.includes('ORD_DVSN=01'), true); // 시장가로 물어야 증거금 반영
  assert.equal(ps.url.includes('CMA_EVLU_AMT_ICLD_YN=N'), true);
  assert.equal(ps.url.includes('OVRS_ICLD_YN=N'), true);
  const ord = calls.find((c) => c.url.includes('/trading/order-cash'))!;
  assert.equal(ord.headers.tr_id, 'TTTC0012U');
  assert.equal(ord.body?.EXCG_ID_DVSN_CD, 'KRX');
});

test('국내 매도: TTTC0011U + SLL_TYPE 01(일반매도) — 00 은 유효하지 않다', async () => {
  const { fetchImpl, calls } = fakeKis();
  const k = new KisByoAdapter('real', 'app', 'secret', '12345678-01', '01', fetchImpl);
  const r = await k.submitOrder({ ...order, broker: 'KIS_LIVE', ticker: '005930', side: 'SELL', notionalAmount: 70_000 });
  assert.equal(r.ok, true);
  const ord = calls.find((c) => c.url.includes('/trading/order-cash'))!;
  assert.equal(ord.headers.tr_id, 'TTTC0011U');
  assert.equal(ord.body?.SLL_TYPE, '01');
  assert.equal(ord.body?.ORD_DVSN, '01');
  assert.equal(ord.body?.ORD_UNPR, '0');
});

test('해외 미체결(nccs): TR·거래소 코드·방향 매핑', async () => {
  const { fetchImpl, calls } = fakeKis({
    nccsRows: [
      { pdno: 'AAPL', nccs_qty: '2', sll_buy_dvsn_cd: '02', ovrs_ord_unpr: '100', odno: 'O-1' },
      { pdno: 'BRK.B', nccs_qty: '1', sll_buy_dvsn_cd: '01', odno: 'O-2' },
      { pdno: 'MSFT', nccs_qty: '0' },
    ],
  });
  const k = new KisByoAdapter('real', 'app', 'secret', '12345678-01', '01', fetchImpl);
  const r = await k.getOpenOrders();
  assert.equal(r.ok, true);
  assert.deepEqual(
    r.orders.map((o) => `${o.ticker} ${o.side} ${o.qty}`),
    ['AAPL BUY 2', 'BRK-B SELL 1'],
  );
  const call = calls.find((c) => c.url.includes('inquire-nccs'))!;
  assert.equal(call.headers.tr_id, 'TTTS3018R');
  assert.equal(call.url.includes('OVRS_EXCG_CD=NASD'), true); // 미국 전체 조회
  assert.equal(call.url.includes('SORT_SQN=DS'), true);

  const virt = fakeKis({ nccsRows: [] });
  const kv = new KisByoAdapter('virtual', 'app', 'secret', '12345678-01', '01', virt.fetchImpl);
  await kv.getOpenOrders();
  assert.equal(virt.calls.find((c) => c.url.includes('inquire-nccs'))!.headers.tr_id, 'VTTS3018R');
});

test('해외 매도는 보유수량을 넘으면 나가지 않는다', async () => {
  const { fetchImpl, calls } = fakeKis();
  const k = new KisByoAdapter('real', 'app', 'secret', '12345678-01', '01', fetchImpl);
  // 보유 5주(AAPL)인데 10주 매도 요청
  const r = await k.submitOrder({ ...order, broker: 'KIS_LIVE', side: 'SELL', notionalAmount: 1_000, qty: 10 });
  assert.equal(r.ok, false);
  assert.match(r.message, /보유수량 초과/);
  assert.equal(calls.some((c) => c.url.includes('/trading/order')), false);

  // 전량 청산 요청(금액이 보유 평가액과 비슷)은 보유 정수 주로 내려간다
  const all = fakeKis();
  const k2 = new KisByoAdapter('real', 'app', 'secret', '12345678-01', '01', all.fetchImpl);
  const r2 = await k2.submitOrder({ ...order, broker: 'KIS_LIVE', side: 'SELL', notionalAmount: 1_000 });
  assert.equal(r2.ok, true, r2.message);
  assert.equal(r2.qty, 5);
});
