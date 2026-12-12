"""apk3 검수 샷 — 핀트식 구조(브리핑·자산배분·히트맵·선정기준) EN/KO 412x915.

시세는 qa/fixtures(실제 Yahoo 1년 일봉)를 CORS 프록시로 내려 준다.
실행: python3 scripts/shoot_apk3.py
"""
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
OUT = os.path.join(ROOT, "shots", "apk3")
PORT = 8097
QPORT = 8098


class Reuse(socketserver.TCPServer):
    allow_reuse_address = True


def serve_dist():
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


async def run(p, tag, lang):
    b = await p.chromium.launch()
    page = await b.new_page(viewport={"width": 412, "height": 915}, device_scale_factor=2)
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    await page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
    await page.wait_for_timeout(1800)

    async def shot(name):
        await page.wait_for_timeout(420)
        await page.screenshot(path=os.path.join(OUT, f"{tag}_{name}.png"))
        print("shot", tag, name, flush=True)

    async def click_label(l, timeout=5000):
        try:
            await page.get_by_label(l).first.click(timeout=timeout)
            return True
        except Exception:
            return False

    async def click_text(s, exact=True):
        try:
            await page.get_by_text(s, exact=exact).first.click(timeout=4000)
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
        await page.wait_for_timeout(350)

    async def scroll_to(text):
        """지정한 제목이 화면 위쪽에 오도록 스크롤한다."""
        ok = await page.evaluate(
            """(needle) => {
                let best = null;
                document.querySelectorAll('div').forEach((el) => {
                    const st = getComputedStyle(el);
                    if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && el.scrollHeight - el.clientHeight > 30) {
                        if (!best || el.clientHeight > best.clientHeight) best = el;
                    }
                });
                if (!best) return false;
                const walk = document.createTreeWalker(best, NodeFilter.SHOW_ELEMENT);
                let node;
                while ((node = walk.nextNode())) {
                    if ((node.innerText || '').trim().toUpperCase().startsWith(needle.toUpperCase())) {
                        const r = node.getBoundingClientRect();
                        const br = best.getBoundingClientRect();
                        best.scrollTop += r.top - br.top - 12;
                        return true;
                    }
                }
                return false;
            }""",
            text,
        )
        print('scroll_to', text, ok, flush=True)
        await page.wait_for_timeout(420)

    # 온보딩 (기본 영어)
    await click_label("Continue")
    await click_label("Continue")
    await click_text("I understand this is not investment advice")
    await click_label("Start paper trading")
    await page.wait_for_timeout(6500)

    await scroll(-3000)
    await shot("01_home_briefing")
    await scroll_to("ASSET ALLOCATION")
    await shot("02_home_allocation")

    # 히트맵 타일 → 구성 종목 시트
    await scroll_to("US THEME HEATMAP")
    await shot("03_home_heatmap")
    opened = await click_label("Semiconductors heatmap", timeout=4000)
    print("heat sheet", opened, flush=True)
    await page.wait_for_timeout(800)
    await shot("04_heatmap_sheet")
    await click_label("Close")

    # 엔진 — 전략 포트폴리오 카드 + 선정 기준
    await click_label("Engine tab")
    await page.wait_for_timeout(900)
    await shot("05_engine_portfolios")
    await scroll_to("STRICT SELECTION")
    await shot("06_engine_criteria")
    await scroll(-3000)
    await click_label("Run engine scan")
    await page.wait_for_timeout(9000)
    await scroll_to("SECTOR LEADERSHIP")
    await shot("07_engine_sectors")

    # 한국어로 전환 후 같은 화면
    await click_label("Settings tab")
    await page.wait_for_timeout(600)
    await scroll(420)
    await click_text("한국어")
    await page.wait_for_timeout(800)
    await click_label("홈 tab")
    await page.wait_for_timeout(900)
    await scroll(-3000)
    await shot("08_home_ko_briefing")
    await scroll_to("자산 배분")
    await shot("09_home_ko_allocation")
    await scroll_to("미국 테마 히트맵")
    await shot("10_home_ko_heatmap")
    await click_label("반도체 heatmap", timeout=4000)
    await page.wait_for_timeout(800)
    await shot("11_heatmap_sheet_ko")
    await click_label("닫기")
    await click_label("엔진 tab")
    await page.wait_for_timeout(800)
    await shot("12_engine_ko_portfolios")
    await scroll_to("엄격 선정 기준")
    await shot("13_engine_ko_criteria")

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
    print("ERRORS", tag, errs[:8], flush=True)
    await b.close()


async def main():
    os.makedirs(OUT, exist_ok=True)
    serve_dist()
    serve_quotes()
    async with async_playwright() as p:
        await run(p, "412x915", "en")


asyncio.run(main())
