"""Reproducible synthetic-joint training. No human records or comparison-project data."""

import json
from pathlib import Path
import numpy as np
from action_pose import HEAD, fall_features, pair_features

BASE = np.zeros((17, 2))
BASE[:5] = [[0, -0.62], [-0.05, -0.64], [0.05, -0.64], [-0.13, -0.62], [0.13, -0.62]]
BASE[5:] = [
    [-0.29, 0],
    [0.29, 0],
    [-0.4, 0.52],
    [0.4, 0.52],
    [-0.4, 1],
    [0.4, 1],
    [-0.18, 0.95],
    [0.18, 0.95],
    [-0.2, 1.83],
    [0.2, 1.83],
    [-0.2, 2.65],
    [0.2, 2.65],
]


def rotate(p, theta):
    return p @ np.array([[np.cos(theta), np.sin(theta)], [-np.sin(theta), np.cos(theta)]])


def fall_sample(kind, rng, actor):
    p = BASE.copy()
    p[:, 0] *= actor
    if kind == "fall":
        p = rotate(p, rng.choice([-1, 1]) * rng.uniform(1.05, 1.95))
        p[13:] += rng.normal(0, 0.18, (4, 2))
    elif kind == "sit":
        p[13:] = [[-0.33, 1.02], [0.33, 1.02], [-0.35, 1.84], [0.35, 1.84]]
        p = rotate(p, rng.uniform(-0.2, 0.2))
    elif kind == "crouch":
        p[11:] = [[-0.2, 0.72], [0.2, 0.72], [-0.57, 0.86], [0.57, 0.86], [-0.2, 1.28], [0.2, 1.28]]
        p[9:11] += [[0, -0.15], [0, -0.15]]
        p = rotate(p, rng.uniform(-0.35, 0.35))
    elif kind in ("tie", "bend"):
        p[:11] = rotate(p[:11] - [0, 0.95], rng.choice([-1, 1]) * rng.uniform(0.95, 1.45)) + [0, 0.95]
        p[9:11] = [[-0.2, 1.92], [0.2, 1.92]]
    elif kind == "stand":
        p = rotate(p, rng.uniform(-0.3, 0.3))
    p += rng.normal(0, 0.06, p.shape)
    p *= rng.uniform(0.7, 1.4)
    p += rng.uniform(-5, 5, 2)
    return p


def pair_sample(kind, rng, actor):
    p, q = BASE.copy(), BASE.copy()
    gap = rng.uniform(0.8, 1.6)
    if kind == "conflict":
        gap = rng.uniform(0.9, 1.9)
        p[8] = [0.8, -0.06]
        p[10] = [gap - 0.26, rng.uniform(-0.55, 0.4)]
        q[7] = [-0.50, 0.12]
        q[9] = [-0.72, rng.uniform(-0.48, 0.2)]
        if rng.random() < 0.6:
            q[8] = [0.47, -0.30]
            q[10] = [0.26, -0.54]
        p = rotate(p, rng.uniform(-0.2, 0.08))
        q = rotate(q, rng.uniform(-0.35, 0.0))
    elif kind == "hug":
        gap = rng.uniform(0.38, 0.78)
        p[7:11] = [[-0.21, 0.32], [0.58, 0.22], [0.4, 0.48], [gap + 0.27, 0.28]]
        q[7:11] = [[-0.54, 0.20], [0.32, 0.25], [-gap - 0.23, 0.34], [-0.20, 0.52]]
    elif kind == "dance":
        gap = rng.uniform(1.05, 2.40)
        p[7:11] = [[-0.6, -0.1], [0.66, -0.2], [-0.85, -0.5], [gap * 0.5, -0.5]]
        q[7:11] = [[-0.62, -0.16], [0.67, -0.1], [-gap * 0.5, -0.5], [0.8, -0.55]]
    elif kind == "play":
        gap = rng.uniform(1.3, 2.35)
        p[7:11] = [[-0.49, 0.18], [0.5, 0.35], [-0.55, 0.42], [gap * 0.43, 0.46]]
        q[7:11] = [[-0.4, 0.35], [0.5, 0.12], [-gap * 0.43, 0.46], [0.6, 0.15]]
    elif kind == "walk":
        gap = rng.uniform(0.9, 2.5)
    q += [gap, rng.uniform(-0.12, 0.12)]
    p[:, 0] *= actor
    q[:, 0] *= actor
    p += rng.normal(0, 0.08, p.shape)
    q += rng.normal(0, 0.08, q.shape)
    if rng.random() < 0.5:
        p[:, 0] *= -1
        q[:, 0] *= -1
    return p, q


def dataset(mode, groups, seed):
    features, labels, kinds = [], [], []
    classes = (
        ("fall", "sit", "crouch", "tie", "bend", "stand")
        if mode == "fall"
        else ("conflict", "hug", "dance", "play", "walk")
    )
    for group in groups:
        rng = np.random.default_rng(seed + group * 19)
        actor = rng.uniform(0.60, 1.42)
        for kind in classes:
            for _ in range(25):
                if mode == "fall":
                    f = fall_features(fall_sample(kind, rng, actor))
                else:
                    f = pair_features(*pair_sample(kind, rng, actor))
                features.append(f)
                labels.append(int(kind == classes[0]))
                kinds.append(kind)
    return np.array(features), np.array(labels), np.array(kinds)


def train(mode):
    x, y, _ = dataset(mode, range(24), 25)
    mean = x.mean(0)
    std = np.maximum(x.std(0), 0.05)
    z = (x - mean) / std
    rng = np.random.default_rng(89)
    w1 = rng.normal(0, 0.15, (x.shape[1], 24))
    b1 = np.zeros(24)
    w2 = rng.normal(0, 0.12, (24, 2))
    b2 = np.zeros(2)
    # Class-balanced supervised cross entropy, minibatch gradient descent.
    class_weight = np.where(y == 1, len(y) / (2 * y.sum()), len(y) / (2 * (len(y) - y.sum())))
    for _ in range(90):
        for ids in np.array_split(rng.permutation(len(y)), max(1, len(y) // 128)):
            zz = z[ids]
            h = np.tanh(zz @ w1 + b1)
            logits = h @ w2 + b2
            exp = np.exp(logits - logits.max(axis=1, keepdims=True))
            p = exp / exp.sum(axis=1, keepdims=True)
            p[np.arange(len(ids)), y[ids]] -= 1
            p *= class_weight[ids, None] / len(ids)
            dh = (p @ w2.T) * (1 - h * h)
            w2 -= 0.065 * (h.T @ p + 1e-4 * w2)
            b2 -= 0.065 * p.sum(0)
            w1 -= 0.065 * (zz.T @ dh + 1e-4 * w1)
            b1 -= 0.065 * dh.sum(0)
    HEAD.mkdir(parents=True, exist_ok=True)
    np.savez(HEAD / f"{mode}.npz", mean=mean, std=std, w1=w1, b1=b1, w2=w2, b2=b2)
    xx, yy, kinds = dataset(mode, range(7), 98261)  # entirely different generator seeds and actor groups
    hh = np.tanh(((xx - mean) / std) @ w1 + b1)
    logits = hh @ w2 + b2
    ex = np.exp(logits - logits.max(axis=1, keepdims=True))
    probs = ex[:, 1] / ex.sum(axis=1)
    pred = probs >= 0.77
    return {
        "training_samples": len(y),
        "training_actor_groups": 24,
        "holdout_samples": len(yy),
        "holdout_actor_groups": 7,
        "gate": 0.77,
        "by_synthetic_class": {
            str(k): {"count": int(np.sum(kinds == k)), "candidate_count": int(np.sum(pred[kinds == k]))}
            for k in np.unique(kinds)
        },
        "positive_recall": float(np.mean(pred[yy == 1])),
        "negative_rate": float(np.mean(pred[yy == 0])),
        "scope": "synthetic keypoint geometry only; does not validate photograph recognition",
    }


