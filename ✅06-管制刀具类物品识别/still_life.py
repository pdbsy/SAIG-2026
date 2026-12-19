from resources import MODEL as MODEL_ROOT_DIR
"""Real still-life classification as a complement to localized crop detections."""

from functools import lru_cache
import hashlib
from pathlib import Path
import cv2
from PIL import Image
import numpy as np
from object_vision import features

BASE = MODEL_ROOT_DIR / "street-blade-real-v2"


def encode(images):
    # Two complementary views. Preserve the fine structure in very narrow frames.
    inputs = []
    for im in images:
        inputs.extend([im, im.resize((224, 224), Image.Resampling.BILINEAR)])
    return features(inputs).reshape(len(images), -1) / np.sqrt(np.float32(2))


@lru_cache(maxsize=1)
def load():
    path = BASE / "files/long-item.npz"
    expected, name = (BASE / "SHA256SUMS").read_text().strip().split()
    if name != "files/long-item.npz" or hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError("静物分类权重校验失败")
    with np.load(path, allow_pickle=False) as h:
        return dict(h)


def foreground(im):
    gray = cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2GRAY)
    h, w = gray.shape
    edges = cv2.Canny(cv2.GaussianBlur(gray, (3, 3), 0), 24, 78)
    y, x = np.nonzero(edges)
    if x.size < max(w, h) * 0.10:
        return None
    l, r = np.quantile(x, [0.01, 0.99]) / w
    t, b = np.quantile(y, [0.01, 0.99]) / h
    if max((b - t) * h, (r - l) * w) < 0.30 * max(w, h):
        return None
    return [
        max(0.0, float(l) - 0.04),
        max(0.0, float(t) - 0.04),
        min(1.0, float(r) + 0.04),
        min(1.0, float(b) + 0.04),
    ]


def candidate(image):
    model = load()
    vec = encode([image])[0]
    margin = float(vec @ model["coef"] + model["bias"])
    if margin < model["cut"] or float(np.max(model["support"] @ vec)) < model["min_sim"]:
        return None
    box = foreground(image)
    if not box:
        return None
    return [*box, "静物长刃外观 · 边缘粗定位待复核", float(1 / (1 + np.exp(-4 * margin)))]
