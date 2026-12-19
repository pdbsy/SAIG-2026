from resources import MODEL as MODEL_ROOT_DIR
"""Local COCO body keypoint inference and geometry; no identity templates."""

from functools import lru_cache
from pathlib import Path
import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image

ROOT = MODEL_ROOT_DIR.parent
from weights import model_file

HEAD = MODEL_ROOT_DIR / "saig-03-04-06-08-local" / "files"
S, E, W, H, K, A = (5, 6), (7, 8), (9, 10), (11, 12), (13, 14), (15, 16)


@lru_cache(maxsize=2)
def session(path):
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 3
    opts.inter_op_num_threads = 1
    return ort.InferenceSession(str(path), sess_options=opts, providers=["CPUExecutionProvider"])


def iou(a, b):
    x1, y1 = max(a[0], b[0]), max(a[1], b[1])
    x2, y2 = min(a[2], b[2]), min(a[3], b[3])
    intersect = max(0, x2 - x1) * max(0, y2 - y1)
    area = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1])
    return intersect / max(area - intersect, 1e-9)


def coco_boxes(image, class_id, inset=1.0, threshold=0.28):
    """YOLOX-S requested COCO class, with 640px letterboxing."""
    width, height = image.size
    ratio = min(640 / width, 640 / height) * inset
    resized = cv2.resize(np.asarray(image)[:, :, ::-1], (int(width * ratio), int(height * ratio)))
    canvas = np.full((640, 640, 3), 114, np.uint8)
    offset = ((640 - resized.shape[1]) // 2, (640 - resized.shape[0]) // 2) if inset < 1 else (0, 0)
    ox, oy = offset
    canvas[oy : oy + resized.shape[0], ox : ox + resized.shape[1]] = resized
    tensor = np.ascontiguousarray(canvas.transpose(2, 0, 1)[None], dtype=np.float32)
    detector = session(model_file("detector/yolox_s.onnx"))
    result = detector.run(None, {detector.get_inputs()[0].name: tensor})[0][0]
    grids = []
    strides = []
    for stride in (8, 16, 32):
        rows, cols = np.mgrid[: 640 // stride, : 640 // stride]
        grids.append(np.stack((cols, rows), axis=-1).reshape(-1, 2))
        strides.extend([stride] * rows.size)
    stride = np.asarray(strides)[:, None]
    centers = (result[:, :2] + np.concatenate(grids)) * stride - np.array(offset)
    sizes = np.exp(np.clip(result[:, 2:4], -10, 10)) * stride
    boxes = np.concatenate((centers - sizes / 2, centers + sizes / 2), axis=1) / (
        ratio * np.array([width, height, width, height])
    )
    scores = result[:, 4] * result[:, 5 + class_id]
    keep = np.where(scores >= threshold)[0]
    output = []
    for j in keep[np.argsort(-scores[keep])]:
        box = np.clip(boxes[j], 0, 1)
        if min(box[2] - box[0], box[3] - box[1]) < 0.015:
            continue
        if all(iou(box, old[0]) < 0.5 for old in output):
            output.append((box, float(scores[j])))
        if len(output) >= 20:
            break
    return output


def person_boxes(image, inset=1.0):
    return coco_boxes(image, 0, inset)


