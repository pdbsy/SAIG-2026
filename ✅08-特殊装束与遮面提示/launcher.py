"""Start an isolated Street Notes web app on the loopback interface."""
import argparse
import errno
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import threading
import urllib.request
import webbrowser

HOME = Path(__file__).resolve().parent
TASK = "08"
VENV = HOME / ".venv"
PY = VENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
REQ = HOME / ("suite.txt" if TASK == "10" and "--suite" in sys.argv else "requirements.txt")


def verify(directory):
    for line in (directory / "SHA256SUMS").read_text(encoding="utf-8").splitlines():
        sha, name = line.split("  ", 1)
        path = directory / name
        if not path.is_file() or path.is_symlink() or not path.resolve().is_relative_to(directory):
            raise ValueError(f"文件缺失或路径无效 {name}，请重新解压")
        with path.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != sha:
                if path.suffix.lower() in {".png", ".woff2", ".jpg"} or hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest() != sha:
                    raise ValueError(f"文件校验失败 {name}，请核对版本与 Git 换行设置")


def dependencies():
    missing = []
    for line in REQ.read_text().splitlines():
        if not line or line.startswith("#"):
            continue
        name, version = line.split("==")
        try:
            if importlib.metadata.version(name) == version:
                continue
        except importlib.metadata.PackageNotFoundError:
            pass
        missing.append(line)
    return missing


def environment(check):
    if VENV != Path(sys.prefix) and PY.is_file():
        os.execv(str(PY), [str(PY), "-B", "-X", "utf8", str(HOME / "launcher.py"), *sys.argv[1:]])
    missing = dependencies()
    if not missing:
        return
    print("缺少或版本不符", ", ".join(missing), flush=True)
    if check:
        raise ValueError("请运行 launcher.py 安装项目依赖")
    if not PY.is_file():
        subprocess.run([sys.executable, "-m", "venv", str(VENV)], check=True)
    print("在项目 .venv 内安装依赖，请保持网络畅通。", flush=True)
    subprocess.run([str(PY), "-m", "pip", "install", "-r", str(REQ)], check=True)
    if VENV != Path(sys.prefix):
        os.execv(str(PY), [str(PY), "-B", "-X", "utf8", str(HOME / "launcher.py"), *sys.argv[1:]])
    if dependencies():
        raise ValueError("依赖安装不完整，请检查 Python 版本和 pip 源")


def main():
    ap = argparse.ArgumentParser(description="街角手记 · 本机离线网页")
    ap.add_argument("--check", action="store_true", help="只读检查代码、依赖与本题模型")
    ap.add_argument("--prepare", action="store_true", help="按清单获取上游模型并在本机生成分类头")
    ap.add_argument("--port", type=int, default=8700 + int(TASK))
    ap.add_argument("--no-browser", action="store_true")
    if TASK == "10":
        ap.add_argument("--suite", action="store_true", help="联动同级目录中已准备好的九个网页模块")
    args = ap.parse_args()
    if not 0 <= args.port <= 65535:
        raise ValueError("端口范围为 0–65535，0 表示自动选择")
    if args.prepare and args.check:
        raise ValueError("请分别运行 --prepare 和 --check")
    if sys.version_info[:2] not in ((3, 11), (3, 12)):
        raise ValueError("请安装 64 位 Python 3.12 或 3.11，建议 3.12")
    print("街角手记", TASK, platform.system(), platform.machine(), "Python", platform.python_version(), flush=True)
    os.chdir(HOME)
    os.umask(0o077)
    os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", TOKENIZERS_PARALLELISM="false")
    verify(HOME)
    environment(args.check)
    from resources import configure, check_models, prepare_models, projects
    configure(getattr(args, "suite", False))
    for folder in projects.values():
        if folder != HOME:
            verify(folder)
    if args.prepare:
        if getattr(args, "suite", False):
            raise ValueError("请先在各题目录分别运行 --prepare，再用 --suite 联动")
        prepare_models()
    elif not args.check and not args.no_browser and TASK != "10" and sys.stdin.isatty():
        if check_models(quiet=True):
            print("缺少模型。确认适用 LICENSES/THIRD_PARTY.md 中的上游条件后可下载并在本地训练。")
            if input("现在准备模型？[y/N] ").strip().lower() == "y":
                prepare_models()
    missing = check_models()
    if missing:
        raise ValueError("请在相应题目目录运行 python3 launcher.py --prepare。损坏的文件请先另存后再恢复")
    for line in REQ.read_text().splitlines():
        name = line.split("==")[0]
        if name and not name.startswith("#"):
            __import__({"pillow": "PIL", "opencv-python": "cv2"}.get(name, name))
    from server import LocalServer
    for number in projects:
        __import__("task" + number)
    if args.check or args.prepare:
        print("检查通过。文件、依赖与所需模型已就绪，无需云端密钥。")
        return
    try:
        server = LocalServer(args.port, HOME / "duty.sqlite")
    except OSError as e:
        if e.errno != errno.EADDRINUSE and getattr(e, "winerror", None) != 10048:
            raise
        print("首选端口正被使用，已改用系统分配的空闲端口。")
        server = LocalServer(0, HOME / "duty.sqlite")
    with server:
        url = f"http://127.0.0.1:{server.server_port}/"
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            client = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            with client.open(url + "api/setup", timeout=8) as resp:
                if "day" not in json.load(resp):
                    raise RuntimeError("服务没有返回初始化数据")
            address = url + "#" + TASK
            print("已就绪", address, "按 Ctrl+C 停止本次服务", flush=True)
            if not args.no_browser:
                webbrowser.open(address)
            while worker.is_alive():
                worker.join(0.4)
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("已停止。")
    except Exception as error:
        print("启动或准备失败。", error, file=sys.stderr)
        print("请检查项目是否完整、磁盘空间、网络及 Python 版本，详见 README.md。", file=sys.stderr)
        sys.exit(1)
