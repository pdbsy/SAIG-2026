"""按题恢复仓库发布的模型。运行 python3 model/restore.py --list 查看清单。"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tarfile
import tempfile
import time
from urllib.request import urlopen

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
INDEX = json.loads((HERE / "index.json").read_text(encoding="utf-8"))
BASE = "https://github.com/pdbsy/SAIG-2026/releases/download/" + INDEX["release"] + "/"
MB = 1024 * 1024


def matches(path, entry):
    if not path.is_file() or path.stat().st_size != entry["bytes"]:
        return False
    digest = hashlib.sha256()
    with path.open("rb") as src:
        for block in iter(lambda: src.read(2 * MB), b""):
            digest.update(block)
    return digest.hexdigest() == entry["sha256"]


def safe(base, name):
    if not re.fullmatch(r"[A-Za-z0-9._/-]+", name) or set(name.split("/")) & {"", ".", ".."}:
        raise ValueError("清单路径错误")
    path = base
    for part in name.split("/"):
        path /= part
        if path.is_symlink():
            raise ValueError(f"目标路径已是符号链接，保留原文件 {path}")
    return path


def fetch(part, cache, source):
    name = part["asset"]
    if not re.fullmatch(r"[a-z0-9-]+\.tar\.part\d{3}", name):
        raise ValueError("分卷名错误")
    path = safe(cache, name)
    if matches(path, part):
        return path
    if source:
        raise ValueError("未找到正确的离线分卷 " + name)
    for attempt in range(4):
        temp = None
        try:
            with urlopen(BASE + name, timeout=150) as remote, tempfile.NamedTemporaryFile(
                dir=cache, prefix="download-", delete=False
            ) as output:
                temp = Path(output.name)
                shutil.copyfileobj(remote, output, MB)
            if not matches(temp, part):
                raise ValueError("校验失败 " + name)
            temp.replace(path)
            return path
        except (OSError, ValueError):
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)
        finally:
            if temp is not None:
                temp.unlink(missing_ok=True)


class Parts:
    """逐个读取已校验的分卷，不额外生成合并包。"""
    def __init__(self, parts):
        self.paths = iter(parts)
        self.file = None

    def read(self, size):
        pieces = []
        while size:
            if self.file is None:
                path = next(self.paths, None)
                if path is None:
                    break
                self.file = path.open("rb")
            data = self.file.read(size)
            if not data:
                self.close()
                continue
            pieces.append(data)
            size -= len(data)
        return b"".join(pieces)

    def close(self):
        if self.file:
            self.file.close()
            self.file = None


def materialize(group, source, check_only):
    folder = safe(HERE, group["key"])
    dest = safe(folder, "files")
    files = {x["file"]: x for x in group["files"]}
    if all(matches(safe(dest, name), entry) for name, entry in files.items()):
        print(group["key"], "已校验", flush=True)
        return dest
    if check_only:
        raise ValueError(group["key"] + " 未安装或文件校验失败")
    if dest.exists():
        raise ValueError(f"保留未通过校验的已有目录 {dest}，请手动移走后重试")
    cache = source or safe(folder, ".download")
    if not source:
        cache.mkdir(exist_ok=True)
    parts = []
    for i, data in enumerate(group["parts"], 1):
        print(group["key"], f'{i}/{len(group["parts"])}', data["asset"], flush=True)
        parts.append(fetch(data, cache, source))
    stream = Parts(parts)
    try:
        with tempfile.TemporaryDirectory(dir=folder, prefix=".partial-") as work:
            stage = Path(work) / "files"
            stage.mkdir()
            with tarfile.open(fileobj=stream, mode="r|", bufsize=MB) as archive:
                for member in archive:
                    if not member.isfile():
                        raise ValueError("不支持的分卷条目")
                    if member.name == "Notice.txt" or member.name in [
                        "licenses/" + name for name in group["licenses"]
                    ]:
                        continue
                    name = member.name.removeprefix("weights/")
                    if not member.name.startswith("weights/") or name not in files:
                        raise ValueError("分卷包含清单外的文件")
                    entry = files.pop(name)
                    if entry["bytes"] != member.size:
                        raise ValueError("文件大小不符 " + name)
                    output = safe(stage, name)
                    output.parent.mkdir(parents=True, exist_ok=True)
                    with archive.extractfile(member) as data, output.open("xb") as sink:
                        shutil.copyfileobj(data, sink, MB)
                    if not matches(output, entry):
                        raise ValueError("模型校验失败 " + name)
            if files:
                raise ValueError("模型包缺少文件")
            stage.rename(dest)
    finally:
        stream.close()
    if not source:
        for part in parts:
            part.unlink()
    return dest


def project_dir(n):
    if not re.fullmatch(r"[0-9]{2}", n):
        raise ValueError("题号错误")
    candidates = [p for p in [ROOT / "SAIG-60" / n, *ROOT.glob(n + "-*"), *ROOT.glob("✅" + n + "-*")]
                  if p.is_dir() and (p / "server.py").is_file()]
    if len(candidates) != 1 or candidates[0].is_symlink() or candidates[0].resolve() != candidates[0]:
        raise ValueError(f"请在仓库内保留一份 #{n} 项目目录")
    return candidates[0]


def link(group, model_dir, n, check_only):
    project = project_dir(n)
    folder = safe(project, group["projects"][n])
    for item in group["files"]:
        source = safe(model_dir, item["file"])
        name = group.get("aliases", {}).get(n, item["file"])
        target = folder / name
        if target.is_symlink() or target.exists():
            if not (target.is_file() and (source.samefile(target) or matches(target, item))):
                raise ValueError(f"保留与模型清单不一致的已有文件 {target}")
            continue
        if check_only:
            raise ValueError(f"题目尚未关联 {target}")
        target = safe(folder, name)
        target.parent.mkdir(exist_ok=True, parents=True)
        try:
            target.symlink_to(os.path.relpath(source, target.parent))
        except (OSError, NotImplementedError):
            try:
                os.link(source, target)
            except OSError:
                with source.open("rb") as src, target.open("xb") as out:
                    shutil.copyfileobj(src, out, MB)
    if group["key"] in ("z-image", "qwen-asr"):
        stamp = safe(folder, ".verified")
        # 此处仅记录分发文件摘要验证，不宣称已做设备推理。
        if not stamp.exists():
            if check_only:
                raise ValueError(f"缺少文件校验标记 {stamp}")
            stamp.write_text(group.get("revision", '{"files_sha256_verified": true}'), encoding="utf-8")
    print("#" + n, group["name"], "文件就绪")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("projects", nargs="*", help="题号或模型代号，可指定多项")
    parser.add_argument("--list", action="store_true", help="查看题目与下载大小")
    parser.add_argument("--check", action="store_true", help="只检查本地权重与关联，不联网")
    parser.add_argument("--source", type=Path, help="从已下载的分卷目录离线恢复")
    parser.add_argument("--cache-only", action="store_true", help="仅还原到 model，不关联题目")
    args = parser.parse_args()
    models = INDEX["models"]
    if args.list or not args.projects:
        for group in models:
            print(group["key"], ",".join(group["projects"]), group["name"],
                  f'{group["bytes"] / MB:.1f} MiB')
        return
    keys = set(args.projects)
    known = {m["key"] for m in models} | {n for m in models for n in m["projects"]}
    if keys - known:
        parser.error("未收录的题号或模型 " + ", ".join(sorted(keys - known)))
    for item in models:
        selected = keys.intersection(item["projects"])
        if item["key"] in keys:
            selected.update(item["projects"])
        if not selected:
            continue
        group = json.loads((safe(HERE, item["key"]) / "manifest.json").read_text(encoding="utf-8"))
        model_dir = materialize(group, args.source, args.check)
        if not args.cache_only:
            for n in sorted(selected):
                link(group, model_dir, n, args.check)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, tarfile.TarError) as error:
        sys.exit("模型恢复未完成。"+str(error))
