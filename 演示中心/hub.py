"""SAIG 2026 本机网页演示中心。"""
import argparse
import errno
import http.client
import json
import os
from pathlib import Path
import re
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit

HERE = Path(__file__).resolve().parent
from project_paths import project_dir
CAMPUS = project_dir("11", required=False)
HOST = "127.0.0.1"
ASSETS = {"af-crayon-hand.woff2": "font/woff2","af-frame.svg": "image/svg+xml","af-rule.svg": "image/svg+xml",
          "appearance.js": "text/javascript", "appearance.css": "text/css",
          "index.html": "text/html", "main.css": "text/css", "main.js": "text/javascript",
          **{s+".svg": "image/svg+xml" for s in ("11", "17", "22", "26", "mark")}}
FULL_CATALOG = set("11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34".split())
GUIDE_11 = HERE / "验收" / "11merge"
GUIDE_READY = "saig-hub-graphite-v3"
GUIDE_FILES = {
    "af-crayon-hand.woff2": (GUIDE_11 / "af-crayon-hand.woff2", "font/woff2"),
    "af-frame.svg": (GUIDE_11 / "af-frame.svg", "image/svg+xml"),
    "af-rule.svg": (GUIDE_11 / "af-rule.svg", "image/svg+xml"),
    "appearance.js": (GUIDE_11 / "appearance.js", "text/javascript"),
    "appearance.css": (GUIDE_11 / "appearance.css", "text/css"),
    "": (GUIDE_11 / "index.html", "text/html"),
    "guide.css": (GUIDE_11 / "guide.css", "text/css"),
    "guide.js": (GUIDE_11 / "guide.js", "text/javascript"),
    "campus.svg": (CAMPUS / "public/campus.svg", "image/svg+xml"),
    "README.md": (CAMPUS / "README.md", "text/plain"),

}


def load_catalog():
    items = json.loads((HERE / "catalog.json").read_text(encoding="utf-8"))
    if {i["n"] for i in items} != FULL_CATALOG or len(items) != len(FULL_CATALOG):
        raise ValueError("作品目录不完整。")
    return sorted(items, key=lambda item: item["n"])


CATALOG = load_catalog()
NUMBERS = {item["n"] for item in CATALOG}


def get_ok(port, path="/"):
    conn = http.client.HTTPConnection(HOST, port, timeout=1)
    try:
        conn.request("GET", path)
        r = conn.getresponse()
        return r.status == 200 and len(r.read(1024)) > 0
    except (OSError, http.client.HTTPException):
        return False
    finally:
        conn.close()


def stop(child):
    if child.poll() is None:
        child.terminate()
        try:
            child.wait(timeout=3)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()


class Demos:
    def __init__(self, folder, numbers=None):
        self.folder = Path(folder)
        self.running = {}
        self.guards = {n: threading.Lock() for n in (NUMBERS if numbers is None else numbers)}
        self.closing = False

    def open(self, n):
        with self.guards[n]:
            if self.closing:
                raise RuntimeError("正在停止演示服务")
            running = self.running.get(n)
            if running and running[0].poll() is None:
                return running[1]
            # 不复用其他程序、个人开发服务或旧数据库。
            choices = (8811, 8812, 0) if n == "11" else (26700 + int(n), 0)
            for candidate in choices:
                with socket.socket() as test:
                    try:
                        test.bind((HOST, candidate))
                    except OSError:
                        if candidate == 0:
                            raise
                        continue
                    port = test.getsockname()[1]
                    break
            env = {k: os.environ[k] for k in ("HOME", "PATH", "LANG", "TMPDIR", "USER", "LOGNAME", "LC_ALL") if k in os.environ}
            env.update(PORT=str(port), PYTHONDONTWRITEBYTECODE="1", PYTHONUNBUFFERED="1")
            if n == "11":
                cmd = ["node", "server.mjs"]
            else:
                cmd = [sys.executable, "-B", "server.py", "--port", str(port)]
                if n in ("17", "33"):
                    cmd += ["--db", str(self.folder / (n + ".sqlite3"))]
                if n == "18":
                    cmd += ["--temporary"]
            child = subprocess.Popen(cmd, cwd=project_dir(n), env=env, stdin=subprocess.DEVNULL,
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            deadline = time.monotonic() + (100 if n == "25" else 20)
            while child.poll() is None and not self.closing and time.monotonic() < deadline:
                if get_ok(port, "/main" if n == "32" else "/") and child.poll() is None:
                    self.running[n] = child, port
                    print(f"#{n} 已启动  http://{HOST}:{port}/", flush=True)
                    return port
                time.sleep(.12)
            stop(child)
            raise RuntimeError("未能启动，请检查运行环境")

    def current_port(self, n):
        with self.guards[n]:
            running = self.running.get(n)
            if running and running[0].poll() is None:
                return running[1]
            return None

    def close(self):
        self.closing = True
        for n, lock in self.guards.items():
            with lock:
                if n in self.running:
                    stop(self.running[n][0])


class LocalServer(ThreadingHTTPServer):
    # 多个浏览器窗口会同时请求首屏脚本、样式和图片。
    request_queue_size = 64


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, status, data=b"", mime="text/plain", location=None, download=None, attachment=False):
        self.send_response(status)
        self.send_header("Cache-Control", "no-store")
        text = mime.startswith("text/") or mime in ("application/json", "image/svg+xml")
        self.send_header("Content-Type", mime + ("; charset=utf-8" if text else ""))
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options", "nosniff")
        policy = "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'"
        if attachment:
            policy += "; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; form-action 'none'"
        self.send_header("Content-Security-Policy", policy)
        self.send_header("Referrer-Policy", "same-origin")
        if location:
            self.send_header("Location", location)
        if download:
            from urllib.parse import quote
            self.send_header("Content-Disposition", "attachment; filename*=UTF-8''" + quote(download))
        self.end_headers()
        self.wfile.write(data)

    def valid_host(self):
        return self.headers.get("Host") == self.server.address

    def do_GET(self):
        if not self.valid_host():
            return self.reply(403)
        key = urlsplit(self.path).path[1:] or "index.html"
        if key == "saig-hub-ready":
            return self.reply(200, b"SAIG")
        if key in ("saig-hub-11-ready", GUIDE_READY) and "11" in self.server.demos.guards:
            return self.reply(200, b"SAIG-11")
        if key == "catalog.json":
            return self.reply(200, json.dumps(self.server.catalog, ensure_ascii=False).encode(), "application/json")
        if key.startswith("guide/11/") and "11" in self.server.demos.guards:
            name = unquote(key[len("guide/11/"):])
            if name not in GUIDE_FILES:
                return self.reply(404)
            path, mime = GUIDE_FILES[name]
            if not path.is_file():
                return self.reply(404)
            data = path.read_bytes()
            if name == "":
                # 指南只能连接本次由演示中心启动的本机服务。浏览器地址参数不切换端口。
                port = self.server.demos.current_port("11")
                data = data.replace(b'<body>', f'<body data-live-port="{port or 0}">'.encode())
            return self.reply(200, data, mime)
        if key == "favicon.ico":
            key = "mark.svg"
        if key not in ASSETS or not (HERE / key).is_file():
            return self.reply(404)
        self.reply(200, (HERE / key).read_bytes(), ASSETS[key])

    def do_POST(self):
        if not self.valid_host() or self.headers.get("Origin") != "http://" + self.server.address:
            return self.reply(403)
        guide = self.path == "/guide/11"
        m = re.fullmatch(r"/open/([0-9]{2})", "/open/11" if guide else self.path)
        if not m or m[1] not in self.server.demos.guards:
            return self.reply(404)
        try:
            port = self.server.demos.open(m[1])
        except (OSError, RuntimeError):
            msg = f"#{m[1]} 暂时无法启动。请检查本机运行环境，或返回作品页重试。"
            return self.reply(503, msg.encode())
        self.reply(303, location="/guide/11/" if guide else f"http://{HOST}:{port}/")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, help="演示中心默认 8700，云端单题默认 87NN（街角手记为 88NN）")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--open", action="store_true")
    mode.add_argument("--cloud", metavar="NN", help="使用服务端环境变量启动单题云端网页，保持普通演示与云端隔离")
    opts = parser.parse_args()
    if opts.port is not None and not 1 <= opts.port <= 65535:
        parser.error("端口需在 1 到 65535 之间")
    if opts.cloud is not None:
        if re.fullmatch(r"0[1-9]|10", opts.cloud):
            from cloud_service import launch_street_web
            try:
                return launch_street_web(opts.port or 8800 + int(opts.cloud), opts.cloud)
            except (RuntimeError, ValueError, OSError) as exc:
                parser.error(str(exc))
        from cloud_service import PROJECTS, launch
        if opts.cloud not in PROJECTS or opts.cloud not in NUMBERS:
            parser.error("未启用该题的云端模式")
        try:
            return launch(opts.cloud, opts.port or 8700 + int(opts.cloud))
        except (RuntimeError, ValueError, OSError) as exc:
            parser.error(str(exc))
    catalog = CATALOG
    ready = "/" + GUIDE_READY
    ports = [opts.port or 8700]
    if opts.open and opts.port is None:
        ports.extend([8701, 8702])
    for port in ports:
        address = f"{HOST}:{port}"
        home = "http://" + address + "/"
        try:
            hub = LocalServer((HOST, port), Handler)
            break
        except OSError as exc:
            if not opts.open or exc.errno != errno.EADDRINUSE:
                raise
            if get_ok(port, ready):
                webbrowser.open(home)
                return
            if port == ports[-1]:
                raise
    with hub, tempfile.TemporaryDirectory(prefix="saig-web-") as tmp:
        hub.address = address
        hub.catalog = catalog
        hub.demos = Demos(tmp, {i["n"] for i in catalog})
        signal.signal(signal.SIGTERM, signal.default_int_handler)
        signal.signal(signal.SIGHUP, signal.default_int_handler)
        try:
            print(f"SAIG 网页演示  {home}  按 Ctrl+C 结束本次演示", flush=True)
            if opts.open:
                webbrowser.open(home)
            hub.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            hub.demos.close()


if __name__ == "__main__":
    main()
