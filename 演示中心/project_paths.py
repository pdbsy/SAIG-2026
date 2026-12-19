"""Locate a single runnable project in a development or public checkout."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / "SAIG-60"


def project_dir(n, *, required=True):
    if not re.fullmatch(r"[0-9]{2}", n):
        raise ValueError("题号格式不正确。")
    launch = "server.mjs" if n == "11" else "server.py"
    matches = [p for p in [WORK / n, ROOT / ("#" + n), *ROOT.glob(n + "-*"), *ROOT.glob("✅" + n + "-*")]
               if p.is_dir() and (p / launch).is_file()]
    if not matches and not required:
        return WORK / n
    if (len(matches) != 1 or matches[0].resolve() != matches[0]
            or (matches[0] / launch).is_symlink()):
        raise ValueError(f"请检查 #{n} 的项目目录，需要保留一份完整的本地副本。")
    return matches[0]
