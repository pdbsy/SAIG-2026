from resources import MODEL as MODEL_ROOT_DIR
"""Object-only retrievers for the independent CUTE studio photograph collection."""
from pathlib import Path
import hashlib
from functools import lru_cache
import time
import numpy as np
from PIL import Image,ImageOps

from object_clip import image_embeddings,text_embeddings,photo_scores,language_scores,display_score

ROOT=MODEL_ROOT_DIR/"street-retrieval-real-v2"

@lru_cache(maxsize=2)
def head(task):
    filename=f"files/task{task}.npz"
    expected={name:digest for digest,name in
              (line.split() for line in (ROOT/"SHA256SUMS").read_text().splitlines() if line.strip())}
    path=ROOT/filename
    if hashlib.sha256(path.read_bytes()).hexdigest()!=expected[filename]:
        raise ValueError("真实静物微调权重完整性校验失败")
    with np.load(path,allow_pickle=False) as data:
        return {key:data[key].copy() for key in data.files}

def full_photo(source):
    image=ImageOps.exif_transpose(source).convert("RGB")
    image.thumbnail((768,768),Image.Resampling.LANCZOS)
    image.info.clear()
    return image

def run07(frames,options):
    """CUTE static objects only; use the full-photo branch of the independent benchmark."""
    start=time.perf_counter()
    query=options.get("query_image")
    if not isinstance(query,Image.Image):
        raise ValueError("请提供已授权的实物静态图片")
    note = [
        "已授权静物照片，仅作物件外观相似复核；不作人员搜索。",
        "已用本地通用人体检测筛查明显人体，未检出不等于保证无人。请核对全部图片。",
        "采用冻结 Chinese CLIP 与 DINOv2 紧裁显著性融合头，仅供物件外观复核。",
        "候选须通过开发集冻结的跨点位互证、分差和相对分数规则。",
        "低分差或相对分数下降只作为优先复核线索。当前模型在独立缺席点位测试中有误召回，无法确认目标实际出现或缺席。",
    ]
    if not frames:
        return {"summary": "没有符合当前条件的静物图片。", "metrics": [],
                "rows": [], "route": [], "notes": note}
    from object_guard import require_object_photos

    query_photo = full_photo(query)
    prepared = [{**f, "image": full_photo(f["image"])} for f in frames]
    require_object_photos(prepared, query_photo)
    trained = head("07")
    features = image_embeddings([query_photo, *[f["image"] for f in prepared]], stable=True)
    clip_scores = photo_scores(features[:1], features[1:], trained)[0]
    # Development-only selection frozen in dinov2_development_selection.json.
    # It uses tight saliency descriptors at weight .75 and reciprocal routing.
    # The v4 blind set is never read here.
    from descriptors import visual_descriptors, normalize
    descriptors = [visual_descriptors(image, "tight")[2] for image in [query_photo, *[f["image"] for f in prepared]]]
    dino_scores = descriptors[0] @ np.stack(descriptors[1:]).T
    sims = .25 * clip_scores + .75 * dino_scores
    gallery_descriptors = np.stack(descriptors[1:])
    gallery_clip = photo_scores(features[1:], features[1:], trained)
    gallery_scores = .25 * gallery_clip + .75 * (gallery_descriptors @ gallery_descriptors.T)
    points = {}
    for i, frame in enumerate(frames):
        points.setdefault(frame["camera"], []).append(i)
    for indexes in points.values():
        indexes.sort(key=lambda i: -float(sims[i]))
    anchor = int(np.argmax(sims))
    anchor_camera = frames[anchor]["camera"]
    anchor_indexes = points[anchor_camera]
    selected = []
    accepted = {}
    for camera, indexes in points.items():
        first = indexes[0]
        second = indexes[1] if len(indexes) > 1 else None
        margin = float(sims[first] - sims[second]) if second is not None else None
        relative_drop = float(sims[anchor] - sims[first])
        reciprocal = True
        if camera != anchor_camera:
            best_from_anchor = indexes[int(np.argmax(gallery_scores[anchor, indexes]))]
            best_return = anchor_indexes[int(np.argmax(gallery_scores[first, anchor_indexes]))]
            reciprocal = best_from_anchor == first and best_return == anchor
        accepted[first] = dict(margin=margin, relative_drop=relative_drop, reciprocal=reciprocal)
        if reciprocal and relative_drop <= .15 and (margin is None or margin >= 0):
            selected.append(first)
    selected.sort(key=lambda i: frames[i]["t"])
    rows = []
    most_similar = float(max(sims))
    for i in selected:
        camera = frames[i]["camera"]
        values = accepted[i]
        margin = values["margin"]
        relative_drop = values["relative_drop"]
        low = (margin is not None and margin < .006) or relative_drop > .1
        # This is a review cue from development, not an acceptance classifier.
        # The experimentally rejected calibration is never used to drop candidates.
        detail = "候选分差未知（该点仅一张图）" if margin is None else f"前两名余弦分差 {margin:.3f}"
        priority = "低可信，优先复核" if low else "仍待人工复核"
        rows.append({"id": frames[i]["id"], "text": f"{camera} · {priority} · {detail}",
                     "score": display_score(sims[i]), "alert": False,
                     "confidence": "low" if low else "unverified",
                     "candidate_margin": None if margin is None else round(margin, 4),
                     "relative_score_drop": round(relative_drop, 4)})
    return {"summary": f"{len(rows)} 个物件候选点位，请人工核实。",
            "metrics": [["图库图片", str(len(frames))], ["候选点位", str(len(rows))],
                        ["低可信待复核", str(sum(r["confidence"] == "low" for r in rows))],
                        ["耗时", f"{time.perf_counter()-start:.2f} 秒"]],
            "rows": rows,
            "route": [{k: frames[i][k] for k in ("id", "camera", "stamp")} for i in selected],
            "notes": note}


