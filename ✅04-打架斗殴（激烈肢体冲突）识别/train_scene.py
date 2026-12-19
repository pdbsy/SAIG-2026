"""Fit a frozen SigLIP2 linear head to a complementary whole-scene task.
The only inputs are newly rendered static diagrams, never user-supplied images.
"""

from pathlib import Path
from time import perf_counter
import json, hashlib, sys
import numpy as np
from PIL import Image, ImageEnhance

from demo_actions import make_action
from object_vision import features

TYPES = ("conflict", "play", "dance", "hug", "walk", "stand", "sit")


def data(seed, n):
    samples = []
    categories = []
    for i in range(n):
        for code, key in enumerate(TYPES):
            rng = np.random.default_rng(seed + i * 83 + code)
            photo = make_action(key, seed + i * 83 + code)
            if rng.integers(2):
                photo = photo.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
            photo = ImageEnhance.Contrast(photo).enhance(rng.uniform(0.75, 1.18))
            photo = ImageEnhance.Brightness(photo).enhance(rng.uniform(0.82, 1.14))
            samples.append(photo)
            categories.append(key)
    return features(samples).astype(float), np.array(categories)


def train(folder):
    x, labels = data(11620351, 96)
    z, truth = data(14203881, 32)
    center = x.mean(0)
    a = (x - center) * 12
    # Weighted ridge, with more weight on hard negative classes than unrelated poses.
    w = np.sqrt(
        np.array([3.0 if s == "conflict" else 0.4 if s in ("stand", "sit") else 1.0 for s in labels])
    )
    b = (labels == "conflict").astype(float)
    mean = np.average(b, weights=w * w)
    matrix = a * w[:, None]
    scale = float(np.quantile((z @ x.T).max(1), 0.01) - 0.005)
    attempts = []
    hard = np.isin(truth, ["dance", "play", "hug", "walk"])
    models = []
    for reg in [0.1, 1.0, 5.0]:
        vector = np.linalg.solve(matrix @ matrix.T + reg * np.eye(len(x)), w * (b - mean))
        weight = 12 * (matrix.T @ vector)
        bias = mean - center @ weight
        scores = z @ weight + bias
        cutoff = float(np.quantile(scores[hard], 0.96, method="higher") + 0.001)
        tp = int((scores[truth == "conflict"] >= cutoff).sum())
        fp = int((scores[hard] >= cutoff).sum())
        attempts.append(dict(regularization=reg, threshold=cutoff, tp=tp, fp=fp))
        models.append((weight, bias, cutoff))
    choice = max(range(len(models)), key=lambda i: (attempts[i]["tp"], -attempts[i]["fp"]))
    weight, bias, cutoff = models[choice]
    metrics = {
        "train": len(x),
        "validation": len(z),
        "validation_positives": 32,
        "validation_hard_negatives": 128,
        "attempts": attempts,
        "selected": choice,
        "minimum": scale,
    }
    print(metrics)
    path = folder / "balanced.npz"
    np.savez(
        path, reference=x.astype(np.float32), weight=weight, bias=bias, threshold=cutoff, minimum=scale
    )
