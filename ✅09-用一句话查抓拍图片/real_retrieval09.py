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

def run09(frames,options):
    """Independent real static object retrieval, with explicit apparel/bag matching."""
    from task09 import appearance_query, outfit_scores, person_reference
    start=time.perf_counter()
    query=options.get("query")
    if not isinstance(query,str) or not 0<len(query.strip())<=120:
        raise ValueError("请输入不超过120字的物件描述")
    query=query.strip()
    terms=appearance_query(query)
    if person_reference(query):
        raise ValueError("真实图像仅检索静物，请直接描述服装和包等物件，不查找人员")
    notes=["已授权静物照片，仅作物件外观复核。",
           "本地通用人体检测只筛查明显人体，未检出不等于保证无人。"]
    if terms:
        notes.append("提取静物词“"+"、".join(terms)+"”，使用冻结 Chinese CLIP 局部和整体比对，未使用合成微调头。")
    else:
        notes.append("真实物件图文对比微调头，候选供人工复核。")
    if not frames:
        return {"summary":"没有符合当前条件的静物图片。","metrics":[],"rows":[],"notes":notes,"appearance_terms":terms or []}
    from object_guard import require_object_photos

    prepared=[{**f,"image":full_photo(f["image"])} for f in frames]
    require_object_photos(prepared)
    if terms:
        similarities=outfit_scores(terms,prepared)
    else:
        gallery=image_embeddings([f["image"] for f in prepared],stable=True)
        similarities=language_scores(text_embeddings([query]),gallery,head("09"))[0]
    order=sorted(range(len(prepared)),key=lambda i:(-float(similarities[i]),str(prepared[i]["id"])))[:5]
    return {"summary":f"找到 {len(order)} 张物件描述相似候选。",
            "metrics":[["图库图片",str(len(frames))],["候选图片",str(len(order))],["耗时",f"{time.perf_counter()-start:.2f} 秒"]],
            "rows":[{"id":prepared[i]["id"],"text":f'{prepared[i]["camera"]} · 静物描述相似候选',
                     "score":display_score(similarities[i]),"alert":False} for i in order],"notes":notes,
            "appearance_terms":terms or []}
