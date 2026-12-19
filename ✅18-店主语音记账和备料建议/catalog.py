"""The files in 00 seed each account. Its active lists live with its ledger."""
import csv
from decimal import Decimal
from pathlib import Path

from ledger import CATALOG_UNITS, EntryError, cents, product_name


def item(name, kind, unit, price):
    name = product_name(name)
    if kind not in ("menu", "stock") or unit not in CATALOG_UNITS:
        raise EntryError("请选择菜单或备货单和常用单位。")
    if type(price) is not int or not 0 < price <= 100_000_000:
        raise EntryError("请填写大于零、至多两位小数的参考单价。")
    return {"product": name, "list": kind, "unit": "千克" if unit == "公斤" else unit,
            "unit_cents": price}


def seeds():
    rows = []
    for kind, filename in (("menu", "menu.csv"), ("stock", "stock.csv")):
        with (Path(__file__).parent / "00" / filename).open(encoding="utf-8-sig", newline="") as f:
            for r in csv.DictReader(f):
                row = item(r["品名"], kind, r["单位"], cents(Decimal(r["参考单价（元）"])))
                rows.append(dict(row, builtin=True))
    return rows


BASE = seeds()


def active_items(saved):
    # Legacy arrays contained additions only. An empty snapshot means the owner removed everything.
    return BASE + saved if isinstance(saved, list) else saved["items"]


def change(items, data):
    product = product_name(data.get("product"))
    kind = data.get("list")
    if data.get("action") == "remove":
        matches = [row for row in items if row["product"] == product and
                   (kind is None or row["list"] == kind)]
        if not matches:
            raise EntryError("这张清单里没有该品项，请刷新后重试。")
        if len(matches) != 1:
            raise EntryError("请选择要从哪张清单移除该品项。")
        return [row for row in items if row is not matches[0]]
    if data.get("action") != "add":
        raise EntryError("请选择添加或移除。")
    if any(row["product"] == product and row["list"] == kind for row in items):
        raise EntryError("这个品名已在这张清单中，请勿重复添加。")
    return items + [item(product, kind, data.get("unit"), data.get("unit_cents"))]


TARGET = {"income": "menu", "expense": "stock"}


def classify(entries, items, choices):
    # Decide the destination from the parsed transaction, never from the client.
    known = {(r["list"], r["product"]) for r in items}
    groups = {}
    for i, entry in enumerate(entries, 1):
        kind, name = TARGET[entry["direction"]], entry["product"]
        pair = (kind, name)
        if pair in known:
            continue
        if pair not in groups:
            groups[pair] = dict(entry, list=kind, index=i, missing=[], unmarked={})
        if entry["unit_cents"] is None:
            groups[pair]["missing"].append(i)
            if "unmarked_amount" in entry:
                groups[pair]["unmarked"][str(i)] = entry["unmarked_amount"]

    # Keep unambiguous single-name requests compatible. A mixed batch needs distinct keys.
    unknown = {}
    for (kind, name), row in groups.items():
        dual = ("menu", name) in groups and ("stock", name) in groups
        key = f"{kind}:{name}" if dual else name
        row["key"] = key
        unknown[key] = row
    if not isinstance(choices, dict) or not set(choices) <= unknown.keys():
        raise EntryError("品项已变化，请重新核对清单。")
    if any(choice not in ("once", unknown[key]["list"]) for key, choice in choices.items()):
        raise EntryError("出售只能加入菜单，进货只能加入备货单。请重新核对。")
    questions = [row for key, row in unknown.items() if key not in choices]
    if questions:
        return questions, []
    for i, row in enumerate(entries, 1):
        if row["unit_cents"] is None or row["total_cents"] is None:
            if "unmarked_amount" in row:
                raise EntryError(f"第 {i} 笔 · {row['product']}金额不明确。请说明是单价还是总价。")
            raise EntryError(f"第 {i} 笔 · {row['product']}缺少金额，请补充单价或总价。")
    additions = [item(row["product"], row["list"], row["unit"], row["unit_cents"])
                 for key, row in unknown.items() if choices[key] != "once"]
    return [], additions
