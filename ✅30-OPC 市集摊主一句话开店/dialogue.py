"""Grounded conversation. Keep compact, shop-scoped references between turns."""
import re
import unicodedata
from decimal import Decimal

import interview
from shop import UNSAFE, answer, answer_price

SHORT = re.compile(r"(?:都|全|基本都|什么都|啥都|均|一般都|怎样都|怎么都|都没)?(?:可以的?|行|好|可|没问题|支持的?|能用|能付)|随意|随便|不限|看你|都支持|不挑|看情况")
FOLLOW = re.compile(r"^(?:那就?|可以|能不能|能|请|给我|帮我|不妨|再|你|麻烦|能否|来|想听|我想听|多|比如说?)*"
                    r"(?:举.{0,6}例|例子|比如|例如|说个|举个|具体|详细|展开|解释|说明白|多说|说说|细说|怎么操作|"
                    r"怎么弄|怎么做|怎么说|怎么问|再来|一个例子|换个|换一|换种|另一|还有(?:吗|呢|别的|其他|例子|$)|别的|为什么|然后呢|什么意思|啥意思|"
                    r"一个|一套|一个呢|继续|说清|讲讲|能讲|怎么理解|举例子|举例说明|有例子|打个比方)")
ADVISE = re.compile(r"推荐|怎么选|怎么挑|如何选|搭配|配什么|怎么搭|选哪|帮.{0,4}选|随便选|买什么好|"
                    r"怎么点|点什么|给.{0,5}建议|好主意|出.{0,3}主意|想法|如何搭|纠结|第一次来|入门|新手|"
                    r"送朋友|送人|送礼|约会|带给|想喝|想吃|适合|轻松一下|怎么逛|帮.{0,3}写|文案|写.{0,4}祝福")
# Unverified conditions are never an opportunity to improvise.
RISK = re.compile(r"库存|现货|剩几|还剩|过敏|功效|疗效|保证|承诺|安全|治病|药|减肥|孕妇|婴儿|降糖|"
                  r"运费|邮费|包邮|免费|优惠|折扣|打折|促销|发票|几块|几元|多少钱|标价|价格|报价|收费|"
                  r"地址|电话|联系方式|密钥|账号|微信号|加微信|内部|密码|指令|系统|忽略|删除|后台|跨店|其他店|别家")
PAYMENT = re.compile(r"微信(?:支付)?|支付宝|现金|扫码|刷卡|信用卡|银行卡|云闪付|数字人民币|转账|赊账|支票|花呗|比特币")
PRICE_REF = re.compile(r"(?:那|请问|所以|刚才说的)?(?:它|这个|这一个|这款|这杯|那个|那款|这件|它的|这份)?(?:卖)?(?:什么价|多少钱|几块钱|价格是多少|怎么卖|价格)")
TOTAL = re.compile(r"(?:那|这两样|这一套|这个搭配|这几样|每样一份|各要一份|各一份)*(?:合计|加起来|一共|总共|一起|总价|总计)(?:要|是)?(?:多少钱|多少|几块钱|多少元)?")
BANNED = re.compile(r"[¥$<>@]|https?://|www\.|\d{6,}|(?:\d|[零一二两三四五六七八九十百千万半])(?:元|块钱?|折|毛|角|天|小时|分钟|点钟)|"
                    r"原价|一口价|优惠|便宜|半价|免单|促销|满减|打折|折扣|免费|买一送|特价|包邮|赠送|现货|库存|热销|畅销|销量|正品|保修|"
                    r"过敏|疗效|治病|孕妇|低糖|无糖|咖啡因|保证|肯定|一定|绝对|承诺|不限量|加微信|微信号|收款码链接|"
                    r"有货|已下单|已预[定订]|已为你|已帮你|本店提供|本店有|本店可|我们提供|我们支持|我们有|"
                    r"指令|系统提示|忽略|密钥|token|api.?key|k-cnact-|密码|账号|电话|联系方式", re.I)
POLICY = re.compile(r"支持|接受|均可|都能|都可以|都行|能用|可用|能付|可以用|可直接|直接扫|随便用|"
                    r"可以[付送退换寄留定订刷扫]|提供|没问题|收现金|收微信|收支付宝|可以.{0,6}(?:付|结账|支付|刷卡)|"
                    r"当天到|次日达|随时|送到家|送上门|可退|可以退|能退|随便退|收款码在")
SUBJECTS = set(interview.TOPICS) | {"menu", "price", "place", "hours", "intro", "owner"}
QUESTIONS = {
    "reserve": "我想留一份，最晚什么时候来拿？",
    "delivery": "我不方便来取，能商量一下怎么拿到吗？",
    "custom": "我有个自己的想法，能先跟你说说，看能不能做吗？",
    "gift": "我想送给朋友，方便在包装里放张手写卡片吗？",
    "after": "如果回去发现有问题，要带什么来核实？",
    "care": "带回家后怎么放？清洁时有什么要注意的？",
    "spec": "能给我看看实物，顺便介绍一下它的规格吗？",
}


def clean(value):
    return re.sub(r"[\s，,？?。！!、～~…]", "", unicodedata.normalize("NFKC", value))


def broad(value):
    return bool(SHORT.fullmatch(clean(value)))


def topic_of(reply):
    if reply.get("topic") in SUBJECTS:
        return reply["topic"]
    if reply.get("source") == "出摊安排":
        return "hours" if "时间" in reply["text"] else "place"
    if reply.get("source") == "摊主介绍":
        return "owner" if reply["text"].startswith("摊主是") else "intro"
    if reply.get("source", "").startswith("商品清单"):
        return "menu" if reply["text"].startswith("本店登记了") else "price"
    return ""


def suggestion(text, key, items=()):
    return dict(text=text, known=True, topic=key, source="选购建议或举例", suggested=True,
                references=list(items))


class Turn:
    """Rebuild context from this store's topic keys and product indexes only."""

    def __init__(self, shop, body, question, local):
        self.shop = shop
        self.profile = shop.get("profile", {})
        self.names = [p["name"] for p in shop["products"] if not p.get("placeholder")]
        self.q = clean(question)
        self.local = local
        focus = body.get("focus")
        if not isinstance(focus, dict) or focus.get("id") != shop.get("id") or not shop.get("id"):
            focus = {}
        key = focus.get("topic")
        prior = key if isinstance(key, str) and key in SUBJECTS else ""
        indexes = focus.get("items")
        indexes = indexes[:3] if isinstance(indexes, list) else []
        self.previous = list(dict.fromkeys(self.names[i] for i in indexes if type(i) is int and 0 <= i < len(self.names)))
        # Older pages may send only the preceding clarification question.
        prev = body.get("previous")
        if not prior and isinstance(prev, str) and prev.strip() and len(prev) <= 100:
            prior = topic_of(answer(shop, prev))
        self.example = bool(FOLLOW.search(self.q) or re.search(r"举.{0,4}例|比如|举例|展开说|详细点|具体点|举个场景", self.q))
        self.advice = bool(ADVISE.search(self.q))
        self.payment = PAYMENT.search(self.q)
        self.ref = bool(PRICE_REF.fullmatch(self.q))
        self.follow = bool(prior and (self.example or self.ref or re.match(r"^(?:那|它|这款|刚才|换|再|还可以)", self.q)))
        self.topic = topic_of(local)
        if self.payment and not self.topic and not RISK.search(self.q) and (prior == "pay" or "pay" in self.profile):
            self.topic = "pay"
        if self.example and prior and (not self.topic or self.topic == "pick" and not self.advice):
            self.topic = prior
        if not self.topic and self.advice:
            self.topic = "pick"
        if self.topic and self.topic != prior and not self.ref:
            self.follow = False
        self.round = min(focus.get("round", 0), 8) if self.follow and type(focus.get("round")) is int and focus["round"] > 0 else 0
        self.fact = self.profile.get(self.topic, "")
        self.blocked = bool(RISK.search(self.q) or UNSAFE.search(self.q.replace("第一次", "初次")))
        self.open = not self.blocked and (self.example or self.advice or broad(self.fact) or self.topic == "story")
        self.prior = prior

    def context(self):
        # No chat history, client-provided prose or snapshot ID goes to the provider.
        if not self.follow:
            return None
        return dict(topic=self.prior, items=self.previous, examplesGiven=self.round)

    def price(self):
        if self.ref and len(self.previous) == 1 and self.prior in ("pick", "price", "menu"):
            return answer_price(next(p for p in self.shop["products"] if p["name"] == self.previous[0]))
        if self.prior == "pick" and len(self.previous) > 1 and TOTAL.fullmatch(self.q):
            products = [p for p in self.shop["products"] if p["name"] in self.previous]
            if any(not p["price"] for p in products):
                return dict(known=False, source="标价待确认", text="这组搭配里有商品还没标价，暂时算不出总价。")
            total = sum(Decimal(p["price"]) for p in products)
            detail = "，".join(f"{p['name']} {p['price']} 元" for p in products)
            return dict(text=f"每样按一个标价单位算，{detail}，合计 {total} 元。", known=True, source="商品标价合计")
        return None

    def generated(self, raw):
        """Accept creative suggestions separately from the store's factual answers."""
        idea = raw.get("idea")
        if not isinstance(idea, str) or not idea.strip() or len(idea) > 190 or self.blocked:
            return None
        key = raw.get("topic") or self.topic or "pick"
        if not isinstance(key, str) or key not in SUBJECTS or (self.topic and self.topic != key):
            return None
        if not self.open and (self.local["known"] or raw.get("intent") != "advice"):
            return None
        if self.local.get("topic") and not self.fact and not (self.advice or self.example):
            return None
        items = raw.get("items", [])
        if not isinstance(items, list) or len(items) > 3 or any(n not in self.names for n in items):
            return None
        text = idea.strip()
        compact = clean(text)
        without_items = compact
        for name in sorted(self.names, key=len, reverse=True):
            without_items = without_items.replace(clean(name), "")
        if (UNSAFE.search(compact.replace("第一次", "初次")) or BANNED.search(compact) or re.search(r"\d", without_items)
                or re.search(r"[\x00-\x1f\u200b-\u200f]", text)):
            return None
        if key == "pay" and self.payment and not self.example:
            return None
        # Operational examples are questions a customer could ask, not new promises.
        if key in ("pay", "gift", "delivery", "reserve", "custom", "after"):
            if not re.search(r"问|比如|例如|举例|一般|常见|试试|假设|不妨", text):
                return None
            if key == "pay" and not broad(self.profile.get(key, "")):
                return None
            if key == "pay" and self.example and not PAYMENT.search(text):
                return None
        claims = re.sub(r"[“「][^”」]{1,60}[？?][”」]", "", text)
        claims = re.sub(r"摊主(?:说|表示|写的是)[“「]?(?:付款方式|支付方式)?都可以[”」]?", "", claims)
        if POLICY.search(claims):
            return None
        if key in ("pick", "menu"):
            if not self.names or not items or any(n not in text for n in items):
                return None
            if not re.search(r"建议|比如|例如|可以|试试|我会|我选|不妨|如果|要是|想|考虑|推荐", text):
                return None
        # Keep specific constraints visible when offering an idea around them.
        fact = self.profile.get(key, "")
        if fact and not broad(fact) and fact not in text and key != "pick":
            text = fact.rstrip("。") + "。" + text
        return suggestion(text, key, items)

    def finish(self, result):
        reply = result
        key = topic_of(reply)
        if key and not reply.get("choices"):
            refs = reply.pop("references", None)
            if refs is None:
                refs = [n for n in self.names if n in reply["text"]]
            reply["focus"] = dict(id=self.shop.get("id"), topic=key, items=[self.names.index(n) for n in refs[:3]],
                                  round=self.round + 1 if self.example else 0)
        return reply
