"""Loopback-only Z-Image Turbo, isolated from cloud credentials and the ASR runtime."""
import atexit
import json
import os
from pathlib import Path
import queue
import subprocess
import threading


ROOT = Path(__file__).resolve().parent
PYTHON = ROOT / ".image-env" / "bin" / "python"
CHECKPOINT = ROOT / ".image-models" / "z-image-turbo"
MODEL = "z-image-turbo-mflux-4bit"
WIDTH, HEIGHT, STEPS = 576, 256, 6
IDLE_SECONDS = 300
_LOCK = threading.Lock()
_PROCESS = None
_RESPONSES = None
_IDLE = None


class LocalImageError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def status():
    available = PYTHON.is_file() and (CHECKPOINT / ".verified").is_file()
    return {"available": available, "model": MODEL, "mode": "local",
            "preferred": CHECKPOINT.parent.is_dir()}


def scene_prompt(letter):
    if not isinstance(letter, str) or not 1 <= len(letter.strip()) <= 8000:
        raise ValueError("请先填写有效的配图内容。")
    # Keep the short, concrete moment from each answer, even in long interviews.
    lines = [line.strip() for line in letter.splitlines() if line.strip()][:7]
    limit = min(110, 240 // len(lines))
    scene = " ".join(line[:limit] for line in lines)
    return ("一幅横向宽银幕的真实生活摄影，捕捉回忆里最具体的一个场景。" + scene +
            " 柔和自然光，细腻胶片色彩，主体清晰，构图简洁，纯画面，无文字，无边框。")


def _worker_env():
    env = {key: os.environ[key] for key in ("HOME", "PATH", "TMPDIR", "LANG") if key in os.environ}
    env.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1",
               HF_HUB_DISABLE_IMPLICIT_TOKEN="1", HF_HOME=str(ROOT / ".image-env" / "hf"),
               MPLCONFIGDIR=str(ROOT / ".image-env" / "mpl"), PYTHONDONTWRITEBYTECODE="1",
               TOKENIZERS_PARALLELISM="false", TQDM_DISABLE="1")
    return env


def _close_locked():
    global _PROCESS, _RESPONSES, _IDLE
    if _IDLE:
        _IDLE.cancel()
        _IDLE = None
    process, _PROCESS, _RESPONSES = _PROCESS, None, None
    if process is None:
        return
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=4)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
    process.stdin.close()
    process.stdout.close()


def close():
    with _LOCK:
        _close_locked()


atexit.register(close)


def _idle_cleanup():
    with _LOCK:
        if _IDLE is threading.current_thread():
            _close_locked()


def _receive():
    line = _RESPONSES.get(timeout=120)
    if not line:
        raise ValueError
    data = json.loads(line)
    if not isinstance(data, dict):
        raise ValueError
    return data


def _start():
    global _PROCESS, _RESPONSES
    if _PROCESS is not None and _PROCESS.poll() is None:
        return
    _close_locked()
    process = subprocess.Popen([str(PYTHON), "-B", str(ROOT / "local_image_worker.py")],
                               stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                               cwd=ROOT, env=_worker_env(), text=True, encoding="utf-8", bufsize=1)
    replies = queue.Queue()
    _PROCESS, _RESPONSES = process, replies

    def read():
        try:
            for line in process.stdout:
                replies.put(line)
        finally:
            replies.put(None)

    threading.Thread(target=read, daemon=True).start()
    if _receive().get("ready") is not True:
        raise ValueError


def _request(prompt=None):
    global _IDLE
    if not status()["available"]:
        raise LocalImageError(503, "本地配图模型尚未就绪。")
    with _LOCK:
        try:
            _start()
            if _IDLE:
                _IDLE.cancel()
            if prompt is None:
                result = {"ready": True, "model": MODEL}
            else:
                _PROCESS.stdin.write(json.dumps({"prompt": prompt}) + "\n")
                _PROCESS.stdin.flush()
                data = _receive()
                encoded = data.get("base64")
                if not isinstance(encoded, str) or not 1 <= len(encoded) <= 2_000_000:
                    raise ValueError
                result = {"model": MODEL, "mime": "image/png", "width": WIDTH, "height": HEIGHT,
                          "base64": encoded, "source": "本机 AI 生成", "description": "根据回答生成的插画"}
            _IDLE = threading.Timer(IDLE_SECONDS, _idle_cleanup)
            _IDLE.daemon = True
            _IDLE.start()
            return result
        except (OSError, queue.Empty, ValueError):
            _close_locked()
            raise LocalImageError(502, "本机绘制未完成，请重试或选择预设插画。") from None


def warm():
    return _request()


def generate(letter):
    return _request(scene_prompt(letter))
