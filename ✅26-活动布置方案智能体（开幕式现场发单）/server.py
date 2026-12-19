"""#26 本机网页。除固定虚构命题外，所有资料和计算均留在浏览器。"""
import argparse
import concept
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import HTTPRedirectHandler, Request, build_opener

ROOT = Path(__file__).resolve().parent / "static"
FILES = {
    "/": "index.html", "/index.html": "index.html", "/style.css": "style.css",
    "/af-crayon-hand.woff2": "af-crayon-hand.woff2", "/af-frame.svg": "af-frame.svg", "/af-rule.svg": "af-rule.svg",
    "/appearance.js": "appearance.js", "/appearance.css": "appearance.css",
    "/layout.js": "layout.js", "/drawing.js": "drawing.js", "/app.js": "app.js",
    "/deliver.js": "deliver.js", "/venues/a.jpg": "venues/a.jpg",
    "/venues/b.jpg": "venues/b.jpg",
    "/vendor/three.min.js": "vendor/three.min.js", "/graphics.js": "graphics.js",
    "/studio.js": "studio.js", "/views.js": "views.js",
    **{f"/art/{key}.png": f"art/{key}.png" for key in ("indoor", "garden", "park", "flower", "tide")},
}
TYPES = {".svg": "image/svg+xml", ".woff2": "font/woff2", ".js": "text/javascript", ".html": "text/html", ".css": "text/css",
         ".jpg": "image/jpeg", ".png": "image/png"}
URL = "https://llm.markyin.com/v1/chat/completions"
MODEL = "qwen3.8-flash"
BRIEFS = {"a": "虚构的室内滨江创意周开幕式，蓝色水纹，96位嘉宾。",
          "b": "虚构的户外城市花园节开幕式，明亮花卉，144位嘉宾。"}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def enabled():
    return os.getenv("SAIG_ENABLE_CLOUD") == "1" and bool(os.getenv("SAIG_API_KEY"))


def inspiration(key):
    prompt = BRIEFS[key] + "只写一条适用于这个活动的开场创意建议，中文80字以内，不用标题和格式，不提价格、尺寸或数字。"
    payload = {"model": MODEL, "messages": [{"role": "user", "content": prompt}],
               "max_tokens": 350, "temperature": .7}
    request = Request(URL, json.dumps(payload).encode(),
                      {"Content-Type": "application/json",
                       "Authorization": "Bearer " + os.environ["SAIG_API_KEY"]})
    with build_opener(NoRedirect()).open(request, timeout=25) as response:
        answer = json.loads(response.read(128000))["choices"][0]["message"]["content"].strip()
        if not answer or os.environ["SAIG_API_KEY"] in answer:
            raise ValueError
        return answer[:240]


class LocalServer(ThreadingHTTPServer):
    # 多个浏览器窗口会同时请求首屏脚本、样式和图片。
    request_queue_size = 64


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, value, mime="application/json"):
        if not isinstance(value, bytes):
            value = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", mime + ("; charset=utf-8" if not mime.startswith("image/") else ""))
        self.send_header("Content-Length", str(len(value)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
                         "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'")
        self.end_headers()
        self.wfile.write(value)

    def do_GET(self):
        name = self.path.partition("?")[0]
        if name == "/api/config":
            return self.reply(200, {"cloud": enabled(), "briefs": BRIEFS, "model": MODEL,
                                    "image": concept.enabled()})
        if name in FILES:
            path = ROOT / FILES[name]
            if path.is_file() and path.resolve().is_relative_to(ROOT):
                return self.reply(200, path.read_bytes(), TYPES[path.suffix])
        self.reply(404, {"error": "页面不存在"})

    def do_POST(self):
        if self.path not in {"/api/inspire", "/api/concept"}:
            return self.reply(404, {})
        hosts = {f"{h}:{self.server.server_port}" for h in ("127.0.0.1", "localhost")}
        if (self.headers.get("Host") not in hosts or
                self.headers.get("Origin") != "http://" + self.headers.get("Host", "") or
                self.headers.get_content_type() != "application/json"):
            return self.reply(403, {"error": "仅限本机网页操作"})
        image = self.path == "/api/concept"
        if not (concept.enabled() if image else enabled()):
            return self.reply(403, {"error": "本地模式未启用云端"})
        try:
            length = int(self.headers["Content-Length"])
            if not 0 < length <= (512 if image else 32):
                raise ValueError
            body = json.loads(self.rfile.read(length))
            if image:
                try:
                    return self.reply(200, concept.render(body))
                except concept.CloudError as exc:
                    return self.reply(exc.status, {"error": "未生成概念图，请稍后手动重试。"})
            if body not in ({"scene": "a"}, {"scene": "b"}):
                raise ValueError
        except (ValueError, TypeError):
            return self.reply(400, {"error": "仅接受预设场景和布局标签"})
        try:
            self.reply(200, {"idea": inspiration(body["scene"]), "model": MODEL})
        except Exception:
            self.reply(502, {"error": "暂未获得云端建议，本地方案已保留。"})


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8726)
    server = LocalServer(("127.0.0.1", parser.parse_args().port), Handler)
    print(f"活动布置方案智能体  http://127.0.0.1:{server.server_port}/", flush=True)
    server.serve_forever()
