"""SAIG #33 browser demo, with separate local and cloud image routes."""
import argparse
import base64
import binascii
from contextlib import closing, contextmanager
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import threading
import time
from urllib.parse import urlsplit
from cloud_guide import CloudError, CloudGuide, QUESTIONS, FOLLOW_UPS, SAMPLE_ANSWERS, MAX_ANSWER
from cloud_image import CloudImage
import local_image
from local_voice import LocalVoiceError, MAX_AUDIO, ready as local_asr_ready, transcribe as local_transcribe, voice_source, warm as local_voice_warm

STATIC = Path(__file__).resolve().parent / "static"
ID = re.compile(r"[0-9a-f]{32}")
SESSION_SECONDS = 8 * 60 * 60
MAX_BODY = 72_000
MAX_CAPSULE_BODY = 1_200_000
MAX_CAPSULE_CIPHER = 800_000
COOKIE = "saig33_session"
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


class CapsuleServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address, db, cloud=None, image=None):
        self.db = str(db)
        self.cloud = cloud if cloud is not None else CloudGuide.from_environment()
        self.image = image if image is not None else CloudImage.from_environment()
        self.sessions = {}
        self.session_lock = threading.Lock()
        self.initialize_db()
        super().__init__(address, Handler)

    def initialize_db(self):
        with self.connect() as conn:
            conn.execute("""CREATE TABLE IF NOT EXISTS capsules (
                id TEXT PRIMARY KEY, owner TEXT NOT NULL, salt TEXT NOT NULL,
                iv TEXT NOT NULL, ciphertext TEXT NOT NULL
            )""")
            conn.execute("CREATE TABLE IF NOT EXISTS device_capsules (id TEXT PRIMARY KEY REFERENCES capsules(id))")
            # Leave existing ciphertext and legacy capsules untouched. Only new saves have a receipt.
            conn.execute("""CREATE TABLE IF NOT EXISTS capsule_receipts (
                id TEXT PRIMARY KEY REFERENCES capsules(id), saved_at INTEGER NOT NULL
            )""")
            conn.execute("CREATE INDEX IF NOT EXISTS capsules_by_owner ON capsules(owner)")

    @contextmanager
    def connect(self):
        with closing(sqlite3.connect(self.db)) as conn, conn:
            yield conn


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        # Avoid logging URLs, request headers and user content.
        return

    def headers_for(self, status, content_type, size, cookie=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(size))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Pragma", "no-cache")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'")
        if cookie is not None:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()

    def reply(self, status, data, cookie=None):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.headers_for(status, "application/json; charset=utf-8", len(body), cookie)
        self.wfile.write(body)

    def fail(self, status, message):
        self.reply(status, {"error": message})

    def token(self):
        try:
            jar = SimpleCookie()
            jar.load(self.headers.get("Cookie", ""))
            return jar[COOKIE].value if COOKIE in jar else None
        except Exception:
            return None

    def identity(self):
        with self.server.session_lock:
            record = self.server.sessions.get(self.token())
            if record and record[1] > time.monotonic():
                return record[0]
        return None

    def count(self, owner):
        if not owner:
            return 0
        with self.server.connect() as conn:
            return conn.execute("SELECT count(*) FROM capsules WHERE owner = ?", (owner,)).fetchone()[0]

    def list_capsules(self, owner):
        if not owner:
            return self.fail(401, "请先选择演示身份")
        try:
            with self.server.connect() as conn:
                rows = conn.execute("""
                    SELECT c.id, r.saved_at, d.id IS NOT NULL
                    FROM capsules c
                    LEFT JOIN capsule_receipts r ON r.id = c.id
                    LEFT JOIN device_capsules d ON d.id = c.id
                    WHERE c.owner = ? ORDER BY c.rowid DESC
                """, (owner,)).fetchall()
        except sqlite3.Error:
            return self.fail(503, "暂时无法读取信件列表，请稍后重试。")
        letters = [{"id": key, "savedAt": saved_at, "deviceBound": bool(device)}
                   for key, saved_at, device in rows]
        self.reply(200, {"identity": owner, "letters": letters})

    def allowed_host(self):
        port = self.server.server_address[1]
        return self.headers.get("Host") in {f"127.0.0.1:{port}", f"localhost:{port}"}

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
        if not self.allowed_host():
            return self.fail(403, "只允许本机访问")
        path = urlsplit(self.path).path
        asset = ASSETS.get(path)
        if path == "/archive" or (path.startswith("/c/") and ID.fullmatch(path[3:])):
            asset = ASSETS["/"]
        if asset:
            name, content_type = asset
            body = (STATIC / name).read_bytes()
            self.headers_for(200, content_type, len(body))
            self.wfile.write(body)
            return
        owner = self.identity()
        if path == "/api/session":
            return self.reply(200, {"identity": owner, "count": self.count(owner)})
        if path == "/api/capsules":
            return self.list_capsules(owner)
        if path == "/api/cloud-status":
            return self.reply(200, self.server.cloud.status())
        if path == "/api/letter-config":
            return self.reply(200, {"questions": QUESTIONS, "followUps": FOLLOW_UPS, "sample": SAMPLE_ANSWERS,
                                    "maxAnswer": MAX_ANSWER, "cloud": self.server.cloud.letter_status(),
                                    "image": self.server.image.status(),
                                    "localImage": local_image.status(),
                                    "localVoice": {"asr": local_asr_ready(), "tts": voice_source()}})
        if path.startswith("/api/capsules/") and ID.fullmatch(path[14:]):
            if not owner:
                return self.fail(401, "请先进入本人演示身份")
            with self.server.connect() as conn:
                row = conn.execute("""SELECT salt, iv, ciphertext, device_capsules.id FROM capsules
                                   LEFT JOIN device_capsules ON capsules.id = device_capsules.id
                                   WHERE capsules.id = ? AND owner = ?""",
                                   (path[14:], owner)).fetchone()
            if not row:
                return self.fail(403, "当前身份无权读取此胶囊，或链接无效")
            envelope = dict(zip(("salt", "iv", "ciphertext"), row[:3]))
            if row[3] is not None:
                envelope["keyMode"] = "device-v2"
            return self.reply(200, envelope)
        return self.fail(404, "找不到页面")

    def do_POST(self):
        if not self.allowed_host():
            return self.fail(403, "只允许本机访问")
        expected_origin = "http://" + self.headers["Host"]
        if self.headers.get("Origin") != expected_origin:
            return self.fail(403, "请从本机演示页面操作")
        path = urlsplit(self.path).path
        try:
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
            if path == "/api/session":
                return self.change_identity(data)
            if path == "/api/cloud-preview":
                if data != {"sample": "fictional"}:
                    raise ValueError("仅接受固定虚构示例，无需提交聊天内容")
                return self.reply(200, CLOUD_PREVIEW)
            if path == "/api/cloud-guide":
                if set(data) != {"sample", "confirm"} or data["sample"] != "fictional" or data["confirm"] is not True:
                    raise ValueError("仅接受固定虚构示例和主动确认")
                return self.reply(200, self.server.cloud.generate())
            if path == "/api/generate-letter":
                if set(data) != {"answers", "consent"} or data["consent"] is not True:
                    raise ValueError("请先明确同意将核对后的全部非敏感问答交给 Qwen4-Max。")
                return self.reply(200, self.server.cloud.generate_letter(data["answers"]))
            if path == "/api/generate-image":
                if set(data) != {"letter", "consent"} or data["consent"] is not True:
                    raise ValueError("请确认当前信稿可由比赛云端处理。")
                if not self.server.image.status()["available"]:
                    raise CloudError(503, "图片模型尚未配置。")
                description = self.server.cloud.describe_illustration(data["letter"])
                image = self.server.image.generate(description)
                return self.reply(200, {**image, "description": description})
            if path == "/api/capsules":
                return self.save(data)
        except CloudError as exc:
            return self.fail(exc.status, str(exc))
        except (LocalVoiceError, local_image.LocalImageError) as exc:
            return self.fail(exc.status, str(exc))
        except ValueError as exc:
            return self.fail(400, str(exc))
        except sqlite3.Error:
            return self.fail(503, "本地保存暂时不可用，请重试")
        return self.fail(404, "找不到接口")

    def change_identity(self, data):
        if set(data) != {"identity"} or data["identity"] not in ("A", "B", None):
            raise ValueError("未知的虚拟身份")
        owner = data["identity"]
        with self.server.session_lock:
            self.server.sessions.pop(self.token(), None)
            now = time.monotonic()
            self.server.sessions = {key: value for key, value in self.server.sessions.items()
                                    if value[1] > now}
            if owner:
                token = secrets.token_urlsafe(32)
                self.server.sessions[token] = (owner, now + SESSION_SECONDS)
                cookie = f"{COOKIE}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={SESSION_SECONDS}"
            else:
                cookie = f"{COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"
        self.reply(200, {"identity": owner, "count": self.count(owner)}, cookie)

    def save(self, data):
        owner = self.identity()
        if not owner:
            return self.fail(401, "请先选择虚拟本人身份")
        fields = {"id", "salt", "iv", "ciphertext", "confirmed", "owner"}
        device_mode = data.get("keyMode") == "device-v2"
        if set(data) != (fields | {"keyMode"} if device_mode else fields) or data["confirmed"] is not True:
            raise ValueError("需要本人确认及有效密封内容")
        if data["owner"] != owner:
            return self.fail(409, "身份已切换，请重新确认保存")
        capsule_id = data["id"]
        if not isinstance(capsule_id, str) or not ID.fullmatch(capsule_id):
            raise ValueError("胶囊编号无效")
        decode(data["salt"], 16)
        decode(data["iv"], 12)
        if not 17 <= len(decode(data["ciphertext"])) <= MAX_CAPSULE_CIPHER:
            raise ValueError("密文长度无效")
        row = (owner, data["salt"], data["iv"], data["ciphertext"])
        with self.server.connect() as conn:
            cursor = conn.execute("INSERT OR IGNORE INTO capsules VALUES (?, ?, ?, ?, ?)", (capsule_id, *row))
            saved = conn.execute("SELECT owner, salt, iv, ciphertext FROM capsules WHERE id = ?",
                                 (capsule_id,)).fetchone()
            if saved != row:
                return self.fail(409, "此胶囊编号已使用")
            created = cursor.rowcount == 1
            if created:
                conn.execute("INSERT INTO capsule_receipts VALUES (?, ?)", (capsule_id, int(time.time() * 1000)))
                if device_mode:
                    conn.execute("INSERT INTO device_capsules VALUES (?)", (capsule_id,))
            saved_device_mode = conn.execute("SELECT 1 FROM device_capsules WHERE id = ?", (capsule_id,)).fetchone() is not None
            if saved_device_mode != device_mode:
                return self.fail(409, "此胶囊的密封模式不一致")
        self.reply(201 if created else 200, {"id": capsule_id, "link": f"/c/{capsule_id}", "count": self.count(owner)})


def main():
    parser = argparse.ArgumentParser(description="SAIG #33 本机演示")
    parser.add_argument("--port", type=int, default=8733)
    parser.add_argument("--db", type=Path, default=Path(__file__).resolve().parent / "capsules.local.sqlite3")
    args = parser.parse_args()
    os.umask(0o077)
    with CapsuleServer(("127.0.0.1", args.port), args.db) as server:
        print(f"SAIG #33 ready at http://127.0.0.1:{server.server_address[1]}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
