from resources import MODEL as MODEL_ROOT_DIR
"""Optional photo-domain body-scene classifier for local review."""
from pathlib import Path
from functools import lru_cache
import hashlib
import numpy as np

ROOT=MODEL_ROOT_DIR/'street-pose-real-v2'


@lru_cache(maxsize=2)
def load_fall_photo(version='fall-photo.npz'):
    path=ROOT/'files'/version
    expected={name:sha for sha,name in (line.split() for line in (ROOT/'SHA256SUMS').read_text().splitlines())}['files/'+version]
    if hashlib.sha256(path.read_bytes()).hexdigest()!=expected:
        raise RuntimeError('实拍倒地代理头校验失败')
    with np.load(path,allow_pickle=False) as data:
        return {key:data[key] for key in data.files}


def photo_decision(image,variant=True):
    from object_vision import features
    semantic=variant in ('semantic','fusion')
    name='fall-photo-fusion.npz' if variant=='fusion' else 'fall-photo-semantic.npz' if semantic else 'fall-photo.npz'
    model=load_fall_photo(name)
    x=features([image])[0]
    similarity=float((model['reference']@x).max())
    if similarity<float(model['minimum']):
        return None
    scores=x@model['weight']+model['bias']
    margin=float(scores-model["cutoff"]) if semantic else float(scores[0]-max(scores[1:]))
    if abs(margin)<float(model['margin']):
        return None
    confidence=1/(1+np.exp(-min(abs(margin),30)))
    return {'candidate':margin>0,'score':float(confidence),'margin':margin,'similarity':similarity,
            'rest_veto':bool(variant=='fusion' and margin<0 and x@model['rest_direction']>=model['rest_cutoff'])}
