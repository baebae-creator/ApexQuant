"""웹 번들을 띄워 4개 탭·온보딩·Pro 시트를 412x915 · 360x800 으로 촬영한다.

시세는 qa/fixtures(실제 Yahoo 1년 일봉)를 CORS 프록시로 내려 준다.
실행: python3 scripts/shoot.py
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
OUT = os.path.join(ROOT, "shots")
PORT = 8095
QPORT = 8099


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


async def shoot(p, width, height, tag, flow):
    browser = await p.chromium.launch()
    page = await browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=2)
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    await page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
    await page.wait_for_timeout(2200)
    os.makedirs(OUT, exist_ok=True)

    async def shot(name):
        await page.wait_for_timeout(450)
        path = os.path.join(OUT, f"{tag}_{name}.png")
        await page.screenshot(path=path)
        print("shot", os.path.basename(path), flush=True)

    async def text(t, exact=True):
        loc = page.get_by_text(t, exact=exact)
        if await loc.count():
            await loc.first.click()
            return True
        return False

    async def label(l):
        await page.get_by_label(l).first.click()

    async def scroll(dy):
        await page.evaluate(
            """(dy) => {
                let best = null;
                document.querySelectorAll('div').forEach((el) => {
                    const st = getComputedStyle(el);
                    if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && el.scrollHeight - el.clientHeight > 30) {
                        if (!best || el.clientHeight > best.clientHeight) best = el;
                    }
                });
                if (best) best.scrollTop += dy; else window.scrollBy(0, dy);
            }""",
            dy,
        )
        await page.wait_for_timeout(350)

    # 어떤 브라우저든 온보딩부터 시작한다(새 프로필).
    await page.wait_for_timeout(800)
    if flow == "first":
        await shot("00_onboarding_1")
    await page.get_by_label("Continue").first.click()
    if flow == "first":
        await shot("00_onboarding_2")
    await page.get_by_label("Continue").first.click()
    await page.wait_for_timeout(300)
    if flow == "first":
        await shot("00_onboarding_3")
    await text("I understand this is not investment advice")
    await page.get_by_label("Start paper trading").first.click()
    await page.wait_for_timeout(6500)

    await shot("01_home")
    await text("Load sample portfolio")
    await page.wait_for_timeout(3200)
    await scroll(-3000)
    await shot("02_home_sample")
    await scroll(720)
    await shot("03_home_watchlist")
    await scroll(760)
    await shot("04_home_positions")
    await scroll(-2000)

    await page.get_by_label("Engine tab").first.click()
    await page.wait_for_timeout(800)
    await shot("05_engine")
    await page.get_by_label("Run engine scan").first.click()
    await page.wait_for_timeout(9000)
    await shot("06_engine_scanned")
    await scroll(780)
    await shot("07_engine_sectors")
    await scroll(760)
    await shot("08_engine_backtest")
    await scroll(-2200)

    # 시나리오 랩 — 해당 위치로 내려가 실행하고 결과를 찍는다.
    if await text("Crash −55%"):
        await page.locator('[aria-label="Run"]').first.click()
        await page.wait_for_timeout(700)
    await scroll(380)
    await page.wait_for_timeout(300)
    await shot("09_scenario")

    await page.get_by_label("Brokers tab").first.click()
    await page.wait_for_timeout(700)
    await shot("10_broker")
    await scroll(900)
    await shot("11_broker_security")

    await page.get_by_label("Settings tab").first.click()
    await page.wait_for_timeout(600)
    await shot("12_settings")
    await scroll(1100)
    await shot("13_settings_bottom")

    if flow == "first":
        # 한국어 전환 — 문구·숫자 잘림 확인
        await page.get_by_label("Settings tab").first.click()
        await page.wait_for_timeout(400)
        await text("한국어")
        await page.wait_for_timeout(600)
        await shot("15_settings_ko")
        await page.get_by_label("홈 tab").first.click()
        await page.wait_for_timeout(700)
        await shot("16_home_ko")
    else:
        await page.get_by_label("Home tab").first.click()
        await page.wait_for_timeout(600)

    try:
        await page.get_by_label("ApexQuant Pro").first.click(timeout=4000)
    except Exception:
        await text("Free")
        await text("무료")
    await page.wait_for_timeout(700)
    await shot("14_pro" if flow != "first" else "17_pro_ko")
    await text("Not now")
    await text("나중에")

    # 가로 넘침 진단
    overflow = await page.evaluate(
        """() => {
            const bad = [];
            document.querySelectorAll('*').forEach((el) => {
                if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0) {
                    const st = getComputedStyle(el);
                    if (st.overflowX === 'hidden' || st.overflowX === 'clip' || st.overflow === 'hidden') {
                        const t = (el.innerText || '').slice(0, 40).replace(/\\n/g, ' ');
                        if (t) bad.push({ tag: el.tagName, w: el.clientWidth, sw: el.scrollWidth, text: t });
                    }
                }
            });
            return bad.slice(0, 20);
        }"""
    )
    print("OVERFLOW", tag, overflow, flush=True)
    print("CONSOLE_ERRORS", tag, errors[:10], flush=True)
    await browser.close()


async def main():
    os.makedirs(OUT, exist_ok=True)
    serve(DIST, PORT)
    httpd = Reuse(("127.0.0.1", QPORT), QuoteHandler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    async with async_playwright() as p:
        await shoot(p, 412, 915, "412x915", "first")
        await shoot(p, 360, 800, "360x800", "return")
    print("done")


if __name__ == "__main__":
    asyncio.run(main())
