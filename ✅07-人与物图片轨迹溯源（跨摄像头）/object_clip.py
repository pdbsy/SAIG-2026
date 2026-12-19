"""Offline Chinese CLIP embeddings for inanimate object retrieval."""

from __future__ import annotations
from resources import MODEL as MODEL_ROOT_DIR

from collections import OrderedDict
from functools import lru_cache
import hashlib
from pathlib import Path
from threading import RLock

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps
from tokenizers import BertWordPieceTokenizer
from weights import model_file

CHECKPOINT = "chinese-clip-vit-base-patch16"
HEAD_ROOT = MODEL_ROOT_DIR / "saig-object-projection-v1"
MEAN = np.array([0.48145466, 0.4578275, 0.40821073], dtype=np.float32)
STD = np.array([0.26862954, 0.26130258, 0.27577711], dtype=np.float32)
LOCK = RLock()
CACHE = OrderedDict()
CACHE_LIMIT = 512


def normalize(features):
    features = np.asarray(features, dtype=np.float32)
    return features / np.maximum(np.linalg.norm(features, axis=-1, keepdims=True), 1e-8)


@lru_cache(maxsize=1)
def runtime():
    options = ort.SessionOptions()
    options.intra_op_num_threads = 3
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(
        str(model_file(f"{CHECKPOINT}/model_quantized.onnx")),
        options,
        providers=["CPUExecutionProvider"],
    )
    tokenizer = BertWordPieceTokenizer(str(model_file(f"{CHECKPOINT}/vocab.txt")), lowercase=True)
    tokenizer.enable_truncation(max_length=52)
    tokenizer.enable_padding()
    return session, tokenizer


def pixels(image):
    if not isinstance(image, Image.Image):
        raise TypeError("图片必须为 PIL.Image")
    source = ImageOps.exif_transpose(image).convert("RGB")
    # Match the upstream processor's bicubic resize to 224×224, without cropping.
    source = source.resize((224, 224), resample=Image.Resampling.BICUBIC)
    return np.transpose((np.asarray(source, dtype=np.float32) / 255 - MEAN) / STD, (2, 0, 1))


def image_embeddings(images, *, stable=False):
    # Dynamic quantization gives different features for different companions
    # in a batch. Real-photo inference uses fixed singleton batches and a
    # separate cache so retrieval is independent of earlier requests.
    batch_size = 1 if stable else 8
    if not images:
        return np.empty((0, 512), dtype=np.float32)
    results = [None] * len(images)
    pending = {}
    with LOCK:
        session, _ = runtime()
        for i, image in enumerate(images):
            processed = pixels(image)
            key = (stable, hashlib.sha256(processed.tobytes()).digest())
            if key in CACHE:
                CACHE.move_to_end(key)
                results[i] = CACHE[key]
            else:
                if key not in pending:
                    pending[key] = (processed, [])
                pending[key][1].append(i)
        missing = list(pending)
        for start in range(0, len(missing), batch_size):
            keys = missing[start : start + batch_size]
            batch = np.stack([pending[key][0] for key in keys])
            embedding = session.run(
                ["image_embeds"],
                {
                    "input_ids": np.array([[101, 102]], dtype=np.int64),
                    "attention_mask": np.ones((1, 2), dtype=np.int64),
                    "pixel_values": batch,
                },
            )[0]
            for key, vector in zip(keys, normalize(embedding)):
                CACHE[key] = vector
                for position in pending[key][1]:
                    results[position] = vector
        while len(CACHE) > CACHE_LIMIT:
            CACHE.popitem(last=False)
    return np.stack(results)


def text_embeddings(texts):
    if not texts:
        return np.empty((0, 512), dtype=np.float32)
    with LOCK:
        session, tokenizer = runtime()
        result = []
        for start in range(0, len(texts), 16):
            encoded = tokenizer.encode_batch(texts[start : start + 16])
            ids = np.array([entry.ids for entry in encoded], dtype=np.int64)
            mask = np.array([entry.attention_mask for entry in encoded], dtype=np.int64)
            result.append(
                session.run(
                    ["text_embeds"],
                    {
                        "input_ids": ids,
                        "attention_mask": mask,
                        "pixel_values": np.zeros((1, 3, 224, 224), dtype=np.float32),
                    },
                )[0]
            )
    return normalize(np.concatenate(result))


@lru_cache(maxsize=2)
def load_head(task):
    filename = f"task{task}.npz"
    path = HEAD_ROOT / "files" / filename
    with (HEAD_ROOT / "SHA256SUMS").open(encoding="utf-8") as checksum_file:
        expected = dict(
            (name, sha) for sha, name in (line.split() for line in checksum_file if line.strip())
        )
    with path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if digest != expected.get(f"files/{filename}"):
        raise RuntimeError(f"微调权重 SHA-256 校验失败：{filename}")
    with np.load(path, allow_pickle=False) as head:
        return {name: head[name].copy() for name in head.files}


def photo_scores(query, images, head=None):
    base = query @ images.T
    if head is None:
        return base
    projected_query = normalize(query @ head["image"])
    projected_images = normalize(images @ head["image"])
    mix = float(head["mix"])
    return (1 - mix) * base + mix * (projected_query @ projected_images.T)


def language_scores(query, images, head=None):
    base = query @ images.T
    if head is None:
        return base
    projected_query = normalize(query @ head["text"])
    projected_images = normalize(images @ head["image"])
    mix = float(head["mix"])
    return (1 - mix) * base + mix * (projected_query @ projected_images.T)


def display_score(cosine):
    return round(float(np.clip((cosine + 1) / 2, 0, 1)), 4)
