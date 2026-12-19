"""Original procedural mannequin illustrations for local visual QA."""

from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from train_actions import fall_sample, pair_sample


def stage():
    canvas = Image.new("RGB", (720, 480), (215, 212, 201))
    d = ImageDraw.Draw(canvas)
    d.rectangle((0, 0, 720, 248), fill=(199, 200, 191))
    for x in range(0, 720, 120):
        d.rectangle((x + 8, 30, x + 104, 236), fill=(157, 167, 164), outline=(122, 131, 129), width=3)
        d.line((x + 14, 233, x + 97, 33), fill=(216, 222, 213), width=3)
    for y in (248, 300, 372, 470):
        d.line((0, y, 720, y), fill=(180, 176, 165), width=2)
    d.rectangle((0, 238, 720, 250), fill=(153, 152, 140))
    return canvas


def human(canvas, p, shirt=(79, 108, 122), cover=False, parcel=False):
    pts = lambda indexes: [tuple(p[j]) for j in indexes]
    d = ImageDraw.Draw(canvas)
    scale = np.linalg.norm(p[5:7].mean(0) - p[11:13].mean(0))
    skin = (199, 146, 112)
    pants = (51, 59, 70)
    shoe = (30, 34, 39)

    def limb(indices, color, width):
        q = pts(indices)
        d.line(q, fill=color, width=max(2, int(width * scale)), joint="curve")
        for x, y in q:
            r = width * scale / 2
            d.ellipse((x - r, y - r, x + r, y + r), fill=color)

    for s, k, a in ((11, 13, 15), (12, 14, 16)):
        limb([s, k, a], pants, 0.25)
        x, y = p[a]
        d.ellipse((x - 0.15 * scale, y - 0.09 * scale, x + 0.21 * scale, y + 0.11 * scale), fill=shoe)
    for s, e, w in ((5, 7, 9), (6, 8, 10)):
        limb([s, e, w], skin, 0.15)
        limb([s, e], shirt, 0.20)
    d.polygon(pts((5, 6, 12, 11)), fill=shirt)
    p1, p2, p3, p4 = p[[5, 6, 11, 12]]
    d.line((tuple(p1), tuple(p2)), fill=shirt, width=max(3, int(scale * 0.25)))
    neck = (p1 + p2) / 2
    head = p[0]
    d.line((tuple(neck), tuple(head)), fill=skin, width=max(3, int(scale * 0.21)))
    hx, hy = head
    r = scale * 0.29
    d.ellipse((hx - r, hy - r * 1.12, hx + r, hy + r * 1.14), fill=skin, outline=(119, 85, 60), width=2)
    if cover:
        d.ellipse(
            (hx - r * 1.28, hy - r * 1.3, hx + r * 1.28, hy + r * 1.38),
            fill=(47, 54, 57),
            outline=(25, 27, 29),
            width=2,
        )
        d.rounded_rectangle(
            (hx - r * 0.92, hy - r * 0.60, hx + r * 0.92, hy + r * 0.10),
            radius=max(2, int(r * 0.3)),
            fill=(76, 112, 133),
            outline=(167, 184, 193),
            width=2,
        )
    else:
        d.arc(
            (hx - r, hy - r * 1.08, hx + r, hy + r * 0.55),
            180,
            360,
            fill=(62, 45, 35),
            width=max(2, int(r * 0.32)),
        )
    if parcel:
        cx, cy = (p[11] + p[12]) / 2
        w = scale * 1.7
        h = scale * 1.25
        d.rectangle(
            (cx - w / 2, cy - h * 0.65, cx + w / 2, cy + h * 0.35),
            fill=(199, 154, 89),
            outline=(100, 69, 40),
            width=3,
        )
        d.polygon(
            [
                (cx - w / 2, cy - h * 0.65),
                (cx + w / 2, cy - h * 0.65),
                (cx + w / 2 + 22, cy - h * 0.65 - 16),
                (cx - w / 2 + 22, cy - h * 0.65 - 16),
            ],
            fill=(223, 185, 121),
            outline=(100, 69, 40),
        )
        d.rectangle((cx - w * 0.065, cy - h * 0.65, cx + w * 0.065, cy + h * 0.35), fill=(232, 201, 148))
    return canvas


def fit(people, margin=35):
    coords = np.vstack(people)
    lo = coords.min(0)
    hi = coords.max(0)
    sz = hi - lo
    factor = min((720 - 2 * margin) / max(sz[0], 0.1), (480 - 2 * margin) / max(sz[1], 0.1)) * 0.85
    center = (lo + hi) / 2
    return [(p - center) * factor + [360, 250] for p in people]


def make_action(kind, seed):
    rng = np.random.default_rng(seed)
    canvas = stage()
    if kind in ("fall", "crouch", "sit", "tie", "stand"):
        p = fit([fall_sample(kind, rng, 1.0)])[0]
        human(canvas, p)
    else:
        a, b = fit(pair_sample(kind, rng, 1.0))
        human(canvas, a)
        human(canvas, b, (142, 93, 70))
    return canvas


def make_cover(kind, seed):
    rng = np.random.default_rng(seed)
    p = fit([fall_sample("stand", rng, 1.0)])[0]
    canvas = stage()
    return human(canvas, p, cover=kind == "full face cover", parcel=kind == "oversized parcel")


