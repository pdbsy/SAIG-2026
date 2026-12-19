"""Generate original procedural illustrations, train a head on frozen SigLIP2 embeddings.

Each group has distinct drawing parameters and random seed. Held-out illustrations
are independent of the training groups. This is illustration-domain calibration.
"""

from pathlib import Path
import json
import numpy as np
from PIL import Image, ImageDraw
from object_vision import features, HEAD

CLASSES_06 = ("blade", "umbrella", "selfie stick", "bread", "fan", "background")
CLASSES_08 = ("full face cover", "oversized parcel", "hat", "face mask", "small bag", "background")


def render(kind, rng, group):
    color = tuple(int(x) for x in rng.integers(24, 235, 3))
    background = tuple(int(x) for x in rng.integers(145, 241, 3))
    image = Image.new("RGB", (224, 224), background)
    d = ImageDraw.Draw(image)
    for _ in range(14):
        x, y = rng.integers(0, 224, 2)
        tone = tuple(max(0, min(255, i + int(rng.integers(-24, 25)))) for i in background)
        d.rectangle(
            (int(x), int(y), int(x + rng.integers(4, 34)), int(y + rng.integers(3, 22))), fill=tone
        )
    item = Image.new("RGBA", (180, 180))
    p = ImageDraw.Draw(item)
    dark = tuple(max(0, x - 45) for x in color) + (255,)
    light = tuple(min(255, x + 35) for x in color) + (255,)
    color = color + (255,)
    if kind == "blade":
        p.rounded_rectangle((10, 73, 62, 107), radius=8, fill=dark)
        p.rectangle((55, 66, 65, 114), fill=(70, 70, 73))
        p.polygon(
            [(65, 75), (156, 72), (176, 84), (161, 102), (65, 99)],
            fill=(203, 208, 212),
            outline=(87, 88, 91),
        )
        p.line((66, 79, 157, 79), fill=(248, 248, 248), width=3)
    elif kind == "umbrella":
        p.polygon(
            [
                (18, 94),
                (29, 69),
                (50, 52),
                (90, 39),
                (130, 52),
                (150, 69),
                (162, 94),
                (128, 87),
                (90, 94),
                (53, 87),
            ],
            fill=color,
            outline=dark,
        )
        p.line((90, 94, 90, 163), fill=dark, width=5)
        p.arc((89, 145, 115, 172), 0, 180, fill=dark, width=5)
    elif kind == "selfie stick":
        p.rounded_rectangle((10, 83, 58, 98), 7, fill=dark)
        p.line((57, 90, 147, 90), fill=(127, 131, 134), width=5)
        p.rounded_rectangle((144, 65, 166, 115), 4, fill=(32, 32, 34))
        p.rectangle((148, 70, 162, 101), fill=color)
    elif kind == "bread":
        p.rounded_rectangle((11, 66, 166, 112), 22, fill=(205, 154, 68), outline=(157, 99, 38), width=2)
        for x in range(36, 141, 31):
            p.line((x, 74, x - 9, 93), fill=(246, 208, 131), width=5)
    elif kind == "fan":
        p.pieslice((12, 14, 168, 170), 200, 340, fill=color, outline=dark, width=2)
        for x in [26, 47, 71, 110, 132, 156]:
            p.line((90, 93, x, 53), fill=dark, width=2)
        p.ellipse((84, 87, 96, 99), fill=dark)
    elif kind in ("full face cover", "hat", "face mask"):
        # Fictional mannequin head diagram, no actual likeness or identity.
        p.ellipse((52, 26, 128, 143), fill=(213, 172, 135), outline=(105, 85, 69), width=2)
        if kind == "full face cover":
            p.rounded_rectangle((42, 15, 138, 153), 42, fill=dark, outline=light, width=4)
            p.rounded_rectangle(
                (54, 49, 126, 76), 10, fill=(75, 94, 101), outline=(150, 165, 166), width=1
            )
            p.arc((48, 83, 132, 147), 0, 180, fill=light, width=3)
        else:
            p.ellipse((69, 57, 76, 63), fill=(35, 30, 27))
            p.ellipse((105, 57, 112, 63), fill=(35, 30, 27))
            if kind == "hat":
                p.pieslice((43, 12, 139, 93), 180, 360, fill=color)
                p.ellipse((105, 49, 158, 59), fill=dark)
            else:
                p.rectangle((55, 71, 125, 112), fill=(120, 182, 208), outline=(75, 133, 152))
                p.line((55, 83, 125, 83), fill=(198, 227, 234), width=2)
                p.line((55, 94, 125, 94), fill=(198, 227, 234), width=2)
    elif kind == "oversized parcel":
        p.polygon([(11, 43), (117, 43), (166, 13), (62, 13)], fill=(218, 178, 110), outline=(120, 80, 39))
        p.rectangle((11, 43, 117, 158), fill=(200, 149, 77), outline=(120, 80, 39), width=2)
        p.polygon(
            [(117, 43), (166, 13), (166, 129), (117, 158)], fill=(171, 117, 55), outline=(120, 80, 39)
        )
        p.rectangle((57, 43, 73, 158), fill=(228, 192, 136))
        p.polygon([(57, 43), (73, 43), (122, 13), (106, 13)], fill=(233, 204, 158))
    elif kind == "small bag":
        p.rounded_rectangle((57, 73, 124, 140), 13, fill=color, outline=dark, width=3)
        p.arc((66, 44, 114, 102), 180, 360, fill=dark, width=6)
        p.line((61, 95, 120, 95), fill=light, width=2)
    else:
        p.ellipse((55, 50, 125, 120), fill=color)
        p.rectangle((25, 110, 95, 140), fill=dark)
    item = item.rotate(float(rng.uniform(-40, 40)), Image.Resampling.BICUBIC, expand=False)
    size = int(rng.integers(150, 210))
    item = item.resize((size, size), Image.Resampling.BICUBIC)
    offset = ((224 - size) // 2 + int(rng.integers(-6, 7)), (224 - size) // 2 + int(rng.integers(-6, 7)))
    image.paste(item, offset, item)
    return image


def data(classes, groups, seed, n):
    images, labels = [], []
    for group in range(groups):
        rng = np.random.default_rng(seed + group * 113)
        for label, kind in enumerate(classes):
            for _ in range(n):
                images.append(render(kind, rng, group))
                labels.append(label)
    return features(images), np.array(labels)


def train(classes, name, folder):
    x, y = data(classes, 12, 1873, 2)
    xx, yy = data(classes, 5, 73193, 2)
    weights = np.zeros((x.shape[1], len(classes)))
    bias = np.zeros(len(classes))
    # Frozen features; learned, class-balanced multiclass softmax head.
    target = np.eye(len(classes))[y]
    for _ in range(360):
        logits = x @ weights + bias
        p = np.exp(logits - logits.max(1, keepdims=True))
        p /= p.sum(1, keepdims=True)
        error = (p - target) / len(y)
        weights -= 4 * (x.T @ error + 0.00015 * weights)
        bias -= 4 * error.sum(0)
    HEAD.mkdir(parents=True, exist_ok=True)
    np.savez(HEAD / f"{name}.npz", weight=weights, bias=bias, classes=np.array(classes))
    logits = xx @ weights + bias
    probs = np.exp(logits - logits.max(1, keepdims=True))
    probs /= probs.sum(1, keepdims=True)
    prediction = probs.argmax(1)
    result = {
        "training_groups": 12,
        "training_images": len(y),
        "holdout_groups": 5,
        "holdout_images": len(yy),
        "top1_accuracy": float(np.mean(prediction == yy)),
        "results": {
            kind: {
                "count": int(sum(yy == i)),
                "correct": int(sum((yy == i) & (prediction == i))),
                "mean_true_score": float(probs[yy == i, i].mean()),
            }
            for i, kind in enumerate(classes)
        },
        "scope": "held-out original procedural illustrations; classification only, not photo or detection accuracy",
    }
    (folder / "synthetic-validation.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    )
    print(name, json.dumps(result, ensure_ascii=False), flush=True)


