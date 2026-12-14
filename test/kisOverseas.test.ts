/// <reference types="node" />
/**
 * KIS 해외(미국)주식 라우팅·주문 payload 검증 — 네트워크 대신 가짜 fetch 를 주입한다.
 *  · 6자리 숫자 → 국내 order-cash, 영문 티커 → 해외 order
 *  · 실전/모의 TR ID, 지정가 00, 해시키 헤더, OVRS_EXCG_CD, ACNT_PRDT_CD
 *  · 국내·해외 통합 잔고(달러 예수금 + 원화 예수금)
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KisByoAdapter, isUsTicker, toKisUsSymbol, toYahooUsSymbol } from '../src/lib/broker/kis';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const US_POSITIONS: Record<string, unknown[]> = {
  NASD: [
    { ovrs_pdno: 'AAPL', ovrs_item_name: 'APPLE', ovrs_cblc_qty: '2', ovrs_stck_evlu_amt: '400', frcr_evlu_pfls_amt: '20' },
    { ovrs_pdno: 'NVDA', ovrs_item_name: 'NVIDIA', ovrs_cblc_qty: '3', ovrs_stck_evlu_amt: '600', frcr_evlu_pfls_amt: '-30' },
  ],
  NYSE: [{ ovrs_pdno: 'BRK.B', ovrs_item_name: 'BERKSHIRE', ovrs_cblc_qty: '1', ovrs_stck_evlu_amt: '560', frcr_evlu_pfls_amt: '10' }],
  AMEX: [],
};

function fakeKis(opts: { orderReject?: boolean; psamountQty?: number; psblQty?: number } = {}) {
  const calls: Call[] = [];
  const fetchImpl = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const u = new URL(url);
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), String(v)]));
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ url, method: String(init.method ?? 'GET'), headers, body });

    if (u.pathname === '/oauth2/tokenP') return json({ access_token: 'token-1', expires_in: 86400 });

    if (u.pathname === '/uapi/domestic-stock/v1/trading/inquire-balance') {
      return json({
        rt_cd: '0',
        output1: [
          { pdno: '005930', prdt_name: '삼성전자', hldg_qty: '10', evlu_amt: '700000', evlu_pfls_amt: '5000' },
        ],
        output2: [{ dnca_tot_amt: '1000000', tot_evlu_amt: '1700000', evlu_pfls_smtl_amt: '5000' }],
      });
    }

    if (u.pathname === '/uapi/overseas-stock/v1/trading/inquire-balance') {
      const excd = u.searchParams.get('OVRS_EXCG_CD') ?? 'NASD';
      return json({ rt_cd: '0', output1: US_POSITIONS[excd] ?? [], output2: [{}], ctx_area_fk200: '', ctx_area_nk200: '' });
    }

    if (u.pathname === '/uapi/overseas-stock/v1/trading/inquire-present-balance') {
      return json({
        rt_cd: '0',
        output1: [],
        output2: [{ frcr_dncl_amt_2: '1000', frst_bltn_exrt: '1400', tot_asst_amt: '5000000', tot_evlu_pfls_amt: '250', frcr_evlu_tota: '1560' }],
        output3: [],
      });
    }

    if (u.pathname === '/uapi/overseas-price/v1/quotations/price') {
      const excd = u.searchParams.get('EXCD');
      const symb = u.searchParams.get('SYMB');
      if (excd === 'NYS' && symb === 'BRK.B') return json({ rt_cd: '0', output: { last: '560.5', base: '555' } });
      if (excd === 'NAS' && symb === 'AAPL') return json({ rt_cd: '0', output: { last: '200', base: '198' } });
      if (excd === 'AMS' && symb === 'GLD') return json({ rt_cd: '0', output: { last: '390', base: '388' } });
      return json({ rt_cd: '1', msg_cd: 'M0416000', msg1: 'no data' }, 200);
    }

    // 주문 전 주문가능수량(psamount) — KIS 해외주식 매수가능금액조회(TTTS3007R/VTTS3007R)
    if (u.pathname === '/uapi/overseas-stock/v1/trading/inquire-psamount') {
      const qty = String(opts.psamountQty ?? 10);
      return json({
        rt_cd: '0',
        output: { ord_psbl_qty: qty, echm_af_ord_psbl_qty: qty, max_ord_psbl_qty: qty, ovrs_ord_psbl_amt: '10000', exrt: '1400' },
      });
    }
    // 국내 매수가능조회(TTTC8908R/VTTC8908R)
    if (u.pathname === '/uapi/domestic-stock/v1/trading/inquire-psbl-order') {
      const qty = String(opts.psblQty ?? 5);
      return json({ rt_cd: '0', output: { nrcvb_buy_qty: qty, max_buy_qty: qty, nrcvb_buy_amt: '350000' } });
    }
    // 해외 미체결내역(TTTS3018R/VTTS3018R)
    if (u.pathname === '/uapi/overseas-stock/v1/trading/inquire-nccs') {
      return json({ rt_cd: '0', output: [], ctx_area_fk200: '', ctx_area_nk200: '' });
    }

    if (u.pathname === '/uapi/hashkey') return json({ HASH: 'hash-abc' });

    if (u.pathname === '/uapi/overseas-stock/v1/trading/order') {
      if (opts.orderReject) return json({ rt_cd: '1', msg_cd: 'APBK1234', msg1: '주문가능금액 부족' });
      return json({ rt_cd: '0', msg1: 'ok', output: { ODNO: 'US-0001', KRX_FWDG_ORD_ORGNO: '00950' } });
    }

    if (u.pathname === '/uapi/domestic-stock/v1/quotations/inquire-price') {
      return json({ rt_cd: '0', output: { stck_prpr: '70000' } });
    }
    if (u.pathname === '/uapi/domestic-stock/v1/trading/order-cash') {
      return json({ rt_cd: '0', msg1: 'ok', output: { ODNO: 'KR-0001' } });
    }
    return json({ rt_cd: '1', msg1: `unexpected ${u.pathname}` }, 404);
  };
  return { calls, fetchImpl };
}

const base = { broker: 'KIS_LIVE' as const, ticker: 'AAPL', side: 'BUY' as const, notionalAmount: 1000, track: 'LONG_400X', reason: 'BUY_LONG_400X' };

test('미국 티커 판별과 심볼 변환', () => {
  assert.equal(isUsTicker('AAPL'), true);
  assert.equal(isUsTicker('BRK-B'), true);
  assert.equal(isUsTicker('GLD'), true);
  assert.equal(isUsTicker('005930'), false);
  assert.equal(toKisUsSymbol('BRK-B'), 'BRK.B');
  assert.equal(toYahooUsSymbol('BRK.B'), 'BRK-B');
});

test('KIS: 키가 없으면 네트워크 없이 QUEUED', async () => {
  const k = new KisByoAdapter('virtual', '', '', '', '01');
  const r = await k.submitOrder({ ...base, broker: 'KIS_PAPER', ticker: '005930' });
  assert.equal(r.status, 'QUEUED');
});

test('KIS: 통합 잔고 — 달러 예수금·환율·해외/국내 포지션', async () => {
  const { fetchImpl } = fakeKis();
  const k = new KisByoAdapter('real', 'app', 'secret', '12345678-01', '01', fetchImpl);
  const r = await k.getBalance();
  assert.equal(r.ok, true);
  assert.equal(r.account?.usdCash, 1000);
  assert.equal(r.account?.usdKrw, 1400);
  assert.equal(r.account?.cash, 1_000_000);
  assert.equal(r.account?.usdEvaluation, 1560);
  assert.equal(r.positions.filter((p) => p.market === 'US').length, 3);
  assert.equal(r.positions.filter((p) => p.market === 'KR').length, 1);
  // 원화 1,700,000 + (1,000 + 1,560) * 1,400 = 5,284,000
  assert.equal(r.account?.totalEvaluation, 1_700_000 + 2_560 * 1400);
  assert.deepEqual(r.warnings, []);
});

test('KIS: 미국 매수 — 해외 order, TTTT1002U, 지정가 00, 해시키, 거래소 코드', async () => {
  const { fetchImpl, calls } = fakeKis();
  const k = new KisByoAdapter('real', 'app', 'secret', '12345678-01', '01', fetchImpl);
  const r = await k.submitOrder({ ...base, ticker: 'AAPL', notionalAmount: 1000 });
  assert.equal(r.ok, true);
  assert.equal(r.status, 'SUBMITTED');
  assert.equal(r.qty, 4);
  const order = calls.find((c) => c.url.includes('/uapi/overseas-stock/v1/trading/order'))!;
  assert.equal(order.method, 'POST');
  assert.equal(order.headers.tr_id, 'TTTT1002U');
  assert.equal(order.headers.hashkey, 'hash-abc');
  assert.equal(order.body?.CANO, '12345678');
  assert.equal(order.body?.ACNT_PRDT_CD, '01');
  assert.equal(order.body?.OVRS_EXCG_CD, 'NASD');
  assert.equal(order.body?.PDNO, 'AAPL');
  assert.equal(order.body?.ORD_DVSN, '00');
  assert.equal(order.body?.ORD_QTY, '4'); // 200 * 1.004 = 200.8 → floor(1000/200.8) = 4
  assert.equal(order.body?.OVRS_ORD_UNPR, '200.80');
  assert.equal(order.body?.SLL_TYPE, '');
});

test('KIS: BRK-B → BRK.B, NYSE 지정가, 모의 매도는 VTTT1001U', async () => {
  const { fetchImpl, calls } = fakeKis();
  const k = new KisByoAdapter('virtual', 'app', 'secret', '12345678-01', '01', fetchImpl);
  const r = await k.submitOrder({ ...base, broker: 'KIS_PAPER', ticker: 'BRK-B', side: 'SELL', notionalAmount: 10_000 });
  assert.equal(r.ok, true);
  assert.equal(r.qty, 1);
  const order = calls.find((c) => c.url.includes('/uapi/overseas-stock/v1/trading/order'))!;
  assert.equal(order.headers.tr_id, 'VTTT1001U');
  assert.equal(order.body?.PDNO, 'BRK.B');
  assert.equal(order.body?.OVRS_EXCG_CD, 'NYSE');
  assert.equal(order.body?.SLL_TYPE, '00');
  assert.equal(order.body?.OVRS_ORD_UNPR, '558.25'); // 560.5 * 0.996 = 558.258 → floor
});

test('KIS: 미국 주문 거절은 REJECTED + 사유', async () => {
  const { fetchImpl } = fakeKis({ orderReject: true });
  const k = new KisByoAdapter('real', 'app', 'secret', '12345678-01', '01', fetchImpl);
  const r = await k.submitOrder({ ...base });
  assert.equal(r.ok, false);
  assert.equal(r.status, 'REJECTED');
  assert.match(r.message, /주문가능금액/);
});

test('KIS: 6자리 코드는 국내 order-cash (TTTC0012U 매수 / ACNT_PRDT_CD)', async () => {
  const { fetchImpl, calls } = fakeKis();
  const k = new KisByoAdapter('real', 'app', 'secret', '12345678-01', '01', fetchImpl);
  const r = await k.submitOrder({ ...base, ticker: '005930', notionalAmount: 140_000 });
  assert.equal(r.ok, true);
  assert.equal(r.qty, 2);
  const order = calls.find((c) => c.url.includes('/trading/order-cash'))!;
  assert.equal(order.headers.tr_id, 'TTTC0012U');
  assert.equal(order.body?.ACNT_PRDT_CD, '01');
  assert.equal(order.body?.EXCG_ID_DVSN_CD, 'KRX');
  assert.equal(order.body?.ORD_DVSN, '01');
});

test('KIS: 국내 매도 TR 은 TTTC0011U', async () => {
  const { fetchImpl, calls } = fakeKis();
  const k = new KisByoAdapter('real', 'app', 'secret', '12345678-01', '01', fetchImpl);
  const r = await k.submitOrder({ ...base, ticker: '005930', side: 'SELL', notionalAmount: 70_000 });
  assert.equal(r.ok, true);
  const order = calls.find((c) => c.url.includes('/trading/order-cash'))!;
  assert.equal(order.headers.tr_id, 'TTTC0011U');
});
