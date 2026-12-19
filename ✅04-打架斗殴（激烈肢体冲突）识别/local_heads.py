from resources import MODEL as MODEL_ROOT_DIR
"""Load and verify small locally trained (non-pickle) classification heads."""

from functools import lru_cache
import hashlib
from pathlib import Path
import numpy as np

ROOT = MODEL_ROOT_DIR / "saig-03-04-06-08-local"


@lru_cache(maxsize=4)
def head(name):
    entries = {
        file: sha
        for sha, file in (
            line.split() for line in (ROOT / "SHA256SUMS").read_text().splitlines() if line.strip()
        )
    }
    relative = f"files/{name}.npz"
    path = ROOT / relative
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != entries[relative]:
            raise RuntimeError(f"本地训练头校验失败 {name}")
    with np.load(path, allow_pickle=False) as archive:
        return {key: archive[key] for key in archive.files}
