"""Retrieve the same mock inanimate object from a set of synthetic station images."""

from __future__ import annotations

import time
from PIL import Image
import numpy as np

from object_clip import display_score, image_embeddings, load_head, photo_scores

NOTES = [
    "原创合成物件图，C1–C4 为虚构点位。仅支持授权静态物件检索。",
    "Chinese CLIP 量化 ONNX 视觉嵌入 + 本地训练的外观相似度投影头。",
    "每点取超过训练集阈值的最高相似候选，按图像时间排序；相似度用于人工复核。",
]


def run(frames, options):
    if options.get("real_photo") is True:
        from real_retrieval07 import run07
        return run07(frames, options)
    start = time.perf_counter()
    query = options.get("query_image")
    if not isinstance(query, Image.Image):
        raise ValueError("请先选择已裁剪的物件查询图片")
    if options.get("guard_query") is True:
        from object_guard import require_object_photos

        require_object_photos(query=query)
    if not frames:
        return {
            "summary": "当前筛选条件下无可查图片。",
            "metrics": [["图库图片", "0"], ["候选点位", "0"]],
            "rows": [],
            "notes": NOTES.copy(),
        }
    head = load_head("07")
    embeddings = image_embeddings([query, *[frame["image"] for frame in frames]])
    similarities = photo_scores(embeddings[:1], embeddings[1:], head)[0]
    threshold = float(head["threshold"])
    by_camera = {}
    for i, frame in enumerate(frames):
        camera = str(frame["camera"])
        if camera not in by_camera or similarities[i] > similarities[by_camera[camera]]:
            by_camera[camera] = i
    selected = [i for i in by_camera.values() if similarities[i] >= threshold]
    selected.sort(key=lambda i: (frames[i]["t"], str(frames[i]["id"])))
    rows = [
        {
            "id": frames[i]["id"],
            "text": f"{frames[i]['camera']} · 物件外观相似候选",
            "score": display_score(similarities[i]),
            "alert": False,
        }
        for i in selected
    ]
    route = [
        {"id": frames[i]["id"], "camera": frames[i]["camera"], "stamp": frames[i]["stamp"]}
        for i in selected
    ]
    highest = display_score(np.max(similarities))
    return {
        "summary": f"检索到 {len(rows)} 个候选点位，请人工核实外观和时间顺序。"
        if rows
        else "未找到达到相似度阈值的候选点位。",
        "metrics": [
            ["图库图片", str(len(frames))],
            ["候选点位", str(len(rows))],
            ["最高相似度", f"{highest:.1%}"],
            ["耗时", f"{time.perf_counter() - start:.2f} 秒"],
            ["候选阈值", f"{display_score(threshold):.1%}"],
        ],
        "rows": rows,
        "route": route,
        "notes": NOTES.copy(),
    }
