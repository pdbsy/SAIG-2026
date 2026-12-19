"""武汉市青年卡 · 豚豚互助单。单进程内存沙盒，积分只取整数。"""
import copy
import datetime
import json
import re
import secrets
import threading
import time

CONSOLE = "00"
PEOPLE = {"00": "小岚", "01": "小禾", "02": "阿泽"}


def name(code):
    return PEOPLE.get(code, f"同学{code}")


def wallet(code):
    # 新编号第一次加入时分配期初积分，切换或刷新均不重复分配。
    initial = 200 if code == "01" else 100
    return dict(initial=initial, available=initial, locked=0)


TASKS = ("帮我取快递", "帮我还图书", "帮我带午餐")
REASONS = {
    "buyer": ("{buyer}未收到物品", "收到的物品与约定不符", "无法联系{helper}", "交接地点有误"),
    "helper": ("已送达，{buyer}未确认收货", "无法联系{buyer}", "交接地点有误"),
}
DURATIONS = (30, 180, 600)
TZ = datetime.timezone(datetime.timedelta(hours=8))
OPEN = {"waiting", "doing", "sent", "review"}
# 原状态、可操作角色、新状态、流水摘要和对应的记账方式。
FLOW = {
    "create": ({None}, {"buyer"}, "waiting", "下单冻结", "hold"),
    "accept": ({"waiting"}, {"helper"}, "doing", "接下互助单", None),
    "send": ({"doing"}, {"helper"}, "sent", "标记已送达", None),
    "receive": ({"sent"}, {"buyer"}, "paid", "确认收货并放款", "pay"),
    "dispute": ({"doing", "sent"}, {"buyer", "helper"}, "review", "提出争议，转人工", None),
    "refund": ({"review"}, {"reviewer"}, "refunded", "人工裁定退回给{buyer}", "back"),
    "release": ({"review"}, {"reviewer"}, "paid", "人工裁定放款给{helper}", "pay"),
    "expire": ({"waiting"}, {"system"}, "expired", "无人接单，超时退回", "back"),
}


class Problem(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def require(condition, message, status=400):
    if not condition:
        raise Problem(message, status)


def check(condition):
    if not condition:
        raise Problem("流水校验未通过，本次变更未写入。", 500)


def integer(number, low, high, name):
    require(type(number) is int and low <= number <= high, f"{name}须为 {low} 至 {high} 的整数。")
    return number


def date(ms):
    return datetime.datetime.fromtimestamp(ms // 1000, TZ).date().isoformat()


def entries(kind, amount):
    return {"hold": [-amount, amount, 0], "back": [amount, -amount, 0],
            "pay": [0, -amount, amount], None: [0, 0, 0]}[kind]


def participant(order, actor):
    if actor == CONSOLE:
        return "reviewer"
    if actor == "system":
        return "system"
    if actor == order["buyer"]:
        return "buyer"
    if actor == order["helper"]:
        return "helper"
    return None


def describe(pattern, order):
    return pattern.format(buyer=name(order["buyer"]), helper=name(order["helper"]))


def reasons(role, status, order):
    choices = REASONS.get(role, ())
    if role == "helper" and status != "sent":
        choices = choices[1:]
    return [describe(pattern, order) for pattern in choices]


def move(accounts, order, delta, accepted):
    owner = accounts[order["buyer"]]
    owner["available"] += delta[0]
    owner["locked"] += delta[1]
    income = None
    if accepted:
        recipient = accounts[order["helper"]]
        recipient["available"] += delta[2]
        income = recipient["available"]
    else:
        check(delta[2] == 0)
    return [owner["available"], owner["locked"], income]


def append(state, order, action, actor, now, reason=""):
    origins, actors, target, label, kind = FLOW[action]
    require(order["status"] in origins, "该单已更新，不可重复操作，请查看最新进度。", 409)
    if action == "accept":
        require(actor in state["accounts"] and actor != order["buyer"], "请由其他同学接单。", 403)
        order["helper"] = actor
    role = participant(order, actor)
    require(role in actors, "当前编号无此操作权限，请核对订单参与人。", 403)
    if action == "dispute":
        require(reason in reasons(role, order["status"], order), "请选择与当前身份和进度相符的争议原因。")
    delta = entries(kind, order["amount"])
    after = move(state["accounts"], order, delta, order["helper"] is not None)
    require(min(after[:2]) >= 0, "可用积分不足，无法冻结。", 409)
    order["status"] = target
    state["events"].append({
        "num": len(state["events"]) + 1, "at": now, "action": action, "role": role,
        "actor": actor, "order": order["id"], "label": describe(label, order),
        "delta": delta, "after": after, "reason": reason,
    })


def verify(state):
    """独立重放三个记账方向，核对各人名下的未结订单和锁定余额。"""
    accounts = {code:wallet(code) for code in state["accounts"]}
    check({"01","02"} <= accounts.keys() and CONSOLE not in accounts)
    check(all(re.fullmatch("[0-9]{2}", code) for code in accounts))
    history, locked, accepted = {}, {}, set()
    previous = 0
    for idx, event in enumerate(state["events"], 1):
        oid = event["order"]
        check(type(oid) is int and 1 <= oid <= len(state["orders"]))
        order = state["orders"][oid - 1]
        action = event["action"]
        check(action in FLOW)
        origins, actors, target, label, kind = FLOW[action]
        check(idx == event["num"] and oid == order["id"] and previous <= event["at"])
        check(order["buyer"] in accounts and order["buyer"] != order["helper"])
        check(history.get(oid) in origins and event["role"] in actors)
        check(participant(order,event["actor"]) == event["role"])
        check(event["label"] == describe(label,order))
        if action == "dispute":
            check(event["reason"] in reasons(event["role"],history[oid],order))
        else:
            check(event["reason"] == "")
        previous = event["at"]
        amount = order["amount"]
        check(type(amount) is int and 1 <= amount <= 50)
        if action == "create":
            check(order["created"] == previous and oid == len(history) + 1)
            check(order["due"] - previous in [n * 1000 for n in DURATIONS])
        elif action == "accept":
            check(previous < order["due"] and order["helper"] in accounts)
            accepted.add(oid)
        elif action == "expire":
            check(previous >= order["due"])
        delta = event["delta"]
        check(all(type(x) is int for x in delta) and sum(delta) == 0 and delta == entries(kind, amount))
        after = move(accounts, order, delta, oid in accepted)
        check(after == event["after"] and min(after[:2]) >= 0)
        locked[oid] = locked.get(oid, 0) + delta[1]
        check(locked[oid] == (amount if target in OPEN else 0))
        history[oid] = target
    check(len(history) == len(state["orders"]))
    expected = dict.fromkeys(accounts, 0)
    for order in state["orders"]:
        oid = order["id"]
        check(history[oid] == order["status"] and (oid in accepted) == (order["helper"] is not None))
        expected[order["buyer"]] += locked[oid]
    for code, values in accounts.items():
        check(values["locked"] == expected[code])
        check(all(state["accounts"][code].get(k) == n for k,n in values.items()))
    check(sum(a["available"]+a["locked"]-a["initial"] for a in accounts.values()) == 0)


def annotate(state, now):
    day = date(now)
    spent = dict.fromkeys(state["accounts"], 0)
    for order in state["orders"]:
        if date(order["created"]) == day:
            spent[order["buyer"]] += order["amount"]
    result = {}
    for code, account in state["accounts"].items():
        left = max(0, state["daily"] - spent[code])
        maximum = min(state["single"], left, account["available"]) if len(state["orders"]) < 300 else 0
        result[code] = dict(account, used=spent[code], dayLeft=left, maxFee=maximum)
    return result


def expire(state, now):
    for order in state["orders"]:
        if order["status"] == "waiting" and order["due"] <= now:
            append(state, order, "expire", "system", now)


class Sandbox:
    """每个网页标签独立身份。任一版本只允许一次有效写入。"""
    def __init__(self, clock=None):
        start, zero = time.time_ns(), time.monotonic_ns()
        self.clock = clock or (lambda: (start + time.monotonic_ns() - zero) // 1_000_000)
        self.lock = threading.RLock()
        self.sessions = {}
        self.review_code = secrets.token_urlsafe(18)
        self.receipts = {}
        self.state = dict(version=0, offset=0, orders=[], events=[], accounts={i:wallet(i) for i in ("01","02")},
                          single=50, daily=100, changes=[])

    def role(self, token):
        require(token in self.sessions, "演练身份已失效，请刷新后重新选择。", 403)
        return self.sessions[token]

    def switch(self, old, role, code=None):
        with self.lock:
            require(type(role) is str and re.fullmatch("[0-9]{2}", role), "请输入 00 至 99 的两位编号。")
            if old:
                self.role(old)
            if role == CONSOLE:
                require(isinstance(code, str) and code.isascii() and secrets.compare_digest(code, self.review_code),
                        "访问码无效，请核对本机启动窗口。", 403)
            if role != CONSOLE and role not in self.state["accounts"]:
                updated = copy.deepcopy(self.state)
                updated["accounts"][role] = wallet(role)
                self.commit(updated)
            if old:
                del self.sessions[old]
            token = secrets.token_urlsafe(24)
            self.sessions[token] = role
            if len(self.sessions) > 512:
                del self.sessions[next(iter(self.sessions))]
            return token

    def logout(self, token):
        with self.lock:
            self.role(token)
            del self.sessions[token]

    def commit(self, state):
        verify(state)
        state["version"] += 1
        self.state = state

    def tick(self):
        with self.lock:
            now = self.clock() + self.state["offset"]
            if any(o["status"] == "waiting" and o["due"] <= now for o in self.state["orders"]):
                updated = copy.deepcopy(self.state)
                expire(updated, now)
                self.commit(updated)
            return now

    def snapshot(self, token):
        with self.lock:
            actor = self.role(token)
            now = self.tick()
            verify(self.state)
            data = copy.deepcopy(self.state)
            data["accounts"] = annotate(self.state, now)
            names = {i:name(i) for i in [CONSOLE, *data["accounts"]]}
            for order in data["orders"]:
                if order["status"] in ("doing", "sent"):
                    order["reasons"] = reasons(participant(order,actor), order["status"], order)
            if actor != CONSOLE:
                for event in data["events"]:
                    order = data["orders"][event["order"] - 1]
                    if event["action"] == "dispute" and actor not in (order["buyer"], order["helper"]):
                        event["reason"] = "争议详情仅当事人可见"
            return dict(data, actor=actor, now=now, day=date(now), names=names, tasks=TASKS)

    def transact(self, token, data):
        with self.lock:
            role = self.role(token)
            now = self.tick()
            require(type(data) is dict, "缺少操作信息。")
            key = data.get("key")
            require(type(key) is str and re.fullmatch("[a-zA-Z0-9_-]{12,64}", key), "操作编号无效。")
            canonical = json.dumps(data, sort_keys=True, separators=(",", ":"))
            if key in self.receipts:
                owner, command, result = self.receipts[key]
                require(owner == token and command == canonical, "操作编号已占用。", 409)
                return result
            version = data.get("version")
            require(type(version) is int and version == self.state["version"],
                    "进度已更新，请核对最新账目后再操作。", 409)
            action = data.get("action")
            require(type(action) is str and action in (set(FLOW) - {"expire"}) | {"skip", "rules"},
                    "不支持此操作。")
            fields = {"action", "key", "version"}
            fields |= {"create": {"task", "amount", "wait"}, "rules": {"single", "daily"},
                       "dispute": {"order", "reason"}}.get(action, {"order"})
            require(set(data) == fields, "操作信息不完整或包含多余字段。")
            state = copy.deepcopy(self.state)
            oid = self.apply(state, now, role, action, data)
            self.commit(state)
            self.receipts[key] = (token, canonical, oid)
            return oid

    def apply(self, state, now, role, action, data):
        if action == "rules":
            require(role == CONSOLE, "仅模拟复核员可调整限额。", 403)
            single = integer(data["single"], 1, 50, "单笔上限")
            daily = integer(data["daily"], 1, 500, "每日上限")
            require(daily >= single, "每日上限不能低于单笔上限。")
            state.update(single=single, daily=daily)
            state["changes"].append({"at": now, "role": role, "single": single, "daily": daily})
            return None
        orders = state["orders"]
        if action == "create":
            require(role in state["accounts"], "复核员不能下单。", 403)
            require(data["task"] in TASKS, "请从预置任务中选择。")
            amount = integer(data["amount"], 1, state["single"], "跑腿费")
            wait = data["wait"]
            require(type(wait) is int and wait in DURATIONS, "接单时限无效。")
            limits = annotate(state, now)[role]
            require(len(orders) < 300, "本轮已达 300 单，请重启沙盒再演练。", 409)
            require(amount <= limits["dayLeft"], f'今日额度剩余 {limits["dayLeft"]} 分，无法下单。', 409)
            require(amount <= limits["maxFee"], f'可用余额不足，当前单笔最多 {limits["maxFee"]} 分。', 409)
            order = dict(id=len(orders)+1, task=data["task"], buyer=role, helper=None, amount=amount, status=None,
                         created=now, due=now+wait*1000)
            orders.append(order)
        else:
            oid = data["order"]
            require(type(oid) is int and 1 <= oid <= len(orders), "未找到互助单。", 404)
            order = orders[oid - 1]
        if action == "skip":
            require(role == order["buyer"], "仅下单人可以快进演练时间。", 403)
            require(order["status"] == "waiting", "仅待接单可以快进到期。", 409)
            state["offset"] += order["due"] - now
            expire(state, order["due"])
        else:
            reason = data.get("reason", "")
            append(state, order, action, role, now, reason)
        return order["id"]
