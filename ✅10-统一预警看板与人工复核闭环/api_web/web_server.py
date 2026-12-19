"""Standalone, loopback-only browser comparison. No access to uploads, weights or duty data."""
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import http.client
import json
import mimetypes
import os
from pathlib import Path
import secrets
import sys
import threading
import time
import webbrowser

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "compare"))
import provider  # noqa: E402
from grading import MODEL  # noqa: E402
from demo_inputs import checked, SUITE  # noqa: E402

NAMES = ["客流预警", "车辆与行人", "倒地提示", "冲突复核", "异常聚集", "长刃形物品", "以图寻物", "遮挡与包裹", "描述查物"]
ASSETS = {"/" + s: HERE.parent / "web" / s for s in (
    "appearance.js", "graphite.css", "control.css", "af-crayon-hand.woff2",
    "af-frame.svg", "af-rule.svg", "mark.svg")}
ASSETS.update({"/" + s: HERE / s for s in ("index.html", "ui.js", "ui.css")})
ASSETS["/"] = HERE / "index.html"


class Session:
    def __init__(self, get_secret, out, task="10"):
        data = checked()
        if task != "10":
            if task not in data:
                raise ValueError("请指定 01 至 10。")
            data = {task: data[task]}
        self.get_secret = get_secret
        self.lock = threading.Lock()
        self.busy = False
        self.assets = {}
        self.tasks = []
        self.nonce = secrets.token_urlsafe(24)
        self.file = out / MODEL / ("同图OpenAI-" + str(time.time_ns()) + ".json")
        self.report = dict(suite=SUITE, model=MODEL, source="OpenAI Web · 公开合成演示",
                           started=datetime.now(timezone.utc).isoformat(), results={}, requests_attempted=0)
        for n, case in data.items():
            paths = []
            for i, image in enumerate(case["images"]):
                path = f"/sample/{n}/{i}"
                self.assets[path] = image
                paths.append(path)
            self.tasks.append(dict(id=n, name=NAMES[int(n)-1], prompt=case["prompt"], images=paths))

    def state(self):
        with self.lock:
            return dict(model=MODEL, suite=SUITE, tasks=self.tasks, busy=self.busy, nonce=self.nonce,
                        results=dict(self.report["results"]), attempts=self.report["requests_attempted"],
                        limit=len(self.tasks))

    def save(self):
        self.file.parent.mkdir(exist_ok=True, parents=True)
        tmp = self.file.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.report, indent=2, ensure_ascii=False))
        tmp.replace(self.file)

    def run(self, n):
        with self.lock:
            if not isinstance(n, str) or n not in {t["id"] for t in self.tasks}:
                return 400, "仅支持当前页面列出的固定题目"
            if self.busy:
                return 409, "已有测试正在进行，请稍后刷新"
            if n in self.report["results"] or self.report["requests_attempted"] >= len(self.tasks):
                return 409, "本次会话已尝试该题，未重复调用"
            self.busy = True
        try:
            secret = self.get_secret()
            if not secret:
                return 503, "未找到可用的 OpenAI 专用密钥。请检查服务端 SAIG10_OPENAI_API_KEY 或私有 .env，未发起请求。"
            checked()  # Verify the public samples again before reserving a paid attempt.
            with self.lock:
                self.report["requests_attempted"] += 1
                self.report["state"] = "进行中"
                self.report["results"][n] = dict(state="请求中，未确认完成")
                self.save()
            start = time.perf_counter()
            try:
                result = provider.request(n, secret)
            except (OSError, http.client.HTTPException):
                result = dict(state="连接失败或超时，计费状态未知")
            except Exception:
                result = dict(state="接口结果不符合固定题单约定")
            result["seconds"] = round(time.perf_counter() - start, 4)
            with self.lock:
                self.report["results"][n] = result
                done = sum(r["state"] == "已实测" for r in self.report["results"].values())
                self.report["state"] = "完成" if done == len(self.tasks) else "部分或全部未完成"
                self.save()
            if result["state"] != "已实测":
                code = result.get("code", "")
                reason = f"（{code}）" if code else ""
                return 502, result["state"] + reason + "。本题不会自动重试。"
            return 200, ""
        finally:
            with self.lock:
                self.busy = False


class WebServer(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 32

    def __init__(self, port, get_secret, out, task="10"):
        self.session = Session(get_secret, out, task)
        super().__init__(("127.0.0.1", port), WebRequest)

    def handle_error(self, *_):
        pass


class WebRequest(BaseHTTPRequestHandler):
    server_version = "StreetWeb"
    sys_version = ""

    def log_message(self, *_):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def send(self, data, status=200, mime="application/json; charset=utf-8"):
        if isinstance(data, dict):
            data = json.dumps(data, ensure_ascii=False, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Content-Security-Policy",
            "default-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; "
            "style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def same_site(self):
        host = self.headers.get("Host", "")
        return (host == f"127.0.0.1:{self.server.server_port}"
                and self.headers.get("Sec-Fetch-Site") not in ("cross-site", "same-site")
                and self.headers.get("Origin", "http://" + host) == "http://" + host)

    def do_GET(self):
        if not self.same_site():
            return self.send({"error": "仅允许本机访问"}, 403)
        session = self.server.session
        if self.path == "/api/state":
            return self.send(session.state())
        if self.path in session.assets:
            return self.send(session.assets[self.path], 200, "image/jpeg")
        src = ASSETS.get(self.path)
        if src and src.is_file() and not src.is_symlink():
            return self.send(src.read_bytes(), 200, mimetypes.guess_type(src)[0] or "application/octet-stream")
        return self.send({"error": "没有此资源"}, 404)

    def do_POST(self):
        h = self.headers
        session = self.server.session
        if not (self.same_site() and h.get("Origin") == "http://" + h.get("Host", "")
                and h.get("Sec-Fetch-Site") == "same-origin"
                and h.get("X-Street-Web") == session.nonce):
            return self.send({"error": "请从当前网页明确发起操作"}, 403)
        if self.path != "/api/run":
            return self.send({"error": "无此操作"}, 404)
        if h.get_content_type() != "application/json" or h.get("Transfer-Encoding"):
            return self.send({"error": "仅接受固定题号"}, 415)
        try:
            length = int(h.get("Content-Length", "0"))
            if not 0 < length <= 64:
                raise ValueError
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict) or set(data) != {"task"}:
                raise ValueError
        except (ValueError, TypeError, TimeoutError):
            return self.send({"error": "仅接受固定题号，不接受图片或文字"}, 400)
        try:
            status, message = session.run(data["task"])
        except Exception:
            return self.send({"error": "题单或记录异常，请核对会话状态。未自动重试。"}, 500)
        return self.send(session.state() if status == 200 else {"error": message}, status)


def serve(port, get_secret, open_browser=False, task="10"):
    os.umask(0o077)
    with WebServer(port, get_secret, Path.home() / ".local" / "share" / "saig-2026" / "reports", task) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print("街角手记 · API 网页  " + url + "   按 Ctrl+C 停止", flush=True)
        if open_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
