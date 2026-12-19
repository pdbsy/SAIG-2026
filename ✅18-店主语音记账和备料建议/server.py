"""SAIG #18 loopback web app. No user audio or ledger is sent to a cloud service."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import threading
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from checks import CHECKS
from ledger import (BOUNDARY_TEXT, DEMO_DATE, EntryError, decimal_text, judge,
                    parse_batch, sample_book, summarize, validation, with_id)
import calculator
import catalog
import voice

ROOT = Path(__file__).resolve().parent
HOSTED_POST = {"/api/session", "/api/dashboard", "/api/catalog", "/api/preview",
               "/api/commit", "/api/remove", "/api/reconcile"}


def beijing_today():
    return datetime.now(timezone(timedelta(hours=8))).date().isoformat()


def check_revision(data, revision):
    if type(data.get("revision")) is not int or data["revision"] != revision:
        raise EntryError("账本已变化，请刷新后重新核对。")

# No user-supplied transcript is forwarded. Cloud mode is restricted to fixed, fictional fixtures.
def cloud_fixture(case_id):
    if not isinstance(case_id, int) or isinstance(case_id, bool) or not 1 <= case_id <= len(CHECKS):
        raise EntryError("云端演示仅支持内置虚构样例。")
    key = os.getenv("SAIG18_API_KEY") or os.environ.get("SAIG_API_KEY")
    if not key:
        raise EntryError("服务端未配置比赛授权。配置 SAIG18_API_KEY 或 SAIG_API_KEY 后重启再试。")
    case = CHECKS[case_id - 1]
    payload = {"model": "qwen3.8-flash", "temperature": 0,
               "messages": [{"role": "system", "content": "从虚构面馆口述单句提取JSON对象：product, direction(income/expense), quantity, unit, unit_cents, total_cents。金额单位分。仅返回JSON。"},
                            {"role": "user", "content": case["text"]}]}
    req = urllib.request.Request("https://llm.markyin.com/v1/chat/completions", json.dumps(payload, ensure_ascii=False).encode(),
                                 {"Content-Type": "application/json", "Authorization": "Bearer " + key}, method="POST")
    try:
        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *args, **kwargs):
                return None
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=12) as res:
            response = json.loads(res.read(256_000))
        content = response["choices"][0]["message"]["content"]
        parsed = json.loads(content)
        fields = ("product", "direction", "quantity", "unit", "unit_cents", "total_cents")
        actual = {f: parsed[f] for f in fields}
        actual["quantity"] = decimal_text(Decimal(str(actual["quantity"])))
        expected = {f: case["expected"][f] for f in fields}
        if actual != expected:
            return {"matched": False, "message": "云端结果与规则底稿不符，未入账。"}
        return {"matched": True, "message": "云端字段与规则底稿一致，未入账。"}
    except Exception:
        raise EntryError("云端样例请求失败或格式不符合要求，未入账。") from None


class Store:
    """A versioned snapshot per account. Compare-and-swap protects concurrent tabs."""
    hosted = False
    def __init__(self, filename):
        self.lock = threading.RLock()
        self.db = sqlite3.connect(filename, check_same_thread=False)
        with self.db:
            self.db.execute("""CREATE TABLE IF NOT EXISTS accounts(
                          owner TEXT PRIMARY KEY, salt BLOB, verifier BLOB,
                          revision INTEGER NOT NULL DEFAULT 0, entries TEXT NOT NULL)""")
            if "catalog" not in {row[1] for row in self.db.execute("PRAGMA table_info(accounts)")}:
                self.db.execute("ALTER TABLE accounts ADD COLUMN catalog TEXT NOT NULL DEFAULT '[]'")
        self.sessions = {}

    def login(self, data):
        account = data.get("account")
        demo = account in ("A", "B")
        if demo:
            scope = data.get("scope", "")
            if not isinstance(scope, str) or not re.fullmatch("[a-f0-9]{64}", scope):
                raise EntryError("请允许本机浏览器存储演示标识。")
            owner = ("A-noodles-" if account == "A" else "B-") + hashlib.sha256(scope.encode()).hexdigest()
            with self.db:
                self.db.execute("INSERT OR IGNORE INTO accounts(owner,entries) VALUES (?,?)",
                                (owner, json.dumps(sample_book() if account == "A" else [])))
        else:
            if not isinstance(account, str) or not re.fullmatch(r"[\w-]{2,24}", account):
                raise EntryError("账本名需为 2 至 24 个汉字、字母、数字或下划线。")
            password = data.get("password")
            if not isinstance(password, str) or not 8 <= len(password) <= 100:
                raise EntryError("请设置 8 至 100 位口令。")
            owner = "owner-" + account
            known = self.db.execute("SELECT salt, verifier FROM accounts WHERE owner=?", (owner,)).fetchone()
            salt = known[0] if known else secrets.token_bytes(16)
            verifier = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 600000)
            if data.get("create") is True:
                if known:
                    raise EntryError("账本名已被使用，请登录或换一个名称。")
                with self.db:
                    self.db.execute("INSERT INTO accounts(owner,salt,verifier,entries) VALUES (?,?,?,'[]')",
                                    (owner, salt, verifier))
            elif not known or not secrets.compare_digest(known[1], verifier):
                raise EntryError("账本名或口令不正确。")
        token = secrets.token_urlsafe(32)
        self.sessions[token] = {"owner": owner, "account": account, "demo": demo,
                                "pending": {}, "time": time.monotonic()}
        return {"token": token, "account": account, "demo": demo}

    def current(self, token):
        session = self.sessions.get(token)
        if session and time.monotonic() - session["time"] > 1800:
            self.sessions.pop(token, None)
            return None
        if session:
            session["time"] = time.monotonic()
        return session

    def read(self, owner):
        rev, blob, extra = self.db.execute("SELECT revision, entries, catalog FROM accounts WHERE owner=?", (owner,)).fetchone()
        return rev, json.loads(blob), catalog.active_items(json.loads(extra))

    def save(self, owner, revision, book, items, operation, duplicates=None):
        with self.db:
            changed = self.db.execute("""UPDATE accounts SET entries=?, catalog=?, revision=revision+1
                                         WHERE owner=? AND revision=?""",
                                      (json.dumps(book), json.dumps({"items": items}), owner, revision))
            if changed.rowcount != 1:
                raise EntryError("账本刚有更新，请刷新后重新核对。")

    def calculate(self, token, session, route, data):
        # Build operands under the lock. Slow inference must not block other accounts.
        preview = route == "/api/preview"
        with self.lock:
            if self.current(token) is not session:
                return None
            owner = session["owner"]
            revision, book, items = self.read(owner)
            if preview:
                session["pending"].clear()
                session["draft"] = draft = object()
                if "revision" in data:
                    check_revision(data, revision)
                engine = data.get("engine", "rules" if self.hosted else "model")
                if self.hosted and engine != "rules":
                    raise EntryError("共享账本仅支持规则核算。")
                if not self.hosted and engine != "model":
                    raise EntryError("本机记账使用离线大模型，请配置模型后重新核对。")
                fields = []
                entries, corrected = parse_batch(data.get("text"), data.get("day"), fields,
                                                  open_items=True, prices=data.get("prices"))
                choices = data.get("choices", {})
                unknown, additions = catalog.classify(entries, items, choices)
                if unknown:
                    return {"unknown": unknown}
                edit = data.get("edit")
                if edit is not None and (len(entries) != 1 or not any(old["id"] == edit for old in book)):
                    raise EntryError("更正一次只改原账目一笔，请重新选择流水。")
                if edit and any(old.get("cleared") and old["id"] == edit for old in book):
                    raise EntryError("该笔已核对，请先在账本报表中解除核对。")
                remaining = [old for old in book if old["id"] != edit]
                duplicates = []
                for index, entry in enumerate(entries, 1):
                    matches = [old for old in remaining if all(old[k] == v for k, v in entry.items())]
                    if matches and not self.hosted:
                        raise EntryError(f"第 {index} 笔已存在，整组没有写入。请检查流水。")
                    if matches:
                        duplicates.append({"index": index, "original_id": matches[-1]["id"],
                                           "cleared": bool(matches[-1].get("cleared")), "count": len(matches)})
            else:
                if data.get("revision") != revision:
                    raise EntryError("账本已变化，请刷新后重新计算。")
                summary = summarize(book, data.get("day"), data.get("weather"), data.get("scenario"))

        if preview:
            result = calculator.amounts(entries, fields) if engine == "model" else {}
        else:
            result = calculator.overview(summary, data.get("task"), data.get("dish"))

        with self.lock:
            if self.current(token) is not session:
                return None
            if self.read(owner)[0] != revision:
                raise EntryError("账本已变化，请刷新后重新计算。")
            if not preview:
                return result
            if session.get("draft") is not draft:
                raise EntryError("输入已更新，请重新核对。")
            ticket = secrets.token_urlsafe(24)
            session["pending"][ticket] = (revision, entries, edit, additions, duplicates)
            return dict(result, entries=entries, corrected=corrected, token=ticket, engine=engine,
                        choices=choices, duplicates=duplicates)

    def ledger(self, session, route, data):
        owner = session["owner"]
        revision, book, items = self.read(owner)
        if route == "/api/dashboard":
            day = beijing_today() if self.hosted else DEMO_DATE.isoformat()
            summary = summarize(book, data.get("day", day), data.get("weather", "sunny"), data.get("scenario"))
            records = sorted(reversed(book), key=lambda e: e["day"], reverse=True)
            result = {"summary": summary, "records": records, "revision": revision, "catalog": items}
            if self.hosted:
                result["epoch"] = self.epoch
            return result
        if route == "/api/catalog":
            check_revision(data, revision)
            items = catalog.change(items, data)
            self.save(owner, revision, book, items, "catalog." + data["action"])
            session["pending"].clear()
            return {"ok": True}
        if route == "/api/reconcile":
            check_revision(data, revision)
            ids, cleared = data.get("ids"), data.get("cleared")
            if (type(cleared) is not bool or not isinstance(ids, list) or not 1 <= len(ids) <= 50
                    or not all(isinstance(key, str) for key in ids) or len(set(ids)) != len(ids)):
                raise EntryError("请选择 1 至 50 笔不同的流水。")
            selected = set(ids)
            matches = [e for e in book if e["id"] in selected]
            if len(matches) != len(ids) or any(bool(e.get("cleared")) == cleared for e in matches):
                raise EntryError("流水或核对状态已变化，整组未修改。请刷新后重试。")
            updated = [dict(e, cleared=cleared) if e["id"] in selected else e for e in book]
            self.save(owner, revision, updated, items, "reconcile" if cleared else "unreconcile")
            session["pending"].clear()
            return {"ok": True, "revision": revision + 1, "count": len(ids)}
        if route == "/api/commit":
            proposal = session["pending"].get(data.get("token"))
            if not proposal:
                raise EntryError("这次确认已失效，请重新核对。")
            original, entries, edit, additions, duplicates = proposal
            if original != revision:
                session["pending"].clear()
                raise EntryError("账本已变化，请刷新后重新核对。")
            if duplicates and data.get("confirm_duplicate") is not True:
                raise EntryError("已有相同流水。请确认确有另一笔交易后再独立入账。")
            session["pending"].clear()
            saved = [with_id(e) for e in entries]
            book = [old for old in book if old["id"] != edit] + saved
            refs = [dict(ref, new_id=saved[ref["index"] - 1]["id"]) for ref in duplicates]
            self.save(owner, revision, book, items + additions, "edit" if edit else "commit", refs)
            return {"records": saved, "added": additions}
        if route in ("/api/remove", "/api/reset"):
            check_revision(data, revision)
            if route == "/api/remove":
                if any(e.get("cleared") and e["id"] == data.get("id") for e in book):
                    raise EntryError("该笔已核对，请先在账本报表中解除核对。")
                keep = [e for e in book if e["id"] != data.get("id")]
                if len(keep) == len(book):
                    raise EntryError("找不到这笔，请刷新后重试。")
                book = keep
            else:
                if not session["demo"] or data.get("mode") not in ("full", "practice", "empty"):
                    raise EntryError("仅演示店铺可重置。")
                book = [] if data["mode"] == "empty" else sample_book(data["mode"] == "full")
                items = catalog.BASE
            self.save(owner, revision, book, items, route.rsplit("/", 1)[-1])
            return {"ok": True}
        raise EntryError("未找到该操作。")


def audit_operation(before, after, operation, duplicates):
    """Persist only changed business fields. Never include raw requests, drafts or tickets."""
    def delta(section, key, fields):
        old = {key(row): row for row in before[section]}
        new = {key(row): row for row in after[section]}

        def values(row):
            if row is None:
                return None
            data = {field: row[field] for field in fields}
            if section == "records":
                data["cleared"] = bool(row.get("cleared"))
            return data

        if operation == "edit" and section == "records":
            # Corrections issue a fresh ID. Retain the original and replacement as one pair.
            source, = old.keys() - new.keys()
            target, = new.keys() - old.keys()
            return [{"before": values(old[source]), "after": values(new[target])}]
        return [{"before": values(old.get(k)), "after": values(new.get(k))}
                for k in dict.fromkeys([*old, *new]) if old.get(k) != new.get(k)]

    changes = {
        "type": operation, "revision": after["revision"],
        "records": delta("records", lambda r: r["id"],
                         ("id", "day", "direction", "product", "quantity", "unit", "unit_cents", "total_cents")),
        "catalog": delta("catalog", lambda r: (r["list"], r["product"]),
                         ("list", "product", "unit", "unit_cents")),
        "duplicate_refs": duplicates or []
    }
    return json.dumps(changes, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


class HostedStore(Store):
    """One writer and one shared ledger per tenant. Only previews are staff-specific."""
    hosted = True

    def __init__(self):
        from tenant_store import TenantStore, SaveError
        self.epoch = secrets.token_urlsafe(18)
        self.lock = threading.RLock()
        self.sessions = {}
        self.save_error = SaveError
        self.db = TenantStore("18", {"revision": 0, "records": [], "catalog": []})
        try:
            data = self.db.current
            if (type(data.get("revision")) is not int or data["revision"] < 0 or
                    not all(isinstance(data.get(key), list) for key in ("records", "catalog"))):
                raise RuntimeError("共享账本格式异常，拒绝初始化。")
        except BaseException:
            self.db.close()
            raise

    def current(self, token):
        session = super().current(token)
        if not session:
            session = self.sessions[token] = {"owner": token, "account": token, "demo": False,
                                              "pending": {}, "time": time.monotonic()}
        return session

    def read(self, owner):
        data = self.db.current
        return data["revision"], data["records"], data["catalog"]

    def save(self, owner, revision, book, items, operation, duplicates=None):
        # Mutations build replacement lists. Publish them only after both SQLite writes commit.
        if self.db.current["revision"] != revision:
            raise EntryError("账本已变化，请刷新后重新核对。")
        snapshot = {"revision": revision + 1, "records": book, "catalog": items}
        audit = audit_operation(self.db.current, snapshot, operation, duplicates)
        try:
            self.db.save(snapshot, owner, audit)
        except self.save_error:
            raise sqlite3.OperationalError("共享账本未保存") from None
        self.db.current = snapshot


ASSETS = {"/": ("index.html", "text/html"), "/00": ("index.html", "text/html"),
          "/00/": ("index.html", "text/html"), "/00/catalog.js": ("catalog.js", "text/javascript"),
          "/00/catalog.css": ("catalog.css", "text/css"), "/af-crayon-hand.woff2": ("af-crayon-hand.woff2", "font/woff2"), "/af-frame.svg": ("af-frame.svg", "image/svg+xml"), "/af-rule.svg": ("af-rule.svg", "image/svg+xml"),
          "/appearance.js": ("appearance.js", "text/javascript"), "/appearance.css": ("appearance.css", "text/css"),
          "/app.js": ("app.js", "text/javascript"),
          "/style.css": ("style.css", "text/css"), "/guide": ("guide.html", "text/html"),
          "/guide.css": ("guide.css", "text/css"), "/recorder.js": ("recorder.js", "text/javascript")}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def respond(self, content, mime, status=200):
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; connect-src 'self'; form-action 'self'; "
                         "base-uri 'none'; frame-ancestors 'none'; object-src 'none'")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(content)

    def reply(self, data, status=200):
        self.respond(json.dumps(data).encode(), "application/json", status)

    def local_origin(self):
        hosts = self.headers.get_all("Host", [])
        if len(hosts) != 1 or hosts[0] not in (f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"):
            return False
        if self.server.store.hosted:
            names = self.headers.get_all("X-Saig-User", [])
            if len(names) != 1 or not re.fullmatch(r"staff_[a-z0-9_]{1,40}", names[0]):
                return False
        return self.headers.get_all("Origin", []) in ([], ["http://" + hosts[0]])

    def do_GET(self):
        if not self.local_origin():
            return self.reply({"error": "无权访问此账本。"}, 403)
        if self.path in ASSETS:
            filename, mime = ASSETS[self.path]
            directory = "00" if filename.startswith("catalog.") else "static"
            content = (ROOT / directory / filename).read_bytes()
            if self.server.store.hosted and filename == "index.html":
                content = content.replace(b' data-local>', b' hidden data-local>')
            return self.respond(content, mime)
        if self.path == "/api/config":
            if self.server.store.hosted:
                return self.reply({"hosted": True, "today": beijing_today(), "checks": [],
                                   "units": catalog.CATALOG_UNITS, "temporary": False,
                                   "calculator": None, "asr": False, "tts": False})
            return self.reply({"hosted": False, "checks": CHECKS, "units": catalog.CATALOG_UNITS, "boundary": BOUNDARY_TEXT, "temporary": self.server.temporary,
                               "calculator": calculator.MODEL if calculator.available() else None,
                               "asr": voice.available(), "tts": voice.available() and voice.SAY.is_file()})
        self.reply({"error": "地址不存在。"}, 404)

    def do_POST(self):
        if not self.local_origin():
            return self.reply({"error": "无权访问此账本。"}, 403)
        if self.server.store.hosted and self.path not in HOSTED_POST:
            return self.reply({"error": "共享账本不提供该操作。"}, 403)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            limit = 900_000 if self.path == "/api/listen" else 8192
            if self.headers.get_content_type() != "application/json" or not 0 < length <= limit:
                raise EntryError("请求格式不符或过长。")
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise EntryError("请求格式错误。")
            result = self.dispatch(data)
            if result is None:
                return self.reply({"error": "会话已结束，请重新进入账本。"}, 401)
            self.reply(result)
        except EntryError as exc:
            self.reply({"error": str(exc)}, 422)
        except (TypeError, KeyError, ValueError, InvalidOperation, OverflowError, RecursionError):
            self.reply({"error": "输入无效，请检查后重试。"}, 400)
        except sqlite3.Error:
            self.reply({"error": "账本读写失败，请刷新核对后再操作。"}, 503)

    def dispatch(self, data):
        store = self.server.store
        token = self.headers["X-Saig-User"] if store.hosted else self.headers.get("X-Ledger-Session", "")
        with store.lock:
            if store.hosted:
                # A restored backup can reuse a revision. The process nonce must still match.
                existing = self.path in ("/api/catalog", "/api/remove", "/api/reconcile")
                edit = self.path == "/api/preview" and data.get("edit") is not None
                if existing or edit or (self.path == "/api/preview" and "epoch" in data):
                    if data.get("epoch") != store.epoch:
                        raise EntryError("账本服务已重新启动，请刷新账本后重新核对。")
                    check_revision(data, store.db.current["revision"])
            if self.path == "/api/login":
                response = store.login(data)
                store.sessions.pop(token, None)
                return response
            session = store.current(token)
            if not session:
                return None
            if self.path == "/api/session":
                return {"account": session["account"], "demo": session["demo"], "hosted": store.hosted}
            if self.path == "/api/logout":
                store.sessions.pop(token, None)
                return {"ok": True}
            if self.path == "/api/validate":
                return validation()
            if self.path not in ("/api/cloud-fixture", "/api/listen", "/api/preview", "/api/calculate"):
                return store.ledger(session, self.path, data)

        if self.path in ("/api/preview", "/api/calculate"):
            return store.calculate(token, session, self.path, data)

        # Voice inference and optional fixture requests do not hold the ledger lock.
        if self.path == "/api/cloud-fixture":
            if not session["demo"] or data.get("confirmed") is not True or set(data) != {"confirmed", "case_id"}:
                raise EntryError("云端仅允许手动对照固定的虚构样例。")
            return cloud_fixture(data["case_id"])

        mode, index = data.get("mode"), data.get("index")
        if mode not in ("synthetic", "microphone", "file"):
            raise EntryError("未知音频来源。")
        if index is not None and (type(index) is not int or not 1 <= index <= len(CHECKS)):
            raise EntryError("请选择有效的试读句。")
        case = CHECKS[index - 1] if index else None
        if mode == "synthetic" and not case:
            raise EntryError("只能合成内置测试句。")
        try:
            transcript = voice.transcribe(data.get("pcm"), fixture=case["text"] if mode == "synthetic" else None)
        except ValueError as exc:
            raise EntryError(str(exc)) from None
        return dict(judge(case, transcript) if case else {"transcript": transcript}, source=mode)


class LocalWeb(ThreadingHTTPServer):
    # 并排打开多个角色页面时，允许浏览器同时请求首屏资源。
    request_queue_size = 64

    def server_close(self):
        super().server_close()
        if hasattr(self, "store"):
            self.store.db.close()


def make_server(port, filename=":memory:"):
    server = LocalWeb(("127.0.0.1", port), Handler)
    try:
        server.store = HostedStore() if "SAIG_TENANT" in os.environ else Store(filename)
    except BaseException:
        server.server_close()
        raise
    server.temporary = not server.store.hosted and str(filename) == ":memory:"
    return server


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8718)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--data-dir", type=Path, default=ROOT / ".local")
    mode.add_argument("--temporary", action="store_true", help="只在内存里演示，服务停止后清空所有账本")
    args = parser.parse_args()
    os.umask(0o077)
    if "SAIG_TENANT" in os.environ:
        if args.temporary or args.data_dir != ROOT / ".local":
            parser.error("共享账本使用独立数据卷，不支持本机演示参数。")
    elif not args.temporary:
        args.data_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    with make_server(args.port, ":memory:" if args.temporary else args.data_dir / "ledger.sqlite3") as server:
        print(f"SAIG #18 ready at http://127.0.0.1:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
