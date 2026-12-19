"""Optional local overlap-tile inference. Public detector weights remain frozen."""
from task01 import overlap


def windows(image, fraction=.68):
    """Full scene followed by four overlapping crops, in deterministic order."""
    w,h=image.size
    if min(w,h)<128:
        return [(0,0,w,h)]
    cw,ch=round(w*fraction),round(h*fraction)
    return [(0,0,w,h), (0,0,cw,ch), (w-cw,0,w,ch),
            (0,h-ch,cw,h),(w-cw,h-ch,w,h)]


def _inside_tile(box, rect, size):
    """Drop artificial edge fragments before remapping; original borders remain reviewable."""
    x1,y1,x2,y2=box[:4]
    left,top,right,bottom=rect; w,h=size
    # A clipped tile detection often duplicates another crop's full detection.
    return not ((left>0 and x1<.018) or (top>0 and y1<.018) or
                (right<w and x2>.982) or (bottom<h and y2>.982))


def _remap(box, rect, size):
    x1,y1,x2,y2=box[:4]; left,top,right,bottom=rect
    w,h=size; cw,ch=right-left,bottom-top
    return [(left+x1*cw)/w,(top+y1*ch)/h,(left+x2*cw)/w,(top+y2*ch)/h,*box[4:]]


def _same(box, other):
    if box[4]!=other[4]:
        return False
    if overlap(box,other) >= .48:
        return True
    intersection=max(0,min(box[2],other[2])-max(box[0],other[0]))*max(0,min(box[3],other[3])-max(box[1],other[1]))
    area=min((box[2]-box[0])*(box[3]-box[1]),(other[2]-other[0])*(other[3]-other[1]))
    return area>0 and intersection/area>=.86


def multiscale(image, detector):
    candidates=[]
    for rect in windows(image):
        tile=image.crop(rect)
        for box in detector(tile):
            if _inside_tile(box,rect,image.size):
                candidates.append(_remap(box,rect,image.size))
    kept=[]
    for box in sorted(candidates,key=lambda b:-b[5]):
        if not any(_same(box,other) for other in kept):
            kept.append(box)
    return kept


def _adaptive_windows(image, dense):
    if not dense:
        return windows(image)[1:]
    w,h=image.size
    if w>=h:
        columns,rows=3,2; cw,ch=round(.53*w),round(.66*h)
    else:
        columns,rows=2,3; cw,ch=round(.66*w),round(.53*h)
    xs=[round((w-cw)*i/(columns-1)) for i in range(columns)]
    ys=[round((h-ch)*i/(rows-1)) for i in range(rows)]
    return [(x,y,x+cw,y+ch) for y in ys for x in xs]


def adaptive_candidates(image, detector):
    """Scale based on apparent box sizes, retaining all full-frame vehicle detections."""
    from statistics import median
    base=detector(image)
    people=[b for b in base if b[4]=='行人']
    apparent_height=median([b[3]-b[1] for b in people]) if people else 0.
    if min(image.size)<128 or (0<len(people)<6 and apparent_height>.33):
        return base,[],'full'
    dense=len(people)>=6 and apparent_height<.30
    candidates=[]
    for rect in _adaptive_windows(image,dense):
        for box in detector(image.crop(rect)):
            if box[4]=='行人' and _inside_tile(box,rect,image.size):
                candidates.append(_remap(box,rect,image.size))
    return base,candidates,'six-tiles' if dense else 'four-tiles'


def _person_duplicate(a,b):
    if b[4]!='行人': return False
    if overlap(a,b)>=.5: return True
    inter=max(0,min(a[2],b[2])-max(a[0],b[0]))*max(0,min(a[3],b[3])-max(a[1],b[1]))
    area=min((a[2]-a[0])*(a[3]-a[1]),(b[2]-b[0])*(b[3]-b[1]))
    close=abs((a[0]+a[2]-b[0]-b[2])/2)<.28*max(a[2]-a[0],b[2]-b[0]) and abs((a[1]+a[3]-b[1]-b[3])/2)<.28*max(a[3]-a[1],b[3]-b[1])
    return bool(area>0 and inter/area>=.88 and close)


def adaptive_merge(base,candidates,threshold):
    """Keep existing detections. Add only independent, high-confidence tile people."""
    kept=list(base)
    for box in sorted(candidates,key=lambda b:-b[5]):
        if box[5]>=threshold and not any(_person_duplicate(box,existing) for existing in kept):
            kept.append(box)
    return kept


def adaptive_people(image,detector,threshold):
    base,candidates,_=adaptive_candidates(image,detector)
    return adaptive_merge(base,candidates,threshold)
