"""Shared score rules and digest, with no model or network dependencies."""

import hashlib
import json
import re

LEGACY_MODEL = "gpt-4.1-mini-2025-04-14"
MODEL = "gpt-6.3-astra"
EFFORT = "medium"


def model_matches(value):
    """Allow only the requested model or its dated snapshot."""
    return isinstance(value, str) and bool(
        re.fullmatch(re.escape(MODEL) + r"(?:-\d{4}-\d{2}-\d{2})?", value)
    )


def digest(items):
    return hashlib.sha256(json.dumps(items, sort_keys=True).encode()).hexdigest()


ALLOWED = "abd43563d5cfc1ab42db03a89de975fb163a8196c0eef9084d620805a354b2ce"


def score(task, case, pred):
    truth = case["expected"]
    if not isinstance(pred, list) or not all(type(i) is int for i in pred):
        raise ValueError("返回类型错误")
    if task == "09":
        blocks = [pred[i : i + 5] for i in range(0, len(pred), 5)]
        if (
            len(pred) != 50
            or any(len(set(b)) != 5 for b in blocks)
            or not all(1 <= x <= 16 for x in pred)
        ):
            raise ValueError("候选不合规")
        return sum(t in b for b, t in zip(blocks, truth, strict=True)), 10, "前五命中"
    if task == "07":
        if len(pred) != 4 or any((x - 1) // 4 != i for i, x in enumerate(pred)):
            raise ValueError("候选点位或顺序不合规")
        return sum(a == b for a, b in zip(pred, truth, strict=True)), 4, "点位命中"
    if len(pred) != len(truth):
        raise ValueError("结果维度不符")
    if any(i < 0 or i > (100 if task in ("01", "02") else 1) for i in pred):
        raise ValueError("数值越界")
    if task == "02":
        return (
            sum(pred[i : i + 3] == truth[i : i + 3] for i in range(0, len(pred), 3)),
            len(truth) // 3,
            "三类计数全对",
        )
    return (
        sum(a == b for a, b in zip(pred, truth)),
        len(truth),
        "计数完全相同" if task == "01" else "提示状态一致",
    )


def details(task, case, pred):
    y = case["expected"]
    if task in ("03", "04", "05", "06", "08"):
        tp = sum(a == b == 1 for a, b in zip(y, pred))
        fp = sum(a == 0 and b == 1 for a, b in zip(y, pred))
        return dict(
            tp=tp,
            fp=fp,
            fn=sum(y) - tp,
            tn=y.count(0) - fp,
            recall=tp / sum(y),
            false_positive_rate=fp / y.count(0),
        )
    if task in ("01", "02"):
        return dict(total_absolute=sum(abs(a - b) for a, b in zip(y, pred)), reference=sum(y))
    if task == "09":
        return dict(top1=sum(a == b for a, b in zip(y, pred[::5])))
    return dict(groups=len(y))
