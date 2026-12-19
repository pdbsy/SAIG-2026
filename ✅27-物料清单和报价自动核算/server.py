"""#27 本机物料核算。识别只接收候选表头，讲解只接受空请求。"""
import argparse
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import subprocess
from pathlib import Path

import local_model

ROOT = Path(__file__).resolve().parent / "static"
SOURCES = {"/source/quote.xlsx": "示例报价单.xlsx", "/source/prices.xlsx": "物料价格表.xlsx",
           "/source/alt-quote.xlsx": "春野布展申请.xlsx", "/source/alt-prices.xlsx": "春野制作价目.xlsx"}
HOST = "127.0.0.1"
HOSTED = "SAIG_TENANT" in os.environ
import demo_tables
GENERATED = True
FILES = {"/": ("index.html", "text/html"), "/style.css": ("style.css", "text/css"),
         "/recognition.js": ("recognition.js", "text/javascript"),
         "/intake.js": ("intake.js", "text/javascript"),
         "/af-crayon-hand.woff2": ("af-crayon-hand.woff2", "font/woff2"), "/af-frame.svg": ("af-frame.svg", "image/svg+xml"), "/af-rule.svg": ("af-rule.svg", "image/svg+xml"),
          "/appearance.js": ("appearance.js", "text/javascript"), "/appearance.css": ("appearance.css", "text/css"),
         "/app.js": ("app.js", "text/javascript"), "/quote.js": ("quote.js", "text/javascript"),
         "/mark.svg": ("mark.svg", "image/svg+xml")}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, status, data, mime="application/json"):
        if not isinstance(data, bytes):
            data = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; object-src 'none'; "
                         "frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(data)

    def local(self):
        return self.headers.get("Host") in {f"{host}:{self.server.server_port}" for host in (HOST, "localhost")}

    def do_GET(self):
        if not self.local():
            return self.reply(403, {})
        if self.path == "/api/status":
            return self.reply(200, {"cloud": False, "local": local_model.available(), "model": local_model.MODEL})
        if self.path in SOURCES:
            return self.reply(200, demo_tables.workbook(SOURCES[self.path]),
                              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        if self.path not in FILES:
            return self.reply(404, {})
        filename, mime = FILES[self.path]
        data = (ROOT / filename).read_bytes()
        if HOSTED and filename == "index.html":
            data = data.replace(b"<html ", b"<html data-hosted ")
        self.reply(200, data, mime)

    def recognize(self):
        lengths = self.headers.get_all("Content-Length", [])
        if (len(lengths) != 1 or "Transfer-Encoding" in self.headers
                or self.headers.get_content_type() != "application/json"
                or not lengths[0].isascii() or not lengths[0].isdigit() or len(lengths[0]) > 5
                or not 0 < int(lengths[0]) <= 16384):
            return self.reply(400, {"error": "仅接受小于 16 KB 的表头数据。"})
        try:
            data = json.loads(self.rfile.read(int(lengths[0])).decode())
            local_model.validate_headers(data)
        except (ValueError, RecursionError):
            return self.reply(400, {"error": "表头候选过多或无效，请先指定工作表和表头行。"})
        if not local_model.available():
            return self.reply(503, {"error": "本机模型未就绪，可先手动匹配。"})
        if not local_model.BUSY.acquire(blocking=False):
            return self.reply(429, {"error": "本机模型正在工作，请稍后重试。"})
        try:
            mapping = local_model.recognize(data)
        except (OSError, ValueError, subprocess.SubprocessError):
            return self.reply(502, {"error": "本地模型未给出有效列对应关系，请调整表头或手动匹配。"})
        finally:
            local_model.BUSY.release()
        self.reply(200, {"source": "local", "model": local_model.MODEL, "mapping": mapping})

    def do_POST(self):
        if HOSTED:
            return self.reply(405, {})
        if not self.local() or self.headers.get("Origin") != "http://" + self.headers["Host"]:
            return self.reply(403, {})
        if self.path == "/api/recognize":
            return self.recognize()
        if self.path != "/api/explain":
            return self.reply(404, {})
        if (self.headers.get_all("Content-Length") != ["0"] or "Transfer-Encoding" in self.headers
                or len(self.headers.get_all("X-SAIG-Topics", [])) != 1):
            return self.reply(400, {"error": "仅接受预设复核类别和空请求体。"})
        topic = self.headers["X-SAIG-Topics"]
        try:
            local_model.instructions(topic)
        except ValueError:
            return self.reply(400, {"error": "复核类别无效。"})
        if not local_model.available():
            return self.reply(503, {"error": "未找到本机推理程序或匹配的模型文件。请按运行说明配置。"})
        if not local_model.BUSY.acquire(blocking=False):
            return self.reply(429, {"error": "本地模型正在处理另一条讲解，请稍后重试。"})
        try:
            message = local_model.explain(topic)
        except (OSError, ValueError, subprocess.SubprocessError):
            return self.reply(502, {"error": "本地模型未能生成有效建议，请重试。"})
        finally:
            local_model.BUSY.release()
        self.reply(200, {"source": "local", "model": local_model.MODEL, "message": message})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8727)
    opts = parser.parse_args()
    with ThreadingHTTPServer((HOST, opts.port), Handler) as server:
        print(f"物料清单和报价自动核算  http://{HOST}:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
