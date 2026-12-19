from resources import MODEL as MODEL_ROOT_DIR
"""Static context adapters for activity review. No person embeddings or cross-frame identification."""

from functools import lru_cache
from pathlib import Path
import hashlib
import numpy as np
from object_vision import features
from object_clip import image_embeddings

ROOT = MODEL_ROOT_DIR


@lru_cache(maxsize=2)
def context_model(task):
    directory = (
        ROOT
        / {
            "04": "street-interaction-field-v3",
            "04b": "street-interaction-field-v4",
            "08": "street-cover-real-v2",
        }[task]
    )
    expected, name = (directory / "SHA256SUMS").read_text().strip().split()
    path = directory / "files" / "context.npz"
    if name != "files/context.npz" or hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError("实拍分类权重摘要不匹配")
    with np.load(path, allow_pickle=False) as model:
        return dict(model)


def evaluate(task, image, x=None):
    model = context_model(task)
    if x is None:
        x = features([image])[0]
    sim = float(np.max(model["reference"] @ x))
    value = float(x @ model["weight"] + model["bias"] - model["threshold"])
    if "clip" in model:
        value += float(image_embeddings([image], stable=True)[0] @ model["clip"])
    return value, sim


def action_review(image, x):
    value, sim = evaluate("04", image, x)
    if sim < 0.34:
        return None
    return value, value >= 0


def mirrored_review(image, x):
    from PIL import ImageOps

    value, sim = evaluate("04b", image, x)
    if sim < 0.34:
        return None
    # Similarity is gated on the original only. Skip the second SigLIP2
    # embedding if its coefficient vector is identically zero.
    skip = not np.any(context_model("04b")["weight"])
    mirrored, _ = evaluate("04b", ImageOps.mirror(image), x if skip else None)
    score = (mirrored + value) / 2
    return score, score >= 0
