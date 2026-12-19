"""Locate horizontal text visually; run a bounded second OCR pass per image."""
import subprocess
import cv2
import numpy as np


def candidate_rows(gray):
    """Group neighbouring glyphs of similar height, independent of page layout."""
    height,width = gray.shape
    rows=[]
    for plane in (gray, cv2.bitwise_not(gray)):
        # Positive strokes on either light or dark panels. Drop large solid panels
        # and scene contours before linking glyphs to avoid swallowing their text.
        mask=cv2.adaptiveThreshold(plane,255,cv2.ADAPTIVE_THRESH_GAUSSIAN_C,cv2.THRESH_BINARY,31,-10)
        _, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
        _, _, w,h,area=stats.T
        keep = ((h>=5)&(h<=min(230,height*.5))&(w>=1)&(w<=h*2.3)&(area>7)
                &(area>=w*h*.075)&((area<w*h*.92)|(w<h*.42)))
        keep[0]=False
        glyphs = stats[keep,:4]
        if not len(glyphs) or len(glyphs)>3600:
            continue
        ink=keep[labels].astype("uint8")*255
        # Project horizontal neighbourhoods at different local character sizes.
        for low,high in ((6,19),(14,41),(30,82),(63,165),(130,230)):
            group=glyphs[(glyphs[:,3]>=low)&(glyphs[:,3]<=high)]
            if len(group)<2:
                continue
            neighbours=np.zeros_like(ink)
            spread=round(low*1.12)
            for x,y,gw,gh in group.tolist():
                ymid=y+gh//2
                neighbours[ymid-gh//4:ymid+gh//4+1,max(0,x-spread):x+gw+spread]=255
            rects=cv2.connectedComponentsWithStats(neighbours)[2][1:,:4]
            if len(rects)>400:
                continue
            for rx,ry,rw,rh in rects.tolist():
                if rw < low*2 or rh > high:
                    continue
                cx,cy=group[:,0]+group[:,2]//2,group[:,1]+group[:,3]//2
                members=group[(cx>=rx)&(cx<rx+rw)&(cy>=ry)&(cy<ry+rh)]
                if len(members)<2:
                    continue
                left,top=map(int,members[:,:2].min(axis=0))
                right,bottom=map(int,(members[:,:2]+members[:,2:]).max(axis=0))
                line_height=bottom-top
                if right-left < 1.15*line_height or right-left>70*line_height:
                    continue
                # Include punctuation, lower dots and ascenders. Keep only nearby
                # foreground components, excluding the panel and large artwork.
                pad=max(2,round(.27*line_height))
                x0,y0=max(0,left-pad),max(0,top-pad)
                x1,y1=min(width,right+pad),min(height,bottom+pad)
                tile=ink[y0:y1,x0:x1]
                # Exclude crossing decoration and photographic edges whose brightness
                # differs substantially from the row's dominant ink.
                image_region=plane[y0:y1,x0:x1]
                levels=image_region[tile>0]
                if not levels.size:
                    continue
                median=float(np.median(levels))
                mad=float(np.median(np.abs(levels.astype(np.float32)-median)))
                if mad<14:
                    matching=cv2.inRange(image_region,max(0,median-42),min(255,median+42))
                    # Restore disconnected strokes (e.g. hyphens) close to the row.
                    tile=cv2.bitwise_and(tile,matching)
                    tx,ty,dw,dh=cv2.boundingRect(tile)
                    recovered=cv2.bitwise_and(matching,mask[y0:y1,x0:x1])
                    tile[ty:ty+dh,tx:tx+dw]=recovered[ty:ty+dh,tx:tx+dw]
                x,y,tw,th=cv2.boundingRect(tile)
                if not tw or not th or th>line_height*1.6:
                    continue
                x+=x0
                y+=y0
                density=np.count_nonzero(ink[y:y+th,x:x+tw])/(tw*th)
                if .08 < density < .82:
                    rows.append((len(members),x,y,tw,th,tile[y-y0:y-y0+th,x-x0:x-x0+tw].copy()))
    chosen=[]
    for count,x,y,w,h,mask in sorted(rows,key=lambda r:(r[0],r[3]),reverse=True):
        if len(chosen)>=16:
            break
        if any(overlap((x,y,w,h),box)>.72 for box in chosen):
            continue
        chosen.append((x,y,w,h))
        yield (x/width,y/height,w/width,h/height),mask


def overlap(a,b):
    x,y,w,h=a
    left,top,bw,bh=b
    width=max(0,min(x+w,left+bw)-max(x,left))
    height=max(0,min(y+h,top+bh)-max(y,top))
    return width*height/min(w*h,bw*bh)


def read_regions(regions,language):
    # Normalize both polarities to dark text on white. A single padded sheet
    # keeps local OCR cost bounded even when there are many candidate lines.
    if not regions:
        return []
    tiles=[]
    variants=regions+regions
    for idx,(box,mask) in enumerate(variants):
        # A thinner second pass keeps touching letters legible at other sizes.
        if idx>=len(regions):
            mask=cv2.morphologyEx(mask,cv2.MORPH_OPEN,np.ones((2,2),np.uint8))
        target = 38 if idx<len(regions) else 27
        scale=min(target/mask.shape[0],1450/mask.shape[1])
        crop=cv2.resize(mask,None,fx=scale,fy=scale,
                        interpolation=cv2.INTER_CUBIC if scale>1 else cv2.INTER_AREA)
        tiles.append(255-crop)
    stride=74
    sheet=np.full((stride*len(tiles),max(t.shape[1] for t in tiles)+40),255,dtype=np.uint8)
    for i,tile in enumerate(tiles):
        y=i*stride+(stride-tile.shape[0])//2
        sheet[y:y+tile.shape[0],20:20+tile.shape[1]]=tile
    encoded=cv2.imencode(".png",sheet)[1].tobytes()
    try:
        result=subprocess.run(["tesseract","stdin","stdout","-l",language,"--psm","6","tsv"],
                              input=encoded,capture_output=True,check=True,timeout=5)
    except (OSError,subprocess.SubprocessError):
        return []
    words={}
    for row in result.stdout.decode("utf-8","replace").splitlines()[1:]:
        cells=row.split("\t",11)
        if len(cells)!=12 or cells[0]!="5" or not cells[11].strip():
            continue
        i=(int(cells[7])+int(cells[9])//2)//stride
        if i<len(variants):
            words.setdefault(i,[]).append((cells[11],float(cells[10])/100))
    return [{"text":" ".join(t for t,_ in line),
             "confidence":round(sum(c for _,c in line)/len(line),3),
             "box":variants[i][0],"method":"局部增强 OCR"} for i,line in words.items()]
