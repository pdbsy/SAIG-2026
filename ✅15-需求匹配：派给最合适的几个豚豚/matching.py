"""Deterministic, fictional campus matching. No network or storage."""

from dataclasses import dataclass, field
from constraints import minutes, parse_text, time_label, validate_request, CATEGORIES
import math
import random

ZONES = {"A区": (0, 0), "B区": (280, 0), "C区": (560, 100),
         "D区": (160, 360), "E区": (500, 420),
         "F区": (350, 180), "G区": (315, 540), "H区": (720, 225)}
HOME_ZONES = ("A区", "B区", "C区", "D区", "E区")


def make_candidates():
    rng = random.Random(15020)
    candidates = []
    for i in range(20):
        zone = HOME_ZONES[i % len(HOME_ZONES)]
        x, y = ZONES[zone]
        credit = rng.randint(58, 96) if i not in (6, 17) else None
        willingness = {cat: rng.choices((0, 1, 2), (15, 35, 50))[0] for cat in CATEGORIES}
        candidates.append({
            "id": f"T{i + 1:02d}", "name": f"豚豚 {i + 1:02d}", "zone": zone,
            "x": x + rng.randint(-65, 65), "y": y + rng.randint(-65, 65),
            "start": (8 + (i % 3)) * 60, "end": (16 + (i % 4)) * 60,
            "credit": credit, "willingness": willingness,
            "ask": (i * 7 + 2) % 10, "walk_limit": 140 + (i * 53 % 380),
            "reserve": (i % 4) * 10,
            "valid_count": rng.randint(4, 40) if credit is not None else 0,
            "rule_version": "SIM-credit-v1",
        })
    return candidates


CANDIDATES = make_candidates()


def public_candidates():
    return [{**{key: c[key] for key in ("id", "name", "zone", "x", "y", "willingness", "ask", "walk_limit", "reserve")},
             "start": time_label(c["start"]), "end": time_label(c["end"])}
            for c in CANDIDATES]


def public_ranking(ranking):
    """Expose ordered candidates and task-relevant facts without private scoring inputs."""
    fields = ("id", "name", "zone", "distance", "start", "end", "willingness", "ask", "reason")
    return [{key: candidate[key] for key in fields} for candidate in ranking]


def rank_candidates(request):
    request = validate_request(request)
    start, end = minutes(request["start"]), minutes(request["end"])
    x, y = ZONES[request["zone"]]
    ranked, excluded = [], []
    for c in CANDIDATES:
        willingness = c["willingness"][request["category"]]
        reasons = []
        if not willingness:
            reasons.append("该类别暂不愿接")
        if start < c["start"] or end > c["end"]:
            reasons.append("空闲时段无法覆盖全程")
        distance = round(math.hypot(c["x"] - x, c["y"] - y))
        if request["radius"] is not None and distance > request["radius"]:
            reasons.append(f"相距 {distance} 米，超出范围")
        if request["budget"] is not None and c["ask"] > request["budget"]:
            reasons.append(f"期望 {c['ask']} 积分，超过预算")
        if willingness == 1 and request["priority"]:
            reasons.append("仅接受高意愿人选")
        if reasons:
            excluded.append({"id": c["id"], "name": c["name"], "reason": "；".join(reasons)})
            continue
        spare = c["end"] - end
        parts = {
            "distance": round(30 * max(0, 1 - distance / 1000), 2),
            "time": round(25 * min(spare / 30, 1), 2),
            "willingness": 30 if willingness == 2 else 15,
            "credit": round(0.15 * c["credit"], 2) if c["credit"] is not None else 7.5,
        }
        willingness_label = "优先" if willingness == 2 else "一般"
        ranked.append({
            "id": c["id"], "name": c["name"], "zone": c["zone"], "distance": distance,
            "start": time_label(c["start"]), "end": time_label(c["end"]),
            "spare": spare, "willingness": willingness_label, "credit": c["credit"],
            "ask": c["ask"], "walk_limit": c["walk_limit"], "reserve": c["reserve"],
            "parts": parts, "score": round(sum(parts.values()), 2),
            "reason": f"距任务 {distance} 米 · 空闲至 {time_label(c['end'])} · {willingness_label}接单 · {c['ask']} 积分",
        })
    ranked.sort(key=lambda c: (-c["score"], c["distance"], c["id"]))
    return ranked, excluded


@dataclass
class Dispatch:
    request: dict
    ranked: list = field(init=False)
    excluded: list = field(init=False)
    rounds: list = field(default_factory=list, init=False)
    status: str = field(default="pending", init=False)
    accepted: str | None = field(default=None, init=False)

    def __post_init__(self):
        self.request = validate_request(self.request)
        self.ranked, self.excluded = rank_candidates(self.request)
        self._advance()

    def _advance(self):
        invited = sum(len(r["invitees"]) for r in self.rounds)
        batch = self.ranked[invited:invited + 3]
        if not batch:
            self.status = "failed"
            return
        self.rounds.append({"number": len(self.rounds) + 1,
                            "invitees": [{"id": c["id"], "response": "pending"} for c in batch]})

    def respond(self, round_number, candidate_id, action):
        if self.status != "pending" or round_number != len(self.rounds):
            raise ValueError("该轮已结束，请刷新当前派单状态")
        if action not in ("accept", "reject", "timeout"):
            raise ValueError("未知的模拟应答")
        current = self.rounds[-1]["invitees"]
        targets = [c for c in current if c["response"] == "pending"
                   and (candidate_id == c["id"] or (candidate_id == "all" and action != "accept"))]
        if not targets:
            raise ValueError("该候选人不在本轮待回复名单")
        for c in targets:
            c["response"] = action
        if action == "accept":
            self.status = "accepted"
            self.accepted = targets[0]["id"]
            for c in current:
                if c["response"] == "pending":
                    c["response"] = "cancelled"
        elif all(c["response"] != "pending" for c in current):
            self._advance()

    def snapshot(self):
        return {"request": self.request, "ranked": public_ranking(self.ranked), "excluded": self.excluded,
                "rounds": self.rounds, "status": self.status, "accepted": self.accepted}


# Fixtures provide reference values for parser checks only.
EXAMPLES = [
    ("下午两点在图书馆帮我取书，约二十分钟，500米内，预算8积分，最晚15:00", "取物", "A区", "14:00", "14:20"),
    ("食堂上午十点到十点半，借充电宝，三百米内", "借物", "B区", "10:00", "10:30"),
    ("快递站 13:00-13:30 搬运展板，只找高意愿的", "搬运", "C区", "13:00", "13:30"),
    ("D区 上午九点半帮我取快递，约十五分钟", "取物", "D区", "09:30", "09:45"),
    ("在宿舍楼下午三点二十分前借雨伞，二十分钟", "借物", "E区", "15:00", "15:20"),
    ("A区 11:00至11:40 帮忙搬箱子", "搬运", "A区", "11:00", "11:40"),
    ("食堂下午一点取餐，半小时，最多五元，0.5公里内", "取物", "B区", "13:00", "13:30"),
    ("C区 下午四点到四点二十分 借物", "借物", "C区", "16:00", "16:20"),
    ("体育馆 15:35 到 15:59 帮我搬桌子", "搬运", "D区", "15:35", "15:59"),
    ("E区 15:30-15:50 代取文件", "取物", "E区", "15:30", "15:50"),
]


def simulated_answer(candidate):
    """Respond using a fictional person's own travel limit and spare time."""
    if candidate["distance"] > candidate["walk_limit"]:
        return "reject", f"超过个人步行上限 {candidate['walk_limit']} 米"
    if candidate["spare"] < candidate["reserve"]:
        return "reject", f"结束后要预留 {candidate['reserve']} 分钟"
    if candidate["willingness"] == "一般" and candidate["distance"] > 150:
        return "timeout", "意愿一般且距离超过 150 米，模拟超时"
    return "accept", "步行范围、空闲余量和意愿均满足"


def simulate(dispatch):
    if dispatch.status != "pending":
        raise ValueError("此单已结束")
    people = {person["id"]: person for person in dispatch.ranked}
    while dispatch.status == "pending":
        current = dispatch.rounds[-1]
        for invitee in current["invitees"]:
            if invitee["response"] != "pending":
                continue
            action, reason = simulated_answer(people[invitee["id"]])
            invitee["reason"] = reason
            dispatch.respond(current["number"], invitee["id"], action)
            if dispatch.status != "pending":
                break


def replay():
    results = []
    for number, (text, category, zone, start, end) in enumerate(EXAMPLES, start=1):
        expected = {"category": category, "zone": zone, "start": start, "end": end}
        parsed = parse_text(text)
        parse_ok = all(parsed[k] == v for k, v in expected.items())
        if parsed["missing"] or parsed["blocked"]:
            state = {"status": "invalid", "request": parsed, "ranked": [], "excluded": [],
                     "rounds": [], "accepted": None}
        else:
            dispatch = Dispatch(parsed)
            if dispatch.status == "pending":
                simulate(dispatch)
            state = dispatch.snapshot()
        results.append({"number": number, "text": text, "expected": expected,
                        "parsed": parsed, "parse_ok": parse_ok, **state})
    success = sum(r["status"] == "accepted" for r in results)
    actual = sum(len(r["rounds"]) for r in results)
    # 20 candidates can take at most seven rounds. Failure is counted
    # as eight rounds for conservative internal scoring.
    penalized = sum(len(r["rounds"]) if r["status"] == "accepted" else 8 for r in results)
    return {"results": results, "success": success, "failed": len(results) - success,
            "parse_correct": sum(r["parse_ok"] for r in results),
            "actual_average": actual / len(results), "average": penalized / len(results),
            "max_invitees": max((len(rd["invitees"]) for r in results for rd in r["rounds"]), default=0),
            "failure_penalty": 8}
