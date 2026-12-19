"""Spoken place names. Match whole aliases, never fuzzy-match a historical claim."""
import re

# These are pronunciation alternatives, not additional historical names.
# A character can have different readings in different names (e.g. 行).
SOUNDS = {
    "ba":"巴八拔把坝芭爸吧霸8", "gong":"公工宫功供弓共恭", "fang":"房防方坊", "zi":"子仔字",
    "yuan":"源元原袁园圆远缘院员苑媛塬", "tai":"泰太台抬态胎臺", "yang":"洋阳杨扬养羊漾樣样",
    "hang":"行航杭", "shun":"顺舜順", "feng":"丰风峰枫封锋凤逢冯豐風", "cha":"茶查察",
    "zhan":"栈站战展詹占瞻沾湛盏粘棧", "xin":"新心欣鑫信辛芯馨", "shui":"水税",
    "ta":"塔他它她踏", "chang":"厂场常长昌唱廠", "tian":"天田添甜", "you":"佑右友有优又幼祐游",
    "gu":"故古顾固谷", "ju":"居局具举聚", "qi":"七期起奇气齐旗其汽启器7",
    "hui":"会汇惠慧回辉灰绘荟匯會", "yi":"议义意易艺一亿忆仪宜毅怡依谊議",
    "zhi":"智志知治制至址致直之支置质指滞", "ping":"平萍评屏坪苹瓶凭",
    "he":"和合河禾何荷贺核鹤", "da":"大打达搭答", "bao":"包保宝报抱饱堡",
    "men":"门们門", "huo":"火伙货活或获", "che":"车撤扯車", "ri":"日", "qing":"清青轻晴庆情请卿",
    "dong":"东冬董洞动東", "li":"理里利力礼立丽李莉历黎励裏",
    "yin":"银音印引因饮寅殷銀", "ji":"纪记季计际济机基继级集", "nian":"念年",
    "guan":"馆管官关观館", "lou":"楼樓", 
}

# Each entry is an alias already in the catalogue, with a fixed pronunciation.
# Free-form visitor text never serves as a cloud hint.
READINGS = {
    "巴公房子":"ba gong fang zi", "巴公大楼":"ba gong da lou",
    "源泰洋行":"yuan tai yang hang", "顺丰茶栈":"shun feng cha zhan",
    "新泰水塔":"xin tai shui ta", "新泰茶厂水塔":"xin tai cha chang shui ta",
    "詹天佑":"zhan tian you", "詹天佑故居":"zhan tian you gu ju",
    "八七会议":"ba qi hui yi", "八七会址":"ba qi hui zhi", "八七纪念馆":"ba qi ji nian guan",
    "平和打包厂":"ping he da bao chang",
    "大智门":"da zhi men", "大智门火车站":"da zhi men huo che zhan", "大智门车站":"da zhi men che zhan",
    "日清洋行":"ri qing yang hang", "日清大楼":"ri qing da lou",
    "东方汇理":"dong fang hui li", "汇理银行":"hui li yin hang", "东方汇理银行":"dong fang hui li yin hang",
}

def _pattern(name):
    groups = READINGS[name].split()
    assert len(groups) == len(name) and all(c in SOUNDS[g] for c, g in zip(name, groups))
    return "".join("[" + SOUNDS[g] + "]" for g in groups)


_ALIASES = sorted(READINGS, key=len, reverse=True)
_SPOKEN = re.compile("|".join(f"({_pattern(name)})" for name in _ALIASES))


def correct_names(text):
    corrections = []
    def replace(match):
        original = match.group()
        name = _ALIASES[match.lastindex - 1]
        changes = sum(a != b for a, b in zip(original, name))
        # Require an exact anchor, especially for three-syllable aliases.
        if not changes or changes > min(2, len(name) // 2):
            return original
        corrections.append({"original": original, "name": name})
        return name

    fixed = _SPOKEN.sub(replace, text)
    return fixed, corrections
