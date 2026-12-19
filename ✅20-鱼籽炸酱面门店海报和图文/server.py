"""Local storefront editor with an opt-in fixed-preset image adapter."""
import argparse
import json
import os
import re
from threading import Lock
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from cloud_image import CloudError, CloudImageAdapter, PRESET

STATIC = Path(__file__).resolve().parent / "static"
ARTWORKS = ("bowl", "lift", *(f"social-{i}" for i in range(1, 7)))
FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/guide": ("guide.html", "text/html; charset=utf-8"),
    "/styles.css": ("styles.css", "text/css; charset=utf-8"),
    "/art.js": ("art.js", "application/javascript; charset=utf-8"),
    "/af-crayon-hand.woff2": ("af-crayon-hand.woff2", "font/woff2"), "/af-frame.svg": ("af-frame.svg", "image/svg+xml"), "/af-rule.svg": ("af-rule.svg", "image/svg+xml"),
          "/appearance.js": ("appearance.js", "text/javascript"), "/appearance.css": ("appearance.css", "text/css"),
    "/app.js": ("app.js", "application/javascript; charset=utf-8"),
    **{f"/{key}.png": (f"{key}.png", "image/png") for key in ARTWORKS},
    **{f"/thumbs/{key}.webp": (f"thumbs/{key}.webp", "image/webp") for key in ARTWORKS},
}


class Handler(BaseHTTPRequestHandler):
    def staff(self):
        if not self.server.hosted:
            return True
        accounts = self.headers.get_all("X-Saig-User", [])
        if len(accounts) == 1 and re.fullmatch(r"staff_[a-z0-9_]{1,40}", accounts[0]):
            return True
        self.json_response(403, {"error":"请使用本商户的工作人员账号。"})
        return False

    def send_bytes(self, status, content_type, content):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(content)

    def json_response(self, status, data):
        self.send_bytes(status, "application/json; charset=utf-8", json.dumps(data, ensure_ascii=False).encode())

    def do_GET(self):
        if not self.staff():
            return
        route = urlsplit(self.path).path
        if route == "/editor.js":
            # Serve a single ordered script. The editor must never execute without
            # its renderer, including on a cold start or a cancelled request.
            try:
                content = b"\n;\n".join((STATIC / name).read_bytes() for name in ("art.js", "app.js"))
            except OSError:
                self.json_response(503, {"error": "编辑器暂时不可用，请重新载入。"})
                return
            self.send_bytes(200, "application/javascript; charset=utf-8", content)
        elif route in FILES:
            filename, content_type = FILES[route]
            try:
                content = (STATIC / filename).read_bytes()
            except FileNotFoundError:
                self.json_response(404, {"error": "本机素材缺失"})
                return
            if route == "/" and self.server.hosted:
                content = content.replace(b'<html lang="zh-CN">', b'<html lang="zh-CN" data-hosted="true">')
            self.send_bytes(200, content_type, content)
        elif route == "/api/capabilities":
            if self.server.hosted:
                return self.json_response(200, {"mode":"hosted","localArtwork":True,
                    "cloud":{"enabled":False,"status":"disabled"},"storage":"browser-memory"})
            self.json_response(200, {
                "mode": "demo",
                "localArtwork": True,
                "cloud": self.server.image_adapter.status(),
                "message": "本地插画演示。云端出图需服务端启用与页面主动触发。",
            })
        else:
            self.json_response(404, {"error": "资源不存在"})

    def do_POST(self):
        if self.server.hosted:
            self.json_response(403, {"error":"托管设计室不接收上传或云端生成请求。"})
            return
        if urlsplit(self.path).path == "/api/images/generate":
            self.generate_image()
        else:
            self.json_response(404, {"error": "接口不存在"})

    def generate_image(self):
        expected_hosts = {
            f"127.0.0.1:{self.server.server_port}",
            f"localhost:{self.server.server_port}",
        }
        host = self.headers.get("Host")
        origin = self.headers.get("Origin")
        if (host not in expected_hosts or (origin is not None and origin != f"http://{host}")
                or self.headers.get("Sec-Fetch-Site") == "cross-site"
                or self.headers.get("X-SAIG-Action") != "generate-fictional-image"):
            self.json_response(403, {"error": "请从本机工作台主动触发生成。", "code": "LOCAL_ACTION_REQUIRED"})
            return
        if self.headers.get_content_type() != "application/json" or self.headers.get("Transfer-Encoding"):
            self.json_response(400, {"error": "请求需要一个固定的 JSON 预设。", "code": "INVALID_PRESET"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 1 <= length <= 128:
                raise ValueError()
            request = json.loads(self.rfile.read(length))
            if request != {"preset": PRESET}:
                raise ValueError()
        except (ValueError, UnicodeError):
            self.json_response(400, {"error": "只接受预设虚构菜品，不能提交其他内容。", "code": "INVALID_PRESET"})
            return
        if not self.server.image_lock.acquire(blocking=False):
            self.json_response(409, {"error": "已有一次生成任务，请等待完成。", "code": "CLOUD_BUSY"})
            return
        try:
            result = self.server.image_adapter.generate()
        except CloudError as error:
            self.json_response(error.status, {"error": error.message, "code": error.code})
        else:
            self.json_response(200, result)
        finally:
            self.server.image_lock.release()

    def log_message(self, fmt, *args):
        if self.server.hosted:
            return
        print(f"[20] {self.command} {urlsplit(self.path).path} {args[1] if len(args) > 1 else ''}")


class EditorServer(ThreadingHTTPServer):
    # Allow parallel theme, typeface and artwork requests.
    request_queue_size = 32


def hosted_mode():
    tenant = os.environ.get("SAIG_TENANT")
    if tenant is not None and not tenant.strip():
        raise ValueError("SAIG_TENANT 为空，拒绝启动。仅本机演示可移除此变量。")
    return tenant is not None


def make_server(port, adapter):
    hosted = hosted_mode()
    server = EditorServer(("127.0.0.1", port), Handler)
    server.hosted = hosted
    server.image_adapter = None if server.hosted else adapter
    server.image_lock = Lock()
    return server


def main():
    parser = argparse.ArgumentParser(description="鱼籽炸酱面门店物料工作台")
    parser.add_argument("--port", type=int, default=8720)
    args = parser.parse_args()
    try:
        hosted = hosted_mode()
    except ValueError as error:
        parser.error(str(error))
    adapter = None if hosted else CloudImageAdapter.from_env()
    with make_server(args.port, adapter) as server:
        print(f"门店物料工作台 http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
