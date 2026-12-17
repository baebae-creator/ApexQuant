"""좁은 화면(320×800)에서 구루 카드 백테스트 줄이 잘리지 않는지 확인하는 촬영."""
import asyncio
import http.server
import os
import socketserver
import threading
import urllib.parse

from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")
FIX = os.path.join(ROOT, "qa", "fixtures")
OUT = os.path.join(ROOT, "shots", "guru_v2")
PORT = 8094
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
        symbol = urllib.parse.unquote(path.split("/v8/finance/chart/", 1)[1]).strip("/").split("?")[0]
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
    serve(DIST, PORT)
    socketserver.TCPServer.allow_reuse_address = True
    q = socketserver.TCPServer(("127.0.0.1", QPORT), QuoteHandler)
    threading.Thread(target=q.serve_forever, daemon=True).start()
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        page = await browser.new_page(viewport={"width": 320, "height": 800}, device_scale_factor=2)
        await page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
        await page.wait_for_timeout(1000)
        await page.evaluate(
            """(key) => localStorage.setItem(key, JSON.stringify({
                onboarded: true, riskAccepted: true, lang: 'ko', currency: 'USD', pro: false, autoExecute: false,
                tuning: { guruId: 'buffett', guruAllocationPct: 50, executionMode: 'SIGNAL_ONLY' },
                book: { cash: 100000, startCash: 100000, positions: [], trades: [], hwm: 100000,
                    createdAt: Date.now(), navHistory: [{ t: Date.now(), v: 100000 }] },
                signals: [], scan: null,
                broker: { alpacaMode: 'paper', kisMode: 'virtual', alpacaStatus: null, kisStatus: null,
                    alpaca: null, kis: null, alpacaPositions: 0, kisPositions: 0, kisPositionsList: [],
                    kisUsCount: 0, kisKrCount: 0, kisWarnings: [], mirror: false, autoSync: false, lastError: null },
            }))""",
            STORAGE_KEY,
        )
        await page.reload(wait_until="networkidle")
        await page.wait_for_timeout(3000)
        await page.get_by_text("엔진", exact=True).first.click()
        await page.wait_for_timeout(800)
        await page.get_by_label("구루 전략 라이브러리").first.click()
        await page.wait_for_timeout(700)
        await page.get_by_placeholder("구루·펀드·티커 검색").first.fill("man")
        await page.wait_for_timeout(700)
        el = page.get_by_text("BT", exact=True).first
        await el.scroll_into_view_if_needed()
        await page.wait_for_timeout(400)
        await page.screenshot(path=os.path.join(OUT, "library_320_ko.png"))
        print("shot library_320", flush=True)
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
