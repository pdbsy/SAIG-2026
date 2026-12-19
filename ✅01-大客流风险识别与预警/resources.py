"""Offline model inventory. No remote calls during inference or --check."""
from pathlib import Path, PurePosixPath
import hashlib
import json
import os
import shutil
import sys
import tempfile
import urllib.request
import zipfile

HOME = Path(__file__).resolve().parent
MODEL = Path(os.environ.get("SAIG_STREET_MODEL_DIR") or HOME.parent / "model").expanduser().resolve()
TASK = "01"
projects = {}
entries = {}
enhanced = os.getenv("SAIG_STREET_RESEARCH") == "1"


def configure(suite=False):
    if suite:
        for i in range(1, 10):
            number = f"{i:02d}"
            choices = [p for p in HOME.parent.glob("✅" + number + "-*") if (p / ("task" + number + ".py")).is_file()]
            if len(choices) != 1 or choices[0].is_symlink():
                raise ValueError(f"联动需要唯一可信的同级目录 ✅{number}-…")
            projects[number] = choices[0]
            sys.path.append(str(choices[0]))
    elif TASK != "10":
        projects[TASK] = HOME
    for directory in projects.values():
        for row in json.loads((directory / "models.json").read_text(encoding="utf-8")):
            if row["kind"] == "research" and not enhanced:
                continue
            rel = row["path"]
            if rel in entries and entries[rel].get("sha256") != row.get("sha256"):
                raise ValueError("模型版本冲突 " + rel)
            entries[rel] = row


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verify_model(rel):
    row = entries[rel]
    path = MODEL / rel
    if not path.is_file():
        raise ValueError("缺少本地模型 " + rel)
    expected = row.get("sha256")
    if "url" not in row:
        sums = path.parents[1] / "SHA256SUMS"
        index = {name: sha for sha, name in (s.split() for s in sums.read_text().splitlines() if s.strip())}
        recorded = index.get("files/" + path.name)
        if row["kind"] == "research" and recorded != expected:
            raise ValueError("扩展清单不符 " + rel)
        expected = recorded
    if digest(path) != expected:
        raise ValueError("模型校验失败 " + rel)
    return path


def check_models(quiet=False):
    errors = []
    for rel in entries:
        try:
            verify_model(rel)
        except (OSError, ValueError) as exc:
            errors.append(str(exc))
    if not quiet:
        print(f"本地模型 {len(entries) - len(errors)}/{len(entries)} 项通过校验")
        for message in errors:
            print(message)
    return errors


def fetch(row):
    target = MODEL / row["path"]
    if target.exists() or target.is_symlink():
        verify_model(row["path"])
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    print("下载固定版本", row["path"], flush=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        raw = Path(tmp) / "upstream"
        with urllib.request.urlopen(row["url"], timeout=120) as response, raw.open("xb") as out:
            shutil.copyfileobj(response, out, 1024 * 1024)
        candidate = raw
        if row.get("member"):
            candidate = Path(tmp) / "extracted"
            with zipfile.ZipFile(raw) as z:
                matches = [p for p in z.infolist() if PurePosixPath(p.filename).name == row["member"]]
                if len(matches) != 1:
                    raise ValueError("压缩包内容与固定清单不符")
                with z.open(matches[0]) as src, candidate.open("xb") as out:
                    shutil.copyfileobj(src, out, 1024 * 1024)
        if digest(candidate) != row["sha256"]:
            raise ValueError("上游文件校验失败 " + row["path"])
        os.link(candidate, target)


def build_head(rel):
    target = MODEL / rel
    if target.exists() or target.is_symlink():
        verify_model(rel)
        return
    root = target.parents[1]
    root.mkdir(parents=True, exist_ok=True)
    print("用程序生成的独立样本训练", target.name, flush=True)
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        folder = Path(tmp)
        if TASK in ("03", "04") and target.name != "balanced.npz":
            import train_actions
            train_actions.HEAD = folder
            train_actions.train(target.stem)
        elif TASK == "04":
            import train_scene
            train_scene.train(folder)
        elif TASK in ("06", "08"):
            import train_objects
            train_objects.HEAD = folder
            classes = train_objects.CLASSES_06 if TASK == "06" else train_objects.CLASSES_08
            train_objects.train(classes, target.stem, folder)
        elif TASK in ("07", "09"):
            import train_projection
            train_projection.train(folder, TASK)
        else:
            raise ValueError("未知训练项 " + rel)
        candidate = folder / target.name
        checksum = digest(candidate)
        # Different projects may share a checksum file. Refuse concurrent writes.
        lock = root / ".preparing"
        lock.mkdir()
        try:
            target.parent.mkdir(exist_ok=True)
            sums = root / "SHA256SUMS"
            old = sums.read_text().splitlines() if sums.exists() else []
            filename = "files/" + target.name
            if any(row.split()[-1] == filename for row in old if row.strip()):
                raise ValueError("已有摘要但权重缺失。请核对或使用新的模型目录")
            (folder / "sums").write_text("\n".join(old + [checksum + "  " + filename]) + "\n")
            os.link(candidate, target)
            (folder / "sums").replace(sums)
        finally:
            lock.rmdir()
    verify_model(rel)


def prepare_models():
    for row in entries.values():
        if row["kind"] == "upstream":
            fetch(row)
    for rel, row in entries.items():
        if row["kind"] == "generated":
            build_head(rel)
