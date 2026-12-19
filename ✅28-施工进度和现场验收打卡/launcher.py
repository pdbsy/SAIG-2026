"""Independent local web launcher, Python 3.11+. No package installation required."""
import argparse
import errno
import http.client
import os
from pathlib import Path
import platform
import sys
from threading import Thread
import webbrowser

ROOT = Path(__file__).resolve().parent
HOST = "127.0.0.1"
DEFAULT_PORT = 8728
REQUIRED = (
    "server.py",
    "local_model.py",
    "field.py",
    "web/AF-Crayon-NOTICE.txt",
    "web/OFL-Xiaolai.txt",
    "web/af-crayon-hand.woff2",
    "web/af-frame.svg",
    "web/af-rule.svg",
    "web/app.mjs",
    "web/appearance.css",
    "web/appearance.js",
    "web/art.mjs",
    "web/icons.mjs",
    "web/index.html",
    "web/inspection.mjs",
    "web/site.svg",
    "web/storage.mjs",
    "web/style.css",
)


class SetupError(Exception):
    pass


def check():
    if sys.version_info < (3, 11):
        raise SetupError("请安装 Python 3.11 或更高版本。")
    print(f"{platform.system()} · Python {platform.python_version()} · 标准库运行")
    for name in REQUIRED:
        file = ROOT / name
        if not file.is_file() or not file.stat().st_size:
            raise SetupError(f"缺少 {name}，请完整解压后重试。")
        if name.endswith(".py"):
            compile(file.read_bytes(), name, "exec")
        if name.endswith(".woff2") and not file.read_bytes().startswith(b"wOF2"):
            raise SetupError(f"字体 {name} 无效，请重新解压。")
    import local_model
    print("本机 Qwen 7B 文件已检测到，推理需另行验证。" if local_model.available()
          else "可选本机模型未就绪，仍可使用图像比对与人工验收。")


def configure_cloud(enabled):
    import getpass
    import warnings
    key = os.environ.pop("SAIG_API_KEY", "").strip()
    os.environ.pop("SAIG_CLOUD_ENABLED", None)
    if not enabled:
        print("云端已关闭，可选试用请用 --cloud 启动。")
        return
    if not key:
        if not sys.stdin.isatty():
            raise SetupError("未配置云端授权，请在交互终端使用 --cloud 或提供服务端 SAIG_API_KEY。")
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            try:
                key = getpass.getpass("比赛服务 API Key（隐藏输入，仅限本次运行） ").strip()
            except (getpass.GetPassWarning, EOFError, OSError):
                raise SetupError("无法安全隐藏输入，请改用交互终端。") from None
    if not key or not all(33 <= ord(c) <= 126 for c in key):
        raise SetupError("缺少有效授权，请重新输入无空格的 API Key。")
    import server
    server.session_key = key
    os.environ["SAIG_CLOUD_ENABLED"] = "1"
    print("已配置授权，尚未联网验证。点击云端示例会消耗额度。")



def bind(handler, port):
    from http.server import ThreadingHTTPServer
    try:
        return ThreadingHTTPServer((HOST, port), handler)
    except OSError as exc:
        if exc.errno != errno.EADDRINUSE and getattr(exc, "winerror", None) != 10048:
            raise
        print(f"端口 {port} 已占用，自动选择空闲端口。")
        return ThreadingHTTPServer((HOST, 0), handler)


def run():
    parser = argparse.ArgumentParser(description="施工进度和现场验收打卡")
    parser.add_argument("--check", action="store_true", help="检查环境后退出")
    parser.add_argument("--no-browser", action="store_true", help="只显示访问地址")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="指定端口，0 表示自动选择")
    parser.add_argument("--cloud", action="store_true", help="启用固定虚构文本的云端示例")
    parser.add_argument("--team", action="store_true", help="打开打卡员和负责人两个临时演练页")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        raise SetupError("端口应在 0 到 65535 之间。")
    os.chdir(ROOT)
    os.environ.pop("SAIG_TENANT", None)
    check()
    if args.check:
        import hashlib
        weights = ROOT / ".local-llm" / "coder7.gguf"
        if weights.is_file():
            with weights.open("rb") as stream:
                if hashlib.file_digest(stream, "sha256").hexdigest() != "509287f78cb4d4cf6b3843734733b914b2c158e43e22a7f4bf5e963800894d3c":
                    raise SetupError("本机权重与说明中的版本不符，请核对来源或移出可选模型目录。")
    import server
    pages = [("施工进度和现场验收打卡", None)]

    if args.team:
        if args.cloud:
            raise SetupError("双岗位仅限离线，请去掉 --cloud。")
        from field import Field
        server.field = Field(rehearsal=True)
        pages = [("打卡员", "worker"), ("负责人", "reviewer")]
    configure_cloud(args.cloud)
    if args.check:
        print("环境检查通过，未启动服务或调用模型。")
        return
    running = []
    try:
        for label, actor in pages:
            httpd = bind(server.Handler, args.port if not running else 0)
            httpd.actor = actor
            thread = Thread(target=httpd.serve_forever, args=(0.15,), daemon=True)
            thread.start()
            running.append((httpd, thread))
            conn = http.client.HTTPConnection(HOST, httpd.server_port, timeout=5)
            try:
                conn.request("GET", "/")
                reply = conn.getresponse()
                if reply.status != 200 or b"</html>" not in reply.read().lower():
                    raise SetupError("首页未能加载，请检查文件完整性。")
            finally:
                conn.close()
            url = f"http://{HOST}:{httpd.server_port}/"
            print(f"{label} 已就绪  {url}", flush=True)
            if not args.no_browser:
                try:
                    opened = webbrowser.open_new_tab(url)
                except (webbrowser.Error, OSError):
                    opened = False
                if not opened:
                    print("请复制上面的地址到浏览器打开。")
        print("按 Ctrl+C 停止本次服务。", flush=True)
        while all(t.is_alive() for _, t in running):
            running[0][1].join(0.5)
        raise SetupError("网页服务已中断，请重新启动。")
    finally:
        for httpd, thread in reversed(running):
            httpd.shutdown()
            httpd.server_close()
            thread.join()


if __name__ == "__main__":
    try:
        run()
    except KeyboardInterrupt:
        print("\n本次启动已停止。")
    except SetupError as error:
        sys.exit(f"启动失败 · {error}")
    except (OSError, http.client.HTTPException):
        sys.exit("启动失败 · 请检查文件读取权限及本机网络，或指定 --port 0 重试。")
    except (ImportError, SyntaxError):
        sys.exit("启动失败 · 请安装完整版 Python 3.11+ 并重新完整解压。")
