"""Original vector street diagrams, never presented as photographs."""

from functools import lru_cache
from math import sin
from random import Random
from io import BytesIO
from PIL import Image, ImageDraw


@lru_cache(maxsize=100)
def scene(kind, frame=0):
    kind = int(kind)
    r = Random(73)
    im = Image.new("RGB", (1440, 810), "#f1efe7")
    d = ImageDraw.Draw(im)
    ink = "#34383b"

    def line(p, fill=ink, w=3):
        d.line(p, fill, width=w, joint="curve")

    def box(x, y, a, b, c, edge=ink, w=3):
        d.rectangle((x, y, a, b), fill=c, outline=edge, width=w)

    def dot(x, y, a, c, edge=ink, w=3):
        d.ellipse((x - a, y - a, x + a, y + a), fill=c, outline=edge, width=w)

    def poly(points, fill, edge=ink, w=3):
        d.polygon(points, fill)
        if edge:
            line(points + [points[0]], edge, w)

    # Staggered shopfronts with canopies, folding doors and paving seams.
    for j in range(7):
        x = j * 236 - 73
        h = r.randint(63, 102)
        wall = r.choice(["#d8cec0", "#dedbd0", "#c8c6bc"])
        box(x, -10, x + 236, 325, wall)
        box(x + 14, 130, x + 218, 322, "#565d5a")
        for i in range(4):
            xx = x + 17 + i * 50
            box(xx + 4, 146, xx + 48, 314, "#97a19b")
            line([(xx + 7, 235), (xx + 41, 155)], "#c9d1c8", 4)
            line([(xx + 10, 263), (xx + 42, 193)], "#c9d1c8", 2)
        box(x + 20, 12, x + 196, h - 9, "#545b54")
        for i in range(7):
            line([(x + 36 + i * 22, 25), (x + 36 + i * 22, h - 23)], "#c6c9b8", 8)
        roof = r.choice(["#576965", "#806854", "#676969"])
        for i in range(11):
            xx = x + 1 + i * 21
            c = roof if i % 2 == 0 else "#ede9dc"
            poly([(xx, h), (xx + 21, h), (xx + 14, 142), (xx - 7, 142)], c, ink, 2)
            box(xx - 7, 142, xx + 14, 157, c, ink, 2)
        for _ in range(8):
            y = r.randrange(165, 312)
            line([(x + 4, y), (x + 10, y)], "#74685d", 1)
    for y in [326, 344, 371, 402, 441, 498, 572, 680, 804]:
        line([(0, y), (1440, y)], "#afa999", 2)
    for x in range(-1900, 3400, 250):
        line([(720 + (x - 720) * 0.27, 325), (x, 810)], "#c8c2b4", 2)
    for x, y in [(153, 418), (1280, 382)]:
        box(x - 9, y - 296, x + 9, y, "#736e5d")
        for _ in range(34):
            a, b = x + r.randrange(-100, 100), y + r.randrange(-368, -225)
            dot(a, b, r.randrange(32, 70), r.choice(["#adb39b", "#9ca58d", "#bdc0a7"]), "#656e60", 2)
            for _ in range(5):
                u, v = a + r.randrange(-19, 20), b + r.randrange(-19, 20)
                line([(u, v), (u + 8, v - 7)], "#747e70", 2)
        box(x - 46, y - 51, x + 46, y + 4, "#958675")
        box(x - 49, y - 53, x + 49, y - 42, "#cfb9a0")
    for x in (24, 335, 1110, 1415):
        box(x - 5, 286, x + 5, 385, "#737572")
        dot(x, 286, 9, "#4d5552")

    def person(x, y, h, i):
        shirt = ["#a87650", "#465661", "#f4eee2", "#545549", "#8b9388", "#8b695f"][i % 6]
        pants = ["#414243", "#434a50", "#605b4f"][i % 3]
        side = -1 if i % 2 else 1
        stride = sin(i + frame * 0.55) * 0.098
        d.ellipse((x - h * 0.15, y - h * 0.022, x + h * 0.24, y + h * 0.026), "#c0bbad")
        for s in (-1, 1):
            a = x + s * h * (0.054 + stride)
            line(
                [(x + s * h * 0.045, y - h * 0.49), (x + s * h * 0.069, y - h * 0.245), (a, y - 7)],
                pants,
                int(0.088 * h),
            )
            line([(a - 6, y - 6), (a + side * h * 0.074, y - 6)], ink, 12)
            line(
                [
                    (x + h * 0.1 * s, y - h * 0.725),
                    (x + h * 0.149 * s, y - h * 0.56),
                    (x + h * 0.158 * s + stride * h, y - h * 0.397),
                ],
                "#b29075",
                int(0.052 * h),
            )
            line(
                [(x + h * 0.088 * s, y - h * 0.735), (x + h * 0.145 * s, y - h * 0.59)],
                shirt,
                int(0.08 * h),
            )
        poly(
            [
                (x - h * 0.124, y - h * 0.72),
                (x - h * 0.055, y - h * 0.78),
                (x + h * 0.063, y - h * 0.78),
                (x + h * 0.12, y - h * 0.71),
                (x + h * 0.101, y - h * 0.44),
                (x - h * 0.112, y - h * 0.44),
            ],
            shirt,
        )
        line([(x - h * 0.09, y - h * 0.466), (x + h * 0.085, y - h * 0.47)], ink, 2)
        box(x - h * 0.026, y - h * 0.84, x + h * 0.026, y - h * 0.751, "#bd967b", None)
        d.ellipse((x - h * 0.078, y - h * 0.966, x + h * 0.078, y - h * 0.783), "#ba947d", ink, 3)
        d.pieslice((x - h * 0.085, y - h * 0.98, x + h * 0.08, y - h * 0.814), 165, 370, ink)
        if i % 3 == 1:
            box(x - h * 0.089, y - h * 0.693, x + h * 0.087, y - h * 0.48, "#433f3a")
            line([(x - h * 0.058, y - h * 0.625), (x + h * 0.054, y - h * 0.625)], "#a9a091", 3)

    if kind == 2:
        x = 310 + frame * 63
        for xx in (x - 96, x + 96):
            dot(xx, 616, 64, None, ink, 10)
        line(
            [
                (x - 96, 616),
                (x, 616),
                (x - 42, 509),
                (x - 96, 616),
                (x + 61, 502),
                (x + 96, 616),
                (x + 44, 458),
                (x + 72, 452),
            ],
            ink,
            8,
        )
        line([(x - 65, 506), (x - 18, 506)], ink, 10)
    people = [
        (289, 392, 173),
        (810, 423, 195),
        (1182, 456, 215),
        (523, 500, 236),
        (985, 578, 268),
        (691, 704, 340),
        (1275, 761, 363),
        (317, 753, 365),
    ]
    if kind == 5 and frame < 3:
        people = people[:5]
    if kind == 5 and frame >= 3:
        people += [(675, 442, 195), (434, 654, 306), (855, 706, 340)]
    if kind == 2:
        people = people[:4] + people[6:7]
    if kind in (3, 4, 6, 8):
        people = people[:5] + [(644, 719, 353), (787, 721, 350)]
    for i, (x, y, h) in enumerate(sorted(people, key=lambda m: m[1])):
        person(x + int((frame - 3) * (1 if i % 2 else -1) * (4 + i)), y, h, i)
    if kind in (7, 8, 9):
        box(725, 594, 754, 680, None, ink, 6)
        d.rounded_rectangle((685, 650, 810, 782), 14, "#ae5e49", ink, 5)
        for x in [704, 733, 762, 791]:
            line([(x, 667), (x, 766)], "#703f35", 4)
        for x in [705, 785]:
            dot(x, 785, 8, ink)
    out = BytesIO()
    im.resize((960, 540), Image.Resampling.LANCZOS).save(out, "JPEG", quality=90)
    return out.getvalue()
