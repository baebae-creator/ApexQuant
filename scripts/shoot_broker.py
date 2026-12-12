"""브로커 화면 검수 — KIS 연결 상태(모의/실계좌 잔고·미국 포지션)를 주입해 촬영한다.

실행: python3 scripts/shoot_broker.py
"""
import asyncio
import http.server
import json
import os
import socketserver
import threading
import urllib.parse

from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")
FIX = os.path.join(ROOT, "qa", "fixtures")
OUT = os.path.join(ROOT, "shots", "broker")
PORT = 8096
QPORT = 8098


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


class Reuse(socketserver.TCPServer):
    allow_reuse_address = True


KIS_STATE = {
    "onboarded": True,
    "riskAccepted": True,
    "lang": "ko",
    "currency": "KRW",
    "broker": {
        "alpacaMode": "paper",
        "kisMode": "real",
        "alpacaStatus": None,
        "kisStatus": "connected",
        "alpaca": None,
        "kis": {
            "totalEvaluation": 5_284_000,
            "cash": 1_000_000,
            "pnl": 68_500,
            "currency": "KRW",
            "usdCash": 1_000.0,
            "usdEvaluation": 1_560.0,
            "usdPnl": 85.0,
            "usdKrw": 1_400,
            "krwEvaluation": 1_700_000,
            "domesticCash": 1_000_000,
        },
        "alpacaPositions": 0,
        "kisPositions": 12,
        "kisPositionsList": [
            {"ticker": "AAPL", "name": "Apple", "qty": 2, "marketValue": 400, "pnl": 20, "market": "US", "currency": "USD", "exchange": "NASD"},
            {"ticker": "NVDA", "name": "NVIDIA", "qty": 3, "marketValue": 600, "pnl": -30, "market": "US", "currency": "USD", "exchange": "NASD"},
            {"ticker": "BRK-B", "name": "Berkshire", "qty": 1, "marketValue": 560.5, "pnl": 10, "market": "US", "currency": "USD", "exchange": "NYSE"},
            {"ticker": "GLD", "name": "SPDR Gold", "qty": 2, "marketValue": 780, "pnl": 4, "market": "US", "currency": "USD", "exchange": "AMEX"},
            {"ticker": "005930", "name": "삼성전자", "qty": 10, "marketValue": 700000, "pnl": 5000, "market": "KR", "currency": "KRW"},
        ],
        "kisWarnings": ["해외 잔고 일부: AMEX: HTTP 500"],
        "mirror": True,
        "autoSync": False,
        "lastError": None,
    },
}


async def main():
    os.makedirs(OUT, exist_ok=True)
    serve(DIST, PORT)
    httpd = Reuse(("127.0.0.1", QPORT), QuoteHandler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()

    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for width, height, tag in [(412, 915, "412x915"), (360, 800, "360x800")]:
            page = await browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=2)
            errors = []
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: errors.append(str(e)))
            await page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
            await page.wait_for_timeout(1800)
            await page.get_by_label("Continue").first.click()
            await page.get_by_label("Continue").first.click()
            await page.wait_for_timeout(300)
            await page.get_by_text("I understand this is not investment advice", exact=True).first.click()
            await page.get_by_label("Start paper trading").first.click()
            await page.wait_for_timeout(2500)

            await page.evaluate(
                """(patch) => {
                    const KEY = 'apexquant.state.v1';
                    const raw = JSON.parse(localStorage.getItem(KEY));
                    const next = { ...raw, ...patch, broker: { ...raw.broker, ...patch.broker } };
                    localStorage.setItem(KEY, JSON.stringify(next));
                }""",
                KIS_STATE,
            )
            await page.reload(wait_until="networkidle")
            await page.wait_for_timeout(2200)
            try:
                await page.get_by_label("증권사 tab").first.click(timeout=5000)
            except Exception:
                await page.get_by_label("Brokers tab").first.click(timeout=5000)
            await page.wait_for_timeout(700)
            await page.screenshot(path=os.path.join(OUT, f"{tag}_kis_top.png"))
            await page.evaluate(
                """() => {
                    let best = null;
                    document.querySelectorAll('div').forEach((el) => {
                        const st = getComputedStyle(el);
                        if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && el.scrollHeight - el.clientHeight > 30) {
                            if (!best || el.clientHeight > best.clientHeight) best = el;
                        }
                    });
                    if (best) best.scrollTop += 760;
                }"""
            )
            await page.wait_for_timeout(400)
            await page.screenshot(path=os.path.join(OUT, f"{tag}_kis_mid.png"))
            await page.evaluate(
                """() => {
                    let best = null;
                    document.querySelectorAll('div').forEach((el) => {
                        const st = getComputedStyle(el);
                        if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && el.scrollHeight - el.clientHeight > 30) {
                            if (!best || el.clientHeight > best.clientHeight) best = el;
                        }
                    });
                    if (best) best.scrollTop += 760;
                }"""
            )
            await page.wait_for_timeout(400)
            await page.screenshot(path=os.path.join(OUT, f"{tag}_kis_bottom.png"))

            overflow = await page.evaluate(
                """() => {
                    const bad = [];
                    document.querySelectorAll('*').forEach((el) => {
                        if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0) {
                            const r = el.getBoundingClientRect();
                            const t = (el.innerText || '').slice(0, 30).replace(/\\n/g, ' ');
                            bad.push({ tag: el.tagName, w: el.clientWidth, sw: el.scrollWidth, left: Math.round(r.left), right: Math.round(r.right), text: t });
                        }
                    });
                    return bad.slice(0, 20);
                }"""
            )
            print("OVERFLOW", tag, json.dumps(overflow, ensure_ascii=False), flush=True)
            print("CONSOLE_ERRORS", tag, errors[:8], flush=True)
            await page.close()
        await browser.close()
    print("done", flush=True)


if __name__ == "__main__":
    asyncio.run(main())
