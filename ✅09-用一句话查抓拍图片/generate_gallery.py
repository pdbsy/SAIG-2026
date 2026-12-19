"""Deterministic, original object-only illustration dataset; no people or cameras."""

from __future__ import annotations

from datetime import datetime, timedelta
from pathlib import Path
import json
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent
GALLERY = ROOT / "gallery"

# Distinct mock physical objects; repeated object categories are hard negatives.
OBJECTS = [
    ("redcase", "suitcase", (196, 46, 41), "红色硬壳拉杆行李箱", "红色带拉杆和滚轮的旅行箱"),
    ("bluecase", "suitcase", (34, 88, 178), "蓝色硬壳拉杆行李箱", "一个蓝色带把手的旅行箱"),
    ("blackpack", "backpack", (43, 46, 51), "黑色双肩背包", "深黑色有前袋的书包"),
    ("greenpack", "backpack", (52, 133, 77), "绿色双肩背包", "绿色弧形双肩书包"),
    ("yellowhelmet", "helmet", (243, 182, 18), "黄色骑行头盔", "黄色带下颚带的安全盔"),
    ("whitehelmet", "helmet", (229, 227, 214), "白色骑行头盔", "浅白色带透气孔的头盔"),
    ("redumbrella", "umbrella", (198, 35, 58), "红色长柄雨伞", "打开的红色雨伞和弯钩手柄"),
    ("purpleumbrella", "umbrella", (122, 67, 156), "紫色长柄雨伞", "一把撑开的紫色伞"),
    ("thermos", "bottle", (35, 152, 164), "青色保温水杯", "带黑色杯盖的蓝绿色保温瓶"),
    ("guitar", "guitar", (178, 103, 48), "棕色木吉他", "木质棕色六弦吉他"),
    ("camera", "camera", (54, 57, 59), "黑色相机", "黑色带圆形镜头的照相机"),
    ("laptop", "laptop", (154, 164, 180), "银色笔记本电脑", "打开的银灰色手提电脑"),
    ("skate", "skate", (238, 115, 28), "橙色滑板", "有四个轮子的橙色滑板"),
    ("shoe", "shoe", (226, 216, 199), "白色运动鞋", "一只浅色带鞋带的跑鞋"),
    ("teapot", "teapot", (32, 113, 166), "蓝色茶壶", "带弯嘴和大把手的蓝色壶"),
    ("ball", "ball", (215, 106, 44), "橙色篮球", "有黑色纹路的橙色球"),
]


def tint(color, amount):
    return tuple(max(0, min(255, round(c + amount))) for c in color)


def curved(draw, box, color, radius=18, edge=45):
    """Layered light and shadow on a rounded body."""
    x1, y1, x2, y2 = box
    draw.rounded_rectangle(box, radius, fill=tint(color, -edge), outline=tint(color, -80), width=3)
    for i in range(1, 13):
        draw.rounded_rectangle(
            (x1 + i, y1 + i, x2 - i, y2 - i), max(3, radius - i), fill=tint(color, 22 - i * 1.1)
        )
    draw.arc((x1 + 8, y1 + 8, x2 - 8, y2 - 8), 192, 268, fill=tint(color, 65), width=3)


def object_icon(index, rng):
    key, kind, color, _, _ = OBJECTS[index]
    color = tint(color, rng.randint(-8, 8))
    dark = (40, 42, 43)
    metal = (153, 163, 168)
    neutral = (237, 233, 222)
    canvas = Image.new("RGBA", (280, 280))
    d = ImageDraw.Draw(canvas)
    line = d.line
    ellipse = d.ellipse
    polygon = d.polygon
    box = d.rounded_rectangle
    if kind == "suitcase":
        line([(113, 104), (113, 28), (166, 28), (166, 104)], fill=metal, width=7)
        box((102, 20, 178, 36), 7, fill=dark)
        for x in (77, 188):
            ellipse((x, 233, x + 18, 254), fill=dark, outline=metal, width=2)
        curved(d, (66, 87, 213, 244), color, 16)
        for y in (103, 125, 147, 169, 191, 213):
            box((79, y, 200, y + 9), 4, fill=tint(color, -34))
            line([(83, y + 1), (197, y + 1)], fill=tint(color, 30), width=2)
        box((118, 80, 165, 94), 5, fill=dark)
        box((204, 137, 216, 183), 5, fill=dark)
        box((92, 221, 125, 235), 4, fill=neutral)
    elif kind == "backpack":
        for x in (60, 188):
            box((x, 92, x + 30, 220), 14, fill=tint(color, -40))
        d.arc((111, 30, 169, 76), 180, 360, fill=dark, width=9)
        curved(d, (67, 53, 211, 242), color, 40)
        d.arc((77, 65, 202, 184), 180, 355, fill=tint(color, -48), width=5)
        box((86, 145, 193, 220), 24, fill=tint(color, -16), outline=tint(color, -69), width=3)
        line([(93, 165), (186, 165)], fill=metal, width=2)
        box((152, 158, 160, 174), 2, fill=dark)
        box((113, 112, 167, 134), 4, fill=neutral)
        line([(124, 123), (157, 123)], fill=dark, width=3)
    elif kind == "helmet":
        ellipse((35, 59, 242, 202), fill=tint(color, -42), outline=dark, width=4)
        d.pieslice((35, 32, 242, 219), 180, 360, fill=color, outline=tint(color, -55), width=4)
        for k in range(4):
            x = 67 + 38 * k
            d.ellipse((x, 74 + ((k - 2) ** 2) * 2, x + 16, 112 + ((k - 2) ** 2) * 3), fill=dark)
        line(
            [(56, 153), (86, 202), (115, 254), (152, 254), (186, 198), (210, 153)],
            fill=dark,
            width=7,
            joint="curve",
        )
        line([(112, 252), (151, 252)], fill=metal, width=9)
        d.arc((55, 47, 213, 171), 196, 266, fill=tint(color, 65), width=6)
        d.line([(40, 146), (235, 146)], fill=tint(color, -29), width=9)
        box((186, 136, 250, 153), 5, fill=tint(color, -36))
    elif kind == "umbrella":
        line(
            [(140, 121), (140, 226), (131, 244), (111, 247), (99, 233), (99, 222)],
            fill=dark,
            width=7,
            joint="curve",
        )
        d.pieslice((18, 29, 262, 206), 180, 360, fill=color, outline=tint(color, -55), width=4)
        for k in range(6):
            x = 20 + 48 * k
            d.arc((x - 3, 99, x + 49, 133), 180, 360, fill=tint(color, -40), width=3)
            line([(140, 30), (x, 114)], fill=tint(color, -26), width=2)
        polygon([(134, 32), (139, 19), (145, 32)], fill=dark)
        d.arc((37, 42, 220, 191), 195, 253, fill=tint(color, 59), width=3)
    elif kind == "bottle":
        curved(d, (95, 68, 185, 252), color, 27)
        box((105, 32, 175, 80), 10, fill=dark, outline=metal, width=3)
        box((110, 19, 170, 49), 8, fill=dark)
        for x in range(111, 171, 8):
            line([(x, 38), (x, 74)], fill=(97, 101, 104), width=2)
        box((108, 144, 172, 169), 5, fill=neutral)
        line([(114, 156), (166, 156)], fill=tint(color, -45), width=2)
        line([(109, 83), (109, 134)], fill=tint(color, 47), width=4)
    elif kind == "guitar":
        d.ellipse((73, 133, 206, 262), fill=color, outline=tint(color, -58), width=4)
        d.ellipse((89, 95, 188, 196), fill=color, outline=tint(color, -58), width=3)
        d.ellipse((115, 138, 165, 188), fill=dark, outline=neutral, width=4)
        curved(d, (126, 19, 154, 136), tint(color, -45), 5)
        box((119, 11, 161, 40), 6, fill=tint(color, -20), outline=dark, width=2)
        box((103, 215, 177, 233), 3, fill=dark, outline=neutral, width=2)
        for x in range(133, 149, 3):
            line([(x, 23), (x, 226)], fill=neutral, width=1)
        for y in range(44, 133, 10):
            line([(126, y), (154, y)], fill=metal, width=1)
        for y in (18, 27, 36):
            ellipse((110, y - 3, 121, y + 3), fill=metal)
            ellipse((159, y - 3, 170, y + 3), fill=metal)
    elif kind == "camera":
        curved(d, (29, 90, 252, 214), color, 18)
        polygon([(83, 90), (107, 61), (162, 61), (184, 90)], fill=tint(color, 19), outline=dark)
        box((42, 67, 79, 91), 5, fill=metal, outline=dark, width=2)
        ellipse((85, 77, 210, 202), fill=tint(color, -10), outline=metal, width=4)
        ellipse((97, 89, 198, 190), fill=dark, outline=tint(color, -29), width=7)
        ellipse((113, 105, 182, 174), fill=(39, 80, 95), outline=(125, 158, 171), width=4)
        ellipse((127, 115, 147, 135), fill=(155, 192, 203))
        box((211, 105, 239, 124), 4, fill=neutral)
        box((46, 107, 62, 118), 3, fill=(201, 70, 58))
    elif kind == "laptop":
        box((41, 41, 239, 183), 8, fill=tint(color, -35), outline=dark, width=3)
        box((51, 52, 229, 169), 4, fill=(49, 79, 97))
        polygon(
            [(53, 146), (102, 99), (133, 134), (169, 92), (228, 146), (228, 168), (53, 168)],
            fill=(93, 139, 153),
        )
        polygon([(41, 179), (239, 179), (265, 239), (15, 239)], fill=color, outline=dark)
        box((43, 185, 237, 215), 4, fill=dark)
        for y in range(191, 214, 7):
            for x in range(50, 231, 13):
                box((x, y, x + 10, y + 4), 1, fill=tint(color, -23))
        box((116, 219, 164, 231), 3, fill=tint(color, -22))
        line([(15, 239), (265, 239)], fill=dark, width=5)
    elif kind == "skate":
        for x in (63, 204):
            ellipse((x, 175, x + 29, 207), fill=neutral, outline=dark, width=4)
            ellipse((x + 10, 186, x + 19, 196), fill=metal, outline=dark)
        box((56, 155, 93, 179), 5, fill=dark)
        box((196, 155, 232, 179), 5, fill=dark)
        d.ellipse((18, 87, 62, 153), fill=tint(color, -32), outline=dark, width=3)
        d.ellipse((217, 87, 261, 153), fill=tint(color, -32), outline=dark, width=3)
        curved(d, (20, 103, 260, 158), color, 23)
        line([(39, 113), (241, 113)], fill=neutral, width=4)
        polygon([(100, 118), (131, 110), (122, 130), (171, 139), (148, 147), (144, 131)], fill=dark)
    elif kind == "shoe":
        polygon(
            [
                (48, 86),
                (114, 80),
                (131, 119),
                (155, 143),
                (232, 149),
                (260, 175),
                (254, 203),
                (37, 203),
                (24, 180),
                (34, 123),
            ],
            fill=color,
            outline=dark,
        )
        box((26, 185, 261, 218), 12, fill=(238, 237, 228), outline=(102, 104, 104), width=3)
        line([(34, 208), (250, 208)], fill=dark, width=4)
        d.polygon([(51, 91), (110, 88), (119, 108), (65, 116)], fill=dark)
        for i in range(5):
            x = 105 + i * 10
            y = 114 + i * 7
            line([(x - 10, y + 7), (x + 20, y)], fill=metal, width=4)
        polygon([(63, 151), (88, 143), (111, 176), (102, 185), (90, 177)], fill=(36, 136, 169))
        d.arc((192, 144, 252, 188), 179, 258, fill=tint(color, -40), width=2)
    elif kind == "teapot":
        d.arc((15, 84, 109, 211), 75, 285, fill=tint(color, -42), width=18)
        polygon(
            [(196, 146), (232, 109), (240, 80), (257, 79), (253, 130), (213, 195)],
            fill=color,
            outline=tint(color, -65),
        )
        ellipse((68, 80, 225, 234), fill=tint(color, -28), outline=tint(color, -70), width=3)
        ellipse((74, 79, 218, 222), fill=color, outline=tint(color, -45), width=3)
        ellipse((87, 62, 205, 96), fill=tint(color, 18), outline=tint(color, -38), width=3)
        box((127, 45, 164, 70), 8, fill=tint(color, -32))
        d.arc((85, 92, 211, 211), 195, 269, fill=tint(color, 60), width=5)
        d.arc((88, 94, 209, 213), 20, 113, fill=tint(color, -24), width=4)
    elif kind == "ball":
        ellipse((39, 39, 241, 241), fill=tint(color, -42), outline=dark, width=4)
        ellipse((40, 38, 235, 230), fill=color, outline=tint(color, -22), width=2)
        for rad in range(0, 24):
            x = 47 + rad
            y = 43 + rad
            ellipse((x, y, 207 - rad, 188 - rad), fill=tint(color, rad * 1.3))
        d.arc((40, 40, 239, 240), 0, 360, fill=dark, width=4)
        d.arc((56, 42, 220, 240), 270, 90, fill=dark, width=5)
        d.arc((56, 42, 220, 240), 90, 270, fill=dark, width=5)
        d.arc((39, 57, 240, 222), 0, 180, fill=dark, width=5)
        line([(139, 40), (139, 241)], fill=dark, width=4)
    return canvas


def render(index, seed, camera):
    rng = random.Random(seed)
    icon = object_icon(index, rng)
    side = 360
    bg_options = [(225, 219, 202), (196, 207, 211), (180, 171, 159), (215, 207, 205), (233, 232, 225)]
    bg = bg_options[(camera + rng.randrange(len(bg_options))) % len(bg_options)]
    y, x = np.indices((side, side))
    gen = np.random.default_rng(seed)
    brightness = 12 * (1 - y / side) - 9 * (x / side) + gen.normal(0, 1.5, (side, side))
    arr = np.clip(
        np.asarray(bg, dtype=np.float32)[None, None, :] + brightness[:, :, None], 0, 255
    ).astype(np.uint8)
    frame = Image.fromarray(arr).convert("RGBA")
    d = ImageDraw.Draw(frame)
    horizon = rng.randint(225, 300)
    d.rectangle((0, horizon, side, side), fill=(*tint(bg, -14), 255))
    if camera % 2:
        for x0 in range(-100, 500, 84):
            d.line([(180 + (x0 - 180) * 0.45, horizon), (x0, side)], fill=tint(bg, -29), width=2)
    else:
        for y0 in range(horizon + 11, side, 16):
            d.line([(0, y0), (side, y0)], fill=tint(bg, -20), width=1)
    scale = rng.uniform(0.91, 1.10)
    angle = rng.uniform(-14, 14) + (camera - 2) * 2
    if camera == 0:
        angle = rng.uniform(-10, 10)
        scale = 1.14
    icon = icon.resize(
        (round(280 * scale * rng.uniform(0.84, 1.10)), round(280 * scale)), Image.Resampling.LANCZOS
    )
    icon = icon.rotate(angle, resample=Image.Resampling.BICUBIC, expand=True)
    cx = side // 2 + rng.randint(-21, 21)
    cy = side // 2 + rng.randint(-19, 14)
    shadow = Image.new("RGBA", frame.size)
    sd = ImageDraw.Draw(shadow)
    sd.ellipse((cx - 100, cy + 86, cx + 100, cy + 118), fill=(24, 23, 24, 80))
    frame.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(9)))
    frame.alpha_composite(icon, (cx - icon.width // 2, cy - icon.height // 2))
    image = frame.convert("RGB")
    if camera == 3:
        image = image.filter(ImageFilter.GaussianBlur(0.25))
    return image


