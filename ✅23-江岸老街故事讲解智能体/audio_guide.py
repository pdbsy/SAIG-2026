"""Local macOS audio fallback. Only static catalogue sentences are accepted."""
import io
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import wave
from functools import lru_cache

from catalog import BUILDINGS, CLARIFICATIONS

VOICES = {"zh":"Tingting", "en":"Samantha"}
SENTENCES = {fact.id:(fact.zh, fact.en) for site in BUILDINGS for fact in site.facts}
SENTENCES.update({key:(note["zh"],note["en"]) for key,note in CLARIFICATIONS.items()})
SENTENCES["unknown"] = ("暂无确切资料。", "There is no confirmed information.")
AUDIO_LOCK = threading.Lock()

@lru_cache(maxsize=12)
def recording(language, ids):
    if language not in VOICES or not ids or len(ids)>10 or any(key not in SENTENCES for key in ids):
        raise ValueError("Unknown audio selection")
    if not Path("/usr/bin/say").is_file():
        raise OSError("No local speech service")
    text = " ".join(SENTENCES[key][language=="en"] for key in ids)
    with AUDIO_LOCK, tempfile.TemporaryDirectory(prefix="guide23-voice-") as tmp:
        audio = Path(tmp) / "guide.wav"
        subprocess.run(["/usr/bin/say", "-v", VOICES[language], "-r", "175",
                        "--file-format=WAVE","--data-format=LEI16@22050","-o",str(audio),text],
                       env={k:os.environ[k] for k in ("HOME","LANG","TMPDIR","PATH") if k in os.environ},
                       timeout=14, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        raw = audio.read_bytes()
        with wave.open(io.BytesIO(raw)) as sound:
            if sound.getnframes() < 1000 or not any(sound.readframes(sound.getnframes())):
                raise OSError("Empty audio")
        return raw
