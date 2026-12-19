from resources import MODEL as MODEL_ROOT_DIR
"""Retain actual body boxes and foot points. Never use a synthetic box or a head trajectory."""

from pathlib import Path
from functools import lru_cache
import hashlib, json
from alternate import predict
from dense_person import detect


@lru_cache(maxsize=1)
def calibration():
    base = MODEL_ROOT_DIR / "street-density-calibration-v3"
    path = base / "files" / "count.json"
    digest, filename = (base / "SHA256SUMS").read_text().split()
    if filename != "files/count.json" or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError("自适应人数校准文件损坏")
    return json.loads(path.read_text())


def people(image):
    from task01 import partition_people

    rt = [b for b in predict(image) if b[4] == "行人"]
    base, _ = partition_people(rt, image)
    model = calibration()
    size = len(base)
    if size < model["crowd"]:
        return rt
    cut = model["cut"] + model["sparse_guard"] * (size < model["crowd"] * 1.5)
    dense = detect(image, cut)
    valid, _ = partition_people(dense, image)
    return dense if len(valid) > size else rt


def review(image, coarse_count):
    from resources import enhanced
    if not enhanced:
        return detect(image, 0.55)
    rule = calibration()
    cut = 0.55
    if coarse_count >= rule["crowd"]:
        cut = rule["cut"] + rule["sparse_guard"] * (coarse_count < 1.5 * rule["crowd"])
    return detect(image, cut)
