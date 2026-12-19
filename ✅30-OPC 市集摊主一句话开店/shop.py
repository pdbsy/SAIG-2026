"""Deterministic extraction and store-scoped question answering."""
import re
import unicodedata

import interview

SAMPLES = [
    ["我是小满，我的店叫半日咖啡，卖咖啡和面包。",
     "冰美式 16 元/杯，桂花拿铁 22 元/杯，黄油可颂 12 元/个。",
     "我在黎黄陂路市集 07 号摊，周末 10:00–18:00 出摊。"],
    ["我是阿梨，我的店叫风里花铺，卖鲜花和绿植。",
     "向日葵 8 元/支，混色花束 35 元/束，绿萝盆栽 18 元/盆。",
     "我在江岸小广场 12 号摊，周五至周日 14:00–20:00 出摊。"],
    ["我是陶陶，我的店叫一捧陶，卖日用陶器。",
     "青釉杯 39 元/只，条纹碗 45 元/只，小花瓶 68 元/个。",
     "我在红砖巷东口 03 号摊，周六 11:00–17:00 出摊。"],
    ["我是麦子，我的店叫麦浪面包，卖手作烘焙。",
     "原味贝果 9 元/个，牛奶吐司 24 元/条，杏仁可颂 15 元/个。",
     "我在树荫市集 05 号摊，周日 09:00–15:00 出摊。"],
    ["我是小舟，我的店叫纸间散步，卖原创文具。",
     "街景明信片 6 元/张，方格手账本 28 元/本，植物胶带 12 元/卷。",
     "我在沿江书市 18 号摊，周六和周日 13:00–19:30 出摊。"],
]
# Artwork is illustrative only. An unrecognised item gets a neutral shopping bag.
ART = {
    "冰美式": "black", "桂花拿铁": "latte", "黄油可颂": "croissant",
    "向日葵": "sunflower", "混色花束": "bouquet", "绿萝盆栽": "plant",
    "青釉杯": "cup", "条纹碗": "bowl", "小花瓶": "vase",
    "原味贝果": "bagel", "牛奶吐司": "toast", "杏仁可颂": "almond",
    "街景明信片": "card", "方格手账本": "book", "植物胶带": "tape",
}
THEMES = [
    ("model", "模型|拼装|手办|机甲"),
    ("coffee", "咖啡|美式|拿铁|卡布奇诺"),
    ("flower", "花铺|花店|花束|鲜花|向日葵|盆栽"),
    ("clay", "陶器|陶瓷|青釉|瓷碗"),
    ("bread", "烘焙|面包|贝果|吐司|可颂"),
    ("paper", "文具|手账|明信片|纸胶带"),
]
LIMITS = [80, 180, 100]
UNSAFE = re.compile(
    r"最(?:好|佳|香|低|强|棒|新鲜|大|高|便宜|划算|全|美味|优|受欢迎|正宗)|"
    r"第一|顶级|极品|绝对|唯一|独家|百分百|100%|包[治瘦好退]|万能|神[药效奇]|"
    r"疗效|医疗|治疗|药用|治愈|根治|抗[癌炎菌氧衰]|解毒|排毒|防癌|消炎|降[脂压糖]|"
    r"降血|降三高|减[肥脂重]|瘦身|美白|祛|去痘|美容|养颜|安神|助眠|失眠|"
    r"缓解|改善|促进|保护视力|免疫|补血|护肝|健脾|养胃|保健|壮阳|壮骨|"
    r"见效|速效|特效|功效|无副作用|零风险|保证|承诺|必[买瘦]|稳赚|保真|"
    r"全网|全城|天然无害|降火|提神|抗疲劳|排湿|去湿|止痛|止咳|增强|抗菌|杀菌|解酒|清肺|防病|调理|养生|防脱|生发|治疗|包好|包瘦|治好|断根|有效果|永久|销量冠军|安全无害|不过敏|无添加|零添加|无糖|零糖|0糖|低卡|低脂|有机认证|纯天然",
    re.I,
)


def tidy(s):
    return s.strip(" \t\r\n。，,！!；;：:、")


def identity(line):
    owner = re.search(r"(?:^|[,，。；; ])(?:我叫|我是|摊主(?:是|叫|[:：])?)\s*([^ ,，。；;！!、的]{1,12})(?=[，,。；;！! ]|$)", line)
    owner = owner[1] if owner else ""
    named = re.search(r"[「『“《\"]([^」』”》\"]+)[」』”》\"]", line)
    parts = [tidy(s) for s in re.split("[,，。；;！!]", line) if tidy(s)]
    if not parts:
        raise ValueError("第一句请写出店名。")
    first = parts[0]
    if owner and len(parts) > 1 and first.endswith(owner):
        first = parts[1]
    for part in parts:
        if re.search(r"(?:店名|店铺?叫|摊位叫|小铺叫|家叫|^叫)", part):
            first = part
            break
    name = named[1] if named else re.sub(
        r"^(?:(?:我(?:的|家)?|这家)?(?:小店|店铺?|摊位|小铺)(?:名|名字)?(?:叫做|名叫|叫|是|为|[:：])|店名(?:是|叫|为|[:：])?|(?:我)?(?:开了?|经营着?)(?:一家|一个)?(?:叫)?|叫)\s*", "", first)
    if not named and (first.startswith("我开") or "家叫" in first):
        name = re.sub("的(?:小店|店铺?|摊位|摊子|咖啡摊)$", "", name)
    name = tidy(name)
    if name == first and len(parts) == 1 and owner:
        name, owner = owner, ""
    if not name or len(name) > 24 or re.search(r"^(我的店叫|店名|我叫|我是|卖|主营|我在)$|^(?:主营|我?卖|在.+卖|主要卖)", name):
        raise ValueError("请写清店名，最多 24 字。例如「我的店叫半日咖啡」。")
    intro = next((p for p in parts if p != first and not (owner and p.endswith(owner)) and name not in p), "")
    return name, owner, intro


# A number directly after a category can identify a variant. A price still needs
# its own currency marker, and a separator after a numbered name.
KINDS = "模型|手办|玩具|款式|商品|钥匙扣|徽章|挂件|摆件|发夹|耳环|贴纸|饰品|手链|项链|明信片|花束|盆栽|文具|陶器|面包|咖啡|饮品|果茶|蛋糕|饼干|甜品"
VARIANT = re.compile(r"(?:" + KINDS + r")[0-9０-９]{1,3}$")
ASSORTMENT = re.compile(r"(?:各种各样|各种|各类|各式各样|各式|各款|多种|多款|不同款式)(?:的)?(.{1,16})")


def variants(items):
    """Preserve the seller's category separately from the two suggested names."""
    if len(items) != 1 or items[0]["price"]:
        return items, {}
    hit = ASSORTMENT.fullmatch(items[0]["name"])
    if not hit or VARIANT.search(hit[1]):
        return items, {}
    category = hit[1].strip()
    suffix = re.search(r"(?:" + KINDS + r")$", category)
    label = suffix[0] if suffix else category
    return [dict(items[0], name=label+str(i), placeholder=True) for i in (1, 2)], {
        "category": category, "categoryInput": items[0]["name"]
    }


def normalize_name(value):
    return re.sub(r"\s", "", unicodedata.normalize("NFKC", value)).lower()


def products(line):
    result = []
    for part in re.split(r"[，,、。;；\n！!]", line):
        item = tidy(re.sub(r"^(?:我(?:们|家)?(?:这里)?|本店)?(?:主要卖|主营|主打|出售|卖的是|卖|只有|有(?!机|趣|色)|商品[:：]|提供)\s*[:：]?\s*", "", tidy(part)))
        if not item:
            continue
        # Accept one unambiguous explicit money amount. Never infer a unit or amount.
        unit_pattern = r"[杯个份张本盒套袋支枝只束盆卷条件块对碗瓶包串枚斤两根朵双幅片次台把克款]|公斤|千克|小时"
        match = re.fullmatch(
            r"(?P<name>.+?)\s*(?:[:：]|售价|单价|价格是|价格为|卖)?\s*"
            rf"(?:(?:每|一)(?P<before>{unit_pattern})\s*)?"
            r"(?:(?P<price>[0-9]{1,6}(?:\.[0-9]{1,2})?)\s*[元块](?:钱)?|"
            r"[¥￥]\s*(?P<currency>[0-9]{1,6}(?:\.[0-9]{1,2})?)(?:\s*元)?)"
            rf"\s*(?:(?:/|／|每|一)\s*(?P<after>{unit_pattern}))?", item)
        if match:
            name = tidy(match["name"])
            price = match["price"] or match["currency"]
            if match["before"] and match["after"]:
                raise ValueError("同一商品只写一次计量单位。")
            unit = match["before"] or match["after"] or ""
        else:
            name, price, unit = item, "", ""
        numbered = VARIANT.search(name)
        check_name = name[:numbered.start()] if numbered else name
        if match and re.search(r"(?:模型|手办|款式|玩具|商品)[0-9]{3,}\s*[元块]", item):
            raise ValueError("请用空格分开编号和金额，例如「模型1 99元」。")
        if (not name or len(name) > 24 or not re.search(r"[a-zA-Z\u3400-\u9fff]", name)
                or re.search(
                    r"[\d元¥￥$~～+./／—\-–至折约]|块钱|[一二三四五六七八九十百千万]块|起价|特价|低于|高于|不超|不到|只需|"
                    r"免费|买赠|满减|任意|套餐价|均价|原价|现价|定价|价格|单价|售价|价值|分别|起步|最低|低至|每|"
                    r"不卖|不售|没有|售罄|下架|售完|缺货|无货|暂不|暂时|不含|负|预估|合计|总共|以上|以下|差不多|多于|少于|"
                    r"或是|和|以及|或者|[二两三四五六七八九十](?:杯|个|份|斤|张|支|件|瓶|套)", check_name)
                or name.endswith(("及", "或", "到", "起", "不是", "不", "为", "价", "共", "仅"))):
            raise ValueError("请把商品逐项列出，每项只写一个明确单价，如「拿铁 18 元/杯」。支持「模型1，模型2 99元」。无报价只写品名，不支持区间或促销。")
        if any(normalize_name(p["name"]) == normalize_name(name) for p in result):
            raise ValueError("同一商品出现多次，请核对名称和价格。")
        result.append(dict(name=name, price=price, unit=unit, art=ART.get(name, "bag")))
    if not 1 <= len(result) <= 8:
        raise ValueError("请写 1 至 8 件商品，用逗号或顿号分隔。")
    return result


def schedule(line):
    location, hours = [], []
    for part in re.split(r"[,，。；;！!\n]", line):
        part = tidy(part)
        if not part:
            continue
        when = r"今天|明天|今日|明日|休息|午休|休市|公休|停业|暂停出摊|暂停营业|不上班|不营业|不出摊|平日|全天|[一二三四五六七八九十两]点|周[一二三四五六日天末]|星期|礼拜|每天|每日|工作日|节假日|上午|中午|下午|傍晚|晚上|早上|\d{1,2}\s*[:：点时]|营业时间"
        # A single clause can have an address followed by a time, or vice versa.
        for piece in re.split(r"(?<=\S)\s+(?=(?:我?在|地点|地址))|(?<=摊|路|街|号|集|场|口)\s*(?=" + when + r")|(?<=[0-9点时末天日])(?=在)", part):
            piece = tidy(piece)
            if not piece:
                continue
            if re.search(when, piece):
                value = tidy(re.sub(r"(?<!不)(?<!未)(?<!暂停)(?<!停止)(?<!取消)(?<!禁止)(?:营业|出摊|摆摊|开店)$", "", re.sub(r"^(?:营业时间|出摊时间|时间)(?:是|为|[:：])?", "", piece)))
                if value:
                    hours.append(value)
            else:
                value = tidy(re.sub(r"\s*(?:出摊|摆摊|营业)$", "", re.sub(r"^(?:出摊地点|出摊地址|摊位地址|地址|地点|我(?:们|家)?|摊位|摆摊|出摊)?(?:位于|在|是|为|[:：])", "", piece)))
                if value and value not in ("出摊", "营业", "摆摊"):
                    location.append(value)
    return "，".join(location), "，".join(hours)


def build(lines, profile=None):
    if not isinstance(lines, list) or len(lines) != 3:
        raise ValueError("请逐句填写三句话。")
    for i, (line, limit) in enumerate(zip(lines, LIMITS), 1):
        if not isinstance(line, str) or not tidy(line) or len(line) > limit:
            raise ValueError(f"第 {i} 句请填写 1 至 {limit} 个字。")
        if any(unicodedata.category(c) in ("Cf", "Cs", "Cc") for c in line.replace("\n", "")) or re.search(r"[<>]", line):
            raise ValueError("请使用普通文字，移除标记和特殊控制字符。")
        compact = re.sub(r"[\W_]", "", unicodedata.normalize("NFKC", line).replace("%", "百分号"))
        if UNSAFE.search(compact.replace("百分号", "%")):
            raise ValueError(f"第 {i} 句可能包含夸大、功效或保证性描述，请只保留可核实的事实。")
        if i != 2 and re.search(r"[¥￥]|[0-9一二三四五六七八九十百千万]\s*[元块]", line):
            raise ValueError("价格只写在第二句，避免商品信息不一致。")
    lines = [s.strip() for s in lines]
    name, owner, intro = identity(lines[0])
    items, extra = variants(products(lines[1]))
    place, hours = schedule(lines[2])
    if not (place or hours):
        raise ValueError("请填写出摊地点或营业时间。")
    theme = next((key for key, pattern in THEMES if re.search(pattern, name + lines[1])), "market")
    shop = dict(lines=lines, name=name, owner=owner, intro=intro, products=items,
                place=place, hours=hours, theme=theme, profile=interview.validate(profile, UNSAFE), **extra)
    shop["topics"] = interview.public_topics(shop) if shop["profile"] else []
    return shop


def amount(p):
    return p["price"] + " 元" + ("/" + p["unit"] if p["unit"] else "") if p["price"] else "价格待确认"


def followup(shop, prior, question):
    """Resolve one answer to a clarification using only this snapshot's choices."""
    if not isinstance(prior, str) or not prior.strip() or len(prior) > 100:
        return None
    pending = answer(shop, prior)
    choices = pending.get("choices", [])
    if not choices:
        return None
    value = normalize_name(question).strip("，。！？,.!?")
    selection = next((v for v in choices if normalize_name(v) == value), None)
    index = re.fullmatch(r"(?:我选|选|要)?第?(10|[1-9一二三四五六七八九十])(?:个|款|件|项)?", value)
    if not selection and index:
        n = "一二三四五六七八九十".find(index[1]) + 1 or int(index[1])
        selection = choices[n-1] if n <= len(choices) else None
    if not selection:
        return None
    if pending.get("clarifyPrice"):
        return answer(shop, selection+"多少钱")
    return interview.profile_reply(shop, selection)


def answer(shop, question):
    if not isinstance(question, str) or not question.strip() or len(question) > 100:
        raise ValueError("请输入 1 至 100 个字的问题。")
    q = re.sub(r"[\s，,？?。!！～~、]", "", question)
    q = re.sub(r"^(?:你好|您好|老板|请问|想问下|麻烦问一下|请告诉我|我想知道|可以问下)+", "", q)
    q = re.sub(r"(?:[啊呀呢吗吧嘛啦哇哈]|(?<!什)么)+$", "", q)
    q = re.sub(r"^(?:你们家|你们店|你们|你家|这家店|咱们|店里|本店|小店|这里|你)(?:的)?", "", q)
    q = re.sub(r"^(?:这家|这个)?(?:店铺|摊位|摆摊|出摊)(?=地址|位置|地点|时间)", "", q)
    q = re.sub(r"^(?:营业|摆摊|出摊|开店|开门|关门)时间(?:是|在)?(?:什么(?:时候|时间)|几点到几点|几点|多久)?$", "营业时间", q)
    unknown = dict(text="本店资料里没有这项信息，请向摊主确认。", source="未收录", known=False)

    def reply(text, source):
        return dict(text=text, source=source, known=True)

    if re.fullmatch(r"(?:摊主|老板|店主)(?:叫啥|叫什么(?:名字)?|是谁)|谁(?:是摊主|开的)", q):
        return reply("摊主是" + shop["owner"] + "。", "摊主介绍") if shop["owner"] else unknown
    if re.fullmatch(r"店名(?:是啥|是什么|叫什么)?|叫什么(?:店|名字)?|卖什么的|(?:介绍|介绍一下)(?:小店|店铺|自己)?", q):
        return reply(shop["lines"][0], "摊主介绍")
    if re.fullmatch(r"(?:(?:出摊|摆摊|营业|店铺|店|摊位|位置|地点|地址|摊|店铺地址|具体位置|市集)?(?:是|位于|在)?(?:哪[里儿]?|什么地方|什么位置|哪条路|几号摊位?|哪个摊位|多少号|什么地址)(?:出摊|摆摊|营业|个位置|个摊|一个摊位|买到|找到你们)?|(?:出摊|摆摊|营业|店铺|摊位|具体)?(?:位置|地址|地点)(?:是什么)?|怎么(?:走|去|找到你们))", q):
        return reply("出摊地点是" + shop["place"] + "。", "出摊安排") if shop["place"] else unknown
    if re.fullmatch(r"(?:(?:营业|摆摊|出摊|开门|开店|收摊|关门|开放|打烊|营业到|开到|从|到)?(?:几点(?:到几点)?|什么时候|哪天|什么时间|时间|哪几天)(?:开|营业|出摊|摆摊|打烊|开门|收摊|关门|开店|开摊|是几点|是什么)?|(?:今天|明天|现在|周[末一二三四五六日天]|星期[一二三四五六日天])(?:几点|什么时候)?(?:开|营业|出摊|摆摊|打烊|开门|收摊|关门|开店|在|来)(?:着|门|到几点)?)", q):
        return reply("登记的出摊时间为" + shop["hours"] + "。", "出摊安排") if shop["hours"] else unknown
    items = shop["products"]
    if re.fullmatch(r"(?:这个|这款|这件|它|那个|那款|那件|这杯|那杯|一个|一份)?(?:多少钱|怎么卖|价格是多少|什么价格|价格|几块钱)", q) and not shop.get("category"):
        if len(items) > 1:
            return dict(interview.clarify("想问哪一款的价格？", [p["name"] for p in items]), clarifyPrice=True)
        return answer_price(items[0])
    if re.fullmatch(r"(?:都|现在|今天)?(?:卖什么|卖啥|有啥|有什么|有哪些|有哪几种|有哪些种类|都卖哪些|卖哪些|都有啥|可以买什么|能买什么|看看|想看|看下|给我看看)(?:卖的|商品|产品|东西|菜单|在卖|可买|可以买)?|(?:商品|东西|产品)?(?:清单|列表|菜单|价格表|价目表|价格(?:是多少|多少)?|多少钱|怎么卖|都多少钱)|多少钱|怎么收费|贵不贵|(?:商品|产品|都|分别)?(?:都|分别)?多少钱", q):
        if shop.get("category"):
            return reply("本店经营" + shop["category"] + "。具体款式、数量和价格尚未登记，请向摊主确认。", "商品类别")
        return reply("本店登记了" + "，".join(p["name"] + " " + amount(p) for p in items) + "。", "商品清单")
    # Whitelist whole question forms. Extra words (e.g. allergens, offers or efficacy)
    # must not silently turn an unrelated question into a price answer.
    price = re.fullmatch(r"(?:一[份杯个盒支张本袋只]|买|来|想买|请问)?(.+?)(?:的|一[份杯个盒支张本袋只]|每[份杯个盒支张本袋只])?(?:多少(?:钱|元|块钱?)|几块(?:钱)?|什么价(?:格)?|怎么卖|咋卖|售价(?:多少|是多少)?|价格(?:多少|是多少|是什么)?|单价(?:是多少)?|要多少钱|卖多少钱)(?:一[份杯个盒支张本袋只])?", q)
    stock = re.fullmatch(r"(?:有没有|有卖|有|卖|可以(?:买到|买)|能买到)(.+?)(?:卖|出售)?", q)
    target = price[1] if price else stock[1] if stock else ""
    if shop.get("category") and target and (target in (shop["category"], shop["categoryInput"]) or
            any(normalize_name(target) == normalize_name(p["name"]) for p in items)):
        return dict(text="摊主只登记了“" + shop["category"] + "”。编号仅作占位，具体款式和价格请向摊主确认。",
                    source="款式待确认", known=False)
    matches = [p for p in items if normalize_name(target) == normalize_name(p["name"])]
    if not matches and len(target) >= 2 and not re.search(r"\d", target):
        matches = [p for p in items if target in p["name"]]
    if price and len(matches) > 1:
        return dict(interview.clarify("你指的是哪一款？", [p["name"] for p in matches]), clarifyPrice=True)
    if len(matches) != 1:
        return interview.profile_reply(shop, q) or unknown
    p = matches[0]
    if p.get("placeholder"):
        return unknown
    if price:
        return answer_price(p)
    return reply("商品清单中有" + p["name"] + "，" + amount(p) + "。实时库存请向摊主确认。", "商品清单")


def answer_price(p):
    if not p["price"]:
        return dict(text=p["name"] + "没有登记价格，请向摊主确认。", source="商品清单 · 价格待确认", known=False)
    return dict(text=p["name"] + "的标价是 " + amount(p) + "。", source="商品清单", known=True)
