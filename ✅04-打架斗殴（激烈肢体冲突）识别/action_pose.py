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


def pose(image, box):
    width, height = image.size
    x1, y1, x2, y2 = np.array(box) * [width, height, width, height]
    center = np.array([(x1 + x2) / 2, (y1 + y2) / 2])
    crop_h = max(y2 - y1, (x2 - x1) * 256 / 192) * 1.25
    crop_w = crop_h * 192 / 256
    scale = 256 / max(crop_h, 1)
    origin = center - np.array([crop_w, crop_h]) / 2
    mat = np.array([[scale, 0, -origin[0] * scale], [0, scale, -origin[1] * scale]])
    crop = cv2.warpAffine(np.asarray(image), mat, (192, 256), flags=cv2.INTER_LINEAR)
    tensor = (crop.astype(np.float32) - np.array([123.675, 116.28, 103.53], np.float32)) / np.array(
        [58.395, 57.12, 57.375], np.float32
    )
    estimator = session(model_file("detector/rtmpose-m.onnx"))
    px, py = estimator.run(None, {estimator.get_inputs()[0].name: tensor.transpose(2, 0, 1)[None]})
    points = np.column_stack((px[0].argmax(axis=-1), py[0].argmax(axis=-1))) / 2 / scale + origin
    scores = np.minimum(px[0].max(-1), py[0].max(-1))
    return points, np.clip(scores, 0, 1)


def merge_boxes(current, additional):
    """Retain best-scoring proposals, avoiding duplicate boxes across scales."""
    merged = []
    for box, score in sorted(current + additional, key=lambda item: item[1], reverse=True):
        if all(iou(box, old[0]) < 0.45 for old in merged):
            merged.append((box, score))
    return merged[:20]


def rotated_person_boxes(image):
    """Recover sideways people before the larger generic grounding fallback."""
    result = []
    for turn in (Image.Transpose.ROTATE_90, Image.Transpose.ROTATE_270):
        for box, score in person_boxes(image.transpose(turn), 0.35):
            a, b, c, d = box
            rect = [1 - d, a, 1 - b, c] if turn == Image.Transpose.ROTATE_90 else [b, 1 - c, d, 1 - a]
            # A standing body recovered after rotation should be wide in original
            # pixel coordinates. Reject non-sideways proposals here.
            if (rect[2] - rect[0]) * image.width > (rect[3] - rect[1]) * image.height * 1.05:
                result.append((np.asarray(rect), score))
    return merge_boxes([], result)


def body_poses(image, min_people=1, rotation_search=False, fast=False):
    boxes = person_boxes(image)
    second_pass = None
    if not boxes:
        second_pass = person_boxes(image, 0.6)
        boxes = second_pass
    if not boxes and rotation_search:
        boxes = rotated_person_boxes(image)
    small = None
    if not boxes and fast:
        small = person_boxes(image, 0.35)
        boxes = small
    if not boxes and not fast:
        # Slower general grounding for unusually posed or stylized examples.
        from object_vision import detect

        boxes = []
        for item in detect(image, ("person", "human body"), threshold=0.34):
            if all(iou(item["box"], old[0]) < 0.48 for old in boxes):
                boxes.append((np.asarray(item["box"]), item["score"]))
    if len(boxes) == 1 and min_people > 1:
        # A group task needs two distinct persons. Preserve the established
        # single-person proposal; a reduced scale can recover a companion.
        candidates = merge_boxes(
            second_pass if second_pass is not None else person_boxes(image, 0.6),
            small if small is not None else person_boxes(image, 0.35),
        )
        for box, score in candidates:
            if all(iou(box, old[0]) < 0.45 for old in boxes):
                boxes.append((box, score))
    return [
        dict(box=box.tolist(), score=score, points=points, strengths=strengths)
        for box, score in boxes
        for points, strengths in [pose(image, box)]
    ]


def refine_pose_by_flip(image, person):
    """Flip test-time augmentation of body keypoints, mapped to original image."""
    a, b, c, d = person["box"]
    points, confidences = pose(image.transpose(Image.Transpose.FLIP_LEFT_RIGHT), [1 - c, b, 1 - a, d])
    points[:, 0] = image.width - points[:, 0]
    order = [0, 2, 1, 4, 3, 6, 5, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15]
    points = points[order]
    confidences = confidences[order]
    original = person["points"]
    strengths = person["strengths"]
    # Average consistent estimates; when disagreement exceeds a torso quarter,
    # use the more confident view to avoid inventing an intermediate joint.
    scale = max(body_scale(original), 1.0)
    agrees = np.linalg.norm(original - points, axis=-1) <= 0.25 * scale
    weights = (strengths**2) / (strengths**2 + confidences**2 + 1.0e-8)
    averaged = original * weights[:, None] + points * (1 - weights[:, None])
    best = np.where((strengths >= confidences)[:, None], original, points)
    return {
        **person,
        "points": np.where(agrees[:, None], averaged, best),
        "strengths": np.maximum(strengths, confidences),
    }


def midpoint(points, indexes):
    return points[list(indexes)].mean(axis=0)


def distance(a, b):
    return float(np.linalg.norm(a - b))


def body_scale(points):
    return max(distance(midpoint(points, S), midpoint(points, H)), 1e-6)


def angle(a, b):
    return float(np.dot(a, b) / max(np.linalg.norm(a) * np.linalg.norm(b), 1e-6))


def fall_features(p):
    shoulders, hips, knees, ankles = [midpoint(p, j) for j in (S, H, K, A)]
    torso = hips - shoulders
    legs = ankles - hips
    scale = body_scale(p)
    body = p[5:17]
    x_span, y_span = np.ptp(body, axis=0)
    vertical = np.array([0, 1])
    return np.array(
        [
            angle(torso, vertical),
            abs(angle(torso, vertical)),
            angle(legs, vertical),
            abs(angle(legs, vertical)),
            angle(torso, legs),
            (ankles[1] - shoulders[1]) / scale,
            (knees[1] - hips[1]) / scale,
            (ankles[1] - knees[1]) / scale,
            np.log((x_span + 1.0e-6) / (y_span + 1.0e-6)),
            distance(hips, knees) / scale,
            distance(ankles, hips) / scale,
            angle(knees - hips, ankles - knees),
        ],
        dtype=np.float32,
    )


def pair_features(p, q):
    """Symmetric geometry for a pair; use body joints only."""
    scale = (body_scale(p) + body_scale(q)) / 2
    ps, ph, qs, qh = [midpoint(v, j) for v, j in ((p, S), (p, H), (q, S), (q, H))]
    gap = distance((ps + ph) / 2, (qs + qh) / 2) / scale
    shoulder_gap = distance(ps, qs) / scale
    wrist_near = []
    wrist_high = []
    extension = []
    aim = []
    for body, other in ((p, q), (q, p)):
        their_torso = midpoint(other, S + H)
        for s, e, w in zip(S, E, W):
            # The wrist-to-other shoulder/torso geometry provides a cue for reaching.
            wrist_near.append(min(distance(body[w], other[k]) for k in S + H) / scale)
            wrist_high.append((body[w][1] - body[s][1]) / scale)
            extension.append(distance(body[w], body[s]) / scale)
            aim.append(angle(body[w] - body[s], their_torso - body[s]))
    return np.array(
        [
            gap,
            shoulder_gap,
            abs(ph[1] - qh[1]) / scale,
            *sorted(wrist_near),
            *sorted(wrist_high),
            *sorted(extension),
            *sorted(aim),
            abs(angle(ph - ps, np.array([0, 1])) - angle(qh - qs, np.array([0, 1]))),
            min(distance(p[i], q[j]) for i in W for j in W) / scale,
        ],
        dtype=np.float32,
    )


from local_heads import head


def classify(features, name):
    weights = head(name)
    hidden = np.tanh(((features - weights["mean"]) / weights["std"]) @ weights["w1"] + weights["b1"])
    logits = hidden @ weights["w2"] + weights["b2"]
    probs = np.exp(logits - logits.max())
    return float(probs[1] / probs.sum())


def basic_quality(person, joints=S + H + K + A):
    scores = person["strengths"][list(joints)]
    return float(np.mean(scores) if np.sum(scores >= 0.25) >= len(joints) - 1 else 0)
