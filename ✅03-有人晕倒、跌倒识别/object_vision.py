from resources import MODEL as MODEL_ROOT_DIR
"""Grounded object boxes and locally trained crop classifier."""

from functools import lru_cache
from pathlib import Path
import numpy as np
import onnxruntime as ort
from PIL import Image
from tokenizers import BertWordPieceTokenizer
from weights import model_file

ROOT = MODEL_ROOT_DIR.parent
HEAD = MODEL_ROOT_DIR / "saig-03-04-06-08-local" / "files"


@lru_cache(maxsize=2)
def load(path):
    options = ort.SessionOptions()
    options.intra_op_num_threads = 3
    options.inter_op_num_threads = 1
    return ort.InferenceSession(str(path), sess_options=options, providers=["CPUExecutionProvider"])


def sigmoid(v):
    return 1 / (1 + np.exp(-np.clip(v, -60, 60)))


@lru_cache(maxsize=8)
def tokens(labels):
    tokenizer = BertWordPieceTokenizer(str(model_file("dino/vocab.txt")), lowercase=True)
    phrase = " . ".join(labels) + " ."
    encoding = tokenizer.encode(phrase)
    ranges = []
    offset = 0
    for label in labels:
        positions = [
            i
            for i, (begin, end) in enumerate(encoding.offsets)
            if end > begin and begin >= offset and end <= offset + len(label)
        ]
        ranges.append(positions)
        offset += len(label) + 3
    return encoding, ranges


def iou(a, b):
    l, t, r, d = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    x = max(0, r - l) * max(0, d - t)
    area = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1])
    return x / max(area - x, 1e-9)


def detect(image, labels, threshold=0.26):
    encoder, ranges = tokens(tuple(labels))
    rgb = np.asarray(image.resize((800, 800), Image.Resampling.BILINEAR), dtype=np.float32) / 255
    rgb = (rgb - np.array([0.485, 0.456, 0.406], np.float32)) / np.array(
        [0.229, 0.224, 0.225], np.float32
    )
    model = load(model_file("dino/model-fixedmask.onnx"))
    inputs = {
        "pixel_values": rgb.transpose(2, 0, 1)[None],
        "pixel_mask": np.ones((1, 800, 800), np.int64),
        "input_ids": np.asarray([encoder.ids], np.int64),
        "attention_mask": np.asarray([encoder.attention_mask], np.int64),
        "token_type_ids": np.asarray([encoder.type_ids], np.int64),
    }
    logits, coords = model.run(None, inputs)
    scores = sigmoid(logits[0])
    # Every token in a compound noun must provide evidence.
    by_label = np.column_stack([np.mean(scores[:, positions], axis=-1) for positions in ranges])
    best = by_label.max(1)
    label_ids = by_label.argmax(1)
    raw = coords[0]
    rects = np.concatenate((raw[:, :2] - raw[:, 2:] / 2, raw[:, :2] + raw[:, 2:] / 2), axis=1).clip(0, 1)
    result = []
    for index in np.argsort(-best):
        score = float(best[index])
        if score < threshold:
            break
        box = rects[index].tolist()
        if min(box[2] - box[0], box[3] - box[1]) < 0.016:
            continue
        label = labels[label_ids[index]]
        if any(iou(box, d["box"]) > 0.62 and label == d["label"] for d in result):
            continue
        result.append({"box": box, "label": label, "score": score})
        if len(result) >= 18:
            break
    return result


def crop(image, box, padding=0.14):
    w, h = image.size
    x1, y1, x2, y2 = box
    dx = (x2 - x1) * padding
    dy = (y2 - y1) * padding
    return image.crop(
        (
            max(0, int((x1 - dx) * w)),
            max(0, int((y1 - dy) * h)),
            min(w, int(np.ceil((x2 + dx) * w))),
            min(h, int(np.ceil((y2 + dy) * h))),
        )
    )


def square(image):
    image = image.convert("RGB")
    image.thumbnail((224, 224), Image.Resampling.BILINEAR)
    canvas = Image.new("RGB", (224, 224), (128, 128, 128))
    canvas.paste(image, ((224 - image.width) // 2, (224 - image.height) // 2))
    return np.asarray(canvas, dtype=np.float32) / 127.5 - 1


def features(images):
    model = load(model_file("siglip2/vision_model_quantized.onnx"))
    batches = []
    for first in range(0, len(images), 8):
        rgb = np.stack([square(x) for x in images[first : first + 8]])
        vectors = model.run(["pooler_output"], {"pixel_values": rgb.transpose(0, 3, 1, 2)})[0]
        vectors = vectors / np.maximum(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-6)
        batches.append(vectors)
    return np.concatenate(batches) if batches else np.empty((0, 768), np.float32)


from local_heads import head


def classify(images, name):
    h = head(name)
    logits = features(images) @ h["weight"] + h["bias"]
    ex = np.exp(logits - logits.max(axis=1, keepdims=True))
    return h["classes"].tolist(), ex / ex.sum(axis=1, keepdims=True)
