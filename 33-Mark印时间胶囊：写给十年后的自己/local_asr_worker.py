"""Isolated, local-only transcription process for one WAV answer."""
from contextlib import redirect_stdout
import json
from pathlib import Path
import os
import sys

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
MODEL = Path(__file__).resolve().parent / ".voice-models" / "asr"


def main():
    if len(sys.argv) != 2 or not (MODEL / "config.json").is_file():
        return 2
    with redirect_stdout(sys.stderr):
        from mlx_audio.stt.utils import load_model
        model = load_model(str(MODEL))
    if sys.argv[1] == "--stdio":
        print(json.dumps({"ready": True}), flush=True)
        for line in sys.stdin:
            try:
                request = json.loads(line)
                with redirect_stdout(sys.stderr):
                    result = model.generate(request["path"], language="Chinese")
                print(json.dumps({"text": result.text}, ensure_ascii=False), flush=True)
            except Exception:
                print(json.dumps({"error": True}), flush=True)
    else:
        with redirect_stdout(sys.stderr):
            result = model.generate(sys.argv[1], language="Chinese")
        print(json.dumps({"text": result.text}, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
