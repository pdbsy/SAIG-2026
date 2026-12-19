"""Train two small local projection heads; leave model and evaluation untouched."""

from __future__ import annotations
import hashlib
import json
import time
import random
import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image

from generate_gallery import GALLERY, OBJECTS, render
from object_clip import HEAD_ROOT, image_embeddings, text_embeddings, photo_scores, language_scores

SEED = 1907
MIX07 = 0.52
MIX09 = 0.50


def multi_positive(logits, mask):
    log_prob = logits - logits.logsumexp(dim=1, keepdims=True)
    return -(log_prob.masked_fill(~mask, 0.0).sum(dim=1) / mask.sum(dim=1).clamp_min(1)).mean()


def train_photo(vision, labels):
    torch.manual_seed(SEED)
    x = torch.tensor(vision)
    y = torch.tensor(labels)
    head = torch.nn.Linear(512, 96, bias=False)
    optim = torch.optim.AdamW(head.parameters(), lr=0.003, weight_decay=0.015)
    identity = torch.eye(len(y), dtype=torch.bool)
    mask = (y[:, None] == y[None, :]) & ~identity
    before = None
    for epoch in range(140):
        optim.zero_grad()
        z = F.normalize(head(x))
        similarities = ((1 - MIX07) * (x @ x.T) + MIX07 * (z @ z.T)) * 16
        similarities = similarities.masked_fill(identity, -1e4)
        loss = multi_positive(similarities, mask)
        if before is None:
            before = float(loss.detach())
        loss.backward()
        optim.step()
    return {"image": head.weight.detach().numpy().T, "mix": np.array(MIX07, dtype=np.float32)}, (
        before,
        float(loss.detach()),
    )


def train_language(vision, labels, texts, text_labels):
    torch.manual_seed(SEED + 1)
    images = torch.tensor(vision)
    text = torch.tensor(texts)
    vh = torch.nn.Linear(512, 96, bias=False)
    th = torch.nn.Linear(512, 96, bias=False)
    optim = torch.optim.AdamW([*vh.parameters(), *th.parameters()], lr=0.0025, weight_decay=0.02)
    mask = torch.tensor(text_labels)[:, None] == torch.tensor(labels)[None, :]
    before = None
    for epoch in range(160):
        optim.zero_grad()
        i = F.normalize(vh(images))
        t = F.normalize(th(text))
        similarities = ((1 - MIX09) * (text @ images.T) + MIX09 * (t @ i.T)) * 14
        loss = (multi_positive(similarities, mask) + multi_positive(similarities.T, mask.T)) * 0.5
        if before is None:
            before = float(loss.detach())
        loss.backward()
        optim.step()
    return {
        "image": vh.weight.detach().numpy().T,
        "text": th.weight.detach().numpy().T,
        "mix": np.array(MIX09, dtype=np.float32),
    }, (before, float(loss.detach()))


def threshold(scores, labels):
    # Conservative lower bound on training-positive similarity, less than the
    # 10th percentile to admit cross-camera variation.
    truth = labels[:, None] == labels[None, :]
    positives = scores[truth & ~np.eye(len(labels), dtype=bool)]
    return float(np.quantile(positives, 0.05) - 0.08)


def train(folder, task):
    torch.set_num_threads(3)
    random.seed(SEED)
    np.random.seed(SEED)
    start = time.perf_counter()
    train_images = []
    train_labels = []
    train_texts = []
    text_labels = []
    for i, (_, _, _, label, _) in enumerate(OBJECTS):
        for j in range(8):
            train_images.append(render(i, 10000 + i * 101 + j, j % 5))
            train_labels.append(i)
        for phrase in (label, f"一件{label}", f"图中可见{label}"):
            train_texts.append(phrase)
            text_labels.append(i)
    labels = np.array(train_labels)
    print("embedding train", len(train_images), len(train_texts), flush=True)
    vision = image_embeddings(train_images)
    text = text_embeddings(train_texts)
    print("training local projection heads", flush=True)
    if task == "07":
        head, _ = train_photo(vision, labels)
        head["threshold"] = np.array(threshold(photo_scores(vision, vision, head), labels), dtype=np.float32)
    else:
        head, _ = train_language(vision, labels, text, text_labels)
    np.savez_compressed(folder / f"task{task}.npz", **head)
