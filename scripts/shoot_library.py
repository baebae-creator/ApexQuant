"""구루 라이브러리 상호작용 촬영 — 열기·검색·자세히(전체 포트폴리오)·비교.
실행: python3 scripts/shoot_library.py [en]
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
        page = await browser.new_page(viewport={"width": 360, "height": 900}, device_scale_factor=2)
        errors = []
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
        await page.wait_for_timeout(1500)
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
        await page.wait_for_timeout(1500)

        await page.evaluate(
            """(payload) => {
                const st = {
                    onboarded: true, riskAccepted: true, lang: payload.lang, currency: 'USD',
                    pro: false, autoExecute: false,
                    tuning: { guruId: 'buffett', guruAllocationPct: 100, executionMode: 'SIGNAL_ONLY' },
                    book: { cash: 100000, startCash: 100000, positions: [], trades: [], hwm: 100000,
                        createdAt: Date.now(), navHistory: [{ t: Date.now(), v: 100000 }] },
                    signals: [], scan: null,
                    broker: { alpacaMode: 'paper', kisMode: 'virtual', alpacaStatus: null, kisStatus: null,
                        alpaca: null, kis: null, alpacaPositions: 0, kisPositions: 0, kisPositionsList: [],
                        kisUsCount: 0, kisKrCount: 0, kisWarnings: [], mirror: false, autoSync: false, lastError: null },
                };
                localStorage.setItem(payload.key, JSON.stringify(st));
            }""",
            {"key": STORAGE_KEY, "lang": LANG},
        )
        await page.reload(wait_until="networkidle")
        await page.wait_for_timeout(3500)

        tab = "Engine" if LANG == "en" else "엔진"
        await page.get_by_text(tab, exact=True).first.click()
        await page.wait_for_timeout(1000)

        async def shot(name):
            await page.wait_for_timeout(350)
            path = os.path.join(OUT, f"{name}_{LANG}.png")
            await page.screenshot(path=path)
            print("shot", os.path.basename(path), flush=True)

        lib = ("Guru strategy library", "구루 전략 라이브러리")[LANG == "ko"]
        try:
            await page.get_by_label(lib).first.click()  # 카드 헤더(접기/펼치기)
            await page.wait_for_timeout(700)
            await page.get_by_text(lib, exact=True).first.scroll_into_view_if_needed()
            await page.evaluate("window.scrollBy(0, -50)")
            await page.wait_for_timeout(400)
            await shot("library_open")
        except Exception as exc:  # noqa: BLE001
            print("OPEN_MISSING", exc, flush=True)

        # 사진이 없는 펀드(AQR) 검색 → 자세히
        try:
            box = page.get_by_placeholder(("Search guru, fund or ticker", "구루·펀드·티커 검색")[LANG == "ko"])
            await box.first.fill("aqr")
            await page.wait_for_timeout(800)
            await page.screenshot(path=os.path.join(OUT, f"library_search_{LANG}.png"))
            detail = ("Details", "자세히")[LANG == "ko"]
            await page.get_by_label(detail).first.click()
            await page.wait_for_timeout(800)
            await page.screenshot(path=os.path.join(OUT, f"library_detail_aqr_{LANG}.png"))
            print("shot detail aqr", flush=True)
        except Exception as exc:  # noqa: BLE001
            print("DETAIL_MISSING", exc, flush=True)

        # 버핏 자세히 — 전체 포트폴리오 + 6분기 + 13D
        try:
            box = page.get_by_placeholder(("Search guru, fund or ticker", "구루·펀드·티커 검색")[LANG == "ko"])
            await box.first.fill("buffett")
            await page.wait_for_timeout(700)
            detail = ("Details", "자세히")[LANG == "ko"]
            await page.get_by_label(detail).first.click()
            await page.wait_for_timeout(900)
            await page.screenshot(path=os.path.join(OUT, f"library_detail_buffett_{LANG}.png"))
            await page.get_by_text(("Full portfolio", "전체 포트폴리오")[LANG == "ko"], exact=False).first.scroll_into_view_if_needed()
            await page.evaluate("window.scrollBy(0, -80)")
            await page.wait_for_timeout(400)
            await shot("library_holdings")
        except Exception as exc:  # noqa: BLE001
            print("BT_DETAIL_MISSING", exc, flush=True)

        # 비교 — 버핏·사이먼스
        try:
            compare = ("Compare", "비교")[LANG == "ko"]
            loc = page.get_by_label(compare)
            n = await loc.count()
            print("COMPARE_BUTTONS", n, flush=True)
            if n >= 2:
                await loc.nth(0).click()
                await page.wait_for_timeout(250)
                await loc.nth(1).click()
                await page.wait_for_timeout(600)
                await page.get_by_text(("Book coverage", "북 커버리지")[LANG == "ko"], exact=True).first.scroll_into_view_if_needed()
                await page.evaluate("window.scrollBy(0, -160)")
                await page.wait_for_timeout(400)
                await shot("library_compare")
        except Exception as exc:  # noqa: BLE001
            print("COMPARE_MISSING", exc, flush=True)

        print("ERRORS", errors[:6], flush=True)
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
