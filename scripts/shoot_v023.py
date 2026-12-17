"""v0.2.3 화면 검증 촬영 — 주문 큐 확인 시트 · 13F 규모순 라이브러리 · 손절/MDD 설정 · 무인 엔진 설정.

서버: dist (EXPO_PUBLIC_QA_OFFLINE=1 EXPO_PUBLIC_QA_QUEUE=1 로 export 한 것)
  · QA_QUEUE=1 이면 앱이 14건짜리 고정 주문 큐를 띄운다(확인 시트 검증용, 배포 빌드에서는 꺼짐).
  · 시세는 qa/fixtures 로컬 프록시.

실행: python3 scripts/shoot_v023.py [en]
"""
import asyncio
import http.server
import os
import socketserver
import sys
import threading
import urllib.parse

from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")
FIX = os.path.join(ROOT, "qa", "fixtures")
LANG = "en" if "en" in sys.argv[1:] else "ko"
OUT = os.path.join(ROOT, "shots", "v023")
PORT = 8098
QPORT = 8099
STORAGE_KEY = "apexquant.state.v2"


def serve(directory, port):
    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=directory, **kw)

        def log_message(self, *args):
            pass

    class Reuse(socketserver.TCPServer):
        allow_reuse_address = True

    httpd = Reuse(("127.0.0.1", port), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


class QuoteHandler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if "/v8/finance/chart/" not in path:
            self.send_error(404)
            return
        symbol = urllib.parse.unquote(path.split("/v8/finance/chart/", 1)[1]).strip("/")
        fn = os.path.join(FIX, urllib.parse.quote(symbol, safe="") + ".json")
        if not os.path.exists(fn):
            self.send_error(404)
            return
        with open(fn, "rb") as f:
            body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


async def main():
    os.makedirs(OUT, exist_ok=True)
    serve(DIST, PORT)
    socketserver.TCPServer.allow_reuse_address = True
    q = socketserver.TCPServer(("127.0.0.1", QPORT), QuoteHandler)
    threading.Thread(target=q.serve_forever, daemon=True).start()

    async with async_playwright() as p:
        browser = await p.chromium.launch()
        page = await browser.new_page(viewport={"width": 360, "height": 800}, device_scale_factor=2)
        errors = []
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
        await page.wait_for_timeout(2000)

        # 온보딩 통과
        for label in ["Continue", "Continue"]:
            loc = page.get_by_label(label)
            if await loc.count():
                await loc.first.click()
        cb = page.get_by_text("I understand this is not investment advice", exact=True)
        if await cb.count():
            await cb.first.click()
        start = page.get_by_label("Start paper trading")
        if await start.count():
            await start.first.click()
        await page.wait_for_timeout(2500)

        # 낙폭이 있는 계좌 — 리스크 카드가 실제 수치로 보이게 한다.
        await page.evaluate(
            """(payload) => {
                const pos = (ticker, shares, entryPrice) => ({
                    id: 'pos_' + ticker, track: 'GURU_CLONE', ticker, assetClass: 'EQUITY',
                    sector: 'GENERAL', shares, entryPrice, stopLow: 0, trancheStep: 1,
                    openedAt: new Date().toISOString(),
                });
                const st = {
                    onboarded: true, riskAccepted: true, lang: payload.lang, currency: 'USD',
                    pro: true, autoExecute: false,
                    tuning: {
                        guruId: 'buffett', guruAllocationPct: 100, executionMode: 'SIGNAL_ONLY',
                        risk: { stopLoss: { enabled: true, pct: 15 }, mdd: { enabled: true, pct: 20 } },
                    },
                    book: {
                        cash: 12800, startCash: 100000,
                        positions: [pos('AAPL', 120, 300), pos('MSFT', 40, 520), pos('KO', 90, 70)],
                        trades: [], hwm: 108000, createdAt: Date.now(),
                        navHistory: [{ t: Date.now() - 86400000, v: 108000 }, { t: Date.now(), v: 96000 }],
                        stoppedOut: { NVDA: { at: Date.now() - 2 * 86400000, price: 180 } },
                    },
                    signals: [], scan: null,
                    broker: {
                        alpacaMode: 'live', kisMode: 'virtual', alpacaStatus: 'connected', kisStatus: null,
                        alpaca: null, kis: null, alpacaPositions: 3, kisPositions: 0, kisPositionsList: [],
                        kisUsCount: 0, kisKrCount: 0, kisWarnings: [], mirror: true, autoSync: false, lastError: null,
                    },
                };
                localStorage.setItem(payload.key, JSON.stringify(st));
            }""",
            {"key": STORAGE_KEY, "lang": LANG},
        )
        await page.reload(wait_until="networkidle")
        await page.wait_for_timeout(4000)

        async def shot(name):
            await page.wait_for_timeout(350)
            path = os.path.join(OUT, f"{name}_{LANG}.png")
            await page.screenshot(path=path)
            print("shot", os.path.basename(path), flush=True)

        # ① 주문 큐 확인 시트 (QA_QUEUE 로 14건이 쌓여 있다)
        body = await page.inner_text("body")
        print("QUEUE visible:", ("Confirm order" in body) or ("주문 확인" in body), flush=True)
        await shot("queue_1of14")
        skip_label = "Skip" if LANG == "en" else "건너뛰기"
        try:
            await page.get_by_text(skip_label, exact=True).first.click()
            await page.wait_for_timeout(700)
            await shot("queue_after_skip")
        except Exception as exc:  # noqa: BLE001
            print("SKIP_MISSING", exc, flush=True)
        # 큐 닫기
        close_label = "Close queue" if LANG == "en" else "큐 닫기"
        try:
            await page.get_by_text(close_label, exact=True).first.click()
            await page.wait_for_timeout(600)
        except Exception as exc:  # noqa: BLE001
            print("CLOSE_MISSING", exc, flush=True)

        # ② 엔진 탭 — 리스크 가드 카드
        tab = "Engine" if LANG == "en" else "엔진"
        await page.get_by_text(tab, exact=True).first.click()
        await page.wait_for_timeout(1500)
        risk_title = "RISK GUARD" if LANG == "en" else "리스크 가드"
        try:
            await page.get_by_text(risk_title, exact=False).first.scroll_into_view_if_needed()
            await page.evaluate("window.scrollBy(0, -140)")
            await page.wait_for_timeout(400)
        except Exception as exc:  # noqa: BLE001
            print("RISK_MISSING", exc, flush=True)
        await shot("engine_risk")

        # ③ 라이브러리 — 기본 정렬(13F 규모)
        lib = "Guru strategy library" if LANG == "en" else "구루 전략 라이브러리"
        try:
            await page.get_by_text(lib, exact=True).first.click()
            await page.wait_for_timeout(700)
            await page.get_by_text(lib, exact=True).first.scroll_into_view_if_needed()
            await page.evaluate("window.scrollBy(0, -40)")
            await page.wait_for_timeout(500)
            await shot("library_sort_size")
            # CAGR 정렬을 고르면 편향 고지가 강조된다
            cagr = "Backtest CAGR" if LANG == "en" else "백테스트 CAGR"
            await page.get_by_text(cagr, exact=True).first.click()
            await page.wait_for_timeout(500)
            await page.evaluate("window.scrollBy(0, -20)")
            await shot("library_sort_cagr_notice")
        except Exception as exc:  # noqa: BLE001
            print("LIB_MISSING", exc, flush=True)

        # ④ 설정 — 리스크 · 무인 엔진 설정
        set_tab = "Settings" if LANG == "en" else "설정"
        await page.get_by_text(set_tab, exact=True).first.click()
        await page.wait_for_timeout(1200)
        try:
            await page.get_by_text(risk_title, exact=False).first.scroll_into_view_if_needed()
            await page.evaluate("window.scrollBy(0, -120)")
            await page.wait_for_timeout(500)
            await shot("settings_risk")
        except Exception as exc:  # noqa: BLE001
            print("SET_RISK_MISSING", exc, flush=True)
        try:
            at = "Unattended engine config" if LANG == "en" else "무인 엔진 설정"
            await page.get_by_text(at, exact=False).first.scroll_into_view_if_needed()
            await page.evaluate("window.scrollBy(0, -90)")
            await page.wait_for_timeout(500)
            await shot("settings_autotrade")
        except Exception as exc:  # noqa: BLE001
            print("SET_AT_MISSING", exc, flush=True)

        if errors:
            print("CONSOLE ERRORS:", errors[:6], flush=True)
        else:
            print("CONSOLE ERRORS: none", flush=True)
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
