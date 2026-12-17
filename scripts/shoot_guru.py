"""구루별 전략 모드 화면 촬영 — 엔진 탭(구루 선택·라이브러리·비교·자세히).

저장값에 mode=GURU · guruId=buffett · 방어 30% 를 심고 앱을 띄운다.
시세는 qa/fixtures 로컬 프록시를 쓰고 없으면 앱 폴백 시세로 그린다.

실행: python3 scripts/shoot_guru.py [en]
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
OUT = os.path.join(ROOT, "shots", "guru")
PORT = 8094
QPORT = 8095
STORAGE_KEY = "apexquant.state.v1"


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
                const raw = localStorage.getItem(payload.key);
                const st = raw ? JSON.parse(raw) : {};
                st.lang = payload.lang;
                st.onboarded = true;
                st.riskAccepted = true;
                st.autoExecute = false;
                st.tuning = Object.assign({}, st.tuning, {
                    mode: 'GURU', guruId: 'buffett', guruDefensePct: 30,
                });
                st.book = Object.assign({}, st.book, {
                    cash: 100000, startCash: 100000, positions: [], trades: [],
                    navHistory: [{ t: Date.now(), v: 100000 }],
                });
                localStorage.setItem(payload.key, JSON.stringify(st));
                return st.tuning.mode;
            }""",
            {"key": STORAGE_KEY, "lang": LANG},
        )
        await page.reload(wait_until="networkidle")
        await page.wait_for_timeout(5000)

        tab = "Engine" if LANG == "en" else "엔진"
        await page.get_by_text(tab, exact=True).first.click()
        await page.wait_for_timeout(1500)

        async def shot(name):
            await page.wait_for_timeout(350)
            path = os.path.join(OUT, f"{name}_{LANG}.png")
            await page.screenshot(path=path)
            print("shot", os.path.basename(path), flush=True)

        await shot("engine_top")

        # 엔진 스캔 → 구루 목표대로 시그널이 생기는지 (자동 집행은 꺼 둔다)
        scan_label = ("Run engine scan", "엔진 스캔")[LANG == "ko"]
        sig_label = ("SIGNALS", "시그널")[LANG == "ko"]
        try:
            await page.get_by_label(scan_label).first.click()
            await page.wait_for_timeout(6000)
            body = await page.inner_text("body")
            print("SCAN gurus:", "Guru clone" in body or "구루 클론" in body, "| signals:", body.count("Execute") or body.count("집행"), flush=True)
            await page.get_by_text(sig_label, exact=False).first.scroll_into_view_if_needed()
            await page.wait_for_timeout(700)
            await shot("signals")
        except Exception as exc:  # noqa: BLE001
            print("SCAN_MISSING", exc, flush=True)

        lib = ("Guru strategy library", "구루 전략 라이브러리")[LANG == "ko"]
        try:
            await page.get_by_text(lib, exact=True).first.scroll_into_view_if_needed()
            await page.evaluate("window.scrollBy(0, -60)")
        except Exception as exc:  # noqa: BLE001
            print("LIB_MISSING", exc, flush=True)
        await page.wait_for_timeout(600)
        await shot("library")

        # 구루 카드 자세히 — 배추(버크셔) 옆 '자세히'
        detail = ("Details", "자세히")[LANG == "ko"]
        try:
            await page.get_by_label(detail).first.click()
            await page.wait_for_timeout(600)
            anchor_txt = ("Top names are renormalized", "상위 종목을")[LANG == "ko"]
            await page.get_by_text(anchor_txt, exact=False).first.scroll_into_view_if_needed()
            await page.evaluate("window.scrollBy(0, -240)")
            await page.wait_for_timeout(500)
            await shot("library_detail")
        except Exception as exc:  # noqa: BLE001
            print("DETAIL_MISSING", exc, flush=True)

        # 비교 — 두 번째·세 번째 구루의 '비교'
        compare = ("Compare", "비교")[LANG == "ko"]
        try:
            loc = page.get_by_label(compare)
            n = await loc.count()
            print("COMPARE_BUTTONS", n, flush=True)
            if n > 1:
                await loc.nth(1).click()
                await page.wait_for_timeout(300)
                await loc.nth(2).click()
                await page.wait_for_timeout(600)
                row_txt = ("Book coverage", "북 커버리지")[LANG == "ko"]
                await page.get_by_text(row_txt, exact=True).first.scroll_into_view_if_needed()
                await page.evaluate("window.scrollBy(0, -200)")
                await page.wait_for_timeout(400)
                await shot("compare")
        except Exception as exc:  # noqa: BLE001
            print("COMPARE_MISSING", exc, flush=True)

        # 백테스트 카드
        bt = ("Clone backtest", "클론 백테스트")[LANG == "ko"]
        try:
            await page.get_by_text(bt, exact=True).first.scroll_into_view_if_needed()
            await page.evaluate("window.scrollBy(0, -70)")
            await page.wait_for_timeout(500)
            await shot("backtest")
        except Exception as exc:  # noqa: BLE001
            print("BT_MISSING", exc, flush=True)

        print("ERRORS", errors[:6], flush=True)
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
