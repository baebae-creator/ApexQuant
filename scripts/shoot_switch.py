"""구루 전환 확인 창 + 0주 유령 포지션 정리 촬영 (2026-12-17 사용자 신고·요구).

시나리오
  1) 저장본에 CEG 0주 · TSM 2e-12주(유령) + NVDA 3주 · PFE 12주를 넣고 홈을 연다
     → 보유 목록에 0주 줄이 없어야 한다.
  2) 엔진 탭 → 구루 라이브러리 → 다른 구루(짐 사이먼스) '따라가기'
     → 매도 동의 확인 창이 뜬다(체크 전 확인 버튼 비활성).
  3) 동의 체크 → 확인 → 홈 보유가 새 구루 북으로 바뀐다(자동 집행 꺼져 있어도).
실행: LD_LIBRARY_PATH=/workspace/libs:/workspace/.libs/chromelibs python3 scripts/shoot_switch.py [en]
"""
import asyncio
import http.server
import os
import re
import socketserver
import sys
import threading
import urllib.parse

from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")
FIX = os.path.join(ROOT, "qa", "fixtures")
KO = "en" not in sys.argv[1:]
LANG = "ko" if KO else "en"
OUT = os.path.join(ROOT, "shots", "guru_v2")
PORT = 8096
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


def pos(i, ticker, shares, entry):
    return {
        "id": f"pos_seed_{i}",
        "track": "GURU_CLONE",
        "ticker": ticker,
        "assetClass": "EQUITY",
        "sector": "GENERAL",
        "shares": shares,
        "entryPrice": entry,
        "stopLow": 0,
        "trancheStep": 1,
        "openedAt": "2026-12-10T00:00:00.000Z",
    }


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
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
        await page.wait_for_timeout(1200)

        await page.evaluate(
            """(payload) => {
                const st = {
                    onboarded: true, riskAccepted: true, lang: payload.lang, currency: 'USD',
                    pro: false, autoExecute: false,
                    tuning: { guruId: 'buffett', guruAllocationPct: 100, executionMode: 'SIGNAL_ONLY' },
                    book: {
                        cash: 20000, startCash: 100000,
                        positions: payload.positions,
                        trades: [], hwm: 100000,
                        createdAt: Date.now(), navHistory: [{ t: Date.now(), v: 100000 }],
                    },
                    signals: [], scan: null,
                    broker: { alpacaMode: 'paper', kisMode: 'virtual', alpacaStatus: null, kisStatus: null,
                        alpaca: null, kis: null, alpacaPositions: 0, kisPositions: 0, kisPositionsList: [],
                        kisUsCount: 0, kisKrCount: 0, kisWarnings: [], mirror: false, autoSync: false, lastError: null },
                };
                localStorage.setItem(payload.key, JSON.stringify(st));
            }""",
            {
                "key": STORAGE_KEY,
                "lang": LANG,
                # CEG 0주 · TSM 2e-12주 = 유령(전량 매도 뒤 잔여). NVDA·PFE 는 실제 보유.
                "positions": [
                    pos(1, "CEG", 0.0, 300.0),
                    pos(2, "TSM", 2e-12, 250.0),
                    pos(3, "NVDA", 3, 150.0),
                    pos(4, "PFE", 12, 25.0),
                ],
            },
        )
        await page.reload(wait_until="networkidle")
        await page.wait_for_timeout(3500)

        await page.get_by_text("보유" if KO else "Positions", exact=False).first.scroll_into_view_if_needed()
        await page.wait_for_timeout(400)
        await page.screenshot(path=os.path.join(OUT, f"ghost_home_{LANG}.png"))
        print("shot ghost_home", flush=True)

        # 엔진 탭 → 라이브러리 열기
        await page.get_by_text("엔진" if KO else "Engine", exact=True).first.click()
        await page.wait_for_timeout(900)
        lib = "구루 전략 라이브러리" if KO else "Guru strategy library"
        await page.get_by_label(lib).first.click()
        await page.wait_for_timeout(700)
        box = page.get_by_placeholder("구루·펀드·티커 검색" if KO else "Search guru, fund or ticker")
        await box.first.fill("simons")
        await page.wait_for_timeout(700)
        follow = page.get_by_label(re.compile("^(따라가기|Follow)"))
        n = await follow.count()
        print("FOLLOW_BUTTONS", n, flush=True)
        # 첫 번째 = 짐 사이먼스(검색 결과 1건)
        await follow.first.click()
        await page.wait_for_timeout(900)
        await page.screenshot(path=os.path.join(OUT, f"switch_modal_{LANG}.png"))
        print("shot switch_modal", flush=True)

        # 동의 체크
        consent = page.get_by_label("새 구루에 없는 기존 보유 종목 매도에 동의합니다" if KO else "I agree to sell")
        await consent.first.click()
        await page.wait_for_timeout(400)
        await page.screenshot(path=os.path.join(OUT, f"switch_modal_checked_{LANG}.png"))
        print("shot switch_modal_checked", flush=True)

        # 확인 → 집행
        confirm = page.get_by_text("동의하고 지금 전환" if KO else "Consent & switch now", exact=True)
        await confirm.first.click()
        await page.wait_for_timeout(5000)
        await page.get_by_text("홈" if KO else "Home", exact=True).first.click()
        await page.wait_for_timeout(1500)
        await page.get_by_text("보유" if KO else "Positions", exact=False).first.scroll_into_view_if_needed()
        await page.wait_for_timeout(500)
        await page.evaluate("window.scrollBy(0, -40)")
        await page.wait_for_timeout(300)
        await page.screenshot(path=os.path.join(OUT, f"switch_done_home_{LANG}.png"))
        print("shot switch_done_home", flush=True)

        # 저장된 상태도 확인 — 0주 줄이 저장본에 남지 않았는지
        stored = await page.evaluate("(k) => localStorage.getItem(k)", STORAGE_KEY)
        print("STORED_POSITIONS", stored[:1200], flush=True)
        print("PAGE_ERRORS", errors[:5], flush=True)
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
