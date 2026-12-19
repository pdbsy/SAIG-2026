"""Local-only web service. No logs of interview data, credentials or model responses."""
import argparse
from collections import deque
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading
from urllib.parse import urlsplit

import cloud
import consult
from diagnosis import plan
from interview import MODEL, QUESTIONS, SAMPLES
from report_html import render_report

STATIC=Path(__file__).resolve().parent/"static"
ASSETS={"/":("index.html","text/html"),"/static/index.html":("index.html","text/html"),
        "/static/style.css":("style.css","text/css"),"/static/af-crayon-hand.woff2": ("af-crayon-hand.woff2", "font/woff2"), "/static/af-frame.svg": ("af-frame.svg", "image/svg+xml"), "/static/af-rule.svg": ("af-rule.svg", "image/svg+xml"),
          "/static/appearance.js": ("appearance.js", "text/javascript"), "/static/appearance.css": ("appearance.css", "text/css"),
        "/static/app.js":("app.js","text/javascript")}
MAX_BODY=48*1024
EXAMPLES = {
    "/examples/"+sample["id"]: STATIC.parent/"examples"/f"{i:02d}.html"
    for i,sample in enumerate(SAMPLES,1)
}


REPLAY=STATIC.parent/"examples"/"exhibition.json"
EXAMPLES["/examples/exhibition"]=STATIC.parent/"examples"/"07.html"


def encode(obj):
    return json.dumps(obj,ensure_ascii=False,sort_keys=True,allow_nan=False,separators=(",",":")).encode()


class Site(ThreadingHTTPServer):
    # Allow concurrent first loads from the desktop and phone pages.
    request_queue_size = 32

    def __init__(self, port):
        self.signatures=deque(maxlen=256)
        self.lock=threading.Lock()
        super().__init__(("127.0.0.1",port),Handler)


class Handler(BaseHTTPRequestHandler):
    timeout=12

    def log_message(self,*args):
        pass

    def send(self,raw,typ="application/json",status=200,attachment=False):
        self.send_response(status)
        self.send_header("Content-Type",typ+"; charset=utf-8")
        self.send_header("Content-Length",str(len(raw)))
        self.send_header("Cache-Control","no-store")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Content-Security-Policy","default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:")
        if attachment:
            self.send_header("Content-Disposition",'attachment; filename="SAIG-31-diagnosis.html"')
        self.end_headers()
        self.wfile.write(raw)

    def error(self,status,message):
        self.send(encode({"error":message}),status=status)

    def local(self):
        host=self.headers.get("Host")
        return host in {f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"}

    def do_GET(self):
        if not self.local():
            return self.error(403,"仅限本机。")
        path=urlsplit(self.path).path
        if path=="/api/config":
            samples=[]
            for item in SAMPLES:
                url="/examples/"+item["id"]
                samples.append({**item,"preview":url} if EXAMPLES[url].is_file() else item)
            config=dict(archive=hasattr(self.server,"store"),questions=QUESTIONS,samples=samples,model=MODEL,cloudAvailable=cloud.ready())
            if REPLAY.is_file() and EXAMPLES["/examples/exhibition"].is_file():
                recording=json.loads(REPLAY.read_text(encoding="utf-8"))
                config["replay"]={k:recording[k] for k in ("dialogue","responses")}
            return self.send(encode(config))
        if path in EXAMPLES and EXAMPLES[path].is_file():
            return self.send(EXAMPLES[path].read_bytes(),"text/html")
        if path=="/favicon.ico":
            return self.send(b"",status=204)
        if path in ASSETS:
            name,mime=ASSETS[path]
            if (STATIC/name).is_file():
                return self.send((STATIC/name).read_bytes(),mime)
        self.error(404,"未找到页面。")

    def do_POST(self):
        if (not self.local() or self.headers.get("Origin")!="http://"+self.headers.get("Host","")
                or self.headers.get("Sec-Fetch-Site")=="cross-site"):
            return self.error(403,"请从本机诊断页面提交。")
        if self.path not in ("/api/report","/api/download","/api/dialogue"):
            return self.error(404,"接口不存在。")
        if (self.headers.get_content_type()!="application/json" or "Transfer-Encoding" in self.headers
                or len(self.headers.get_all("Content-Length",[]))!=1):
            return self.error(400,"请使用标准 JSON 提交。")
        try:
            size=int(self.headers["Content-Length"])
            if not 0<size<=MAX_BODY:
                return self.error(413,"提交内容过长。")
            body=json.loads(self.rfile.read(size))
            if not isinstance(body,dict):
                raise ValueError
            if self.path=="/api/download":
                if set(body)!={"report"}:
                    raise ValueError
                data=body["report"]
                digest=sha256(encode(data)).digest()
                with self.server.lock:
                    valid=(getattr(self,"actor",None),digest) in self.server.signatures
                if not valid:
                    return self.error(409,"报告内容已变化或服务已重启，请重新生成。")
                return self.send(render_report(data).encode(),"text/html",attachment=True)
            if self.path=="/api/dialogue" or "dialogue" in body:
                allowed = {"dialogue","mode"}
                if self.path=="/api/report" and type(body.get("searchPrices")) is bool:
                    allowed.add("searchPrices")
                if set(body)!=allowed or body["mode"]!="cloud":
                    return self.error(400,"请先确认本次云端访谈。")
                try:
                    if self.path=="/api/dialogue":
                        return self.send(encode(consult.ask(body["dialogue"])))
                    report=consult.diagnose(body["dialogue"],search_prices=body.get("searchPrices",False))
                except ValueError as exc:
                    return self.error(400,str(exc))
            else:
                if set(body)!={"answers","mode"} or body["mode"]!="cloud":
                    return self.error(400,"新报告需要 Qwen4-Max 模型生成。")
                try:
                    report=cloud.personalize(plan(body["answers"]))
                except ValueError as exc:
                    return self.error(400,str(exc))
            raw=encode(report)
            with self.server.lock:
                self.server.signatures.append((getattr(self,"actor",None),sha256(raw).digest()))
            return self.send(raw)
        except cloud.CloudError as exc:
            self.error(502,str(exc))
        except (ValueError, TypeError, RecursionError):
            self.error(400,"提交格式有误，请检查访谈答案。")
        except (ConnectionError, TimeoutError):
            pass


if __name__=="__main__":
    p=argparse.ArgumentParser(description="企业 AI 转型快速诊断")
    p.add_argument("--port",type=int,default=8731)
    with Site(p.parse_args().port) as server:
        print(f"企业 AI 转型快速诊断  http://127.0.0.1:{server.server_port}/  "+("模型已配置" if cloud.ready() else "模型授权待配置"),flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
