#!/usr/bin/env python3
"""本地演示服务。运行 python3 -B server.py --port 8713。"""
import argparse
import json
import os
from pathlib import Path
import threading
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import Request, HTTPRedirectHandler, ProxyHandler, build_opener

from ledger import Problem, Sandbox, require

STATIC = Path(__file__).parent / "static"
ASSETS = {"/": ("index.html", "text/html"), "/style.css": ("style.css", "text/css"),
          "/af-crayon-hand.woff2": ("af-crayon-hand.woff2", "font/woff2"), "/af-frame.svg": ("af-frame.svg", "image/svg+xml"), "/af-rule.svg": ("af-rule.svg", "image/svg+xml"),
          "/appearance.js": ("appearance.js", "text/javascript"), "/appearance.css": ("appearance.css", "text/css"),
          "/app.js": ("app.js", "text/javascript"), "/river.svg": ("river.svg", "image/svg+xml"),
          "/mark.svg": ("mark.svg", "image/svg+xml")}
ENDPOINT = "https://llm.markyin.com/v1/chat/completions"
MODEL = "qwen3.8-flash"
PROMPT = ("给首次使用积分沙盒的同学，用80字以内中文解释这个固定虚构样例。"
          "甲有200积分，乙有100积分。甲冻结12积分，乙送达，甲确认后乙收取12积分。"
          "说明冻结时和确认后的余额，以及总额为何不变。只解释样例，不给指令，不用Markdown。")


def api_key():
    return (os.environ.get("SAIG13_API_KEY", "").strip() or os.environ.get("SAIG_API_KEY", "").strip())


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class Explainer:
    def __init__(self):
        self.enabled = bool(api_key())
        self.lock = threading.Lock()
        self.answer = None

    def explain(self):
        require(self.enabled, "当前仅开放本地样例。", 403)
        with self.lock:
            if self.answer:
                return self.answer
            try:
                payload = {"model": MODEL, "messages": [{"role": "user", "content": PROMPT}],
                           "max_tokens": 600}
                request = Request(ENDPOINT, data=json.dumps(payload).encode(), headers={
                    "Authorization": "Bearer " + api_key(), "Content-Type": "application/json"})
                with build_opener(ProxyHandler({}), NoRedirect()).open(request, timeout=15) as res:
                    text = json.loads(res.read(65536))["choices"][0]["message"]["content"]
                if not isinstance(text, str) or not text.strip() or len(text) > 600 or api_key() in text:
                    raise ValueError()
                self.answer = text.strip()
                return self.answer
            except Exception:
                raise Problem("云端讲解暂不可用，本地账本不受影响。", 502) from None


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def respond(self, code, obj, mime="application/json"):
        body = obj if isinstance(obj, bytes) else json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'")
        self.end_headers()
        self.wfile.write(body)

    def handle_call(self):
        host = self.headers.get("Host", "")
        require(host in {f"{name}:{self.server.server_port}" for name in ("127.0.0.1", "localhost")},
                "仅限本机演示。", 403)
        path = self.path.partition("?")[0]
        box, ai = self.server.box, self.server.ai
        token = self.headers.get("X-Session", "")
        if self.command == "GET":
            if len(path) == 3 and path[0] == "/" and path[1:].isascii() and path[1:].isdigit():
                path = "/"
            if path in ASSETS:
                name, mime = ASSETS[path]
                return self.respond(200, (STATIC / name).read_bytes(), mime)
            require(path == "/api/state", "未找到。", 404)
            return self.respond(200, dict(box.snapshot(token), cloud=ai.enabled))
        require(self.headers.get("Origin") == "http://" + host, "请求来源不符。", 403)
        require(self.headers.get_content_type() == "application/json", "请提交 JSON。", 415)
        size = int(self.headers.get("Content-Length", "0"))
        require(0 < size <= 4096, "请求大小无效。", 413)
        data = json.loads(self.rfile.read(size))
        require(type(data) is dict, "请求格式无效。")
        if path == "/api/role" and set(data) == {"role"}:
            require(data["role"] != "00", "模拟复核台需单独验证访问码。", 403)
            token = box.switch(token, data["role"])
            return self.respond(200, dict(box.snapshot(token), token=token, cloud=ai.enabled))
        if path == "/api/review/login" and set(data) == {"code"}:
            require(not token, "请独立打开模拟复核页面。", 403)
            token = box.switch(None, "00", data["code"])
            return self.respond(200, dict(box.snapshot(token), token=token, cloud=ai.enabled))
        if path == "/api/logout" and not data:
            box.logout(token)
            return self.respond(200, {"ok": True})
        if path == "/api/action":
            oid = box.transact(token, data)
            return self.respond(200, dict(box.snapshot(token), focus=oid, cloud=ai.enabled))
        if path == "/api/example" and not data:
            box.role(token)
            return self.respond(200, {"model": MODEL, "answer": ai.explain()})
        raise Problem("未找到。", 404)

    def do_GET(self):
        try:
            self.connection.settimeout(10)
            self.handle_call()
        except Problem as error:
            self.respond(error.status, {"error": str(error)})
        except (ValueError, RecursionError):
            self.respond(400, {"error": "请求格式无效。"})
        except OSError:
            pass

    do_POST = do_GET


class Demo(ThreadingHTTPServer):
    # 并排打开多个角色页面时，允许浏览器同时请求首屏资源。
    request_queue_size = 64

    def __init__(self, port):
        self.box, self.ai = Sandbox(), Explainer()
        super().__init__(("127.0.0.1", port), Handler)

    def show_review_access(self):
        if sys.stdout.isatty():
            print(f"模拟复核台 http://127.0.0.1:{self.server_port}/00", flush=True)
            print(f"本次模拟复核访问码：{self.box.review_code}", flush=True)

    def service_actions(self):
        self.box.tick()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8713)
    args = parser.parse_args()
    with Demo(args.port) as server:
        print(f"豚豚互助单 · 纯积分沙盒 http://127.0.0.1:{server.server_port}/", flush=True)
        server.show_review_access()
        try:
            server.serve_forever(poll_interval=0.2)
        except KeyboardInterrupt:
            pass
