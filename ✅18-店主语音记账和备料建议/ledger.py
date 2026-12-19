"""Fixed point bookkeeping, transaction parsing and simulated daily sales."""
import re
import secrets
import unicodedata
from datetime import date, timedelta
from decimal import Decimal, ROUND_CEILING

from checks import CHECKS

DEMO_DATE = date(2026, 12, 18)
FIRST_DATE = DEMO_DATE - timedelta(days=29)
NUM = r"(?:半|[0-9零〇一二两三四五六七八九十百千万点.]+?)"
WEIGHTS = ("千克", "公斤", "斤", "克", "两", "升", "毫升")
CATALOG_UNITS = WEIGHTS + tuple("杯碗份个只盒瓶包箱桶袋把块盘套根打张罐件条串捆笼颗枚壶扎锅碟盆双")
UNITS = "(?:" + "|".join(CATALOG_UNITS) + ")"
CURRENCY = r"(?:块钱|块|元)"
SALE = r"(?:出售|销售|售出|售卖|卖出去|卖出|卖掉|卖)了?"
BUY = r"(?:进货|进购|购进|购入|采购|补货|买入|买进(?!口)|买回|买|进(?!口))了?"
DIGITS = dict(zip("零一二三四五六七八九", range(10))) | {"〇": 0, "两": 2}
SCALES = {"十": 10, "百": 100, "千": 1000, "万": 10000}


class EntryError(ValueError):
    pass


def number(raw):
    if len(raw) > 16:
        raise EntryError("数字过长，请核对。")
    if raw == "半":
        return Decimal("0.5")
    if re.fullmatch(r"[0-9]+(?:\.[0-9]+)?", raw):
        return Decimal(raw)
    parts = raw.replace(".", "点").split("点")
    if len(parts) > 2 or not parts[0]:
        raise EntryError("数字格式无法识别，请使用阿拉伯数字或常见中文数字。")
    total, digit, last_scale = 0, None, 100000
    explicit_zero = False
    for char in parts[0]:
        if char in DIGITS:
            if digit is not None and digit != 0:
                raise EntryError("中文数字有歧义，请用阿拉伯数字重述。")
            digit = DIGITS[char]
            if digit == 0:
                explicit_zero = True
        elif char in SCALES:
            scale = SCALES[char]
            if scale >= last_scale or (digit is None and (scale != 10 or total)):
                raise EntryError("中文数字有歧义，请用阿拉伯数字重述。")
            total += (1 if digit is None else digit) * scale
            digit, last_scale = None, scale
            explicit_zero = False
        else:
            raise EntryError("数字格式无法识别。")
    if total and last_scale >= 100 and digit and not explicit_zero:
        raise EntryError("中文数字存在省略位数的歧义，请用阿拉伯数字重述。")
    value = Decimal(total + (digit or 0))
    if len(parts) == 2:
        if not parts[1] or any(c not in DIGITS for c in parts[1]):
            raise EntryError("小数格式无法识别。")
        value += Decimal("0." + "".join(str(DIGITS[c]) for c in parts[1]))
    return value


def decimal_text(value):
    return format(value.normalize(), "f")


def cents(value):
    scaled = value * 100
    if not scaled.is_finite() or scaled != scaled.to_integral_value() or scaled <= 0 or scaled > 100_000_000:
        raise EntryError("金额须为正数，精确到分，且不超过100万元。")
    return int(scaled)


def date_value(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise EntryError("请选择有效的营业日。")
    try:
        parsed = date.fromisoformat(value)
    except ValueError:
        raise EntryError("请选择有效的营业日。") from None
    if not date(2000, 1, 1) <= parsed <= date(2100, 12, 31):
        raise EntryError("营业日应在2000年至2100年内。")
    return parsed


def record(day, product, direction, qty, unit, unit_cents, total_cents):
    return {"day": day.isoformat(), "product": product, "direction": direction,
            "quantity": decimal_text(qty), "unit": unit, "unit_cents": unit_cents,
            "total_cents": total_cents}


# Manually authored expected values, independently checked against the parser.
CASE_ROWS = [
    (14, "今天卖了十杯豆浆，每杯五元", "豆浆", "income", "10", "杯", 500, 5000),
    (14, "今天进了黄豆一千克，每千克十元", "黄豆", "expense", "1", "千克", 1000, 1000),
    (15, "豆浆卖了8杯，每杯4.5元", "豆浆", "income", "8", "杯", 450, 3600),
    (15, "进货黄豆半千克，共五元", "黄豆", "expense", "0.5", "千克", 1000, 500),
    (16, "售出豆浆十杯，共五十元", "豆浆", "income", "10", "杯", 500, 5000),
    (16, "买了黄豆1千克，单价10元", "黄豆", "expense", "1", "千克", 1000, 1000),
    (17, "今天豆浆卖出10杯，单价五块钱", "豆浆", "income", "10", "杯", 500, 5000),
    (17, "进了0.5千克黄豆，每千克十块钱", "黄豆", "expense", "0.5", "千克", 1000, 500),
    (18, "今天豆浆卖了十二杯，一杯五块", "豆浆", "income", "12", "杯", 500, 6000),
    (18, "今日进货黄豆一千克，总价十元", "黄豆", "expense", "1", "千克", 1000, 1000),
]
CASES = [{"id": i, "text": row[1], "expected": record(date(2026, 12, row[0]), row[2], row[3],
          Decimal(row[4]), row[5], row[6], row[7])} for i, row in enumerate(CASE_ROWS, 1)]
BOUNDARY_TEXT = "今天进了两斤黄豆，十块钱"


def with_id(entry):
    return dict(entry, id=secrets.token_hex(8))


# One daily aggregate per product. Only the last seven days feed tomorrow's forecast.
BOWLS = (32, 39, 48, 50, 33, 35, 32, 36, 40, 52, 47, 36, 31, 38, 33,
         41, 49, 53, 30, 32, 37, 35, 43, 54, 46, 34, 36, 32, 36, 42)


def sample_book(full=True):
    book = []
    for i, bowls in enumerate(BOWLS):
        day = FIRST_DATE + timedelta(days=i)
        # 150 g fresh noodles and 25 g sauce per bowl. Purchase in 500 g and 100 g steps.
        noodle_packs = (150 * bowls + 499) // 500
        sauce_packs = (25 * bowls + 99) // 100
        if i < 25:
            cups = (9, 11)[i - 23] if i >= 23 else 7 + i % 6
            kilos = Decimal("0.5") if i % 3 == 0 else Decimal("1")
            book.extend([
                with_id(record(day, "黄豆", "expense", kilos, "千克", 1000, int(kilos * 1000))),
                with_id(record(day, "豆浆", "income", Decimal(cups), "杯", 500, cups * 500))
            ])
        elif full:
            book.extend(with_id(c["expected"]) for c in CASES if c["expected"]["day"] == day.isoformat())
        book.extend([
            with_id(record(day, "鱼籽酱", "expense", Decimal(sauce_packs) / 10, "千克", 6000, sauce_packs * 600)),
            with_id(record(day, "鲜面条", "expense", Decimal(noodle_packs) / 2, "千克", 800, noodle_packs * 400)),
            with_id(record(day, "鱼籽炸酱面", "income", Decimal(bowls), "碗", 1800, bowls * 1800)),
        ])
    return book


PRODUCTS = {"豆浆": "豆浆", "黄豆": "黄豆", "鲜面条": "鲜面条", "面条": "鲜面条",
            "鱼籽炸酱面": "鱼籽炸酱面", "炸酱面": "鱼籽炸酱面", "鱼籽酱": "鱼籽酱",
            "鱼子炸酱面": "鱼籽炸酱面", "杂酱面": "鱼籽炸酱面", "面": "鱼籽炸酱面"}
PRODUCT = "(?:" + "|".join(PRODUCTS) + ")"
MOVE = f"(?:{SALE}|{BUY})"
SALE_UNITS = {"鱼籽炸酱面": "碗", "豆浆": "杯"}
PRICES = rf"(?:每|一)(?P<unit>{UNITS})|单价"
TOTAL = r"(?:总价|共计|合计|一共|总共|总计|共)(?:收了?|花了?|付了?|卖了?)?|(?:实收|收了|花了|付了)"
AMOUNT = rf"(?P<amount>{NUM}){CURRENCY}(?:(?P<jiao>[零一二两三四五六七八九0-9])(?:角|毛)?)?"
PUNCT = r"[,，、;；。!?！？\n]"
# Explicit dates and relative days require a separate entry with the business date selected.
OTHER_DATE = re.compile(
    r"昨|前天|前日|前晚|明天|明日|明早|明晚|后天|后日|隔天|次日|跨[日天夜]|"
    r"上周|下周|星期|礼拜|周[一二三四五六日天末]|[前后]一天|第二天|"
    r"[0-9一二三四五六七八九十]+天[前后]|[0-9一二三四五六七八九十]+[年月日号]|"
    r"\d{1,4}[-/]\d{1,2}"
)
TIME = (r"今天|今日|当天|今儿个|今儿|今早|今晨|今晚|刚才|刚刚|方才|刚|"
        r"早些时候|早晨|清早|凌晨|一早|早上|上午|中午|下午|傍晚|晚上|夜里|"
        r"午间|午市|晚市|早市|(?:早|中|午|晚)饭(?:时|前|后)|这会儿|现在|"
        r"(?:[01]?\d|2[0-3]):[0-5]\d|[0-9零一二两三四五六七八九十]{1,3}点(?:钟|半)?")
JOIN = r"然后|另外|还有|接着|顺便|以及|再|又|还|和|并且"
FILLER = r"嗯|呃|啊|哎|诶|唉|噢|哦|呀|那个|这个"
LEAD = re.compile(rf"(?:{TIME}|{FILLER}|{JOIN}|(?:麻烦|请)?帮我记(?:一下|一笔|下)|我们|我|店里|一共|总共|共计|共|呢)[,]*")
NAME = r"[一-鿿A-Za-z0-9·]{1,20}?"
START = re.compile(rf"(?:(?!{PRICES}|{TOTAL}|{NUM}{CURRENCY}){NAME},?{MOVE}|{MOVE},?(?:{NAME})?),?{NUM}{UNITS}")
PRICE_START = rf"(?=,|$|每|一{UNITS}|单价|{TOTAL}|{NUM}{CURRENCY})"


def product_name(raw):
    if not isinstance(raw, str):
        raise EntryError("请填写品名。")
    name = unicodedata.normalize("NFKC", raw).strip()
    if (not re.fullmatch(NAME, name) or not re.search("[一-鿿A-Za-z]", name)
            or re.search(r"没有|没卖|没买|不对|说错|大约|可能|大概|取消|不要|退货|改成|差不多|[买卖]了|单价|总价", name)
            or re.fullmatch(rf"{NUM}|{NUM}{UNITS}|{NUM}{CURRENCY}|{MOVE}|每{UNITS}", name)
            or OTHER_DATE.search(name)):
        raise EntryError("请检查品名，限 1 至 20 个汉字、字母、数字或间隔号，勿包含数量或价格。")
    return PRODUCTS.get(name, name)


# A comma, conjunction, or the end of a spoken amount may start a second item.
BOUNDARY = re.compile(rf",|(?<=[元块钱角毛])|(?={JOIN})")


def spoken_text(raw):
    text = re.sub(r"[^\S\n]+", "", unicodedata.normalize("NFKC", raw))
    if OTHER_DATE.search(text):
        raise EntryError("提到了其他日期或跨日交易。请按营业日分开录入，先选择日期，再去掉日期词重新核对。")
    text = re.sub(PUNCT + "+", ",", text)
    # Remove fillers only at phrase boundaries, never drop negations or uncertain quantities.
    text = re.sub(r"[啊呀哦呢哈啦嘛]+(?=,|$)", "", text)
    text = re.sub(rf"(?:^|,)(?:(?:{FILLER}),)+", ",", text)
    text = re.sub(rf"(?<=,)(?:{FILLER})+(?=每|单价|总价|一共|共计|合计)", "", text)
    text = re.sub(rf"({MOVE}):", r"\1", text)
    return text.strip(",")


def strip_lead(text):
    offset = 0
    while match := LEAD.match(text, offset):
        offset = match.end()
    # ASR can pause between the movement verb, the product and the quantity.
    body = re.sub(rf"^({MOVE}|{PRODUCT}),+(?={MOVE}|{PRODUCT}|{NUM}{UNITS})", r"\1", text[offset:])
    return re.sub(rf"^({MOVE}{PRODUCT}|{PRODUCT}{MOVE}),+(?={NUM}{UNITS})", r"\1", body)


def split_entries(text):
    remaining = strip_lead(text)
    while remaining:
        for boundary in BOUNDARY.finditer(remaining):
            prefix = remaining[:boundary.start()].rstrip(",")
            if not prefix or not (re.search(CURRENCY, prefix) or START.match(prefix)):
                continue
            candidate = strip_lead(remaining[boundary.end():].lstrip(","))
            if START.match(candidate):
                yield prefix
                remaining = candidate
                break
        else:
            yield remaining
            return


def parse_entry(text, day, calculated=None, *, open_items=False, supplement=None):
    """One unambiguous item. Never treat an unmarked amount as a unit price."""
    if not isinstance(text, str) or not 1 <= len(text.strip()) <= 220:
        raise EntryError("请输入商品、数量和价格，最多 220 字。")
    date_obj = date_value(day)
    first = strip_lead(spoken_text(text))
    product = rf"(?P<product>{NAME})"
    movement = rf"(?P<movement>{MOVE})"
    quantity = rf"(?P<qty>{NUM})(?P<unit>{UNITS})"
    patterns = (rf"{movement},?{quantity},?{product}", rf"{movement},?{product},?{quantity}",
                rf"{product},?{movement},?{quantity}")
    m = next((r for p in patterns if (r := re.match(p + PRICE_START, first))), None)
    if m is None:
        raise EntryError("请注明买卖、数量和品名，例如“卖了三碗炸酱面，每碗十五元”。")
    if (re.search(rf"(?:没|没在|没有|不|别|不要|取消|未){MOVE}", first)
            or re.search(rf"{MOVE}{MOVE}", first)):
        raise EntryError("买卖方向不明确，请每笔只说一个出售或进货动作。")
    item, unit = product_name(m["product"]), m["unit"]
    builtin = item in PRODUCTS.values()
    if not builtin and not open_items:
        raise EntryError("这项商品还未加入清单。")
    direction = "income" if re.fullmatch(SALE, m["movement"]) else "expense"
    # A drink may also be bought wholesale. Only constrain the matching built-in role.
    usual_item = builtin and ((item in SALE_UNITS) == (direction == "income"))
    if not open_items and not usual_item:
        raise EntryError("请按题卡核对买卖方向。")
    if usual_item and item == "鱼籽炸酱面" and unit == "份":
        unit = "碗"
    if usual_item and direction == "income" and SALE_UNITS.get(item) != unit:
        raise EntryError("请按碗记录炸酱面、按杯记录豆浆的销量。")
    if usual_item and direction == "expense" and unit not in ("斤", "千克", "公斤", "克"):
        raise EntryError("进货支持黄豆、面条或鱼籽酱，请说出斤、千克或克。")
    qty = number(m["qty"])
    if qty <= 0 or qty > 100000 or qty.as_tuple().exponent < -3:
        raise EntryError("数量须大于零、至多 10 万且最多三位小数。")
    if unit not in WEIGHTS and qty != qty.to_integral_value():
        raise EntryError("按件、杯或碗等记录的数量须为整数。")
    rest = first[m.end():].strip("，,、；;。")
    if open_items and re.fullmatch(AMOUNT, rest):
        if supplement is None:
            return dict(record(date_obj, item, direction, qty, "千克" if unit == "公斤" else unit,
                               None, None), unmarked_amount=rest)
        if supplement not in ("单价", "总价"):
            raise EntryError("请确认原话中的金额是单价还是总价。")
        rest = supplement + rest
    elif supplement is not None:
        if (rest or not isinstance(supplement, str) or len(supplement) > 25
                or not re.fullmatch(rf"(?:单价|总价){NUM}{CURRENCY}", supplement)):
            raise EntryError("仅限为未报价格的商品补充一项单价或总价。")
        rest = supplement
    if not rest and open_items:
        # An incomplete row can be shown in the clarification UI, never committed.
        return record(date_obj, item, direction, qty, "千克" if unit == "公斤" else unit, None, None)
    unit_cents, total_cents = None, None
    for part in re.split(PUNCT, rest) if rest else []:
        price = re.fullmatch(rf"(?:{PRICES})(?:是|为)?{AMOUNT}", part)
        reverse = re.fullmatch(rf"{AMOUNT}(?:一|每)(?P<unit>{UNITS})", part)
        total = re.fullmatch(rf"(?:{TOTAL})(?:是|为)?{AMOUNT}", part)
        p = price or reverse or total
        if not p:
            raise EntryError("金额不明确。请说明是单价还是总价，例如“每斤十元”或“一共十元”。")
        value = number(p["amount"])
        if p["jiao"] is not None:
            if value != int(value):
                raise EntryError("金额小数重复，请核对。")
            value += number(p["jiao"]) / 10
        if total:
            if total_cents is not None:
                raise EntryError("出现多个总价，请只保留一个。")
            total_cents = cents(value)
        else:
            if (p["unit"] and p["unit"] != unit
                    and {p["unit"], unit} not in ({"公斤", "千克"}, {"份", "碗"})):
                raise EntryError("单价单位与数量单位不同，请统一单位后再录入。")
            if unit_cents is not None:
                raise EntryError("出现多个单价，请只保留一个。")
            unit_cents = cents(value)
    if unit_cents is None and total_cents is None:
        raise EntryError("缺少金额，请补充单价或总价。")
    if calculated is not None:
        calculated.append("unit_cents" if unit_cents is None else "total_cents")
    if unit_cents is None:
        unit_cents = cents(Decimal(total_cents) / 100 / qty)
    line_total = cents(qty * Decimal(unit_cents) / 100)
    if total_cents is not None and line_total != total_cents:
        raise EntryError("单价乘数量与总价不一致，请核对金额。")
    return record(date_obj, item, direction, qty, "千克" if unit == "公斤" else unit,
                  unit_cents, line_total)


def parse_batch(text, day, calculated=None, *, open_items=False, prices=None):
    if not isinstance(text, str) or len(text) > 220 or not text.strip():
        raise EntryError("请先说一笔或填入示例，最多 220 字。")
    cleaned = spoken_text(text)
    # A restated count must use the same unit. Different units require manual confirmation.
    corrected = re.sub(rf"{NUM}(?P<u>{UNITS})(?P<item>{NAME})?,?"
                       rf"(?:不对|说错了|改成),?(?:是)?(?P<new>{NUM})(?P=u)",
                       r"\g<new>\g<u>\g<item>", cleaned)
    corrected = re.sub(rf"{NUM}{CURRENCY}[,，]?(?:不对|说错了|改成)[,，]?(?:是)?(?P<new>{NUM}){CURRENCY}",
                       r"\g<new>元", corrected)
    parts = list(split_entries(corrected))
    if not 1 <= len(parts) <= 8:
        raise EntryError("一次请录入 1 至 8 笔。")
    prices = {} if prices is None else prices
    if not isinstance(prices, dict) or not set(prices) <= {str(i+1) for i in range(len(parts))}:
        raise EntryError("补充价格对应的商品已变化，请重新核对。")
    entries = []
    for i, part in enumerate(parts, 1):
        try:
            entry = parse_entry(part, day, calculated, open_items=open_items, supplement=prices.get(str(i)))
        except EntryError as exc:
            raise EntryError(f"第 {i} 笔 · {exc}") from None
        if entry in entries:
            raise EntryError(f"第 {i} 笔与前面完全相同，请核对是否重复。")
        entries.append(entry)
    return entries, corrected != cleaned


def totals(entries):
    income = sum(e["total_cents"] for e in entries if e["direction"] == "income")
    expense = sum(e["total_cents"] for e in entries if e["direction"] == "expense")
    sold = {name: sum(int(e["quantity"]) for e in entries if e["direction"] == "income" and e["product"] == name)
            for name in SALE_UNITS}
    return {"income": income, "expense": expense, "net": income - expense,
            "cups": sold["豆浆"], "bowls": sold["鱼籽炸酱面"], "count": len(entries)}


def forecast(days, field, weather, scenario=None):
    covered = [d[field] for d in days if d[field] > 0]
    # Trial only. A missing day may be a closure, so never infer zero from silence.
    status = scenario.get(field) if scenario else None
    if status == "zero" and days[-1][field] == 0:
        covered.append(0)
    elif status != "sold_out" or not days[-1][field]:
        status = None
    sold = sum(covered)
    avg = Decimal(sold) / len(covered) if covered else Decimal(0)
    factor = Decimal("0.8") if weather == "rain" else Decimal(1)
    portions = int((avg * factor).to_integral_value(rounding=ROUND_CEILING))
    return {"average": round(float(avg), 2), "sold": sold, "covered": len(covered),
            "factor": float(factor), "portions": portions, field: portions, "grams": portions * (40 if field == "cups" else 150),
            "sauce": portions * 25 if field == "bowls" else 0, "weather": weather,
            "scenario": status}


def summarize(book, day, weather, scenario=None):
    day = date_value(day)
    if weather not in ("sunny", "rain", "unknown"):
        raise EntryError("请选择有效的天气。")
    if scenario is not None and (not isinstance(scenario, dict) or
            any(k not in ("cups", "bowls") or v not in ("zero", "sold_out") for k, v in scenario.items())):
        raise EntryError("请选择所选日期的实际销售情况。")
    week_start = day - timedelta(days=day.weekday())
    start30 = day - timedelta(days=29)
    first, last = start30.isoformat(), day.isoformat()
    groups = {}
    for entry in book:
        if first <= entry["day"] <= last:
            groups.setdefault(entry["day"], []).append(entry)
    days = []
    for i in range(30):
        key = (start30 + timedelta(days=i)).isoformat()
        days.append(dict(totals(groups.get(key, [])), day=key))

    def period(start):
        # Fold the already checked daily totals. Older history is irrelevant to both periods.
        daily = days[(start - start30).days:]
        sums = {key: sum(d[key] for d in daily) for key in ("income", "expense", "net", "cups", "bowls", "count")}
        return dict(sums, start=start.isoformat(), end=last)

    return {"day": days[-1], "week": period(week_start), "month": period(start30),
            "days": days, "recent": days[-7:], "tomorrow": (day + timedelta(days=1)).isoformat(),
            "prep": forecast(days[-7:], "cups", weather, scenario),
            "noodles": forecast(days[-7:], "bowls", weather, scenario)}


def judge(case, transcript):
    try:
        entries, _ = parse_batch(transcript, case["expected"]["day"])
        return dict(case, transcript=transcript, actual=entries,
                    pass_=entries == [case["expected"]])
    except EntryError as exc:
        return dict(case, transcript=transcript, actual=[], error=str(exc), pass_=False)


def validation():
    results = [judge(case, case["text"]) for case in CHECKS]
    try:
        parse_batch(BOUNDARY_TEXT, DEMO_DATE.isoformat())
        boundary = False
    except EntryError:
        boundary = True
    return {"results": results, "passed": sum(r["pass_"] for r in results),
            "boundary": boundary, "source": "text"}

