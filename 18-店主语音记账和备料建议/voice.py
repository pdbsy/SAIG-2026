"""Local PCM transcription and on-demand synthesis of fixed, fictional test prompts."""
import base64
import binascii
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import wave

ROOT = Path(__file__).resolve().parent
MODEL = ROOT / "models" / "sense-voice"
RUNTIME = ROOT / ".sense-runtime"
SAY = Path("/usr/bin/say")
LIMIT = 20 * 16000 * 2
SLOTS = threading.BoundedSemaphore(1)


def available():
    return (all((MODEL / f).is_file() for f in ("model.int8.onnx", "tokens.txt"))
            and all((RUNTIME / d).is_dir() for d in ("numpy", "sherpa_onnx")))


def environment():
    return {k: os.environ[k] for k in ("PATH", "HOME", "TMPDIR", "LANG") if k in os.environ}


def synthesize(prompt):
    # Only the server's built-in fictional test sentences are passed to the OS.
    with tempfile.TemporaryDirectory(prefix="saig18-tts-") as work:
        output = Path(work) / "fixture.wav"
        subprocess.run([str(SAY), "-v", "Tingting", "--file-format=WAVE",
                        "--data-format=LEI16@16000", "-o", str(output), prompt],
                       check=True, timeout=12, stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, env=environment())
        with wave.open(str(output), "rb") as audio:
            if (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) != (1, 2, 16000):
                raise ValueError("系统合成音频格式不支持。")
            return audio.readframes(audio.getnframes())


def transcribe(encoded=None, *, fixture=None):
    if not available():
        raise ValueError("本机语音模型未就绪，请使用文字输入或内置样例。")
    if not SLOTS.acquire(blocking=False):
        raise ValueError("上一条语音正在处理，请稍后再试。")
    try:
        if fixture is not None:
            pcm = synthesize(fixture)
        else:
            if not isinstance(encoded, str):
                raise ValueError("请重新录一段语音。")
            pcm = base64.b64decode(encoded, validate=True)
        if not 6400 <= len(pcm) <= LIMIT or len(pcm) % 2:
            raise ValueError("请录制 0.2 至 20 秒的中文语音。")
        proc = subprocess.run([sys.executable, "-IB", str(Path(__file__).resolve())],
                              input=pcm, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                              check=True, timeout=20, env=environment(), cwd=ROOT)
        text = json.loads(proc.stdout)
        if not isinstance(text, str) or not text.strip():
            raise ValueError("没有听清，请靠近麦克风再试，或改用文字。")
        return text
    except (binascii.Error, OSError, subprocess.SubprocessError, wave.Error, EOFError,
            json.JSONDecodeError) as exc:
        raise ValueError("本机语音处理失败，请检查模型和语言包，或改用文字。") from exc
    finally:
        SLOTS.release()


def decode():
    sys.path.insert(0, str(RUNTIME))
    import numpy as np
    import sherpa_onnx
    raw = sys.stdin.buffer.read(LIMIT)
    samples = np.frombuffer(raw, dtype="<i2").astype("float32") / 32768
    if np.max(np.abs(samples)) < 0.001:
        return ""
    model = sherpa_onnx.OfflineRecognizer.from_sense_voice(
        model=str(MODEL / "model.int8.onnx"), tokens=str(MODEL / "tokens.txt"),
        num_threads=3, language="zh", use_itn=True)
    stream = model.create_stream()
    stream.accept_waveform(16000, samples)
    model.decode_stream(stream)
    return stream.result.text.strip()


if __name__ == "__main__":
    print(json.dumps(decode()))
