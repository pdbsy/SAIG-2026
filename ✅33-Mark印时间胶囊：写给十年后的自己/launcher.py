"""Start one loopback-only application. No installation, remote probes or child servers."""
import argparse
import errno
import http.client
import os
from pathlib import Path
import platform
import sys
import threading
import subprocess

ROOT = Path(__file__).resolve().parent
PORT = 8733
PAGES = [('写信', '/'), ('取信', '/retrieve'), ('密封记录', '/archive')]
RESOURCES = """
cloud_guide.py
cloud_image.py
launcher.py
local_asr_worker.py
local_image.py
local_image_worker.py
local_letter.py
local_voice.py
server.py
static/AF-Crayon-NOTICE.txt
static/OFL-Xiaolai.txt
static/af-crayon-hand.woff2
static/af-frame.svg
static/af-rule.svg
static/app.js
static/appearance.css
static/appearance.js
static/audio/question-1.wav
static/audio/question-2.wav
static/audio/question-3.wav
static/audio/question-4.wav
static/audio/question-5.wav
static/audio/question-6.wav
static/audio/question-7.wav
static/audio/voice_model.json
static/index.html
static/local_recorder.js
static/style.css
""".split()
KEYS = ['SAIG_API_KEY', 'SAIG_IMAGE_API_KEY']
HOST = "127.0.0.1"


def configure(args):
    if args.check:
        return
    value = (os.getenv("SAIG33_API_KEY") or os.getenv("SAIG_API_KEY", "")).strip()
    if value:
        os.environ["SAIG_API_KEY"] = value
    else:
        os.environ.pop("SAIG_API_KEY", None)
    image_key = os.getenv("SAIG33_IMAGE_API_KEY", "").strip()
    if image_key:
        os.environ["SAIG_IMAGE_API_KEY"] = image_key
    for name in KEYS:
        supplied = os.getenv(name, "").strip()
        if supplied and (not supplied.isascii() or not supplied.isprintable() or " " in supplied):
            raise ValueError(f"{name} 格式异常，请清除空白后重启。")
        if supplied:
            os.environ[name] = supplied
        else:
            os.environ.pop(name, None)
    enabled = any(os.getenv(k) for k in KEYS)
    os.environ["SAIG_ENABLE_CLOUD"] = "1" if enabled else "0"
    print("云端授权仅检查服务端配置，启动不调用模型。")
    if not enabled:
        print("未配置 API Key。请在服务端配置比赛授权并重启，再使用模型功能。")


def check():
    missing = [name for name in RESOURCES if not (ROOT/name).is_file() or not (ROOT/name).stat().st_size]
    if missing:
        raise ValueError("缺少文件，请完整解压后重试。缺失 " + "、".join(missing))
    import server
    import sqlite3
    import local_voice
    print("SQLite", sqlite3.sqlite_version, "本地录音转写", local_voice.ready(),
          "本地配图", server.local_image.status()["available"])
    print("信稿授权", server.CloudGuide.from_environment().letter_status()["available"],
          "配图需同时具备文本与图片授权", server.CloudImage.from_environment().status()["available"])
    if os.getenv("SAIG_CLOUD_MODEL", "qwen3.8-flash") not in ("qwen3.8-flash", "qwen4-max"):
        raise ValueError("请取消 SAIG_CLOUD_MODEL 覆盖或使用支持的引导模型。")
    return server


def create(server, port):
    return server.CapsuleServer((HOST, port), ROOT / "capsules.local.sqlite3")


def open_pages(urls):
    # Browser helper processes must never inherit application credentials.
    env = {k: v for k, v in os.environ.items() if not k.startswith("SAIG")}
    for url in urls:
        try:
            result = subprocess.run(
                [sys.executable, "-I", "-B", "-c",
                 "import sys, webbrowser; sys.exit(not webbrowser.open_new_tab(sys.argv[1]))", url],
                env=env, timeout=12, stderr=subprocess.DEVNULL)
            if not result.returncode:
                continue
        except (OSError, subprocess.TimeoutExpired):
            pass
        print("浏览器未自动打开，请复制上方地址。")


def main():
    parser = argparse.ArgumentParser(description="Mark印时间胶囊：写给十年后的自己")
    parser.add_argument("--check", action="store_true", help="仅检查环境，不启动、不联网")
    parser.add_argument("--no-browser", action="store_true", help="不打开浏览器")
    def port_number(value):
        if not value.isascii() or not value.isdigit() or len(value) > 5:
            raise argparse.ArgumentTypeError("端口请填写 0 至 65535 的整数。")
        return int(value)

    parser.add_argument("--port", type=port_number, default=PORT, help="本地端口，0 自动分配")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        raise ValueError("端口须为 0 至 65535。")
    os.chdir(ROOT)
    print("Mark印时间胶囊：写给十年后的自己", platform.system(), platform.machine(), "Python", platform.python_version())
    if sys.version_info < (3, 11):
        raise ValueError("请安装 Python 3.11 或更高版本。")
    configure(args)
    server = check()
    if args.check:
        print("基础环境检查通过。未发起模型请求。")
        return
    try:
        site = create(server, args.port)
    except OSError as exc:
        if exc.errno != errno.EADDRINUSE and getattr(exc, "winerror", None) != 10048:
            raise
        print(f"端口 {args.port} 已占用，改用系统分配的空闲端口。")
        site = create(server, 0)
    with site:
        worker = threading.Thread(target=site.serve_forever, daemon=True)
        worker.start()
        try:
            origin = f"http://{HOST}:{site.server_port}"
            for title, path in PAGES:
                conn = http.client.HTTPConnection(HOST, site.server_port, timeout=6)
                try:
                    conn.request("GET", path)
                    response = conn.getresponse()
                    if response.status != 200 or b"<html" not in response.read().lower():
                        raise ValueError(f"{title} 页面加载失败，请检查静态文件。")
                finally:
                    conn.close()
                print(title, origin + path, flush=True)
            print("服务已就绪，保持终端打开。按 Ctrl+C 停止。", flush=True)
            if not args.no_browser:
                open_pages([origin + path for _, path in PAGES])
            worker.join()
        finally:
            site.shutdown()
            import local_voice
            local_voice.close()
            server.local_image.close()
            print("本次服务已停止。")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except ValueError as exc:
        sys.exit(str(exc))
    except ImportError as exc:
        sys.exit(f"缺少模块 {exc.name}，请完整解压并安装带标准库的 Python 3.11+。")
    except PermissionError:
        sys.exit("访问被拒，请解压至可写文件夹，并尝试 --port 0。")
    except Exception as exc:
        sys.exit(f"启动失败（{type(exc).__name__}），请检查文件完整性、目录写权限和本机网络设置。")
