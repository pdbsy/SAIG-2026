#!/usr/bin/env python3
"""Loopback-only browser demo with deterministic, cited answers."""
import argparse
import json
import re
import dictation
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
import subprocess
import wave
from audio_guide import recording

from catalog import BUILDINGS, BY_ID, SOURCES
import cloud
from guide import building_json, classify, source_json

STATIC = Path(__file__).resolve().parent / "static"

class LocalServer(ThreadingHTTPServer):
    # 多个浏览器窗口会同时请求首屏脚本、样式和图片。
    request_queue_size = 64


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(12)

    def send_bytes(self, status, body, mime, headers=None):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        try:
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            # The guide can cancel an in-flight WAV when the visitor stops or changes sites.
            self.close_connection = True

    def send_json(self, status, data):
        self.send_bytes(status, json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/api/voice":
            params = parse_qs(urlsplit(self.path).query)
            try:
                raw = recording(params.get("lang", [""])[0], tuple(params.get("ids", [""])[0].split(",")))
            except ValueError:
                self.send_json(400, {"error":"请选用已核对的讲解内容"})
            except (OSError, subprocess.SubprocessError, wave.Error, EOFError):
                self.send_json(503, {"error":"本机语音不可用"})
            else:
                self.send_voice(raw)
            return
        if path == "/api/catalog":
            self.send_json(200, {"buildings": [building_json(b) for b in BUILDINGS],
                                 "sources": [source_json(k) for k in SOURCES],
                                 "dictation": dictation.available(),
                                 "cloud": {"available": cloud.enabled(), "model": cloud.MODEL if cloud.enabled() else None}})
            return
        routes = {"/": ("index.html", "text/html; charset=utf-8"),
                  "/af-crayon-hand.woff2": ("af-crayon-hand.woff2", "font/woff2"), "/af-frame.svg": ("af-frame.svg", "image/svg+xml"), "/af-rule.svg": ("af-rule.svg", "image/svg+xml"),
          "/appearance.js": ("appearance.js", "text/javascript"), "/appearance.css": ("appearance.css", "text/css"),
                  "/app.js": ("app.js", "application/javascript; charset=utf-8"),
                  "/style.css": ("style.css", "text/css; charset=utf-8")}
        routes["/capture.js"] = ("capture.js", "application/javascript; charset=utf-8")
        routes["/street.svg"] = ("street.svg", "image/svg+xml")
        routes["/voice.js"] = ("voice.js", "application/javascript; charset=utf-8")
        documents = {"/guide":"guide.html","/sources":"sources.html"}
        if path in documents:
            # Offline copies hide the return action and keep sibling files linked.
            # Served copies resolve relative to this server, including a hub port.
            page = (STATIC.parent / documents[path]).read_text(encoding="utf-8")
            page = page.replace('"./static/', '"./')
            page = page.replace("data-guide-home hidden", "data-guide-home")
            page = page.replace('href="sources.html"', 'href="./sources"')
            self.send_bytes(200, page.encode("utf-8"), "text/html; charset=utf-8")
        elif path in routes:
            filename, mime = routes[path]
            self.send_bytes(200, (STATIC / filename).read_bytes(), mime)
        else:
            self.send_json(404, {"error": "页面不存在"})

    def send_voice(self, raw):
        headers = {"Accept-Ranges": "bytes"}
        requested = self.headers.get("Range", "")
        size = len(raw)
        match = re.fullmatch(r"bytes=([0-9]{0,12})-([0-9]{0,12})", requested)
        if not match or not any(match.groups()):
            return self.send_bytes(200, raw, "audio/wav", headers)
        first, last = match.groups()
        start = int(first) if first else max(0, size - int(last))
        end = min(size - 1, int(last)) if first and last else size - 1
        if start > end:
            headers["Content-Range"] = f"bytes */{size}"
            return self.send_bytes(416, b"", "audio/wav", headers)
        headers["Content-Range"] = f"bytes {start}-{end}/{size}"
        self.send_bytes(206, raw[start:end + 1], "audio/wav", headers)

    def receive_audio(self):
        host = self.headers.get("Host")
        port = self.server.server_port
        if (host not in (f"127.0.0.1:{port}", f"localhost:{port}")
                or self.headers.get("Origin") != f"http://{host}"
                or self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin"):
            return self.send_json(403, {"error": "origin"})
        lang = parse_qs(urlsplit(self.path).query).get("lang", [""])[0]
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if (self.headers.get_content_type() != "application/octet-stream"
                    or not 0 < length <= dictation.MAX_BYTES or length % 2
                    or lang not in ("zh", "en") or self.headers.get("Transfer-Encoding")):
                raise ValueError()
            self.connection.settimeout(10)
            pcm = self.rfile.read(length)
            if len(pcm) != length:
                raise ValueError()
            text = dictation.transcribe(pcm, lang)
        except ValueError:
            return self.send_json(400, {"error": "audio"})
        except BlockingIOError:
            return self.send_json(429, {"error": "busy"})
        except (OSError, subprocess.SubprocessError):
            return self.send_json(503, {"error": "unavailable"})
        if not text:
            return self.send_json(422, {"error": "no-speech"})
        self.send_json(200, {"text": text})

    def do_POST(self):
        if urlsplit(self.path).path == "/api/transcribe":
            return self.receive_audio()
        if urlsplit(self.path).path != "/api/ask":
            self.send_json(404, {"error": "接口不存在"})
            return
        host = self.headers.get("Host")
        port = self.server.server_port
        if (host not in (f"127.0.0.1:{port}", f"localhost:{port}")
                or len(self.headers.get_all("Host", [])) != 1
                or self.headers.get_all("Origin", []) not in ([], [f"http://{host}"])
                or self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin"):
            return self.send_json(403, {"error":"请从导览页发起提问"})
        if (self.headers.get_content_type() != "application/json" or self.headers.get("Transfer-Encoding")
                or len(self.headers.get_all("Content-Length", [])) != 1):
            self.send_json(400, {"error":"请从导览页发起提问"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 4096:
                raise ValueError()
            request = json.loads(self.rfile.read(length))
            if (not isinstance(request, dict)
                    or set(request) - {"question","building","language","mode","previous"}
                    or (request.get("previous") is not None and not isinstance(request["previous"],str))):
                raise ValueError()
            building_id = request.get("building")
            mode = request.get("mode", "cloud")
            question = request.get("question")
            if not isinstance(building_id, str) or building_id not in BY_ID:
                self.send_json(400, {"error": "请选择有效的建筑"})
                return
            if not isinstance(question, str) or not 1 <= len(question.strip()) <= 250:
                self.send_json(400, {"error": "请输入1至250字的问题"})
                return
            if mode not in ("demo","cloud"):
                self.send_json(400, {"error": "未知运行模式"})
                return
            language = request.get("language", "zh")
            if language not in ("zh","en"):
                self.send_json(400, {"error": "请选择支持的语言"})
                return
            building = BY_ID[building_id]
            answer = classify(building, question, request.get("previous"))
            building = BY_ID[answer["building"]]
            if answer["status"] == "answered" and not cloud.enabled():
                self.send_json(503, {"error": "模型服务未配置，请配置 SAIG API 后重试。可直接查阅资料清单。"})
                return
            if answer["status"] == "answered":
                try:
                    is_overview = len(answer["facts"]) == len(building.facts)
                    correction = answer.get("nameCorrection")
                    check_name = (correction["name"], building.id) if correction else None
                    answer["facts"], answer["narration"] = cloud.compose(answer["facts"], language, overview=is_overview,
                                                                            check_name=check_name)
                    answer["narrationLanguage"] = language
                    answer["mode"] = "cloud"
                    answer["model"] = cloud.MODEL
                except cloud.CloudError as error:
                    self.send_json(502, {"error": "云端讲解失败，请重试。可继续浏览史料及出处。"})
                    return
            self.send_json(200, answer)
        except (ValueError, TypeError, UnicodeError, RecursionError, TimeoutError):
            self.send_json(400, {"error": "请求格式有误"})

    def log_message(self, format, *args):
        # Keep visitor questions out of logs.
        pass

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="江岸老街故事导览")
    parser.add_argument("--port", type=int, default=8723)
    args = parser.parse_args()
    with LocalServer(("127.0.0.1", args.port), Handler) as server:
        print(f"江岸老街故事导览 http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
