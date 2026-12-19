"""Image-sequence traffic counts and human-review zone/motion prompts."""

from collections import defaultdict
import math
from flow import (
    DEFAULT_LINE,
    FULL_ZONE,
    Tracker,
    contains,
    foot,
    line_segment,
    numeric,
    objects_for,
    polygon,
)

KINDS = ("机动车", "非机动车", "行人")


def _diagonal_distance(a, b, size):
    w, h = size
    return math.hypot((a[0] - b[0]) * w, (a[1] - b[1]) * h) / math.hypot(w, h)


def run(frames, options):
    walk_zone = polygon(options.get("polygon", FULL_ZONE))
    restricted = polygon(options.get("forbidden", walk_zone))
    line = line_segment(options.get("line", DEFAULT_LINE))
    speed_limit = numeric(options, "speed", 0.055, 0.001, 10.0)
    crowd_radius = numeric(options, "crowdRadius", 0.13, 0.001, 1.0)
    min_crowd = int(numeric(options, "minCrowd", 2, 1, 100))
    max_gap = numeric(options, "maxGap", 8.0, 0.001)
    trackers = defaultdict(lambda: Tracker(max_gap))
    flows = defaultdict(lambda: defaultdict(int))
    restrictions = defaultdict(set)
    fast_crowd = defaultdict(set)
    rows, series, events = [], [], []
    total_intrusions = 0
    total_fast = 0
    for frame in sorted(frames, key=lambda frame: float(frame["t"])):
        camera, t = str(frame["camera"]), float(frame["t"])
        boxes = objects_for(frame["image"], options)
        tracker = trackers[camera]
        matches = tracker.update(t, boxes)
        observed = {kind: sum(box[4] == kind for box in boxes) for kind in KINDS}
        people = [foot(box) for box in boxes if box[4] == "行人" and contains(walk_zone, foot(box))]
        current_restricted = set()
        current_fast = set()
        frame_events = []
        for i, box, previous, _ in matches:
            category = box[4]
            point = foot(box)
            direction = tracker.crossing(i, box, line) if previous is None or t > previous.t else 0
            if direction:
                flows[camera][(category, direction)] += 1
            if category == "行人":
                continue
            if contains(restricted, point):
                current_restricted.add(i)
                if i not in restrictions[camera]:
                    total_intrusions += 1
                    frame_events.append(
                        {
                            "type": "禁行区车辆提示",
                            "category": category,
                            "reason": "驶入禁行区" if previous else "首见车辆位于禁行区",
                            "box": box,
                        }
                    )
            if category != "非机动车" or previous is None or not contains(walk_zone, point):
                continue
            dt = t - previous.t
            if dt <= 0:
                continue
            speed = _diagonal_distance(foot(previous.box), point, frame["image"].size) / dt
            nearby = sum(
                _diagonal_distance(person, point, frame["image"].size) <= crowd_radius
                for person in people
            )
            if speed >= speed_limit and nearby >= min_crowd:
                current_fast.add(i)
                if i not in fast_crowd[camera]:
                    total_fast += 1
                    frame_events.append(
                        {
                            "type": "非机动车快速穿行提示",
                            "category": category,
                            "reason": f"画面对角相对速度 {speed:.3f}/秒，近邻行人 {nearby} 人",
                            "speed": speed,
                            "nearby": nearby,
                            "box": box,
                        }
                    )
        # Keep alerts across a one-image missed detection. The tracker expires after the gap limit.
        missed_ids = {i for i, tr in tracker.tracks.items() if tr.missed > 0}
        restrictions[camera] = current_restricted | (restrictions[camera] & missed_ids)
        fast_crowd[camera] = current_fast | (fast_crowd[camera] & missed_ids)
        flow = {kind: sum(flows[camera][(kind, direction)] for direction in (1, -1)) for kind in KINDS}
        text = " · ".join(f"{kind} {observed[kind]}" for kind in KINDS)
        if frame_events:
            text += "；" + "、".join(event["type"] for event in frame_events)
        events.extend({"id": frame["id"], "t": t, "camera": camera, **event} for event in frame_events)
        rows.append(
            {
                "id": frame["id"],
                "text": text,
                "boxes": boxes,
                "alert": bool(frame_events),
                "counts": observed,
                "flow": flow,
                "events": frame_events,
            }
        )
        series.append({"t": t, "camera": camera, **observed, "count": sum(observed.values())})
    latest = rows[-1] if rows else None
    sums = {
        kind: sum(sum(counter[(kind, direction)] for direction in (1, -1)) for counter in flows.values())
        for kind in KINDS
    }
    return {
        "summary": f"当前画面：{latest['text']}。累计提示 {total_intrusions + total_fast} 条"
        if latest
        else "尚无观测",
        "metrics": [
            [kind + "（当前）", str(latest["counts"][kind]) if latest else "未知"] for kind in KINDS
        ]
        + [[kind + "过线累计", str(sums[kind])] for kind in KINDS]
        + [["禁行区车辆提示", str(total_intrusions)], ["快速穿行提示", str(total_fast)]],
        "rows": rows,
        "series": series,
        "events": events,
        "notes": [
            "过线累计为同机位相邻图像的匿名框关联统计，缺少连续图像时可能漏计。",
            "模型识别自行车、汽车、摩托车、公交车和卡车。电动车外观与摩托车、自行车重叠，无法可靠区分，请人工复核。",
            "快速穿行用画面对角相对位移/秒和附近行人数触发。相机固定、真实间隔、连续观测时才有意义；没有标定无法得到公里/小时。",
            "已在禁行区的首见车辆也生成复核提示。提示仅供人工查看。",
        ],
    }
