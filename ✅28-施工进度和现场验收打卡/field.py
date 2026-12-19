"""Hosted rehearsal. Persist only predefined scene codes, decisions and staff IDs."""
import json
import os
import secrets
from threading import Lock
import time

from copy import deepcopy


class SessionStore:
    """Separate snapshots keep transient versions out of the shared session."""
    def __init__(self, points):
        self.current = points

    def read(self):
        return deepcopy(self.current)

    def save(self, points, actor, action):
        self.current = deepcopy(points)


def TenantStore(number, points):
    from tenant_store import TenantStore as HostedStore
    return HostedStore(number, points)


SEEDS = dict(A01="done", A02="missing", B01="mismatch", B02="review", C01="done", C02=None)
REASONS = ("missing", "color", "blur", "angle")


def ticket():
    return secrets.token_hex(16)


class Field:
    def __init__(self, *, rehearsal=False):
        self.rehearsal = rehearsal
        self.roles = ({"worker": "worker", "reviewer": "reviewer"} if rehearsal
                      else json.loads(os.environ["FIELD_ROLES"]))
        self.save_error = ()
        if not rehearsal:
            from tenant_store import SaveError
            self.save_error = SaveError
        if set(self.roles.values()) != {"worker", "reviewer"}:
            raise ValueError("需要打卡和复核两种岗位")
        # A restored snapshot must not accept a confirmation from an old browser tab.
        self.epoch = ticket()
        self.lock = Lock()
        now = int(time.time() * 1000)
        points = {code: {"version": ticket(), "history": [
            {"variant": variant, "actor": "演练", "at": now}
        ] if variant else []} for code, variant in SEEDS.items()}
        self.store = SessionStore(points) if rehearsal else TenantStore("28", points)
        if self.store.current.keys() != SEEDS.keys():
            raise ValueError("演练点位不匹配")

    def handle(self, request, write=False):
        reply = request.reply
        actor = request.server.actor if self.rehearsal else request.headers.get("X-Saig-User", "")
        role = self.roles.get(actor)
        if not role or not request.local_host():
            return reply(403, error="请使用受邀账号")
        if request.path != "/api/field":
            return reply(404, error="托管演练未开放此操作")
        if write:
            lengths = request.headers.get_all("Content-Length", [])
            if (request.headers.get_all("Origin") != ["http://" + request.headers["Host"]]
                    or request.headers.get_content_type() != "application/json"
                    or "Transfer-Encoding" in request.headers or len(lengths) != 1
                    or not lengths[0].isascii() or not lengths[0].isdigit() or len(lengths[0]) > 3
                    or not 1 <= int(lengths[0]) <= 512):
                return reply(400, error="仅接收演练操作")
            try:
                action = json.loads(request.rfile.read(int(lengths[0])).decode())
                if (not isinstance(action, dict) or set(action) != {"code","version","operation","value"}
                        or not all(isinstance(v, str) for v in action.values()) or action["code"] not in SEEDS):
                    raise ValueError()
            except (ValueError, RecursionError):
                return reply(400, error="请核对点位和操作")
        with self.lock:
            points = self.store.read()
            if write:
                item = points[action["code"]]
                kind, value = action["operation"], action["value"]
                if (kind == "checkin" and role != "worker") or (kind != "checkin" and role != "reviewer"):
                    return reply(403, error="当前岗位无权操作")
                if action["version"] != self.epoch + item["version"]:
                    return reply(409, error="该点位已更新，请同步进度后重新核对")
                history = item["history"]
                stamp = dict(actor=actor, at=int(time.time() * 1000))
                if kind == "checkin" and value in ("done", "missing", "mismatch", "review"):
                    history.insert(0, dict(variant=value, **stamp))
                    # Keep one earlier valid baseline even after a long sequence of blurry retakes.
                    valid = next((r for r in history if r["variant"] != "review"), None)
                    del history[50:]
                    if valid and valid not in history:
                        history.append(valid)
                elif history and "decision" not in history[0] and (
                        (kind == "approve" and history[0]["variant"] == "done" and not value)
                        or (kind == "return" and value in REASONS)):
                    history[0]["decision"] = dict(kind=kind, reason=value, **stamp)
                else:
                    return reply(400, error="只能通过最新齐全记录或退回待复核记录")
                item["version"] = ticket()
                try:
                    self.store.save(points, actor, action["code"] + "/" + kind)
                except self.save_error:
                    return reply(503, error="未能保存，请同步后核对")
        for item in points.values():
            item["version"] = self.epoch + item["version"]
        return reply(200, role=role, points=points)
