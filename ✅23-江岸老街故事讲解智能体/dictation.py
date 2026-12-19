"""One bounded, memory-only SenseVoice transcription on the loopback web server."""
from importlib.machinery import EXTENSION_SUFFIXES
import os
from pathlib import Path
import re
import subprocess
import sys
import threading

ROOT = Path(__file__).resolve().parent
RUNTIME = ROOT / ".sense-runtime"
MODEL = ROOT / "models" / "sense-voice"
RATE = 16000
MAX_BYTES = RATE * 2 * 15
_GATE = threading.Lock()


def available():
    return ((MODEL / "model.int8.onnx").is_file() and (MODEL / "tokens.txt").is_file()
            and (RUNTIME / "numpy").is_dir()
            and any((RUNTIME / "sherpa_onnx" / "lib" / ("_sherpa_onnx" + suffix)).is_file()
                    for suffix in EXTENSION_SUFFIXES))


def transcribe(pcm, language):
    if language not in ("zh", "en") or len(pcm) % 2 or not 0 < len(pcm) <= MAX_BYTES:
        raise ValueError("invalid audio")
    if len(pcm) < RATE // 2 or not any(pcm):
        return ""
    if not available():
        raise OSError("no local recognizer")
    if not _GATE.acquire(timeout=1):
        raise BlockingIOError("busy")
    try:
        # No temporary files, no project credentials or browser data in the child.
        result = subprocess.run([sys.executable, "-I", "-B", str(Path(__file__).resolve()), language],
                                input=pcm, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                cwd=ROOT, timeout=14, check=True, env={"LANG": "en_US.UTF-8"})
    finally:
        _GATE.release()
    text = result.stdout.decode("utf-8").strip()
    if language == "zh":
        # Narrow correction of homophones only within a known proper name.
        text = re.sub(r"(?:8|八|巴)\s*[公工宫功]\s*房子", "巴公房子", text)
    return text if 0 < len(text) <= 250 and re.search(r"[a-zA-Z\u3400-\u9fff]", text) else ""


def _decode(pcm, language):
    sys.path.insert(0, str(RUNTIME))
    import numpy as np
    import sherpa_onnx

    signal = np.frombuffer(pcm, dtype="<i2").astype("float32") / 32768
    # Require more than a transient click or near-silence before decoding.
    frames = signal[:len(signal) // 320 * 320].reshape(-1, 320)
    if (np.std(frames, axis=1) > 0.002).sum() < 6:
        return ""
    model = sherpa_onnx.OfflineRecognizer.from_sense_voice(
        model=str(MODEL / "model.int8.onnx"), tokens=str(MODEL / "tokens.txt"),
        num_threads=3, language=language, use_itn=True)
    stream = model.create_stream()
    stream.accept_waveform(RATE, signal)
    model.decode_stream(stream)
    return re.sub(r"<\|[^|]*\|>", "", stream.result.text).strip()


if __name__ == "__main__":
    audio = sys.stdin.buffer.read(MAX_BYTES + 1)
    if RATE // 2 <= len(audio) <= MAX_BYTES and len(audio) % 2 == 0 and sys.argv[1] in ("zh", "en"):
        sys.stdout.buffer.write(_decode(audio, sys.argv[1]).encode("utf-8"))
