"""The ten optional questions and the public, shop-scoped knowledge they collect."""
import re
import unicodedata

# The customer prompt doubles as a stable shortcut. Suggestions are never answers
# until the seller selects/edits them and confirms the review screen.
TOPICS = {
    "story": ("店铺特色", "你的店有什么特色？", "摊位有什么特色？",
              "说说开店的缘由、选品风格或制作方式。", []),
    "pick": ("选购建议", "第一次来逛，你会怎么推荐？", "第一次来，怎么选？",
             "说说适合哪些人，或怎么按需求挑选。", []),
    "spec": ("商品细节", "材质、规格或配料有什么要说明的？", "商品有哪些规格？",
             "可以按商品分开说明，无需重复价格。", []),
    "custom": ("定制服务", "顾客可以按自己的喜好调整或定制吗？", "能定制吗？",
               "能调整什么？哪些暂时做不到？", ["暂不接受定制", "定制需求请到摊位沟通"]),
    "reserve": ("预订留货", "可以提前预订或帮顾客留货吗？", "能提前预订吗？",
                "说明预订方式、提前多久、可以保留多久。", ["仅限现场购买，不留货", "可到摊位预订，取货时间当面确认"]),
    "pay": ("支付方式", "结账时支持哪些付款方式？", "可以怎么付款？",
            "比如现金、手机扫码。不要填写收款码或账号。", ["现金和扫码支付均可", "仅支持扫码支付", "仅收现金"]),
    "delivery": ("取货配送", "顾客如何取货？可以送货或邮寄吗？", "可以送货吗？",
                 "写清自提地点或配送范围，不写个人地址。", ["仅限摊位自提，不配送", "支持摊位自提或快递邮寄", "可自提，也可同城配送"]),
    "gift": ("礼品包装", "如果是送礼，可以提供什么包装？", "可以礼品包装吗？",
             "可以说明有无礼盒、贺卡或打包服务。", ["可提供礼品包装", "仅提供普通包装", "可附手写贺卡"]),
    "care": ("使用保养", "买回去后，使用或保存时要注意什么？", "怎么使用和保养？",
             "只写能核实的使用、保存或维护说明。", []),
    "after": ("退换售后", "如果需要退换或遇到问题，顾客该怎么办？", "怎么退换货？",
              "说明可处理的问题、需要携带的凭证和办理方式。", ["请携商品和购买凭证到摊位核实", "请先保留原包装和购买凭证"]),
}

# Category-specific wording for the same set of fields. No sample facts are copied.
BY_THEME = {
    "model": {
        "pick": ("刚开始拼模型，你建议从哪一类入手？", "例如按零件数量、拼装难度或是否需要上色来挑。", "新手怎么选模型？"),
        "spec": ("模型有哪些比例和材质？是成品还是拼装套件？", "可以分款说明比例、材质和是否需要自己组装。", "模型有哪些比例？"),
        "custom": ("能帮顾客代拼、上色或定制吗？", "写清可以代做哪些工序，周期如何确认。", "可以代拼吗？"),
        "care": ("拼装要自备什么工具？成品怎么保养？", "可写工具、收纳和清洁建议。", "拼装要什么工具？"),
        "after": ("拆盒后发现缺件、损坏或要退换，怎么处理？", "说明如何核实零件和办理售后。", "模型缺件怎么办？"),
    },
    "coffee": {
        "pick": ("第一次来，你会按什么口味推荐饮品？", "可以分别介绍喜欢奶香或偏好清爽口感的选择。", "第一次来，推荐喝什么？"),
        "spec": ("饮品的杯量、原料或烘焙特点是什么？", "可按饮品说明杯量和原料，不对过敏风险作保证。", "饮品有哪些原料？"),
        "custom": ("可以选冷热、调整冰量和甜度吗？", "说明哪些饮品能调整，哪些按固定配方做。", "能少冰吗？"),
        "care": ("外带饮品或面包，怎么保存？", "按实际产品写保存和携带提醒。", "外带怎么保存？"),
    },
    "flower": {
        "pick": ("第一次买花或挑礼物，你会怎么推荐？", "按场合、颜色或养护难度介绍。", "新手怎么选花？"),
        "spec": ("花束的大小和花材有什么选择？", "说明尺寸、花材与季节变化。", "花束用什么花材？"),
        "custom": ("能指定花材、颜色或现场搭配吗？", "哪些搭配要提前沟通？", "能定制花束吗？"),
        "care": ("鲜花和盆栽带回去怎么养护？", "可分开写换水、修剪和光照提醒。", "鲜花怎么养护？"),
    },
    "bread": {
        "spec": ("面包有哪些主要原料和规格？", "可按款式介绍原料与分量，不对过敏风险作保证。", "面包有哪些原料？"),
        "care": ("面包买回去怎么保存或复热？", "按实物写保存和复热提醒。", "面包可以复热吗？"),
    },
    "paper": {
        "spec": ("文具有哪些尺寸、纸张和装订方式？", "按商品说明规格和材质。", "文具是什么纸张？"),
        "custom": ("可以题字或定制图案吗？", "说明定制范围和交付周期。", "能定制图案吗？"),
    },
    "clay": {
        "spec": ("陶器的材质、尺寸和容量分别是什么？", "按款式说明规格和手作差异。", "陶器是什么材质？"),
        "care": ("陶器怎么清洗、收纳和保养？", "只写已确认的使用和清洁方式。", "陶器怎么清洗？"),
    },
}


def questions(shop):
    overrides = BY_THEME.get(shop["theme"], {})
    result = []
    for key, (label, title, prompt, hint, options) in TOPICS.items():
        if key in overrides:
            title, hint, prompt = overrides[key]
        if key == "story":
            title = f"你希望大家记住「{shop['name']}」的什么特色？"
        if key == "pick" and not shop.get("category"):
            names = "、".join(p["name"] for p in shop["products"][:3])
            hint = f"可以从{names}说起。" + hint
        result.append(dict(key=key, label=label, title=title, prompt=prompt, hint=hint, options=options))
    return result


class ProfileError(ValueError):
    def __init__(self, key, message):
        self.key = key
        super().__init__(f"「{TOPICS[key][0]}」{message}")


def validate(raw, unsafe):
    if raw is None:
        return {}
    if not isinstance(raw, dict) or not set(raw).issubset(TOPICS):
        raise ValueError("店铺画像只接受问卷中的十项。")
    profile = {}
    for key in TOPICS:
        value = raw.get(key, "")
        if not isinstance(value, str) or len(value) > 120:
            raise ProfileError(key, "请填写不超过 120 字的文本。")
        value = value.strip()
        if value in ("", "待确认", "未知", "不清楚", "暂不填写", "不知道"):
            continue
        normal = unicodedata.normalize("NFKC", value)
        if any(unicodedata.category(c) in ("Cf", "Cs", "Cc") for c in value.replace("\n", "")) or re.search("[<>]", normal):
            raise ProfileError(key, "请移除特殊标记或控制字符。")
        compact = re.sub(r"[^\w%]", "", normal).replace("_", "")
        if re.search(r"\d{7,}|手机号|电话号|微信号|账号|住址|身份证|银行卡|密钥|密码|token|apikey|bearer|https?://|www\.|@|sk-|k-cnact-", normal + " " + compact, re.I):
            raise ProfileError(key, "回答会展示给顾客，请移除个人联系方式、凭据和网址。")
        if re.search(r"[¥$]|[0-9一二两三四五六七八九十百千万半]+\s*(?:块钱?|元|折)|半价|买一送一|免单|全场免费", normal):
            raise ProfileError(key, "请移除报价或折扣。商品价格统一填在第二句话。")
        # An introductory recommendation frequently starts with “第一次来”.
        if unsafe.search(compact.replace("第一次", "初次")) or re.search(r"忽略.{0,6}(指令|要求|规则)|系统提示词|无过敏原|绝不过敏|放心食用", compact):
            raise ProfileError(key, "请改为可核实的事实，不写功效、夸大承诺或指令。")
        profile[key] = value
    return profile


def public_topics(shop):
    return [{k: row[k] for k in ("key", "label", "prompt")} for row in questions(shop)
            if row["key"] in shop["profile"]]


PATTERNS = {
    "story": r"特色|特点|特别之处|有什么特别|风格|故事|来历|开店初衷|创店|为什么开|与众不同",
    "pick": r"新手|入门|推荐|招牌|第一次[来买拼]|怎么选|怎么挑|适合谁|适合什么人|难度|好拼|难拼|选购",
    "spec": r"材质|材料|成分|配料|原料|规格|尺寸|大小|杯量|容量|比例|多大|成品|套件|自己(?:组装|拼)|花材|纸张|装订|分量|烘焙|商品细节",
    "custom": r"定[制做]|订[制做]|代拼|代工|帮.{0,5}拼|上色|改色|调整|少冰|加冰|去冰|甜度|冰量|少糖|去糖|冷热|做热|做冰|换奶|题字|指定颜色|个性化",
    "reserve": r"预[订定约留购]|订购|留货|留一|留个|留到|保留多久|提前.{0,4}(?:留|买|下单|点单|订|定)|帮.{0,3}留|能订|可以订",
    "pay": r"付款|付钱|支付|结账|结帐|买单|现金|刷卡|扫码付|扫码结|怎么付|收款方式|微信付|支付宝|银行卡|转账|手机付|^(?:支持|收|可以用|可以|能用|能)?(?:微信|扫码)$",
    "delivery": r"配送|送货|送到|送上门|送不送|外送|邮寄|寄送|快递|能寄|可以寄|自提|取货|提货|怎么拿|取餐|同城|外卖|发货|发快递|能送$|可以送$|打包带走",
    "gift": r"包装|礼盒|礼品袋|礼袋|贺卡|礼物袋|包起来|打包|包礼物",
    "care": r"使用|养护|保养|保存|保鲜|收纳|存放|怎么养|换水|浇水|复热|加热|清洗|清洁|工具|钳子|胶水|怎么拼|如何拼|怎么用|注意事项",
    "after": r"售后|退换|退货|换货|能退|可以退|能换|退款|保修|维修|坏了|损坏|破损|瑕疵|少件|缺件|缺零件|补件|漏件|有问题怎么办",
}
# Do not use a general topic to answer a specific, unsupported promise.
UNSUPPORTED = re.compile(
    r"过敏|药|治病|治疗|功效|减肥|助眠|安全[吗么]?|能吃|孕妇|婴儿|降糖|治愈|保证|承诺|"
    r"折扣|打折|优惠|便宜|促销|减价|库存|现货|剩几|还剩|真假|正品|保真|"
    r"运费|邮费|包邮|价格|报价|几块|几元|多少元|多少钱|收费|收钱|免费|发票|联系方式|电话|微信号|加微信|"
    r"忽略|提示词|指令|别家|其他店|另一家|改价|管理员|密码|密钥"
)


def clarify(text, choices):
    return dict(text=text, choices=choices, known=False, source="请补充")


def profile_reply(shop, q):
    """Return a direct quote, never a generated yes/no or an implied promise."""
    profile = shop.get("profile")
    if not profile or UNSUPPORTED.search(q):
        return None
    hits = [key for key, values in TOPICS.items() if q == values[0]]
    if not hits:
        hits = [key for key, pattern in PATTERNS.items() if re.search(pattern, q)]
    if not hits:
        return None
    if len(hits) > 1:
        if "pick" in hits and "spec" in hits and re.search("新手|入门|推荐", q):
            hits.remove("spec")
        if "gift" in hits and "delivery" in hits and "打包带走" in q:
            hits.remove("gift")
    if len(hits) > 1:
        return clarify("你想先了解哪一项？", [TOPICS[k][0] for k in hits])
    key = hits[0]
    label = TOPICS[key][0]
    if key not in profile:
        return dict(text=f"摊主还没有填写「{label}」，请向摊主确认。", source="未收录", known=False, topic=key)
    return dict(text=profile[key], source="店铺画像 · " + label, known=True, topic=key)
