"""360x800 · 한국어 · 홈 탭 — 중복 포지션 합산과 보유 비중 도넛 카드를 촬영한다.

저장값에 NVDA 7줄($16,252 + $1,000×6) · PFE 2줄을 그대로 넣고 앱을 새로 띄워,
① 불러올 때 한 줄로 접히는지 ② 도넛·2열 레전드가 레퍼런스대로 그려지는지 확인한다.

실행: python3 scripts/shoot_home.py
"""
import asyncio
import http.server
import json
import os
import socketserver
import threading
import re
import urllib.parse

import sys

from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")
FIX = os.path.join(ROOT, "qa", "fixtures")
LANG = "en" if "en" in sys.argv[1:] else "ko"
WEIGHT_TITLE = "Position weights" if LANG == "en" else "보유 비중"
MANY = "many" in sys.argv[1:]
NARROW = "narrow" in sys.argv[1:]
VIEW_W = 320 if NARROW else 360
VIEW_H = 700 if NARROW else 800
TAG = f"{VIEW_W}_{LANG}_{'many' if MANY else 'base'}"
OUT = os.path.join(ROOT, "shots", "home")
PORT = 8092
QPORT = 8093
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


def pos(pid, ticker, shares, entry, track="LONG_400X", asset="EQUITY", sector="SEMICONDUCTOR"):
    return {
        "id": pid,
        "track": track,
        "ticker": ticker,
        "assetClass": asset,
        "sector": sector,
        "shares": shares,
        "entryPrice": entry,
        "stopLow": 0,
        "trancheStep": 1,
        "openedAt": "2026-12-10T14:30:00.000Z",
    }


MANY_POSITIONS = [
    pos("nvda", "NVDA", 89.008, 250),
    pos("aapl", "AAPL", 20, 210, sector="TECH"),
    pos("amd", "AMD", 18, 150),
    pos("pfe", "PFE", 60.06, 33.3, sector="HEALTHCARE"),
    pos("cost", "COST", 3, 880, sector="CONSUMER"),
    pos("jpm", "JPM", 6, 240, sector="FINANCE"),
    pos("gs", "GS", 2, 600, sector="FINANCE"),
    pos("isrg", "ISRG", 4, 480, sector="HEALTHCARE"),
    pos("jnj", "JNJ", 9, 160, sector="HEALTHCARE"),
    pos("gld", "GLD", 8, 380, track="DEFENSE_PARKING", asset="GOLD", sector="GOLD"),
]


async def main():
    os.makedirs(OUT, exist_ok=True)
    serve(DIST, PORT)
    socketserver.TCPServer.allow_reuse_address = True
    q = socketserver.TCPServer(("127.0.0.1", QPORT), QuoteHandler)
    threading.Thread(target=q.serve_forever, daemon=True).start()

    async with async_playwright() as p:
        browser = await p.chromium.launch()
        page = await browser.new_page(viewport={"width": VIEW_W, "height": VIEW_H}, device_scale_factor=2)
        errors = []
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
        await page.wait_for_timeout(2200)

        # 온보딩 통과 (저장값을 심기 전에 한 번 떠야 상태 키가 생긴다)
        for label in ["Continue", "Continue"]:
            loc = page.get_by_label(label)
            if await loc.count():
                await loc.first.click()
        await page.wait_for_timeout(400)
        cb = page.get_by_text("I understand this is not investment advice", exact=True)
        if await cb.count():
            await cb.first.click()
        start = page.get_by_label("Start paper trading")
        if await start.count():
            await start.first.click()
        await page.wait_for_timeout(4000)

        # 저장값 주입 — 사용자 폰에 있던 중복 포지션 모양 그대로
        seeded = await page.evaluate(
            """(payload) => {
                const raw = localStorage.getItem(payload.key);
                const st = raw ? JSON.parse(raw) : {};
                st.lang = payload.lang;
                st.onboarded = true;
                st.riskAccepted = true;
                st.book = Object.assign({}, st.book, {
                    cash: 12000,
                    startCash: 100000,
                    positions: payload.positions,
                    trades: [],
                    navHistory: [{ t: Date.now() - 86400000, v: 62000 }, { t: Date.now(), v: 66500 }],
                });
                localStorage.setItem(payload.key, JSON.stringify(st));
                return Object.keys(st);
            }""",
            {
                "key": STORAGE_KEY,
                "lang": LANG,
                "positions": (MANY_POSITIONS if MANY else [
                    pos("big", "NVDA", 65.008, 250),
                    *[pos(f"tap{i}", "NVDA", 4, 250) for i in range(6)],
                    pos("pfe1", "PFE", 30.03, 33.3, sector="HEALTHCARE"),
                    pos("pfe2", "PFE", 30.03, 33.3, sector="HEALTHCARE"),
                    pos("aapl", "AAPL", 20, 210, sector="TECH"),
                    pos("amd", "AMD", 14, 150),
                    pos("gld", "GLD", 8, 380, track="DEFENSE_PARKING", asset="GOLD", sector="GOLD"),
                ]),
            },
        )
        print("SEEDED_KEYS", seeded, flush=True)

        await page.reload(wait_until="networkidle")
        await page.wait_for_timeout(7000)

        async def shot(name):
            await page.wait_for_timeout(400)
            path = os.path.join(OUT, f"{name}_{TAG}.png")
            await page.screenshot(path=path)
            print("shot", os.path.basename(path), flush=True)

        await shot("top_ko")

        # 도넛 카드가 화면에 오도록 스크롤한다.
        try:
            await page.get_by_text(WEIGHT_TITLE, exact=True).first.scroll_into_view_if_needed()
            await page.evaluate("window.scrollBy(0, -80)")
        except Exception as exc:  # noqa: BLE001
            print("SCROLL_TARGET_MISSING", exc, flush=True)
        await page.wait_for_timeout(600)
        await shot("positions_ko")

        # 도넛 레전드 탭 → 가운데 표시 전환 (aria-label 은 'PFE 5.5%' 형태)
        legend = page.get_by_label(re.compile(r"^PFE \d"))
        if await legend.count():
            await legend.first.click()
            await page.wait_for_timeout(500)
            await shot("donut_pfe_selected_ko")
        else:
            print("PFE_LEGEND_NOT_FOUND", flush=True)

        # 아래 개별 포지션 줄까지 내려 한 줄로 합쳐졌는지 본다
        rows = page.get_by_text("수량", exact=False)
        if await rows.count():
            await rows.last.scroll_into_view_if_needed()
            await page.evaluate("window.scrollBy(0, 120)")
            await page.wait_for_timeout(500)
            await shot("rows_ko")

        # '모의 매수 · $1,000' 을 두 번 눌러도 줄이 늘지 않는지 — 실제 매수 경로 확인
        await page.reload(wait_until="networkidle")
        await page.wait_for_timeout(6000)
        nvda_row = page.get_by_label("NVDA detail")
        if await nvda_row.count():
            await nvda_row.first.scroll_into_view_if_needed()
            await nvda_row.first.click()
            await page.wait_for_timeout(900)
            buy = page.get_by_text(re.compile(r"^모의 매수"))
            for _ in range(2):
                if await buy.count():
                    await buy.first.click()
                    await page.wait_for_timeout(900)
            await shot("detail_after_two_buys_ko")
            close = page.get_by_label("닫기")
            if await close.count():
                await close.first.click()
                await page.wait_for_timeout(700)
            else:
                await page.keyboard.press("Escape")
                await page.wait_for_timeout(700)
            shared = page.get_by_text("수량", exact=False)
            if await shared.count():
                await shared.last.scroll_into_view_if_needed()
            await page.evaluate("window.scrollBy(0, 150)")
            await page.wait_for_timeout(500)
            await shot("rows_after_two_buys_ko")
            # 매수 뒤에도 종목 줄 수는 그대로여야 한다(도넛 5조각 = 5종목)
            print(
                "ROW_LINES",
                await page.get_by_text(re.compile(r"용량|수량")).count(),
                flush=True,
            )
        else:
            print("NVDA_ROW_NOT_FOUND", flush=True)

        # 합산 결과 확인 — 저장값에 NVDA 7줄·PFE 2줄을 넣었으니 화면에는 각 한 줄만 있어야 한다.
        nvda = await page.get_by_text("NVDA", exact=True).count()
        pfe = await page.get_by_text("PFE", exact=True).count()
        print("NVDA_TEXT_COUNT", nvda, "PFE_TEXT_COUNT", pfe, flush=True)
        print("CONSOLE_ERRORS", errors[:10], flush=True)
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
