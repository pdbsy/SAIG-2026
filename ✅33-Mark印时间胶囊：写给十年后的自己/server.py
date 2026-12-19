"""SAIG #33 browser demo, with separate local and cloud image routes."""
import argparse
import base64
import binascii
from contextlib import closing, contextmanager
from datetime import datetime, timedelta, timezone
import hashlib
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import sqlite3
import threading
import time
from urllib.parse import parse_qs, urlsplit
from cloud_guide import CloudError, CloudGuide, QUESTIONS, FOLLOW_UPS, SAMPLE_ANSWERS, MAX_ANSWER
from cloud_image import CloudImage
import local_image
import local_letter
from local_voice import LocalVoiceError, MAX_AUDIO, ready as local_asr_ready, transcribe as local_transcribe, voice_source, warm as local_voice_warm

STATIC = Path(__file__).resolve().parent / "static"
ID = re.compile(r"[0-9a-f]{32}")
CST = timezone(timedelta(hours=8))
MAX_BODY = 72_000
MAX_CAPSULE_BODY = 1_200_000
MAX_CAPSULE_CIPHER = 800_000
ASSETS = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/af-crayon-hand.woff2": ("af-crayon-hand.woff2", "font/woff2"), "/af-frame.svg": ("af-frame.svg", "image/svg+xml"), "/af-rule.svg": ("af-rule.svg", "image/svg+xml"),
          "/appearance.js": ("appearance.js", "text/javascript"), "/appearance.css": ("appearance.css", "text/css"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/local_recorder.js": ("local_recorder.js", "text/javascript; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
}
ASSETS.update({f"/audio/question-{number}.wav": (f"audio/question-{number}.wav", "audio/wav")
               for number in range(1, len(QUESTIONS) + len(FOLLOW_UPS) + 1)})
CLOUD_PREVIEW = {
    "mode": "preview",
    "source": "固定虚构示例 · 本地预览，未请求云端",
    "questions": [
        "最近哪一刻，你想让十年后的自己记住？",
        "十年后，还希望保留什么习惯？",
        "有什么不想被写成目标？",
    ],
    "image_prompt": "落日下的单车与蜿蜒小路，温暖纸质明信片，无人物、无文字。",
    "chat_endpoint": "/chat/completions",
    "image_endpoint": "/images/generations",
    "chat_model": "qwen3.8-flash",
    "image_model": "qwen-image-3.0-pro",
}


def decode(value, length=None):
    if not isinstance(value, str):
        raise ValueError("密封格式有误")
    try:
        data = base64.b64decode(value, validate=True)
    except (ValueError, binascii.Error) as exc:
        raise ValueError("密封格式有误") from exc
    if length is not None and len(data) != length:
        raise ValueError("密封格式有误")
    return data


def now_ms():
    return time.time_ns() // 1_000_000


def anniversary(saved_at):
    """Ten calendar years, same instant of day in China. Clamp leap day to Feb 28."""
    stamp = datetime.fromtimestamp(saved_at // 1000, CST)
    try:
        future = stamp.replace(year=stamp.year + 10)
    except ValueError:
        future = stamp.replace(year=stamp.year + 10, day=28)
    return int(future.timestamp()) * 1000 + saved_at % 1000


def receipt(key, saved_at, opens_at, now):
    return {"id": key, "savedAt": saved_at, "opensAt": opens_at,
            "ready": opens_at is not None and now >= opens_at}


def verifier(value):
    return hashlib.sha256(decode(value, 32)).digest()


class CapsuleServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address, db, cloud=None, image=None, public_origin=""):
        self.db = str(db)
        self.cloud = cloud if cloud is not None else CloudGuide.from_environment()
        self.image = image if image is not None else CloudImage.from_environment()
        self.public_origin = public_origin
        self.initialize_db()
        super().__init__(address, Handler)

    def initialize_db(self):
        self.lookup_times = {}
        self.lookup_lock = threading.Lock()
        with self.connect() as conn:
            conn.execute("""CREATE TABLE IF NOT EXISTS capsules (
                id TEXT PRIMARY KEY, owner TEXT NOT NULL, salt TEXT NOT NULL,
                iv TEXT NOT NULL, ciphertext TEXT NOT NULL
            )""")
            conn.execute("CREATE TABLE IF NOT EXISTS device_capsules (id TEXT PRIMARY KEY REFERENCES capsules(id))")
            # Legacy envelopes stay separate. Never invent an earlier sealing date.
            conn.execute("""CREATE TABLE IF NOT EXISTS capsule_receipts (
                id TEXT PRIMARY KEY REFERENCES capsules(id), saved_at INTEGER NOT NULL
            )""")
            conn.execute("""CREATE TABLE IF NOT EXISTS timed_letters (
                id TEXT PRIMARY KEY, lookup_hash BLOB NOT NULL, card_hash BLOB NOT NULL,
                saved_at INTEGER NOT NULL, opens_at INTEGER NOT NULL CHECK (opens_at > saved_at),
                iv TEXT NOT NULL, ciphertext TEXT NOT NULL
            )""")
            if "account" not in {row[1] for row in conn.execute("PRAGMA table_info(timed_letters)")}:
                conn.execute("ALTER TABLE timed_letters ADD COLUMN account TEXT NOT NULL DEFAULT ''")
            conn.execute("CREATE INDEX IF NOT EXISTS by_saved ON timed_letters(saved_at)")
            conn.execute("CREATE INDEX IF NOT EXISTS by_lookup ON timed_letters(lookup_hash, saved_at)")

    @contextmanager
    def connect(self):
        with closing(sqlite3.connect(self.db)) as conn, conn:
            yield conn


class Handler(BaseHTTPRequestHandler):
    actor = ""
    def log_message(self, *args):
        # Avoid logging URLs, request headers and user content.
        return

    def headers_for(self, status, content_type, size):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(size))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Pragma", "no-cache")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'")
        self.end_headers()

    def reply(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.headers_for(status, "application/json; charset=utf-8", len(body))
        self.wfile.write(body)

    def fail(self, status, message):
        self.reply(status, {"error": message})

    def local_host(self):
        port = self.server.server_address[1]
        return self.headers.get("Host") in {f"127.0.0.1:{port}", f"localhost:{port}"}

    def public_host(self):
        origin = getattr(self.server, "public_origin", "")
        return bool(origin and self.headers.get("Host") == urlsplit(origin).netloc)

    def archive(self):
        if not self.local_host() or any(h in self.headers for h in ("Forwarded", "X-Forwarded-For", "X-Forwarded-Host")):
            return self.fail(403, "后台仅在本机开放")
        return self.archive_page()

    def archive_page(self):
        try:
            query = parse_qs(urlsplit(self.path).query, strict_parsing=True, max_num_fields=3)
            number = query.get("number", [""])[0].lower()
            state = query.get("state", ["all"])[0]
            page = query.get("page", ["1"])[0]
            if (set(query) - {"state","number","page"} or any(len(v)!=1 for v in query.values())
                    or not re.fullmatch("[0-9a-f]{0,8}", number)
                    or state not in ("all","ready","sealed") or not re.fullmatch("[1-9][0-9]{0,6}", page)):
                raise ValueError
        except ValueError:
            return self.fail(400, "请核对编号、状态和页码")
        now = now_ms()
        where, args = ["id >= ?", "id < ?"], [number, number + "g"]
        if state != "all":
            where.append("opens_at <= ?" if state=="ready" else "opens_at > ?")
            args.append(now)
        condition = " AND ".join(where)
        with self.server.connect() as conn:
            conn.execute("BEGIN")
            total, ready = conn.execute("SELECT count(*), count(*) FILTER (WHERE opens_at<=?) FROM timed_letters", (now,)).fetchone()
            count = conn.execute("SELECT count(*) FROM timed_letters WHERE "+condition, args).fetchone()[0]
            pages = max(1, (count+24)//25)
            current = min(int(page), pages)
            rows = conn.execute("""
                SELECT substr(id,1,8), saved_at, opens_at FROM timed_letters WHERE """ + condition +
                " ORDER BY saved_at DESC, rowid DESC LIMIT 25 OFFSET ?", (*args, (current-1)*25)).fetchall()
            old = conn.execute("SELECT count(*) FROM capsules").fetchone()[0]
        return self.reply(200, {"now": now, "legacy": old, "total": total, "readyCount": ready,
                                "matches": count, "page": current, "pages": pages, "letters": [
            {"number": key.upper(), "savedAt": saved, "opensAt": opens, "ready": now >= opens}
            for key, saved, opens in rows]})

    def read_object(self, limit=MAX_BODY):
        if self.headers.get("Content-Type", "").split(";", 1)[0].strip() != "application/json":
            raise ValueError("请求格式应为 JSON")
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError as exc:
            raise ValueError("请求长度无效") from exc
        if not 0 < length <= limit:
            raise ValueError("请求长度无效")
        try:
            data = json.loads(self.rfile.read(length))
        except (ValueError, UnicodeDecodeError) as exc:
            raise ValueError("无法读取请求") from exc
        if not isinstance(data, dict):
            raise ValueError("请求格式有误")
        return data

    def do_GET(self):
        if not (self.local_host() or self.public_host()):
            return self.fail(403, "只允许本机访问")
        path = urlsplit(self.path).path
        asset = ASSETS.get(path)
        if path == "/archive" and not self.local_host():
            return self.fail(403, "后台仅在本机开放")
        if path in ("/archive", "/retrieve") or (path.startswith("/c/") and ID.fullmatch(path[3:])):
            asset = ASSETS["/"]
        if asset:
            name, content_type = asset
            body = (STATIC / name).read_bytes()
            self.headers_for(200, content_type, len(body))
            self.wfile.write(body)
            return
        if path == "/api/archive":
            try:
                return self.archive()
            except sqlite3.Error:
                return self.fail(503, "暂时无法读取存档")
        if path == "/api/letter-config" and self.public_host():
            return self.reply(200, {"questions": QUESTIONS, "followUps": FOLLOW_UPS, "sample": SAMPLE_ANSWERS,
                                    "maxAnswer": MAX_ANSWER, "cloud": {"available": False},
                                    "image": {"available": False}, "localImage": {"preferred": False}, "localLetter": {"available": False}})
        if path == "/api/cloud-status":
            if self.public_host():
                return self.fail(403, "该服务只在本机开放")
            return self.reply(200, self.server.cloud.status())
        if path == "/api/letter-config":
            return self.reply(200, {"questions": QUESTIONS, "followUps": FOLLOW_UPS, "sample": SAMPLE_ANSWERS,
                                    "maxAnswer": MAX_ANSWER, "cloud": self.server.cloud.letter_status(),
                                    "image": self.server.image.status(),
                                    "localImage": local_image.status(), "localLetter": local_letter.status(),
                                    "localVoice": {"asr": local_asr_ready(), "tts": voice_source()}})
        return self.fail(404, "找不到页面")

    def do_POST(self):
        if not (self.local_host() or self.public_host()):
            return self.fail(403, "只允许本机访问")
        expected_origin = self.server.public_origin if self.public_host() else "http://" + self.headers["Host"]
        if self.headers.get("Origin") != expected_origin:
            return self.fail(403, "请从本机演示页面操作")
        path = urlsplit(self.path).path
        try:
            if self.public_host() and path not in ("/api/capsules", "/api/capsules/lookup", "/api/capsules/status", "/api/capsules/open"):
                return self.fail(403, "该服务只在本机开放")
            if path == "/api/local-transcribe":
                if self.headers.get("Content-Type", "").split(";", 1)[0] != "audio/wav":
                    return self.fail(400, "需要 WAV 录音。")
                length = int(self.headers.get("Content-Length", "0"))
                if not 44 <= length <= MAX_AUDIO:
                    return self.fail(400, "录音大小无效。")
                return self.reply(200, local_transcribe(self.rfile.read(length)))
            data = self.read_object(MAX_CAPSULE_BODY if path == "/api/capsules" else MAX_BODY)
            if path == "/api/local-voice/warm":
                if data:
                    return self.fail(400, "准备模型无需上传任何内容。")
                return self.reply(200, local_voice_warm())
            if path == "/api/local-image/warm":
                if data:
                    return self.fail(400, "准备模型无需上传任何内容。")
                return self.reply(200, local_image.warm())
            if path == "/api/local-image":
                if set(data) != {"letter"}:
                    raise ValueError("只接受当前回答或信稿。")
                return self.reply(200, local_image.generate(data["letter"]))
            if path in ("/api/capsules/lookup", "/api/capsules/status", "/api/capsules/open"):
                return self.retrieve(path.rsplit("/", 1)[1], data)
            if path == "/api/cloud-preview":
                if data != {"sample": "fictional"}:
                    raise ValueError("仅接受固定虚构示例，无需提交聊天内容")
                return self.reply(200, CLOUD_PREVIEW)
            if path == "/api/cloud-guide":
                if set(data) != {"sample", "confirm"} or data["sample"] != "fictional" or data["confirm"] is not True:
                    raise ValueError("仅接受固定虚构示例和主动确认")
                return self.reply(200, self.server.cloud.generate())
            if path == "/api/local-letter":
                if set(data) != {"answers"}:
                    raise ValueError("只接受问答列表，本机模型不向云端提交信件。")
                return self.reply(200, local_letter.generate(data["answers"]))
            if path == "/api/generate-letter":
                if data != {"sample": "fictional", "confirm": True} or data["confirm"] is not True:
                    raise ValueError("云端仅接受服务器内置虚构样例；自填信件使用本机模型。")
                return self.reply(200, self.server.cloud.generate_letter(list(SAMPLE_ANSWERS)))
            if path == "/api/generate-image":
                if data != {"sample": "fictional", "confirm": True} or data["confirm"] is not True:
                    raise ValueError("云端仅接受服务器内置虚构样例；自填信件使用本机模型。")
                if not self.server.image.status()["available"]:
                    raise CloudError(503, "图片模型尚未配置。")
                description = self.server.cloud.describe_illustration("\n".join(SAMPLE_ANSWERS))
                image = self.server.image.generate(description)
                return self.reply(200, {**image, "description": description})
            if path == "/api/capsules":
                return self.save(data)
        except CloudError as exc:
            return self.fail(exc.status, str(exc))
        except (LocalVoiceError, local_image.LocalImageError, local_letter.LocalLetterError) as exc:
            return self.fail(exc.status, str(exc))
        except ValueError as exc:
            return self.fail(400, str(exc))
        except sqlite3.Error:
            return self.fail(503, "本地保存暂时不可用，请重试")
        return self.fail(404, "找不到接口")

    def save(self, data):
        if set(data) != {"id", "lookup", "proof", "iv", "ciphertext", "confirmed"} or data["confirmed"] is not True:
            raise ValueError("请确认密封，封存时间由后台记录。")
        key = data["id"]
        if not isinstance(key, str) or not ID.fullmatch(key):
            raise ValueError("信件编号无效")
        decode(data["iv"], 12)
        if not 17 <= len(decode(data["ciphertext"])) <= MAX_CAPSULE_CIPHER:
            raise ValueError("密文长度无效")
        fields = (verifier(data["lookup"]), verifier(data["proof"]), data["iv"], data["ciphertext"])
        with self.server.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            existing = conn.execute("""SELECT lookup_hash, card_hash, iv, ciphertext, saved_at, opens_at
                                       FROM timed_letters WHERE id=? AND account=?""", (key,self.actor)).fetchone()
            if existing:
                if existing[:4] != fields:
                    return self.fail(409, "此信件编号已使用")
                saved, opens = existing[4:]
            else:
                if conn.execute("SELECT 1 FROM timed_letters WHERE id=?", (key,)).fetchone():
                    return self.fail(409, "此信件编号已使用")
                saved = now_ms()
                opens = anniversary(saved)
                conn.execute("""INSERT INTO timed_letters(id,lookup_hash,card_hash,iv,ciphertext,saved_at,opens_at,account)
                                VALUES (?,?,?,?,?,?,?,?)""", (key, *fields, saved, opens, self.actor))
        now = now_ms()
        self.reply(200 if existing else 201, {**receipt(key, saved, opens, now), "now": now,
                                            "publicOrigin": getattr(self.server, "public_origin", "")})

    def retrieve(self, action, data):
        # A single-station limit. Public deployments also need per-client limits on the HTTPS proxy.
        with self.server.lookup_lock:
            attempts = self.server.lookup_times.setdefault(self.actor, deque())
            clock = time.monotonic()
            while attempts and attempts[0] <= clock - 60:
                attempts.popleft()
            if len(attempts) >= 40:
                return self.fail(429, "查询过于频繁，请一分钟后再试。")
            attempts.append(clock)
        with self.server.connect() as conn:
            if action == "lookup":
                if set(data) != {"lookup"}:
                    raise ValueError("请使用姓名和生日查询。")
                rows = conn.execute("""SELECT id,saved_at,opens_at FROM timed_letters WHERE lookup_hash=? AND account=?
                                      ORDER BY saved_at DESC, rowid DESC""", (verifier(data["lookup"]),self.actor)).fetchall()
                now = now_ms()
                return self.reply(200, {"now": now, "letters": [receipt(*row, now) for row in rows]})

            key = data.get("id")
            if not isinstance(key, str) or not ID.fullmatch(key):
                raise ValueError("取信链接无效")
            legacy = set(data) == {"id", "legacy"} and data["legacy"] is True and self.local_host()
            if legacy:
                row = conn.execute("""SELECT r.saved_at FROM capsules c LEFT JOIN capsule_receipts r ON c.id=r.id
                                      WHERE c.id=?""", (key,)).fetchone()
                if row:
                    saved = row[0]
                    opens = anniversary(saved) if saved is not None else None
            elif set(data) == {"id", "proof"}:
                row = conn.execute("""SELECT saved_at, opens_at FROM timed_letters
                                      WHERE id=? AND card_hash=? AND account=?""", (key, verifier(data["proof"]), self.actor)).fetchone()
                if row:
                    saved, opens = row
            else:
                raise ValueError("请使用有效的取信凭证。")
            if not row:
                return self.fail(404, "没有匹配的信件，请核对取信信息。")
            now = now_ms()
            result = {**receipt(key, saved, opens, now), "now": now}
            if action == "status":
                return self.reply(200, result)
            # Neither the card, operator page nor the browser clock can override the release time.
            if not result["ready"]:
                return self.reply(423, {**result, "error": "未到启封时间" if opens else "缺少可信封存时间，暂不能启封。"})
            if legacy:
                row = conn.execute("""SELECT c.owner,c.salt,c.iv,c.ciphertext,d.id IS NOT NULL FROM capsules c
                                    LEFT JOIN device_capsules d ON d.id=c.id WHERE c.id=?""", (key,)).fetchone()
                result.update(dict(zip(("owner","salt","iv","ciphertext","deviceBound"), row)))
            else:
                result["iv"], result["ciphertext"] = conn.execute(
                    "SELECT iv,ciphertext FROM timed_letters WHERE id=?", (key,)).fetchone()
            self.reply(200, result)


def main():
    parser = argparse.ArgumentParser(description="SAIG #33 本机演示")
    parser.add_argument("--port", type=int, default=8733)
    parser.add_argument("--db", type=Path, default=Path(__file__).resolve().parent / "capsules.local.sqlite3")
    parser.add_argument("--public-origin", default="", help="已配置 HTTPS 反向代理的取信站点源地址")
    args = parser.parse_args()
    if args.public_origin and not re.fullmatch(r"https://[a-z0-9.-]+(?::[0-9]{1,5})?", args.public_origin):
        parser.error("取信站点必须是 HTTPS 源地址，不含路径或参数")
    os.umask(0o077)
    with CapsuleServer(("127.0.0.1", args.port), args.db, public_origin=args.public_origin) as server:
        print(f"SAIG #33 ready at http://127.0.0.1:{server.server_address[1]}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
