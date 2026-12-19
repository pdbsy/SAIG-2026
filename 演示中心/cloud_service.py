"""按题启动 SAIG 网页云端模式。凭据只交给选中题目的服务端。"""
import os
from pathlib import Path
import runpy
import shutil
import sys
from urllib.request import HTTPRedirectHandler, build_opener, install_opener

from project_paths import project_dir

# 分组与每题已有的服务端开关对应。空参数表示从网页主动选择。
FLAGS = {"11": "--cloud", "19": "--enable-cloud", "21": "--cloud"}
ENABLE = {"12", "13", "14", "20", "23", "24", "25", "26", "33", "34"}
ENABLED = {"16", "27", "28", "30", "31", "32"}
MANUAL = {"15", "18", "22", "29"}
PROJECTS = set(FLAGS) | ENABLE | ENABLED | MANUAL | {"17"}
IMAGES = {"20", "22"}
BASE_ENV = ("HOME", "PATH", "LANG", "LC_ALL", "TMPDIR", "USER", "LOGNAME")
MODELS = ("SAIG_MODEL", "SAIG_TEXT_MODEL", "SAIG_CHAT_MODEL", "SAIG_VISION_MODEL",
          "SAIG_CLOUD_MODEL", "SAIG17_MODEL")


def default_key():
    raise RuntimeError("请在启动服务前设置本题的服务端环境变量。")


def street_file_key():
    """Read just one literal assignment. Never load a checkout .env or evaluate shell."""
    path = Path.home() / ".config" / "saig-2026" / ".env"
    try:
        if path.is_symlink() or path.parent.is_symlink():
            return ""
        if not path.exists():
            return None
        if not path.is_file() or path.stat().st_size > 4096:
            return ""
        if os.name == "posix":
            for item in (path.parent, path):
                info = item.stat()
                if info.st_uid != os.getuid() or info.st_mode & (0o022 if item == path.parent else 0o077):
                    return ""
        lines = path.read_text(encoding="utf-8-sig").splitlines()
        values = [line.partition("=")[2].strip() for line in lines
                  if line.startswith("SAIG10_OPENAI_API_KEY=")]
        return values[0] if len(values) == 1 else ""
    except (OSError, UnicodeError):
        return ""


def street_web_key():
    """Dedicated OpenAI access, resolved only on a browser request."""
    secret = os.environ.get("SAIG10_OPENAI_API_KEY", "").strip()
    if not secret:
        configured = street_file_key()
        if configured is not None:
            if not configured:
                return ""
            secret = configured
    return secret if secret.isascii() and secret.isprintable() and " " not in secret else ""


def launch_street_web(port, task="10"):
    folder = project_dir("10") / "api_web"
    entry = folder / "web_server.py"
    if folder.is_symlink() or entry.is_symlink() or not entry.is_file():
        raise ValueError("未找到街角手记的独立 API 网页。")
    env = {k: os.environ[k] for k in BASE_ENV + ("SAIG10_OPENAI_API_KEY", "SAIG10_OPEN_BROWSER")
           if k in os.environ}
    os.environ.clear()
    os.environ.update(env)
    sys.path.insert(0, str(folder))
    from web_server import serve
    return serve(port, street_web_key, os.environ.get("SAIG10_OPEN_BROWSER") == "1", task)


def configuration(n, source, read=default_key):
    if n not in PROJECTS:
        raise ValueError("此题未纳入云端配置。")
    shared = None

    def resolve(*names):
        nonlocal shared
        value = next((source[k].strip() for k in names if source.get(k, "").strip()), "")
        if not value:
            if shared is None:
                shared = read()
            value = shared
        if not value or not value.isascii() or not value.isprintable() or " " in value:
            raise ValueError("SAIG 服务端凭据格式不正确。")
        return value

    env = {k: source[k] for k in BASE_ENV + MODELS if k in source}
    env.update(PYTHONDONTWRITEBYTECODE="1", PYTHONUNBUFFERED="1")
    if n != "20":
        env["SAIG_API_KEY"] = resolve(f"SAIG{n}_API_KEY", "SAIG_API_KEY")
    if n in IMAGES:
        env["SAIG_IMAGE_API_KEY"] = resolve(f"SAIG{n}_IMAGE_API_KEY", "SAIG_IMAGE_API_KEY",
                                             f"SAIG{n}_API_KEY", "SAIG_API_KEY")
    if n in ENABLE:
        env["SAIG_ENABLE_CLOUD"] = "1"
    elif n in ENABLED:
        env["SAIG_CLOUD_ENABLED"] = "1"
    elif n == "17":
        env["SAIG17_PROVIDER"] = "cloud"
    if n == "30" and not env.get("SAIG_MODEL"):
        env["SAIG_MODEL"] = "qwen3.8-flash"
    if n == "31":
        env["SAIG_MODEL"] = "qwen4-max"
    if n in {"12", "13", "26", "27", "29"}:
        env["SAIG_MODEL"] = "qwen3.8-flash"
    return env, [FLAGS[n]] if n in FLAGS else []


class NoRedirect(HTTPRedirectHandler):
    # 带认证的默认 urllib 请求不跟随跳转。
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def launch(n, port):
    folder = project_dir(n)
    if n not in PROJECTS or not folder.is_dir() or folder.is_symlink():
        raise ValueError("题号或服务目录无效。")
    env, flags = configuration(n, os.environ)
    os.chdir(folder)
    print(f"#{n} 已选用云端模式，网页发起云端请求时可能消耗额度。", flush=True)
    if n == "11":
        node = shutil.which("node")
        if not node:
            raise RuntimeError("运行 #11 需要 Node.js 20 或更高版本。")
        env["PORT"] = str(port)
        os.execve(node, [node, "server.mjs", *flags], env)
    # 在专用服务进程中运行，避免把凭据作为命令行参数或写到磁盘。
    os.environ.clear()
    os.environ.update(env)
    sys.path.insert(0, str(folder))
    sys.argv = ["server.py", "--port", str(port), *flags]
    install_opener(build_opener(NoRedirect()))
    runpy.run_path(str(folder / "server.py"), run_name="__main__")
