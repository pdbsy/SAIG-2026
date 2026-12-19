"""Extract a single fictional campus request. No external services."""
from decimal import Decimal
import re
import unicodedata

PLACES = {
    "A区": ("图书馆", "图书室", "阅览室", "书库"),
    "B区": ("食堂", "餐厅", "饭堂"),
    "C区": ("快递站", "驿站", "快递点", "快递柜"),
    "D区": ("体育馆", "体育场", "操场", "运动场", "球场"),
    "E区": ("宿舍楼", "宿舍", "寝室", "公寓"),
    "F区": ("教学楼", "教室"),
    "G区": ("南门", "校南门"),
    "H区": ("东门", "校东门"),
}
CATEGORIES = ("取物", "借物", "搬运", "其他")
KEYWORDS = {
    "取物": (
        r"(?:取|拿|送|带|领|买|打包|打|捎)(?:一下子|一下|回|下|来)?(?:我的|一下我的)?"
        r"(?:[一二两三四五六七八九十\d]*(?:份|件|个|本|盒|袋|杯|碗))?"
        r"(?:物|书|(?:早|中|午|晚|夜|盒|工作)?[餐饭]|早点|便当|夜宵|"
        r"快递|件|资料|文件|外卖|包裹|药|奶茶|咖啡)|领取|代取|跑腿|代买|"
        r"(?:[早中午晚夜盒][餐饭]|便当|夜宵|外卖)[^，。；,;]{0,6}(?:帮忙|帮我|代|去)?(?:取|拿|送|带|领|买|捎)"
    ),
    "借物": r"借|租用",
    "搬运": r"搬|抬|运送",
}
CN = "零〇一二两三四五六七八九十百千万"
NUMBER = rf"(?:\d+(?:\.\d+)?|[{CN}]+)"
TIME = re.compile(
    rf"(?P<period>凌晨|清晨|早上|上午|中午|午后|下午|晚上|傍晚)?\s*(?P<hour>\d{{1,2}}|[{CN}]+)"
    rf"(?:\s*:\s*(?P<m>\d{{2}})(?!\d)|[点时](?:(?P<half>半)(?!个?小时)|(?P<quarter>一|三)刻|"
    rf"(?P<minute>[\d{CN}]+)分(?!钟)|"
    # Bare minutes in 一点二十. Quantities such as 一点一份午餐 and 一点二十分钟 are separate.
    rf"(?P<short>\d{{1,2}}|[{CN}]+)(?![\d{CN}]|\s*(?:分|小时|元|米|积分|公里|块|位|份|支|本|个|名|件|"
    rf"人|把|箱|张|杯|袋|套|趟|家|瓶|次|碗|餐|桌|点|刻|下|起|样|带|号|楼|层)))?)"
)
RADIUS = re.compile(rf"(?<![\d.])({NUMBER}|半)\s*(公里|千米|km|米|m)(?![a-z])", re.I)
BUDGET = re.compile(rf"(?:¥\s*)?({NUMBER})\s*(积分|虚拟币|元|块钱|块|点券)")
REFUSAL = re.compile(
    r"不(?:同意|授权|允许|接受派|愿意(?:被|接|帮|发|派)?|要(?:派|发|邀请|联系|通知|接单)|用(?:发|派|找))"
    r"|拒绝(?:派|发|邀请|接单|授权)|取消(?:发布|派单|求助|订单)|别(?:发|派|联系|邀请)|仅询价|暂缓发布"
    r"|(?:没(?:有)?同意|未经同意|拒接|不派单|不发单|不发布|不接单)"
    r"|(?:不需要|不要|不想|不用|无需|请勿|别|禁止|不准|不再)(?:再|帮我|替我|给我|直接|继续|代我|自动|先)*"
    r"(?:取|拿|送|带|领|买|打饭|捎|借|搬|抬|帮忙|派|发|邀请|接单|通知|联系|找人)"
)
OTHER_DAY = re.compile(
    r"明[天日早晚午晨夜]|后[天日]|昨[天日晚]|前天|次日|跨[天日夜]|隔天|下个?月|"
    r"(?:下|上|本|这)(?:个)?(?:周|星期|礼拜)|(?:周|星期|礼拜)[一二三四五六日天末]|"
    rf"{NUMBER}月{NUMBER}[日号]?|\d{{4}}[-/]\d{{1,2}}[-/]\d{{1,2}}"
)


def time_label(value):
    return f"{value // 60:02d}:{value % 60:02d}"


def minutes(value):
    if not isinstance(value, str) or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", value):
        raise ValueError("时间须为 00:00–23:59")
    hour, minute = map(int, value.split(":"))
    return hour * 60 + minute


def number(text):
    if text == "半":
        return Decimal("0.5")
    if re.fullmatch(r"\d+(?:\.\d+)?", text):
        return Decimal(text)
    digits = dict(zip("零〇一二两三四五六七八九", (0, 0, 1, 2, 2, 3, 4, 5, 6, 7, 8, 9)))
    units = {"十": 10, "百": 100, "千": 1000, "万": 10000}
    if not any(char in units for char in text):
        return Decimal("".join(str(digits[c]) for c in text))
    total = current = 0
    for char in text:
        if char in units:
            total += (current or 1) * units[char]
            current = 0
        else:
            current = digits[char]
    return Decimal(total + current)


def read_time(match, inherited=None):
    period = match["period"] or inherited
    hour = int(number(match["hour"]))
    minute = 30 if match["half"] else int(number(match["m"] or match["minute"] or match["short"] or "0"))
    if match["quarter"]:
        minute = 15 if match["quarter"] == "一" else 45
    if not 0 <= hour <= 23 or not 0 <= minute <= 59:
        return None
    if period in ("下午", "午后", "晚上", "傍晚", "中午") and hour < 12:
        hour += 12
    if period == "凌晨" and hour == 12:
        hour = 0
    return hour * 60 + minute


def extract_schedule(text, issues):
    duration = re.search(rf"({NUMBER}|半)\s*(?:个)?(小时|分钟)", text)
    length = 0
    if duration:
        length = number(duration[1]) * (60 if duration[2] == "小时" else 1)
        if length <= 0 or length > 1439 or length % 1:
            issues.append("请使用当天的正整数分钟数")
            length = 0
        length = int(length)
    clocks = list(TIME.finditer(text))
    start = end = deadline = period = None
    for i, match in enumerate(clocks):
        prefix = text[:match.start()]
        suffix = text[match.end():]
        stamp = read_time(match, period)
        period = match["period"] or period
        if stamp is None:
            issues.append("请检查时间格式")
            continue
        is_limit = (re.search(r"(?:截[至止](?:到|至|时间为?)?|最晚(?:在|到|完成)?|不晚于|最迟(?:在|到)?|限时至)\s*:?\s*$", prefix)
                    or re.match(r"\s*(?:(?:之|以)?前|截止)", suffix))
        if is_limit:
            if deadline is not None and deadline != stamp:
                issues.append("请只保留一个截止时间")
            deadline = stamp
        elif start is None:
            start = stamp
        elif end is None and i and re.fullmatch(r"[\s至到~～—–\-]+", text[clocks[i-1].end():match.start()]):
            end = stamp
        else:
            issues.append("请只填写一段明确的起止时间")
    if start is not None and length and end is None:
        end = start + length
    elif start is None and deadline is not None:
        end = deadline
        if length:
            start = deadline - length
    elif start is not None and end is None and deadline is not None:
        end = deadline
    if length and start is not None and end is not None and end - start != length:
        issues.append("时段和时长冲突，请修改求助")
    if end is not None and deadline is not None and end > deadline:
        issues.append("完成时间超过截止时间，请修改求助")
    if (start is not None and start < 0) or (end is not None and end >= 1440):
        issues.append("请使用同一虚拟日内的时段")
    if start is not None and end is not None and end <= start:
        end = None
    return {k: time_label(v) if v is not None and 0 <= v < 1440 else ""
            for k, v in (("start", start), ("end", end), ("deadline", deadline))}


def limit(value, name, maximum, digits):
    if value is None or value == "":
        return None
    if not re.fullmatch(r"[0-9]{1,6}(?:\.[0-9]{1,3})?", str(value)):
        raise ValueError(f"{name}格式有误")
    amount = Decimal(str(value))
    if amount > maximum or amount != round(amount, digits):
        raise ValueError(f"{name}须在 0–{maximum} 之间，最多 {digits} 位小数")
    return float(amount) if digits else int(amount)


def extract_limits(text, issues):
    values = {"radius": set(), "budget": set()}
    for regex, key in ((RADIUS, "radius"), (BUDGET, "budget")):
        for match in regex.finditer(text):
            amount = number(match[1])
            if match[2].lower() in ("公里", "千米", "km"):
                amount *= 1000
            prefix = text[:match.start()].rstrip()
            suffix = text[match.end():].lstrip()
            if (prefix.endswith(("-", "至少", "大于", "不低于", "不少于", "超过", "多于", "高于"))
                    and not prefix.endswith(("不超过", "不大于", "不高于", "不要超过", "不能超过"))
                    or suffix.startswith(("以上", "以外", "起步"))):
                issues.append("只支持距离和预算上限，请修改范围或负数")
            values[key].add(amount)
    if not values["budget"]:
        raw = re.search(rf"(?:预算|最高价|报酬|金额|酬劳|费用|¥)\s*(?:为|是|最多|不超过|上限)?\s*[:¥≤]?\s*({NUMBER})(?![\d米分点时公:])", text)
        if raw:
            values["budget"].add(number(raw[1]))
    if re.search("无偿|免费|不付费|零报酬", text):
        values["budget"].add(Decimal(0))
    if any(len(vals) > 1 for vals in values.values()):
        issues.append("发现多个距离或预算，请只保留一个上限")
    return {key: str(min(vals)) if vals else None for key, vals in values.items()}


def normalize_parse(value):
    if not isinstance(value, dict):
        raise ValueError("解析结果格式错误")
    fields = {}
    for key, choices in (("category", CATEGORIES), ("zone", PLACES)):
        candidate = value.get(key)
        fields[key] = candidate if isinstance(candidate, str) and candidate in choices else ""
    for key in ("start", "end", "deadline"):
        try:
            fields[key] = time_label(minutes(value.get(key)))
        except ValueError:
            fields[key] = ""
    if fields["start"] and fields["end"] and fields["start"] >= fields["end"]:
        fields["end"] = ""
    fields["radius"] = limit(value.get("radius"), "距离上限（米）", 100000, 0)
    fields["budget"] = limit(value.get("budget"), "积分上限", 100000, 2)
    fields["priority"] = value.get("priority") is True
    fields["blocked"] = value.get("blocked") is True
    labels = {"category": "求助类别", "zone": "地点", "start": "开始时间", "end": "结束时间"}
    fields["missing"] = [labels[k] for k in labels if not fields[k]]
    return fields


def parse_text(text):
    text = unicodedata.normalize("NFKC", text).strip()
    issues = []
    found = [cat for cat, pattern in KEYWORDS.items() if re.search(pattern, text)]
    category = found[0] if len(found) == 1 else ""
    if not found and re.search("其他|帮忙|协助|陪同|打印|修理|指路", text):
        category = "其他"
    zones = {m[1].upper() + "区" for m in re.finditer(r"([A-Ha-h])\s*区", text)}
    zones.update(k for k, labels in PLACES.items() if any(alias in text for alias in labels))
    if OTHER_DAY.search(text):
        issues.append("仅支持虚拟当天，其他日期不能派单。请改为当天的求助")
    # A negative filter on unwilling candidates does not cancel publication.
    consent_text = re.sub(r"(?:不找|排除|不要找?|过滤|不联系|跳过)(?:不愿意|不同意)(?:接单)?的?", "", text)
    if REFUSAL.search(consent_text) or re.search(r"拒绝发布|不接受$|不愿接|不想(?:发|派|接)|不要再(?:发|派|邀请)", consent_text):
        issues.append("检测到拒绝或撤销意愿，已停止派单。请核对原文")
    priority = bool(re.search(r"(?:只|仅|必须|要求|限定|只限|限)[^，。；,;]{0,8}(?:优先|高意愿|意愿高|非常愿意|积极|强意愿|意愿强|特别愿意)|不接受一般意愿", text))
    parsed = normalize_parse({
        "category": category, "zone": next(iter(zones)) if len(zones) == 1 else "",
        **extract_schedule(text, issues), **extract_limits(text, issues),
        "priority": priority, "blocked": bool(issues)
    })
    return {**parsed, "issues": list(dict.fromkeys(issues))}


def validate_request(value):
    parsed = normalize_parse(value)
    if parsed["blocked"]:
        raise ValueError("求助包含拒绝或冲突条件，已停止派单")
    if parsed["missing"]:
        raise ValueError("请确认或补齐：" + "、".join(parsed["missing"]))
    if value.get("deadline") and not parsed["deadline"]:
        raise ValueError("请核对截止时间")
    if parsed["deadline"] and parsed["end"] > parsed["deadline"]:
        raise ValueError("完成时间超过截止时间")
    if "priority" in value and type(value["priority"]) is not bool:
        raise ValueError("请核对意愿要求")
    parsed.pop("missing")
    parsed.pop("blocked")
    return parsed
