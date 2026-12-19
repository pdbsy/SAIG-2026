"""Loopback-only WAV transcription via a separately installed local MLX model."""
import io
import atexit
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import queue
import wave

ROOT = Path(__file__).resolve().parent
PYTHON = ROOT / ".voice-env" / "bin" / "python"
ASR_MODEL = ROOT / ".voice-models" / "asr"
MAX_AUDIO = 4_000_000
_LOCK = threading.Lock()
_PROCESS = None
_RESPONSES = None


class LocalVoiceError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def ready():
    return PYTHON.is_file() and (ASR_MODEL / ".verified").is_file()


def voice_source():
    try:
        meta = json.loads((ROOT / "static" / "audio" / "voice_model.json").read_text("utf-8"))
        if meta.get("model") == "mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit":
            return "Qwen3-TTS · 本地 AI 合成语音"
    except (OSError, ValueError):
        pass
    return "本地系统合成语音"


def validate_wav(data):
    if not 44 <= len(data) <= MAX_AUDIO:
        raise LocalVoiceError(400, "录音大小无效。")
    try:
        with wave.open(io.BytesIO(data), "rb") as audio:
            if (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) != (1, 2, 16000):
                raise ValueError
            frames = audio.getnframes()
            if not 1600 <= frames <= 1_920_000 or len(audio.readframes(frames)) != frames * 2:
                raise ValueError
    except (wave.Error, EOFError, ValueError):
        raise LocalVoiceError(400, "请提供完整的 16kHz 单声道录音。") from None


def _worker_env():
    # No SAIG API key or unrelated application environment is passed to the worker.
    env = {key: os.environ[key] for key in ("HOME", "PATH", "TMPDIR", "LANG") if key in os.environ}
    env.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1",
               PYTHONDONTWRITEBYTECODE="1")
    return env


def _close_locked():
    global _PROCESS, _RESPONSES
    process = _PROCESS
    _PROCESS = _RESPONSES = None
    if process is None:
        return
    if process.stdin:
        try:
            process.stdin.close()
        except OSError:
            pass
    if process.poll() is None:
        try:
            process.terminate()
            process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def close():
    with _LOCK:
        _close_locked()


atexit.register(close)


def _receive():
    try:
        line = _RESPONSES.get(timeout=90)
        if line is None:
            raise ValueError
        payload = json.loads(line)
        if not isinstance(payload, dict):
            raise ValueError
        return payload
    except (queue.Empty, ValueError):
        _close_locked()
        raise LocalVoiceError(502, "本地语音模型未及时响应，录音仍可重试。") from None


def _ensure_worker():
    global _PROCESS, _RESPONSES
    if _PROCESS is not None and _PROCESS.poll() is None:
        return
    _close_locked()
    try:
        process = subprocess.Popen(
            [str(PYTHON), "-B", str(ROOT / "local_asr_worker.py"), "--stdio"],
            cwd=ROOT, env=_worker_env(), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, text=True, encoding="utf-8", bufsize=1)
    except OSError:
        raise LocalVoiceError(503, "本地语音模型无法启动。") from None
    messages = queue.Queue()
    _PROCESS, _RESPONSES = process, messages

    def read_lines():
        try:
            for line in process.stdout:
                messages.put(line)
        finally:
            messages.put(None)

    threading.Thread(target=read_lines, daemon=True).start()
    if _receive().get("ready") is not True:
        _close_locked()
        raise LocalVoiceError(502, "本地语音模型初始化未成功。")


def warm():
    if not ready():
        raise LocalVoiceError(503, "本地语音识别模型尚未安装完成。")
    with _LOCK:
        _ensure_worker()
    return {"ready": True, "model": "Qwen3-ASR-0.6B"}


def transcribe(data):
    validate_wav(data)
    if not ready():
        raise LocalVoiceError(503, "本地语音识别模型尚未安装完成。")
    with _LOCK, tempfile.TemporaryDirectory(prefix="saig33-asr-") as temp:
        filename = Path(temp) / "answer.wav"
        filename.write_bytes(data)
        try:
            _ensure_worker()
            _PROCESS.stdin.write(json.dumps({"path": str(filename)}) + "\n")
            _PROCESS.stdin.flush()
            text = _receive().get("text")
            if not isinstance(text, str) or len(text) > 2000:
                raise ValueError
        except (OSError, ValueError, TypeError, AttributeError):
            _close_locked()
            raise LocalVoiceError(502, "本地语音识别未完成，录音仍可重试。") from None
    return {"text": text.strip(), "model": "Qwen3-ASR-0.6B", "mode": "local"}
