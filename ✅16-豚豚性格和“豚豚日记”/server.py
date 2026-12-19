"""SAIG 16 — local demo and optional, constrained cloud copy selection."""
import argparse
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from stories import PERSONAS, RECORDS, get_diary

ROOT = Path(__file__).resolve().parent


def cloud_enabled():
    return os.environ.get("SAIG_CLOUD_ENABLED") == "1"


class NoCloudRedirect(HTTPRedirectHandler):
    """Keep API credentials scoped to the configured competition endpoint."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def validate_selection(answer, expected_length):
    parsed = json.loads(answer)
    if not isinstance(parsed, dict) or set(parsed) != {"selected"}:
        raise ValueError("unexpected fields")
    selection = parsed["selected"]
    if not isinstance(selection, list) or len(selection) != expected_length or any(
        type(index) is not int or index not in (0, 1) for index in selection
    ):
        raise ValueError("invalid selected")
    return selection


def choose_cloud_copy(diary):
    if not cloud_enabled():
        raise RuntimeError("云端模式尚未启用，可使用模拟演示。")
    key = os.environ.get("SAIG_API_KEY")
    if not key:
        raise RuntimeError("服务端尚未配置云端接口，可切换模拟演示。")
    model = os.environ.get("SAIG_MODEL", "qwen3.8-flash")
    if model not in {"qwen3.8-flash", "qwen4-max"}:
        raise RuntimeError("服务端模型配置无效。")
    options = [{"rounds": e["sources"], "options": e["options"]} for e in diary["entries"]]
    prompt = {"personality": PERSONAS[diary["persona"]]["name"], "record": diary["dialogue"], "options": options}
    body = json.dumps({"model": model, "temperature": 0.3, "messages": [
        {"role": "system", "content": "为虚拟豚豚编排日记。只可在每行 options 中任选索引 0 或 1，保持事实与性格一致。输出 JSON 对象 {\"selected\":[0,1,...]}，不得新增内容或解释。"},
        {"role": "user", "content": json.dumps(prompt, ensure_ascii=False)},
    ]}, ensure_ascii=False).encode()
    request = Request("https://llm.markyin.com/v1/chat/completions", data=body,
                      headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"}, method="POST")
    try:
        with build_opener(ProxyHandler({}), NoCloudRedirect()).open(request, timeout=20) as response:
            answer = json.loads(response.read(65536))["choices"][0]["message"]["content"]
        selection = validate_selection(answer, len(options))
    except (URLError, OSError, ValueError, KeyError, IndexError, TypeError, RecursionError):
        raise RuntimeError("云端未返回合规结果，请重试或切换模拟演示。") from None
    return {**diary, "selected": selection, "mode": "cloud"}


class LocalServer(ThreadingHTTPServer):
    # 多个浏览器窗口会同时请求首屏脚本、样式和图片。
    request_queue_size = 64


class Handler(BaseHTTPRequestHandler):
    def _respond(self, status, body, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(body)

    def _json(self, status, data):
        self._respond(status, json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def do_GET(self):
        path = self.path.partition("?")[0]
        if path == "/api/bootstrap":
            self._json(200, {"personas": PERSONAS, "records": {
                key: {field: value for field, value in rec.items() if field != "events"}
                for key, rec in RECORDS.items()}, "cloudEnabled": cloud_enabled()})
            return
        files = {"/": ("index.html", "text/html; charset=utf-8"),
                 "/af-crayon-hand.woff2": ("af-crayon-hand.woff2", "font/woff2"), "/af-frame.svg": ("af-frame.svg", "image/svg+xml"), "/af-rule.svg": ("af-rule.svg", "image/svg+xml"),
          "/appearance.js": ("appearance.js", "text/javascript"), "/appearance.css": ("appearance.css", "text/css"),
                 "/app.js": ("app.js", "application/javascript; charset=utf-8"),
                 "/style.css": ("style.css", "text/css; charset=utf-8"),
                 "/guide": ("guide.html", "text/html; charset=utf-8"),
                 "/meadow.svg": ("meadow.svg", "image/svg+xml"),
                 "/share.js": ("share.js", "application/javascript; charset=utf-8"),
                 "/avatar.svg": ("avatar.svg", "image/svg+xml")}
        if path in files:
            name, mime = files[path]
            self._respond(200, (ROOT / "static" / name).read_bytes(), mime)
        else:
            self._json(404, {"error": "未找到资源。"})

    def do_POST(self):
        if self.path != "/api/diary":
            self._json(404, {"error": "未找到接口。"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 4096 or self.headers.get_content_type() != "application/json":
                raise ValueError("请求格式无效。")
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict) or set(data) - {"recordId", "persona", "mode"}:
                raise ValueError("仅支持已内置的虚拟协商记录。")
            record, persona, mode = data.get("recordId"), data.get("persona"), data.get("mode", "demo")
            if not isinstance(record, str) or not isinstance(persona, str) or mode not in ("demo", "cloud"):
                raise ValueError("请选择有效的记录、性格和模式。")
            diary = get_diary(record, persona)
        except (ValueError, UnicodeError, TypeError, RecursionError):
            self._json(400, {"error": "请求无效，请选择内置样例、性格和生成模式。"})
            return
        if mode == "cloud":
            try:
                diary = choose_cloud_copy(diary)
            except RuntimeError as exc:
                self._json(503, {"error": str(exc)})
                return
        self._json(200, diary)


def main():
    parser = argparse.ArgumentParser(description="豚豚日记 · SAIG 16")
    parser.add_argument("--port", type=int, default=8716)
    args = parser.parse_args()
    server = LocalServer(("127.0.0.1", args.port), Handler)
    print(f"豚豚日记 http://127.0.0.1:{server.server_port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
