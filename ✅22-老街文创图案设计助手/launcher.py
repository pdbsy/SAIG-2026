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
import tempfile
import signal

NUMBER = "22"
PAGES = [('老街文创图案设计助手', '/')]
PROBE = '/api/status'
REQUIRED = (
    'launcher.py',
    'server.py',
    'static/af-crayon-hand.woff2',
    'static/af-frame.svg',
    'static/af-rule.svg',
    'static/app.css',
    'static/app.js',
    'static/appearance.css',
    'static/appearance.js',
    'static/art.js',
    'static/asset_manifest.js',
    'static/fonts/NotoSerifSC-Bold.otf',
    'static/import_store.js',
    'static/index.html',
    'static/library.js',
    'static/lineart.js',
    'static/logo.svg',
    'static/original_assets/jiang-an-01.svg',
    'static/original_assets/jiang-an-02.svg',
    'static/original_assets/jiang-an-03.svg',
    'static/original_assets/jiang-an-04.svg',
    'static/original_assets/jiang-an-05.svg',
    'static/original_assets/jiang-an-06.svg',
    'static/original_assets/jiang-an-07.svg',
    'static/original_assets/jiang-an-08.svg',
    'static/original_assets/jiang-an-09.svg',
    'static/original_assets/jiang-an-10.svg',
    'static/original_assets/jiang-an-11.svg',
    'static/original_assets/jiang-an-12.svg',
    'static/original_assets/jiang-an-13.svg',
    'static/print.js',
    'static/provenance.js',
    'static/scene.js',
    'static/scene3d.js',
    'static/style_art.js',
    'static/vendor/three.min.js',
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


def configure(cloud, check):
    if "SAIG_TENANT" in os.environ:
        raise SetupError("托管部署需独立网关。请用未设置 SAIG_TENANT 的本机终端。")
    os.environ["SAIG_ENABLE_CLOUD"] = "0"
    if not cloud:
        for name in ("SAIG_API_KEY", "SAIG_IMAGE_API_KEY"):
            os.environ.pop(name, None)
        print("本机模式，不调用付费接口。需要比赛服务时可用 --cloud。")
        return
    name = "SAIG_API_KEY"
    key = os.getenv(name, "").strip()
    if not key and not check and sys.stdin.isatty():
        print("仅输入比赛网关的个人授权，输入隐藏，仅本次运行有效。按 Ctrl+C 取消。")
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error", getpass.GetPassWarning)
                key = getpass.getpass("SAIG API Key > ").strip()
        except (EOFError, getpass.GetPassWarning):
            raise SetupError("当前终端不能隐藏输入。请换用系统终端。") from None
    if not key:
        raise SetupError(f"未配置 {name}。请在交互终端用 --cloud 启动并隐藏输入，或去掉 --cloud。")
    if not re.fullmatch(r"[!-~]{1,512}", key) or key.lower().startswith(("sk-proj-", "sk-svcacct-", "sk-admin-")):
        raise SetupError("授权格式不适用于比赛网关，请检查后重试。")
    os.environ[name] = key
    image_key = os.environ.get("SAIG_IMAGE_API_KEY", "").strip() or key
    if not re.fullmatch(r"[!-~]{1,512}", image_key) or image_key.lower().startswith(("sk-proj-", "sk-svcacct-", "sk-admin-")):
        raise SetupError("图片授权格式异常，请核对后重试。")
    os.environ["SAIG_IMAGE_API_KEY"] = image_key
    model = os.getenv("SAIG_TEXT_MODEL", "qwen3.8-flash")
    if model not in ("qwen3.8-flash", "qwen4-max"):
        raise SetupError("仅支持 qwen3.8-flash 或 qwen4-max。")
    os.environ["SAIG_TEXT_MODEL"] = model
    os.environ["SAIG_ENABLE_CLOUD"] = "1"
    print("仅校验了授权格式，未联网。手动使用比赛服务可能计费。")


def create(port, cloud, check, temp):
    import server
    return server.App(port, os.environ.pop("SAIG_API_KEY", ""), os.environ.get("SAIG_TEXT_MODEL", server.TEXT_MODELS[0]), os.environ.pop("SAIG_IMAGE_API_KEY", ""))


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
        for _, path in PAGES + [("资源", PROBE)]:
            conn = HTTPConnection(HOST, port, timeout=5)
            try:
                conn.request("GET", path)
                res = conn.getresponse()
                if res.status != 200 or not res.read():
                    raise SetupError("页面或数据未就绪，请检查文件与端口。")
            finally:
                conn.close()
        if hasattr(http, "preparation"):
            import server
            http.preparation.join(70)
            if not server.OCR_READY:
                raise SetupError("本机 OCR 初始化超时，请检查识别组件。")
            print("识别组件", server.OCR_KIND, "支持 JPEG" if server.GLYPH_PYTHON else "仅 PNG")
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
    parser = argparse.ArgumentParser(description=PAGES[0][0])
    parser.add_argument("--check", action="store_true", help="在临时端口检查页面和依赖，不调用付费接口")
    parser.add_argument("--no-browser", action="store_true", help="打印网址，不自动打开页面")
    parser.add_argument("--port", type=int, default=8722, help="本机端口，0 表示自动分配")
    parser.add_argument("--cloud", action="store_true", help="手动启用比赛服务，可能计费")
    args = parser.parse_args()
    if sys.version_info < (3, 11):
        raise SetupError("请安装 Python 3.11 或更新版本。")
    if not 0 <= args.port <= 65535:
        raise SetupError("端口范围为 0 到 65535。")
    print(PAGES[0][0], platform.system(), "Python", platform.python_version())
    os.umask(0o077)
    check_files()
    configure(args.cloud, args.check)
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    with tempfile.TemporaryDirectory(prefix="saig22-") as temp:
        try:
            http = create(args.port, args.cloud, args.check, temp)
        except OSError as exc:
            if exc.errno != errno.EADDRINUSE and getattr(exc, "winerror", None) != 10048:
                raise
            print(f"端口 {args.port} 已占用，原服务保持运行。自动选择可用端口。")
            http = create(0, args.cloud, args.check, temp)
        with http:
            serve(http, args.check, not args.no_browser)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("已停止。")
    except SetupError as exc:
        sys.exit(str(exc))
    except ImportError:
        sys.exit("缺少模块，请安装完整版 Python 3.11+ 并完整解压。")
    except Exception:
        sys.exit("启动失败。请确认项目完整、目录可写、配置有效，或使用 --port 0 重试。")
