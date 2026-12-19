"""Local web launcher. Model operations use existing server-side authorization."""
import argparse
import errno
import hashlib
import json
from http.client import HTTPConnection, HTTPException
import os
from pathlib import Path
import platform
import re
import subprocess
import sys
import threading

ROOT = Path(__file__).resolve().parent
HOST = "127.0.0.1"
import tempfile
import signal

NUMBER = "25"
PAGES = [('AIGC 作品标识和版权自查工具', '/')]
PROBE = '/api/samples'
REQUIRED = (
    'guide.html',
    'han_text.py',
    'image_files.py',
    'launcher.py',
    'local_text.py',
    'samples/manifest.json',
    'server.py',
    'static/af-crayon-hand.woff2',
    'static/af-frame.svg',
    'static/af-rule.svg',
    'static/app.js',
    'static/appearance.css',
    'static/appearance.js',
    'static/guide.js',
    'static/index.html',
    'static/style.css',
    'text_regions.py',
    'vision.swift',
)


class SetupError(Exception):
    pass


def expected_sample_ids():
    try:
        rows = json.loads((ROOT / "samples/manifest.json").read_text(encoding="utf-8"))
        ids = [row["id"] for row in rows]
    except (OSError, ValueError, KeyError, TypeError):
        raise SetupError("样例清单缺失或格式异常，请重新完整解压。") from None
    if ids not in ([f"{index:02}" for index in range(1, 21)], ["21", "22", "23"]):
        raise SetupError("样例清单与开发版或公开版的编号范围不一致。")
    return ids


def check_files():
    required = REQUIRED + tuple(f"samples/{sample}.png" for sample in expected_sample_ids())
    for name in required:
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
        if not checked.issuperset(required):
            raise SetupError("文件清单不完整，请重新下载。")


def configure(cloud, check):
    if "SAIG_TENANT" in os.environ:
        raise SetupError("托管部署需独立网关。请用未设置 SAIG_TENANT 的本机终端。")
    key = os.getenv("SAIG25_API_KEY", "").strip() or os.getenv("SAIG_API_KEY", "").strip()
    if key:
        os.environ["SAIG_API_KEY"] = key
        print("已有服务端比赛授权，仅在用户主动请求时调用，启动不联网。")
    else:
        print("比赛模型授权未配置，请设置 SAIG25_API_KEY 或 SAIG_API_KEY 后重启。")
    model = os.getenv("SAIG_VISION_MODEL", "qwen4-max")
    if model not in ("qwen3.8-flash", "qwen4-max"):
        print("视觉模型配置无效，请核对 SAIG_VISION_MODEL 后重启。")
    os.environ["SAIG_VISION_MODEL"] = model


def create(port, cloud, check, temp):
    import server
    http = server.LocalServer((HOST, port), server.Handler)
    def prepare():
        try:
            server.initialize_ocr(temp)
        except Exception:
            server.OCR_READY = True
            server.OCR_KIND = "未检测到可用 OCR，请人工识别"
    thread = threading.Thread(target=prepare, daemon=True)
    thread.start()
    http.preparation = thread
    return http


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
                payload = res.read()
                if res.status != 200 or not payload:
                    raise SetupError("页面或数据未就绪，请检查文件与端口。")
                if path == PROBE:
                    try:
                        samples = [row["id"] for row in json.loads(payload)["samples"]]
                    except (ValueError, KeyError, TypeError):
                        raise SetupError("样例接口响应异常。") from None
                    if samples != expected_sample_ids():
                        raise SetupError("样例接口与文件清单不一致，请核对本版服务端。")
                    print("已核对样例", len(samples), "张。")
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
    parser.add_argument("--port", type=int, default=8725, help="本机端口，0 表示自动分配")
    parser.add_argument("--cloud", action="store_true", help="兼容原云端参数，授权由服务端运行环境提供")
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
    with tempfile.TemporaryDirectory(prefix="saig25-") as temp:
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
