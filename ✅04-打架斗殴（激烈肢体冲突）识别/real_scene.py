from resources import MODEL as MODEL_ROOT_DIR
"""Experimental photo-domain interaction cue. Never labels persons or events."""
from pathlib import Path
from functools import lru_cache
import hashlib
import numpy as np

ROOT=MODEL_ROOT_DIR/'street-pose-real-v2'


@lru_cache(maxsize=2)
def load_real(version='interaction-photo.npz'):
    path=ROOT/'files'/version
    rows=(ROOT/'SHA256SUMS').read_text().splitlines()
    expected={name:sha for sha,name in (line.split() for line in rows)}['files/'+version]
    if hashlib.sha256(path.read_bytes()).hexdigest()!=expected:
        raise RuntimeError('本地实拍域分类头校验失败')
    with np.load(path,allow_pickle=False) as data:
        return {key:data[key] for key in data.files}


def photo_decision(x):
    model=load_real()
    if float((model['reference']@x).max())<float(model['minimum']):
        return None
    score=float(x@model['weight']+model['bias'])
    # A staged-action proxy may only supplement the review cue. Return no
    # decision in the uncertain band so body pose can provide additional evidence.
    if score>=model['positive_threshold']:
        return score,True
    if score<=-model['negative_threshold']:
        return score,False
    return None



def photo_decision_v2(x):
    model=load_real('interaction-photo-v2.npz')
    if float((model['reference']@x).max())<float(model['minimum']):
        return None
    stage,sport,everyday=(x@model['weight']+model['bias']).tolist()
    margin=stage-max(sport,everyday)
    if abs(margin)>=float(model['margin']):
        return float(margin),margin>0
    return None
