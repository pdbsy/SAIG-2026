"""Shop-local, fictional membership. All money values are integer fen."""
from datetime import date, datetime, timedelta, timezone
import hashlib
import hmac
import json
import re
import secrets
import time
from uuid import UUID

CHINA = timezone(timedelta(hours=8))
SESSION_SECONDS = 12 * 3600
POINT_FEN = 5  # 20 points pay for one yuan.
DEMO = {'he': ('小禾', 0), 'qing': ('阿青', 1)}


class StoreError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def today():
    return datetime.now(CHINA).date()


def next_birthday(md, start):
    for year in range(start.year, start.year+9):
        try:
            result = date.fromisoformat(f'{year}-{md}')
        except ValueError:   # A Feb 29 coupon is only valid on Feb 29.
            continue
        if result >= start:
            return result.isoformat()
    raise StoreError(400, '请填写有效的生日月日。')


def install(db):
    for statement in (
        """CREATE TABLE IF NOT EXISTS members(
            id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
            birthday TEXT NOT NULL, salt BLOB, proof BLOB, demo TEXT UNIQUE,
            notify INTEGER NOT NULL DEFAULT 0)""",
        """CREATE TABLE IF NOT EXISTS member_sessions(
            token TEXT PRIMARY KEY, member INTEGER NOT NULL REFERENCES members(id),
            expires INTEGER NOT NULL)""",
        """CREATE TABLE IF NOT EXISTS campaigns(
            id INTEGER PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
            minimum INTEGER NOT NULL, amount INTEGER NOT NULL, issued TEXT NOT NULL,
            starts TEXT, ends TEXT, UNIQUE(kind,title,starts))""",
        """CREATE TABLE IF NOT EXISTS vouchers(
            id INTEGER PRIMARY KEY, campaign INTEGER NOT NULL REFERENCES campaigns(id),
            member INTEGER NOT NULL REFERENCES members(id), starts TEXT NOT NULL, ends TEXT NOT NULL,
            notified INTEGER NOT NULL, UNIQUE(member,campaign))""",
        """CREATE TABLE IF NOT EXISTS member_orders(
            order_id INTEGER PRIMARY KEY REFERENCES orders(id), member INTEGER NOT NULL REFERENCES members(id),
            voucher INTEGER UNIQUE REFERENCES vouchers(id), subtotal INTEGER NOT NULL,
            discount INTEGER NOT NULL, earned INTEGER NOT NULL, day TEXT NOT NULL)""",
        "CREATE INDEX IF NOT EXISTS member_ledger ON member_orders(member,day)",
        """CREATE TABLE IF NOT EXISTS exchanges(
            voucher INTEGER PRIMARY KEY REFERENCES vouchers(id), dish TEXT NOT NULL REFERENCES menu(id),
            cost INTEGER NOT NULL CHECK(cost>0), version INTEGER NOT NULL,
            createdAt INTEGER NOT NULL, requestKey TEXT NOT NULL UNIQUE)"""
    ):
        db.execute(statement)
    if 'pointsUsed' not in {r['name'] for r in db.execute('PRAGMA table_info(member_orders)')}:
        db.execute('ALTER TABLE member_orders ADD COLUMN pointsUsed INTEGER NOT NULL DEFAULT 0')
    # The same balance is used for display and checked inside each write transaction.
    db.execute("""CREATE VIEW IF NOT EXISTS balances AS SELECT m.id,
        coalesce((SELECT sum(earned-pointsUsed) FROM member_orders WHERE member=m.id),0)
        - coalesce((SELECT sum(x.cost) FROM vouchers v JOIN exchanges x ON x.voucher=v.id
                    WHERE v.member=m.id),0) AS points FROM members m""")
    # A welcome voucher stays in the ledger after redemption. Its presence
    # marks a completed grant even on a later birthday or after a restart.
    missing = db.execute("""SELECT id,birthday FROM members WHERE id NOT IN (
        SELECT v.member FROM vouchers v JOIN campaigns c ON c.id=v.campaign
        WHERE c.kind='welcome')""").fetchall()
    day = today()
    for member in missing:
        _welcome(db,member['id'],member['birthday'],day)


def _has_birthday(db, uid, valid):
    return db.execute("""SELECT 1 FROM vouchers v JOIN campaigns c ON c.id=v.campaign
        WHERE c.kind='birthday' AND v.member=? AND v.starts=?""",(uid,valid)).fetchone()


def _welcome(db, uid, birthday, day):
    """Part of the registration transaction. Group automatic grants by issue day."""
    issued = day.isoformat()
    valid = next_birthday(birthday,day)
    offers = [('welcome','入会礼券',3000,500,issued,date.max.isoformat())]
    if not _has_birthday(db,uid,valid):
        offers.append(('birthday','生日券',1500,300,valid,valid))
    for kind,title,minimum,amount,start,end in offers:
        # Manual birthday campaigns have no common start. For automatic ones
        # only the per-member voucher determines the eligible birthday.
        db.execute("""INSERT OR IGNORE INTO campaigns(kind,title,minimum,amount,issued,starts,ends)
                    VALUES(?,?,?,?,?,?,NULL)""",(kind,title,minimum,amount,issued,issued))
        db.execute("""INSERT INTO vouchers(campaign,member,starts,ends,notified)
                    SELECT id,?,?,?,0 FROM campaigns WHERE kind=? AND title=? AND starts=?""",
                   (uid,start,end,kind,title,issued))


def _hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def _session(db, token):
    if token:
        return db.execute("""SELECT m.id,m.name,m.birthday,m.notify,m.demo
              FROM member_sessions s JOIN members m ON m.id=s.member
              WHERE s.token=? AND s.expires>?""", (_hash(token),int(time.time()))).fetchone()


def _identity(db, data, day):
    action = data.get('action')
    if action == 'demo' and set(data)=={'action','demo'}:
        key = data['demo']
        if not isinstance(key,str) or key not in DEMO:
            raise StoreError(400,'请选择示例会员。')
        name, offset = DEMO[key]
        birthday=(day+timedelta(days=offset)).strftime('%m-%d')
        existing=db.execute('SELECT id FROM members WHERE demo=?',(key,)).fetchone()
        if existing:
            return existing[0]
        uid=db.execute("INSERT INTO members(name,birthday,demo) VALUES(?,?,?)",
                       (name,birthday,key)).lastrowid
        _welcome(db,uid,birthday,day)
        return uid

    expected = {'action','name','pin'}
    if action=='join':
        expected.add('birthday')
    if action not in ('join','login') or set(data)!=expected:
        raise StoreError(400,'请填写会员资料。')
    name,pin=data['name'],data['pin']
    if not isinstance(name,str) or not re.fullmatch(r'[\u3400-\u9fffA-Za-z0-9_-]{1,16}',name):
        raise StoreError(400,'昵称可用 1 至 16 个汉字、字母、数字、横线或下划线。')
    if not isinstance(pin,str) or not re.fullmatch('[0-9]{6}',pin):
        raise StoreError(400,'请填写 6 位数字会员口令。')
    row=db.execute('SELECT * FROM members WHERE name=?',(name,)).fetchone()
    if action=='join':
        if row or name in (m[0] for m in DEMO.values()):
            raise StoreError(409,'该昵称已经使用，请登录或更换昵称。')
        md=data['birthday']
        if not isinstance(md,str) or not re.fullmatch('[0-9]{2}-[0-9]{2}',md):
            raise StoreError(400,'请填写生日月日。')
        next_birthday(md,day)
        salt=secrets.token_bytes(16)
        proof=hashlib.pbkdf2_hmac('sha256',pin.encode(),salt,600000)
        uid=db.execute('INSERT INTO members(name,birthday,salt,proof) VALUES(?,?,?,?)',
                       (name,md,salt,proof)).lastrowid
        _welcome(db,uid,md,day)
        return uid
    salt=row['salt'] if row and row['salt'] else bytes(16)
    proof=hashlib.pbkdf2_hmac('sha256',pin.encode(),salt,600000)
    if not row or not row['proof'] or not hmac.compare_digest(proof,row['proof']):
        raise StoreError(403,'昵称或会员口令不正确。')
    return row['id']


def _vouchers(db, member, now):
    rows=db.execute("""SELECT v.id,c.kind,c.title,c.minimum,c.amount,v.starts,v.ends,v.notified,
                        mo.order_id AS redeemed,x.dish,x.cost,x.createdAt
                 FROM vouchers v JOIN campaigns c ON c.id=v.campaign
                 LEFT JOIN exchanges x ON x.voucher=v.id
                 LEFT JOIN member_orders mo ON mo.voucher=v.id
                 WHERE v.member=? ORDER BY v.id DESC""",(member,))
    result=[]
    for row in rows:
        status=('used' if row['redeemed'] else 'upcoming' if row['starts']>now else
                'expired' if row['ends']<now else 'valid')
        result.append(dict(row,status=status))
    return result


def _balance(db, uid):
    return db.execute('SELECT points FROM balances WHERE id=?',(uid,)).fetchone()[0]


def _average(spent, visits):
    """Round the mean of nonnegative integer fen to the nearest fen, ties up."""
    return (spent + visits//2)//visits if visits else None


def _exchange(db, token, data, day):
    if (set(data)!={'action','memberId','key','id','version'}
            or type(data['memberId'])!=int or type(data['version'])!=int
            or not isinstance(data['id'],str) or not isinstance(data['key'],str)):
        raise StoreError(400,'单品券兑换信息无效。')
    actor=_session(db,token)
    if not actor or actor['id']!=data['memberId']:
        raise StoreError(403,'请先登录会员。')
    try:
        key=str(UUID(data['key']))
        if key!=data['key']:
            raise ValueError()
    except ValueError:
        raise StoreError(400,'兑换标识无效。') from None
    uid=actor['id']
    prior=db.execute("""SELECT v.member,x.dish,x.version FROM exchanges x
                    JOIN vouchers v ON v.id=x.voucher WHERE requestKey=?""",(key,)).fetchone()
    if prior:
        if tuple(prior)!=(uid,data['id'],data['version']):
            raise StoreError(409,'兑换记录已变更，请重新核对。')
        return
    row=db.execute('SELECT * FROM menu WHERE id=?',(data['id'],)).fetchone()
    if not row or row['soldOut'] or not row['stock']:
        raise StoreError(409,'菜品已售罄，请选择其他单品。')
    if data['version']!=row['version']:
        raise StoreError(409,'菜单已更新，请重新核对兑换积分。')
    cost=(row['price']+POINT_FEN-1)//POINT_FEN
    if cost>_balance(db,uid):
        raise StoreError(409,'积分不足，请核对可用积分。')
    # Exchange buys a coupon, not a reservation. Charge stock only at checkout.
    campaign=db.execute("""INSERT INTO campaigns(kind,title,minimum,amount,issued)
                VALUES('item',?,0,?,?)""",(row['name']+'单品券',row['price'],day)).lastrowid
    voucher=db.execute("""INSERT INTO vouchers(campaign,member,starts,ends,notified)
                VALUES(?,?,?,?,0)""",(campaign,uid,day,date.max.isoformat())).lastrowid
    db.execute("""INSERT INTO exchanges(voucher,dish,cost,version,createdAt,requestKey)
                VALUES(?,?,?,?,?,?)""",(voucher,row['id'],cost,row['version'],time.time_ns()//1000000,key))


def _profile(db, token, day):
    member=_session(db,token)
    if not member:
        return {'member':None,'today':day}
    uid=member['id']
    ledger=[dict(r,items=json.loads(r['items'])) for r in db.execute("""SELECT o.id,o.createdAt,o.total,o.mode,o.receivedAt,o.items,
        mo.subtotal,mo.discount,mo.earned,mo.pointsUsed,c.title AS couponTitle FROM member_orders mo JOIN orders o ON mo.order_id=o.id
        LEFT JOIN vouchers v ON mo.voucher=v.id LEFT JOIN campaigns c ON c.id=v.campaign
        WHERE mo.member=? ORDER BY o.id DESC""",(uid,))]
    return dict(today=day,member=dict(member),coupons=_vouchers(db,uid,day),orders=ledger,
                points=_balance(db,uid),pointFen=POINT_FEN)


def _offer(data, now):
    kind=data.get('kind')
    fields={'kind','minimum','amount'}
    if kind=='holiday':
        fields.update(('title','starts','ends'))
    if set(data)!=fields or kind not in ('birthday','holiday'):
        raise StoreError(400,'请选择生日券或节日券。')
    minimum,amount=data['minimum'],data['amount']
    if type(amount)!=int or type(minimum)!=int or not 1<=amount<=minimum<=999999:
        raise StoreError(400,'减免金额须大于零且不超过使用门槛，门槛不超过 9999.99 元。')
    if kind=='birthday':
        return '生日券',None,None
    title=data['title']
    if not isinstance(title,str) or not re.fullmatch(r'[\u3400-\u9fffA-Za-z0-9·_-]{1,18}',title):
        raise StoreError(400,'请填写节日名称，最多 18 字。')
    start,end=data['starts'],data['ends']
    try:
        if any(not isinstance(v,str) or not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}',v)
               for v in (start,end)):
            raise ValueError()
        if date.fromisoformat(start)<now or date.fromisoformat(end)<date.fromisoformat(start):
            raise ValueError()
    except ValueError:
        raise StoreError(400,'请填写有效日期。生效日不能早于今天，截止日不能早于生效日。') from None
    return title,start,end


class Membership:
    def account(self, data=None, token=''):
        """Return a profile plus an optional session cookie value, never the login secret."""
        day=today()
        with self._db(write=data is not None) as db:
            if data is None:
                db.execute('BEGIN')
                return _profile(db,token,day.isoformat()),None
            if data.get('action')=='exchange':
                _exchange(db,token,data,day.isoformat())
                return _profile(db,token,day.isoformat()),None
            if data.get('action')=='notify' and set(data)=={'action','enabled'}:
                actor=_session(db,token)
                if not actor or type(data['enabled'])!=bool:
                    raise StoreError(403,'请先登录会员。')
                db.execute('UPDATE members SET notify=? WHERE id=?',(data['enabled'],actor['id']))
                if not data['enabled']:
                    db.execute('UPDATE vouchers SET notified=0 WHERE member=?',(actor['id'],))
                return _profile(db,token,day.isoformat()),None
            db.execute('DELETE FROM member_sessions WHERE token=? OR expires<=?',(_hash(token),int(time.time())))
            if data=={'action':'logout'}:
                return _profile(db,'',day.isoformat()),''
            member=_identity(db,data,day)
            token=secrets.token_urlsafe(32)
            db.execute('INSERT INTO member_sessions VALUES(?,?,?)',
                       (_hash(token),member,int(time.time())+SESSION_SECONDS))
            return _profile(db,token,day.isoformat()),token

    def issue(self,data):
        with self._db(write=True) as db:
            day=today()
            title,start,end=_offer(data,day)
            members=db.execute('SELECT id,birthday,notify FROM members').fetchall()
            if not members:
                raise StoreError(409,'还没有会员，请先在顾客页自愿入会。')
            kind=data['kind']
            if kind=='holiday' and db.execute("""SELECT 1 FROM campaigns
                WHERE kind='holiday' AND title=? AND starts=?""",(title,start)).fetchone():
                raise StoreError(409,'此节日及生效日已发过券，请查看发券记录。')
            batch=db.execute("""INSERT INTO campaigns(kind,title,minimum,amount,issued,starts,ends)
                 VALUES(?,?,?,?,?,?,?)""",(kind,title,data['minimum'],data['amount'],day.isoformat(),start,end)).lastrowid
            sent=0
            for member in members:
                valid=start or next_birthday(member['birthday'],day)
                if kind=='birthday' and _has_birthday(db,member['id'],valid):
                    continue
                db.execute("""INSERT INTO vouchers(campaign,member,starts,ends,notified)
                    VALUES(?,?,?,?,?)""",(batch,member['id'],valid,end or valid,member['notify']))
                sent+=1
            if not sent:
                raise StoreError(409,'会员本次生日券均已发放，没有重复发券。')
            return dict(sent=sent,skipped=len(members)-sent)

    def dashboard(self):
        with self._db() as db:
            db.execute('BEGIN')
            day=today().isoformat()
            members=[dict(row) for row in db.execute("""SELECT m.id,m.name,m.birthday,m.demo,count(mo.order_id) AS visits,
                b.points,coalesce(sum(o.total),0) AS spent,
                max(mo.day) AS latest FROM members m JOIN balances b ON b.id=m.id
                LEFT JOIN member_orders mo ON mo.member=m.id
                LEFT JOIN orders o ON o.id=mo.order_id GROUP BY m.id ORDER BY visits DESC,m.id""")]
            batches=[dict(row) for row in db.execute("""SELECT c.*,c.ends IS NULL AND c.starts IS NOT NULL AS automatic,
                count(v.id) AS sent,count(mo.order_id) AS redeemed
                FROM campaigns c JOIN vouchers v ON v.campaign=c.id LEFT JOIN member_orders mo ON mo.voucher=v.id
                WHERE c.kind!='item' GROUP BY c.id ORDER BY c.id DESC""")]
            buyers=sum(member['visits']>=1 for member in members)
            repeat=sum(member['visits']>=2 for member in members)
            for member in members:
                member['average']=_average(member['spent'],member['visits'])
            visits=sum(member['visits'] for member in members)
            spent=sum(member['spent'] for member in members)
            return dict(today=day,members=members,batches=batches,buyers=buyers,repeat=repeat,
                        visits=visits,spent=spent,average=_average(spent,visits),
                        rate=round(100*repeat/buyers,1) if buyers else None)


def apply_member(db, auth, token, total, items):
    if not auth:
        if _session(db,token):
            raise StoreError(409,'会员登录已变更，请返回菜单重新确认。')
        return None
    actor=_session(db,token)
    if not actor or actor['id']!=auth['memberId']:
        raise StoreError(409,'会员登录已变更，请返回菜单重新确认。')
    day=today().isoformat()
    discount=0
    voucher=auth.get('couponId')
    if voucher is not None:
        match=next((c for c in _vouchers(db,actor['id'],day) if c['id']==voucher),None)
        if not match or match['status']!='valid':
            raise StoreError(409,'优惠券已使用或不在有效期内，请重新选择。')
        if match['kind']=='item':
            dish=next((i for i in items if i['id']==match['dish']),None)
            if not dish:
                raise StoreError(409,'餐单中没有对应单品，请重新选券。')
            discount=dish['price']
        elif total<match['minimum']:
            raise StoreError(409,'餐单金额未达到用券门槛。')
        else:
            discount=match['amount']
    used=auth.get('pointsUsed',0)
    if used:
        if used>_balance(db,actor['id']):
            raise StoreError(409,'积分不足，请核对可用积分。')
        if used*POINT_FEN>total-discount:
            raise StoreError(409,'积分抵扣不能超过应付金额。')
        discount+=used*POINT_FEN
    return (actor['id'],voucher,total,discount,(total-discount)//100,day,used)
