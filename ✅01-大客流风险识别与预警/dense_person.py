from resources import MODEL as MODEL_ROOT_DIR
"""D-FINE-S person-only ONNX adapter for dense scenes, offline CPU and fixed SHA-256."""
from functools import lru_cache
from pathlib import Path
import hashlib
import numpy as np
import cv2

MODEL=MODEL_ROOT_DIR/'street-flow-real-v2'/'files'/'dfine-person.onnx'
SHA256='5c12c00ed897c8720f566ad6c7632e65ffb03088cd3c547c5373a9044b3a21c4'


@lru_cache(maxsize=1)
def session():
    import onnxruntime as ort
    with MODEL.open('rb') as stream:
        if hashlib.file_digest(stream,'sha256').hexdigest()!=SHA256:
            raise RuntimeError('密集人员模型校验失败')
    settings=ort.SessionOptions();settings.intra_op_num_threads=4;settings.inter_op_num_threads=1
    result=ort.InferenceSession(str(MODEL),sess_options=settings,providers=['CPUExecutionProvider'])
    if [x.name for x in result.get_inputs()]!=['pixel_values']:
        raise RuntimeError('密集人员模型输入不匹配')
    return result


def detect(image, confidence=.45):
    rgb=np.asarray(image.convert('RGB')); resized=cv2.resize(rgb,(960,640),interpolation=cv2.INTER_LINEAR)
    tensor=np.ascontiguousarray(np.moveaxis(resized,2,0)[None],dtype=np.float32)/255.
    logits,boxes=session().run(['logits','pred_boxes'],{'pixel_values':tensor})
    scores=1/(1+np.exp(-np.clip(logits[0,:,0],-40,40))); boxes=boxes[0]
    output=[]
    for index in np.argsort(scores)[::-1]:
        if scores[index]<confidence: break
        cx,cy,w,h=boxes[index]; coords=np.clip([cx-w/2,cy-h/2,cx+w/2,cy+h/2],0,1)
        if not np.isfinite(coords).all() or coords[0]>=coords[2] or coords[1]>=coords[3]:continue
        output.append([*map(float,coords),'行人',float(scores[index])])
    return output
