"""一个独立的本地演练区。调用者持有对应的锁后再操作。"""
import csv
import io
import random
import secrets
import threading
import time
from datetime import datetime

from engine import LABELS, classify, draft_reply, normalize, redact, sensitive_reply
from samples import SAMPLES


class Problem(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def now():
    return datetime.now().strftime("%H:%M:%S")


def check_draft(text):
    if not isinstance(text, str) or not 2 <= len(text.strip()) <= 500:
        raise Problem("回复草稿需为 2–500 字。")
    blocked = sensitive_reply(text)
    if blocked:
        raise Problem(blocked)
    if not text.replace("\n", "").isprintable() or len(normalize(text).strip()) < 2:
        raise Problem("请移除不可见字符。")
    return text.strip()


class Workbench:
    def __init__(self, scope="demo", cloud_enabled=False):
        self.scope = scope
        self.cloud_enabled = cloud_enabled and scope == "demo"
        self.lock = threading.RLock()
        self.rows = {}
        self.tickets = {}
        self.batch_running = False
        self.epoch = secrets.token_hex(12)

    def reset(self):
        self.epoch = secrets.token_hex(12)
        self.rows.clear()
        self.tickets.clear()

    def ingest(self, lines):
        if self.scope != "local":
            raise Problem("请切换到匿名演练区导入。")
        if not isinstance(lines, list) or not 1 <= len(lines) <= 100:
            raise Problem("每次请导入 1–100 条评价。")
        if len(self.rows) + len(lines) > 200:
            raise Problem("演练区上限 200 条，请先导出报告并清空。")
        texts = []
        for i, line in enumerate(lines, 1):
            if not isinstance(line, str) or not 2 <= len(line.strip()) <= 600:
                raise Problem(f"第 {i} 条需为 2–600 字，整批尚未导入。")
            if not line.isprintable() or any(0xD800 <= ord(c) <= 0xDFFF for c in line):
                raise Problem(f"第 {i} 条含不可见字符，请检查文本格式。")
            text = redact(line.strip())
            if not text.replace("[隐私已隐藏]", "").strip(" ,，。!！"):
                raise Problem(f"第 {i} 条只含隐私信息，请改用匿名内容。")
            texts.append(text)
        for text in texts:
            self.add(text)

    def add(self, text, expected=None):
        started = time.perf_counter()
        category = classify(text)
        prefix = "SIM" if self.scope == "demo" else "TXT"
        rid = f"{prefix}-{len(self.rows) + 1:03}"
        row = {
            "id": rid, "text": text, "expected": expected, "initial": category,
            "category": category, "mode": "本地规则", "created": now(),
            "alert_ms": None, "alert_read": False,
            "version": 1, "confirmed_version": None, "sent": None,
            "quality": None, "cloud_class": None, "batch_class": None, "corrections": 0,
        }
        if category == "差评":
            row["alert_ms"] = round((time.perf_counter() - started) * 1000, 3)
        row["initial_alert_ms"] = row["alert_ms"]
        row["topic"], row["draft"] = draft_reply(text, category)
        row["initial_draft"] = row["draft"]
        row["initial_topic"] = row["topic"]
        self.rows[rid] = row

    def load(self):
        if self.scope != "demo":
            raise Problem("内置样例只在样例区加载。")
        if self.rows:
            raise Problem("本轮已载入样例，重新演示前请重置。", 409)
        samples = list(SAMPLES)
        random.Random(19).shuffle(samples)
        for expected, text in samples:
            self.add(redact(text), expected)

    def row(self, data):
        if data.get("epoch") != self.epoch:
            raise Problem("演练已重置，请刷新后重试。", 409)
        rid = data.get("id")
        row = self.rows.get(rid) if isinstance(rid, str) else None
        if not row:
            raise Problem("评价已清除，请刷新工作台。", 409)
        version = data.get("version")
        if type(version) is not int or version != row["version"]:
            raise Problem("版本已更新，请核对当前草稿。", 409)
        if row["sent"]:
            raise Problem("这条评价已生成回执，不能再次操作。", 409)
        return row

    def revoke(self, row):
        row["confirmed_version"] = None
        self.tickets.pop(row["id"], None)

    def revise(self, row, **changes):
        self.revoke(row)
        row.pop("suggestion", None)
        row.update(changes)
        row["version"] += 1
        row["quality"] = None

    def edit(self, row, text):
        text = check_draft(text)
        if text == row["draft"]:
            raise Problem("草稿没有变化。")
        self.revise(row, draft=text)

    def correct(self, row, category):
        if category not in LABELS or category == row["category"]:
            raise Problem("请选择与当前分类不同的类别。")
        topic, draft = draft_reply(row["text"], category)
        self.revise(row, category=category, topic=topic, draft=draft, mode="人工校正",
                    corrections=row["corrections"] + 1, alert_read=False,
                    alert_ms=0 if category == "差评" else None)

    def quality(self, row, value):
        if value not in ("合格", "需改进", None):
            raise Problem("请选择有效的审核结果。")
        if value != row["quality"]:
            self.revoke(row)
        row["quality"] = value

    def confirm(self, row):
        if row["confirmed_version"] is not None:
            raise Problem("此版本已确认。", 409)
        if row["quality"] == "需改进":
            raise Problem("请先解决草稿问题，再确认。")
        check_draft(row["draft"])
        row.pop("suggestion", None)
        row["confirmed_version"] = row["version"]
        self.tickets[row["id"]] = secrets.token_urlsafe(24)

    def send(self, row, ticket):
        expected = self.tickets.get(row["id"])
        if (not expected or not isinstance(ticket, str) or not ticket.isascii()
                or not secrets.compare_digest(ticket, expected)
                or row["confirmed_version"] != row["version"]):
            raise Problem("当前版本缺少有效店主确认，请重新审核。", 409)
        check_draft(row["draft"])
        self.tickets.pop(row["id"])
        row["alert_read"] = True
        row["sent"] = {"number": f"DEMO-{self.epoch[:8]}-{row['id']}",
                       "time": now(), "version": row["version"]}

    def restore(self, row):
        self.revise(row, category=row["initial"], topic=row["initial_topic"],
                    draft=row["initial_draft"], mode="本地规则",
                    alert_read=False, alert_ms=row["initial_alert_ms"])

    def stats(self):
        rows = list(self.rows.values())
        labeled = [r for r in rows if r["expected"]]
        matrix = {a: {p: 0 for p in LABELS} for a in LABELS}
        for row in labeled:
            matrix[row["expected"]][row["initial"]] += 1
        cloud = [r for r in labeled if r["cloud_class"]]
        return {
            "total": len(rows), "counts": {a: sum(r["category"] == a for r in rows) for a in LABELS},
            "unread": sum(r["category"] == "差评" and not r["alert_read"] for r in rows),
            "sent": sum(bool(r["sent"]) for r in rows),
            "confirmed": sum(r["confirmed_version"] is not None and not r["sent"] for r in rows),
            "quality_pass": sum(r["quality"] == "合格" for r in rows),
            "quality_fail": sum(r["quality"] == "需改进" for r in rows),
            "labeled": len(labeled), "correct": sum(r["expected"] == r["initial"] for r in labeled),
            "current_correct": sum(r["expected"] == r["category"] for r in labeled),
            "adjusted": sum(r["corrections"] > 0 for r in rows),
            "matrix": matrix,
            "negative_missed": sum(r["expected"] == "差评" and r["initial"] != "差评" for r in labeled),
            "false_alerts": sum(r["expected"] != "差评" and r["initial"] == "差评" for r in labeled),
            "alert_max_ms": max((r["initial_alert_ms"] for r in rows if r["initial_alert_ms"] is not None), default=None),
            "unique": len({row["initial_draft"] for row in rows}),
            "cloud_count": len(cloud), "cloud_correct": sum(r["cloud_class"] == r["expected"] for r in cloud),
            "batch_count": sum(bool(r["batch_class"]) for r in labeled),
            "batch_correct": sum(r["batch_class"] == r["expected"] for r in labeled),
        }

    def report(self):
        keys = ("id", "expected", "initial", "category", "corrections", "mode", "initial_alert_ms",
                "version", "quality", "confirmed_version", "sent", "cloud_class", "topic")
        if self.scope == "demo":
            keys += ("text", "initial_draft", "batch_class")
        description = ("内置评价以首次预测对比预标答案。人工校正与云端复核另记。" if self.scope == "demo"
                       else "输入无预标答案，仅统计当前分布、审核与校正，不计算分类准确率。")
        return {"范围": "内置模拟评价" if self.scope == "demo" else "匿名演练 · 仅统计与状态",
                "口径": description + "耗时仅计服务端首次提醒，单位毫秒。",
                "统计": self.stats(), "明细": [{k: row[k] for k in keys} for row in self.rows.values()]}

    def sample_csv(self):
        if self.scope != "demo" or not self.rows:
            raise Problem("请先载入内置样例。")
        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(["模拟编号", "仅供测试的合成评价", "预标分类", "首次规则分类", "命中", "触发差评提醒", "事由", "初始草稿"])
        for i, row in enumerate(self.rows.values(), 1):
            writer.writerow([f"SIM-{i:03}", row["text"], row["expected"], row["initial"],
                             "是" if row["initial"] == row["expected"] else "否",
                             "是" if row["initial_alert_ms"] is not None else "否",
                             row["initial_topic"], row["initial_draft"]])
        return output.getvalue().encode("utf-8-sig")
