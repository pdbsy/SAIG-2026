"""Local object detection, zone geometry and anonymous short-sequence tracking."""
from __future__ import annotations

import math
from collections import defaultdict
from dataclasses import dataclass
from functools import lru_cache

import cv2
import numpy as np

OBJECT_KINDS = {0: '行人', 1: '非机动车', 2: '机动车', 3: '机动车',
                5: '机动车', 7: '机动车'}
FULL_ZONE = [[0., 0.], [1., 0.], [1., 1.], [0., 1.]]
DEFAULT_LINE = [[.5, 0.], [.5, 1.]]


@lru_cache(maxsize=1)
def _session():
    import onnxruntime as ort
    from weights import model_file
    settings = ort.SessionOptions()
    settings.intra_op_num_threads = 4
    settings.inter_op_num_threads = 1
    settings.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    return ort.InferenceSession(str(model_file('detector/yolox_s.onnx')), sess_options=settings,
                                providers=['CPUExecutionProvider'])


@lru_cache(maxsize=1)
def _grid():
    cells = []
    cell_size = []
    for stride in (8, 16, 32):
        yy, xx = np.indices((640 // stride, 640 // stride))
        cells.append(np.column_stack([xx.ravel(), yy.ravel()]))
        cell_size.append(np.full(xx.size, stride))
    return np.vstack(cells).astype(np.float32), np.concatenate(cell_size).astype(np.float32)


def detect_objects(image, confidence=.25):
    """Run YOLOX-S, producing normalized xyxy boxes with raw model confidences."""
    rgb = np.asarray(image.convert('RGB'))
    h, w = rgb.shape[:2]
    if min(h, w) < 1:
        return []
    scale = 640 / max(h, w)
    resized_w = max(1, min(640, round(w * scale)))
    resized_h = max(1, min(640, round(h * scale)))
    padded = np.full((640, 640, 3), 114, dtype=np.uint8)
    padded[:resized_h, :resized_w] = cv2.resize(rgb, (resized_w, resized_h))
    tensor = np.ascontiguousarray(np.moveaxis(padded, 2, 0)[None], dtype=np.float32)
    prediction = _session().run(None, {'images': tensor})[0][0]
    # Decode raw grid offsets and logarithmic extents, then class-wise NMS.
    classes = np.argmax(prediction[:, 5:], axis=1)
    scores = prediction[:, 4] * prediction[np.arange(len(prediction)), 5 + classes]
    allowed = np.isin(classes, tuple(OBJECT_KINDS)) & (scores >= confidence)
    if not np.any(allowed):
        return []
    cells, stride = _grid()
    center = (prediction[allowed, :2] + cells[allowed]) * stride[allowed, None]
    extent = np.exp(np.clip(prediction[allowed, 2:4], -16, 16)) * stride[allowed, None]
    corners = np.column_stack((center - extent / 2, center + extent / 2))
    corners /= np.array([resized_w, resized_h, resized_w, resized_h])
    corners = np.clip(corners, 0., 1.)
    labels = classes[allowed]
    scores = scores[allowed]
    output = []
    for label in sorted(set(labels.tolist())):
        indices = np.flatnonzero(labels == label)
        boxes = corners[indices]
        valid = np.all(np.isfinite(boxes), axis=1) & np.all(boxes[:, 2:] > boxes[:, :2], axis=1)
        indices, boxes = indices[valid], boxes[valid]
        if not len(indices):
            continue
        xywh = np.column_stack((boxes[:, :2], boxes[:, 2:] - boxes[:, :2])).tolist()
        kept = cv2.dnn.NMSBoxes(xywh, scores[indices].tolist(), confidence, .45)
        for j in np.asarray(kept, dtype=int).ravel():
            i = indices[j]
            output.append([*map(float, corners[i]), OBJECT_KINDS[label], float(scores[i])])
    return _deduplicate_motor_categories(output)


def _deduplicate_motor_categories(boxes):
    """Avoid counting one motor vehicle twice when COCO subclasses disagree."""
    result = []
    for box in sorted(boxes, key=lambda item: -item[5]):
        if box[4] == '机动车' and any(prior[4] == '机动车' and overlap(box, prior) >= .72 for prior in result):
            continue
        result.append(box)
    return result


def detect(image):
    return [box for box in detect_objects(image) if box[4] == '行人']


def _dense_people(image, options):
    from dense_person import detect as predict
    if options.get('denseTiles') is True:
        from multiscale import adaptive_people
        return adaptive_people(image, lambda tile: predict(tile, .55), .55)
    return predict(image, .55)


def objects_for(image, options):
    engine = options.get('engine')
    if engine == 'dfine-person':
        vehicles = [box for box in detect_objects(image) if box[4] != '行人']
        return sorted(vehicles + _dense_people(image, options), key=lambda box: -box[5])
    if engine == 'rtdetr':
        from alternate import predict
        detector = predict
    else:
        detector = detect_objects
    if options.get('denseTiles') is True:
        from multiscale import adaptive_people
        return adaptive_people(image, detector, .55 if engine == 'rtdetr' else .45)
    return detector(image)


def people_for(image, options):
    if options.get('engine') == 'count-review':
        from alternate import predict
        return [b for b in predict(image) if b[4]=='行人']
    if options.get('engine') == 'dfine-person':
        return _dense_people(image, options)
    if options.get('engine') == 'rtdetr' or options.get('denseTiles') is True:
        return [box for box in objects_for(image, options) if box[4] == '行人']
    return detect(image)


def partition_people(boxes, image):
    """Separate weak border truncations. Keep boxes for human review, never discard them."""
    width, height = image.size
    counted, uncertain = [], []
    for box in boxes:
        x1, y1, x2, y2, label, score = box
        side = min(x1, 1-x2)*width <= 2
        bottom = (1-y2)*height <= 2
        edge = side or bottom or y1*height <= 2
        corner_fragment = side and bottom and (x2-x1)*width >= .75*(y2-y1)*height
        if (edge and score < .50) or corner_fragment:
            uncertain.append([x1, y1, x2, y2, '边缘残缺 · 待核未计入', score])
        else:
            counted.append(box)
    return counted, uncertain


def numeric(options, key, default, lower=0., upper=float('inf')):
    value = float(options.get(key, default))
    if not math.isfinite(value) or not lower <= value <= upper:
        raise ValueError(f'{key} 超出范围')
    return value


def points(value, minimum):
    if not isinstance(value, (list, tuple)) or len(value) < minimum:
        raise ValueError('区域或线段顶点不足')
    arr = np.asarray(value, dtype=float)
    if arr.shape != (len(value), 2) or not np.isfinite(arr).all() or not ((arr >= 0) & (arr <= 1)).all():
        raise ValueError('区域或线段顶点需为 0–1 的二维坐标')
    return arr.tolist()


def polygon(option):
    poly = points(option, 3)
    if abs(cv2.contourArea(np.array(poly, dtype=np.float32))) < 1e-7:
        raise ValueError('区域面积不能为零')
    return poly


def line_segment(option):
    line = points(option, 2)
    if len(line) != 2 or math.dist(*line) < 1e-6:
        raise ValueError('请绘制两个不同的过线点')
    return line


def foot(box):
    return ((box[0] + box[2]) / 2, box[3])


def contains(poly, point):
    return cv2.pointPolygonTest(np.array(poly, dtype=np.float32), tuple(point), False) >= 0


def overlap(a, b):
    intersection = max(0., min(a[2], b[2]) - max(a[0], b[0])) * max(0., min(a[3], b[3]) - max(a[1], b[1]))
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - intersection
    return intersection / union if union > 0 else 0.


@dataclass
class Track:
    box: list
    t: float
    velocity: tuple = (0., 0.)
    missed: int = 0
    anchor: tuple | None = None


class Tracker:
    """Associates only adjacent images from one viewpoint; no appearance or identity features."""
    def __init__(self, max_gap=8.):
        self.tracks = {}
        self.next_id = 0
        self.max_gap = max_gap

    def update(self, t, boxes):
        self.tracks = {i: track for i, track in self.tracks.items()
                       if 0 <= t-track.t <= self.max_gap and track.missed <= 1}
        candidates = []
        for i, track in self.tracks.items():
            dt = t - track.t
            origin = foot(track.box)
            predicted = (origin[0] + track.velocity[0] * dt, origin[1] + track.velocity[1] * dt)
            for j, box in enumerate(boxes):
                if box[4] != track.box[4]:
                    continue
                distance = math.dist(foot(box), predicted)
                iou = overlap(track.box, box)
                width = max(track.box[2]-track.box[0], box[2]-box[0])
                gate = min(.38, max(.08, width * 1.7) + .04 * dt)
                if distance <= gate or iou >= .15:
                    candidates.append((distance + .12 * (1 - iou), i, j))
        used_j = set()
        used_i = set()
        matches = []
        for _, i, j in sorted(candidates):
            if i in used_i or j in used_j:
                continue
            previous = self.tracks[i]
            dt = t - previous.t
            old, new = foot(previous.box), foot(boxes[j])
            velocity = ((new[0]-old[0])/dt, (new[1]-old[1])/dt) if dt > 0 else previous.velocity
            matches.append((i, boxes[j], previous, math.dist(old, new)/dt if dt > 0 else None))
            self.tracks[i] = Track(boxes[j], t, velocity, anchor=previous.anchor)
            used_j.add(j)
            used_i.add(i)
        for i, track in self.tracks.items():
            if i not in used_i:
                track.missed += 1
        for j, box in enumerate(boxes):
            if j not in used_j:
                i = self.next_id
                self.next_id += 1
                self.tracks[i] = Track(box, t)
                matches.append((i, box, None, None))
        return matches

    def crossing(self, i, box, line):
        """Direction (+1/-1) once both observations lie beyond a small deadband."""
        track = self.tracks[i]
        point = foot(box)
        a, b = line
        ab = np.subtract(b, a)
        delta = np.subtract(point, a)
        distance = (ab[0]*delta[1] - ab[1]*delta[0]) / np.linalg.norm(ab)
        if abs(distance) <= .01:
            return 0
        prior = track.anchor
        track.anchor = point
        if prior is None:
            return 0
        delta = np.subtract(prior, a)
        before = (ab[0]*delta[1] - ab[1]*delta[0]) / np.linalg.norm(ab)
        if before * distance >= 0:
            return 0
        interp = np.array(prior) + (np.array(point) - prior) * before / (before - distance)
        position = np.dot(interp - a, ab) / np.dot(ab, ab)
        if not 0 <= position <= 1:
            return 0
        return 1 if distance > 0 else -1


