"""本机演练区或单商户工作台。调用者负责串行化写入。"""
import csv
import io
import random
import secrets
import threading
import time
from datetime import datetime, timezone

from engine import LABELS, classify, draft_reply, needs_verification, normalize, redact, sensitive_reply

TENANT_LIMIT = 500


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
        self.next_id = 1
        self.tickets = {}
        self.batch_running = False
        self.epoch = secrets.token_hex(12)

    def reset(self):
        self.epoch = secrets.token_hex(12)
        self.rows.clear()
        self.next_id = 1
        self.tickets.clear()

    def ingest(self, lines):
        if self.scope not in ("local", "tenant"):
            raise Problem("请切换到匿名演练区导入。")
        if not isinstance(lines, list) or not 1 <= len(lines) <= 100:
            raise Problem("每次请导入 1–100 条评价。")
        known = {row["text"]: row for row in self.rows.values() if not row.get("handled") and not row.get("sent")}
        texts = {}
        for i, line in enumerate(lines, 1):
            if not isinstance(line, str) or not 2 <= len(line.strip()) <= 600 or len(line) > 600:
                raise Problem(f"第 {i} 条需为 2–600 字，整批尚未导入。")
            if not line.isprintable() or any(0xD800 <= ord(c) <= 0xDFFF for c in line):
                raise Problem(f"第 {i} 条含不可见字符，请检查文本格式。")
            flagged = needs_verification(line)
            text = redact(line.strip())
            if len(text) > 600:
                raise Problem(f"第 {i} 条规范化后超过 600 字，请缩短后再导入。")
            if not text.replace("[隐私已隐藏]", "").strip(" ,，。!！"):
                raise Problem(f"第 {i} 条只含隐私信息，请改用匿名内容。")
            # 脱敏可能一并遮住风险词。只保留信号，相同匿名正文取并集。
            texts[text] = flagged or needs_verification(text) or texts.get(text, False)
        additions, upgrades = [], []
        for text, flagged in texts.items():
            row = known.get(text)
            if not row:
                additions.append((text, flagged))
            elif flagged and not row["risk"]:
                upgrades.append(row.copy())
        if len(self.rows) + len(additions) > (TENANT_LIMIT if self.scope == "tenant" else 200):
            if self.scope == "tenant":
                raise Problem(f"工作台上限 {TENANT_LIMIT} 条。请先导出报告，移除已登记记录。整批尚未导入。")
            raise Problem("演练区上限 200 条，请先导出报告并清空。")
        for row in upgrades:
            self.flag_for_review(row)
            self.rows[row["id"]] = row
        for text, flagged in additions:
            self.add(text, flagged=flagged)
        return {"imported": len(additions), "skipped": len(lines) - len(additions) - len(upgrades),
                "upgraded": [row["id"] for row in upgrades]}

    def flag_for_review(self, row):
        row["risk"] = True
        # Preserve manually written text but invalidate previous approval.
        self.revise(row, topic="餐品情况待核实", alert_read=False)

    def add(self, text, expected=None, *, flagged=False):
        started = time.perf_counter()
        category = classify(text)
        prefix = "SIM" if self.scope == "demo" else "TXT"
        rid = f"{prefix}-{self.next_id:03}"
        self.next_id += 1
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
        row["topic"] = draft_reply(text, category)[0]
        row.update(risk=flagged or needs_verification(text), verified=False)
        if row["risk"] and self.scope != "demo":
            row["topic"] = "餐品情况待核实"
        row["draft"] = ""
        row["initial_draft"] = ""
        row["initial_topic"] = row["topic"]
        if self.scope == "tenant":
            for key in ("expected", "cloud_class", "batch_class", "sent"):
                del row[key]
            row.update(draft_version=1, handled=False, created=datetime.now(timezone.utc).isoformat(timespec="seconds"))
        self.rows[rid] = row

    @staticmethod
    def review_topic(row, category):
        return "餐品情况待核实" if row["risk"] else draft_reply(row["text"], category)[0]

    def accept_model(self, row, category, draft):
        draft = check_draft(draft)
        topic = self.review_topic(row, category)
        if not row["initial_draft"]:
            row.update(initial_draft=draft, model_initial_category=category, model_initial_topic=topic)
        self.revise(row, mode="云端推理", model_generated=True, category=category,
                    topic=topic, draft=draft, alert_read=False,
                    alert_ms=0 if category == "差评" else None)

    def load(self):
        if self.scope != "demo":
            raise Problem("内置样例只在样例区加载。")
        if self.rows:
            raise Problem("本轮已载入样例，重新演示前请重置。", 409)
        from samples import SAMPLES
        samples = list(SAMPLES)
        random.Random(19).shuffle(samples)
        for expected, text in samples:
            self.add(redact(text), expected)

    def row(self, data, *, allow_handled=False):
        if data.get("epoch") != self.epoch:
            raise Problem("工作台已变更，请刷新后重试。", 409)
        rid = data.get("id")
        row = self.rows.get(rid) if isinstance(rid, str) else None
        if not row:
            raise Problem("评价已清除，请刷新工作台。", 409)
        version = data.get("version")
        if type(version) is not int or version != row["version"]:
            raise Problem("版本已更新，请核对当前草稿。", 409)
        if row.get("sent"):
            raise Problem("这条评价已生成回执，不能再次操作。", 409)
        if row.get("handled") and not allow_handled:
            raise Problem("该评价已登记处理，不能重复操作。", 409)
        return row

    def revoke(self, row):
        row["confirmed_version"] = None
        self.tickets.pop(row["id"], None)

    def revise(self, row, **changes):
        self.revoke(row)
        row.pop("suggestion", None)
        row.update(changes)
        row["version"] += 1
        if self.scope == "tenant":
            row["draft_version"] += 1
        row["quality"] = None
        row["verified"] = False

    def edit(self, row, text):
        text = check_draft(text)
        if self.scope == "demo" and not row.get("model_generated"):
            raise Problem("请先生成模型回复，再编辑草稿。", 409)
        if text == row["draft"]:
            raise Problem("草稿没有变化。")
        self.revise(row, draft=text)

    def correct(self, row, category):
        if category not in LABELS or category == row["category"]:
            raise Problem("请选择与当前分类不同的类别。")
        topic = self.review_topic(row, category)
        self.revise(row, category=category, topic=topic, mode="人工校正",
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
        if row["risk"] and not row["verified"]:
            raise Problem("这条评价涉及餐品风险，请先人工核实。")
        check_draft(row["draft"])
        row.pop("suggestion", None)
        row["confirmed_version"] = row["version"]
        if self.scope == "tenant":
            row["alert_read"] = True
        else:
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
        if self.scope == "demo" and row.get("model_generated") and row["initial_draft"]:
            category = row["model_initial_category"]
            return self.revise(row, category=category, topic=row["model_initial_topic"],
                               draft=row["initial_draft"], mode="云端推理", alert_read=False,
                               alert_ms=0 if category == "差评" else None)
        if self.scope == "demo":
            row.pop("model_generated", None)
        self.revise(row, category=row["initial"], topic=self.review_topic(row, row["initial"]),
                    draft="", mode="本地规则", alert_read=False, alert_ms=row["initial_alert_ms"])

    def stats(self):
        rows = list(self.rows.values())
        counts = {
            "total": len(rows), "counts": {a: sum(r["category"] == a for r in rows) for a in LABELS},
            "unread": sum(r["category"] == "差评" and not r["alert_read"] for r in rows),
            "confirmed": sum(r["confirmed_version"] is not None and not r.get("sent") for r in rows),
            "quality_pass": sum(r["quality"] == "合格" for r in rows),
            "quality_fail": sum(r["quality"] == "需改进" for r in rows),
            "unverified": sum(r["risk"] and not r["verified"] for r in rows),
            "adjusted": sum(r["corrections"] > 0 for r in rows),
            "alert_max_ms": max((r["initial_alert_ms"] for r in rows if r["initial_alert_ms"] is not None), default=None),
            "unique": len({row["initial_draft"] for row in rows if row["initial_draft"]}),
        }
        if self.scope == "tenant":
            counts["handled"] = sum(r["handled"] for r in rows)
            return counts
        labeled = [r for r in rows if r["expected"]]
        matrix = {a: {p: 0 for p in LABELS} for a in LABELS}
        for row in labeled:
            matrix[row["expected"]][row["initial"]] += 1
        cloud = [r for r in labeled if r["cloud_class"]]
        return {
            **counts, "sent": sum(bool(r["sent"]) for r in rows),
            "labeled": len(labeled), "correct": sum(r["expected"] == r["initial"] for r in labeled),
            "current_correct": sum(r["expected"] == r["category"] for r in labeled),
            "matrix": matrix,
            "negative_missed": sum(r["expected"] == "差评" and r["initial"] != "差评" for r in labeled),
            "false_alerts": sum(r["expected"] != "差评" and r["initial"] == "差评" for r in labeled),
            "cloud_count": len(cloud), "cloud_correct": sum(r["cloud_class"] == r["expected"] for r in cloud),
            **({"model_draft_count": sum(bool(r["initial_draft"]) for r in labeled)} if self.scope == "demo" else {}),
            "batch_count": sum(bool(r["batch_class"]) for r in labeled),
            "batch_correct": sum(r["batch_class"] == r["expected"] for r in labeled),
        }

    def report(self):
        if self.scope == "tenant":
            keys = ("id", "initial", "category", "corrections", "version", "draft_version",
                    "quality", "confirmed_version", "alert_read", "risk", "verified", "handled")
            return {"范围": "商户工作台 · 仅统计与状态", "口径": "版本为记录版本，草稿版本单列。首次提醒耗时单位为毫秒。",
                    "统计": self.stats(), "明细": [{k: row[k] for k in keys} for row in self.rows.values()]}
        keys = ("id", "expected", "initial", "category", "corrections", "mode", "initial_alert_ms",
                "version", "quality", "confirmed_version", "sent", "cloud_class", "topic")
        if self.scope == "demo":
            keys += ("text", "initial_draft", "batch_class")
        description = ("内置评价的规则分类用于对比预标答案。模型原稿为空即表示尚未生成；人工改稿不纳入报表。" if self.scope == "demo"
                       else "输入无预标答案，仅统计当前分布、审核与校正，不计算分类准确率。")
        return {"范围": "内置模拟评价" if self.scope == "demo" else "匿名演练 · 仅统计与状态",
                "口径": description + "耗时仅计服务端首次提醒，单位毫秒。",
                "统计": self.stats(), "明细": [{k: row[k] for k in keys} for row in self.rows.values()]}

    def sample_csv(self):
        if self.scope != "demo" or not self.rows:
            raise Problem("请先载入内置样例。")
        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(["模拟编号", "仅供测试的合成评价", "预标分类", "首次规则分类", "命中", "触发差评提醒", "事由", "模型初稿状态", "模型初稿"])
        for i, row in enumerate(self.rows.values(), 1):
            writer.writerow([f"SIM-{i:03}", row["text"], row["expected"], row["initial"],
                             "是" if row["initial"] == row["expected"] else "否",
                             "是" if row["initial_alert_ms"] is not None else "否",
                             row["initial_topic"], "已生成" if row["initial_draft"] else "未生成", row["initial_draft"]])
        return output.getvalue().encode("utf-8-sig")
