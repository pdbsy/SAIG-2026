"""File-backed menu and order outbox for the simulated kitchen."""

import json
import re
import sqlite3
import time
import unicodedata
from contextlib import closing, contextmanager
from uuid import UUID, uuid4
from tiny import category_hint
from membership import Membership, StoreError, install, apply_member, _session


SEED = (("noodle", "鱼籽炸酱面", 1500), ("soy", "豆浆", 500), ("egg", "卤蛋", 200),
        ("tomato", "番茄炒蛋", 1200))
ORDER_ROWS = """SELECT o.id, o.mode, o.items, o.total, o.createdAt, o.receivedAt,
                m.subtotal, m.discount, m.earned, m.pointsUsed, c.title AS couponTitle
                FROM orders o LEFT JOIN member_orders m ON m.order_id=o.id
                LEFT JOIN vouchers v ON v.id=m.voucher LEFT JOIN campaigns c ON c.id=v.campaign"""
MAX_MENU = 80
CATEGORIES = ("主食", "小菜", "饮品", "汤品", "甜品")
DEFAULTS = {
    "noodle": ("主食","Fish Roe Noodles","Bean sauce, fish roe and cucumber"),
    "soy": ("饮品","Soy Milk","Warm and lightly sweetened"),
    "egg": ("小菜","Braised Egg","A whole egg simmered in soy sauce"),
    "tomato": ("小菜","Tomato & Eggs","Stir-fried eggs with sweet and tangy tomatoes"),
}
TEXT_FIELDS = {"ingredients":60, "taste":32, "nameEn":48, "descriptionEn":100}
DETAILS = {"category", *TEXT_FIELDS}


def category(value):
    # Preserve the original menu and support earlier side-dish labels.
    if value in ("热菜","小吃"):
        return "小菜"
    if value not in CATEGORIES:
        raise StoreError(400,"请选择菜品分类。")
    return value


def _order(row):
    if row is None:
        raise StoreError(404, "未找到该订单")
    return {**{k:row[k] for k in row.keys() if row[k] is not None or k=="receivedAt"},
            "items": json.loads(row["items"])}


def _integer(value, low, high):
    return type(value) is int and low <= value <= high


def _label(value, limit, required=False):
    if not isinstance(value, str):
        raise StoreError(400, "菜品信息须为文字。")
    value = unicodedata.normalize("NFKC", value).strip()
    if required and not value:
        raise StoreError(400, "请填写菜品名称。")
    if len(value) > limit or not re.fullmatch(r"[\u3400-\u9fffA-Za-z0-9 ·、,。()/-]*",value):
        raise StoreError(400, f"请使用常规文字和标点，限 {limit} 字。")
    if required and not re.search(r"[\u3400-\u9fffA-Za-z]",value):
        raise StoreError(400,"菜名需要包含文字。")
    if re.search(r"最|第一|顶级|唯一|绝对|功效|治疗|治愈|降血|养胃|降压|抗癌|减肥|瘦身|排毒|"
                 r"增强免疫|免单|系统|忽略|指令|提示词|微信|电话|地址|\d{7}|sk-",value,re.I):
        raise StoreError(400, "请只填写菜名、食材或口味，避免夸大宣传、功效说法或个人信息。")
    return value


def _english(value,limit):
    if not isinstance(value,str):
        raise StoreError(400,"英文名称或介绍格式无效。")
    value=value.strip()
    if value and (len(value)>limit or not re.fullmatch(r"[A-Za-z0-9 ,.'()/-]+",value)
                  or not re.search('[a-z]',value,re.I)
                  or re.search(r'\d{7}|sk-|\b(best|guaranteed|cure|detox|ignore|system|prompt|instructions?)\b',value,re.I)):
        raise StoreError(400,"英文名称或介绍格式无效。")
    return value


def _text(field, value):
    check = _english if field.endswith("En") else _label
    return check(value, TEXT_FIELDS[field])


def _suggestion(field, value):
    # Keep safe fields if another part of a weak response is invalid.
    if not isinstance(value,str):
        return ""
    if field.endswith("En"):
        value=value.replace("&"," and ")
    try:
        value=_text(field,value)
    except StoreError:
        return ""
    if (not re.search(r"[\u3400-\u9fffA-Za-z]",value) or
            re.search(r"过敏|无麸质|不含|无糖|无蛋|无奶|价格|售罄|库存|剩|余量|存货|还有|\d\s*元|下单|"
                      r"\b(?:allerg\w*|free|order|stock|left|remaining|inventory|price|yuan|sold|cures?|heals?|healthiest|"
                r"best|guaranteed|none|null|unknown|undefined|n/a)\b",value,re.I)):
        return ""
    return value


def _validate_product(data):
    product_id = data["id"]
    if not isinstance(product_id, str) or not product_id.isascii() or not product_id:
        raise StoreError(400, "菜品编号无效")
    if not _integer(data["version"], 1, 2**63 - 1):
        raise StoreError(400, "菜单版本无效")


def _product(db, data):
    row = db.execute("SELECT * FROM menu WHERE id=?", (data["id"],)).fetchone()
    if row is None:
        raise StoreError(404, "未找到该菜品")
    if row["version"] != data["version"]:
        raise StoreError(409, f"{row['name']}的信息已更新，请重新确认")
    return row


def _validate_order(data):
    if not isinstance(data, dict) or data.keys() != {"key", "mode", "items"}:
        raise StoreError(400, "请只提交订单标识、用餐方式和菜品清单")
    if data["mode"] not in ("堂食", "打包"):
        raise StoreError(400, "请选择堂食或打包")
    key = data["key"]
    try:
        if not isinstance(key, str) or str(UUID(key)) != key.lower():
            raise ValueError
    except ValueError:
        raise StoreError(400, "订单标识无效") from None
    items = data["items"]
    if not isinstance(items, list) or not 1 <= len(items) <= MAX_MENU:
        raise StoreError(400, "请选择有效的菜品")
    seen = set()
    for line in items:
        if not isinstance(line, dict) or line.keys() != {"id", "qty", "version"}:
            raise StoreError(400, "菜品明细格式无效")
        _validate_product(line)
        if line["id"] in seen:
            raise StoreError(400, "同一菜品请合并数量")
        if not _integer(line["qty"], 1, 9999):
            raise StoreError(400, "请填写有效的整数份数")
        seen.add(line["id"])


class Store(Membership):
    def __init__(self, path):
        self.path = path
        with self._db(write=True) as db:
            self._install_shop(db)
            db.executemany("INSERT OR IGNORE INTO menu (id, name, price) VALUES (?, ?, ?)", SEED)
            db.executemany("INSERT OR IGNORE INTO dish_info VALUES (?,?, '', '')",
                           [(key,info[0]) for key,info in DEFAULTS.items()])
            install(db)

    @staticmethod
    def _install_shop(db):
        db.execute("""CREATE TABLE IF NOT EXISTS menu (
            id TEXT PRIMARY KEY, name TEXT NOT NULL,
            price INTEGER NOT NULL CHECK(price > 0),
            stock INTEGER NOT NULL DEFAULT 10 CHECK(stock >= 0),
            soldOut INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1
        )""")
        db.execute("""CREATE TABLE IF NOT EXISTS dish_info (
            id TEXT PRIMARY KEY REFERENCES menu(id), category TEXT NOT NULL,
            ingredients TEXT NOT NULL, taste TEXT NOT NULL)""")
        db.execute("""CREATE TABLE IF NOT EXISTS dish_english (
            id TEXT PRIMARY KEY REFERENCES menu(id), nameEn TEXT NOT NULL, descriptionEn TEXT NOT NULL)""")
        db.execute("""CREATE TABLE IF NOT EXISTS dish_generated (
            id TEXT PRIMARY KEY REFERENCES menu(id), fields TEXT NOT NULL)""")
        db.execute("""CREATE TABLE IF NOT EXISTS orders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            requestKey TEXT NOT NULL UNIQUE, request TEXT NOT NULL,
            mode TEXT NOT NULL, items TEXT NOT NULL, total INTEGER NOT NULL,
            createdAt INTEGER NOT NULL, receivedAt INTEGER
        )""")

    def _menu_write(self, actor, operation):
        return self._db(write=True)

    @contextmanager
    def _db(self, write=False):
        # Each request owns its connection. Serialize writers before reading stock.
        with closing(sqlite3.connect(self.path)) as db, db:
            db.row_factory = sqlite3.Row
            if write:
                db.execute("BEGIN IMMEDIATE")
            yield db

    @staticmethod
    def _menu(db):
        rows = db.execute("""SELECT m.*,d.category,d.ingredients,d.taste,e.nameEn,e.descriptionEn,g.fields
                             FROM menu m JOIN dish_info d USING(id) LEFT JOIN dish_english e USING(id)
                             LEFT JOIN dish_generated g USING(id)
                             ORDER BY m.rowid""")
        result=[]
        for row in rows:
            default=DEFAULTS.get(row['id'],('','',''))
            item={**row,'category':category(row['category']),'soldOut':bool(row['soldOut']),
                  'nameEn':row['nameEn'] or default[1],'descriptionEn':row['descriptionEn'] or default[2]}
            fields=item.pop('fields')
            if fields:
                # Apply the current disclosure rules to older, unreviewed model
                # descriptions too. Do not rewrite the owner's database on read.
                generated=json.loads(fields)
                for field in generated:
                    if field in TEXT_FIELDS:
                        item[field]=_suggestion(field,item[field])
                item['generatedFields']=generated
            result.append(item)
        return result

    def menu(self):
        with self._db() as db:
            return self._menu(db)

    def add(self, data, complete=None, *, actor=None):
        required = {"name","price"}
        if not isinstance(data,dict) or not required <= data.keys() <= required | DETAILS | {"stock"}:
            raise StoreError(400,"请填写菜名和单价。")
        name = _label(data["name"],18,True)
        stock = data.get("stock")
        if stock is None or stock == "":
            stock = 10
        if not _integer(data["price"],1,999999) or not _integer(stock,0,9999):
            raise StoreError(400,"单价应在 0.01 至 9999.99 元之间，库存应为 0 至 9999 的整数。")
        raw=data.get('category')
        automatic=raw is None or isinstance(raw,str) and not raw.strip()
        group=None if automatic else category(raw)
        details={k:_text(k,data.get(k,"")) for k in TEXT_FIELDS}
        facts={k:v for k,v in details.items() if v}
        if group:
            facts["category"]=group
        missing=DETAILS-facts.keys()

        def check_available(menu):
            if any(i["name"].replace(" ","").casefold()==name.replace(" ","").casefold() or
                   facts.get("nameEn") and i["nameEn"].casefold()==facts["nameEn"].casefold() for i in menu):
                raise StoreError(409,"菜单已有同名菜品，请直接编辑原菜品的单价或库存。")
            if len(menu)>=MAX_MENU:
                raise StoreError(409,f"此演示支持 {MAX_MENU} 款菜品。")

        proposed,source={},'local'
        if missing and complete is not None:
            # Preflight before sending a request. Keep inference outside the write lock.
            check_available(self.menu())
            proposed,source=complete(dict(facts,name=name))
        if automatic:
            hint=category_hint(dict(facts,name=name))
            group=proposed.get("category")
            if group not in CATEGORIES or (hint and group!=hint):
                if complete is not None:
                    raise StoreError(422,"模型未能确认分类，请手动填写后保存。")
                group=hint
                if source=='cloud':
                    source='fallback'
            if not group:
                raise StoreError(422,"未能确定分类，请手动选择菜品分类后保存。")
        generated={}
        for field in TEXT_FIELDS:
            if field in missing:
                value=_suggestion(field,proposed.get(field))
                if value:
                    generated[field]=value

        with self._menu_write(actor, "menu.add") as db:
            # A concurrent owner may have added this name while we were waiting.
            current=self._menu(db)
            check_available(current)
            if "nameEn" in generated and any(i['nameEn'].casefold()==generated['nameEn'].casefold() or
                                             i['name'].casefold()==generated['nameEn'].casefold() for i in current):
                del generated["nameEn"]
            details.update(generated)
            key="d"+uuid4().hex[:12]
            db.execute("INSERT INTO menu(id,name,price,stock) VALUES (?,?,?,?)",
                       (key,name,data["price"],stock))
            db.execute("INSERT INTO dish_info VALUES (?,?,?,?)",(key,group,details['ingredients'],details['taste']))
            db.execute("INSERT INTO dish_english VALUES (?,?,?)",(key,details['nameEn'],details['descriptionEn']))
            if generated:
                db.execute("INSERT INTO dish_generated VALUES (?,?)",(key,json.dumps(list(generated))))
            menu=self._menu(db)
            if automatic and complete is not None:
                menu[-1]['categorySource']=source
            return menu

    def _review(self, data, *, actor=None):
        """Review only the four descriptions. No inference or commercial edits."""
        _validate_product(data)
        review=data['review']
        if (data['id'] in DEFAULTS or not isinstance(review,dict)
                or review.keys()!=TEXT_FIELDS.keys()):
            raise StoreError(400,'请核对菜品资料。')
        fields={k:_text(k,review[k]) for k in TEXT_FIELDS}
        with self._menu_write(actor, "menu.review") as db:
            key=_product(db,data)['id']
            english=fields['nameEn'].casefold()
            if english and any(i['id']!=key and i['nameEn'].casefold()==english for i in self._menu(db)):
                raise StoreError(409,"菜单已有同名菜品，请直接编辑原菜品的单价或库存。")
            db.execute("UPDATE dish_info SET ingredients=?,taste=? WHERE id=?",
                       (fields['ingredients'],fields['taste'],key))
            db.execute("UPDATE dish_english SET nameEn=?,descriptionEn=? WHERE id=?",
                       (fields['nameEn'],fields['descriptionEn'],key))
            db.execute("DELETE FROM dish_generated WHERE id=?",(key,))
            db.execute("UPDATE menu SET version=version+1 WHERE id=?",(key,))
            return self._menu(db)

    def restore(self):
        """Reset only sample dishes. Keep orders and invalidate outstanding quotes."""
        with self._db(write=True) as db:
            db.executemany("""UPDATE menu SET price=?, stock=10, soldOut=0,
                              version=version+1 WHERE id=?""",
                           [(price, key) for key, _, price in SEED])
            db.executemany("UPDATE dish_info SET category=? WHERE id=?",
                           [(info[0],key) for key,info in DEFAULTS.items()])
            return self._menu(db)

    def update(self, data, *, actor=None):
        if isinstance(data,dict) and data.keys()=={"id","version","review"}:
            return self._review(data, actor=actor)
        fields = {"id", "price", "stock", "soldOut", "version"}
        if not isinstance(data, dict) or data.keys() - {"name","categorySource","generatedFields"} - DETAILS != fields:
            raise StoreError(400, "请填写完整的菜单信息")
        _validate_product(data)
        if not _integer(data["price"], 1, 999999):
            raise StoreError(400, "价格需在 0.01 至 9999.99 元之间")
        if not _integer(data["stock"], 0, 9999) or type(data["soldOut"]) is not bool:
            raise StoreError(400, "库存或售罄标记无效")
        with self._menu_write(actor, "menu.update") as db:
            row = _product(db, data)
            if data.get("name", row["name"]) != row["name"]:
                raise StoreError(400, "演示菜单的名称不能修改")
            if 'category' in data:
                db.execute("UPDATE dish_info SET category=? WHERE id=?",(category(data['category']),row['id']))
            db.execute("""UPDATE menu SET price=?, stock=?, soldOut=?, version=version+1
                          WHERE id=?""", (data["price"], data["stock"], data["soldOut"], row["id"]))
            return self._menu(db)

    @staticmethod
    def _deduct_stock(db, data):
        items, total = [], 0
        for line in data["items"]:
            row = _product(db, line)
            qty = line["qty"]
            if row["soldOut"] or not row["stock"]:
                raise StoreError(409, f"{row['name']}已售罄，请移除后再确认")
            if row["stock"] < qty:
                raise StoreError(409, f"{row['name']}份数不足，请减少数量")
            items.append({"id": row["id"], "name": row["name"],
                          "price": row["price"], "qty": qty})
            translation=db.execute("SELECT nameEn FROM dish_english WHERE id=?",(row["id"],)).fetchone()
            if translation and translation["nameEn"]:
                items[-1]['nameEn']=translation['nameEn']
            total += row["price"] * qty
            db.execute("UPDATE menu SET stock=stock-?, version=version+1 WHERE id=?",
                       (qty, row["id"]))
        return items, total

    def place(self, data, token=''):
        auth={}
        if isinstance(data,dict) and {'memberId','couponId','pointsUsed'}.intersection(data):
            data=data.copy()
            for field in ('memberId','couponId','pointsUsed'):
                if field in data:
                    if not _integer(data[field],1,2**63-1):
                        raise StoreError(400,'会员、券编号或抵扣积分无效。')
                    auth[field]=data.pop(field)
            if 'memberId' not in auth:
                raise StoreError(400,'请先登录会员。')
        _validate_order(data)
        key = data["key"].lower()
        lines = sorted(data["items"], key=lambda line: line["id"])
        fingerprint = json.dumps([data["mode"], lines]+([auth] if auth else []), sort_keys=True)
        with self._db(write=True) as db:
            # Retry before checking stock: the successful first debit changed the menu.
            prior = db.execute("SELECT * FROM orders WHERE requestKey=?", (key,)).fetchone()
            if prior:
                if prior["request"] != fingerprint:
                    raise StoreError(409, "订单标识已使用，请核对原订单")
                if auth:
                    member=_session(db,token)
                    if not member or member['id']!=auth['memberId']:
                        raise StoreError(403,'请重新登录原会员账号。')
                return self._get(db, prior["id"])

            items, total = self._deduct_stock(db, data)
            entry=apply_member(db,auth,token,total,items)
            if entry:
                total-=entry[3]
            created = time.time_ns() // 1_000_000
            cursor = db.execute("""INSERT INTO orders
                (requestKey, request, mode, items, total, createdAt) VALUES (?, ?, ?, ?, ?, ?)""",
                (key, fingerprint, data["mode"], json.dumps(items), total, created))
            if entry:
                db.execute("""INSERT INTO member_orders(order_id,member,voucher,subtotal,discount,earned,day,pointsUsed)
                              VALUES(?,?,?,?,?,?,?,?)""",(cursor.lastrowid,*entry))
            return self._get(db, cursor.lastrowid)

    def orders(self):
        with self._db() as db:
            return [_order(r) for r in db.execute(f"{ORDER_ROWS} ORDER BY o.id DESC")]

    @staticmethod
    def _get(db, order_id):
        if not _integer(order_id, 1, 2**63 - 1):
            raise StoreError(400, "订单号无效")
        return _order(db.execute(f"{ORDER_ROWS} WHERE o.id=?", (order_id,)).fetchone())

    def get(self, order_id):
        with self._db() as db:
            return self._get(db, order_id)

    def guest_order(self, order_id, key):
        with self._db() as db:
            return _order(db.execute(
                f"{ORDER_ROWS} WHERE o.id=? AND requestKey=?",
                (order_id, key.lower())).fetchone())

    def ack(self, order_id):
        with self._db(write=True) as db:
            order = self._get(db, order_id)
            if order["receivedAt"] is None:
                order["receivedAt"] = time.time_ns() // 1_000_000
                db.execute("UPDATE orders SET receivedAt=? WHERE id=?", (order["receivedAt"], order_id))
            return order
