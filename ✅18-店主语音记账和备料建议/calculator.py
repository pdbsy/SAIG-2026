"""Offline Qwen arithmetic. Input is a bounded set of server-built numeric expressions."""
from decimal import Decimal
import json
import os
from pathlib import Path
import subprocess
import threading
import time

from ledger import EntryError

ROOT = Path(__file__).resolve().parent / ".local-llm"
ENGINE = ROOT / "llama-completion"
WEIGHTS = ROOT / "qwen.gguf"
MODEL = "Qwen2.5-Coder 7B"
BUSY = threading.Lock()
SYSTEM = ('Compute each arithmetic expression exactly. Return only the JSON array of integer '
          'answers in order. ceil rounds up to an integer. Example: ["6 * 125","1400 / 2"] -> [750,700]')


def available():
    try:
        if not (ENGINE.is_file() and os.access(ENGINE, os.X_OK) and WEIGHTS.is_file()):
            return False
        with WEIGHTS.open("rb") as f:
            header = f.read(4096)
        return header.startswith(b"GGUF") and b"Qwen2.5 Coder 7B Instruct" in header
    except OSError:
        return False


def infer(expressions):
    if not available():
        raise EntryError("本机未安装大模型，可使用规则核算。")
    prompt = (f"<|im_start|>system\n{SYSTEM}<|im_end|>\n<|im_start|>user\n"
              f"{json.dumps(expressions)}<|im_end|>\n<|im_start|>assistant\n")
    # GBNF fixes only the shape and length. No answer or account data is supplied.
    grammar = ('root ::= "[" ' + ' "," '.join(['num'] * len(expressions)) +
               ' "]"\nnum ::= "-"? ("0" | [1-9] [0-9]{0,14})')
    args = [str(ENGINE.resolve()), "--offline", "--no-warmup", "--no-conversation",
            "--no-display-prompt", "--no-escape", "--color", "off", "-m", str(WEIGHTS.resolve()),
            "-f", "/dev/stdin", "-c", "1024", "-n", "150", "--temp", "0", "-t", "6",
            "--grammar", grammar]
    if not BUSY.acquire(blocking=False):
        raise EntryError("本机大模型正在计算，请稍后重试。")
    try:
        result = subprocess.run(args, input=prompt.encode(), stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL, timeout=35, check=True,
                                env={"PATH": os.defpath})
        return result.stdout.decode().strip().removesuffix("[end of text]").strip()
    except subprocess.TimeoutExpired:
        raise EntryError("本机大模型计算超时，请稍后重试或使用规则核算。") from None
    except (OSError, subprocess.CalledProcessError, UnicodeError):
        raise EntryError("本机大模型未能完成计算，请检查本地组件或使用规则核算。") from None
    finally:
        BUSY.release()


def checked(expressions, expected):
    start = time.monotonic()
    try:
        values = json.loads(infer(expressions))
    except (json.JSONDecodeError, RecursionError):
        raise EntryError("大模型没有给出完整数值，未采用本次结果。") from None
    if (not isinstance(values, list) or any(type(v) is not int for v in values)
            or values != expected):
        raise EntryError("大模型结果与本机复核不一致，未采用本次结果。请核对输入或使用规则核算。")
    return {"values": values, "model": MODEL, "elapsed_ms": round((time.monotonic() - start)*1000)}


def amounts(entries, fields):
    expressions = []
    for item, field in zip(entries, fields):
        q = item["quantity"]
        if field == "total_cents":
            expressions.append(f"{q} * {item['unit_cents']}")
        else:
            # Divide in yuan, then return integer cents. Shorter operands help the 7B model.
            yuan = Decimal(item["total_cents"]) / 100
            expressions.append(f"{yuan} / {q} * 100")
    result = checked(expressions, [item[key] for item, key in zip(entries, fields)])
    for item, field, value in zip(entries, fields, result.pop("values")):
        item[field] = value
    return dict(result, calculated=fields)


def overview(summary, task, dish):
    if task == "reports":
        periods = [summary[k] for k in ("day", "week", "month")]
        return checked([f"{r['income']} - {r['expense']}" for r in periods], [r["net"] for r in periods])
    if task != "prep" or dish not in ("bowls", "cups"):
        raise EntryError("请选择备料商品或报表。")
    noodles = dish == "bowls"
    r = summary["noodles" if noodles else "prep"]
    if not r["covered"]:
        raise EntryError("近七天没有这项销售，暂不估算。")
    # No intermediate rounding to the displayed two-place average. Denominator is at most 35.
    adjusted = Decimal(r["sold"]) * Decimal(str(r["factor"])) / r["covered"]
    portions = f"ceil({float(round(adjusted, 6))})"
    expressions = [portions, f"{portions} * {150 if noodles else 40}"]
    expected = [r["portions"], r["grams"]]
    if noodles:
        expressions.append(f"{portions} * 25")
        expected.append(r["sauce"])
    return checked(expressions, expected)
