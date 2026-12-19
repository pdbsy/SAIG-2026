"""Only the reviewed, publicly distributable illustrations may reach the API."""
import hashlib
import json
from pathlib import Path

from grading import digest

SUITE = "442a6e39ac92fd43316f4ded237114cfabcf2555a2594b636e10e5deeac824a4"
ROOT = Path(__file__).resolve().parents[2]


def demo_folder(n):
    # The internal layout uses NN, the repository uses NN-title or ✅NN-title.
    candidates = [ROOT / n, *ROOT.glob(f"✅{n}-*"), *ROOT.glob(f"{n}-*")]
    paths = [p / "api_demo" for p in candidates if p.is_dir()]
    if len(paths) != 1 or paths[0].resolve() != paths[0] or not paths[0].is_dir():
        raise ValueError(f"请保留完整的 01–10 目录，检查第 {n} 题的 api_demo。")
    return paths[0]


def asset(path, limit):
    if path.is_symlink() or not path.is_file() or path.stat().st_size > limit:
        raise ValueError("演示文件无效，已阻止调用。")
    return path.read_bytes()


def checked():
    dirs = {f"{i:02}": demo_folder(f"{i:02}") for i in range(1, 10)}
    rows = {n: json.loads(asset(folder / "case.json", 16384)) for n, folder in dirs.items()}
    if digest(rows) != SUITE:
        raise ValueError("公开题单已变化，已阻止调用。")
    cases = {}
    for n, row in rows.items():
        images = []
        for index, key in enumerate(row["sha256"], 1):
            data = asset(dirs[n] / f"{index:02}.jpg", 3_000_000)
            if hashlib.sha256(data).hexdigest() != key:
                raise ValueError(f"第 {n} 题图片校验失败，已阻止调用。")
            images.append(data)
        cases[n] = dict(images=images, prompt=row["prompt"], expected=row["expected"])
    return cases
