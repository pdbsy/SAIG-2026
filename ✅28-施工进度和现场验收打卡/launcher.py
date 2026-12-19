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
            raise SetupError(f"缺少 {name}，请补齐项目文件后重试。")
        if name.endswith(".py"):
            compile(file.read_bytes(), name, "exec")
        if name.endswith(".woff2") and not file.read_bytes().startswith(b"wOF2"):
            raise SetupError(f"字体 {name} 无效，请重新获取项目文件。")
    import local_model
    print("本机 Qwen 7B 文件已检测到，推理需另行验证。" if local_model.available()
          else "可选本机模型未就绪，仍可使用图像比对与人工验收。")


def workspace_key():
    """Use the shared credential loader only in the original development tree."""
    if sys.platform != "darwin" or ROOT.parts[-2:] != ("SAIG-60", "28"):
        return ""
    hub = ROOT.parents[1] / "演示中心"
    if not (hub / "cloud_service.py").is_file():
        return ""
    sys.path.insert(0, str(hub))
    try:
        from cloud_service import configuration
        env, _ = configuration("28", os.environ)
        return env["SAIG_API_KEY"]
    except (ImportError, RuntimeError, KeyError, ValueError):
        return ""
    finally:
        sys.path.pop(0)


def configure_cloud(*, offline=False, required=False):
    import getpass
    import server
    import warnings
    project_key = os.environ.pop("SAIG28_API_KEY", "").strip()
    shared_key = os.environ.pop("SAIG_API_KEY", "").strip()
    disabled = os.environ.get("SAIG_CLOUD_ENABLED") == "0"
    os.environ["SAIG_CLOUD_ENABLED"] = "0"
    server.session_key = None
    if offline or (disabled and not required):
        print("离线模式，比赛 API 已关闭。")
        return
    key = project_key or shared_key or workspace_key()
    if not key and sys.stdin.isatty():
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            try:
                hint = "必填" if required else "留空使用离线模式"
                key = getpass.getpass(f"比赛服务 API Key（隐藏输入，仅限本次运行，{hint}） ").strip()
            except (getpass.GetPassWarning, EOFError, OSError):
                print("无法安全隐藏输入，已跳过。")
    if not key:
        if required:
            raise SetupError("未配置比赛 API，请在交互终端启动或提供服务端授权。")
        print("比赛 API 未配置，本次离线运行。")
        return
    if not server.valid_key(key):
        raise SetupError("比赛 API 授权格式有误，请核对服务端设置。")
    server.session_key = key
    os.environ["SAIG_CLOUD_ENABLED"] = "1"
    print("虚构演练默认使用比赛 API，尚未联网验证。点击 API 生成建议或通报会消耗额度。")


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
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--cloud", action="store_true", help="要求配置比赛 API，无授权时停止启动")
    mode.add_argument("--offline", action="store_true", help="关闭比赛 API，跳过授权读取与输入")
    parser.add_argument("--team", action="store_true", help="打开打卡员和负责人两个临时演练页")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        raise SetupError("端口应在 0 到 65535 之间。")
    if args.team and args.cloud:
        raise SetupError("双岗位仅限离线，请去掉 --cloud。")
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
        print("环境检查通过，未启动服务或调用模型。")
        return
    import server
    pages = [("施工进度和现场验收打卡", None)]

    if args.team:
        from field import Field
        server.field = Field(rehearsal=True)
        pages = [("打卡员", "worker"), ("负责人", "reviewer")]
    configure_cloud(offline=args.offline or args.team, required=args.cloud)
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
        sys.exit("启动失败 · 请安装完整版 Python 3.11+ 并核对项目文件。")
