"""Visible long-blade-like object proposals, with confusable object review."""

from object_vision import detect, classify, crop, iou
from action_pose import coco_boxes
from still_life import candidate
import cv2
import numpy as np

POSITIVE = ("knife", "sword", "machete", "dagger", "long blade")
NEGATIVE = ("umbrella", "selfie stick", "baguette", "folding fan", "cane", "walking stick")
NEGATIVE_NAMES = {
    "umbrella": "雨伞",
    "selfie stick": "自拍杆",
    "baguette": "长面包",
    "folding fan": "扇子",
    "cane": "手杖",
    "walking stick": "手杖",
}


def containment(a, b):
    x = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    y = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    smaller = min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
    return x * y / max(smaller, 1e-9)


def proposals(image):
    detections = detect(image, POSITIVE + NEGATIVE)
    positives = [item for item in detections if item["label"] in POSITIVE]
    negatives = [item for item in detections if item["label"] in NEGATIVE]
    if positives:
        classes, scores = classify([crop(image, item["box"]) for item in positives], "blade")
        class_index = classes.index("blade")
    else:
        scores = []
    output = []
    for item, row in zip(positives, scores):
        box = item["box"]
        blade = float(row[class_index])
        competing = max((n["score"] for n in negatives if iou(box, n["box"]) >= 0.30), default=0)
        # Weak grounding requires independent crop evidence. A strong hard-negative
        # grounds rejection even if the illustration-trained head resembles a blade.
        if competing >= item["score"] + 0.025:
            continue
        if item["score"] >= 0.49 and blade >= 0.55 or item["score"] >= 0.28 and blade >= 0.72:
            rank = (blade + item["score"]) / 2
            output.append([*box, "长刃形物品待复核", rank])
    dedup = []
    for item in sorted(output, key=lambda r: r[-1], reverse=True):
        if all(iou(item, seen) < 0.5 and containment(item, seen) < 0.85 for seen in dedup):
            dedup.append(item)
    return dedup, len(negatives)


def local_proposals(image):
    candidates = [(box.tolist(), score) for box, score in coco_boxes(image, 43, threshold=0.18)]
    rgb = np.asarray(image)
    h, w = rgb.shape[:2]
    # Local edge proposals provide class-agnostic regions for long blades
    # beyond the native COCO knife category.
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    small = cv2.resize(gray, (max(64, min(w, 640)), max(64, int(h * min(1, 640 / w)))))
    sh, sw = small.shape
    edges = cv2.Canny(small, 55, 155)
    edges = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    for contour in sorted(contours, key=cv2.contourArea, reverse=True)[:16]:
        area = cv2.contourArea(contour)
        (_, _), (a, b), _ = cv2.minAreaRect(contour)
        x, y, ww, hh = cv2.boundingRect(contour)
        if area < sw * sh * 0.006 or not min(a, b) or max(a, b) / min(a, b) < 1.9:
            continue
        box = [max(0, x / sw), max(0, y / sh), min(1, (x + ww) / sw), min(1, (y + hh) / sh)]
        if ww * hh < 0.88 * sw * sh and all(iou(box, c[0]) < 0.55 for c in candidates):
            candidates.append((box, 0.0))
        if len(candidates) >= 7:
            break
    if not candidates:
        return [], 0
    classes, probs = classify([crop(image, b) for b, _ in candidates], "blade")
    index = classes.index("blade")
    result = []
    rejected = 0
    for (box, detector_score), row in zip(candidates, probs):
        score = float(row[index])
        if score >= 0.80 or detector_score >= 0.40 and score >= 0.62:
            result.append([*box, "长刃形物品粗定位待复核", score])
        else:
            rejected += 1
    dedup = []
    for item in sorted(result, key=lambda r: r[-1], reverse=True):
        if all(iou(item, seen) < 0.5 and containment(item, seen) < 0.85 for seen in dedup):
            dedup.append(item)
    return dedup, rejected


def fast_proposals(image):
    boxes, rejected = local_proposals(image)
    from resources import enhanced
    if not boxes and enhanced:
        supplemental = candidate(image)
        if supplemental:
            boxes = [supplemental]
    return boxes, rejected


def run(frames, options):
    rows = []
    excluded = 0
    fast = options.get("engine") == "fast"
    for frame in frames:
        items, negative_count = (fast_proposals if fast else proposals)(frame["image"])
        excluded += negative_count
        text = (
            f"发现 {len(items)} 处长刃形物品候选。请放大局部人工复核。"
            if items
            else "未发现满足双模型复核门限的长刃形物品线索。"
        )
        if negative_count:
            text += (
                f" {negative_count} 个粗定位候选未通过分类门限。"
                if fast
                else f" 检出 {negative_count} 处常见易混淆物品线索。"
            )
        rows.append({"id": frame["id"], "text": text, "boxes": items, "alert": bool(items)})
    count = sum(len(r["boxes"]) for r in rows)
    return {
        "summary": f"{count} 处长刃形物品候选需人工复核。",
        "metrics": [
            ["推理方式", "快速 · 局部复核" if fast else "精细 · 开放词汇定位"],
            ["已处理图片", str(len(rows))],
            ["待复核候选框", str(count)],
            ["被排除候选" if fast else "易混淆物线索", str(excluded)],
        ],
        "rows": rows,
        "notes": [
            "快速模式使用 YOLOX COCO knife 类和轮廓候选，SigLIP2 局部分数确认，可能漏掉非典型长刃。"
            if fast
            else "Grounding DINO 开放词汇定位刀刃形、伞、自拍杆、面包、扇与手杖，SigLIP2 冻结视觉特征训练局部分类头辅助复核。",
            "仅研究扩展额外使用静物分类头，按图像边缘估计物品范围。分数表示模型倾向，不能解释为真实概率。复杂背景和手持照片需另验。"
            if fast
            else "局部分类头使用插画训练。精细候选分数结合定位与分类。",
            "候选仅供人工检查物品外观，不作物品性质或法律类别认定。",
        ],
    }
