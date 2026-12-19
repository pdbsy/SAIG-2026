"""Start one loopback-only application. No installation, remote probes or child servers."""
import argparse
import errno
import getpass
import http.client
import os
from pathlib import Path
import platform
import sys
import threading
import warnings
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
    if args.offline:
        for name in KEYS:
            os.environ.pop(name, None)
    for name in KEYS:
        value = os.getenv(name, "").strip()
        if value and (not value.isascii() or not value.isprintable() or " " in value):
            raise ValueError(f"{name} 格式异常，请清除空白和非英文字符。")
        if value:
            os.environ[name] = value
        else:
            os.environ.pop(name, None)
    if not any(os.getenv(k) for k in KEYS) and not (args.check or args.offline):
        if sys.stdin.isatty() and sys.stderr.isatty():
            print("云端仅限 llm.markyin.com，使用可能计费。仅输入自己的授权，关闭后不保存。")
            with warnings.catch_warnings():
                warnings.simplefilter("error", getpass.GetPassWarning)
                try:
                    value = getpass.getpass("API Key（隐藏输入，直接回车跳过云端） ").strip()
                except (EOFError, getpass.GetPassWarning, OSError):
                    value = ""
                    print("终端不支持安全输入，已跳过。")
            if value:
                if not value.isascii() or not value.isprintable() or " " in value:
                    raise ValueError("授权格式异常，请重新启动并检查输入。")
                os.environ["SAIG_API_KEY"] = value
    enabled = any(os.getenv(k) for k in KEYS)
    os.environ["SAIG_ENABLE_CLOUD"] = "1" if enabled else "0"
    print("云端授权仅检查是否提供，启动不发起推理。")
    if not enabled:
        print("未配置 API Key，仍可手写与密封，云端润色和配图不可用。如需云端，请重新双击启动并输入授权。")


def check():
    missing = [name for name in RESOURCES if not (ROOT/name).is_file() or not (ROOT/name).stat().st_size]
    if missing:
        raise ValueError("缺少文件，请完整解压后重试。缺失 " + "、".join(missing))
    import server
    if os.getenv("SAIG_IMAGE_API_KEY") and not os.getenv("SAIG_API_KEY"):
        raise ValueError("配图需先用文本模型提炼场景，请同时配置 SAIG_API_KEY。")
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
    env = {k: v for k, v in os.environ.items() if not k.startswith("SAIG_")}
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
    parser.add_argument("--offline", action="store_true", help="忽略云端授权并跳过输入")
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
        print("基础环境检查通过。可选模型仅检查文件，不加载权重。")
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
