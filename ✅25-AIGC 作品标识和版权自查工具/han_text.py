"""Read well-separated Chinese print in candidate text lines using local fonts."""
from pathlib import Path

import cv2
import numpy as np
from PIL import ImageFont


def ink_features(tile):
    left,top,width,height=cv2.boundingRect(cv2.inRange(tile,60,255))
    cropped=tile[top:top+height,left:left+width]
    if not cropped.size:
        return np.zeros(256,dtype=np.float32)
    small=cv2.resize(cropped,(16,16),interpolation=cv2.INTER_AREA)
    features=small.astype(np.float32).ravel()
    features-=features.mean()
    return features/max(1.,np.linalg.norm(features))


def build_bank(path, fonts):
    # Rebuild in the isolated service temp directory. No input images are cached.
    chars=[]
    for high in range(0xb0,0xf8):
        for low in range(0xa1,0xff):
            try:
                chars.append(bytes([high,low]).decode("gb2312"))
            except UnicodeDecodeError:
                continue
    matrices=[]
    for name in fonts:
        if not Path(name).is_file():
            continue
        # Each entry is one isolated ideograph, with no shaping across glyphs.
        font=ImageFont.truetype(name,32,layout_engine=ImageFont.Layout.BASIC)
        features=[]
        for char in chars:
            glyph=font.getmask(char,"L")
            bitmap=np.frombuffer(bytes(glyph),np.uint8).reshape(glyph.size[::-1])
            features.append(ink_features(bitmap))
        matrices.append(features)
        if len(matrices)==3:
            break
    if matrices:
        np.savez(path,chars=np.asarray(chars),samples=np.asarray(matrices))


def segments(tile):
    """Split on word spaces and estimate ideograph pitch across each run."""
    h,w=tile.shape
    ink=(tile>0).sum(axis=0)
    occupied=np.flatnonzero(ink>0)
    groups=np.split(occupied,np.flatnonzero(np.diff(occupied)>h*.42)+1)
    for group in groups:
        if group.size<h*1.35:
            continue
        start,end=int(group[0]),int(group[-1])+1
        for count in range(max(2,round((end-start)/h)-1),min(16,round((end-start)/h)+1)+1):
            pitch=(end-start)/count
            if not .89*h<=pitch<=1.3*h:
                continue
            edges=[start]
            for i in range(1,count):
                center=round(start+i*pitch)
                radius=max(1,round(.10*h))
                # Segment near the predicted boundary where few strokes cross.
                best=min(range(center-radius,center+radius+1),key=lambda x:ink[x]+abs(x-center)*1.15)
                edges.append(best)
            edges.append(end)
            cells=[]
            for a,b in zip(edges,edges[1:]):
                roi=tile[:,a:b]
                _,_,cw,ch=cv2.boundingRect(roi)
                if not .55*h<cw<1.31*h or ch<.57*h:
                    break
                cells.append(ink_features(roi))
            if len(cells)==count:
                yield start,cells


def read_han(regions, path):
    if not path:
        return []
    lines=[]
    with np.load(path,allow_pickle=False) as db:
        chars=db["chars"]
        matrix=db["samples"].reshape(-1,256)
    for box,tile in regions:
        words={}
        for offset,cells in segments(tile):
            scores=(matrix@np.asarray(cells).T).reshape(-1,len(chars),len(cells)).max(axis=0)
            confidence=scores.max(axis=0)
            mean=float(confidence.mean())
            if mean<.72 or confidence.min()<.53 or (offset in words and mean<=words[offset][0]):
                continue
            # Keep uncertain characters legible as gaps rather than guessing them.
            text="".join(char if score>=.66 else "□"
                         for char,score in zip(chars[scores.argmax(axis=0)],confidence))
            words[offset]=(mean,text)
        if words:
            lines.append({"text":" ".join(text for _,text in words.values()),
                          "confidence":round(min(c for c,_ in words.values()),3),
                          "box":box,"method":"中文分字匹配"})
    return lines
