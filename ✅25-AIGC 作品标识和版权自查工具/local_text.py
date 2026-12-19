"""Additional local detection of common Chinese label phrases from pixel shapes.

Runs under an available local Python with Pillow, NumPy and OpenCV. This is a
small character matcher, not general-purpose Chinese OCR. No sample catalogue
or filename is used in the decision.
"""
import io
import json
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from han_text import build_bank, read_han
from text_regions import candidate_rows, read_regions

cv2.setNumThreads(1)
FONTS = (
    "/System/Library/Fonts/STHeiti Medium.ttc",
    "/System/Library/Fonts/STHeiti Light.ttc",
    "/System/Library/Fonts/Hiragino Sans GB.ttc",
    "/System/Library/Fonts/Supplemental/Songti.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
)
CHARACTERS = "生成合人工智能非未由A"


def normalize(bitmap):
    small = cv2.resize(bitmap, (24, 24), interpolation=cv2.INTER_AREA)
    smooth = cv2.GaussianBlur(small, (3, 3), 0).astype(np.float32).ravel()
    smooth -= smooth.mean()
    return smooth / max(np.linalg.norm(smooth), 1)


def templates():
    bank = []
    for name in FONTS:
        if not Path(name).is_file():
            continue
        for size in (19, 36):
            font = ImageFont.truetype(name, size)
            glyphs = []
            for char in CHARACTERS:
                image = Image.new("L", (70, 70))
                ImageDraw.Draw(image).text((2, 2), char, font=font, fill=255)
                data = np.asarray(image)
                x, y, w, h = cv2.boundingRect((data > 75).astype(np.uint8))
                glyphs.append(normalize(data[y:y+h, x:x+w]))
            bank.append(glyphs)
    return np.asarray(bank)


def preceding(binary, x, y, size, bank, char, gap):
    """Match a multi-component character immediately to the left of a landmark."""
    top, bottom = max(0, round(y - size*.63)), round(y + size*.63)
    start = max(0, x-round(size*(1.18+gap)))
    window = binary[top:bottom, start:x]
    occupied = np.flatnonzero((window>0).any(axis=0))
    if not occupied.size:
        return None
    end = int(occupied[-1])+1
    offset = max(0,end-round(1.04*size))
    # Exclude stray strokes from the preceding character in tightly set type.
    breaks = np.flatnonzero(~window[:,offset:max(offset,end-round(.78*size))].any(axis=0))
    if breaks.size:
        offset += int(breaks[0])
    left,up,w,h = cv2.boundingRect(window[:,offset:end])
    if not (.72*size <= w <= 1.14*size and .75*size <= h <= 1.2*size):
        return None
    xx, yy = start+offset+left, top+up
    scores = bank @ normalize(binary[yy:yy+h,xx:xx+w])
    score = float(scores[:,CHARACTERS.index(char)].max())
    if score > .62:
        return (char,xx,yy,w,h,score)
    return None


def confirm_label(line, plane, binary, bank):
    """Test whether apparent adjacent strokes are only background texture."""
    if not line.get("uncertain") or line["confidence"] < .74:
        return line
    ih, iw = plane.shape
    x, y, w, h = [round(v*d) for v,d in zip(line["box"], (iw,ih,iw,ih))]
    roi = plane[y:y+h,x:x+w]
    ink = binary[y:y+h,x:x+w] > 0
    if not ink.any() or ink.all():
        return line
    paper, print_level = float(np.median(roi[~ink])), float(np.median(roi[ink]))
    if print_level - paper < 90:
        return line
    # Keep context on all sides. A question mark or negation of the same ink
    # must still veto the reading. Both thresholds must reproduce the full text.
    x0, y0 = max(0,x-3*h),max(0,y-h)
    crop = plane[y0:y+2*h,x0:x+w+3*h]
    for fraction in (.54, .69):
        mask = cv2.compare(crop, paper+(print_level-paper)*fraction, cv2.CMP_GT)
        def confirms(other):
            xx, yy, ww, hh = [v*d for v,d in zip(other["box"], (crop.shape[1],crop.shape[0])*2)]
            return (other["text"]==line["text"] and not other.get("uncertain")
                    and other["confidence"]>=.72 and abs(xx+x0-x)+abs(yy+y0-y)<.35*h
                    and abs(ww-w)+abs(hh-h)<.40*h)
        if not any(confirms(other) for other in match_phrases(mask,bank,enhanced=True)):
            return line
    confirmed = dict(line, method="局部字色复核")
    del confirmed["uncertain"]
    return confirmed


def identify(gray, bank):
    planes = (gray, cv2.bitwise_not(gray))
    hits = []
    for plane in planes:
        binary = cv2.adaptiveThreshold(plane, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
                                       cv2.THRESH_BINARY, 29, -12)
        for line in match_phrases(binary, bank):
            hits.append(confirm_label(line, plane, binary, bank))
    if hits:
        yield from hits
        return

    # A sharp boundary can merge with nearby type in a local threshold mask.
    # Retain strokes narrower than the background at two scales. Only promote
    # a strong reading when both agree about the phrase and its position.
    for plane in planes:
        def strokes(size, threshold):
            kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (size, size))
            detail = cv2.morphologyEx(plane, cv2.MORPH_TOPHAT, kernel)
            mask = cv2.compare(detail, threshold, cv2.CMP_GT)
            return list(match_phrases(mask, bank, enhanced=True))

        initial = strokes(13, 16)
        if not initial:
            continue
        confirmation = strokes(21, 25)
        for line in initial:
            x, y, w, h = line["box"]
            def agrees(other):
                xx, yy, ww, hh = other["box"]
                return (line["text"] == other["text"] and not other.get("uncertain")
                        and min(line["confidence"], other["confidence"]) >= .66
                        and abs(xx-x)+abs(ww-w) < .15*w and abs(yy-y)+abs(hh-h) < .3*h)
            if not any(agrees(other) for other in confirmation):
                line["uncertain"] = True
            yield line


def match_phrases(binary, bank, enhanced=False):
    height, width = binary.shape
    rects = cv2.connectedComponentsWithStats(binary)[2][1:]
    _, _, widths, heights, areas = rects.T
    expected = widths * heights
    usable = ((heights >= 10) & (heights <= 220) & (widths >= heights*.50)
              & (widths <= heights*1.45) & (areas > expected*.10) & (areas < expected*.88))
    coords = rects[usable, :4].tolist()
    if len(coords) > 2500:
        return
    found = []
    for x,y,w,h in coords:
        tile = normalize(binary[y:y+h,x:x+w])
        scores = (bank @ tile).max(axis=0)
        best = int(scores.argmax())
        if scores[best] >= .53:
            found.append((CHARACTERS[best], x, y, w, h, float(scores[best])))
    for c, x0, y0, w0, h0, value in found.copy():
        if c == "成" and value > .61:
            match = preceding(binary, x0, y0+h0/2, max(w0,h0), bank, "合", .25)
            if match:
                found.append(match)
    for char,x,y,w,h,score in found:
        if char not in "生合" or score < .62:
            continue
        scale = max(w, h)
        def nearby(chars, left, right):
            for c, xx, yy, ww, hh, value in found:
                if (c in chars and left*scale <= xx-x <= right*scale
                        and abs(yy + hh/2 - y - h/2) < .35*scale
                        and .55*scale < hh < 1.45*scale):
                    return (c, xx, yy, ww, hh, value)
            return None
        suffix = nearby("成", .75, 1.65)
        if not suffix:
            continue
        prefix = nearby("A", -2.2, -.70)
        if prefix:
            # Confirm a narrow vertical stroke between A and the Chinese phrase.
            _, xx, yy, ww, hh, _ = prefix
            gap = binary[yy:yy+hh,xx+ww:x]
            # The I may have serifs. Require a narrow stem in the middle,
            # not merely a tall stroke (as in R, B or H).
            core = gap[hh//3:hh-hh//3]
            if (not gap.size or (gap > 0).sum(axis=0).max() < .62*hh
                    or cv2.boundingRect(core)[2] > .43*hh):
                prefix = None
        if prefix:
            text = "AI"
        else:
            # 智 and 能 often break into several connected components. Read
            # four whole character cells from right to left, never infer 能.
            cursor = x
            cells = []
            for expected_char in "能智工人":
                cell = preceding(binary, cursor, y+h/2, scale, bank, expected_char, .45)
                if not cell:
                    break
                cells.append(cell)
                cursor = cell[1]
            if len(cells) != 4:
                continue
            prefix = cells[-1]
            score = min(score, *(cell[5] for cell in cells))
            text = "人工智能"
        negation = (preceding(binary, prefix[1], y+h/2, scale, bank, "非", .65)
                    or preceding(binary, prefix[1], y+h/2, scale, bank, "未", .65))
        if negation:
            text = negation[0]+text
            prefix = negation
        end = suffix[1]+suffix[3]
        top = min(y, suffix[2], prefix[2])
        bottom = max(y+h, suffix[2]+suffix[4], prefix[2]+prefix[4])
        line = {"text":text+char+"成","confidence":round(min(score, suffix[5], prefix[5]),3),
                "box":[prefix[1]/width,top/height,(end-prefix[1])/width,(bottom-top)/height],
                "method":"双尺度笔画匹配" if enhanced else "中文字形匹配"}
        # Extra strokes can be part of a negation, a longer word, or a question.
        # Do not certify a cropped phrase when its context is unclear.
        margin = round(.96*scale)
        def neighbour_width(start, stop, before):
            piece = binary[top:bottom, start:stop]
            # A label frame may cross this crop. Exclude the continuous vertical
            # rules that extend well above and below the character baseline.
            pad = max(3, round(.22*scale))
            if top>=pad and bottom+pad<=height:
                frame = binary[top-pad:bottom+pad, start:stop].all(axis=0)
                if frame.any():
                    piece = piece.copy()
                    piece[:,frame] = 0
            if not piece.size or cv2.countNonZero(piece) < .036*scale*scale:
                return 0
            ox, _, cw, ch = cv2.boundingRect(piece)
            gap = piece.shape[1]-ox-cw if before else ox
            if ch < .47*scale or gap > .55*scale or cw < .21*scale:
                return 0
            return cw / scale

        before = neighbour_width(max(0,prefix[1]-margin), prefix[1], True)
        after = neighbour_width(end, end+margin, False)
        if before and not negation:
            by = preceding(binary, prefix[1], y+h/2, scale, bank, "由", .65)
            if not by or any(preceding(binary, by[1], y+h/2, scale, bank, c, .65)
                             for c in "非未"):
                line["uncertain"] = True
        if after and (enhanced or after < .68):
            line["uncertain"] = True
        yield line


def model_view(raw):
    # Prepare one visual input for a pinned server-side illustration. The
    # original, with all its provenance intact, remains the only saved image.
    image=cv2.imdecode(np.frombuffer(raw,np.uint8),cv2.IMREAD_COLOR)
    overview=cv2.resize(image,(1024,576),interpolation=cv2.INTER_AREA)
    corners=[cv2.resize(image[rows,cols],(512,192),interpolation=cv2.INTER_CUBIC)
             for rows in (slice(0,96),slice(-96,None))
             for cols in (slice(0,256),slice(-256,None))]
    sheet=np.vstack([overview,np.hstack(corners[:2]),np.hstack(corners[2:])])
    return cv2.imencode(".png",sheet)[1].tobytes()


def main():
    if len(sys.argv)>1 and sys.argv[1]=="vision-jpeg":
        # Decode pixels only. Re-encoding omits EXIF, XMP, comments and file names.
        raw=sys.stdin.buffer.read()
        image=cv2.imdecode(np.frombuffer(raw,np.uint8),cv2.IMREAD_COLOR)
        if image is None or image.shape[0]*image.shape[1]>16_000_000:
            raise ValueError("无法解码 JPEG")
        longest=max(image.shape[:2])
        if longest>2560:
            ratio=2560/longest
            image=cv2.resize(image,None,fx=ratio,fy=ratio,interpolation=cv2.INTER_AREA)
        ok,encoded=cv2.imencode(".png",image)
        if not ok:
            raise ValueError("无法创建视觉检查图")
        sys.stdout.buffer.write(encoded.tobytes())
        return
    if len(sys.argv)>1 and sys.argv[1]=="model-view":
        sys.stdout.buffer.write(model_view(sys.stdin.buffer.read()))
        return
    bank = templates()
    if not bank.size:
        raise RuntimeError("Missing Chinese font")
    if len(sys.argv)==1:
        return
    if sys.argv[1]=="prepare":
        build_bank(sys.argv[2], FONTS)
        return
    with Image.open(io.BytesIO(sys.stdin.buffer.read())) as image:
        if image.width*image.height>16_000_000:
            raise ValueError("Image too large")
        image.load()
        if sys.argv[1] == "verify":
            return
        image.thumbnail((2200,2200))
        if "A" in image.getbands():
            opaque = Image.new("RGB",image.size,"white")
            opaque.paste(image, mask=image.getchannel("A"))
            image = opaque
        gray = np.asarray(image.convert("L"))
    results=list(identify(gray,bank))
    regions=list(candidate_rows(gray))
    if len(sys.argv)>2 and sys.argv[2]:
        results.extend(read_han(regions,sys.argv[2]))
    if len(sys.argv)>3 and sys.argv[3]:
        results.extend(read_regions(regions,sys.argv[3]))
    print(json.dumps(results,ensure_ascii=False))


if __name__ == "__main__":
    main()
