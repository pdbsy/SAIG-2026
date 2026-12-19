"""Street Notes loopback web service. No cloud endpoints or camera streams."""

import os

os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", TOKENIZERS_PARALLELISM="false")
import json
import re
import mimetypes
import threading
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, parse_qs
from ledger import Ledger, Conflict
import pipeline as p


class LocalServer(ThreadingHTTPServer):
    request_queue_size = 64

    def __init__(self, port, path):
        self.ledger = Ledger(path)
        self.upload = threading.BoundedSemaphore(2)
        super().__init__(("127.0.0.1", port), Request)

    def service_actions(self):
        p.prune()


class Request(BaseHTTPRequestHandler):
    server_version = "StreetNotes"
    sys_version = ""

    def log_message(self, *_):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(45)

    def respond(self, body, status=200, mime="application/json", filename=None):
        if mime == "application/json":
            body = json.dumps(body, ensure_ascii=False, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        )
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        self.send_header("Cache-Control", "no-store")
        if filename:
            self.send_header("Content-Disposition", 'attachment; filename="' + filename + '"')
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        host = self.headers.get("Host", "")
        port = self.server.server_port
        if (
            host not in (f"127.0.0.1:{port}", f"localhost:{port}")
            or self.headers.get("Sec-Fetch-Site") == "cross-site"
            or self.headers.get("Origin", "http://" + host) != "http://" + host
        ):
            return self.respond({"error": "仅允许本机同源访问"}, 403)
        try:
            url = urlsplit(self.path)
            if self.command == "POST":
                if (
                    self.headers.get("X-Street-Notes") != "local"
                    or self.headers.get_content_type() != "application/json"
                ):
                    return self.respond({"error": "请求来源或类型无效"}, 403)
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= 32 * 1024 * 1024:
                    return self.respond({"error": "一次请求不得超过 32 MB"}, 413)
                if not self.server.upload.acquire(False):
                    raise Conflict("本机忙，请稍后再试")
                try:
                    body = json.loads(self.rfile.read(length))
                    p.check(isinstance(body, dict))
                    return self.post(url.path, body)
                finally:
                    self.server.upload.release()
            return self.get(url.path, parse_qs(url.query))
        except Conflict as e:
            self.respond({"error": str(e)}, 409)
        except (ValueError, KeyError, TypeError, OverflowError, IndexError, RecursionError) as e:
            self.respond({"error": str(e)[:160] if type(e) is ValueError else "请核对输入格式"}, 400)
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            pass
        except Exception as e:
            print("本地处理失败", type(e).__name__, flush=True)
            self.respond(
                {
                    "error": str(e)
                    if str(e).startswith(("缺少本地模型", "模型校验失败"))
                    else "本地处理失败，请核对模型和运行环境"
                },
                500,
            )

    do_POST = do_GET

    def get(self, path, query):
        day = query.get("day", [date.today().isoformat()])[0]
        if path == "/api/setup":
            return self.respond(p.bootstrap())
        if path == "/api/day":
            return self.respond(self.server.ledger.day(day))
        if path == "/api/report.csv":
            body = self.server.ledger.csv(day)
            return self.respond(body, 200, "text/csv; charset=utf-8", "daily-" + day + ".csv")
        match = re.fullmatch(r"/image/(\d+)/(-?\d+)", path)
        if match:
            return self.respond(self.server.ledger.picture(*map(int, match.groups())), 200, "image/jpeg")
        match = re.fullmatch(r"/sample/(0[1-9])/(\d+)", path)
        if match:
            return self.respond(p.sample(match[1], int(match[2])), 200, "image/jpeg")
        match = re.fullmatch(r"/scene/(0[1-9])", path)
        if match:
            return self.respond(p.scene(match[1], 3), 200, "image/jpeg")
        if path.startswith("/outfits/") and path[9:] in p.OUTFIT_FILES:
            return self.respond((p.OUTFIT / path[9:]).read_bytes(), 200, "image/jpeg")
        if path.startswith("/gallery/") and path[9:] in p.FILES:
            return self.respond((p.GALLERY / path[9:]).read_bytes(), 200, "image/jpeg")
        file = path[1:] or "index.html"
        if re.fullmatch(r"[a-zA-Z0-9_-]+\.(?:js|html|svg|css|woff2|txt)", file):
            src = p.HERE / "web" / file
            if src.is_file():
                return self.respond(
                    src.read_bytes(), 200, mimetypes.guess_type(file)[0] or "application/octet-stream"
                )
        self.respond({"error": "内容不存在"}, 404)

    def post(self, path, data):
        if path == "/api/run":
            if not p.LOCK.acquire(False):
                raise Conflict("还有分析在进行，请稍后重试")
            try:
                return self.respond(p.analyze(data))
            finally:
                p.LOCK.release()
        if path == "/api/record":
            return self.respond(p.register(data, self.server.ledger))
        if path == "/api/change":
            self.server.ledger.change(*[data[k] for k in ["id", "version", "actor", "action", "reason"]])
            return self.respond({"ok": True})
        if path == "/api/download":
            return self.respond(p.download(data), 200, "application/zip", "candidates.zip")
        if path == "/api/forget":
            with p.RUN_LOCK:
                p.RUNS.pop(data["token"], None)
            return self.respond({"ok": True})
        self.respond({"error": "操作不存在"}, 404)


if __name__ == "__main__":
    import sys
    from pathlib import Path
    launcher = Path(__file__).with_name("launcher.py").resolve()
    os.execv(sys.executable, [sys.executable, "-B", "-X", "utf8", str(launcher), *sys.argv[1:]])
