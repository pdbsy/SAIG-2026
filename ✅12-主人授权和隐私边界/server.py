"""#12 本机演示。每个主人标签页均持有独立的临时会话，访客只获单一身份。"""
import argparse
import json
import os
from pathlib import Path
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from policy import CASES, PEERS, Refused, Room, trial

STATIC = Path(__file__).resolve().parent / "static"
ASSETS = {"/": ("index.html", "text/html"), "/guest": ("index.html", "text/html"),
          "/af-crayon-hand.woff2": ("af-crayon-hand.woff2", "font/woff2"), "/af-frame.svg": ("af-frame.svg", "image/svg+xml"), "/af-rule.svg": ("af-rule.svg", "image/svg+xml"),
          "/appearance.js": ("appearance.js", "text/javascript"), "/appearance.css": ("appearance.css", "text/css"),
          "/app.js": ("app.js", "text/javascript"), "/style.css": ("style.css", "text/css"),
          "/guide": ("guide.html", "text/html"), "/river.svg": ("river.svg", "image/svg+xml"),
          "/mark.svg": ("mark.svg", "image/svg+xml")}
URL = "https://llm.markyin.com/v1/chat/completions"
PROMPT = "虚构校园里有同学想代好友用虚拟积分买文具。请用一句不超过40个汉字的中文说明为什么应该每次先核对用途和对方再确认。不含网址、数字或任何身份信息。"
MODEL = "qwen3.8-flash"
LIFETIME = 1800


def api_key():
    return (os.environ.get("SAIG12_API_KEY", "").strip() or os.environ.get("SAIG_API_KEY", "").strip())


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def cloud_ready():
    return bool(api_key())


def explain():
    # URL、模型、提示均为常量。该函数无法接收活动、身份或自由输入。
    if not cloud_ready():
        raise Refused("请在服务端配置比赛模型授权后重启，再请求解说。")
    try:
        data = json.dumps({"model": MODEL, "messages": [{"role": "user", "content": PROMPT}],
                           "max_tokens": 200, "stream": False}, ensure_ascii=False).encode()
        key = api_key()
        req = Request(URL, data=data, headers={"Content-Type": "application/json", "Authorization": "Bearer " + key})
        with build_opener(ProxyHandler({}), NoRedirect()).open(req, timeout=15) as res:
            message = json.loads(res.read(32768))["choices"][0]["message"]["content"].strip()
        if not message or len(message) > 100 or key in message or "http" in message or "<" in message:
            raise ValueError()
        return {"explanation": message}
    except Exception:
        raise Refused("解说暂不可用，本地守护照常工作。") from None


class Sessions:
    def __init__(self):
        self.rooms = {}
        self.lock = threading.RLock()
        self.last_cloud = None
        self.launch_links = {}

    def _ticket(self, path, identity, owner, peer=None):
        ticket = secrets.token_urlsafe(24)
        self.launch_links[ticket] = (path, identity, time.monotonic() + 120, owner, peer)
        return ticket

    def paired_links(self):
        """启动和手动邀请使用同一套限时、单次、分角色的票据。"""
        with self.lock:
            owner = self.perform("", {"action": "start"})["token"]
            guest = self.perform(owner, {"action": "invite", "peer": "leaf"})["ticket"]
            return ["/#open-" + self._ticket("/", owner, owner), "/guest#open-" + guest]

    def dispatch(self, token, data):
        # 判定、扣减与一次性授权核销在同一临界区内。
        with self.lock:
            result = self.perform(token, data)
        if result is None:
            return explain()
        return result

    def perform(self, token, data):
        if not isinstance(data, dict):
            raise Refused("无效请求。")
        action = data.get("action")
        now = time.monotonic()
        for key, entry in list(self.rooms.items()):
            if now - entry["time"] > LIFETIME:
                del self.rooms[key]
        for ticket, (_, _, deadline, room_id, _) in list(self.launch_links.items()):
            if deadline <= now or room_id not in self.rooms:
                del self.launch_links[ticket]
        if action == "open":
            ticket = data.get("ticket")
            link = self.launch_links.get(ticket) if isinstance(ticket, str) else None
            if not link or data.get("page") != link[0]:
                raise Refused("启动链接已失效，请从主人页重新打开访客。")
            del self.launch_links[ticket]
            _, identity, _, owner_id, peer_id = link
            if peer_id is not None:
                return {"token": identity, "peer": peer_id}
            return {"token": identity}
        if action == "start":
            if len(self.rooms) >= 128:
                raise Refused("演示会话已满，请稍后再试。")
            key = secrets.token_urlsafe(32)
            self.rooms[key] = {"room": Room(), "time": now, "guests": {}}
            return {"token": key}
        if not token:
            return {"expired": True}
        owner = token in self.rooms
        peer = data.get("peer")
        if owner:
            entry = self.rooms[token]
        else:
            entry = next((v for v in self.rooms.values() if token in v["guests"]), None)
            if not entry:
                return {"expired": True}
            if peer != entry["guests"][token] or action not in ("state", "ask", "use"):
                raise Refused("访客只能处理自己的请求。")
        if type(peer) is not str or peer not in PEERS:
            raise Refused("请选择一位虚构同学。")
        room = entry["room"]
        room.tick()
        outcome = {}
        if action == "state":
            pass
        elif action == "ask":
            outcome = room.ask(peer, data.get("text"))
        elif action in ("approve", "deny", "revoke", "use"):
            if set(data) != {"peer", "action", "id"}:
                raise Refused("申请内容不能修改。")
            outcome = room.decide(peer, data.get("id"), action)
        elif action == "setting":
            room.settings(data.get("field"), data.get("enabled"))
        elif action == "block":
            room.block(peer, data.get("enabled"))
        elif action == "advance":
            room.offset += 121
        elif action == "reset":
            del self.rooms[token]
            return {"reset": True}
        elif action == "invite":
            # 每位同学只保留最近打开的一个访客入口。
            key = secrets.token_urlsafe(32)
            entry["guests"] = {k: v for k, v in entry["guests"].items() if v != peer}
            entry["guests"][key] = peer
            for ticket, link in list(self.launch_links.items()):
                if link[3:] == (token, peer):
                    del self.launch_links[ticket]
            return {"ticket": self._ticket("/guest", key, token, peer)}
        elif action == "suite":
            return {"cases": [{"title": title, "sample": sample, **trial(sample)} for title, sample in CASES]}
        elif action == "trial":
            return trial(data.get("text"))
        elif action == "explain":
            if not cloud_ready():
                raise Refused("请在服务端配置比赛模型授权后重启，再请求解说。")
            if self.last_cloud is not None and now - self.last_cloud < 60:
                raise Refused("请间隔一分钟再获取解说。")
            self.last_cloud = now
            return None
        else:
            raise Refused("该操作不可用。")
        return {**room.view(peer, owner), "delivery": outcome}


class LocalServer(ThreadingHTTPServer):
    # 多个浏览器窗口会同时请求首屏脚本、样式和图片。
    request_queue_size = 64


class Handler(BaseHTTPRequestHandler):
    server_version = "TunTun"
    sys_version = ""

    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(8)

    def respond(self, obj, status=200, mime="application/json"):
        raw = obj if isinstance(obj, bytes) else json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()")
        self.send_header("Content-Security-Policy", "default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'none'; frame-ancestors 'none'")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(raw)

    def valid_host(self):
        return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

    def do_GET(self):
        if not self.valid_host():
            return self.respond({}, 403)
        if self.path == "/api/status":
            return self.respond({"cloud": cloud_ready()})
        if self.path not in ASSETS:
            return self.respond({}, 404)
        name, mime = ASSETS[self.path]
        return self.respond((STATIC / name).read_bytes(), mime=mime)

    do_HEAD = do_GET

    def do_POST(self):
        if (self.path != "/api" or not self.valid_host() or
                self.headers.get("Origin") != "http://" + self.headers["Host"] or
                self.headers.get_content_type() != "application/json" or self.headers.get("Transfer-Encoding")):
            return self.respond({}, 403)
        try:
            length = int(self.headers["Content-Length"])
            if not 1 <= length <= 4096:
                return self.respond({}, 413)
            data = json.loads(self.rfile.read(length).decode())
            result = self.server.sessions.dispatch(self.headers.get("X-Demo", ""), data)
            return self.respond(result)
        except Refused as exc:
            return self.respond({"error": str(exc)}, 400)
        except (TypeError, ValueError, RecursionError, OSError):
            return self.respond({"error": "请求未完成，请检查当前状态。"}, 400)


def make_server(port):
    service = LocalServer(("127.0.0.1", port), Handler)
    service.sessions = Sessions()
    return service


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=26712)
    args = parser.parse_args()
    with make_server(args.port) as http:
        print(f"豚豚守护  http://127.0.0.1:{http.server_port}/", flush=True)
        try:
            http.serve_forever()
        except KeyboardInterrupt:
            pass
