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
    if options.get('engine') == 'count-fusion':
        from fused_count import people
        return people(image)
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


def _frame_order(frames):
    return sorted(frames, key=lambda frame: float(frame['t']))


def _heatmap(boxes, resolution=12):
    grid = np.zeros((resolution, resolution), dtype=int)
    for box in boxes:
        x, y = foot(box)
        grid[min(resolution - 1, int(y * resolution)), min(resolution - 1, int(x * resolution))] += 1
    return grid.tolist()


def _review_differences(primary, secondary):
    """Pair overlapping boxes in one picture only. Unmatched boxes need visual review."""
    pairs = sorted(
        ((overlap(a, b), i, j) for i, a in enumerate(primary) for j, b in enumerate(secondary)),
        reverse=True,
    )
    left, right = set(range(len(primary))), set(range(len(secondary)))
    for similarity, i, j in pairs:
        if similarity < .50:
            break
        if i in left and j in right:
            left.remove(i)
            right.remove(j)
    return {'primary': [primary[i] for i in sorted(left)],
            'secondary': [secondary[i] for i in sorted(right)]}


def _forecast(history, capacity):
    # A robust, damped trend preserves the uncertainty of still-image sampling.
    if not history:
        return [], '无数据'
    t, count = history[-1]
    recent = [(a, b) for a, b in history if t - a <= 300]
    unique = dict(recent)
    if len(unique) < 3 or t - min(unique) < 2:
        return [], '至少需要三个不同时间的同机位观测（跨度至少 2 秒）'
    samples = sorted(unique.items())[-30:]
    slope = float(np.median([(v1-v0)/(t1-t0) for i, (t0, v0) in enumerate(samples)
                             for t1, v1 in samples[i+1:] if t1 > t0]))
    slope = max(-max(1., capacity)/60, min(max(1., capacity)/60, slope))
    prediction = [{'minute': minute, 'count': max(0, round(count + 180 * slope * (1 - math.exp(-minute/3))))}
                  for minute in range(1, 11)]
    return prediction, '历史人数斜率经阻尼外推，仅为十分钟参考趋势，待人工复核'


def run(frames, options):
    zone = polygon(options.get('polygon', FULL_ZONE))
    line = line_segment(options.get('line', DEFAULT_LINE))
    thresholds = [float(v) for v in options.get('thresholds', [5, 10, 20])]
    if len(thresholds) != 3 or not all(math.isfinite(v) and v > 0 for v in thresholds) or thresholds != sorted(set(thresholds)):
        raise ValueError('预警阈值须为三个严格递增的正人数值')
    capacity = numeric(options, 'capacity', thresholds[-1], 1)
    max_gap = numeric(options, 'maxGap', 8., .001)
    trackers = defaultdict(lambda: Tracker(max_gap))
    histories = defaultdict(list)
    totals = defaultdict(lambda: [0, 0])
    rows, series = [], []
    heat = _heatmap([])
    camera = None
    levels = ['蓝', '黄', '橙', '红']
    for frame in _frame_order(frames):
        camera, t = str(frame['camera']), float(frame['t'])
        people = people_for(frame['image'], options)
        uncertain = []
        if options.get('borderReview') is True:
            people, uncertain = partition_people(people, frame['image'])
        selected = [box for box in people if contains(zone, foot(box))]
        tracker = trackers[camera]
        for i, box, previous, _ in tracker.update(t, people):
            direction = tracker.crossing(i, box, line) if previous is None or t > previous.t else 0
            if direction:
                totals[camera][0 if direction > 0 else 1] += 1
        count = len(selected)
        level = sum(count >= limit for limit in thresholds)
        entry, exit_count = totals[camera]
        histories[camera].append((t, count))
        heat = _heatmap(selected)
        series.append({'t': t, 'count': count, 'camera': camera})
        rows.append({'id': frame['id'], 'text': f'{camera} 区内 {count} 人 · {levels[level]}级 · 进入 {entry} / 离开 {exit_count}' + (f' · 另有 {len(uncertain)} 处边缘残缺未计入' if uncertain else ''),
                     'boxes': people + uncertain, 'uncertain': len(uncertain), 'alert': level >= 1, 'count': count, 'level': levels[level],
                     'entry': entry, 'exit': exit_count, 'heatmap': heat})
        if options.get('engine') == 'count-review':
            from fused_count import review
            second = review(frame['image'], len(people))
            if options.get('borderReview') is True:
                second, _ = partition_people(second, frame['image'])
            within = [box for box in second if contains(zone, foot(box))]
            other = len(within)
            gap = abs(other - count)
            differences = _review_differences(selected, within)
            rows[-1]['crossCheck'] = {'primary': count, 'other': other, 'gap': gap}
            rows[-1]['reviewBoxes'] = differences
            rows[-1]['text'] += f' · D-FINE 复核 {other} 人'
            if gap:
                rows[-1]['text'] += f'，相差 {gap} 人。请检查遮挡、倒影和画区边界。'
            elif differences['primary']:
                rows[-1]['text'] += '。两边人数相同，部分框的位置不同，请核对。'
    prediction, forecast_note = _forecast(histories[camera], capacity)
    latest = rows[-1] if rows else {'count': 0, 'level': '未知', 'entry': 0, 'exit': 0}
    return {'summary': f'{camera} 所选区域观测 {latest["count"]} 人，{latest["level"]}级提示' if rows else '尚无观测',
            'metrics': [['区域人数', str(latest['count']) if rows else '未知'], ['预警等级', latest['level']],
                        ['过线进入', str(latest['entry'])], ['过线离开', str(latest['exit'])],
                        ['参考容量占用', f'{100*latest["count"]/capacity:.1f}%' if rows else '未知'],
                        ['10分钟预测', str(prediction[-1]['count']) + ' 人' if prediction else '样本不足']],
            'rows': rows, 'notes': ['区域按行人检测框底边中心计数，蓝/黄/橙/红等级可调整人数阈值。',
                                    '按线段绘制顺序计算方向，从叉积负侧到正侧记进入，反向记离开；各机位独立，稀疏图片可能漏计。',
                                    forecast_note, '边缘待核开启时，距边缘两像素内的低分框和贴角宽截断框单列，未纳入计数与过线。可关闭后重算。', '本地模型只输出区域与数量提示，需人工复核。']
                                    + (['双模型复核以 RT-DETR 统计。对所选区域内的框按重叠比例从高到低配对，交并比低于 50% 的留待复核。差异框仅供查看，不修改人数及过线结果。'] if options.get('engine')=='count-review' else []),
            'heatmap': heat, 'series': series, 'forecast': prediction}
