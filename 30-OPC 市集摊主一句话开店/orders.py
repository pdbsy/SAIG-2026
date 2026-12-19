"""Local pickup requests. The assistant can prepare a draft, never place an order."""
from datetime import datetime, timezone, timedelta
from decimal import Decimal
from itertools import count
import re
import threading
import unicodedata

import pickup
from pickup import windows

CHINA = timezone(timedelta(hours=8))
ORDER = re.compile(r"(?:帮我|给我|我想|我要|麻烦|替我|请|先|能不能|可以|想|要|能)?(?:预[订定留购约]|订购|下单|留货|留一|留两|留[0-9]|订一|订两|订[0-9])|(?:帮|给|替)(?:我|咱).{0,3}留|留.{0,8}(?:个|份|杯|件)|给我来|我要买")
INFO = re.compile(r"怎么预|如何预|预[订定](?:方式|规则|流程|条件|时间|要求)|提前多久|保留多久|(?:能否|能|支持|可以)(?:提前)?(?:预订|预定|预留|留货|预购|预约)(?:吗|么|嘛|不|$)")
LOOKUP = re.compile(r"我的(?:预订|预定|订单)|查.{0,4}(?:订单|预订|预定)|取货码|取货号|订单(?:号|进度|状态)|取消.{0,6}(?:订单|预订|预定|留货)|(?:接单|留好)了?吗")
NO = re.compile(r"不(?:要|想|用|必).{0,3}(?:订|定|留|下单)|别.{0,3}(?:订|留|下单)|取消|忽略|改价|其他店|别家|优惠|折扣|过敏|功效|治疗|库存|多少钱|价格")
CLOSED = re.compile(r"(?:不|没|无|拒绝|暂停|关闭|停售|不可|不能|无法|谢绝).{0,7}(?:预[约订定留购]|留货|订购|留单|留位)|仅限现场|只(?:可|能)?现场|^(?:不|暂不|没有|否|不可|不行|不支持|不可以|不接受|不提供|暂停)[。！! ]*$")
NUM = r"(?:\d+|[零一二两三四五六七八九十百]+)"
QTY = re.compile(r"("+NUM+r")\s*(?:份|个|杯|件|盒|张|本|瓶|束|支|只|袋|盆|条|套|款|斤|卷|碗|串|块)")
STATES = {'pending':'待接单', 'accepted':'已接单', 'declined':'已婉拒', 'cancelled':'已取消', 'picked':'已取货'}
MANAGER = {'pending':('accepted','declined'), 'accepted':('picked','cancelled')}
CUSTOMER = {'pending':('cancelled',), 'accepted':('cancelled',)}


def now():
    return datetime.now(CHINA).replace(second=0, microsecond=0)


def number(s):
    if s.isdigit():
        return int(s)
    digits = "零一二三四五六七八九"
    s = s.replace("两", "二")
    if len(s) == 1 and s in digits:
        return digits.index(s)
    match = re.fullmatch("([一二三四五六七八九]?)十([一二三四五六七八九]?)", s)
    if match:
        return 10 * digits.index(match[1] or "一") + digits.index(match[2] or "零")
    return 0


def reason(shop):
    rule = shop.get("profile", {}).get("reserve", "")
    if CLOSED.search(rule):
        return "摊主说明：“" + rule.rstrip("。") + "”。暂不接受预订。"
    if shop.get("category") or not any(not p.get("placeholder") for p in shop["products"]):
        return "本店还没有登记具体款式，请先向摊主确认。"
    if re.fullmatch("暂停营业|暂停出摊|不出摊|不营业|停业", shop["hours"]):
        return "本店暂停出摊，暂不接受预订。"
    if not pickup.schedule(shop, now().date()):
        return pickup.UNKNOWN
    return ""


def validate_time(shop, value, at, breaks=()):
    if not isinstance(value,str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}",value):
        raise ValueError("请选择取货日期和时间。")
    try:
        chosen = datetime.fromisoformat(value)
    except ValueError:
        raise ValueError("请检查取货日期和时间。") from None
    minute = chosen.hour*60+chosen.minute
    for day in windows(shop,at,breaks):
        if day["date"] == value[:10] and any(a <= minute <= b for a,b in day["ranges"]):
            return
    raise ValueError("取货时间已过或摊主正在休息，请重新选择营业时段。")


def quote(shop, items):
    if not isinstance(items,list) or not 1 <= len(items) <= len(shop["products"]):
        raise ValueError("请至少选一件本店商品。")
    result, seen = [], set()
    total = Decimal(0)
    for item in items:
        if not isinstance(item,dict) or set(item) != {"index","qty"}:
            raise ValueError("只能提交商品编号和数量。")
        i, qty = item["index"], item["qty"]
        if type(i) is not int or not 0 <= i < len(shop["products"]) or i in seen:
            raise ValueError("商品不存在或重复，请重新选择。")
        p = shop["products"][i]
        if p.get("placeholder") or type(qty) is not int or not 1 <= qty <= 99:
            raise ValueError("请选择已登记的款式，每款数量为 1 到 99。")
        seen.add(i)
        result.append({"index":i,"qty":qty,"name":p["name"],"unit":p["unit"],"price":p["price"]})
        if not p["price"]:
            total = None
        elif total is not None:
            total += Decimal(p["price"]) * qty
    return {"items":result, "total":format(total,"f") if total is not None else ""}


def parse_items(shop, q, focus):
    # Prefer a full name; only expand a short name such as 可颂 when it is unique.
    names = [p["name"] for p in shop["products"]]
    found = []
    for i,name in enumerate(names):
        for length in range(len(name), 1, -1):
            parts = [name[j:j+length] for j in range(len(name)-length+1)]
            match = next((part for part in parts if part in q and (part == name or
                          sum(part in other for other in names)==1)),None)
            if match:
                found.append((q.index(match),len(match),i))
                break
        if len(name)==1 and name in q:
            found.append((q.index(name),1,i))
    found.sort(key=lambda row:(row[0],-row[1]))
    unique = []
    for start,length,i in found:
        if not unique or start>=unique[-1][0]+unique[-1][1]:
            unique.append((start,length,i))
    if not unique and isinstance(focus,dict) and focus.get("id")==shop["id"] and re.search("这个|这款|它|刚才那",q):
        ids = focus.get('items')
        if isinstance(ids,list) and len(ids)==1 and type(ids[0]) is int and 0<=ids[0]<len(names):
            unique = [(len(q),0,ids[0])]
    cart = []
    trailing = bool(unique and not QTY.search(q[:unique[0][0]]) and QTY.search(q[unique[-1][0]+unique[-1][1]:]))
    for idx,(start,length,i) in enumerate(unique):
        before = q[unique[idx-1][0]+unique[idx-1][1] if idx else 0:start]
        after = q[start+length:unique[idx+1][0] if idx+1<len(unique) else len(q)]
        counts = QTY.findall(after if trailing else before)
        qty = number(counts[-1]) if counts else 1
        if not 1<=qty<=99:
            return []
        cart.append({"index":i,"qty":qty})
    return cart


def intent(shop,question,focus=None):
    """Only prepare a draft or link. No write, no model request, no personal details."""
    if not isinstance(question,str) or len(question)>100:
        return None
    q = re.sub(r"\s","",unicodedata.normalize("NFKC", question))
    base = dict(engine="local",source="本机预订",known=True)
    if LOOKUP.search(q):
        return dict(base,text="可以在这里查看取货号、接单进度或取消预订。",orders=True)
    if not ORDER.search(q) or NO.search(q) or (INFO.search(q) and not QTY.search(q)):
        return None
    blocked = reason(shop)
    if blocked:
        return dict(base,text=blocked)
    items = parse_items(shop,q,focus)
    cart = quote(shop,items) if items else {"items":[],"total":""}
    message = "帮你列好了，选好取货时间再提交。需要等摊主接单。" if items else "想留哪一款？选好商品和取货时间，我帮你整理预订。"
    return dict(base,text=message,orderDraft=cart)


def pickup_block(shop, row, at, breaks):
    if row["pickup"][:10] != at.date().isoformat():
        return "仅可在预约当天的营业时段取货。"
    if not pickup.is_open(shop, at, breaks):
        return "现在不在可取货时段，休息期间不能取货。"
    return ""


def pickup_reply(shop, q, at, breaks):
    """Answer time-specific pickup questions from the same calendar as checkout."""
    q = re.sub(r"\s+", "", unicodedata.normalize("NFKC", q))
    if (len(q)>100 or NO.search(q) or not re.search("取货|自提|能取|可以取|来取",q)
            or not re.search(r"几点|时间|时候|休息|上班|午休|现在|今天|明天|周|星期|\d[:点]",q)):
        return None
    unavailable = reason(shop)
    if unavailable:
        return unavailable
    requested = re.search(r"(?:周|星期)([一二三四五六日天])", q)
    if requested:
        weekday = pickup.WEEK.index(requested[1].replace("天","日"))
        offset = (weekday-at.weekday()) % 7
        if "下周" in q:
            offset = 7-at.weekday()+weekday
    else:
        offset = 1 if "明天" in q else 0 if re.search("今天|现在", q) else None
    days = windows(shop, at, breaks)
    if not days:
        return "接下来两周暂时没有可取货的营业时段。"
    requested_day = (at.date()+timedelta(days=offset)).isoformat() if offset is not None else None
    day = next((d for d in days if d["date"] == requested_day),None)
    def clock(m):
        return f"{m//60:02d}:{m%60:02d}"
    if requested_day and not day:
        prefix = "这一天没有剩余取货时段。另可选"
    else:
        prefix = "休息时不能取货。"
    day = day or days[0]
    spans = "、".join(clock(a)+"–"+clock(b+1) for a,b in day["ranges"])
    return prefix+day["label"]+"可约 "+spans+"，请在时段结束前到摊。"


class OrderBook:
    def __init__(self):
        self.lock = threading.Lock()
        self.owners = {}
        self.records = {}
        self.breaks = {}
        self.serial = count(1)

    def bind(self, shop_id, user):
        with self.lock:
            self.owners.setdefault(shop_id,user)

    def forget(self, shop_id):
        with self.lock:
            self.owners.pop(shop_id,None)
            self.records.pop(shop_id,None)
            self.breaks.pop(shop_id,None)

    def answer(self, shop, question, focus=None):
        result = intent(shop,question,focus)
        if result:
            return result
        with self.lock:
            off = self.breaks.get(shop["id"],[])
        text = pickup_reply(shop,question,now(),off)
        if text:
            return dict(engine="local",source="本机预订",known=True,text=text)

    def handle(self, action, shop, user, data, at=None):
        at = at or now()
        sid = shop["id"]
        with self.lock:
            off = self.breaks.get(sid, [])
            if action == "options":
                closed = reason(shop)
                return {"closed":closed, "days":[] if closed else windows(shop,at,off), "breaks":off}
            rows = self.records.setdefault(sid,{})
            manager = action in ("manage","update","breaks")
            if manager:
                # The shared local studio owns sample orders as well.
                if action == "manage":
                    self.owners.setdefault(sid,user)
                if self.owners.get(sid) != user:
                    raise ValueError("请从本机摊主后台处理预订。")
            if action == "breaks":
                changes = pickup.check_breaks(data.get("breaks"))
                for row in rows.values():
                    if row["status"] not in ("pending","accepted"):
                        continue
                    when = datetime.fromisoformat(row["pickup"]).replace(tzinfo=CHINA)
                    if when >= at and not pickup.is_open(shop, when, changes):
                        raise ValueError("与取货号 " + row["code"] + " 的时间冲突，请先处理这笔预订。")
                self.breaks[sid] = changes
                return {"breaks": changes}
            if action == "create":
                if reason(shop):
                    raise ValueError(reason(shop))
                key = data.get("request")
                if not isinstance(key,str) or not re.fullmatch(r"[a-f0-9]{32}",key):
                    raise ValueError("请重新核对订单。")
                details = quote(shop,data.get("items"))
                requested = data.get("pickup")
                prior = rows.get((user,key))
                if prior:
                    if prior["items"] != details["items"] or prior["pickup"] != requested:
                        raise ValueError("预订内容已更改，请刷新后核对。")
                    return prior
                validate_time(shop,requested,at,off)
                if len(rows)>=500:
                    raise ValueError("本店演示订单已满，暂时无法接单。")
                order = dict(details, code=f"Q{next(self.serial):04d}", pickup=requested, status="pending",
                             created=at.strftime("%m-%d %H:%M"))
                rows[user,key] = order
                return order
            if action in ("mine","manage"):
                visible = []
                for (owner,_),row in reversed(rows.items()):
                    if not manager and owner != user:
                        continue
                    if row["status"] == "accepted":
                        row = dict(row, pickupBlock=pickup_block(shop, row, at, off))
                    visible.append(row)
                return {"orders":visible, "breaks":off}
            if action not in ("cancel","update"):
                raise ValueError("无效的预订操作。")
            for token,row in rows.items():
                if row["code"]!=data.get("code") or (not manager and token[0]!=user):
                    continue
                status = data.get("status") if manager else "cancelled"
                rules = MANAGER if manager else CUSTOMER
                if status not in rules.get(row["status"],()):
                    raise ValueError("订单状态已变化，请刷新后查看。")
                if status == "picked":
                    message = pickup_block(shop, row, at, off)
                    if message:
                        raise ValueError(message)
                updated = dict(row,status=status)
                rows[token] = updated
                return updated
            raise ValueError("未找到本次预订，请检查店铺和浏览器。")
