#!/usr/bin/env python3
"""回声 · 仅本机模拟，按浏览器标签页隔离会话。"""
import argparse
import json
import os
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from cloud import cloud_request
from cloud_batch import classify_batch
from engine import LABELS, draft_reply
from workbench import Problem, Workbench, check_draft

STATIC = Path(__file__).resolve().parent / "static"


class Workspace:
    def __init__(self, cloud):
        self.owner = secrets.token_urlsafe(32)
        self.viewer = secrets.token_urlsafe(32)
        self.areas = {"demo": Workbench("demo", cloud), "local": Workbench("local")}
        self.used = time.monotonic()


class Service(ThreadingHTTPServer):
    request_queue_size = 32
    daemon_threads = True

    def __init__(self, port, cloud=False):
        self.cloud_enabled = cloud
        self.sessions = {}
        self.guard = threading.Lock()
        super().__init__(("127.0.0.1", port), Handler)

    def session(self, key=None):
        with self.guard:
            for workspace in list(self.sessions.values()):
                if time.monotonic() - workspace.used > 4 * 3600:
                    self.sessions.pop(workspace.owner, None)
                    self.sessions.pop(workspace.viewer, None)
            if key is None:
                if len(self.sessions) >= 128:
                    raise Problem("本机演练会话已满，请稍后再试。", 429)
                workspace = Workspace(self.cloud_enabled)
                self.sessions[workspace.owner] = self.sessions[workspace.viewer] = workspace
                return workspace
            workspace = self.sessions.get(key)
            if not workspace:
                raise Problem("会话已过期，请重新打开工作台。", 401)
            workspace.used = time.monotonic()
            return workspace


def cloud_action(area, data, phase):
    """先显示分类建议，再请求草稿。响应只能附加到发起请求的版本。"""
    with area.lock:
        if not area.cloud_enabled or area.scope != "demo":
            raise Problem("仅允许已启用云端的内置样例。", 403)
        row = area.row(data)
        if not row["expected"] or row["confirmed_version"]:
            raise Problem("请选择待审核的内置样例。")
        previous = row.get("suggestion")
        if phase == "draft" and not previous:
            raise Problem("请先进行云端分类。")
        text = row["text"]
        category = previous["category"] if phase == "draft" else row["category"]
    try:
        result = cloud_request(text, phase, category)
        if phase == "classify":
            category = result.get("category")
            if category not in LABELS:
                raise ValueError()
            draft = None
        else:
            draft = check_draft(result.get("draft"))
    except Exception:
        raise Problem("云端响应异常或含敏感内容，当前草稿已保留。", 502) from None
    with area.lock:
        row = area.row(data)
        if row["confirmed_version"] or row.get("suggestion") is not previous:
            raise Problem("当前审核状态已变化，已丢弃过期建议。", 409)
        row["cloud_class"] = category
        row["suggestion"] = {"category": category, "draft": draft, "id": secrets.token_hex(8)}


def batch_action(area, data):
    """Record one separate, immutable comparison in this demo. Never replace a draft."""
    with area.lock:
        if not area.cloud_enabled or area.scope != "demo":
            raise Problem("批量复核只适用于云端模式的内置模拟评价。", 403)
        if data != {"epoch": area.epoch, "consent": True} or data.get("consent") is not True:
            raise Problem("请确认当前演练的云端操作。", 409)
        rows = list(area.rows.values())
        if len(rows) != 50 or any(not r["expected"] for r in rows):
            raise Problem("请先载入内置模拟样例。")
        if area.batch_running or any(r["batch_class"] for r in rows):
            raise Problem("本轮已发起批量复核，请勿重复请求。", 409)
        area.batch_running = True
    try:
        try:
            predictions = classify_batch([r["text"] for r in rows])
            if len(predictions) != len(rows) or any(c not in LABELS for c in predictions):
                raise ValueError()
        except Exception:
            raise Problem("云端未返回完整分类。草稿和本地统计均已保留。", 502) from None
        with area.lock:
            if area.epoch != data["epoch"]:
                raise Problem("已重置演练，本次请求结果已丢弃。", 409)
            for row, label in zip(rows, predictions):
                row["batch_class"] = label
    finally:
        with area.lock:
            area.batch_running = False


def change(area, action, data):
    if action == "reset":
        area.reset()
    elif action == "load":
        area.load()
    elif action in ("import", "add"):
        if data.get("anonymous") is not True:
            raise Problem("请确认只使用匿名文本。")
        area.ingest([data.get("text")] if action == "add" else data.get("lines"))
    else:
        row = area.row(data)
        if action == "read":
            row["alert_read"] = True
        elif action == "edit":
            area.edit(row, data.get("draft"))
        elif action == "correct":
            area.correct(row, data.get("category"))
        elif action == "quality":
            area.quality(row, data.get("value"))
        elif action == "confirm":
            area.confirm(row)
        elif action == "send":
            if set(data) != {"id", "epoch", "version", "ticket"}:
                raise Problem("模拟发送仅接受已确认的版本及一次性凭据。", 409)
            area.send(row, data.get("ticket"))
        elif action == "adopt":
            suggestion = row.get("suggestion")
            if not suggestion or not suggestion["draft"] or row["confirmed_version"]:
                raise Problem("请先取得完整的云端建议。")
            if data.get("suggestion") != suggestion["id"]:
                raise Problem("建议已经更新，请重新核对。", 409)
            category = suggestion["category"]
            area.revise(row, mode="云端推理", category=category, draft=check_draft(suggestion["draft"]),
                        topic=draft_reply(row["text"], category)[0], alert_read=False,
                        alert_ms=0 if category == "差评" else None)
        elif action == "restore":
            area.restore(row)
        else:
            raise Problem("未知操作。", 404)


class Handler(BaseHTTPRequestHandler):
    server_version = "SAIG19"
    assets = {"/": ("index.html", "text/html"), "/viewer": ("index.html", "text/html"),
              "/af-crayon-hand.woff2": ("af-crayon-hand.woff2", "font/woff2"), "/af-frame.svg": ("af-frame.svg", "image/svg+xml"), "/af-rule.svg": ("af-rule.svg", "image/svg+xml"),
          "/appearance.js": ("appearance.js", "text/javascript"), "/appearance.css": ("appearance.css", "text/css"),
              "/app.js": ("app.js", "text/javascript"), "/style.css": ("style.css", "text/css")}

    def log_message(self, fmt, *args):
        pass

    def output(self, data, status=200, mime="application/json"):
        if not isinstance(data, bytes):
            data = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'")
        self.end_headers()
        self.wfile.write(data)

    def request_data(self):
        if self.command == "GET":
            return {}
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 512000 or self.headers.get_content_type() != "application/json":
                raise ValueError()
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError()
            return data
        except (ValueError, RecursionError):
            raise Problem("请检查请求格式及大小。") from None

    def route(self):
        host = self.headers.get("Host")
        if host not in [f"{name}:{self.server.server_port}" for name in ("127.0.0.1", "localhost")]:
            raise Problem("仅限本机访问。", 403)
        get = self.command == "GET"
        if get and self.path in self.assets:
            name, mime = self.assets[self.path]
            return self.output((STATIC / name).read_bytes(), mime=mime)
        if self.headers.get("Origin") not in (None, "http://" + host):
            raise Problem("仅允许同源操作。", 403)
        if not self.path.startswith("/api/"):
            raise Problem("页面不存在。", 404)
        data = self.request_data()
        action = self.path[5:]
        if not get and action == "start":
            return self.output({"session": self.server.session().owner})
        key = self.headers.get("X-Session", "")
        workspace = self.server.session(key)
        owner = key == workspace.owner
        scope = self.headers.get("X-Area", "demo")
        if not owner and (not get or scope != "demo" or action != "state"):
            raise Problem("访客只可查看内置演示。", 403)
        if scope not in workspace.areas:
            raise Problem("演练区不存在。")
        area = workspace.areas[scope]
        cloud = not get and action in ("cloud/classify", "cloud/draft", "cloud/batch")
        if cloud and action == "cloud/batch":
            batch_action(area, data)
        elif cloud:
            cloud_action(area, data, action.split("/")[1])
        with area.lock:
            if get and action == "report":
                return self.output(area.report())
            if get and action == "samples.csv":
                return self.output(area.sample_csv(), mime="text/csv")
            if get and action != "state":
                raise Problem("页面不存在。", 404)
            if not get and not cloud:
                change(area, action, data)
            rows = list(area.rows.values())
            if not owner:
                rows = [dict(r, draft=r["initial_draft"], suggestion=None) for r in rows]
            self.output({"rows": rows, "epoch": area.epoch, "scope": scope, "role": "owner" if owner else "viewer",
                         "viewer": workspace.viewer if owner else None,
                         "tickets": area.tickets if owner else {}, "stats": area.stats(),
                         "cloud_enabled": area.cloud_enabled and owner})

    def do_GET(self):
        try:
            self.route()
        except Problem as problem:
            self.output({"error": str(problem)}, problem.status)
        except (BrokenPipeError, ConnectionResetError):
            pass

    do_POST = do_GET


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="外卖评价回复助手")
    parser.add_argument("--port", type=int, default=8719)
    parser.add_argument("--enable-cloud", action="store_true")
    args = parser.parse_args()
    with Service(args.port, args.enable_cloud and bool(os.environ.get("SAIG_API_KEY"))) as server:
        print(f"SAIG #19  http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
