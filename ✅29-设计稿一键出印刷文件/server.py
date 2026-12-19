#!/usr/bin/env python3
"""SAIG #29 · local print-preflight demo, Python standard library only."""
import argparse
import csv
import io
import http.client
import json
import math
import os
import re
import secrets
import struct
import threading
import urllib.error
import urllib.request
import zipfile
import zlib
from collections import OrderedDict
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

import local_model

ROOT = Path(__file__).resolve().parent
PT = 72 / 25.4
MIN_PPI = 300
MATERIALS = {
    "300 g/m² 铜版纸": "300 gsm coated paper",
    "250 g/m² 哑粉纸": "250 gsm matte paper",
    "200 g/m² 铜版纸": "200 gsm coated paper",
    "350 g/m² 白卡纸": "350 gsm white cardstock",
    "不干胶": "self-adhesive label",
}
# Original demonstration specifications, without identifiers or artwork.
SPECS = (
    ("横卡，宽9厘米、高54毫米，四边各出血3毫米，300 g/m² 铜版纸", 90, 54, 12, (28, 67, 77)),
    ("横页，宽120 mm、高8 cm，出血3 mm，250 g/m² 哑粉纸", 120, 80, 12, (228, 206, 171)),
    ("横版，宽14.8 cm、高105 mm，四边各出血0.3 cm，200 g/m² 铜版纸", 148, 105, 12, (59, 78, 130)),
    ("横贴，宽100毫米、高7厘米，出血2毫米，不干胶", 100, 70, 12, (219, 122, 85)),
    ("竖卡，宽5厘米、高100毫米，出血3毫米，350 g/m² 白卡纸", 50, 100, 12, (80, 101, 72)),
    ("竖页，宽80 mm、高12 cm，出血4 mm，250 g/m² 哑粉纸", 80, 120, 12, (233, 222, 193)),
    ("竖贴，宽7厘米、高0.14米，出血2毫米，不干胶", 70, 140, 12, (115, 58, 84)),
    ("竖版，宽4英寸、高6英寸，出血3 mm，200 g/m² 铜版纸", 101.6, 152.4, 12.5, (40, 63, 102)),
    ("方卡，宽80毫米、高8厘米，出血0.3 cm，350 g/m² 白卡纸", 80, 80, 12, (222, 175, 73)),
    ("方页，宽0.1米、高100 mm，出血3毫米，300 g/m² 铜版纸", 100, 100, 12, (34, 107, 98)),
)
CASES = {
    "one": (0,),
    "ten": tuple(range(10)),
    "missing": (0,),
    "low": (0,),
    **{f"item-{i+1}":(i,) for i in range(len(SPECS))},
}
MISSING_SPEC = "横卡，宽9厘米、高54毫米，留一点出血，300 g/m² 铜版纸"


def case_specs(case):
    if case not in CASES:
        raise ValueError("未知演示样例")
    return [MISSING_SPEC if case == "missing" else SPECS[i][0] for i in CASES[case]]


UNIT = {"毫米": 1, "mm": 1, "厘米": 10, "cm": 10, "米": 1000, "m": 1000,
        "英寸": 25.4, "in": 25.4}


def measure(text, label):
    pattern = label + r"\s*(\d+(?:\.\d+)?)\s*(毫米|厘米|英寸|mm|cm|in|米|m)"
    match = re.search(pattern, text)
    return round(float(match[1]) * UNIT[match[2]], 4) if match else None


def local_extract(case):
    """Known sample grammar; missing values remain missing."""
    return [
        {"line": line, "width_mm": measure(spec, "宽"), "height_mm": measure(spec, "高"),
         "bleed_mm": measure(spec, "出血"), "material": next((m for m in MATERIALS if m in spec), None)}
        for line, spec in enumerate(case_specs(case), 1)
    ]


def validated_cloud_rows(result, expected):
    if not isinstance(result, list) or len(result) != len(expected):
        raise ValueError("云端行数不符，请人工复核")
    for actual, truth in zip(result, expected):
        if not isinstance(actual, dict) or actual.keys() != truth.keys():
            raise ValueError("云端字段不完整或含额外字段")
        for field, value in truth.items():
            found = actual[field]
            if isinstance(value, (int, float)):
                if type(found) not in (int, float) or not math.isfinite(found) or abs(found - value) > 0.0001:
                    raise ValueError(f"第 {truth['line']} 行 {field} 与本地规则冲突")
            elif found != value:
                raise ValueError(f"第 {truth['line']} 行 {field} 与本地规则冲突")
    # Use the canonical millimetre values after independent validation.
    return expected


class NoCloudRedirects(urllib.request.HTTPRedirectHandler):
    """Never forward a competition credential or even a sample to another origin."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("比赛接口发生跳转，已中止请求")


session_key = None


def cloud_key():
    return session_key or os.environ.get("SAIG29_API_KEY") or os.environ.get("SAIG_API_KEY")


def cloud_extract(case):
    """The only outbound call; receives only hard-coded fictitious specification text."""
    key = cloud_key()
    if not key:
        raise ValueError("服务端未配置 SAIG_API_KEY，请在服务端配置授权后重新启动")
    prompt = ("将每条虚拟规格按顺序转换为 JSON 数组。字段严格为 line, width_mm, "
              "height_mm, bleed_mm, material。line 从1起，数值统一毫米，材质照抄。"
              "不明确项填 null，禁止猜测。仅输出数组。\n")
    # No artwork, local file identity, real order or user-supplied text is accessible here.
    payload = {
        "model": "qwen3.8-flash",
        "messages": [{"role": "user", "content": prompt + json.dumps(case_specs(case), ensure_ascii=False)}],
        "temperature": 0,
    }
    request = urllib.request.Request("https://llm.markyin.com/v1/chat/completions",
                                     data=json.dumps(payload).encode(),
                                     headers={"Authorization": "Bearer " + key,
                                              "Content-Type": "application/json"})
    try:
        with urllib.request.build_opener(NoCloudRedirects()).open(request, timeout=30) as response:
            data = json.loads(response.read(1_000_000))
        content = data["choices"][0]["message"]["content"]
        if not isinstance(content, str) or key in content:
            raise ValueError("云端未返回规格文本")
        content = content.strip()
        content = re.sub(r"^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$", "", content)
        return validated_cloud_rows(json.loads(content), local_extract(case))
    except (OSError, http.client.HTTPException, KeyError, IndexError, TypeError, OverflowError, RecursionError) as exc:
        raise ValueError("云端请求失败，请复核授权和网络后重试") from exc
    except json.JSONDecodeError as exc:
        raise ValueError("云端响应无法解析，请稍后重试") from exc


def item_id(index):
    return f"M029-{index + 1:02d}"


def sample_csv():
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["物料编号", "文件名", "宽", "高", "单位", "出血", "出血单位", "材质"])
    for i, row in enumerate(local_extract("ten")):
        unit = "in" if i == 7 else ("cm" if i in (1, 4, 8) else "mm")
        writer.writerow([item_id(i), item_id(i) + ".png",
                         f"{row['width_mm']/UNIT[unit]:g}", f"{row['height_mm']/UNIT[unit]:g}",
                         unit, f"{row['bleed_mm']:g}", "mm", row["material"]])
    return buf.getvalue().encode("utf-8-sig")


def sample_archive():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as archive:
        archive.writestr("尺寸表.csv", sample_csv())
        for i in range(len(SPECS)):
            archive.writestr(item_id(i) + ".png", png(i))
    return buf.getvalue()


def pixel_size(index, low=False):
    _, width, height, density, _ = SPECS[index]
    factor = density / 2 if low else density
    return round(width * factor), round(height * factor)


def prepare(case, mode, inference=None):
    if mode == "mock":
        rows = local_extract(case)
    elif mode == "local":
        rows, meta = local_model.extract(case_specs(case), allow_missing=case=="missing")
        if rows != local_extract(case):
            raise ValueError("本地模型的规格与预置原文校验冲突，请复核。")
        if inference is not None:
            inference.update(meta)
    elif mode == "cloud":
        rows = cloud_extract(case)
    else:
        raise ValueError("未知解析模式")
    prepared = []
    for index, row in zip(CASES[case], rows):
        wp, hp = pixel_size(index, case == "low")
        errors = []
        if any(row[f] is None for f in ("width_mm", "height_mm", "bleed_mm", "material")):
            errors.append("规格缺项，出血待确认")
        if any(row[f] is not None and row[f] <= 0 for f in ("width_mm", "height_mm", "bleed_mm")):
            errors.append("尺寸或出血必须为正数")
        ppi = round(min(wp * 25.4 / row["width_mm"], hp * 25.4 / row["height_mm"]), 2)
        if ppi < MIN_PPI:
            errors.append(f"有效分辨率 {ppi:.2f} PPI，低于 {MIN_PPI} PPI")
        if abs(wp / hp - row["width_mm"] / row["height_mm"]) > 0.001:
            errors.append("原稿比例与尺寸不符")
        prepared.append({**row, "id": item_id(index), "index": index, "source": case_specs(case)[row["line"] - 1],
                         "px": [wp, hp], "ppi": ppi, "errors": errors,
                         "background": "#%02x%02x%02x" % artwork(index, case == "low")[3],
                         "preview": f"/source/{index}{'-low' if case == 'low' else ''}.png"})
    return prepared


@lru_cache(maxsize=12)
def artwork(index, low=False):
    """Use only our own fixed, filter-zero RGB sample assets, never arbitrary input."""
    w, h = pixel_size(index, low)
    path = ROOT / "示例" / "设计稿" / (item_id(index) + ".png")
    if path.exists():
        if low:
            _, _, original, bg = artwork(index)
            # Taking every other pixel preserves the natural 2:1 scale of the test case.
            stride = 2*w*3
            reduced = bytearray(w*h*3)
            for y in range(h):
                line = original[y*2*stride:y*2*stride + stride]
                for channel in range(3):
                    reduced[y*w*3 + channel:(y+1)*w*3:3] = line[channel::6]
            return w, h, bytes(reduced), bg
        data = path.read_bytes()
        if (struct.unpack(">II", data[16:24]) != (w, h) or data[37:41] != b"IDAT"
                or data[24:29] != bytes([8, 2, 0, 0, 0])):
            raise ValueError("样稿格式有误，请用 make_samples.py 重新生成")
        body = zlib.decompress(data[41:41 + int.from_bytes(data[33:37], "big")])
        stride = 1 + 3*w
        if len(body) != stride*h or any(body[::stride]):
            raise ValueError("样稿编码不符")
        raw = b"".join(body[i+1:i+stride] for i in range(0, len(body), stride))
        return w, h, raw, tuple(raw[:3])
    # A source-only distribution can still exercise the legacy preset API.
    bg = SPECS[index][4]
    pixels = bytearray(bytes(bg) * w * h)
    light = (244, 238, 214)
    accent = [(242, 160, 86), (26, 90, 100), (241, 190, 86), (41, 74, 82),
              (235, 201, 112), (150, 67, 53), (232, 181, 103), (213, 151, 102),
              (54, 76, 92), (239, 180, 97)][index]
    dark = (22, 40, 48)

    def rectangle(x0, y0, x1, y1, color):
        x0, x1 = max(0, int(x0)), min(w, int(x1))
        y0, y1 = max(0, int(y0)), min(h, int(y1))
        span = bytes(color) * (x1 - x0)
        for y in range(y0, y1):
            start = (y * w + x0) * 3
            pixels[start:start + len(span)] = span

    def disk(cx, cy, radius, color):
        cx, cy, radius = int(cx), int(cy), int(radius)
        for y in range(cy - radius, cy + radius + 1):
            half = math.isqrt(radius * radius - (y - cy) ** 2)
            rectangle(cx - half, y, cx + half + 1, y + 1, color)

    # Every mark is inset at least 8% from each edge.
    d = min(w, h)
    if index % 3 == 0:
        rectangle(w * .13, h * .14, w * .87, h * .86, dark)
        disk(w * .50, h * .44, d * .25, accent)
        disk(w * .50, h * .44, d * .12, light)
        rectangle(w * .25, h * .74, w * .75, h * .77, light)
    elif index % 3 == 1:
        rectangle(w * .12, h * .12, w * .88, h * .88, light)
        for i in range(5):
            x = w * (.20 + i * .12)
            rectangle(x, h * (.27 + (i % 2) * .11), x + w * .075, h * .68, accent)
        disk(w * .70, h * .26, d * .09, dark)
    else:
        for i in range(4):
            disk(w * (.25 + (i % 2) * .50), h * (.26 + (i // 2) * .48),
                 d * .13, light if i % 2 else accent)
        rectangle(w * .44, h * .15, w * .56, h * .85, dark)
        rectangle(w * .18, h * .45, w * .82, h * .55, dark)
    return w, h, bytes(pixels), bg


def png(index, low=False):
    w, h, raw, _ = artwork(index, low)
    return encode_png(w, h, raw)


def encode_png(w, h, raw):
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    scanlines = b"".join(b"\0" + raw[y*w*3:(y+1)*w*3] for y in range(h))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(scanlines, 6)) + chunk(b"IEND", b"")


def number(value):
    return f"{value:.5f}".rstrip("0").rstrip(".")


def sequence(values):
    return " ".join(map(number, values))


def pdf_stream(data, extra=""):
    return f"<< /Length {len(data)} {extra} >>\nstream\n".encode() + data + b"\nendstream"


def pdf_literal(text):
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build_pdf(row):
    index = row["index"]
    w, h, raw, bg = artwork(index)
    tw, th, bleed = (row[f] * PT for f in ("width_mm", "height_mm", "bleed_mm"))
    margin = 12 * PT
    bx, by = margin, margin
    x, y = bx + bleed, by + bleed
    bx1, by1 = x + tw + bleed, y + th + bleed
    pw, ph = bx1 + margin, by1 + margin
    trim = (x, y, x + tw, y + th)
    bleed_box = (bx, by, bx1, by1)
    media = (0, 0, pw, ph)
    commands = [
        f"{sequence(v / 255 for v in bg)} rg",
        f"{sequence((bx, by, tw + 2 * bleed, th + 2 * bleed))} re f",
        f"q {sequence((tw, 0, 0, th, x, y))} cm /Art Do Q",
        "0 G 0.45 w",
    ]
    gap, length = 1.5 * PT, 5 * PT
    for tx in (x, x + tw):
        for yy, end in ((by-gap, by-gap-length), (by1+gap, by1+gap+length)):
            commands.append(f"{sequence((tx, yy))} m {sequence((tx, end))} l S")
    for ty in (y, y + th):
        for xx, end in ((bx-gap, bx-gap-length), (bx1+gap, bx1+gap+length)):
            commands.append(f"{sequence((xx, ty))} m {sequence((end, ty))} l S")
    label = f"{row['id']} | Material: {MATERIALS[row['material']]}"
    commands.append(f"0 g BT /F1 7 Tf {number(bx)} {number(2.7 * PT)} Td ({pdf_literal(label)}) Tj ET")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
        (f"<< /Type /Page /Parent 2 0 R /MediaBox [{sequence(media)}] /CropBox [{sequence(media)}] "
         f"/TrimBox [{sequence(trim)}] /BleedBox [{sequence(bleed_box)}] "
         "/Resources << /XObject << /Art 5 0 R >> /Font << /F1 6 0 R >> >> /Contents 4 0 R >>").encode(),
        pdf_stream("\n".join(commands).encode()),
        pdf_stream(zlib.compress(raw, 6), f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode"),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    output = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = [0]
    for i, obj in enumerate(objects, 1):
        offsets.append(len(output))
        output.extend(f"{i} 0 obj\n".encode() + obj + b"\nendobj\n")
    start = len(output)
    output.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode())
    for offset in offsets[1:]:
        output.extend(f"{offset:010d} 00000 n \n".encode())
    output.extend(f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n".encode())
    return bytes(output)


def readback(pdf, row):
    """Read actual generated PDF objects, image data, placement, marks and labels."""
    header = pdf.split(b"4 0 obj\n", 1)[0].decode("latin1")
    def box(name):
        return [float(x) for x in re.search(r"/" + name + r" \[([^]]+)\]", header)[1].split()]
    trim, bleed = box("TrimBox"), box("BleedBox")
    mm = lambda n: round(n / PT, 4)
    size = [mm(trim[2] - trim[0]), mm(trim[3] - trim[1])]
    bleeds = [mm(trim[0] - bleed[0]), mm(trim[1] - bleed[1]),
              mm(bleed[2] - trim[2]), mm(bleed[3] - trim[3])]
    content = pdf.split(b"4 0 obj\n", 1)[1].split(b"stream\n", 1)[1].split(b"\nendstream", 1)[0].decode()
    image_object = pdf.split(b"5 0 obj\n", 1)[1].split(b"stream\n", 1)
    image_header = image_object[0].decode()
    wp, hp = (int(re.search(r"/" + key + r" (\d+)", image_header)[1]) for key in ("Width", "Height"))
    length = int(re.search(r"/Length (\d+)", image_header)[1])
    raw = zlib.decompress(image_object[1][:length])
    a, _, _, d, x, y = map(float, re.search(r"q ([\d. ]+) cm /Art Do Q", content)[1].split())
    ppi = round(min(wp * 72 / a, hp * 72 / d), 2)
    fill_rgb = tuple(round(float(v) * 255) for v in content.splitlines()[0].split()[:3])
    edge = bytes(fill_rgb)
    edges_ok = (len(raw) == wp * hp * 3 and raw[:wp*3] == edge * wp and raw[-wp*3:] == edge * wp
                and all(raw[i*wp*3:i*wp*3+3] == edge and raw[(i+1)*wp*3-3:(i+1)*wp*3] == edge for i in range(hp)))
    fill = [float(v) for v in content.splitlines()[1].split()[:4]]
    fill_ok = all(abs(a - b) < .001 for a, b in zip(fill, [bleed[0], bleed[1], bleed[2]-bleed[0], bleed[3]-bleed[1]]))
    marks = [list(map(float, m)) for m in re.findall(r"([\d.]+) ([\d.]+) m ([\d.]+) ([\d.]+) l S", content)]
    vertical = [m for m in marks if m[0] == m[2] and any(abs(m[0]-t)<.001 for t in trim[::2])
                and (max(m[1], m[3]) < bleed[1] or min(m[1], m[3]) > bleed[3])]
    horizontal = [m for m in marks if m[1] == m[3] and any(abs(m[1]-t)<.001 for t in trim[1::2])
                  and (max(m[0], m[2]) < bleed[0] or min(m[0], m[2]) > bleed[2])]
    label_ok = f"({row['id']} | Material: {MATERIALS[row['material']]}) Tj" in content
    passed = (abs(size[0]-row["width_mm"]) <= .1 and abs(size[1]-row["height_mm"]) <= .1
              and all(abs(v-row["bleed_mm"]) <= .1 for v in bleeds) and edges_ok and fill_ok
              and len(vertical) == len(horizontal) == 4 and label_ok and ppi >= MIN_PPI
              and all(abs(v-t)<.001 for v,t in zip([x,y,x+a,y+d],trim)))
    return {"id": row["id"], "trim": size, "bleed": bleeds, "ppi": ppi, "marks": len(vertical)+len(horizontal),
            "material": row["material"], "label_ok": label_ok, "edges_ok": edges_ok and fill_ok, "passed": passed}


BATCHES = OrderedDict()
LOCK = threading.Lock()


def export(case, rows):
    expected = prepare(case, "mock")
    if rows != expected:
        raise ValueError("规格与本地规则不一致，请重新整理")
    blockers = [f"{r['id']}：{'；'.join(r['errors'])}" for r in expected if r["errors"]]
    if blockers:
        raise ValueError("制版已拦截。" + "；".join(blockers))
    files, records = {}, []
    for row in expected:
        pdf = build_pdf(row)
        result = readback(pdf, row)
        if not result["passed"]:
            raise ValueError(f"{row['id']} PDF 回读失败，已停止交付")
        files[row["id"] + ".pdf"] = pdf
        records.append(result)
    report = io.StringIO()
    writer = csv.writer(report)
    writer.writerow(["物料编号", "裁切宽mm", "裁切高mm", "左出血mm", "下出血mm", "右出血mm", "上出血mm",
                     "有效PPI", "裁切线数", "材质", "标注", "出血铺满", "结果"])
    for r in records:
        writer.writerow([r["id"], *r["trim"], *r["bleed"], r["ppi"], r["marks"], r["material"],
                         r["label_ok"], r["edges_ok"], "PASS" if r["passed"] else "FAIL"])
    files["preflight.csv"] = report.getvalue().encode("utf-8-sig")
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in files.items():
            z.writestr(name, data)
    files["SAIG29-print.zip"] = archive.getvalue()
    token = secrets.token_urlsafe(16)
    with LOCK:
        BATCHES[token] = files
        while len(BATCHES) > 12:
            BATCHES.popitem(last=False)
    for result in records:
        result["pdf"] = f"/download/{token}/{result['id']}.pdf"
    return {"records": records, "zip": f"/download/{token}/SAIG29-print.zip",
            "csv": f"/download/{token}/preflight.csv"}


HOSTED = "SAIG_TENANT" in os.environ


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def send_data(self, data, content_type, status=200, filename=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        self.wfile.write(data)

    def json_response(self, data, status=200):
        self.send_data(json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8", status)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/":
            page = (ROOT / "index.html").read_bytes()
            if HOSTED:
                page = page.replace(b"<html ", b"<html data-hosted ")
            self.send_data(page, "text/html; charset=utf-8")
        elif path in ("/af-crayon-hand.woff2", "/af-frame.svg", "/af-rule.svg"):
            self.send_data((ROOT / path[1:]).read_bytes(), "font/woff2" if path.endswith(".woff2") else "image/svg+xml")
        elif path in ("/app.js", "/style.css", "/inputs.js", "/press.js", "/appearance.js", "/appearance.css"):
            self.send_data((ROOT / path[1:]).read_bytes(), "application/javascript" if path.endswith(".js") else "text/css")
        elif path == "/samples.csv":
            self.send_data(sample_csv(), "text/csv; charset=utf-8", filename="SAIG29-sizes.csv")
        elif path == "/samples.zip":
            self.send_data(sample_archive(), "application/zip", filename="SAIG29-samples.zip")
        elif re.fullmatch(r"/source/[0-9](-low)?\.png", path):
            self.send_data(png(int(path[8]), "-low" in path), "image/png")
        elif path.startswith("/download/"):
            parts = path.split("/")
            if len(parts) != 4:
                self.send_error(404)
                return
            _, _, token, name = parts
            with LOCK:
                data = BATCHES.get(token, {}).get(name)
            if data is None:
                self.send_error(404)
                return
            mime = "application/pdf" if name.endswith(".pdf") else ("application/zip" if name.endswith(".zip") else "text/csv; charset=utf-8")
            if name.endswith(".pdf"):
                self.send_data(data, mime)
            else:
                self.send_data(data, mime, filename=name)
        elif path == "/api/samples":
            self.json_response({case: case_specs(case) for case in CASES})
        else:
            self.send_error(404)

    def do_POST(self):
        if HOSTED and urlsplit(self.path).path != "/api/parse":
            return self.json_response({"error":"托管版仅支持固定虚构规格解析与浏览器结构化制版"},405)
        try:
            port = self.server.server_port
            origin = self.headers.get("Origin")
            if origin and origin not in (f"http://127.0.0.1:{port}", f"http://localhost:{port}"):
                raise ValueError("仅允许本机网页发起请求")
            if self.headers.get_content_type() != "application/json":
                raise ValueError("请求须使用 JSON")
            length = int(self.headers.get("Content-Length", "0"))
            if length < 1 or length > 65536:
                raise ValueError("请求大小不符")
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise ValueError("请求格式不符")
            path = urlsplit(self.path).path
            if path == "/api/parse" and set(body) in ({"case"}, {"case", "mode"}) and body["case"] in CASES:
                mode = body.get("mode", "cloud" if cloud_key() else "local")
                if mode not in ("local", "cloud"):
                    raise ValueError("仅支持真实模型解析固定虚构规格")
                if mode == "cloud" and (origin != "http://" + self.headers["Host"]
                        or self.headers["Host"] not in (f"127.0.0.1:{port}", f"localhost:{port}")):
                    raise ValueError("请在本机网页解析固定虚构规格")
                meta = {}
                response = {"rows": prepare(body["case"], mode, meta), "mode": mode,
                            "model": "qwen3.8-flash" if mode == "cloud" else local_model.MODEL}
                if meta:
                    response["inference"] = meta
            elif path == "/api/local-spec" and set(body) == {"text"}:
                rows, meta = local_model.extract([body["text"]])
                response = {"row": rows[0], "inference": meta, "mode": "local"}
            elif path == "/api/export" and set(body) == {"case", "rows"} and body["case"] in CASES:
                response = export(body["case"], body["rows"])
            else:
                raise ValueError("请求字段不符")
            self.json_response(response)
        except (ValueError, TypeError, KeyError) as exc:
            self.json_response({"error": str(exc)}, 400)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8729)
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"SAIG #29  http://127.0.0.1:{server.server_port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
