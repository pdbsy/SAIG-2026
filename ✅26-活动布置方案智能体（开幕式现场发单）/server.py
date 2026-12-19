"""#26 本机网页。除固定虚构命题外，所有资料和计算均留在浏览器。"""
import argparse
import concept
import json
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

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


def api_key():
    key = (os.getenv("SAIG26_API_KEY", "").strip() or os.getenv("SAIG_API_KEY", "").strip())

    return key if re.fullmatch(r"[!-~]{1,512}",key) and not key.lower().startswith(("sk-proj-","sk-svcacct-","sk-admin-")) else ""


def enabled():
    return bool(api_key())


def inspiration(labels):
    # Reuse the exact enumerated concept-label contract. No project text, images,
    # coordinates, counts, measurements, prices, or user-provided labels enter the prompt.
    concept.prompt(labels)
    context = {key: choices[labels[key]] for key, choices in concept.FIELDS.items()}
    prompt = ("为以下虚构活动布局写一段不超过八十个汉字的布置说明。结合风格、观礼方式与入场动线，"
              "严格遵守已有布局，不改点位、设备、数量、价格、通道或尺寸，不作安全承诺。"
              "只输出中文说明，不写标题、格式或数字。固定标签：" + json.dumps(context, ensure_ascii=False))
    payload = {"model": MODEL, "messages": [{"role": "user", "content": prompt}],
               "max_tokens": 350, "temperature": .7}
    request = Request(URL, json.dumps(payload).encode(),
                      {"Content-Type": "application/json", "Authorization": "Bearer " + api_key()})
    with build_opener(ProxyHandler({}), NoRedirect()).open(request, timeout=25) as response:
        answer = json.loads(response.read(128000))["choices"][0]["message"]["content"]
    if (not isinstance(answer, str) or not answer.strip() or len(answer.strip()) > 100
            or api_key() in answer or re.search(r"[0-9０-９¥￥<>]|https?://", answer)):
        raise ValueError
    return answer.strip()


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
            return self.reply(403, {"error": ("图片模型未配置。请设置 SAIG26_IMAGE_API_KEY 或 SAIG_IMAGE_API_KEY（也可使用比赛通用授权），重启后重试。" if image else "文本模型未配置。请设置 SAIG26_API_KEY 或 SAIG_API_KEY，重启后重试。")})
        try:
            length = int(self.headers["Content-Length"])
            if not 0 < length <= 512:
                raise ValueError
            body = json.loads(self.rfile.read(length))
            if image:
                try:
                    return self.reply(200, concept.render(body))
                except concept.CloudError as exc:
                    return self.reply(exc.status, {"error": "未生成概念图，请稍后手动重试。"})
            concept.prompt(body)
        except (ValueError, TypeError):
            return self.reply(400, {"error": "仅接受预设场景和布局标签"})
        try:
            self.reply(200, {"idea": inspiration(body), "model": MODEL, "source": "cloud"})
        except Exception:
            self.reply(502, {"error": "比赛模型未生成合规布置说明，已保留上次方案和当前草稿。"})


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8726)
    server = LocalServer(("127.0.0.1", parser.parse_args().port), Handler)
    print(f"活动布置方案智能体  http://127.0.0.1:{server.server_port}/", flush=True)
    server.serve_forever()
