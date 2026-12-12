"""apk-2 검수 샷: 규칙 카드 / 상태바 / 종목 상세 시트."""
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
OUT = os.path.join(ROOT, "shots")
PORT = 8096
QPORT = 8099


class Reuse(socketserver.TCPServer):
    allow_reuse_address = True


def serve():
    class H(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=DIST, **kw)

        def log_message(self, *a):
            pass

    httpd = Reuse(("127.0.0.1", PORT), H)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()


def serve_quotes():
    class Q(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            path = urllib.parse.urlparse(self.path).path
            if "/v8/finance/chart/" not in path:
                self.send_error(404)
                return
            sym = urllib.parse.unquote(path.split("/v8/finance/chart/", 1)[1]).strip("/")
            fn = os.path.join(FIX, urllib.parse.quote(sym, safe="") + ".json")
            if not os.path.exists(fn):
                self.send_error(404)
                return
            body = open(fn, "rb").read()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass

    httpd = Reuse(("127.0.0.1", QPORT), Q)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()


async def run(p, w, h, tag, lang="en"):
    b = await p.chromium.launch()
    page = await b.new_page(viewport={"width": w, "height": h}, device_scale_factor=2)
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    await page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
    await page.wait_for_timeout(1800)

    async def shot(name):
        await page.wait_for_timeout(400)
        await page.screenshot(path=os.path.join(OUT, f"{tag}_{name}.png"))
        print("shot", tag, name, flush=True)

    async def click_label(l, timeout=5000):
        try:
            await page.get_by_label(l).first.click(timeout=timeout)
            return True
        except Exception:
            return False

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
        await page.wait_for_timeout(320)

    await click_label("Continue")
    await click_label("Continue")
    await page.get_by_text("I understand this is not investment advice").first.click()
    await click_label("Start paper trading")
    await page.wait_for_timeout(6000)
    await shot("01_home_top")

    # 홈 관심종목 → 종목 상세 시트
    await scroll(560)
    await shot("02_home_watchlist")
    opened = await click_label("NVDA detail")
    print("detail open", opened, flush=True)
    await page.wait_for_timeout(700)
    await shot("03_detail_nvda")
    await page.get_by_text("1Y", exact=True).first.click()
    await page.wait_for_timeout(500)
    await shot("04_detail_1y")
    await scroll(320)
    await shot("05_detail_metrics")
    await click_label("Close")
    await page.wait_for_timeout(500)
    await scroll(-2000)

    # 엔진 — 규칙 카드
    await click_label("Engine tab")
    await page.wait_for_timeout(700)
    await shot("06_engine_rules_top")
    await scroll(760)
    await shot("07_engine_rules_custom")
    await scroll(-2000)
    await click_label("Run engine scan")
    await page.wait_for_timeout(9000)
    await scroll(1500)
    await shot("08_engine_leaderboard")

    # 설정 — 같은 규칙 카드
    await click_label("Settings tab")
    await page.wait_for_timeout(600)
    await scroll(420)
    await shot("09_settings_rules")

    # 언어 전환 후 확인
    if lang == "ko":
        await page.get_by_text("한국어", exact=True).first.click()
        await page.wait_for_timeout(700)
        await scroll(-2000)
        await shot("10_settings_rules_ko")
        await click_label("엔진 tab")
        await page.wait_for_timeout(600)
        await shot("11_engine_rules_ko")

    print("ERRORS", tag, errs[:8], flush=True)
    await b.close()


async def main():
    os.makedirs(OUT, exist_ok=True)
    serve()
    serve_quotes()
    async with async_playwright() as p:
        await run(p, 412, 915, "apk2_412x915", lang="ko")
        await run(p, 360, 800, "apk2_360x800")


asyncio.run(main())
