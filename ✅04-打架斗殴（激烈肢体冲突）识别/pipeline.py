"""Bounded, local-only still image analysis and temporary evidence store."""

import base64
import hashlib
import io
import json
import re
import sys
import secrets
import threading
import time
import zipfile
import importlib
from pathlib import Path
from datetime import datetime, timedelta
from PIL import Image, ImageOps, UnidentifiedImageError
from scenes import scene

HERE = Path(__file__).resolve().parent
from resources import projects, enhanced, TASK

TASKS = list(projects)
GALLERY = projects.get("07", projects.get("09", HERE)) / "gallery"
OUTFIT = projects.get("09", HERE) / "outfits"


def load(folder, name):
    return json.loads((folder / name).read_text(encoding="utf-8"))


GALLERY_LIST = load(GALLERY, "manifest.json") if {"07", "09"}.intersection(TASKS) else []
QUERIES = load(GALLERY, "queries.json") if GALLERY_LIST else []
FILES = {r["file"] for r in GALLERY_LIST + QUERIES}
SAMPLES = {
    n: sorted((directory / "demo").glob("[0-9]*.jpg"), key=lambda p: int(p.stem))
    for n, directory in projects.items()
}
OUTFIT_LIST = load(OUTFIT, "manifest.json") if "09" in TASKS else []
OUTFIT_QUERIES = load(OUTFIT, "queries.json") if OUTFIT_LIST else []
OUTFIT_FILES = {r["file"] for r in OUTFIT_LIST}
CAMERAS = ("C1", "C2", "C3", "C4")
LOCK = threading.Lock()
RUNS = {}
RUN_LOCK = threading.Lock()
TTL = 900


def check(ok, reason="请求内容无效"):
    if not ok:
        raise ValueError(reason)


def as_time(val):
    check(
        isinstance(val, str) and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?", val),
        "时间格式应为本地年月日和时分秒",
    )
    try:
        return datetime.fromisoformat(val)
    except ValueError:
        raise ValueError("日期或时间无效") from None


def jpeg(im):
    out = io.BytesIO()
    im.save(out, "JPEG", quality=90)
    return out.getvalue()


def decode(raw):
    try:
        with Image.open(io.BytesIO(raw), formats=["JPEG", "PNG"]) as im:
            check(
                im.width * im.height <= 12_000_000 and getattr(im, "n_frames", 1) == 1,
                "仅接收 1200 万像素以内的单张静态图",
            )
            image = ImageOps.exif_transpose(im).convert("RGB")
            image.thumbnail((1440, 1440))
            image.info.clear()
            return image
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, OverflowError):
        raise ValueError("无法解码图片，请使用完整的 PNG 或 JPEG 静态图片") from None


def uploaded(data):
    check(
        isinstance(data, str)
        and len(data) < 4_000_000
        and data.startswith(("data:image/png;base64,", "data:image/jpeg;base64,")),
        "图片格式或体积不符合要求",
    )
    try:
        raw = base64.b64decode(data.split(",", 1)[1], validate=True)
    except ValueError:
        raise ValueError("图片编码错误") from None
    return decode(raw)


def sample(n, i):
    check(n in TASKS and 0 <= i < 12)
    if SAMPLES[n]:
        check(i < len(SAMPLES[n]))
        return SAMPLES[n][i].read_bytes()
    return scene(n, i if n != "05" or i < 3 else 3 + (i - 3) % 3)


def bootstrap():
    return dict(
        tasks=TASKS, entry=TASK, enhanced=enhanced,
        gallery=GALLERY_LIST,
        queries=QUERIES,
        outfits=OUTFIT_LIST,
        outfitQueries=OUTFIT_QUERIES,
        day=datetime.now().date().isoformat(),
        lengths={
            k: len(v) or {"04": 11, "05": 12, "03": 5, "06": 1, "08": 4}.get(k, 5)
            for k, v in SAMPLES.items()
        },
    )


def options_from(data):
    opts = data.get("options", {})
    check(isinstance(opts, dict))
    opts = dict(opts)
    allowed = {
        "borderReview",
        "context",
        "stage",
        "engine",
        "denseTiles",
        "clusterRadius",
        "clusterMove",
        "crowdRadius",
        "minCrowd",
        "polygon",
        "line",
        "thresholds",
        "capacity",
        "maxGap",
        "forbidden",
        "speed",
        "white",
        "window",
        "dwell",
        "jump",
        "quietStart",
        "quietEnd",
        "minGather",
        "enabled",
        "start",
        "end",
        "max_gap",
        "query",
    }
    check(set(opts) <= allowed, "存在未支持的设置")
    flow = data["task"] in ("01", "02", "05")
    engines = (
        ("fast", "fine", "yolox")
        if data["task"] == "06"
        else (("yolox", "rtdetr", "dfine-person") if flow else ("yolox", "rtdetr"))
    )
    if data["task"] == "01":
        engines += ("count-review",)
    check(opts.get("engine", "yolox") in engines, "检测器无效")
    if "denseTiles" in opts:
        check(flow and opts.get("engine") == "dfine-person", "密集切片只能搭配 D-FINE")
    for k, v in opts.items():
        if k in ("polygon", "line", "forbidden", "white", "stage"):
            check(
                isinstance(v, list) and (len(v) == 2 if k == "line" else 3 <= len(v) <= 24),
                "请画完整的线段或区域",
            )
            check(
                all(
                    isinstance(p, list)
                    and len(p) == 2
                    and all(type(x) in (float, int) and 0 <= x <= 1 for x in p)
                    for p in v
                ),
                "坐标越界",
            )
        elif k == "thresholds":
            check(
                isinstance(v, list)
                and len(v) == 3
                and all(type(x) is int for x in v)
                and 0 < v[0] < v[1] < v[2] <= 100000,
                "三个阈值须为递增正整数",
            )
        elif k in ("start", "end", "quietStart", "quietEnd"):
            check(isinstance(v, str) and re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", v), "时段无效")
        elif k in ("enabled", "borderReview", "context", "denseTiles"):
            check(type(v) is bool)
        elif k == "query":
            check(isinstance(v, str) and 0 < len(v.strip()) <= 120, "请填写物件描述")
        elif k != "engine":
            check(type(v) in (int, float) and 0 < v <= 100000, "请核对数字设置")
    if data["task"] == "08" and opts.get("enabled"):
        check("start" in opts and "end" in opts, "开启时请指定起止时间")
    check(("quietStart" in opts) == ("quietEnd" in opts), "白名单时段需要同时填写起止时间")
    if opts.get("context") is True:
        check(data["task"] == "04")
        opts.update(context=False, sceneFirst=True, balanced=True, quick=True)
    if "stage" in opts:
        check(data["task"] == "05")
        opts["white"] = [opts["white"], opts["stage"]] if "white" in opts else opts["stage"]
        del opts["stage"]
    return opts


def get_frames(data, task):
    built = data.get("source") == "demo"
    check(
        built or (data.get("source") == "local" and data.get("consent") is True),
        "请先核对素材授权和隐私要求",
    )
    frames = []
    if built and task in ("07", "09"):
        collection = OUTFIT_LIST if task == "09" and data.get("collection") == "outfits" else GALLERY_LIST
        frames = [dict(r) for r in collection]
    elif built:
        interval = 5 if task in ("03", "08") else 4 if task == "05" else 1
        for i in range(bootstrap()["lengths"][task]):
            frames.append(
                dict(
                    id=f"s{i}",
                    stamp=(
                        datetime.now().replace(hour=12, minute=0, second=0)
                        + timedelta(seconds=i * interval)
                    ).isoformat(timespec="seconds"),
                    camera="C1",
                    file=str(i),
                )
            )
    else:
        incoming = data.get("frames")
        check(isinstance(incoming, list) and 1 <= len(incoming) <= 80, "一次导入 1 至 80 张静态图片")
        for i, r in enumerate(incoming):
            check(isinstance(r, dict) and r.get("camera") in CAMERAS, "无效点位")
            frames.append(
                dict(
                    id=f"u{i}",
                    stamp=as_time(r.get("stamp")).isoformat(),
                    camera=r["camera"],
                    data=r.get("data"),
                )
            )
    if task in ("07", "09"):
        start = as_time(data["from"]) if data.get("from") else datetime.min
        end = as_time(data["to"]) if data.get("to") else datetime.max
        check(start <= end, "开始时间应早于结束时间")
        check(data.get("camera", "") in ("", *CAMERAS), "筛选点位无效")
        frames = [
            r
            for r in frames
            if start <= as_time(r["stamp"]) <= end
            and (not data.get("camera") or r["camera"] == data["camera"])
        ]
    check(frames, "没有符合当前条件的图片")
    frames.sort(key=lambda r: r["stamp"])
    first = as_time(frames[0]["stamp"])
    pixels = 0
    for frame in frames:
        frame["t"] = (as_time(frame["stamp"]) - first).total_seconds()
        if not built:
            im = uploaded(frame.pop("data"))
        elif task in ("07", "09"):
            base = OUTFIT if frame["file"] in OUTFIT_FILES else GALLERY
            im = decode((base / frame["file"]).read_bytes())
        else:
            im = decode(sample(task, int(frame["file"])))
        pixels += im.width * im.height
        check(pixels <= 56_000_000, "此批图片总像素过大，请缩小尺寸或分批处理")
        frame["image"] = im
    return frames


def prune():
    with RUN_LOCK:
        for token, record in list(RUNS.items()):
            if time.monotonic() - record[0] >= TTL:
                del RUNS[token]


def analyze(data):
    task = data.get("task")
    check(task in TASKS, "请选择分析任务")
    opts = options_from(data)
    frames = get_frames(data, task)
    if task in ("07", "09") and data.get("source") == "local":
        opts["real_photo"] = enhanced
    if enhanced and task == "08" and data.get("source") == "local" and opts.get("enabled"):
        opts["photoCover"] = True
    if enhanced and task == "04" and data.get("source") == "local" and opts.get("sceneFirst"):
        opts["realScene"] = "field2"
    if enhanced and task == "03" and data.get("source") == "local":
        opts["photoFall"] = "fusion"
    if task == "07":
        q = data.get("queryImage")
        check(isinstance(q, str), "请提供物件图片")
        if q in FILES:
            opts["query_image"] = decode((GALLERY / q).read_bytes())
        else:
            check(data.get("consent") is True, "请确认查询图片授权")
            opts["query_image"] = uploaded(q)
            if data.get("source") == "demo":
                opts["guard_query"] = True
    if task in ("07", "09") and data.get("source") == "local" and not enhanced:
        from object_guard import require_object_photos
        if task == "09":
            from task09 import person_reference
            check(not person_reference(opts.get("query", "")), "仅支持静态物件描述")
        require_object_photos(frames, opts.get("query_image"))
    start = time.perf_counter()
    try:
        result = importlib.import_module("task" + task).run(frames, opts)
    finally:
        if (task in ("07", "09") or (enhanced and task in ("04", "08"))) and (
            data.get("source") == "local" or str(data.get("queryImage", "")).startswith("data:")
        ):
            from object_clip import CACHE, LOCK as cache_lock

            with cache_lock:
                CACHE.clear()
            if task in ("07", "09"):
                from object_guard import clear_guard_cache
                clear_guard_cache()
    if task in ("07", "09") and data.get("source") == "local" and not enhanced:
        result["notes"][0] = "授权静物图 · 使用合成数据训练的投影或组合检索，仅供外观复核。"
    result["elapsed"] = round(time.perf_counter() - start, 3)
    result["frames"] = [{k: r[k] for k in ("id", "camera", "stamp")} for r in frames]
    token = secrets.token_hex(16)
    source = (
        "合成图推理"
        if data.get("source") == "demo" and not str(data.get("queryImage", "")).startswith("data:")
        else "本地授权图"
    )
    settings = {k: v for k, v in opts.items() if k not in ("query_image", "query")}
    for r in result["rows"]:
        r["settings"] = settings
    record = (
        time.monotonic(),
        task,
        source,
        {r["id"]: (r["stamp"], r["camera"], jpeg(r["image"])) for r in frames},
        {r["id"]: r for r in result["rows"]},
        result.get("series", []),
    )
    prune()
    with RUN_LOCK:
        while len(RUNS) >= 4:
            del RUNS[next(iter(RUNS))]
        RUNS[token] = record
    result.update(token=token, source=source)
    return result


def extract(data):
    prune()
    token = data.get("token")
    check(isinstance(token, str))
    with RUN_LOCK:
        cached = RUNS.get(token)
    check(cached, "分析缓存已清除，请重新分析")
    return cached[1:]


def register(data, ledger):
    task, source, images, rows, series = extract(data)
    key = data.get("id")
    check(isinstance(key, str) and key in rows, "未找到选中结果")
    row = rows[key]
    check(data.get("keep") is True, "请明确同意在本机留存证据")
    check(task in ("07", "09") or row.get("alert"), "仅可登记达到提示条件的结果")
    stamp, camera, _ = images[key]
    slots = [(0, key)]
    if task == "04":
        before = row["evidence_before"]
        slots += list(enumerate(before, -len(before))) + list(enumerate(row["evidence_after"], 1))
    meta = {
        "boxes": row.get("boxes", []),
        "series": series if task == "05" else [],
        "score": row.get("score"),
        "settings": row.get("settings", {}),
        "reasons": [e.get("reason", "") for e in row.get("events", [])],
    }
    # The analysis token changes on every run. Use the observed evidence for
    # the source key so re-running the same frame is idempotent in the ledger.
    frame_digest = hashlib.sha256(images[key][2]).hexdigest()
    source_key = f"{task}|{camera}|{stamp}|{key}|{frame_digest}"
    eid = ledger.add(
        source_key,
        task,
        camera,
        stamp,
        source,
        row["text"],
        meta,
        [(i, images[k][0], images[k][2]) for i, k in slots],
    )
    return {"id": eid, "day": ledger.registered_day(eid)}


def download(data):
    task, source, images, rows, _ = extract(data)
    check(task in ("07", "09") and rows, "没有可导出的物件候选")
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as package:
        index = []
        for i, (k, r) in enumerate(rows.items(), 1):
            stamp, cam, blob = images[k]
            name = f"{i:02}_{cam}_{stamp.replace(':', '-')}.jpg"
            package.writestr(name, blob)
            index.append(
                dict(file=name, source=source, camera=cam, stamp=stamp, similarity=r.get("score"))
            )
        package.writestr("index.json", json.dumps(index, ensure_ascii=False, indent=2))
    return out.getvalue()
