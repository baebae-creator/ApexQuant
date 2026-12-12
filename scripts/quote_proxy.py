"""검수용 Yahoo 차트 프록시 — qa/fixtures 의 실제 1년 일봉을 CORS 와 함께 내려준다.

웹(Expo export)은 Yahoo 를 직접 부를 수 없어(CORS), 스크린샷 검수 때만 이 서버를
EXPO_PUBLIC_QUOTE_BASE 로 지정한다. 앱 빌드에는 포함되지 않는다.
실행: python3 scripts/quote_proxy.py [port]
"""
import http.server
import os
import socketserver
import sys
import urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FIX = os.path.join(ROOT, "qa", "fixtures")
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8099


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if "/v8/finance/chart/" not in path:
            self.send_error(404)
            return
        symbol = urllib.parse.unquote(path.split("/v8/finance/chart/", 1)[1]).strip("/")
        fn = os.path.join(FIX, urllib.parse.quote(symbol, safe="") + ".json")
        if not os.path.exists(fn):
            self.send_error(404, f"no fixture {symbol}")
            return
        with open(fn, "rb") as f:
            body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "public, max-age=300")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class Reuse(socketserver.TCPServer):
    allow_reuse_address = True


if __name__ == "__main__":
    with Reuse(("127.0.0.1", PORT), Handler) as httpd:
        print(f"quote proxy on http://127.0.0.1:{PORT} ({len(os.listdir(FIX))} fixtures)")
        httpd.serve_forever()
