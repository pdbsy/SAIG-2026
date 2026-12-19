"""Rank object-only mock gallery images by a natural Chinese object description."""

from __future__ import annotations

import re
import unicodedata
import time
import numpy as np

from object_clip import display_score, image_embeddings, language_scores, load_head, text_embeddings

NOTES = [
    "原创合成静态物件图；图像和文字嵌入均由本机 Chinese CLIP ONNX 计算。",
    "使用本地训练的视觉与文字投影头计算相似度，前 5 张为人工复核候选。",
    "可描述物件的颜色、形状、材质及类别。禁止人员定位、身份比对和真实监控图像。",
]
# Explicit identity/portrait/tracking terms plus common human-subject words.
# Generic Chinese wearer wording is retained only for the synthetic object
# illustration example. Real-photo callers must also pass PERSON_REFERENCE.
PROHIBITED = re.compile(
    r"人脸|面部|脸部|面容|长相|肖像|身份证|身份|姓名|人名|嫌疑人|男子|女子|男孩|女孩|儿童|老人|男人|女人|"
    r"男性|女性|年龄|身高|肤色|民族|宗教|跟踪|追踪|定位|轨迹|查人|找人|(?:找|查|搜|寻)[^，。]{0,40}(?:的人|人员|某人)|"
    r"识别谁|是谁|属于谁|个人信息|某人|学生|同学|男生|女生|少年|青年|小孩|婴儿|成人|美女|帅哥|女士|先生|"
    r"乘客|游客|顾客|员工|工作人员|老师|职员|陌生人|警察|保安|人群|人体|人像|背影|五官|发型|"
    r"\b(?:face|facial|portrait|identity|identification|identify|recognition|re[- ]?identification|re[- ]?id|"
    r"person|persons|people|human|humans|man|men|woman|women|boy|boys|girl|girls|student|students|pupil|"
    r"child|children|kid|kids|teen|teenager|adult|male|female|pedestrian|passenger|suspect|someone|somebody|individual|teacher|worker|gentleman|lady|"
    r"track|tracking|trace|tracing|follow|following|locate|location|whereabouts|who)\b",
    re.IGNORECASE,
)
PERSON_REFERENCE = re.compile(r"的人|人的|人物|人员|人像|肖像|行人|路人|人穿|人背|人戴|人在|(?:一个|一位|这个|那个|这位|那位|两位|几位)人|(?<!机)人$")
# Preserve common *object* descriptors rather than blocking any occurrence of
# the word student: e.g. 学生书包, 学生用文具, student backpack.
OBJECT_QUALIFIER = re.compile(
    r"学生(?:用|款|专用)?(?=书包|背包|双肩包|水杯|文具盒|文具|课桌|笔袋)"
    r"|\bstudent(?:'s)?\s+(?=backpack\b|school\s+bag\b|satchel\b|stationery\b|pencil\s+case\b)"
    r"|\bface\s+(?=mask\b|shield\b)",
    re.IGNORECASE,
)


def scope_text(query):
    normalized = unicodedata.normalize("NFKC", query)
    normalized = re.sub(r"[\u200b-\u200f\u2060\ufeff]", "", normalized)
    return OBJECT_QUALIFIER.sub("", normalized)


def person_reference(query):
    return bool(PERSON_REFERENCE.search(scope_text(query)))


COLOR = r"(?:深|浅|亮|淡|纯)?(?:红|蓝|黑|绿|黄|白|灰|棕|褐|橙|紫|粉|青)(?:色)?"
APPAREL = r"夹克衫|羽绒服|外套|夹克|上衣|大衣|风衣|卫衣"
BAGS = r"双肩背包|双肩包|书包|背包"
ITEM = re.compile(rf"(?P<color>{COLOR})?\s*(?P<kind>{APPAREL}|{BAGS})")


def appearance_query(query):
    """Extract apparel/bag terms; reject requests for identity or tracking.

    General inanimate object descriptions stay intact. A generic wearer
    expression can be reduced to explicitly named apparel and baggage only.
    """
    if PROHIBITED.search(scope_text(query)):
        raise ValueError("仅支持静态物件描述，不支持人员身份、定位或跟踪请求")
    has_person = person_reference(query)
    apparel = []
    bags = []
    for match in ITEM.finditer(query):
        color, kind = match.group("color", "kind")
        color = (color if color.endswith("色") else color + "色") if color else ""
        if re.fullmatch(APPAREL, kind):
            item = color + kind
            if item not in apparel:
                apparel.append(item)
        else:
            item = color + ("双肩背包" if kind in ("双肩包", "双肩背包") else kind)
            if item not in bags:
                bags.append(item)
    if has_person and not (apparel or bags):
        raise ValueError("请只描述物件的颜色及服装、背包类别")
    if has_person or (apparel and bags):
        if len(apparel) > 1 or len(bags) > 1:
            raise ValueError("请输入至多一件服装和一个背包的外观描述")
        return apparel + bags
    return None


def outfit_scores(terms, frames):
    """Frozen upstream zero-shot retrieval for the independent outfit still life.

    Compute an appearance match in either image half for single terms, or
    opposite halves for two terms, and combine with the full-image similarity.
    The old single-object model head remains unchanged.
    """
    originals = [frame["image"] for frame in frames]
    crops = []
    for image in originals:
        width, height = image.size
        crops.append(image.crop((0, 0, max(1, round(width * 0.55)), height)))
        crops.append(image.crop((round(width * 0.45), 0, width, height)))
    full = image_embeddings(originals)
    local = image_embeddings(crops).reshape(len(frames), 2, -1)
    query = text_embeddings([*terms, "和".join(terms)])
    local_score = np.einsum("td,ncd->tnc", query[:-1], local)
    if len(terms) == 2:
        paired = np.maximum(
            np.minimum(local_score[0, :, 0], local_score[1, :, 1]),
            np.minimum(local_score[0, :, 1], local_score[1, :, 0]),
        )
        average = np.maximum(
            (local_score[0, :, 0] + local_score[1, :, 1]) / 2,
            (local_score[0, :, 1] + local_score[1, :, 0]) / 2,
        )
        regional = (paired + average) / 2
    else:
        regional = local_score[0].max(axis=1)
    global_similarity = query[-1] @ full.T
    return regional * 0.75 + global_similarity * 0.25


def run(frames, options):
    if options.get("real_photo") is True:
        from real_retrieval09 import run09
        return run09(frames, options)
    start = time.perf_counter()
    query = options.get("query")
    if not isinstance(query, str) or not query.strip():
        raise ValueError("请输入中文物件描述")
    query = query.strip()
    if len(query) > 120:
        raise ValueError("物件描述最多 120 个字符")
    terms = appearance_query(query)
    notes = NOTES.copy()
    if terms:
        notes[1] = (
            "从描述提取静态物件词“"
            + "、".join(terms)
            + "”，仅比较物件局部和整体视觉嵌入；组合图库使用冻结 Chinese CLIP。"
        )
    if not frames:
        return {
            "summary": "当前筛选条件下无可查图片。",
            "metrics": [["图库图片", "0"], ["候选图片", "0"]],
            "rows": [],
            "notes": notes,
        }
    if terms:
        similarities = outfit_scores(terms, frames)
    else:
        head = load_head("09")
        embedded = image_embeddings([frame["image"] for frame in frames])
        requested = text_embeddings([query])
        similarities = language_scores(requested, embedded, head)[0]
    order = sorted(range(len(frames)), key=lambda i: (-float(similarities[i]), str(frames[i]["id"])))[:5]
    return {
        "summary": f"找到 {len(order)} 张与物件描述最接近的候选图片，请人工复核。",
        "metrics": [
            ["图库图片", str(len(frames))],
            ["候选图片", str(len(order))],
            ["最高相似度", f"{display_score(similarities[order[0]]):.1%}"],
            ["耗时", f"{time.perf_counter() - start:.2f} 秒"],
        ],
        "rows": [
            {
                "id": frames[i]["id"],
                "text": f"{frames[i]['camera']} · 物件描述相似候选",
                "score": display_score(similarities[i]),
                "alert": False,
            }
            for i in order
        ],
        "notes": notes,
        "appearance_terms": terms or [],
    }
