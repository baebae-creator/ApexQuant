"""구루 전용 개편(2026-12-17) 화면 촬영 — 홈(투자 비중)·엔진(구루 카드·백테스트)·라이브러리.
저장값 v2 에 guruId=buffett · guruAllocationPct=100 을 심고 앱을 띄운다.
시세는 qa/fixtures 로컬 프록시를 쓰고 없으면 앱 폴백 시세로 그린다.

실행: python3 scripts/shoot_guru_v2.py [en]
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
OUT = os.path.join(ROOT, "shots", "guru_v2")
PORT = 8096
QPORT = 8097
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

        # 온보딩 통과(상태 키 생성)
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

        await page.evaluate(
            """(payload) => {
                const st = {
                    onboarded: true, riskAccepted: true, lang: payload.lang, currency: 'USD',
                    pro: false, autoExecute: false,
                    tuning: { guruId: 'buffett', guruAllocationPct: 100, executionMode: 'SIGNAL_ONLY' },
                    book: {
                        cash: 100000, startCash: 100000, positions: [], trades: [],
                        hwm: 100000, createdAt: Date.now(),
                        navHistory: [{ t: Date.now(), v: 100000 }],
                    },
                    signals: [], scan: null,
                    broker: {
                        alpacaMode: 'paper', kisMode: 'virtual', alpacaStatus: null, kisStatus: null,
                        alpaca: null, kis: null, alpacaPositions: 0, kisPositions: 0, kisPositionsList: [],
                        kisUsCount: 0, kisKrCount: 0, kisWarnings: [], mirror: false, autoSync: false, lastError: null,
                    },
                };
                localStorage.setItem(payload.key, JSON.stringify(st));
            }""",
            {"key": STORAGE_KEY, "lang": LANG},
        )
        await page.reload(wait_until="networkidle")
        await page.wait_for_timeout(5000)

        async def shot(name):
            await page.wait_for_timeout(350)
            path = os.path.join(OUT, f"{name}_{LANG}.png")
            await page.screenshot(path=path)
            print("shot", os.path.basename(path), flush=True)

        # 홈 — 투자 비중 카드
        await shot("home_top")
        alloc_title = ("My allocation", "내 투자 비중")[LANG == "ko"]
        try:
            await page.get_by_text(alloc_title, exact=False).first.scroll_into_view_if_needed()
            await page.evaluate("window.scrollBy(0, -120)")
            await page.wait_for_timeout(400)
            await shot("home_alloc")
            # 50% 로 바꿔 본다
            chip = page.get_by_text("50%", exact=True)
            if await chip.count():
                await chip.first.click()
                await page.wait_for_timeout(600)
                await shot("home_alloc_50")
        except Exception as exc:  # noqa: BLE001
            print("ALLOC_MISSING", exc, flush=True)

        # 엔진 탭 — 구루 카드·투자 비중·백테스트
        tab = "Engine" if LANG == "en" else "엔진"
        await page.get_by_text(tab, exact=True).first.click()
        await page.wait_for_timeout(1500)
        await shot("engine_top")

        scan_label = ("Run engine scan", "엔진 스캔")[LANG == "ko"]
        try:
            await page.get_by_label(scan_label).first.click()
            await page.wait_for_timeout(6000)
            body = await page.inner_text("body")
            print("SCAN body has cash note:", ("stays in USD cash" in body) or ("순수 현금" in body), flush=True)
        except Exception as exc:  # noqa: BLE001
            print("SCAN_MISSING", exc, flush=True)

        bt = ("CLONE BACKTEST", "클론 백테스트")[LANG == "ko"]
        try:
            await page.get_by_text(bt, exact=False).first.scroll_into_view_if_needed()
            await page.evaluate("window.scrollBy(0, -80)")
            await page.wait_for_timeout(500)
            await shot("engine_backtest")
        except Exception as exc:  # noqa: BLE001
            print("BT_MISSING", exc, flush=True)

        lib = ("Guru strategy library", "구루 전략 라이브러리")[LANG == "ko"]
        try:
            await page.get_by_text(lib, exact=True).first.scroll_into_view_if_needed()
            await page.evaluate("window.scrollBy(0, -60)")
            await page.wait_for_timeout(500)
            await shot("engine_library")
        except Exception as exc:  # noqa: BLE001
            print("LIB_MISSING", exc, flush=True)

        sig = ("ACTIVE SIGNALS", "활성 시그널")[LANG == "ko"]
        try:
            await page.get_by_text(sig, exact=False).first.scroll_into_view_if_needed()
            await page.evaluate("window.scrollBy(0, -60)")
            await page.wait_for_timeout(400)
            await shot("engine_signals")
        except Exception as exc:  # noqa: BLE001
            print("SIG_MISSING", exc, flush=True)

        print("ERRORS", errors[:8], flush=True)
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
