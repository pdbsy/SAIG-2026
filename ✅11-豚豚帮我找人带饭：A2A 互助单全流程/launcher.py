"""Run the self-contained web project on localhost. No pip packages."""
import argparse
import getpass
import hashlib
import http.client
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import threading
import time
import warnings

ROOT = Path(__file__).resolve().parent
HOST = "127.0.0.1"
PROJECT = "11"
TITLE = "豚豚帮我找人带饭：A2A 互助单全流程"
PAGES = [('委托人 · 小禾', '/01'), ('接单人 · 小满', '/03#auto'), ('候选人 · 言言', '/09')]
DEFAULT_PORT = 8711
MODELS = ('qwen3.8-flash', 'qwen4-max')
REQUIRED = (
    'a2a.mjs',
    'demo.mjs',
    'dispatch.mjs',
    'guard.mjs',
    'launcher.py',
    'ledger.mjs',
    'model.mjs',
    'package.json',
    'personal.mjs',
    'public/AF-Crayon-NOTICE.txt',
    'public/OFL-Xiaolai.txt',
    'public/a2a.js',
    'public/addresses.js',
    'public/af-crayon-hand.woff2',
    'public/af-frame.svg',
    'public/af-rule.svg',
    'public/app.js',
    'public/appearance.css',
    'public/appearance.js',
    'public/avatars.svg',
    'public/campus.js',
    'public/campus.svg',
    'public/console.css',
    'public/console.js',
    'public/credit.html',
    'public/index.html',
    'public/map.js',
    'public/reviewer.html',
    'public/reviewer.js',
    'public/roads.js',
    'public/rounds.js',
    'public/style.css',
    'rounds.mjs',
    'schedules.mjs',
    'server.mjs',
    'trust.mjs',
    'voices.mjs',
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
    node = shutil.which("node") or next((p for p in ("/opt/homebrew/bin/node", "/usr/local/bin/node")
                                         if os.access(p, os.X_OK)), None)
    if not node:
        raise SetupError("缺少 Node.js 20+，请从 nodejs.org 安装。")
    os.environ["PATH"] = str(Path(node).parent) + os.pathsep + os.environ.get("PATH", "")
    version = subprocess.check_output([node, "-v"], env=desktop_env(), text=True).strip()
    if int(version.lstrip("v").split(".")[0]) < 20:
        raise SetupError("Node.js 版本过低，请更新至 20 或更高。")
    subprocess.run([node, "--input-type=module", "-e", "import './server.mjs'"], check=True, env=desktop_env())
    print("Node.js", version)


def configure(cloud, checking):
    if not cloud:
        # Offline mode must not inherit an existing cloud configuration.
        for name in ("SAIG_API_KEY", "SAIG_ENABLE_CLOUD", "SAIG_CLOUD_ENABLED"):
            os.environ.pop(name, None)
        print("本地规则与虚构样例，无需授权，不请求云端。")
        return
    name = f"SAIG{PROJECT}_API_KEY"
    model = os.getenv("SAIG_MODEL", MODELS[0])
    if model not in MODELS:
        raise SetupError("不支持该模型，请使用 " + " 或 ".join(MODELS))
    print("可选云端服务  llm.markyin.com  /  " + model + "  /  仅在页面主动调用时可能计费。")
    key = os.getenv(name, "").strip() or os.getenv("SAIG_API_KEY", "").strip()
    if not key:
        if checking or not sys.stdin.isatty():
            raise SetupError(f"未配置 {name}。请在终端使用 --cloud 隐藏输入自己的密钥，或不加此参数离线启动。")
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error", getpass.GetPassWarning)
                key = getpass.getpass("输入本人的比赛接口密钥（隐藏，仅当前进程）> ").strip()
        except (getpass.GetPassWarning, EOFError):
            raise SetupError("无法隐藏输入，请在可交互的终端重试。") from None
    if not key or not key.isascii() or not key.isprintable() or " " in key:
        raise SetupError("密钥为空或格式不正确，请检查后重试。")
    os.environ["SAIG_API_KEY"] = key
    os.environ["SAIG_MODEL"] = model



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
        print(label, base + route)
    print("请保留本窗口，按 Ctrl+C 停止本次服务。", flush=True)
    if show:
        urls = [base + path for path in paths]
        threading.Thread(target=open_pages, args=(urls,), daemon=True).start()


def serve(port, show, cloud):
    # Node owns the listening socket. A dynamic port is assigned atomically by the OS.
    command = ["node", "server.mjs", "--launcher"]
    env = desktop_env()
    if cloud:
        command.append("--cloud")
        for key in ("SAIG_API_KEY", "SAIG_MODEL"):
            env[key] = os.environ[key]
    proc = subprocess.Popen(command, env={**env, "PORT": str(port)}, stdout=subprocess.PIPE,
                            start_new_session=(os.name != "nt"))
    try:
        import queue
        line = queue.Queue()
        threading.Thread(target=lambda: line.put(proc.stdout.readline()), daemon=True).start()
        try:
            response = line.get(timeout=12)
        except queue.Empty:
            raise SetupError("Node.js 未按时启动，请检查环境后重试。") from None
        if not response.startswith(b"READY "):
            raise SetupError("网页服务未启动，请检查 Node.js 版本和端口。")
        _, port_text, access = response.strip().split()
        actual = int(port_text)
        if sys.stdout.isatty():
            print(f"本机模拟后台  http://{HOST}:{actual}/00  本次访问码  {access.decode('ascii')}")
        if port and port != actual:
            print(f"端口 {port} 已占用，自动选择空闲端口。")
        ready(actual, [path for label, path in PAGES], show)
        while proc.poll() is None:
            time.sleep(0.2)
        if proc.returncode:
            raise SetupError("网页服务意外停止，请重新启动。")
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
        proc.stdout.close()


def main():
    parser = argparse.ArgumentParser(description=TITLE)
    parser.add_argument("--check", action="store_true", help="检查文件和依赖，不启动服务，不调用 API")
    parser.add_argument("--no-browser", action="store_true", help="不打开浏览器")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="首选端口，0 表示自动分配")
    parser.add_argument("--cloud", action="store_true", help="启用可选云端功能，需使用自己的授权")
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
