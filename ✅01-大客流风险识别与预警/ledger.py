"""On-device review ledger. Only explicit human actions change the state."""

import sqlite3
import json
import csv
from io import StringIO
from contextlib import contextmanager
from datetime import datetime, timedelta, date

STATES = ("待复核", "已确认", "误报", "已处置")
TRANSITIONS = {"待复核": ("已确认", "误报"), "已确认": ("误报", "已处置"), "误报": (), "已处置": ()}
TEAMS = ("甲班", "乙班", "丙班")
DEMO = [
    "西口客流超过预设人数，请核对范围。",
    "步行区出现骑行线索，请复看通行方向。",
    "发现疑似倒地姿态，需核对前后图片。",
    "近距离互动姿态待复核。",
    "广场人数短时增加，需排除排队区域。",
    "长条物件外观待辨别，需核对局部。",
    "红色旅行箱出现相似候选，请核对时间顺序。",
    "手动时段内有大件包裹线索。",
    "描述检索候选，请比对物件特征。",
]


def now():
    return datetime.now().isoformat(timespec="seconds")


class Conflict(Exception):
    pass


class Ledger:
    def __init__(self, path):
        self.path = path
        with self.db() as con:
            con.executescript("""
            CREATE TABLE IF NOT EXISTS event (
             id INTEGER PRIMARY KEY, source TEXT UNIQUE, task TEXT NOT NULL, camera TEXT NOT NULL,
             stamp TEXT NOT NULL, created TEXT NOT NULL, origin TEXT NOT NULL, note TEXT NOT NULL,
             meta TEXT NOT NULL, status TEXT NOT NULL, version INTEGER NOT NULL);
            CREATE INDEX IF NOT EXISTS created_idx ON event(created);
            CREATE TABLE IF NOT EXISTS journal (
             seq INTEGER PRIMARY KEY, event INTEGER NOT NULL REFERENCES event(id), at TEXT NOT NULL,
             actor TEXT NOT NULL, action TEXT NOT NULL, reason TEXT NOT NULL);
            CREATE TRIGGER IF NOT EXISTS keep_history BEFORE DELETE ON journal
                BEGIN SELECT RAISE(ABORT,'immutable'); END;
            CREATE TRIGGER IF NOT EXISTS no_edit BEFORE UPDATE ON journal
                BEGIN SELECT RAISE(ABORT,'immutable'); END;
            CREATE TABLE IF NOT EXISTS picture (
             event INTEGER NOT NULL REFERENCES event(id), slot INTEGER NOT NULL, stamp TEXT NOT NULL,
             jpeg BLOB NOT NULL, PRIMARY KEY(event,slot));
            """)
            con.execute("BEGIN IMMEDIATE")
            if not con.execute("SELECT id FROM event LIMIT 1").fetchone():
                for i in range(9, 0, -1):
                    dt = max(
                        datetime.now() - timedelta(minutes=i * 7 - 7),
                        datetime.combine(date.today(), datetime.min.time()),
                    )
                    at = dt.isoformat(timespec="seconds")
                    self._insert(
                        con,
                        f"demo{i}",
                        f"{i:02}",
                        "C" + str([1, 2, 4, 3, 1, 4, 3, 2, 1][i - 1]),
                        at,
                        at,
                        "模拟值班",
                        DEMO[i - 1],
                        {},
                        [],
                    )

    @contextmanager
    def db(self):
        con = sqlite3.connect(self.path, timeout=5)
        con.row_factory = sqlite3.Row
        try:
            con.execute("PRAGMA foreign_keys=ON")
            con.execute("PRAGMA secure_delete=ON")
            with con:
                yield con
        finally:
            con.close()

    def _insert(self, con, source, task, camera, stamp, at, origin, note, meta, pictures):
        cur = con.execute(
            "INSERT OR IGNORE INTO event VALUES(NULL,?,?,?,?,?,?,?,?,?,1)",
            (
                source,
                task,
                camera,
                stamp,
                at,
                origin,
                note,
                json.dumps(meta, ensure_ascii=False),
                STATES[0],
            ),
        )
        if not cur.rowcount:
            return con.execute("SELECT id FROM event WHERE source=?", (source,)).fetchone()[0]
        eid = cur.lastrowid
        con.execute(
            "INSERT INTO journal VALUES(NULL,?,?,?,?,?)", (eid, at, "本机", "登记", origin + " · " + note)
        )
        con.executemany("INSERT INTO picture VALUES(?,?,?,?)", [(eid, *p) for p in pictures])
        return eid

    def add(self, source, task, camera, stamp, origin, note, meta, pictures):
        with self.db() as con:
            return self._insert(con, source, task, camera, stamp, now(), origin, note, meta, pictures)

    def change(self, eid, version, actor, action, reason):
        if (
            actor not in TEAMS
            or not isinstance(reason, str)
            or not 2 <= len(reason.strip()) <= 120
            or any(ord(c) < 32 for c in reason)
        ):
            raise ValueError("请选择班次，填写 2 至 120 字的单行复核记录，不要包含个人信息")
        with self.db() as con:
            con.execute("BEGIN IMMEDIATE")
            row = con.execute("SELECT status,version FROM event WHERE id=?", (eid,)).fetchone()
            if not row or row["version"] != version:
                raise Conflict("记录已变化，请刷新后核对最新状态")
            if action == "清除图片":
                if not con.execute("DELETE FROM picture WHERE event=?", (eid,)).rowcount:
                    raise ValueError("没有可清除的留存图片")
                status = row["status"]
            elif action in TRANSITIONS[row["status"]]:
                status = action
            else:
                raise ValueError("当前状态无法执行这一操作")
            con.execute("UPDATE event SET status=?,version=version+1 WHERE id=?", (status, eid))
            con.execute(
                "INSERT INTO journal VALUES(NULL,?,?,?,?,?)", (eid, now(), actor, action, reason.strip())
            )

    def picture(self, eid, slot):
        with self.db() as con:
            row = con.execute("SELECT jpeg FROM picture WHERE event=? AND slot=?", (eid, slot)).fetchone()
            if row:
                return row[0]
            raise ValueError("图片不存在或已清除")

    def registered_day(self, eid):
        with self.db() as con:
            return con.execute("SELECT substr(created,1,10) FROM event WHERE id=?", (eid,)).fetchone()[0]

    def day(self, day):
        day = date.fromisoformat(day).isoformat()
        with self.db() as con:
            con.execute("BEGIN")
            dates = [
                r[0]
                for r in con.execute("SELECT DISTINCT substr(created,1,10) d FROM event ORDER BY d DESC")
            ]
            rows = []
            for r in con.execute(
                "SELECT * FROM event WHERE created BETWEEN ? AND ? ORDER BY created DESC,id DESC",
                (day, day + "T23:59:59"),
            ):
                row = dict(r)
                del row["source"]
                row["meta"] = json.loads(row["meta"])
                row["history"] = [
                    dict(h)
                    for h in con.execute("SELECT * FROM journal WHERE event=? ORDER BY seq", (r["id"],))
                ]
                row["photos"] = [
                    dict(h)
                    for h in con.execute(
                        "SELECT slot,stamp FROM picture WHERE event=? ORDER BY slot", (r["id"],)
                    )
                ]
                rows.append(row)
        return dict(
            day=day,
            days=dates,
            rows=rows,
            counts={s: sum(e["status"] == s for e in rows) for s in STATES},
            at=now(),
        )

    def csv(self, day):
        result = self.day(day)
        out = StringIO(newline="")
        writer = csv.writer(out)
        writer.writerow(["登记日", *STATES, "合计", "生成时间"])
        writer.writerow([day, *result["counts"].values(), len(result["rows"]), result["at"]])
        writer.writerow(
            ["编号", "来源", "题号", "点位", "样本时间", "当前状态", "记录时间", "班次", "操作", "说明"]
        )
        for row in result["rows"]:
            for h in row["history"]:
                reason = h["reason"]
                if reason.lstrip().startswith(("=", "+", "-", "@")):
                    reason = "'" + reason
                writer.writerow(
                    [
                        row["id"],
                        row["origin"],
                        row["task"],
                        row["camera"],
                        row["stamp"],
                        row["status"],
                        h["at"],
                        h["actor"],
                        h["action"],
                        reason,
                    ]
                )
        return out.getvalue().encode("utf-8-sig")
