"""Local, standard-library web launcher. Only an explicit --cloud enables paid requests."""
import argparse
import errno
import getpass
import hashlib
from http.client import HTTPConnection, HTTPException
import os
from pathlib import Path
import platform
import re
import subprocess
import sys
import threading
import warnings

ROOT = Path(__file__).resolve().parent
HOST = "127.0.0.1"
NUMBER = "17"
PAGES = [("顾客点单", "/"), ("店主后台", "/owner"), ("模拟后厨", "/kitchen")]
REQUIRED = (
    'agent.py',
    'hosted.py',
    'english.py',
    'launcher.py',
    'membership.py',
    'mobile.py',
    'prepare_dictation.py',
    'profiles/local.json',
    'profiles/shop.json',
    'providers.py',
    'relay.py',
    'scan.html',
    'scan.js',
    'server.py',
    'static/advice.js',
    'static/af-crayon-hand.woff2',
    'static/af-frame.svg',
    'static/af-rule.svg',
    'static/app.js',
    'static/appearance.css',
    'static/appearance.js',
    'static/art.js',
    'static/device-speech.js',
    'static/index.html',
    'static/language.js',
    'static/logo.svg',
    'static/members.css',
    'static/members.js',
    'static/pcm.js',
    'static/qr.js',
    'static/speech.js',
    'static/style.css',
    'static/voice-actions.js',
    'store.py',
    'tiny.py',
)


class SetupError(Exception):
    pass


def check_files():
    for name in REQUIRED:
        path = ROOT / name
        if not path.is_file() or not path.stat().st_size:
            raise SetupError(f"缺少 {name}，请重新完整解压。")
    # A release includes checksums. The development tree can run before packaging.
    manifest = ROOT / "SHA256SUMS"
    if manifest.is_file():
        checked = set()
        for line in manifest.read_text(encoding="ascii").splitlines():
            digest, _, name = line.partition("  ")
            path = ROOT / name
            if (not re.fullmatch(r"[0-9a-f]{64}", digest) or name in checked
                    or not path.resolve().is_relative_to(ROOT) or not path.is_file()
                    or hashlib.sha256(path.read_bytes()).hexdigest() != digest):
                raise SetupError("文件校验失败，请重新下载完整项目，或核对本地修改。")
            checked.add(name)
        if not checked.issuperset(REQUIRED):
            raise SetupError("文件清单不完整，请重新下载。")


def authorize(check):
    name = f"SAIG{NUMBER}_API_KEY"
    key = (os.getenv(name) or os.getenv("SAIG_API_KEY") or "").strip()
    model = os.getenv(f"SAIG{NUMBER}_MODEL") or os.getenv("SAIG_CHAT_MODEL", "qwen3.8-flash")
    if model not in ("qwen3.8-flash", "qwen4-max"):
        raise SetupError("模型可选 qwen3.8-flash 或 qwen4-max。")
    if not key and not check and sys.stdin.isatty():
        print("仅输入比赛网关的个人授权，输入隐藏，仅本次运行有效。按 Ctrl+C 取消。")
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error", getpass.GetPassWarning)
                key = getpass.getpass("SAIG API Key > ").strip()
        except (EOFError, getpass.GetPassWarning):
            raise SetupError("当前终端不能隐藏输入。请换用系统终端。") from None
    if not key:
        raise SetupError(f"未配置 {name} 或 SAIG_API_KEY。请在交互终端用 --cloud 启动并隐藏输入，或去掉 --cloud。")
    if not re.fullmatch(r"[!-~]{1,512}", key) or key.lower().startswith(("sk-proj-", "sk-svcacct-", "sk-admin-")):
        raise SetupError("授权格式不适用于比赛网关，请检查后重试。")
    os.environ[name] = key
    os.environ[f"SAIG{NUMBER}_MODEL"] = model
    print(f"云端配置格式通过，模型 {model}。未联网验证授权。实际使用可能计费。")


def bind(port, cloud, database=None):
    import server

    def create(chosen):
        return server.make_server(chosen, database)
    try:
        return create(port)
    except OSError as exc:
        if exc.errno != errno.EADDRINUSE and getattr(exc, "winerror", None) != 10048:
            raise
        print(f"端口 {port} 已占用，自动分配新端口，原服务保持运行。")
        return create(0)


def open_pages(urls):
    # Give the browser a small, credential-free environment.
    keep = {"PATH","HOME","USER","LOGNAME","LANG","LC_ALL","SYSTEMROOT","WINDIR","APPDATA",
            "LOCALAPPDATA","TEMP","TMP","TMPDIR","USERPROFILE","DISPLAY","XDG_RUNTIME_DIR",
            "DBUS_SESSION_BUS_ADDRESS","WAYLAND_DISPLAY"}
    env = {k:v for k,v in os.environ.items() if k.upper() in keep}
    code = "import sys,webbrowser; sys.exit(not all([webbrowser.open_new_tab(p) for p in sys.argv[1:]]))"
    try:
        subprocess.run([sys.executable,"-I","-B","-c",code,*urls],env=env,timeout=20,check=True)
    except (OSError, subprocess.SubprocessError):
        print("自动打开失败。请点击上方链接。", flush=True)


def serve(http, check, browser):
    port = http.server_port
    started = threading.Thread(target=http.serve_forever, args=(0.15,), daemon=True)
    started.start()
    try:
        for _, path in PAGES + [("数据", "/api/menu")]:
            conn = HTTPConnection(HOST, port, timeout=5)
            try:
                conn.request("GET", path)
                res = conn.getresponse()
                if res.status != 200 or not res.read():
                    raise SetupError("页面或数据未就绪，请检查文件与端口。")
            finally:
                conn.close()
        if check:
            print("检查通过，网页和数据已就绪。测试服务随即停止。", flush=True)
            return
        urls = []
        for label, path in PAGES:
            urls.append(f"http://{HOST}:{port}{path}")
            print(label, urls[-1], flush=True)
        print("网页已就绪。保留此窗口，按 Ctrl+C 停止本次服务。", flush=True)
        if browser:
            threading.Thread(target=open_pages, args=(urls,), daemon=True).start()
        started.join()
    finally:
        http.shutdown()
        started.join()


def main():
    parser = argparse.ArgumentParser(description="扫码点单智能体")
    parser.add_argument("--check", action="store_true", help="临时启动、自检后退出，不访问云端")
    parser.add_argument("--no-browser", action="store_true", help="只打印网址")
    parser.add_argument("--port", type=int, default=8717, help="本机端口，0 表示自动分配")
    parser.add_argument("--cloud", action="store_true", help="显式启用比赛网关，按使用量计费")
    parser.add_argument("--db", type=Path, default=ROOT / "demo.sqlite3", help="指定本店数据库路径")
    args = parser.parse_args()
    if sys.version_info < (3,10):
        raise SetupError("请安装 Python 3.10 或更新版本。")
    if not 0 <= args.port <= 65535:
        raise SetupError("端口应在 0 到 65535 之间。")
    print("扫码点单智能体", platform.system(), "Python", platform.python_version())
    if "SAIG_TENANT" in os.environ:
        raise SetupError("独立启动器不接受托管身份，请使用独立的本机环境。")
    check_files()
    import sqlite3
    import tempfile
    os.environ["SAIG17_PROVIDER"] = "cloud" if args.cloud else ("presets" if os.getenv("SAIG17_PROVIDER") == "presets" else "local")
    import server
    optional = [file for file in server.DESKTOP_FILES if not (server.DICTATION / file).is_file()]
    print("未启用可选桌面离线语音，可用键盘或设备听写。" if optional else "已找到桌面离线语音资源。")
    if args.cloud:
        authorize(args.check)
    else:
        print("使用本地意图分类器和菜单规则，无需密钥。启用比赛云端可用 --cloud。")
    try:
        with tempfile.TemporaryDirectory() as temp:
            db = Path(temp) / "check.sqlite3" if args.check else args.db
            with bind(args.port, args.cloud, db) as http:
                serve(http, args.check, not args.no_browser)
    except sqlite3.Error:
        raise SetupError("数据库不可用。请检查目录权限或以 --db 指向可写的新文件。") from None


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\n已停止。")
    except SetupError as exc:
        sys.exit(str(exc))
    except ImportError:
        sys.exit("缺少运行模块。请安装完整版 Python 3.10+ 并完整解压项目。")
    except (OSError, HTTPException):
        sys.exit("启动失败，请检查目录读写权限、防火墙和本机端口，或用 --port 0 重试。")
