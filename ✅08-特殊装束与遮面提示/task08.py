"""Opt-in review of two physical conditions only, no identity matching."""

from collections import defaultdict
from datetime import datetime
from action_pose import person_boxes
from tracking import match_tracks
from object_vision import detect, classify, crop, iou

COVER = ("full face mask", "balaclava", "full face motorcycle helmet", "full face hood")
PARCEL = ("large cardboard box", "large parcel", "large wrapped package")
NEGATIVE = ("baseball cap", "surgical mask", "small backpack", "handbag", "shopping bag")


def minutes(value):
    parsed = datetime.strptime(value, "%H:%M")
    return parsed.hour * 60 + parsed.minute


def active(frame, begin, end):
    try:
        stamp = datetime.fromisoformat(frame["stamp"].replace("Z", "+00:00"))
        now = stamp.hour * 60 + stamp.minute
    except (TypeError, ValueError, AttributeError):
        return False
    return begin <= now <= end if begin <= end else now >= begin or now <= end


def near_person(box, persons, kind):
    x1, y1, x2, y2 = box
    xc = (x1 + x2) / 2
    yc = (y1 + y2) / 2
    for person, _ in persons:
        px1, py1, px2, py2 = person
        pw = px2 - px1
        ph = py2 - py1
        if kind == "cover":
            if (
                px1 - pw * 0.18 <= xc <= px2 + pw * 0.18
                and py1 - ph * 0.25 <= yc <= py1 + ph * 0.36
                and y2 - y1 >= ph * 0.095
            ):
                return True
        else:
            if (
                px1 - pw * 0.5 <= xc <= px2 + pw * 0.5
                and py1 <= yc <= py2 + ph * 0.1
                and (x2 - x1) * (y2 - y1) >= pw * ph * 0.28
                and y2 - y1 >= ph * 0.25
            ):
                return True
    return False


def proposals(image, photo=False):
    persons = person_boxes(image)
    detections = detect(image, COVER + PARCEL + NEGATIVE + ("person",))
    if not persons or photo:
        persons = list(persons) + [
            (item["box"], item["score"])
            for item in detections
            if item["label"] == "person" and item["score"] >= 0.34
        ]
    if not persons:
        return [], []
    photo_support = False
    if photo:
        from photo_context import evaluate

        margin, similarity = evaluate("08", image)
        photo_support = margin >= 0 and similarity >= 0.36
    negatives = [item for item in detections if item["label"] in NEGATIVE]
    positives = [item for item in detections if item["label"] in COVER + PARCEL]
    positives = [
        item
        for item in positives
        if near_person(item["box"], persons, "cover" if item["label"] in COVER else "parcel")
        or photo_support
        and item["label"] == "full face motorcycle helmet"
        and any(
            p[0] <= (item["box"][0] + item["box"][2]) / 2 <= p[2]
            and p[1] - 0.12 <= item["box"][1] <= p[1] + 0.30 * (p[3] - p[1])
            and item["box"][3] <= p[3] + 0.05
            for p, _ in persons
        )
    ]
    if not positives:
        return [], []
    classes, probabilities = classify([crop(image, item["box"]) for item in positives], "cover")
    output = {"full face cover": [], "oversized parcel": []}
    for item, score in zip(positives, probabilities):
        category = "full face cover" if item["label"] in COVER else "oversized parcel"
        probability = float(score[classes.index(category)])
        competitor = max((n["score"] for n in negatives if iou(n["box"], item["box"]) >= 0.3), default=0)
        if competitor >= item["score"] - 0.025:
            continue
        assisted = (
            photo_support
            and item["label"] == "full face motorcycle helmet"
            and item["score"] >= 0.32
            and probability >= 0.16
        )
        if (
            assisted
            or item["score"] >= 0.43
            and probability >= 0.50
            or item["score"] >= 0.30
            and probability >= 0.75
        ):
            output[category].append({"box": item["box"], "score": (item["score"] + probability) / 2})
    return tuple(
        [
            v
            for v in sorted(items, key=lambda v: v["score"], reverse=True)
            if not any(iou(v["box"], u["box"]) > 0.53 and u["score"] > v["score"] for u in items)
        ]
        for items in output.values()
    )


def run(frames, options):
    enabled = options.get("enabled") in (True, 1, "true", "on")
    begin, end = minutes(options.get("start", "00:00")), minutes(options.get("end", "23:59"))
    dwell = max(0, float(options.get("dwell", 10)))
    gap = max(1, float(options.get("max_gap", 5)))
    tracks = defaultdict(list)
    rows = []
    active_count = 0
    for frame in frames:
        camera = frame["camera"]
        time = frame["t"]
        if not enabled or not active(frame, begin, end):
            tracks[camera] = []
            rows.append(
                {
                    "id": frame["id"],
                    "text": "提示开关未启用，未执行视觉推理。"
                    if not enabled
                    else "图片不在开启时段或时刻不可用，未执行视觉推理。",
                    "boxes": [],
                    "alert": False,
                }
            )
            continue
        active_count += 1
        covers, parcels = (
            proposals(frame["image"], True) if options.get("photoCover") else proposals(frame["image"])
        )
        matches = match_tracks(tracks[camera], covers, time, gap)
        tracks[camera] = [track for _, track in matches]
        alert = bool(parcels)
        boxes = []
        for candidate, track in matches:
            elapsed = track["last"] - track["first"]
            if elapsed >= dwell:
                alert = True
            boxes.append(
                [*candidate["box"], f"全脸外物遮挡线索，已观察 {elapsed:g} 秒", candidate["score"]]
            )
        boxes.extend([*p["box"], "携带超大包裹线索，待人工复核", p["score"]] for p in parcels)
        desc = f"全脸外物遮挡候选 {len(matches)} 处，超大包裹候选 {len(parcels)} 处。"
        if alert:
            desc += " 达到提示条件，需人工复核。"
        elif matches:
            desc += " 尚待连续样本达到时长。"
        rows.append({"id": frame["id"], "text": desc, "boxes": boxes, "alert": alert})
    count = sum(r["alert"] for r in rows)
    return {
        "summary": f"{count} 张图片有达到手动提示条件的外物遮挡或包裹线索。"
        if enabled
        else "提示默认关闭，未执行视觉推理。",
        "metrics": [
            ["提示开关", "开启" if enabled else "关闭"],
            ["时段内处理", str(active_count)],
            ["需复核图片", str(count)],
            ["遮挡观察时长", f"{dwell:g} 秒"],
        ],
        "rows": rows,
        "notes": [
            "仅识别全脸外物遮挡并达到观察时长，以及相对于画中人体明显超大的包裹两类物理线索。跨午夜时段可用。",
            "帽子、普通口罩、日常小包和其他正常装束不属于目标。不会依据服装风格、民族或宗教服饰推断个人属性。",
            (
                "公开实拍训练的遮挡分类头辅助判断，仍需人体、头盔定位与局部外观支持。开面盔、未佩戴头盔易混淆。"
                if options.get("photoCover")
                else "通过 YOLOX-S 人体定位、Grounding DINO 物体定位与 SigLIP2 合成插画分类头进行局部确认。全部结果交人工复核。"
            ),
            "相邻样本超过 %.1f 秒或缺少同位置遮挡线索时重新观察。只使用已授权静态图片，不推断样本间实际情况。"
            % gap,
        ],
    }
