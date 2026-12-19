"""Loopback-only demo server for the market shop builder."""
import argparse
from base64 import b64encode
import json
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from http.cookies import SimpleCookie, CookieError
from pathlib import Path
import re
import secrets
import threading
from urllib.parse import urlsplit

import cloud
import cover
import interview
import orders
import product_art
import qr
from shop import SAMPLES, build

STATIC = Path(__file__).resolve().parent / "static"
ASSETS = {"/index.html": "text/html", "/customer.html": "text/html", "/style.css": "text/css", "/af-crayon-hand.woff2": "font/woff2","/af-frame.svg": "image/svg+xml","/af-rule.svg": "image/svg+xml",
          "/appearance.js": "text/javascript", "/appearance.css": "text/css",
          "/app.js": "text/javascript",
          "/access.js": "text/javascript",
          "/orders.js": "text/javascript",
          "/art.js": "text/javascript", "/interview.js": "text/javascript", "/icon.svg": "image/svg+xml"}
PRESETS = {"sample-" + str(i): dict(build(lines), id="sample-" + str(i), engine="local")
           for i, lines in enumerate(SAMPLES, 1)}
STORES = OrderedDict()
IMAGES = OrderedDict()
ART_DRAFTS = OrderedDict()
SKETCHES = OrderedDict()
MAX_IMAGES = 64 * 1024 * 1024
LOCK = threading.RLock()
BOOK = orders.OrderBook()
WISHES = {}
CLOSED = set()
STUDIO_OWNER = "local-studio"
SELLER_ONLY = {"error":"请从本机摊主后台进入，并允许浏览器保存本机 Cookie。", "sellerOnly":True}
PAUSED = {"error":"摊主已暂停顾客访问。", "closed":True}


def studio_view(shop):
    with LOCK:
        return dict(shop, open=shop["id"] not in CLOSED)


def customer_view(shop):
    """Only published fields enter the storefront, never the editable input."""
    fields = ("id", "name", "owner", "intro", "place", "hours", "theme", "products",
              "category", "profile", "topics", "cover", "focus", "productPictures")
    return {key:shop[key] for key in fields if key in shop}


def wish_count(sid, visitor, wanted=None):
    """A browser can express interest once per shop link, and withdraw it."""
    with LOCK:
        if sid not in PRESETS and sid not in STORES:
            raise ValueError("店铺链接已失效。")
        people = WISHES.setdefault(sid, set())
        if wanted is True:
            people.add(visitor)
        elif wanted is False:
            people.discard(visitor)
        return {"count": len(people), "wanted": visitor in people}


def save(shop, source=None):
    with LOCK:
        return _save(shop, source)


def _save(shop, source):
    previous = lookup(source)
    if previous and previous.get("productPictures") and previous["lines"][0] == shop["lines"][0]:
        # Carry an approved picture over price edits and reordering only by exact product name.
        approved = {p["name"]: previous["productPictures"].get(str(i))
                    for i, p in enumerate(previous["products"])}
        shop["productPictures"] = {str(i): approved[p["name"]] for i, p in enumerate(shop["products"])
                                   if not p.get("placeholder") and approved.get(p["name"])}
    for preset in PRESETS.values():
        if not shop.get("cover") and not shop.get("profile") and not shop.get("productPictures") and shop.get("engine") == "local" and shop["lines"] == preset["lines"]:
            if source not in CLOSED or preset["id"] in CLOSED:
                return preset
    shop["id"] = secrets.token_urlsafe(12)
    if re.search(r"[今明][天日]", shop["hours"]):
        shop.setdefault("hoursDate", orders.now().date().isoformat())
    STORES[shop["id"]] = shop
    if source in CLOSED:
        CLOSED.add(shop["id"])
    if len(STORES) > 200:
        expired,_ = STORES.popitem(last=False)
        BOOK.forget(expired)
        WISHES.pop(expired,None)
        CLOSED.discard(expired)
    return shop


def save_cover(content):
    image_id = secrets.token_urlsafe(16)
    with LOCK:
        IMAGES[image_id] = content
        while sum(len(raw) for _, raw in IMAGES.values()) > MAX_IMAGES:
            expired, _ = IMAGES.popitem(last=False)
            for shop_id in [k for k, v in STORES.items() if v.get("cover") == expired]:
                del STORES[shop_id]
                BOOK.forget(shop_id)
                WISHES.pop(shop_id,None)
                CLOSED.discard(shop_id)
    return image_id


def with_cover(shop, image_id, focus):
    result = {**shop}
    result.pop("cover", None)
    result.pop("focus", None)
    if image_id is not None:
        with LOCK:
            if (not isinstance(image_id, str) or image_id not in IMAGES
                    or type(focus) is not int or not 0 <= focus <= 100):
                raise ValueError("图片已失效或裁剪位置有误，请重新选择。")
        result.update(cover=image_id, focus=focus)
    return result


def lookup(key):
    if not isinstance(key, str):
        return None
    with LOCK:
        return PRESETS.get(key) or STORES.get(key)


def illustration(name, body, automatic=False):
    # Older offline workbenches retain the explicit local redraw action.
    # Never silently choose a different provider on failure.
    if body.get("mode", "local") == "local" and not automatic:
        raw = product_art.generate(name)
        return "data:image/webp;base64," + b64encode(raw).decode("ascii")
    if (body.get("mode") != "api" or not cover.enabled() or body.get("fictional") is not True
            or type(body.get("count")) is not int or body["count"] != 1):
        raise ValueError("请确认只使用虚构商品名生成一张图片。")
    # Reuse pixels, never review tokens. A saved shop can claim an in-progress
    # preview by exact name without accidentally spending a second credit.
    if automatic:
        with LOCK:
            if name in SKETCHES:
                SKETCHES.move_to_end(name)
                return SKETCHES[name]
    if body.get("cacheOnly"):
        raise ValueError("配图预览已失效。请核对额度后手动重画。")
    mime, raw = cover.generate_product(name)
    image = f"data:{mime};base64," + b64encode(raw).decode("ascii")
    if automatic:
        with LOCK:
            SKETCHES[name] = image
            while len(SKETCHES) > 12 or sum(map(len, SKETCHES.values())) > MAX_IMAGES:
                SKETCHES.popitem(last=False)
    return image


def preview_items(body):
    """Parse the second line without creating a public link or touching orders."""
    source = lookup(body.get("id"))
    if not source:
        raise ValueError("原店铺链接已失效，请刷新后再试。")
    draft = build([source["lines"][0], body.get("items"), source["lines"][2]])
    products = draft["products"]
    if "index" not in body:
        return {"products": products, "theme": draft["theme"]}
    index = body["index"]
    if type(index) is not int or not 0 <= index < len(products) or products[index].get("placeholder"):
        raise ValueError("请先填好具体商品名。")
    return {"image": illustration(products[index]["name"], body, automatic=True)}


def product_image(body, apply=False):
    """Only a confirmed candidate can update an existing link. Never change its orders."""
    sid, index = body.get("id"), body.get("index")
    with LOCK:
        shop = lookup(sid)
        if not shop or type(index) is not int or not 0 <= index < len(shop["products"]):
            raise ValueError("请在已生成的店铺里选择商品。")
        product = shop["products"][index]
        if product.get("placeholder"):
            raise ValueError("请先填好具体款式。")
        key = (sid, index)
        if apply:
            pictures = dict(shop.get("productPictures", {}))
            if "draft" in body and body["draft"] is None:
                pictures.pop(str(index), None)
            else:
                candidate = ART_DRAFTS.get(key)
                if not candidate or candidate["draft"] != body.get("draft"):
                    raise ValueError("这张预览已失效，请重新生成。")
                pictures[str(index)] = candidate["image"]
            ART_DRAFTS.pop(key, None)
            shop["productPictures"] = pictures
            return {"productPictures": pictures}

    # Give a saved item its own review token even when reusing a live sketch.
    image = illustration(product["name"], body, automatic=body.get("auto") is True)
    candidate = {"draft": secrets.token_urlsafe(16), "image": image}
    with LOCK:
        if lookup(sid) is not shop:
            raise ValueError("店铺已失效，请重新生成。")
        ART_DRAFTS[key] = candidate
        ART_DRAFTS.move_to_end(key)
        while len(ART_DRAFTS) > 12:
            ART_DRAFTS.popitem(last=False)
    return candidate


class ShopServer(ThreadingHTTPServer):
    # A desktop and phone page can request scripts and artwork together.
    request_queue_size = 32


class Handler(BaseHTTPRequestHandler):
    server_version = "Market/1"

    def log_message(self, *args):
        pass

    def session_cookie(self, name):
        jar = SimpleCookie()
        try:
            jar.load(self.headers.get("Cookie",""))
        except CookieError:
            return None
        if name in jar and re.fullmatch(r"[a-zA-Z0-9_-]{32}",jar[name].value):
            return jar[name].value
        return None

    def browser(self):
        name = "market30_" + str(self.server.server_port)
        session = self.session_cookie(name)
        if session:
            return session
        if not hasattr(self, "new_session"):
            self.new_session = (name, secrets.token_urlsafe(24))
        return self.new_session[1]

    def enter_studio(self):
        # Local demo: each browser visiting the seller page may manage the same
        # stalls. Never replace the separate visitor cookie used for pickup orders.
        with LOCK:
            if not hasattr(self.server, "studio_session"):
                self.server.studio_session = secrets.token_urlsafe(24)
            self.new_session = ("market30_studio_" + str(self.server.server_port), self.server.studio_session)

    def seller(self):
        session = self.session_cookie("market30_studio_" + str(self.server.server_port))
        return bool(session and secrets.compare_digest(session, getattr(self.server,"studio_session","")))

    def publish(self, shop, source=None):
        saved = save(shop, source)
        if saved["id"] not in PRESETS:
            BOOK.bind(saved["id"], STUDIO_OWNER)
        return self.send(studio_view(saved))

    def send(self, data, kind="application/json", code=200):
        if not isinstance(data, bytes):
            data = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        if hasattr(self,"new_session"):
            name,session = self.new_session
            self.send_header("Set-Cookie",f"{name}={session}; Path=/api/; HttpOnly; SameSite=Strict")
        self.send_header("Content-Type", kind + ("" if kind.startswith("image/") else "; charset=utf-8"))
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'self' http://127.0.0.1:* http://localhost:*")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def allowed(self):
        port = self.server.server_port
        return self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}")

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self.allowed():
            return self.send({"error": "请用本机地址打开。"}, code=403)
        path = urlsplit(self.path).path
        if path in ("/", "/seller", "/seller/", "/index.html"):
            if (self.command == "GET" and self.headers.get("Sec-Fetch-Dest","document") in ("document","iframe")
                    and self.headers.get("Sec-Fetch-Site") != "cross-site"):
                self.enter_studio()
            path = "/index.html"
        elif re.fullmatch(r"/s/[A-Za-z0-9_-]+", path):
            path = "/customer.html"
        if path in ASSETS:
            return self.send((STATIC / path[1:]).read_bytes(), ASSETS[path])
        if path == "/api/samples":
            if not self.seller():
                return self.send(SELLER_ONLY,code=403)
            return self.send({"shops": [studio_view(s) for s in PRESETS.values()], "cloud": cloud.enabled(),
                              "images": cover.enabled(), "localArt": bool(product_art.runtime()), "liveArt": True,
                              "productModel": cover.MODEL if cover.enabled() else None})
        if path == "/api/studio/links":
            if not self.seller():
                return self.send(SELLER_ONLY,code=403)
            with LOCK:
                shops = [*reversed(STORES.values()), *PRESETS.values()]
                links = [dict(id=s["id"], name=s["name"], place=s["place"], open=s["id"] not in CLOSED,
                              products=len(s["products"]), topics=len(s.get("topics",[]))) for s in shops]
            return self.send({"links":links})
        image = re.fullmatch(r"/api/images/([A-Za-z0-9_-]+)", path)
        if image:
            if not self.seller():
                return self.send(SELLER_ONLY,code=403)
            with LOCK:
                found = IMAGES.get(image[1])
            if found:
                return self.send(found[1], found[0])
        route = re.fullmatch(r"/api/(shops|qr|wishes|access|store-cover|studio|studio/wishes)/([A-Za-z0-9_-]+)", path)
        if route:
            action,sid = route.groups()
            if action.startswith("studio") and not self.seller():
                return self.send(SELLER_ONLY,code=403)
            shop = lookup(route[2])
            if shop:
                if action == "studio":
                    return self.send(studio_view(shop))
                with LOCK:
                    opened = sid not in CLOSED
                if action == "access":
                    return self.send({"open":opened})
                if not opened and action != "studio/wishes":
                    return self.send(PAUSED,code=423)
                if action == "store-cover":
                    with LOCK:
                        found = IMAGES.get(shop.get("cover"))
                    if found:
                        return self.send(found[1],found[0])
                    return self.send({"error":"图片已失效。"},code=404)
                if action in ("wishes","studio/wishes"):
                    try:
                        return self.send(wish_count(route[2], self.browser()))
                    except ValueError as exc:
                        return self.send({"error":str(exc)},code=404)
                if action == "qr":
                    base = getattr(self.server, "market_origin", "http://" + self.headers['Host'])
                    url = f"{base}/s/{shop['id']}"
                    return self.send(qr.png(url), "image/png")
                self.browser()
                return self.send(dict(customer_view(shop), cloud=cloud.enabled()))
        self.send({"error": "未找到店铺，可能已重启服务或链接已失效。"}, code=404)

    def do_POST(self):
        origin = self.headers.get("Origin")
        if not self.allowed() or (origin and origin != "http://" + self.headers.get("Host", "")):
            return self.send({"error": "仅接受本机同源请求。"}, code=403)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if self.headers.get_content_type() != "application/json" or not 0 < length <= 8192:
                raise ValueError("请使用有效的 JSON 提交，最多 8 KB。")
            body = json.loads(self.rfile.read(length).decode())
            if not isinstance(body, dict):
                raise ValueError("请求格式错误。")
            private = self.path in ("/api/studio","/api/access","/api/interview","/api/shops","/api/cover",
                                    "/api/product-art","/api/product-art/apply","/api/product-art/preview",
                                    "/api/cover/apply","/api/studio/ask","/api/orders/manage",
                                    "/api/orders/update","/api/orders/breaks")
            if private and (origin != "http://" + self.headers["Host"] or not self.seller()):
                return self.send(SELLER_ONLY,code=403)
            if self.path == "/api/studio":
                return self.send({"seller":True})
            if self.path == "/api/product-art/preview":
                return self.send(preview_items(body))
            if self.path in ("/api/product-art", "/api/product-art/apply"):
                return self.send(product_image(body, apply=self.path.endswith("/apply")))
            if self.path == "/api/access":
                sid, opened = body.get("id"), body.get("open")
                with LOCK:
                    if not lookup(sid) or type(opened) is not bool:
                        raise ValueError("请确认店铺和访问状态。")
                    if opened:
                        CLOSED.discard(sid)
                    else:
                        CLOSED.add(sid)
                return self.send({"open":opened})
            if self.path == "/api/interview":
                # Prepare questions locally. No external call or saved shop until confirmation.
                shop = build(body.get("lines"), body.get("profile"))
                return self.send({"name": shop["name"], "questions": interview.questions(shop),
                                  "profile": shop["profile"]})
            if self.path == "/api/shops":
                source = body.get("source")
                if source is not None and not lookup(source):
                    raise ValueError("原店铺链接已失效，请刷新后再试。")
                shop = with_cover(build(body.get("lines"), body.get("profile")), body.get("cover"), body.get("focus", 50))
                return self.publish(cloud.resolve(shop, body),source)
            if self.path == "/api/cover":
                if origin != "http://" + self.headers["Host"] or not lookup(body.get("id")):
                    return self.send({"error": "请在本机工作台为已生成的店铺更换店面图。"}, code=403)
                image_id = save_cover(cover.generate(body))
                return self.send({"cover": image_id, "model": cover.MODEL})
            if self.path == "/api/cover/apply":
                shop = lookup(body.get("id"))
                if not shop:
                    raise ValueError("店铺已失效，请重新生成。")
                return self.publish(with_cover(shop, body.get("cover"), body.get("focus", 50)),shop["id"])
            if self.path == "/api/wishes":
                if origin != "http://" + self.headers["Host"]:
                    return self.send({"error":"仅本机网页可以登记心愿。"},code=403)
                if type(body.get("wanted")) is not bool or not isinstance(body.get("id"),str):
                    raise ValueError("请重新选择是否希望摊主再来。")
                with LOCK:
                    if body["id"] in CLOSED:
                        return self.send(PAUSED,code=423)
                    result = wish_count(body["id"],self.browser(),body["wanted"])
                return self.send(result)
            if re.fullmatch(r"/api/orders/(options|create|mine|cancel|manage|update|breaks)",self.path):
                if origin != "http://" + self.headers["Host"]:
                    return self.send({"error":"仅本机网页可以操作预订。"},code=403)
                shop = lookup(body.get("id"))
                if not shop:
                    return self.send({"error":"预订链接已失效，请重新打开店铺。"},code=404)
                action = self.path.split("/")[-1]
                with LOCK:
                    if not private and shop["id"] in CLOSED:
                        return self.send(PAUSED,code=423)
                    result = BOOK.handle(action, shop, STUDIO_OWNER if private else self.browser(), body)
                return self.send(result)
            if self.path in ("/api/ask", "/api/studio/ask"):
                shop = lookup(body.get("id"))
                if not shop:
                    return self.send({"error": "店铺链接已失效，请重新生成。"}, code=404)
                if not private and not studio_view(shop)["open"]:
                    return self.send(PAUSED,code=423)
                if not isinstance(body.get("question"), str):
                    raise ValueError("请填写问题。")
                draft = BOOK.answer(shop, body["question"], body.get("focus"))
                result = draft or cloud.resolve(shop, body, body["question"])
                if not private and not studio_view(shop)["open"]:
                    return self.send(PAUSED,code=423)
                return self.send(result)
            self.send({"error": "路径不存在。"}, code=404)
        except (UnicodeError, json.JSONDecodeError, RecursionError):
            self.send({"error": "请求格式错误。"}, code=400)
        except interview.ProfileError as exc:
            self.send({"error": str(exc), "field": exc.key}, code=400)
        except ValueError as exc:
            self.send({"error": str(exc)}, code=400)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="街角开店 · 本机演示")
    parser.add_argument("--port", type=int, default=8730)
    args = parser.parse_args()
    with ShopServer(("127.0.0.1", args.port), Handler) as server:
        print(f"街角开店  http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
