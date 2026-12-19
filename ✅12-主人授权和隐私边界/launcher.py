"""Run the self-contained web project on localhost. No pip packages."""
import argparse
import errno
import hashlib
import http.client
import os
from pathlib import Path
import platform
import subprocess
import sys
import threading
import time

ROOT = Path(__file__).resolve().parent
HOST = "127.0.0.1"
PROJECT = "12"
TITLE = "主人授权和隐私边界"
PAGES = [('主人', '/'), ('访客 · 小禾', '/guest')]
DEFAULT_PORT = 8712
MODELS = ('qwen3.8-flash',)
REQUIRED = (
    'launcher.py',
    'policy.py',
    'server.py',
    'static/AF-Crayon-NOTICE.txt',
    'static/OFL-Xiaolai.txt',
    'static/af-crayon-hand.woff2',
    'static/af-frame.svg',
    'static/af-rule.svg',
    'static/app.js',
    'static/appearance.css',
    'static/appearance.js',
    'static/guide.html',
    'static/index.html',
    'static/mark.svg',
    'static/river.svg',
    'static/style.css',
)


class SetupError(Exception):
    pass


def check_files():
    for name in REQUIRED:
        file = ROOT / name
        if file.resolve() != file or not file.is_file() or not file.stat().st_size:
            raise SetupError(f"缺少或无法读取 {name}，请完整解压项目。")
    sums = ROOT / "SHA256SUMS"
    if sums.exists():
        checked = set()
        for line in sums.read_text("ascii").splitlines():
            digest, _, name = line.partition("  ")
            f = ROOT / name
            if (f.resolve() != f or not f.is_relative_to(ROOT) or not f.is_file()
                    or name in checked or hashlib.sha256(f.read_bytes()).hexdigest() != digest):
                raise SetupError(f"{name} 校验失败，请重新解压，勿混用版本。")
            checked.add(name)
        if not set(REQUIRED).issubset(checked):
            raise SetupError("校验清单缺少运行文件。")
    import server  # 检查服务和本地模块是否齐全


def configure(cloud, checking):
    name = f"SAIG{PROJECT}_API_KEY"
    model = MODELS[0]
    key = os.getenv(name, "").strip() or os.getenv("SAIG_API_KEY", "").strip()
    if not key:
        print(f"未配置 {name} 或 SAIG_API_KEY。网页仍可打开，模型操作将提示配置后重启。")
        return
    if model not in MODELS:
        print("模型配置不受支持，模型操作需检查 SAIG_MODEL 后重启。")
        return
    if not key.isascii() or not key.isprintable() or " " in key:
        print("比赛接口凭据格式无效，请检查服务端配置后重启。")
        return
    os.environ["SAIG_API_KEY"] = key
    os.environ["SAIG_MODEL"] = model
    os.environ["SAIG_ENABLE_CLOUD"] = "1"
    print("比赛文本 API · " + model + " · 仅在网页主动操作时调用。")


def desktop_env():
    return {k: v for k, v in os.environ.items() if not k.upper().startswith(("SAIG", "NODE_"))}


def open_pages(urls):
    for i, url in enumerate(urls):
        if i:
            time.sleep(1.2)
        try:
            if sys.platform == "darwin":
                cmd = ["/usr/bin/open", url]
            elif os.name == "nt":
                cmd = ["rundll32.exe", "url.dll,FileProtocolHandler", url]
            else:
                cmd = ["xdg-open", url]
            subprocess.run(cmd, check=True, timeout=12, env=desktop_env(),
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except (OSError, subprocess.SubprocessError):
            print("无法自动打开页面，请按终端显示的地址访问。", flush=True)
            break


def ready(port, paths, show):
    base = f"http://{HOST}:{port}"
    for label, route in PAGES:
        conn = http.client.HTTPConnection(HOST, port, timeout=4)
        try:
            conn.request("GET", route.split("#")[0])
            reply = conn.getresponse()
            if reply.status != 200 or b"<html" not in reply.read().lower():
                raise SetupError(f"{label} 未就绪，检查网页资源后重新启动。")
        finally:
            conn.close()
    print("网页服务已就绪")
    for label, route in PAGES:
        if route == "/guest":
            print("访客页", base + route, "（需配对。如未自动打开，请由主人点“单独打开访客页”）")
        else:
            print(label, base + route)
    print("请保留本窗口，按 Ctrl+C 停止本次服务。", flush=True)
    if show:
        urls = [base + path for path in paths]
        threading.Thread(target=open_pages, args=(urls,), daemon=True).start()


def serve(port, show, cloud):
    import server
    try:
        service = server.make_server(port)
    except OSError as error:
        if error.errno != errno.EADDRINUSE and getattr(error, "winerror", None) != 10048:
            raise
        print(f"端口 {port} 已占用，自动选择空闲端口。")
        port = 0
        service = server.make_server(port)
    with service:
        paths = [path for label, path in PAGES]
        if show:
            paths = service.sessions.paired_links()
        worker = threading.Thread(target=service.serve_forever, args=(0.2,), daemon=True)
        worker.start()
        try:
            ready(service.server_port, paths, show)
            while worker.is_alive():
                worker.join(0.3)
            raise SetupError("服务意外停止，请重新启动。")
        finally:
            service.shutdown()
            worker.join()


def main():
    parser = argparse.ArgumentParser(description=TITLE)
    parser.add_argument("--check", action="store_true", help="检查文件和依赖，不启动服务，不调用 API")
    parser.add_argument("--no-browser", action="store_true", help="不打开浏览器")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="首选端口，0 表示自动分配")
    parser.add_argument("--cloud", action="store_true", help="兼容原云端启动参数，服务从环境读取比赛授权")
    args = parser.parse_args()
    try:
        if sys.version_info < (3, 11):
            raise SetupError("请安装 Python 3.11 或更高版本。")
        if not 0 <= args.port <= 65535:
            raise SetupError("端口应为 0 至 65535 的整数。")
        os.chdir(ROOT)
        print(TITLE, platform.system(), "Python", platform.python_version())
        check_files()
        configure(args.cloud, args.check)
        if args.check:
            print("检查通过，未联网，未验证云端额度和密钥有效性。")
            return 0
        serve(args.port, not args.no_browser, args.cloud)
    except KeyboardInterrupt:
        print("\n本次服务已停止。")
    except SetupError as error:
        print("启动检查失败：", error, file=sys.stderr)
        return 1
    except (ImportError, OSError, ValueError, SyntaxError, http.client.HTTPException, subprocess.SubprocessError):
        print("无法加载项目或监听本机端口，请完整解压，检查运行环境或使用 --port 0。", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
