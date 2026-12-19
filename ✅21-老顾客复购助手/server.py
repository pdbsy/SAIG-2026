#!/usr/bin/env python3
"""Local-only SAIG 21 demo. Standard library, synthetic in-memory ledger."""
import argparse
import http.client
import json
import os
import re
import secrets
import threading
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

TODAY = "2026-12-18"
HOSTED = bool(os.environ.get("SAIG_TENANT"))
if HOSTED:
    from tenant_store import TenantStore, SaveError
START = "2026-12-01"
CHANNELS = {"inbox": "站内提醒", "sms": "短信（模拟）"}
SAMPLE_IDS = {"01": "A", "02": "B", "03": "C"}
USER_ACTIONS = ("join", "consent", "unsubscribe")
STATIC = Path(__file__).resolve().parent / "static"
RULES = {
    "birthday": {"name": "生日心意券", "discount": 500, "minimum": 3000,
                 "reason": "今天过生日，限生日当天领用，每年一张。",
                 "drafts": ["生日快乐，欢迎回来坐坐！", "给今天的你留一份小心意。"]},
    "return": {"name": "熟客回访券", "discount": 300, "minimum": 2000,
               "reason": "近期来过店，下次来吃面可用。",
               "drafts": ["下次路过，欢迎回来看看。", "期待与您再次见面！"]},
    "winback": {"name": "久未到店券", "discount": 500, "minimum": 3000,
                "reason": "距上次消费已满 14 天，适合老客回访。",
                "drafts": ["好久不见，有空回来坐坐。", "欢迎老朋友再来看看。"]},
    "welcome": {"name": "首次到店券", "discount": 200, "minimum": 1000,
                "reason": "还没有消费记录，限首单使用。",
                "drafts": ["欢迎来店里看看！", "面已备好，等你来尝。"]},
}


class Rejected(Exception):
    pass


def user_id(number):
    return number if HOSTED else SAMPLE_IDS.get(number, number)


def new_guest(number):
    return {"id": number, "number": number, "name": f"顾客{number}",
            "birthday": "" if HOSTED else f"06-{1 + int(number) % 28:02d}", "joined": False, "consent": []}


def cents(value):
    raw = str(value)
    if re.fullmatch(r"[0-9]{1,5}(?:\.[0-9]{1,2})?", raw):
        whole, _, fraction = raw.partition(".")
        amount = int(whole) * 100 + int(fraction.ljust(2, "0"))
        if 0 < amount <= 1000000:
            return amount
    raise Rejected("请输入 0.01–10000 元的金额，最多两位小数。")


class Demo:
    def __init__(self, cloud=False, today=TODAY):
        self.lock = threading.RLock()
        self.cloud = cloud
        self.today = today
        self.start = START
        self.version = secrets.token_hex(16)
        self.tick()
        self.reset()
        self.store = None
        if HOSTED:
            self.store = TenantStore("21", self.ledger())
            self.restore(self.store.current)
            self.checked_day = None
            self.tick()

    def tick(self):
        if HOSTED:
            current = datetime.now(timezone(timedelta(hours=8))).date().isoformat()
            if getattr(self,"checked_day",None)==current:
                return
            self.today = self.checked_day = current
            self.start = self.today[:7] + "-01"
            for coupon in getattr(self,"coupons",{}).values():
                if coupon["status"]=="available" and coupon["expires"] and coupon["expires"] < self.today:
                    coupon["status"]="expired"

    def ledger(self):
        return {k: getattr(self, k) for k in ("generation","members","orders","coupons","reminders","events")}

    def restore(self, data):
        for key in self.ledger():
            setattr(self, key, data[key])

    def reset(self):
        self.generation = getattr(self, "generation", 0) + 1
        self.draft_tickets = {}
        if HOSTED:
            self.members, self.orders, self.coupons, self.reminders, self.events = {}, {}, {}, {}, []
            return
        self.members = {
            "A": {"id": "A", "name": "小禾", "birthday": "12-18", "joined": False, "consent": []},
            "B": {"id": "B", "name": "阿青", "birthday": "06-08", "joined": True, "consent": []},
            "C": {"id": "C", "name": "小满", "birthday": "09-12", "joined": True, "consent": []},
        }
        for number, mid in SAMPLE_IDS.items():
            self.members[mid]["number"] = number
        self.orders = {"B-001": {"id": "B-001", "member": "B", "date": START,
                                  "gross": 1000, "paid": 1000, "discount": 0,
                                  "points": 10, "coupon": None}}
        self.coupons = {}
        self.reminders = {}
        self.events = []
        self.log("系统", "样例就绪", "虚构会员 3 人，已入会 2 人，历史消费 1 笔。")

    def log(self, member, title, detail, tone="ok"):
        self.events.append({"seq": len(self.events) + 1, "member": member,
                            "at": datetime.now(timezone.utc).isoformat(timespec="seconds") if HOSTED else self.today,
                            "title": title, "detail": detail, "tone": tone})

    def member(self, data, joined=True):
        member_id = data.get("member")
        if not isinstance(member_id, str) or member_id not in self.members:
            raise Rejected("请选择演示顾客。")
        member = self.members[member_id]
        if joined and not member["joined"]:
            raise Rejected("顾客尚未自愿入会。")
        return member

    def channel(self, data):
        channel = data.get("channel")
        if not isinstance(channel, str) or channel not in CHANNELS or (HOSTED and channel != "inbox"):
            raise Rejected("请选择支持的提醒渠道。")
        return channel

    def active_orders(self, mid):
        return [o for o in self.orders.values() if o["member"] == mid and not o.get("refunded")]

    def recommendation(self, member, orders=None):
        if not member["joined"]:
            return None
        if orders is None:
            orders = self.active_orders(member["id"])
        if member["birthday"] == self.today[5:]:
            kind = "birthday"
        elif not orders:
            kind = "welcome"
        elif (date.fromisoformat(self.today) - date.fromisoformat(max(row["date"] for row in orders))).days >= 14:
            kind = "winback"
        else:
            kind = "return"
        coupon_id = f'{member["id"]}-{kind}-{self.today[:7]}'
        if HOSTED and kind == "welcome":
            coupon_id = f'{member["id"]}-welcome'
        return dict(RULES[kind], kind=kind, id=coupon_id, issued=coupon_id in self.coupons)

    def summary(self, member, orders=None):
        if orders is None:
            orders = self.active_orders(member["id"])
        count = sum(self.start <= row["date"] <= self.today for row in orders)
        return dict(member, points=sum(row["points"] for row in orders),
                    orders=count, recommendation=self.recommendation(member, orders))

    def state(self, number="00"):
        if number != "00":
            mid = user_id(number)
            own = self.summary(self.members.get(mid) or new_guest(number))
            if own["recommendation"]:
                own["recommendation"] = {"name": own["recommendation"]["name"]}
            return deepcopy(dict(generation=self.generation, hosted=HOSTED, date=self.today, members=[own],
                                 coupons=[c for c in self.coupons.values() if c["member"] == mid],
                                 reminders=[r for r in self.reminders.values() if r["member"] == mid],
                                 external_sent=0))
        members = []
        counts = {}
        by_member = {mid: [] for mid in self.members}
        for order in self.orders.values():
            if not order.get("refunded"):
                by_member[order["member"]].append(order)
        for member in self.members.values():
            row = self.summary(member, by_member[member["id"]])
            if HOSTED:
                row.pop("birthday", None)
            counts[member["id"]] = row["orders"]
            members.append(row)
        buyers = sum(count >= 1 for count in counts.values())
        repeat = sum(count >= 2 for count in counts.values())
        return deepcopy(dict(date=self.today, start=self.start, members=members, generation=self.generation,
                             orders=[o for o in self.orders.values() if HOSTED or self.start <= o["date"] <= self.today],
                             coupons=list(self.coupons.values()),
                             reminders=list(self.reminders.values()), events=self.events,
                             buyers=buyers, repeat=repeat, rate=repeat / buyers if buyers else None,
                             hosted=HOSTED, cloud=self.cloud, external_sent=0))

    def action(self, data):
        with self.lock:
            action = data.get("action")
            if action == "reset":
                self.reset()
                return "演示已重置。"
            if action == "join" and data.get("voluntary") is True:
                mid = data.get("member")
                if HOSTED and mid not in self.members:
                    guest = new_guest(mid)
                    birthday = data.get("birthday","")
                    if birthday != "":
                        if not isinstance(birthday,str) or not re.fullmatch("[0-9]{2}-[0-9]{2}", birthday):
                            raise Rejected("生日请按月-日填写，如 06-18。")
                        try:
                            date.fromisoformat("2000-"+birthday)
                        except ValueError:
                            raise Rejected("请核对生日的月和日。")
                        guest["birthday"] = birthday
                    self.members[mid] = guest
                elif isinstance(mid, str) and re.fullmatch(r"[0-9]{2}", mid) and mid >= "04":
                    self.members.setdefault(mid, new_guest(mid))
            member = self.member(data, joined=action != "join")
            mid = member["id"]
            if action == "join":
                if member["joined"]:
                    return "已是会员，未重复创建。"
                if data.get("voluntary") is not True:
                    raise Rejected("需要顾客自愿入会。")
                member["joined"] = True
                self.log(mid, "自愿入会", "会员创建成功，消息授权保持关闭。")
                return "入会成功，提醒默认关闭。"
            if action == "consent":
                channel = self.channel(data)
                if data.get("agreed") is not True:
                    raise Rejected("必须由顾客主动同意该渠道。")
                if channel not in member["consent"]:
                    member["consent"].append(channel)
                    self.log(mid, "渠道授权", CHANNELS[channel])
                return f"已同意{CHANNELS[channel]}。"
            if action == "unsubscribe":
                member["consent"] = []
                cancelled = 0
                for reminder in self.reminders.values():
                    if reminder["member"] == mid and reminder["status"] == "pending":
                        reminder["status"] = "cancelled"
                        cancelled += 1
                self.log(mid, "一键退订", f"撤销全部渠道授权，取消 {cancelled} 条待发任务。")
                return f"退订生效，已取消 {cancelled} 条待发任务。"
            if action in ("remind", "queue"):
                channel = self.channel(data)
                if channel not in member["consent"]:
                    self.log(mid, "提醒被拦截", CHANNELS[channel] + "未获授权。", "blocked")
                    raise Rejected(f"{CHANNELS[channel]}未授权，提醒已拦截。")
                if HOSTED and any(r["member"]==mid and r.get("delivered")==self.today
                                  for r in self.reminders.values()):
                    raise Rejected("今天已有一条站内提醒，不重复投递。")
                if any(r["member"] == mid and r["channel"] == channel and r["status"] == "pending"
                       for r in self.reminders.values()):
                    raise Rejected("该渠道已有待发任务，请先处理。")
                rid = f"R-{len(self.reminders) + 1:03d}"
                self.reminders[rid] = {"id": rid, "member": mid, "channel": channel,
                                       "status": "pending"}
                if action == "remind":
                    return self.process_reminder(member, self.reminders[rid])
                self.log(mid, "提醒排队", f"{rid} · {CHANNELS[channel]}")
                return "已加入站内待发队列。" if HOSTED else "已创建模拟待发任务。"
            if action == "process":
                rid = data.get("reminder")
                if not isinstance(rid, str) or rid not in self.reminders:
                    raise Rejected("未找到提醒任务。")
                reminder = self.reminders[rid]
                if reminder["member"] != mid:
                    raise Rejected("该任务不属于当前会员。")
                return self.process_reminder(member, reminder)
            if action == "issue":
                offer = self.recommendation(member)
                if data.get("offer", offer["id"]) != offer["id"]:
                    raise Rejected("消费记录已更新，请重新核对推荐的券。")
                if offer["id"] in self.coupons:
                    raise Rejected("该活动券已领取，不可重复发券。")
                if HOSTED:
                    draft = data.get("draft", offer["drafts"][0])
                    if draft not in offer["drafts"] or data.get("draft_source")=="cloud":
                        raise Rejected("托管模式仅支持预设祝语。")
                    if not safe_draft(draft):
                        raise Rejected("祝语格式不符合要求，请使用固定券面。")
                    source = "预设模板"
                else:
                    # The coupon itself is deterministic. Any generated greeting must come
                    # from a checked model result in this generation and scenario.
                    draft = data.get("draft", "")
                    source = "仅券面信息"
                    if "draft" in data or data.get("draft_source") == "cloud":
                        ticket = data.get("draft_ticket")
                        result = self.draft_tickets.get(ticket) if isinstance(ticket,str) else None
                        if (not safe_draft(draft) or data.get("draft_source")!="cloud" or not result
                                or result[0]!=offer["kind"] or draft not in result[1]):
                            raise Rejected("请先生成并核对本场景的模型祝语。")
                        self.draft_tickets.pop(ticket)
                        source = "云端 AI 生成，店主审核"
                self.coupons[offer["id"]] = {
                    "id": offer["id"], "member": mid, "name": offer["name"],
                    "discount": offer["discount"], "minimum": offer["minimum"],
                    "draft": draft, "source": source, "status": "available", "order": None,
                    "kind": offer["kind"], "issued": self.today,
                    "expires": self.today if offer["kind"] == "birthday" else None,
                }
                self.log(mid, "券已入包", f'{offer["name"]} · 仅入个人券包。')
                return "已发入券包，未触发提醒。"
            if action == "purchase":
                return self.purchase(member, data)
            if action == "refund":
                oid = data.get("order_id")
                order = self.orders.get(oid) if isinstance(oid, str) else None
                if not order or order["member"] != mid:
                    raise Rejected("请核对顾客和原订单号。")
                if order.get("refunded"):
                    raise Rejected("原单已退款，不重复扣回积分。")
                if order["coupon"]:
                    self.coupons[order["coupon"]]["status"] = "void"
                order["refunded"] = self.today
                detail = f'{oid} · 退回 ¥{order["paid"] / 100:.2f} · 扣回 {order["points"]} 积分'
                self.log(mid, "全额退款登记" if HOSTED else "模拟全额退款", detail)
                return ("已登记退款，" if HOSTED else "模拟退款已入账，") + detail
            raise Rejected("不支持的操作。")

    def process_reminder(self, member, reminder):
        mid = member["id"]
        if reminder["status"] != "pending":
            self.log(mid, "旧任务被拦截", f'{reminder["id"]} 已处理或取消。', "blocked")
            raise Rejected("任务已处理或取消，禁止重放。")
        if reminder["channel"] not in member["consent"]:
            reminder["status"] = "cancelled"
            self.log(mid, "提醒被拦截", "处理前复核授权失败。", "blocked")
            raise Rejected("当前无授权，任务取消。")
        reminder["status"] = "previewed"
        reminder["text"] = "陶仙居鱼籽炸酱面，欢迎下次来吃面。可在会员卡一键退订。"
        if HOSTED:
            reminder["delivered"] = self.today
            reminder["text"] = "欢迎下次光临。可在会员卡一键退订。"
            self.log(mid, "站内提醒已入箱", reminder["id"])
            return "提醒已存入会员站内信箱，未外发。"
        self.log(mid, "模拟提醒完成", f'{reminder["id"]} · {CHANNELS[reminder["channel"]]}，本地预览。')
        return "授权有效，已生成本地提醒预览。"

    def purchase(self, member, data):
        mid = member["id"]
        order_id = data.get("order_id")
        if not isinstance(order_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", order_id):
            raise Rejected("订单号需为 1–40 位字母、数字、下划线或连字符。")
        if order_id in self.orders:
            self.log(mid, "重复订单被拦截", order_id, "blocked")
            raise Rejected(f"订单号已入账，禁止重放。{order_id} 没有重复扣券或积分。")
        gross = cents(data.get("amount"))
        coupon_id = data.get("coupon")
        coupon = None
        discount = 0
        if coupon_id is not None:
            if not isinstance(coupon_id, str) or coupon_id not in self.coupons:
                raise Rejected("券不存在。")
            coupon = self.coupons[coupon_id]
            if coupon["member"] != mid:
                raise Rejected("不能使用其他会员的券。")
            if coupon["status"] == "void":
                raise Rejected("原单已退款，券已作废。")
            if coupon["status"] == "expired" or (coupon["expires"] and coupon["expires"] != self.today):
                raise Rejected("该券已过使用期，订单未入账。")
            if coupon["status"] != "available":
                self.log(mid, "重复核销被拦截", f'{coupon["name"]}已用于 {coupon["order"]}。', "blocked")
                raise Rejected(f'券已核销，已拦截本次操作。原订单 {coupon["order"]} 有效，积分未增加。')
            if gross < coupon["minimum"]:
                raise Rejected(f'未达到 {coupon["minimum"] / 100:.2f} 元用券门槛。')
            discount = coupon["discount"]
        paid = gross - discount
        order = {"id": order_id, "member": mid, "date": self.today, "gross": gross,
                 "paid": paid, "discount": discount, "points": paid // 100, "coupon": coupon_id}
        self.orders[order_id] = order
        if coupon:
            coupon["status"], coupon["order"] = "used", order_id
        for other in self.coupons.values():
            if other["member"] == mid and other["status"] == "available" and other["kind"] == "welcome":
                other["status"] = "expired"
        self.log(mid, "消费入账", f'{order_id} · 实付 ¥{paid / 100:.2f} · +{order["points"]} 积分')
        return f'记账成功，实付 ¥{paid / 100:.2f}，获得 {order["points"]} 积分。'


def safe_draft(value):
    if not isinstance(value, str) or not re.fullmatch(r"[\u4e00-\u9fff，。！？、]{4,32}", value):
        return False
    return not any(word in value for word in (
        "最", "第一", "绝对", "保证", "免费", "优惠", "立减", "折扣", "元", "疗效",
        "治疗", "有效", "药", "健康", "无敌", "折", "返现", "扫码", "联系", "电话"))


class DraftError(Exception):
    """Only fixed, user-safe errors are returned to the browser."""


def drafts(kind, mode, cloud):
    if not isinstance(kind, str) or kind not in RULES:
        raise Rejected("请选择有效券场景。")
    if mode is None:
        mode = "cloud"
    if mode == "template" and HOSTED:
        return {"drafts": RULES[kind]["drafts"], "source": "固定券面"}
    if mode != "cloud":
        raise Rejected("请指定有效的拟稿方式。")
    if not cloud:
        raise DraftError("云端未开启。请配置 SAIG API 后重试。")
    key = os.getenv("SAIG21_API_KEY") or os.getenv("SAIG_API_KEY","")
    model = os.getenv("SAIG21_MODEL") or os.getenv("SAIG_CHAT_MODEL","qwen3.8-flash")
    if model not in ("qwen3.8-flash","qwen4-max") or not re.fullmatch(r"[!-~]{1,512}",key) or key.lower().startswith(("sk-proj-","sk-svcacct-","sk-admin-")):
        raise DraftError("请检查比赛网关授权和模型后重启。")
    # Only the fixed synthetic scenario crosses this optional boundary.
    payload = {"model": model, "messages": [
        {"role": "system", "content": "拟两条4至32字的中文到店祝语。仅祝语，无金额、折扣、功效、绝对承诺或个人信息。输出 JSON 字符串数组。"},
        {"role": "user", "content": "虚构街坊小店。券场景：" + RULES[kind]["name"] + "。语气亲切。"}],
        "max_tokens": 180}
    # Fixed host, no redirects and no upstream body in an error response.
    conn = http.client.HTTPSConnection("llm.markyin.com", timeout=12)
    try:
        conn.request("POST","/v1/chat/completions",json.dumps(payload,ensure_ascii=False).encode(),
                     {"Authorization":"Bearer "+key,"Content-Type":"application/json"})
        result = conn.getresponse()
        if result.status in (401,403):
            raise DraftError("云端授权失败，请核对权限后重启。")
        if result.status != 200:
            raise DraftError("云端暂不可用，请检查额度或稍后重试。")
        response = json.loads(result.read(100_000))
        values = json.loads(response["choices"][0]["message"]["content"])
        if isinstance(values, list) and len(values) == 2 and all(safe_draft(v) for v in values):
            return {"drafts": values, "source": "云端 AI 生成，店主需审阅"}
    except (OSError, http.client.HTTPException):
        raise DraftError("云端连接失败，请检查网络后重试。") from None
    except (ValueError, KeyError, IndexError, TypeError, RecursionError):
        pass
    finally:
        conn.close()
    raise DraftError("云端祝语未通过校验，请检查配置后重试。")


class LocalServer(ThreadingHTTPServer):
    # 多个浏览器窗口会同时请求首屏脚本、样式和图片。
    request_queue_size = 64


class Handler(BaseHTTPRequestHandler):
    def allowed(self, number):
        if not HOSTED:
            return True
        user = self.headers.get("X-Saig-User", "")
        return bool(re.fullmatch(r"staff_[a-z0-9_]+", user)) if number == "00" else user == "card" + number

    def api_route(self):
        path = urlsplit(self.path).path
        match = re.fullmatch(r"/api/(?:([0-9]{2})/)?(state|action|drafts)", path)
        if not match:
            self.reply(404, {"error": "接口不存在。"})
            return None
        number = match.group(1) or "00"
        if not self.allowed(number):
            self.reply(403, {"error":"当前账号无权访问该会员或后台。"})
            return None
        # An open demo URL identifies each tab independently. No shared role cookie.
        page = urlsplit(self.headers.get("Referer", "")).path.rstrip("/")
        if re.fullmatch(r"/[0-9]{2}", page) and page != "/" + number:
            self.reply(403, {"error": "请在当前编号的页面操作。"})
            return None
        return number, match.group(2)

    def reply(self, status, payload, content_type="application/json; charset=utf-8", etag=None):
        body = json.dumps(payload, ensure_ascii=False).encode() if isinstance(payload, dict) else payload
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if etag:
            self.send_header("ETag", etag)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlsplit(self.path).path
        if HOSTED and (path == "/" or re.fullmatch(r"/[0-9]{2}/?", path)):
            if not self.allowed(path.strip("/") or "00"):
                return self.reply(403, {"error":"请使用本人入口。"})
        if path.startswith("/api/"):
            route = self.api_route()
            if not route:
                return
            if route[1] != "state":
                return self.reply(405, {"error": "需要提交操作。"})
            with self.server.demo.lock:
                demo = self.server.demo
                demo.tick()
                etag = f'"{demo.version}-{demo.today}-{route[0]}"' if HOSTED else None
                if etag and self.headers.get("If-None-Match") == etag:
                    self.send_response(304)
                    self.send_header("ETag",etag)
                    self.end_headers()
                    return
                snapshot = demo.state(route[0])
            return self.reply(200, snapshot, etag=etag)
        if re.fullmatch(r"/[0-9]{2}/?", path):
            path = "/"
        assets = {"/": ("index.html", "text/html"), "/style.css": ("style.css", "text/css"),
                  "/guide": ("guide.html", "text/html"), "/noodles.svg": ("noodles.svg", "image/svg+xml"),
                  "/af-crayon-hand.woff2": ("af-crayon-hand.woff2", "font/woff2"), "/af-frame.svg": ("af-frame.svg", "image/svg+xml"), "/af-rule.svg": ("af-rule.svg", "image/svg+xml"),
          "/appearance.js": ("appearance.js", "text/javascript"), "/appearance.css": ("appearance.css", "text/css"),
                  "/app.js": ("app.js", "text/javascript")}
        if path in assets:
            name, mime = assets[path]
            self.reply(200, (STATIC / name).read_bytes(), mime + "; charset=utf-8")
        else:
            self.reply(404, {"error": "页面不存在。"})

    def do_POST(self):
        origin = self.headers.get("Origin")
        local_hosts = {f"{name}:{self.server.server_port}" for name in ("127.0.0.1", "localhost")}
        if self.headers.get("Host") not in local_hosts or (origin and origin != "http://" + self.headers["Host"]):
            self.reply(403, {"error": "仅允许从本机演示网页操作。"})
            return
        route = self.api_route()
        if not route:
            return
        number, operation = route
        if operation == "state":
            return self.reply(405, {"error": "请用 GET 查询。"})
        if operation == "drafts" and number != "00":
            return self.reply(403, {"error": "仅店主可拟稿。"})
        if self.headers.get("Content-Type", "").split(";")[0] != "application/json":
            self.reply(415, {"error": "需要 JSON 请求。"})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 8192:
                raise ValueError
            data = json.loads(self.rfile.read(size), parse_float=str)
            if not isinstance(data, dict):
                raise ValueError
        except (ValueError, UnicodeError):
            self.reply(400, {"error": "请求数据无效。"})
            return
        demo = self.server.demo
        if operation == "drafts":
            try:
                with demo.lock:
                    generation = demo.generation
                result = drafts(data.get("kind"), data.get("mode"), demo.cloud)
                if not HOSTED:
                    with demo.lock:
                        if demo.generation != generation:
                            raise Rejected("样例已重置，请重新生成祝语。")
                        ticket = secrets.token_urlsafe(24)
                        if len(demo.draft_tickets) >= 200:
                            demo.draft_tickets.pop(next(iter(demo.draft_tickets)))
                        demo.draft_tickets[ticket] = (data.get("kind"), tuple(result["drafts"]))
                        result["draft_ticket"] = ticket
                self.reply(200, result)
            except DraftError as error:
                self.reply(503, {"error": str(error)})
            except Rejected as error:
                self.reply(400, {"error": str(error)})
            return
        if number == "00":
            if HOSTED and data.get("action") == "reset":
                return self.reply(403, {"error": "托管账本禁止重置。"})
            if data.get("action") in USER_ACTIONS:
                return self.reply(403, {"error": "入会、授权与退订须由顾客本人操作。"})
        else:
            mid = user_id(number)
            if data.get("action") not in USER_ACTIONS or data.get("member", mid) != mid:
                return self.reply(403, {"error": "此编号仅能操作自己的会员卡。"})
            data["member"] = mid
        with demo.lock:
            demo.tick()
            before = deepcopy(demo.ledger()) if demo.store else None
            try:
                if data.get("generation", demo.generation) != demo.generation:
                    raise Rejected("样例已重置，请核对新状态后操作。")
                message = demo.action(data)
                if demo.store:
                    try:
                        demo.store.save(demo.ledger(), self.headers["X-Saig-User"], data["action"])
                        demo.version = secrets.token_hex(16)
                    except SaveError as exc:
                        demo.restore(before)
                        return self.reply(503, {"error":str(exc)})
                status, result = 200, {"message": message}
            except Rejected as error:
                if before is not None:
                    demo.restore(before)
                status, result = 409, {"error": str(error)}
            result["state"] = demo.state(number)
        self.reply(status, result)

    def log_message(self, *args):
        pass


def main():
    parser = argparse.ArgumentParser(description="老顾客复购助手 · 本地模拟")
    parser.add_argument("--port", default=8721, type=int)
    parser.add_argument("--cloud", action="store_true", help="兼容旧启动参数；拟稿默认读取服务端比赛授权")
    args = parser.parse_args()
    server = LocalServer(("127.0.0.1", args.port), Handler)
    server.demo = Demo(bool(os.getenv("SAIG21_API_KEY") or os.getenv("SAIG_API_KEY")) or args.cloud)
    print(f"老顾客复购助手 http://127.0.0.1:{server.server_port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
