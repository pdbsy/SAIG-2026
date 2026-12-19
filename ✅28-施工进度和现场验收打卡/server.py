"""Loopback check-in app. Only preset fictional text can reach the competition API."""
import argparse
import http.client
import json
import os
import subprocess
import time
from threading import Lock
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

WEB = Path(__file__).resolve().parent / "web"
ASSETS = {
    "/": ("index.html", "text/html"),
    "/index.html": ("index.html", "text/html"),
    "/style.css": ("style.css", "text/css"),
    "/appearance.css": ("appearance.css", "text/css"),
    "/appearance.js": ("appearance.js", "text/javascript"),
    "/af-crayon-hand.woff2": ("af-crayon-hand.woff2", "font/woff2"),
    "/af-frame.svg": ("af-frame.svg", "image/svg+xml"),
    "/af-rule.svg": ("af-rule.svg", "image/svg+xml"),
    "/site.svg": ("site.svg", "image/svg+xml"),
    **{f"/{file}.mjs": (f"{file}.mjs", "text/javascript")
       for file in ("app", "inspection", "art", "storage", "icons")},
}
MODEL = "qwen3.8-flash"
FIXTURE = "虚构演练·松林书展共三处。北门完成，书摊缺右侧指引牌，舞台主牌应蓝实红。"
PROMPT = FIXTURE + "请用中文写一段不超过100字的负责人通报，列出完成比例、整改项与补拍要求。只陈述给定事实。"
REVIEW_PROMPT = (
    "虚构布展演练。只根据以下事项，直接给出一段八十字以内的简体中文操作建议，句号结尾。"
    "保留给定的区域名称和颜色。整改后复拍，照片仅留本机。"
    "不要添加标题、编号、数字、时间、人员、地点、传送照片的建议或验收结论。\n"
)
CLOUD_BUSY = Lock()


session_key = None


def valid_key(value):
    return bool(value) and value.isascii() and value.isprintable() and " " not in value


def credential():
    return (session_key or os.environ.get("SAIG28_API_KEY", "").strip()
            or os.environ.get("SAIG_API_KEY", "").strip())


def cloud_enabled():
    return (field is None and os.environ.get("SAIG_CLOUD_ENABLED", "1") == "1"
            and valid_key(credential()))


def generate_brief(prompt=PROMPT):
    # HTTPSConnection does not follow redirects or inherit a system HTTP proxy.
    connection = http.client.HTTPSConnection("llm.markyin.com", timeout=16)
    try:
        body = json.dumps({"model": MODEL, "messages": [{"role": "user", "content": prompt}],
                           "max_tokens": 500, "temperature": 0.2}).encode()
        connection.request("POST", "/v1/chat/completions", body, {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + credential(),
        })
        response = connection.getresponse()
        if response.status != 200:
            raise ValueError("Upstream unavailable")
        data = response.read(65537)
        if len(data) > 65536:
            raise ValueError("Response too long")
        content = json.loads(data)["choices"][0]["message"]["content"]
        if not isinstance(content, str) or not 1 <= len(content.strip()) <= 1000:
            raise ValueError("Invalid completion")
        if credential() in content or any(0xD800 <= ord(c) <= 0xDFFF for c in content):
            raise ValueError("Invalid completion")
        return content.strip()
    finally:
        connection.close()


field = None


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_bytes(self, status, content, mime="text/plain"):
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Permissions-Policy", "camera=(self), microphone=(), geolocation=()")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; font-src 'self'; script-src 'self'; style-src 'self'; "
                         "connect-src 'self'; img-src 'self' data: blob:; media-src blob:; "
                         "base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(content)

    def reply(self, status, **data):
        self.send_bytes(status, json.dumps(data, ensure_ascii=False).encode(), "application/json")

    def local_host(self):
        return len(self.headers.get_all("Host", [])) == 1 and self.headers.get("Host") in {
            f"{host}:{self.server.server_port}" for host in ("127.0.0.1", "localhost")
        }

    def do_GET(self):
        if not self.local_host():
            return self.reply(403, error="仅限本机")
        if field and self.path.startswith("/api/"):
            return field.handle(self)
        if self.path == "/api/config":
            import local_model
            return self.reply(200, enabled=cloud_enabled(), fixture=FIXTURE, model=MODEL,
                              local=local_model.available(), localModel=local_model.MODEL)
        if self.path not in ASSETS:
            return self.reply(404, error="无此资源")
        file, mime = ASSETS[self.path]
        content = (WEB / file).read_bytes()
        if field and file == "index.html":
            content = content.replace(b"<html ", b"<html data-hosted ")
        self.send_bytes(200, content, mime)

    do_HEAD = do_GET

    def recommendation(self, cloud):
        import local_model
        topics = self.headers.get_all("X-SAIG-Topics", [])
        if len(topics) != 1 or len(topics[0]) > 80:
            return self.reply(400, error="仅接受预设复核类别")
        try:
            directions = local_model.instructions(topics[0])
        except ValueError:
            return self.reply(400, error="复核类别无效")
        if cloud:
            return self.cloud_text(directions)
        if not local_model.available():
            return self.reply(503, error="本地模型未就绪，请检查本机推理程序和权重。")
        if not local_model.BUSY.acquire(blocking=False):
            return self.reply(429, error="本地模型正在生成其他建议，请稍后重试。")
        start = time.monotonic()
        try:
            message = local_model.infer(directions)
        except (OSError, ValueError, subprocess.SubprocessError):
            return self.reply(502, error="本地模型未生成有效建议，请重试。")
        finally:
            local_model.BUSY.release()
        self.reply(200, source="local", model=local_model.MODEL, message=message,
                   elapsedMs=round((time.monotonic() - start) * 1000))

    def cloud_text(self, directions=None):
        import local_model
        if not CLOUD_BUSY.acquire(blocking=False):
            return self.reply(429, error="比赛 API 正在生成其他建议，请稍后再试。")
        start = time.monotonic()
        try:
            # Never interpolate client text, project fields, or raw request headers.
            text = generate_brief(PROMPT if directions is None else REVIEW_PROMPT + directions)
            if directions is not None:
                text = local_model.checked_advice(text, directions)
        except (OSError, http.client.HTTPException, KeyError, IndexError, ValueError, TypeError, RecursionError):
            return self.reply(502, error="比赛 API 未返回有效结果，请稍后重试。")
        finally:
            CLOUD_BUSY.release()
        if directions is None:
            return self.reply(200, text=text, model=MODEL)
        self.reply(200, source="cloud", model=MODEL, message=text,
                   elapsedMs=round((time.monotonic() - start) * 1000))

    def do_POST(self):
        self.close_connection = True
        if field:
            return field.handle(self, write=True)
        if self.path not in {"/api/demo-brief", "/api/local-review", "/api/cloud-review"}:
            return self.reply(404, error="无此资源")
        if not self.local_host() or self.headers.get_all("Origin", []) != ["http://" + self.headers["Host"]]:
            return self.reply(403, error="请在本机页面发起")
        if self.headers.get_all("Content-Length", []) != ["0"] or "Transfer-Encoding" in self.headers:
            return self.reply(400, error="只接受空请求")
        if self.path == "/api/local-review":
            return self.recommendation(cloud=False)
        review = self.path == "/api/cloud-review"
        if self.headers.get_all("X-Demo-Action", []) != ["sample-review" if review else "fixed-brief"]:
            return self.reply(403, error="请在本机页面发起")
        if not cloud_enabled():
            return self.reply(403, error="请配置比赛 API 服务端授权后重启，再生成虚构样图模型复核。")
        if review:
            return self.recommendation(cloud=True)
        return self.cloud_text()


if __name__ == "__main__":
    if "SAIG_TENANT" in os.environ:
        from field import Field
        field = Field()
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8728)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        print(f"筑迹 http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
