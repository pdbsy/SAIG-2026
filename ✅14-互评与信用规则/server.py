"""SAIG #14 · 纯标准库、内存中的模拟互助信用台账。"""
import argparse
from collections import Counter, defaultdict, OrderedDict
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from itertools import combinations
import json
import os
from pathlib import Path
import random
import secrets
import threading
import sys
from urllib.error import URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


urlopen = build_opener(ProxyHandler({}), NoRedirect()).open

ROOT = Path(__file__).resolve().parent
VERSION = "v1.1"
DAY = timedelta(days=1)
RULES = {
    "pair": {"name": "重复互刷", "threshold": "同两人在 7 天内至少 3 单互给 4 星或 5 星，交换角色也算"},
    "history": {"name": "长期集中互评", "threshold": "全历史互给 4–5 星至少 4 单，首末相隔超过 7 天，且这些订单各占双方全部双评订单的至少 60%"},
    "burst": {"name": "集中送分", "threshold": "同一人 10 分钟内给至少 5 位不同对象五星"},
    "cycle": {"name": "三人环刷", "threshold": "24 小时内，三人依次给下一人五星，最后一人给第一人五星"},
}
PUBLIC_RULES = """仅已完成且双向评价的订单计入有效完成单。每人每单只评一次，1—5星。
C=有效双评完成单数，B=本人责任违约数，S=有效完成单收到的总星数。
履约率=C/(C+B)，信用分=(70×C+6×S)/(C+B)，分母为零显示暂无记录。
取消、进行中、待互评、待复核以及确认异常的订单暂不计入。
按双评完成时间计算，窗口含端点。
""" + "\n".join(rule["threshold"] for rule in RULES.values()) + """
命中时保留证据并暂停计分；模拟复核排除误报后恢复计分。
信用分仅限互助场景。"""
FAQ = {
    "score": ("怎么算信用分？", "每笔有效双评订单贡献70分加收到的每星6分。本人责任违约贡献0分。把贡献总和除以有效双评单和本人违约单的总数。没有有效分母时显示暂无记录。"),
    "pair": ("两次五星互评会被标记吗？", "单靠重复互刷规则，两次不会触发。同两人在7天内至少3单互给4星或5星才触发，其他两类规则仍独立检查。"),
    "history": ("隔很久才互给四星也会检查吗？", "会。统计全部双评记录，不因跨月清零。互给四星或五星至少4单、首末超过7天，且这些订单占双方各自双评总数均达到60%，就进入复核。熟人合作可能符合条件，复核可恢复计分。"),
    "review": ("命中异常后还能恢复吗？", "命中后相关订单暂停计分并等待复核。工作人员在模拟复核中排除误报，订单恢复计分。确认异常则继续排除。"),
    "scope": ("信用能用于互助以外的用途吗？", "信用数值仅在本互助场景内使用。普通说明页面展示通用规则，不接收任何订单、账号或信用记录。"),
}


class DemoError(ValueError):
    pass


def stamp(dt):
    return dt.isoformat()


def when(value):
    return datetime.fromisoformat(value)


def make_sample(mode="start"):
    """固定随机种子，按题面编号构造独立分组。"""
    if mode not in ("start", "staged", "full"):
        raise DemoError("未知的演示模式")
    rng = random.Random(14)
    base = datetime(2026, 12, 1, 8, tzinfo=timezone(timedelta(hours=8)))
    activities = ["课件整理", "自习答疑", "图书代还", "社团物料", "校园路线指引", "实验预习协助"]
    orders = []
    names = {"u-甲": "同学甲", "u-乙": "同学乙", "u-丙": "同学丙", "u-丁": "同学丁", "u-戊": "同学戊"}

    def add(number, requester, helper, stars, dt, status="completed", fault=None, group="normal"):
        for user in (requester, helper):
            names.setdefault(user, "同学" + user[2:])
        ratings = {}
        for index, (user, rating) in enumerate(zip((requester, helper), stars)):
            if rating is not None:
                ratings[user] = {"stars": rating, "at": stamp(dt - timedelta(seconds=30 * (1-index)))}
        orders.append({"id": f"{number:03d}", "requester": requester, "helper": helper,
                       "activity": activities[(number-1) % len(activities)], "status": status,
                       "fault": fault, "ratings": ratings, "scheduled_at": stamp(dt), "group": group})

    # 20 名虚拟同学的前 160 个互不重复的无序配对。
    for n, (person_a, person_b) in enumerate(list(combinations(range(1, 21), 2))[:160], 1):
        add(n, f"u-N{person_a:02d}", f"u-N{person_b:02d}", (rng.randint(3, 4), rng.randint(3, 4)),
            base + timedelta(hours=n))
    sample_day = base + timedelta(days=10)
    # 同样的星级和间隔，两组的其他互助对象数量不同。
    for start, code, group in [(161, "L", "history"), (165, "D", "diverse")]:
        people = (f"u-{code}01", f"u-{code}02")
        for i in range(4):
            add(start+i, *(people if i % 2 == 0 else people[::-1]),
                (4, None if mode == "staged" and start+i == 164 else 4),
                sample_day - (3-i)*45*DAY, group=group)
    for i in range(12):
        add(169+i, "u-D01" if i < 6 else "u-D02", f"u-X{i+1:02d}", (3, 4),
            sample_day - (12-i)*DAY, group="diverse")
    add(181, "u-甲", "u-乙", (4, 5), sample_day, group="example")
    add(182, "u-丙", "u-甲", (4, 4), sample_day + DAY, group="example")
    add(183, "u-丁", "u-甲", (None, None), sample_day + 2*DAY, "breach", "u-甲", "example")
    add(184, "u-甲", "u-戊", (4, 3) if mode == "full" else (None, None), sample_day + 3*DAY, group="example")
    add(185, "u-E01", "u-E02", (5, 5), sample_day, group="boundary")
    add(186, "u-E02", "u-E01", (5, 5), sample_day + 7*DAY, group="boundary")
    add(187, "u-E03", "u-E04", (4, None), sample_day, group="boundary")
    add(188, "u-E05", "u-E06", (None, None), sample_day, "cancelled", group="boundary")
    add(189, "u-E07", "u-E08", (None, None), sample_day, "active", group="boundary")

    for n, participants in enumerate([("u-P01", "u-P02"), ("u-P02", "u-P01"), ("u-P01", "u-P02")], 190):
        add(n, *participants, (4, None if n == 192 and mode == "staged" else 4),
            sample_day + timedelta(days=(n-190)*3), group="pair")
    for n in range(193, 198):
        add(n, "u-B01", f"u-B{n-191:02d}", (5, None if n == 197 and mode == "staged" else 4),
            sample_day + timedelta(minutes=(n-193)*2, seconds=(120 if n == 197 else 0)), group="burst")
    for n, participants in enumerate([("u-C01", "u-C02"), ("u-C02", "u-C03"), ("u-C03", "u-C01")], 198):
        add(n, *participants, (5, None if n == 200 and mode == "staged" else 4),
            sample_day + timedelta(hours=(n-198)*12), group="cycle")
    return orders, names


def complete_time(order):
    if order["status"] != "completed" or len(order["ratings"]) != 2:
        return None
    return max(when(r["at"]) for r in order["ratings"].values())


def merge_evidence(matches):
    """合并同一规则中有共同订单的窗口，保留所有命中证据。"""
    merged = []
    for evidence in matches:
        current = set(evidence)
        remaining = []
        for prior in merged:
            if current & prior:
                current.update(prior)
            else:
                remaining.append(prior)
        merged = remaining + [current]
    return sorted((sorted(group) for group in merged))


def detect(orders):
    complete = sorted(((complete_time(o), o) for o in orders if complete_time(o)),
                      key=lambda x: (x[0], x[1]["id"]))
    pair = defaultdict(list)
    totals = Counter()
    outgoing = defaultdict(list)
    edges = defaultdict(list)
    hits = defaultdict(list)
    for dt, order in complete:
        users = (order["requester"], order["helper"])
        stars = order["ratings"]
        totals.update(users)
        if all(stars[u]["stars"] >= 4 for u in users):
            pair[tuple(sorted(users))].append((dt, order["id"]))
        for source, target in (users, users[::-1]):
            if stars[source]["stars"] == 5:
                outgoing[source].append((dt, order["id"], target))
                edges[source].append((target, dt, order["id"]))
    history = {}
    for users, rows in pair.items():
        # 分母取所有完成双评，包括待复核项，避免复核后反过来改变命中条件。
        count = len(rows)
        span = rows[-1][0] - rows[0][0]
        if count >= 4 and span > 7*DAY and all(5*count >= 3*totals[user] for user in users):
            ids = sorted(row[1] for row in rows)
            hits["history"].append(ids)
            history[tuple(ids)] = {user: totals[user] for user in users}
        for end, _ in rows:
            ids = [order_id for dt, order_id in rows if timedelta(0) <= end-dt <= 7*DAY]
            if len(ids) >= 3:
                hits["pair"].append(ids)
    for rows in outgoing.values():
        for end, _, _ in rows:
            window = [(order_id, target) for dt, order_id, target in rows if timedelta(0) <= end-dt <= timedelta(minutes=10)]
            if len({target for _, target in window}) >= 5:
                hits["burst"].append([order_id for order_id, _ in window])
    for a, outgoing_a in edges.items():
        for b, dt1, id1 in outgoing_a:
            for c, dt2, id2 in edges.get(b, []):
                if len({a, b, c}) != 3:
                    continue
                for target, dt3, id3 in edges.get(c, []):
                    if target == a and len({id1, id2, id3}) == 3 and max(dt1, dt2, dt3)-min(dt1, dt2, dt3) <= DAY:
                        hits["cycle"].append([id1, id2, id3])
    return [{"id": rule + ":" + ",".join(ids), "rule": rule, "orders": ids,
             "name": RULES[rule]["name"], "threshold": RULES[rule]["threshold"],
             **({"totals": history[tuple(ids)]} if rule == "history" else {})}
            for rule in RULES for ids in merge_evidence(hits[rule])]


def rounded(numerator, denominator):
    return float((Decimal(numerator) / denominator).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


class Ledger:
    def __init__(self, mode="start"):
        self.reset(mode)

    def reset(self, mode):
        self.orders, self.names = make_sample(mode)
        self.mode = mode
        self.reviews = {}
        self.audit = []

    def find(self, order_id):
        order = next((o for o in self.orders if o["id"] == order_id), None)
        if order is None:
            raise DemoError("订单不存在")
        return order

    def replay(self, order_id):
        """只还原选定的模拟案例，其余订单和复核保持原状。"""
        if order_id not in ("184", "164", "192", "197", "200"):
            raise DemoError("仅支持指定的重演样例")
        item = self.find(order_id)
        for finding in detect(self.orders):
            if order_id in finding["orders"]:
                self.reviews.pop(finding["id"], None)
        if order_id == "184":
            item["ratings"].clear()
        else:
            item["ratings"].pop(item["helper"], None)
        self.audit.append({"action": "重演样例", "detail": f"#{order_id} 已还原到评价前"})
        return f"已重演 #{order_id}，请按提示完成互评"

    def rate(self, order_id, reviewer, stars):
        order = self.find(order_id)
        if order["requester"] == order["helper"]:
            raise DemoError("不可给自己评分")
        if reviewer not in (order["requester"], order["helper"]):
            raise DemoError("只能评价自己参与的订单")
        if order["status"] != "completed":
            raise DemoError("只有已完成订单可以互评")
        if type(stars) is not int or not 1 <= stars <= 5:
            raise DemoError("星级须为 1 至 5 的整数")
        previous = order["ratings"].get(reviewer)
        if previous:
            if previous["stars"] != stars:
                raise DemoError("同一订单只允许评价一次")
            return "该评价已存在，信用未重复计分"
        at = when(order["scheduled_at"])
        if not order["ratings"]:
            at -= timedelta(seconds=30)
        order["ratings"][reviewer] = {"stars": stars, "at": stamp(at)}
        self.audit.append({"action": "互评", "detail": f"#{order_id} {self.names[reviewer]}已提交评价"})
        if len(order["ratings"]) == 1:
            return "首份评价已保存，请切换到对方完成回评"
        return "评价已保存并完成重新计算"

    def review(self, finding_id, decision):
        if decision not in ("cleared", "confirmed"):
            raise DemoError("无效的复核决定")
        finding = next((f for f in detect(self.orders) if f["id"] == finding_id), None)
        if not finding:
            raise DemoError("证据不存在或已变化")
        if self.reviews.get(finding_id) == decision:
            return "该复核决定已记录"
        self.reviews[finding_id] = decision
        self.audit.append({"action": "模拟复核", "detail": f"{finding['name']}（{','.join(finding['orders'])}）" +
                           ("排除误报，恢复符合条件订单" if decision == "cleared" else "确认异常，继续暂停计分")})
        return "模拟复核已记录，信用已重新计算"

    def snapshot(self):
        findings = detect(self.orders)
        by_order = defaultdict(list)
        for finding in findings:
            finding["decision"] = self.reviews.get(finding["id"], "pending")
            for order_id in finding["orders"]:
                by_order[order_id].append(finding)
        profiles = {u: {"id": u, "name": name, "C": 0, "B": 0, "S": 0, "entries": []}
                    for u, name in self.names.items()}
        visible = []
        for o in self.orders:
            evidence = by_order[o["id"]]
            status = o["status"]
            if status == "completed":
                if any(f["decision"] == "confirmed" for f in evidence):
                    status = "confirmed"
                elif any(f["decision"] == "pending" for f in evidence):
                    status = "held"
                elif len(o["ratings"]) < 2:
                    status = "awaiting"
                else:
                    status = "valid"
            item = {**o, "effective": status, "findings": [f["id"] for f in evidence]}
            visible.append(item)
            for user, other in ((o["requester"], o["helper"]), (o["helper"], o["requester"])):
                profile = profiles[user]
                incoming = o["ratings"].get(other)
                c = int(status == "valid")
                b = int(status == "breach" and o["fault"] == user)
                s = incoming["stars"] if c else 0
                profile["C"] += c
                profile["B"] += b
                profile["S"] += s
                profile["entries"].append({"id": o["id"], "effective": status, "C": c, "B": b, "S": s,
                                           "points": 70*c + 6*s,
                                           "received": incoming["stars"] if incoming and status != "awaiting" else None})
        for p in profiles.values():
            denominator = p["C"] + p["B"]
            p["score"] = rounded(70*p["C"]+6*p["S"], denominator) if denominator else None
            p["rate"] = rounded(100*p["C"], denominator) if denominator else None
        return {"orders": visible, "profiles": profiles, "findings": findings,
                "counts": dict(Counter(o["effective"] for o in visible)), "mode": self.mode,
                "rule_version": VERSION, "audit": self.audit[-20:],
                "cloud_enabled": cloud_enabled(), "faq": FAQ, "rules": RULES}


def api_key():
    return (os.environ.get("SAIG14_API_KEY", "").strip() or os.environ.get("SAIG_API_KEY", "").strip())


def cloud_enabled():
    return bool(api_key())


def cloud_payload(question_id):
    if question_id not in FAQ:
        raise DemoError("请选择已公开的固定问题")
    return {"model": "qwen3.8-flash", "messages": [
        {"role": "system", "content": "仅根据以下公开规则，用简体中文在120字内解释问题。不要新增规则或推断个人信用。\n" + PUBLIC_RULES},
        {"role": "user", "content": FAQ[question_id][0]}], "max_tokens": 350, "temperature": 0.2}


def explain_cloud(question_id):
    payload = cloud_payload(question_id)
    if not cloud_enabled():
        raise DemoError("请在服务端配置比赛模型授权后重启，再请求讲解")
    req = Request("https://llm.markyin.com/v1/chat/completions", method="POST",
                  headers={"Authorization": "Bearer " + api_key(), "Content-Type": "application/json"},
                  data=json.dumps(payload, ensure_ascii=False).encode())
    try:
        with urlopen(req, timeout=20) as response:
            data = json.loads(response.read(128_000))
        answer = data["choices"][0]["message"]["content"]
        if not isinstance(answer, str) or not answer.strip() or api_key() in answer:
            raise ValueError("empty")
    except (OSError, URLError, ValueError, KeyError, IndexError, TypeError):
        raise DemoError("云端说明暂不可用，请阅读本地规则") from None
    return {"answer": answer[:3000], "label": "AI 生成的规则解释候选，请按公开规则核对"}


def routes_for(names):
    first = ["u-甲", "u-戊", "u-P01", "u-P02", "u-L01", "u-L02", "u-D01", "u-D02"]
    users = first + [u for u in names if u not in first]
    return {f"{n:02d}": u for n, u in enumerate(users, 1)}


USERS = routes_for(make_sample()[1])
ROUTES = {u: code for code, u in USERS.items()}


class DemoSession:
    """每个演示会话独立。每个未评完的订单只发放下一方的模拟评价权限。"""
    def __init__(self):
        self.ledger = Ledger()
        self.turns = {}
        self.access = {}

    def token(self, role):
        if role not in self.access:
            self.access[role] = secrets.token_urlsafe(32)
        return self.access[role]

    def state(self, role="00"):
        if role == "rule":
            return {"rules": RULES, "faq": FAQ, "cloud_enabled": cloud_enabled()}
        data = self.ledger.snapshot()
        for order in data["orders"]:
            if order["effective"] != "awaiting":
                continue
            requester, helper = order["requester"], order["helper"]
            reviewer = helper if requester in order["ratings"] else requester
            if role != "00":
                reviewer = USERS[role]
                if reviewer not in (requester, helper) or reviewer in order["ratings"]:
                    continue
            target = requester if reviewer == helper else helper
            key = (order["id"], reviewer)
            if key not in self.turns:
                self.turns[key] = {"reviewer": reviewer, "target": target, "permit": secrets.token_urlsafe(24)}
            order["turn"] = self.turns[key].copy()
            if role == "00":
                # 控制台只需知道谁已提交。替换快照字段，不改变账本内的原始评价。
                order["ratings"] = {u: {"at": r["at"]} for u, r in order["ratings"].items()}
        if role == "00":
            data["routes"] = ROUTES
            return data
        user = USERS[role]
        mine = []
        for order in data["orders"]:
            parties = [order["requester"], order["helper"]]
            if user not in parties:
                continue
            other = parties[1] if parties[0] == user else parties[0]
            row = {k: order[k] for k in ("id", "activity", "scheduled_at", "status", "effective")}
            if row["effective"] in ("held", "confirmed"):
                row["effective"] = "excluded"
            row.update(other=self.ledger.names[other], other_code=ROUTES[other],
                       other_submitted=other in order["ratings"],
                       role="发起人" if parties[0] == user else "帮助者",
                       sent=order["ratings"].get(user, {}).get("stars"))
            if order.get("turn", {}).get("reviewer") == user:
                row["turn"] = order["turn"]
            mine.append(row)
        profile = data["profiles"][user]
        for entry in profile["entries"]:
            if entry["effective"] in ("held", "confirmed"):
                entry["effective"] = "excluded"
        return {"profile": profile, "orders": mine, "code": role, "rule_version": VERSION}

    def clear_turns(self, order_id):
        self.turns = {k: v for k, v in self.turns.items() if k[0] != order_id}

    def change(self, path, body, role="00"):
        if role != "00" and (path != "/api/rate" or body["reviewer"] != USERS.get(role)):
            raise DemoError("当前用户只能为本人参与的订单评价对方")
        if path == "/api/reset":
            self.ledger.reset(body["mode"])
            self.turns.clear()
            return "已恢复演示样例"
        if path == "/api/stage":
            for key in ("164", "192", "197", "200"):
                self.ledger.replay(key)
                self.clear_turns(key)
            return "四组案例均已回到最后一单待回评，其他订单保留"
        if path == "/api/replay":
            message = self.ledger.replay(body["order_id"])
            self.clear_turns(body["order_id"])
            return message
        if path == "/api/review":
            return self.ledger.review(**body)
        key = body["order_id"]
        if body["reviewer"] == body["target"]:
            raise DemoError("不可给自己评分")
        grant = (key, body["reviewer"])
        turn = self.turns.get(grant)
        if not turn or any(turn[k] != body[k] for k in ("reviewer", "target", "permit")):
            raise DemoError("评价身份不匹配或此轮已提交，请刷新查看最新进度")
        message = self.ledger.rate(key, body["reviewer"], body["stars"])
        self.turns.pop(grant)
        return message


MAX_SESSIONS = 48
SCHEMAS = {
    "/api/session": set(), "/api/logout": set(), "/api/stage": set(), "/api/reset": {"mode"}, "/api/replay": {"order_id"},
    "/api/rate": {"order_id", "reviewer", "target", "stars", "permit"},
    "/api/review": {"finding_id", "decision"}, "/api/cloud": {"question_id"},
}

LOCK = threading.RLock()
STATIC = {"/": ("user.html", "text/html; charset=utf-8"), "/style.css": ("style.css", "text/css; charset=utf-8"),
          "/00": ("index.html", "text/html; charset=utf-8"),
          "/rule": ("index.html", "text/html; charset=utf-8"),
          "/user.js": ("user.js", "application/javascript; charset=utf-8"),
          "/client.js": ("client.js", "application/javascript; charset=utf-8"),
          **{"/"+code: ("user.html", "text/html; charset=utf-8") for code in USERS},
          "/af-crayon-hand.woff2": ("af-crayon-hand.woff2", "font/woff2"), "/af-frame.svg": ("af-frame.svg", "image/svg+xml"), "/af-rule.svg": ("af-rule.svg", "image/svg+xml"),
          "/appearance.js": ("appearance.js", "text/javascript"), "/appearance.css": ("appearance.css", "text/css"),
          "/app.js": ("app.js", "application/javascript; charset=utf-8"),
          "/guide": ("guide.html", "text/html; charset=utf-8"),
          "/rules": ("rules.html", "text/html; charset=utf-8"),
          "/print.css": ("print.css", "text/css; charset=utf-8")}


class LocalServer(ThreadingHTTPServer):
    # 多个浏览器窗口会同时请求首屏脚本、样式和图片。
    request_queue_size = 64

    def __init__(self, *args, **kwargs):
        self.review_code = secrets.token_urlsafe(18)
        self.sessions = OrderedDict()
        super().__init__(*args, **kwargs)

    def show_review_access(self):
        if sys.stdin.isatty() and sys.stdout.isatty():
            print(f"模拟后台 http://127.0.0.1:{self.server_port}/00  本次访问码 {self.review_code}", flush=True)



class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # 演示台账不落磁盘及访问日志。
        pass

    def send(self, code, data, mime="application/json; charset=utf-8"):
        if not isinstance(data, bytes):
            data = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        self.end_headers()
        self.wfile.write(data)

    def local_request(self):
        port = self.server.server_address[1]
        host = self.headers.get("Host", "")
        if host not in (f"127.0.0.1:{port}", f"localhost:{port}"):
            return False
        origin = self.headers.get("Origin")
        return not origin or origin == "http://" + host

    def session(self):
        token = self.headers.get("X-SAIG14-Session")
        for key, room in self.server.sessions.items():
            for role, allowed in room.access.items():
                if token == allowed:
                    self.server.sessions.move_to_end(key)
                    return room, role
        return None, None

    def do_GET(self):
        if not self.local_request():
            return self.send(403, {"error": "仅允许本机互助演示访问"})
        if self.path in STATIC:
            name, mime = STATIC[self.path]
            return self.send(200, (ROOT / "static" / name).read_bytes(), mime)
        if self.path == "/api/rules":
            return self.send(200, {"rules": RULES, "faq": FAQ, "cloud_enabled": cloud_enabled()})
        if self.path == "/api/state":
            with LOCK:
                session, role = self.session()
                if not session:
                    return self.send(403, {"error": "请从本机互助台账进入"})
                return self.send(200, session.state(role))
        self.send(404, {"error": "页面不存在"})

    def do_POST(self):
        if not self.local_request():
            return self.send(403, {"error": "仅允许本机互助演示访问"})
        if self.path not in SCHEMAS:
            return self.send(404, {"error": "接口不存在"})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if self.headers.get_content_type() != "application/json" or not 0 < size <= 8192:
                raise DemoError("请求格式无效")
            body = json.loads(self.rfile.read(size))
            if not isinstance(body, dict) or set(body) != SCHEMAS[self.path] or any(
                    not isinstance(v, str) for k, v in body.items() if k != "stars"):
                raise DemoError("请求参数无效")
            with LOCK:
                if self.path == "/api/session":
                    role = self.headers.get("X-SAIG14-View", "01")
                    if role not in ("00", "rule") and role not in USERS:
                        raise DemoError("未知的虚拟用户")
                    if role == "00":
                        supplied = self.headers.get("X-SAIG14-Review-Code", "")
                        if not secrets.compare_digest(supplied.encode(), self.server.review_code.encode()):
                            return self.send(403, {"error": "请输入本次启动窗口中显示的后台访问码"})
                    key = self.headers.get("X-SAIG14-Room")
                    if key not in self.server.sessions:
                        key = secrets.token_urlsafe(32)
                        if len(self.server.sessions) >= MAX_SESSIONS:
                            self.server.sessions.popitem(last=False)
                        self.server.sessions[key] = DemoSession()
                    self.server.sessions.move_to_end(key)
                    session = self.server.sessions[key]
                    if role == "00":
                        session.access.pop("00", None)
                    return self.send(200, {"session": session.token(role), "room": key,
                                           "state": session.state(role)})
                session, role = self.session()
                if not session:
                    return self.send(403, {"error": "演示会话已结束，请刷新页面"})
                if self.path == "/api/logout":
                    if role != "00":
                        return self.send(403, {"error": "当前角色无后台权限"})
                    session.access.pop("00", None)
                    return self.send(200, {"message": "已退出后台"})
                if self.path != "/api/cloud":
                    message = session.change(self.path, body, role)
                    return self.send(200, {"message": message, "state": session.state(role)})
            return self.send(200, explain_cloud(body["question_id"]))
        except (DemoError, ValueError, UnicodeError) as error:
            self.send(400, {"error": str(error) if isinstance(error, DemoError) else "请求格式无效"})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="SAIG #14 互评信用模拟演示")
    parser.add_argument("--port", type=int, default=8714)
    args = parser.parse_args()
    server = LocalServer(("127.0.0.1", args.port), Handler)
    print(f"互助信用模拟演示 http://127.0.0.1:{server.server_address[1]}/", flush=True)
    server.show_review_access()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
