"""Anonymous region-count time series for crowd changes and stationary clusters."""

from collections import defaultdict, deque
from datetime import datetime
import math
from flow import FULL_ZONE, contains, foot, numeric, people_for, polygon


def _minute(value):
    hour, minute = [int(v) for v in value.split(":")]
    if not 0 <= hour < 24 or not 0 <= minute < 60:
        raise ValueError("活动时段使用 00:00 到 23:59")
    return hour * 60 + minute


def _quiet_period(options):
    start, end = options.get("quietStart"), options.get("quietEnd")
    if not start and not end:
        return None
    if not (start and end):
        raise ValueError("活动时段需要同时填写开始、结束时间")
    return _minute(start), _minute(end)


def _quiet(stamp, period):
    if period is None:
        return False
    parsed = datetime.fromisoformat(str(stamp).replace("Z", "+00:00"))
    clock = parsed.hour * 60 + parsed.minute
    start, end = period
    if start == end:
        return True
    return start <= clock < end if start < end else clock >= start or clock < end


def _cluster(people, radius):
    """Count the largest local cluster of nearby anonymous feet."""
    if not people:
        return []
    feet = [foot(box) for box in people]
    neighborhoods = [
        [box for box, point in zip(people, feet) if math.dist(center, point) <= radius] for center in feet
    ]
    return max(neighborhoods, key=len)


def _center(boxes):
    return tuple(sum(foot(box)[i] for box in boxes) / len(boxes) for i in (0, 1))


def run(frames, options):
    zone = polygon(options.get("polygon", FULL_ZONE))
    white_value = options.get("white")
    if white_value:
        # Accept one polygon or multiple polygons (e.g. queue and performance areas).
        white_polys = (
            [polygon(white_value)]
            if isinstance(white_value[0][0], (int, float))
            else [polygon(p) for p in white_value]
        )
    else:
        white_polys = []
    dwell = numeric(options, "dwell", 30.0, 1.0)
    window = numeric(options, "window", 20.0, 1.0)
    jump = int(numeric(options, "jump", 4, 1.0))
    min_gather = int(numeric(options, "minGather", 4, 2.0))
    max_gap = numeric(options, "maxGap", 8.0, 0.001)
    radius = numeric(options, "clusterRadius", 0.18, 0.01, 1.0)
    tolerance = numeric(options, "clusterMove", 0.07, 0.001, 1.0)
    quiet = _quiet_period(options)
    states = defaultdict(
        lambda: {
            "history": deque(),
            "dwell_from": None,
            "center": None,
            "last_t": None,
            "jump_active": False,
            "dwell_active": False,
        }
    )
    rows, series, events = [], [], []
    for frame in sorted(frames, key=lambda frame: float(frame["t"])):
        camera, t = str(frame["camera"]), float(frame["t"])
        state = states[camera]
        history = state["history"]
        people = people_for(frame["image"], options)
        inside = [box for box in people if contains(zone, foot(box))]
        usable = [box for box in inside if not any(contains(p, foot(box)) for p in white_polys)]
        white_count = len(inside) - len(usable)
        suppressed = _quiet(frame["stamp"], quiet)
        gap = state["last_t"] is not None and t - state["last_t"] > max_gap
        if suppressed or gap:
            history.clear()
            state.update(dwell_from=None, center=None, jump_active=False, dwell_active=False)
        state["last_t"] = t
        while history and t - history[0][0] > window:
            history.popleft()
        previous_min = min((count for old_t, count in history if old_t < t), default=len(usable))
        increase = len(usable) - previous_min
        cluster = _cluster(usable, radius)
        center = _center(cluster) if len(cluster) >= min_gather else None
        stationary = (
            state["center"] is not None
            and center is not None
            and math.dist(center, state["center"]) <= tolerance
        )
        if center is None or suppressed:
            state["dwell_from"] = None
            state["center"] = None
        elif not stationary:
            state["dwell_from"] = t
            state["center"] = center
        # Compare against the cluster anchor at dwell start, not an ever-moving centroid.
        duration = max(0.0, t - state["dwell_from"]) if state["dwell_from"] is not None else 0.0
        jump_now = not suppressed and increase >= jump and bool(history)
        dwell_now = not suppressed and duration >= dwell and center is not None
        frame_events = []
        if jump_now and not state["jump_active"]:
            frame_events.append(
                {"type": "区域人数快速上升", "reason": f"{window:g}秒窗口内较历史低点增加{increase}人"}
            )
        if dwell_now and not state["dwell_active"]:
            frame_events.append(
                {"type": "群体长时间滞留", "reason": f"{len(cluster)}人局部聚集中心稳定{duration:g}秒"}
            )
        state.update(jump_active=jump_now, dwell_active=dwell_now)
        if not suppressed:
            history.append((t, len(usable)))
        events.extend(
            {
                "id": frame["id"],
                "t": t,
                "camera": camera,
                "count": len(inside),
                "whiteCount": white_count,
                **event,
            }
            for event in frame_events
        )
        count_text = f"{camera} 区域 {len(inside)} 人（白名单 {white_count}）"
        text = count_text + (
            "；活动时段屏蔽提示"
            if suppressed
            else f"；可用人数 {len(usable)}，增量 {increase:+d}，团聚稳定 {duration:g} 秒"
        )
        if frame_events:
            text += "；" + "、".join(event["type"] for event in frame_events)
        rows.append(
            {
                "id": frame["id"],
                "text": text,
                "boxes": people,
                "alert": bool(frame_events),
                "count": len(inside),
                "whiteCount": white_count,
                "activeCount": len(usable),
                "quiet": suppressed,
                "increase": increase,
                "duration": duration,
                "events": frame_events,
                "event": "、".join(event["type"] for event in frame_events),
            }
        )
        series.append(
            {
                "t": t,
                "camera": camera,
                "count": len(inside),
                "activeCount": len(usable),
                "whiteCount": white_count,
            }
        )
    latest = rows[-1] if rows else None
    increases = sum(event["type"] == "区域人数快速上升" for event in events)
    stays = len(events) - increases
    return {
        "summary": f"累计人数变化提示 {increases} 条，滞留提示 {stays} 条" if rows else "尚无观测",
        "metrics": [
            ["当前区域人数", str(latest["count"]) if latest else "未知"],
            ["当前白名单人数", str(latest["whiteCount"]) if latest else "未知"],
            ["当前活动时段", "屏蔽" if latest and latest["quiet"] else ("正常" if latest else "未知")],
            ["快速上升提示", str(increases)],
            ["长时间滞留提示", str(stays)],
        ],
        "rows": rows,
        "series": series,
        "events": events,
        "notes": [
            "白名单区内的检测框仍可供查看，但从提示计数排除。活动时段按图片时间戳的本地钟点计算，可跨午夜。",
            "人数上升比较同机位时间窗历史低点。连续图像中局部团聚中心相对稳定达时长才提示滞留。",
            "长时间的人员组稳定属于画面级代理指标，图片不能判断情节，无法确认人员身份或群体由同一人员组成。",
            "图像间隔过大或进入活动时段会清除历史，避免把断档算成长时间滞留。仅供人工复核。",
        ],
    }
