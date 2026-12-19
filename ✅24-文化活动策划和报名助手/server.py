#!/usr/bin/env python3
"""Local, resettable cultural activity demonstration. Python standard library only."""
import argparse
import copy
import datetime as dt
import json
import os
import re
import secrets
import threading
import activity_ai
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from planning import CRAFTS, Problem, SAMPLE, TZ, field, now_text, plan_for, time_value

ROOT = Path(__file__).resolve().parent
ADMIN = secrets.token_hex(24)
DEMO_USERS = {"01": "青禾", "02": "小江", "03": "阿晴"}
USER_PATHS = {"/" + code: code for code in DEMO_USERS}
USER_API = {"/api/users/" + code: code for code in DEMO_USERS}
LOCK = threading.RLock()
STATE = {}
MAX_BODY = 256_000
CLOUD_ENABLED = "SAIG_TENANT" not in os.environ and bool(os.getenv("SAIG24_API_KEY") or os.getenv("SAIG_API_KEY"))
HOSTED = bool(os.environ.get("SAIG_TENANT"))
STORE = None
if HOSTED:
    from tenant_store import TenantStore, SaveError


def reset():
    event = plan_for({**SAMPLE,"start":now_text(beijing_now()+dt.timedelta(days=7))} if HOSTED else SAMPLE)
    init_event(event)
    if HOSTED:
        STATE.update(draft=True, history=[])
    return snapshot()


def init_event(event):
    start = time_value(event["start"])
    STATE.clear()
    STATE.update(event=event, clock=now_text(start - dt.timedelta(hours=24, minutes=2)),
                 records=[], reminders=[], feedback="", next_number=1, revision=0, images={})
    if HOSTED:
        STATE.update(clock=now_text(beijing_now()),draft=False)


def beijing_now():
    return dt.datetime.now(TZ)


def refresh_time():
    """Called under LOCK. Persist new reminders once, never write on every poll."""
    if not HOSTED:
        return
    minute=now_text(beijing_now())
    if STATE["clock"] == minute:
        return
    previous, count = STATE["clock"], len(STATE["reminders"])
    STATE["clock"] = minute
    if STATE.get("draft"):
        return
    schedule()
    if STORE is not None and len(STATE["reminders"]) > count:
        try:
            STORE.save(STATE, "system", "reminders")
        except SaveError as exc:
            del STATE["reminders"][count:]
            STATE["clock"] = previous
            raise Problem("提醒存储失败，稍后将自动重试。",503) from exc


def verify_event(body):
    if body.get("event") != STATE["event"]["id"]:
        raise Problem("此活动已更新，请刷新页面并使用新活动。", 409)


def summary():
    records = STATE["records"]
    confirmed = sum(r["status"] == "confirmed" for r in records)
    wait = sum(r["status"] == "waiting" for r in records)
    checked = sum(r["status"] == "confirmed" and r["checked"] for r in records)
    canceled = sum(r["status"] == "canceled" for r in records)
    return {"confirmed": confirmed, "waiting": wait, "checked": checked, "canceled": canceled,
            "remaining": STATE["event"]["capacity"] - confirmed,
            "attendance_rate": round(checked / confirmed * 100, 1) if confirmed else 0}


def phase():
    if HOSTED and STATE.get("draft"):
        return "draft"
    now = time_value(STATE["clock"])
    if now >= time_value(STATE["event"]["end"]):
        return "ended"
    if now >= time_value(STATE["event"]["start"]):
        return "active"
    return "open"


def public():
    event = STATE["event"]
    visible = ("id","theme","venue","start","end","duration","capacity","publicity","mode","poster","carry","category")
    return {"event": {k:copy.deepcopy(event[k]) for k in visible}, "clock": STATE["clock"],
            "remaining": summary()["remaining"], "phase": phase()}


def snapshot():
    return {**public(), "event":copy.deepcopy(STATE["event"]), "stats": summary(),
            "hosted": HOSTED,
            **({"history": [dict(id=r["event"]["id"],theme=r["event"]["theme"],start=r["event"]["start"])
                              for r in reversed(STATE.get("history",[]))]} if HOSTED else {}),
            "records": [{k: v for k, v in r.items() if k not in ("token","contact","entry_code","account")} for r in STATE["records"]],
            "reminders": copy.deepcopy(STATE["reminders"]), "feedback": STATE["feedback"],
            "cloud_enabled": CLOUD_ENABLED, "craft_options": CRAFTS,
            "text_model": os.environ.get("SAIG_TEXT_MODEL","qwen3.8-flash") if CLOUD_ENABLED else "",
            "image_model": activity_ai.IMAGE_MODEL if CLOUD_ENABLED else ""}


def schedule():
    event = STATE["event"]
    current = time_value(STATE["clock"])
    remind_at = time_value(event["start"]) - dt.timedelta(hours=24)
    if current < remind_at or current >= time_value(event["start"]):
        return
    delivered = {r["number"] for r in STATE["reminders"]}
    for row in STATE["records"]:
        if row["status"] == "confirmed" and row["number"] not in delivered:
            STATE["reminders"].append({
                "number": row["number"], "alias": row["alias"], "time": STATE["clock"],
                "message": f"「{event['theme']}」将于 {event['start'].replace('T', ' ')} 开场，地点为{event['venue']}。{event['carry']}，请提前 10 分钟到达。",
            })


def participant(token):
    if not isinstance(token, str) or not re.fullmatch(r"[a-f0-9]{32}", token):
        raise Problem("回执无效，请检查活动和回执。", 404)
    row = next((r for r in STATE["records"] if secrets.compare_digest(r["token"], token)), None)
    if not row:
        raise Problem("回执无效，请检查活动和回执。", 404)
    return row


def receipt(token):
    row = participant(token)
    position = sum(1 for r in STATE["records"] if r["status"] == "waiting" and r["number"] <= row["number"])
    messages = [r for r in STATE["reminders"] if r["number"] == row["number"]]
    return {"number": row["number"], "alias": row["alias"], "status": row["status"],
            "entry_code": row["entry_code"] if row["status"]=="confirmed" and phase()!="ended" and not row["checked"] else None,
            "checked": row["checked"], "position":position if row["status"] == "waiting" else 0,
            "messages": copy.deepcopy(messages) if row["status"] == "confirmed" else [],
            "phase":phase(), "remaining":summary()["remaining"]}


def latest_signup(code):
    return next((r for r in reversed(STATE["records"]) if r.get("user") == code), None)


def account_row(actor):
    return next((r for r in reversed(STATE["records"]) if r.get("account")==actor),None)


def user_view(code):
    row = latest_signup(code)
    return {**public(), "alias": DEMO_USERS[code], "receipt": receipt(row["token"]) if row else None}


def user_action(code, body):
    # Require the exact version of the user's receipt that the browser displayed.
    row = latest_signup(code)
    number = row["number"] if row else 0
    if type(body.get("number")) is not int or body["number"] != number:
        raise Problem("该编号的报名状态已更新，请刷新后再试。", 409)
    if body.get("action") == "join":
        register(body, code)
    elif body.get("action") == "withdraw" and row:
        cancel({"number":number})
    else:
        raise Problem("当前没有可执行的报名操作。", 409)
    return user_view(code)


def register(body, code=None):
    if phase() != "open":
        raise Problem("当前活动已停止报名。", 409)
    if body.get("consent") is not True:
        raise Problem("请确认报名资料仅用于本活动。")
    if HOSTED:
        account=body["_actor"]
        if any(r.get("account")==account and r["status"]!="canceled" for r in STATE["records"]):
            raise Problem("该账号已有有效报名，请查看本场回执。",409)
        alias=field(body,"alias",20)
        if re.search(r"@|1[3-9]\d{9}",alias):
            raise Problem("请用昵称报名，勿填写联系信息。")
        contact=""
    elif code:
        existing = latest_signup(code)
        if existing and existing["status"] != "canceled":
            raise Problem("本编号已报名，请查看我的回执。", 409)
        alias, contact = f"{code} · {DEMO_USERS[code]}", ""
    else:
        alias = field(body, "alias", 20)
        contact = field(body, "contact", 80).lower()
        if not re.fullmatch(r"[a-z0-9][a-z0-9._+-]{0,45}@[a-z0-9.-]+\.invalid", contact):
            raise Problem("演示请使用虚构地址，例如 u01@example.invalid。")
        if any(r["contact"] == contact and r["status"] != "canceled" for r in STATE["records"]):
            raise Problem("此地址已报名，请勿重复提交。", 409)
    if len(STATE["records"]) >= 2000:
        raise Problem("本场报名记录已达上限，请联系主办方。" if HOSTED else "演示记录已达上限，请重置。", 409)
    issued = {r["entry_code"] for r in STATE["records"]}
    code_value = f"{secrets.randbelow(1000000):06d}"
    while code_value in issued:
        code_value = f"{secrets.randbelow(1000000):06d}"
    row = dict(number=STATE["next_number"], alias=alias, contact=contact, user=code, entry_code=code_value,
               status="confirmed" if summary()["remaining"] else "waiting",
               checked=False, token=secrets.token_hex(16))
    if HOSTED:
        row.pop("contact")
        row["account"]=account
    STATE["records"].append(row)
    STATE["next_number"] += 1
    STATE["revision"] += 1
    schedule()
    return {"receipt": receipt(row["token"]), "token": row["token"]}


def fill_sample():
    count = summary()["remaining"] + 1
    if len(STATE["records"]) + count > 2000:
        raise Problem("演示记录已达上限，请重置。", 409)
    contacts = {r["contact"] for r in STATE["records"]}
    for _ in range(count):
        number = STATE["next_number"]
        address = f"guest{number}@sample.invalid"
        while address in contacts:
            address = f"{secrets.token_hex(8)}@sample.invalid"
        register(dict(alias=f"模拟访客 {number}", contact=address, consent=True))


def record_for(body):
    number = body.get("number")
    if type(number) is not int:
        raise Problem("报名编号无效。")
    row = next((r for r in STATE["records"] if r["number"] == number), None)
    if not row:
        raise Problem("找不到该报名记录。", 404)
    return row


def cancel(body):
    if phase() != "open":
        raise Problem("活动已开始，不能取消报名。", 409)
    row = record_for(body)
    if row["status"] == "canceled":
        raise Problem("该报名已经取消。", 409)
    confirmed = row["status"] == "confirmed"
    STATE["revision"] += 1
    row["status"] = "canceled"
    row["checked"] = False
    if "contact" in row:
        row["contact"] = ""
    if confirmed:
        waiting = next((r for r in STATE["records"] if r["status"] == "waiting"), None)
        if waiting:
            waiting["status"] = "confirmed"
            waiting["promoted"] = True
    schedule()


def advance(body):
    target = body.get("target")
    event = STATE["event"]
    times = {"reminder": time_value(event["start"]) - dt.timedelta(hours=24),
             "start": time_value(event["start"]), "end": time_value(event["end"])}
    if not isinstance(target,str) or target not in times:
        raise Problem("未知的时钟目标。")
    value = times[target]
    current = time_value(STATE["clock"])
    if value < current:
        raise Problem("演示时钟不能倒退，请重置样例。", 409)
    # Simulate the scheduled trigger even when crossing it in a single clock step.
    trigger = times["reminder"]
    if current < trigger <= value:
        STATE["clock"] = now_text(trigger)
        schedule()
    STATE["clock"] = now_text(value)
    schedule()


def require_cloud():
    if not CLOUD_ENABLED:
        raise Problem("模型未配置，请配置 SAIG API 后重试。", 403)


def dispatch(path, body):
    if HOSTED:
        with LOCK:
            refresh_time()
        if path in ("/api/advance","/api/reset","/api/fill") or path in USER_API:
            raise Problem("托管活动不支持演示操作。",403)
    if path in ("/api/parse", "/api/poster-image"):
        with LOCK:
            verify_event(body)
            if STATE["event"]["process"] == "custom":
                raise Problem("自填工艺仅使用本机表单和海报，不发送模型。",403)
        if path == "/api/parse":
            require_cloud()
            if body.get("mode", "cloud") != "cloud":
                raise Problem("自然语言整理只使用比赛模型，请重新提交公开描述。")
            result = activity_ai.parse_brief(body.get("description"))
            with LOCK:
                verify_event(body)
            return result
        require_cloud()
        # Never hold the signup lock while waiting for the model or its image.
        art = activity_ai.generate_image(body.get("prompt"))
        with LOCK:
            verify_event(body)
            saved = STATE["event"]["poster"].get("image")
            images = STATE["images"]
            # Keep active artwork and up to two previews for this event only.
            pending = [key for key in images if key != saved]
            while len(pending) >= 2:
                del images[pending.pop(0)]
            image = secrets.token_hex(16)
            images[image] = art
            return {"image": image, "model": activity_ai.IMAGE_MODEL}
    if path == "/api/generate":
        with LOCK:
            verify_event(body)
            revision = STATE["revision"]
            if HOSTED and (STATE["records"] or STATE["feedback"]):
                if phase()!="ended" or body.get("archive") is not True:
                    raise Problem("已有报名或复盘，不能覆盖。请在本场结束后归档，再发布下一场。",409)
            elif STATE["records"] and body.get("replace") is not True:
                raise Problem("本场已有报名。请确认后再新建活动。", 409)
        event = plan_for(body)
        if HOSTED or event["process"] == "custom":
            event["publicity"] = f'{event["theme"]}\n{event["start"]} · {event["venue"]} · 名额 {event["capacity"]} 人'
            event["mode"] = "受邀活动 · 固定活动信息" if HOSTED else "人工工艺 · 固定活动信息"
            event["poster"]["subtitle"] = "活动时间 · 场地 · 名额"
        else:
            require_cloud()
            if body.get("mode", "cloud") != "cloud":
                raise Problem("公开工艺招募文案只使用比赛模型，请重新生成。")
            event["publicity"] = activity_ai.recruitment(event)
            event["mode"] = "AI 云端文案 · 待核对"
        with LOCK:
            verify_event(body)
            if revision != STATE["revision"]:
                raise Problem("生成期间本场记录已变化，请重新核对后再试。", 409)
            if HOSTED:
                if time_value(event["start"]) <= beijing_now():
                    raise Problem("开始时间须晚于当前北京时间。")
                history=STATE.get("history",[])
                if STATE["records"] or STATE["feedback"]:
                    # Archive only the organizer's view, without account, token or admission codes.
                    view=snapshot()
                    history.append({k:view[k] for k in ("event","records","feedback","stats","reminders")})
            init_event(event)
            if HOSTED:
                STATE["history"]=history
            return snapshot()
    with LOCK:
        verify_event(body)
        if path in USER_API:
            return user_action(USER_API[path], body)
        if path == "/api/reset":
            return reset()
        if path == "/api/register":
            return register(body)
        if HOSTED and path in ("/api/receipt","/api/withdraw"):
            row=participant(body["token"]) if "token" in body else account_row(body["_actor"])
            if not row:
                raise Problem("本账号尚无本场回执。",404)
            if row.get("account") != body["_actor"]:
                raise Problem("请用原报名账号查阅本场回执。",403)
            if path=="/api/withdraw":
                if ("number" in body or "token" not in body) and (
                    type(body.get("number")) is not int or body["number"]!=row["number"]):
                    raise Problem("回执已更新，请重新确认取消对象。",409)
                cancel({"number":row["number"]})
            return receipt(row["token"])
        if path == "/api/receipt":
            return receipt(body.get("token"))
        if path == "/api/withdraw":
            token = body.get("token")
            cancel({"number":participant(token)["number"]})
            return receipt(token)
        if path == "/api/fill":
            fill_sample()
        elif path == "/api/cancel":
            cancel(body)
        elif path == "/api/advance":
            advance(body)
        elif path == "/api/checkin":
            if phase() != "active":
                raise Problem("签到仅在活动进行中开放。" if HOSTED else "请先推进至活动开场，签到仅在活动进行中开放。", 409)
            if "entry_code" in body:
                entry = body["entry_code"]
                if not isinstance(entry, str) or not re.fullmatch("[0-9]{6}", entry) or "number" in body:
                    raise Problem("请输入六位入场码。")
                row = next((r for r in STATE["records"] if r["entry_code"]==entry), None)
                if not row or row["status"] != "confirmed":
                    raise Problem("入场码无效，请核对本场有效回执。", 409)
                if row["checked"]:
                    raise Problem("此码已签到，请勿重复使用。", 409)
            else:
                row = record_for(body)
            if row["status"] != "confirmed":
                raise Problem("仅确认报名人员可以签到。", 409)
            row["checked"] = True
            STATE["revision"] += 1
            return {**snapshot(), "checked_number": row["number"]}
        elif path == "/api/poster":
            headline = field(body, "headline", 48)
            subtitle = field(body, "subtitle", 70)
            palette = body.get("palette")
            if palette not in ("jade", "terracotta", "indigo"):
                raise Problem("请选择有效的海报配色。")
            image = body.get("image", STATE["event"]["poster"].get("image", ""))
            if not isinstance(image, str) or (image and image not in STATE["images"]):
                raise Problem("这张配图预览已失效，请重新生成或恢复本地插画。", 409)
            STATE["event"]["poster"] = dict(headline=headline, subtitle=subtitle, palette=palette, image=image)
        elif path == "/api/review":
            if phase() != "ended":
                raise Problem("活动结束后才能保存复盘。", 409)
            value = body.get("feedback")
            if not isinstance(value, str) or len(value) > 500:
                raise Problem("复盘意见最多 500 字。")
            if re.search(r"@|1[3-9]\d{9}",value):
                raise Problem("请删除复盘中的联系信息后再保存。")
            STATE["feedback"] = " ".join(value.split())
        else:
            raise Problem("接口不存在。", 404)
        STATE["revision"] += 1
        return snapshot()


class LocalServer(ThreadingHTTPServer):
    # 多个浏览器窗口会同时请求首屏脚本、样式和图片。
    request_queue_size = 64

    def service_actions(self):
        super().service_actions()
        if HOSTED:
            with LOCK:
                try:
                    refresh_time()
                except Problem:
                    # A failed transaction resets the clock and is retried on the next tick.
                    pass


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        # Avoid logging query strings or demonstration contact data.
        pass

    def send_json(self, value, status=200):
        self.send_bytes(json.dumps(value, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8", status)

    def send_bytes(self, data, mime, status=200):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(data)

    def check_request(self, admin=False):
        if HOSTED:
            user = self.headers.get("X-Saig-User","")
            path = urlsplit(self.path).path.rstrip("/") or "/"
            numbered = USER_API.get(path) or USER_PATHS.get(path)
            staff = bool(re.fullmatch(r"staff_[a-z0-9_]+",user))
            if not staff and not re.fullmatch(r"guest_[a-z0-9_]+", user):
                raise Problem("请登录本商户账号。",403)
            if numbered or (admin and not staff) or path in ("/api/reset","/api/fill","/api/advance"):
                raise Problem("该操作不适用于当前账号。",403)
            if staff and path in ("/api/register","/api/withdraw","/api/receipt"):
                raise Problem("请使用受邀参与者账号。",403)
            if not staff and (path == "/00" or (path == "/" and "event" not in parse_qs(urlsplit(self.path).query))):
                raise Problem("请使用主办方提供的本场报名链接。",403)
        addresses = {f"{host}:{self.server.server_port}" for host in ("localhost","127.0.0.1")}
        if self.headers.get("Host") not in addresses:
            raise Problem("请使用本机链接。", 403)
        origin = self.headers.get("Origin")
        if origin and origin != "http://" + self.headers["Host"]:
            raise Problem("仅支持本机页面。", 403)
        token = self.headers.get("X-Organizer", "")
        if admin and not secrets.compare_digest(token.encode(), ADMIN.encode()):
            raise Problem("请重新打开主办方页面。", 403)

    def do_GET(self):
        url = urlsplit(self.path)
        try:
            self.check_request(admin=url.path in ("/api/state","/api/history"))
            assets = {"/": ("index.html", "text/html; charset=utf-8"),
                      "/af-crayon-hand.woff2": ("af-crayon-hand.woff2", "font/woff2"), "/af-frame.svg": ("af-frame.svg", "image/svg+xml"), "/af-rule.svg": ("af-rule.svg", "image/svg+xml"),
          "/appearance.js": ("appearance.js", "text/javascript"), "/appearance.css": ("appearance.css", "text/css"),
                      "/app.js": ("app.js", "text/javascript; charset=utf-8"),
                      "/guide": ("guide.html", "text/html; charset=utf-8"),
                      "/poster.js": ("poster.js", "text/javascript; charset=utf-8"),
                      "/style.css": ("style.css", "text/css; charset=utf-8")}
            route = url.path.rstrip("/") or "/"
            asset = "/" if route == "/00" or route in USER_PATHS else url.path
            if asset in assets:
                file, mime = assets[asset]
                data = (ROOT / file).read_bytes()
                if asset == "/":
                    guest = route in USER_PATHS or (route == "/" and "event" in parse_qs(url.query,keep_blank_values=True))
                    admin = "" if guest else ADMIN
                    data = data.replace(b"__ORGANIZER__",admin.encode())
                    if HOSTED:
                        data=data.replace(b'<html lang="zh-CN">',b'<html lang="zh-CN" data-hosted>')
                return self.send_bytes(data,mime)
            if re.fullmatch(r"/art/[0-9a-f]{32}",url.path):
                with LOCK:
                    art=STATE["images"].get(url.path[5:])
                if art is None:
                    raise Problem("配图已失效。",404)
                return self.send_bytes(*art)
            with LOCK:
                refresh_time()
                if url.path in USER_API:
                    return self.send_json(user_view(USER_API[url.path]))
                if url.path == "/api/state":
                    return self.send_json(snapshot())
                if HOSTED and url.path == "/api/history":
                    event_id=parse_qs(url.query).get("event",[""])[0]
                    past=next((r for r in STATE.get("history",[]) if r["event"]["id"]==event_id),None)
                    if not past:
                        raise Problem("未找到已归档的场次。",404)
                    return self.send_json(past)
                if url.path == "/api/public":
                    query = {key: vals[0] for key, vals in parse_qs(url.query).items()}
                    verify_event(query)
                    data=public()
                    if HOSTED:
                        if data["phase"]=="draft":
                            raise Problem("活动尚未发布，请等待主办方开放报名。",409)
                        user=self.headers["X-Saig-User"]
                        row=account_row(user)
                        data.update(hosted=True,guest=user.startswith("guest_"),
                                    receipt=receipt(row["token"]) if row else None)
                    return self.send_json(data)
            raise Problem("页面不存在。", 404)
        except Problem as exc:
            self.send_json({"error": str(exc)}, exc.status)

    def do_POST(self):
        try:
            path = urlsplit(self.path).path
            self.check_request(admin=path not in USER_API and path not in ("/api/register","/api/withdraw","/api/receipt"))
            if self.headers.get("Content-Type", "").split(";")[0] != "application/json":
                raise Problem("请使用 JSON 请求。", 415)
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= MAX_BODY:
                    raise ValueError()
                body = json.loads(self.rfile.read(length))
                if not isinstance(body, dict):
                    raise ValueError()
            except (ValueError, UnicodeError):
                raise Problem("请求内容无效。")
            if HOSTED:
                body["_actor"]=self.headers["X-Saig-User"]
            if STORE is None or path in ("/api/receipt","/api/parse"):
                result = dispatch(path, body)
            else:
                # Hosted workers are offline. Serialize mutation + commit before replying.
                with LOCK:
                    refresh_time()
                    before = copy.deepcopy({k:v for k,v in STATE.items() if k!="history"})
                    before["history"]=list(STATE.get("history",[]))
                    try:
                        result = dispatch(path, body)
                        STORE.save(STATE, self.headers["X-Saig-User"], path)
                    except Exception as exc:
                        STATE.clear()
                        STATE.update(before)
                        if isinstance(exc, SaveError):
                            raise Problem(str(exc), 503) from exc
                        raise
            self.send_json(result)
        except Problem as exc:
            self.send_json({"error": str(exc)}, exc.status)


def main():
    global STORE
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", default=8724, type=int)
    args = parser.parse_args()
    with LOCK:
        reset()
        if HOSTED:
            if CLOUD_ENABLED:
                raise RuntimeError("托管环境未启用云端。")
            STORE = TenantStore("24", STATE)
            STATE.update(STORE.current)
            migrate="draft" not in STORE.current or any("contact" in row for row in STATE["records"])
            if "draft" not in STORE.current:
                # Old volumes may already contain live registrations. Never reset them.
                STATE["draft"]=not STATE["records"] and all(STATE["event"][k]==v for k,v in SAMPLE.items())
            for record in STATE["records"]:
                record.pop("contact",None)
            if migrate:
                STORE.save(STATE,"system","migrate-account-signup")
            refresh_time()
    with LocalServer(("127.0.0.1", args.port), Handler) as server:
        print(f"SAIG #24 已启动 http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
