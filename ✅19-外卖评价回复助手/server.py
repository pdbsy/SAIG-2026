#!/usr/bin/env python3
"""回声 · 本机演练，或经隔离网关访问单商户持久工作台。"""
import argparse
import json
import math
import os
import re
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from engine import LABELS, needs_verification
from workbench import TENANT_LIMIT, Problem, Workbench, check_draft

STATIC = Path(__file__).resolve().parent / "static"


def cloud_request(*args):
    from cloud import cloud_request as request
    return request(*args)


def classify_batch(*args):
    from cloud_batch import classify_batch as classify
    return classify(*args)


def tenant_board(payload):
    area = Workbench("tenant")
    rows = payload.get("rows")
    if (set(payload) not in ({"epoch", "rows"}, {"epoch", "rows", "next_id"}) or not isinstance(payload["epoch"], str)
            or not re.fullmatch("[a-f0-9]{24}", payload["epoch"])
            or not isinstance(rows, list) or len(rows) > TENANT_LIMIT):
        raise RuntimeError("评价工作台数据格式错误。")
    # 每次启动沿用 Workbench 新生成的 epoch，拒绝恢复前页面里的旧操作。
    area.next_id = payload.get("next_id", len(rows)+1)
    if type(area.next_id) is not int or not 1 <= area.next_id <= 10**12:
        raise RuntimeError("评价编号无效。")
    previous = 0
    fields = {"id", "text", "initial", "category", "mode", "created", "alert_ms", "alert_read",
              "version", "confirmed_version", "quality", "corrections", "initial_alert_ms",
              "topic", "draft", "risk", "verified", "initial_draft", "initial_topic", "draft_version", "handled"}
    for row in rows:
        if (not isinstance(row, dict) or set(row) != fields or not isinstance(row.get("id"), str)
                or not re.fullmatch(r"TXT-[0-9]{3,12}", row["id"])
                or not previous < int(row["id"][4:]) < area.next_id
                or row.get("initial") not in LABELS or row.get("category") not in LABELS
                or row.get("mode") not in ("本地规则", "人工校正")
                or type(row.get("version")) is not int or type(row.get("draft_version")) is not int
                or not 1 <= row["draft_version"] <= row["version"]
                or type(row["corrections"]) is not int or not 0 <= row["corrections"] < row["draft_version"]
                or row["quality"] not in (None, "合格", "需改进")
                or any(v is not None and (type(v) not in (float, int) or not 0 <= v < 10**12 or not math.isfinite(v))
                       for v in (row["alert_ms"], row["initial_alert_ms"]))
                or not all(isinstance(row.get(k), str) for k in ("text", "draft", "initial_draft", "topic", "initial_topic", "created"))
                or not all(type(row.get(k)) is bool for k in ("risk", "verified", "alert_read", "handled"))
                or (not row["risk"] and row["verified"])
                or (row["confirmed_version"] is not None and (
                    type(row["confirmed_version"]) is not int or row["confirmed_version"] != row["version"]
                    or row["quality"] == "需改进"))
                or (row["handled"] and not row["confirmed_version"])
                or (row["risk"] and not row["verified"] and row["confirmed_version"])):
            raise RuntimeError("评价数据格式错误，拒绝载入。")
        area.rows[row["id"]] = row
        previous = int(row["id"][4:])
    return area


class Workspace:
    def __init__(self, cloud):
        self.owner = secrets.token_urlsafe(32)
        self.viewer = secrets.token_urlsafe(32)
        self.areas = {"demo": Workbench("demo", cloud), "local": Workbench("local")}
        self.used = time.monotonic()


class Service(ThreadingHTTPServer):
    request_queue_size = 32
    daemon_threads = True

    def __init__(self, port, cloud=False, *, directory="/state"):
        self.store = None
        self.hosted = "SAIG_TENANT" in os.environ
        self.cloud_enabled = cloud and not self.hosted
        self.sessions = {}
        self.guard = threading.Lock()
        try:
            if self.hosted:
                from tenant_store import TenantStore
                self.store = TenantStore("19", {"epoch": secrets.token_hex(12), "rows": [], "next_id": 1}, directory)
                self.board = tenant_board(self.store.current)
                # New risk terms must not prevent loading an older volume or silently reuse
                # an earlier approval. Preserve the original classification and closed history.
                updated = []
                for row in self.board.rows.values():
                    if not row["handled"] and not row["risk"] and needs_verification(row["text"]):
                        self.board.flag_for_review(row)
                        updated.append(row["id"])
                if updated:
                    self.store.save({"epoch":self.board.epoch, "rows":list(self.board.rows.values()),
                                     "next_id":self.board.next_id}, "system", "risk-review:"+",".join(updated))
            super().__init__(("127.0.0.1", port), Handler)
        except BaseException:
            if self.store:
                self.store.close()
                self.store = None
            raise

    def server_close(self):
        super().server_close()
        with self.guard:
            if self.store:
                self.store.close()
                self.store = None

    def staff_action(self, actor, action, data):
        """先在独立副本完成变动并持久化，审计和数据同事务提交后再切换内存视图。"""
        from tenant_store import SaveError
        with self.guard:
            area = self.board
            if action == "report":
                return area.report()
            result = {}
            if action != "state":
                candidate = Workbench("tenant")
                candidate.epoch = area.epoch
                candidate.next_id = area.next_id
                candidate.rows = area.rows.copy()
                if action in ("import", "add"):
                    result = change(candidate, action, data)
                    operation = f"{action}:{result['imported']}:risk+{len(result['upgraded'])}"
                    if not result["imported"] and not result["upgraded"]:
                        return staff_state(area, actor, result)
                elif action == "archive":
                    row = area.row(data, allow_handled=True)
                    if not row["handled"]:
                        raise Problem("只可移除已经登记处理的评价。", 409)
                    del candidate.rows[row["id"]]
                    operation = f"archive:{row['id']}:v{row['version']}"
                else:
                    row = area.row(data).copy()
                    candidate.rows[row["id"]] = row
                    change(candidate, action, data)
                    # 质量、提醒与确认也参与并发检查，草稿编号只在改稿时增加。
                    if row["version"] == data["version"] and action != "copy":
                        row["version"] += 1
                        if row["confirmed_version"] is not None:
                            row["confirmed_version"] = row["version"]
                    operation = f"{action}:{row['id']}:v{row['version']}"
                try:
                    self.store.save({"epoch": area.epoch, "rows": list(candidate.rows.values()),
                                     "next_id": candidate.next_id}, actor, operation)
                except SaveError:
                    raise Problem("未能保存，请刷新核对后重试。", 503) from None
                self.board = area = candidate
                if action == "copy":
                    return {"draft": row["draft"]}
            return staff_state(area, actor, result)

    def session(self, key=None):
        if self.hosted:
            raise Problem("托管工作台不提供模拟会话。", 403)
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
            raise Problem("仅内置虚构样例可请求模型，请检查服务端比赛授权。", 403)
        row = area.row(data)
        if not row["expected"] or row["confirmed_version"] or (phase == "generate" and row.get("model_generated")):
            raise Problem("请选择尚未生成模型回复的待审核样例。")
        previous = row.get("suggestion")
        if phase == "draft" and not previous:
            raise Problem("请先进行云端分类。")
        text = row["text"]
        category = previous["category"] if phase == "draft" else row["category"]
    try:
        result = cloud_request(text, phase, category)
        if phase in ("classify", "generate"):
            category = result.get("category")
            if category not in LABELS:
                raise ValueError()
        draft = check_draft(result.get("draft")) if phase != "classify" else None
    except Exception:
        raise Problem("云端响应异常或含敏感内容，当前草稿已保留。", 502) from None
    with area.lock:
        row = area.row(data)
        if row["confirmed_version"] or row.get("suggestion") is not previous:
            raise Problem("当前审核状态已变化，已丢弃过期建议。", 409)
        row["cloud_class"] = category
        if phase == "generate":
            area.accept_model(row, category, draft)
        else:
            row["suggestion"] = {"category": category, "draft": draft, "id": secrets.token_hex(8)}


def batch_action(area, data):
    """Record one separate, immutable comparison in this demo. Never replace a draft."""
    with area.lock:
        if not area.cloud_enabled or area.scope != "demo":
            raise Problem("批量复核只允许内置虚构评价，请检查服务端比赛授权。", 403)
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


def screen_action(area, data):
    """One explicit model request screens the fixed set and drafts the selected review."""
    from cloud_batch import screen_batch
    with area.lock:
        if not area.cloud_enabled or area.scope != "demo":
            raise Problem("仅允许内置虚构评价使用模型。",403)
        if set(data)!={"epoch","id","version","consent"} or data.get("consent") is not True:
            raise Problem("请确认当前内置样例的模型审核。",409)
        selected = area.row(data)
        rows = list(area.rows.values())
        if len(rows)!=50 or any(not row["expected"] for row in rows):
            raise Problem("请先载入内置样例。")
        if area.batch_running or any(row["batch_class"] for row in rows) or selected.get("model_generated"):
            raise Problem("本轮已执行分类，请逐条审核。",409)
        area.batch_running = True
        index = rows.index(selected)
        versions = [row["version"] for row in rows]
    try:
        try:
            labels, draft = screen_batch([row["text"] for row in rows], index)
            if len(labels)!=len(rows) or any(label not in LABELS for label in labels):
                raise ValueError()
            draft = check_draft(draft)
        except Exception:
            raise Problem("模型未返回完整分类与回复，本轮没有生成结果。",502) from None
        with area.lock:
            selected = area.row(data)
            for row, label, version in zip(rows, labels, versions):
                row["batch_class"] = label
                if row is not selected and row["version"] == version and not row.get("model_generated"):
                    area.revise(row, mode="云端初筛", category=label, alert_read=False, alert_ms=0 if label=="差评" else None)
            selected["cloud_class"] = labels[index]
            area.accept_model(selected, labels[index], draft)
    finally:
        with area.lock:
            area.batch_running = False


def staff_state(area, actor, result):
    return {"scope": "tenant", "role": "staff", "actor": actor, "epoch": area.epoch,
            "rows": list(area.rows.values()), "stats": area.stats(), "cloud_enabled": False, **result}


STAFF_FIELDS = {
    "import": {"lines", "anonymous"}, "add": {"text", "anonymous"},
    **{name: {"id", "epoch", "version"} for name in
       ("confirm", "read", "restore", "copy", "resolve", "verify", "edit", "correct", "quality", "archive")},
}
for _name, _field in (("edit", "draft"), ("correct", "category"), ("quality", "value")):
    STAFF_FIELDS[_name].add(_field)


def change(area, action, data):
    if action == "reset":
        area.reset()
    elif action == "load":
        area.load()
    elif action in ("import", "add"):
        if data.get("anonymous") is not True:
            raise Problem("请确认只使用匿名文本。")
        return area.ingest([data.get("text")] if action == "add" else data.get("lines"))
    else:
        row = area.row(data)
        if action == "read":
            row["alert_read"] = True
        elif action == "verify":
            if not row["risk"] or row["verified"]:
                raise Problem("当前评价无需再次核实。", 409)
            row["verified"] = True
        elif action in ("copy", "resolve") and area.scope == "tenant":
            if row["confirmed_version"] != row["version"] or (row["risk"] and not row["verified"]):
                raise Problem("请先核实并确认当前版本。", 409)
            check_draft(row["draft"])
            if action == "resolve":
                row["handled"] = True
        elif action == "edit":
            area.edit(row, data.get("draft"))
        elif action == "correct":
            area.correct(row, data.get("category"))
        elif action == "quality":
            area.quality(row, data.get("value"))
        elif action == "confirm":
            if area.scope == "demo" and not row.get("model_generated"):
                raise Problem("请先生成模型回复，再审核确认。", 409)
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
            area.accept_model(row, category, suggestion["draft"])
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
            if len(self.headers.get_all("Content-Length", [])) != 1 or "Transfer-Encoding" in self.headers:
                raise ValueError()
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 512000 or self.headers.get_content_type() != "application/json":
                raise ValueError()
            def unique_fields(pairs):
                if len(dict(pairs)) != len(pairs):
                    raise ValueError()
                return dict(pairs)
            data = json.loads(self.rfile.read(length).decode("utf-8"), object_pairs_hook=unique_fields)
            if not isinstance(data, dict):
                raise ValueError()
            return data
        except (ValueError, RecursionError):
            raise Problem("请检查请求格式及大小。") from None

    def route(self):
        host = self.headers.get("Host")
        if (self.headers.get_all("Host") != [host]
                or host not in [f"{name}:{self.server.server_port}" for name in ("127.0.0.1", "localhost")]):
            raise Problem("仅限本机访问。", 403)
        get = self.command == "GET"
        if self.server.hosted:
            users = self.headers.get_all("X-Saig-User", [])
            if len(users) != 1 or not re.fullmatch(r"staff_[a-z0-9_]{1,40}", users[0]):
                raise Problem("仅限本商户工作人员。", 403)
            origins = self.headers.get_all("Origin", [])
            if (origins or not get) and origins != ["http://" + host]:
                raise Problem("仅允许同源操作。", 403)
            if self.path == "/viewer" or "X-Area" in self.headers or "X-Session" in self.headers:
                raise Problem("托管工作台不提供模拟会话。", 403)
            if self.path.startswith("/api/"):
                action = self.path[5:]
                if action not in (("state", "report") if get else STAFF_FIELDS):
                    raise Problem("托管工作台不支持该操作。", 403)
                data = self.request_data()
                if not get and set(data) != STAFF_FIELDS[action]:
                    raise Problem("请核对操作所需的字段。")
                return self.output(self.server.staff_action(users[0], action, data))
        if get and self.path in self.assets:
            name, mime = self.assets[self.path]
            body = (STATIC / name).read_bytes()
            if self.server.hosted and name == "index.html":
                body = body.replace(b'<html lang="zh-CN">', b'<html lang="zh-CN" data-hosted>')
            return self.output(body, mime=mime)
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
        cloud = not get and action in ("cloud/classify", "cloud/draft", "cloud/generate", "cloud/batch", "cloud/screen")
        if cloud and action == "cloud/batch":
            batch_action(area, data)
        elif cloud and action == "cloud/screen":
            screen_action(area, data)
        elif cloud:
            cloud_action(area, data, action.split("/")[1])
        with area.lock:
            if get and action == "report":
                return self.output(area.report())
            if get and action == "samples.csv":
                return self.output(area.sample_csv(), mime="text/csv")
            if get and action != "state":
                raise Problem("页面不存在。", 404)
            result = {}
            if not get and not cloud:
                result = change(area, action, data) or {}
            rows = list(area.rows.values())
            if not owner:
                rows = [dict(r, draft=r["initial_draft"], suggestion=None) for r in rows]
            self.output({"rows": rows, "epoch": area.epoch, "scope": scope, "role": "owner" if owner else "viewer",
                         "viewer": workspace.viewer if owner else None,
                         "tickets": area.tickets if owner else {}, "stats": area.stats(),
                         "cloud_enabled": area.cloud_enabled and owner, **result})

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
    with Service(args.port, "SAIG_TENANT" not in os.environ and bool(os.environ.get("SAIG19_API_KEY") or os.environ.get("SAIG_API_KEY"))) as server:
        print(f"SAIG #19  http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
