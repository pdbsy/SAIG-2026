"""Local pickup calendar. Intervals are half-open minutes in China Standard Time."""
from datetime import date, timedelta
from functools import lru_cache
import re
import unicodedata

WEEK = "一二三四五六日"
DAYS = frozenset(range(7))
LABEL = {"每天": DAYS, "每日": DAYS, "工作日": frozenset(range(5)),
         "平日": frozenset(range(5)), "周末": frozenset((5, 6))}
SEPARATOR = r"(?:-|~|至|到|–|—)"
SELECTOR = re.compile(r"每天|每日|平日|工作日|周末|今天|今日|明天|明日|周[一二三四五六日](?:" + SEPARATOR + r"周?[一二三四五六日])?")
TIME = re.compile(r"(?:(?:上午|早上|下午|中午|晚上|傍晚)?(?:[0-9]{1,2}:[0-9]{2}|(?:[0-9]{1,2}|[一二三四五六七八九十两]{1,3})[点时](?:半|[0-9]{1,2}分?)?))")
SPAN = re.compile("(" + TIME.pattern + ")" + SEPARATOR + "(" + TIME.pattern + ")")
REST = re.compile(r"休息|午休|休市|休摊|休业|停业|公休|休店|闭店|不营业|不出摊|不上班|不摆摊|不(?:可|能)?取货|暂停(?:营业|出摊|取货)")
UNKNOWN = "本店还没有明确的可取货时段，请摊主在第三句话里写清出摊时间。"


def minute(value, inherited=""):
    period = re.match("上午|早上|下午|中午|晚上|傍晚", value)
    period = period[0] if period else inherited
    clock = re.sub("^(上午|早上|下午|中午|晚上|傍晚)", "", value)
    h, m = re.split("[:点时]", clock)
    if not h.isdigit():
        h = h.replace("两", "二")
        h = ("零 一 二 三 四 五 六 七 八 九 十 十一 十二".split()).index(h)
    h = int(h)
    m = 30 if m == "半" else int(m.rstrip("分") or "0")
    if period and not 1 <= h <= 12 or m > 59 or h > 24 or (h == 24 and m):
        raise ValueError
    if period in ("下午", "晚上", "傍晚") and h < 12 or period == "中午" and h < 6:
        h += 12
    return h * 60 + m, period


def selectors(text, anchor):
    """Consume the leading day list, keeping each list with its own time ranges."""
    days = set()
    while True:
        match = SELECTOR.match(text)
        if not match:
            break
        name = match[0]
        if name in LABEL:
            days.update(LABEL[name])
        elif name[0] in "今明":
            days.add(anchor + timedelta(days=int(name[0] == "明")))
        else:
            first, last = WEEK.index(name[1]), WEEK.index(name[-1])
            days.update((first+i) % 7 for i in range((last-first)%7+1))
        text = text[match.end():].lstrip("、和及,:")
    return frozenset(days), text


@lru_cache(maxsize=256)
def parse(hours, anchor):
    """Unrecognised or incomplete hours must never open an all-day pickup window."""
    text = re.sub(r"\s+", "", unicodedata.normalize("NFKC", hours))
    text = text.replace("星期", "周").replace("礼拜", "周").replace("周天", "周日")
    text = re.sub(r"(?<=[一二三四五六日])([、和])(?=[一二三四五六日](?![点时]))", r"\1周", text)
    text = re.sub(r"(?<=[一二三四五六日])[,、](?=周[一二三四五六日])", "和", text)
    text = re.sub(r"(?<=[日天末一二三四五六])[,、](?=[0-9上下早晚])", "", text)
    text = re.sub(r"(?<=\d)(?=周|每日|每天|工作日)", ",", text)
    current = DAYS
    rules = []
    try:
        for clause in re.split("[,;。]+", text):
            if not clause:
                continue
            clause = re.sub(r"^(?:营业时间|出摊时间|取货时间|时间)[:为是]?", "", clause)
            selected, rest = selectors(clause, anchor)
            closed = bool(REST.search(rest))
            if selected and not closed:
                current = selected
            days = (selected or DAYS) if closed else current
            rest = REST.sub("", rest)
            rest = re.sub(r"营业|出摊|摆摊|上班|开店|开放|取货|自提|时间|从", "", rest).strip(":")
            if rest in ("全天", "24小时", "全天24小时") or not rest and closed:
                rules.append((days, 0, 1440, closed))
                continue
            matches = list(SPAN.finditer(rest))
            if not matches or SPAN.sub("", rest).strip("、和及/"):
                return ()
            for span in matches:
                start, period = minute(span[1])
                end, _ = minute(span[2], period)
                if start >= end:
                    return ()
                rules.append((days, start, end, closed))
    except ValueError:
        return ()
    return tuple(rules)


def schedule(shop, today):
    return parse(shop["hours"], date.fromisoformat(shop["hoursDate"]) if shop.get("hoursDate") else today)


def check_breaks(rows):
    if not isinstance(rows, list) or len(rows) > 14:
        raise ValueError("最多添加 14 个休息时段。")
    result = []
    for row in rows:
        if (not isinstance(row, dict) or set(row) != {"day", "start", "end"}
                or any(type(v) is not int for v in row.values())
                or not -1 <= row["day"] <= 6 or not 0 <= row["start"] < row["end"] <= 1440):
            raise ValueError("请选好日期和休息时间，结束时间须晚于开始时间。")
        if row not in result:
            result.append(row.copy())
    return result


def intervals(rules, day, breaks=()):
    """Return the union of the day's shifts with every matching closure removed."""
    shifts, closed = [], []
    for days, start, end, off in rules:
        if day.weekday() in days or day in days:
            (closed if off else shifts).append((start, end))
    closed.extend((r["start"], r["end"]) for r in breaks if r["day"] in (-1, day.weekday()))
    merged = []
    for a, b in sorted(shifts):
        if merged and merged[-1][1] >= a:
            merged[-1] = (merged[-1][0], max(merged[-1][1], b))
        else:
            merged.append((a, b))
    for x, y in closed:
        remaining = []
        for a, b in merged:
            if a < x:
                remaining.append((a, min(x, b)))
            if b > y:
                remaining.append((max(y, a), b))
        merged = remaining
    return merged


def windows(shop, at, breaks=()):
    rules = schedule(shop, at.date())
    days = []
    for offset in range(14):
        day = at.date() + timedelta(days=offset)
        earliest = 0 if offset else at.hour * 60 + at.minute + 1
        slots = [[max(a, earliest), b-1] for a, b in intervals(rules, day, breaks) if b > earliest]
        if slots:
            days.append({"date": day.isoformat(), "label": f"{day.month}月{day.day}日 周{WEEK[day.weekday()]}", "ranges": slots})
    return days


def is_open(shop, point, breaks=()):
    minute_of_day = point.hour * 60 + point.minute
    return any(a <= minute_of_day < b for a, b in intervals(schedule(shop, point.date()), point.date(), breaks))
