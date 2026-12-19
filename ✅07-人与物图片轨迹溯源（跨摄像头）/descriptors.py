from resources import MODEL as MODEL_ROOT_DIR
from functools import lru_cache
from hashlib import sha256
from PIL import Image, ImageOps
import onnxruntime as ort
import numpy as np
from object_clip import normalize
MODEL_ROOT=MODEL_ROOT_DIR/"street-dinov2-small"
MEAN=np.array([.485,.456,.406],dtype=np.float32)
STD=np.array([.229,.224,.225],dtype=np.float32)
MODES=("full","medium","tight","tight_norm")

@lru_cache(maxsize=1)
def session():
    model=MODEL_ROOT/"files/model_quantized.onnx"
    expected=(MODEL_ROOT/"SHA256SUMS").read_text().split()[0]
    if sha256(model.read_bytes()).hexdigest()!=expected:
        raise ValueError("DINOv2 SHA-256 mismatch")
    options=ort.SessionOptions();options.intra_op_num_threads=3;options.inter_op_num_threads=1
    return ort.InferenceSession(str(model),options,providers=["CPUExecutionProvider"])


def preprocess(image,mode):
    if mode in ("medium","tight","tight_norm"):
        w,h=image.size
        bounds=(.15,.05,.85,.75) if mode=="medium" else (.24,.14,.76,.66)
        image=image.crop((round(w*bounds[0]),round(h*bounds[1]),round(w*bounds[2]),round(h*bounds[3])))
    if mode=="tight_norm":
        image=ImageOps.autocontrast(image,cutoff=2)
    image=ImageOps.fit(image,(256,256),method=Image.Resampling.BICUBIC)
    image=image.crop((16,16,240,240))
    array=(np.asarray(image,dtype=np.float32)/255-MEAN)/STD
    return np.transpose(array,(2,0,1))[None]


def visual_descriptors(image,mode):
    values=session().run(["last_hidden_state"],{"pixel_values":preprocess(image,mode)})[0][0]
    cls=normalize(values[0])
    patch=normalize(values[1:]).reshape(16,16,384)
    center=patch[3:13,3:13].reshape(-1,384)
    mean=normalize(center.mean(axis=0))
    border=np.concatenate((patch[0],patch[-1],patch[1:-1,0],patch[1:-1,-1]),axis=0)
    background=normalize(border.mean(axis=0))
    # Patch features most unlike the image boundary have more influence, with
    # a stable center prior. This uses one image only, without annotations.
    novelty=np.clip(1-center@background,0,2)
    y,x=np.mgrid[:10,:10];prior=np.exp(-((x-4.5)**2+(y-4.5)**2)/30).ravel()
    saliency=normalize(np.average(center,axis=0,weights=(novelty+.03)*prior))
    return cls,mean,saliency


