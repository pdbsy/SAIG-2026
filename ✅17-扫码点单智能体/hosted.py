"""One tenant, one durable SQLite writer. No demo, membership or inference setup."""
from contextlib import closing, contextmanager
import fcntl
import json
import os
from pathlib import Path
import re
import sqlite3
import tempfile
import time

from store import Store, StoreError, _validate_order

ACTIVE_LIMIT = 200
HISTORY_LIMIT = 100
ORDER_ROWS = """SELECT o.id, o.mode, o.items, o.total, o.createdAt, o.receivedAt, s.completedAt
                FROM orders AS o JOIN order_state AS s ON s.order_id=o.id"""
META = "SELECT tenant,project,schema_version,id FROM tenant_meta"


def _sync(folder):
    fd = os.open(folder, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def _identity(db, tenant):
    rows = [tuple(row) for row in db.execute(META)]
    if rows != [(tenant, '17', 1, 1)]:
        raise RuntimeError('商户、应用或版本与数据卷不一致，拒绝加载。')


def _verify(db, tenant):
    _identity(db, tenant)
    if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)] or db.execute('PRAGMA foreign_key_check').fetchone():
        raise RuntimeError('店铺数据完整性校验失败。')
    db.execute('SELECT revision,at_utc,actor,role,operation FROM audit LIMIT 0')
    db.execute(ORDER_ROWS + ' LIMIT 0')
    if db.execute("""SELECT 1 FROM orders o LEFT JOIN order_state s ON o.id=s.order_id
                     WHERE s.customer IS NULL OR (s.completedAt IS NOT NULL AND o.receivedAt IS NULL)
                     LIMIT 1""").fetchone():
        raise RuntimeError('订单与操作记录不匹配。')
    db.row_factory = sqlite3.Row
    Store._menu(db)


def _new_database(path, tenant):
    if any(os.path.lexists(str(path) + suffix) for suffix in ('', '-journal', '-wal', '-shm')):
        raise FileExistsError('存在数据库或恢复日志，拒绝覆盖。')
    with tempfile.TemporaryDirectory(prefix='.new-', dir=path.parent) as tmp:
        staged = Path(tmp) / 'app.sqlite3'
        staged.touch(mode=0o600)
        with closing(sqlite3.connect(staged)) as db, db:
            db.execute('BEGIN IMMEDIATE')
            Store._install_shop(db)
            db.execute("""CREATE TABLE tenant_meta (
                id INTEGER PRIMARY KEY CHECK(id=1), tenant TEXT NOT NULL,
                project TEXT NOT NULL, schema_version INTEGER NOT NULL)""")
            db.execute("INSERT INTO tenant_meta VALUES (1,?,'17',1)", (tenant,))
            db.execute("""CREATE TABLE order_state (
                order_id INTEGER PRIMARY KEY REFERENCES orders(id),
                customer TEXT NOT NULL, completedAt INTEGER)""")
            db.execute("CREATE INDEX by_customer ON order_state(customer,completedAt DESC,order_id DESC)")
            db.execute("CREATE INDEX by_status ON order_state(completedAt DESC,order_id DESC)")
            db.execute("""CREATE TABLE audit (
                revision INTEGER PRIMARY KEY, at_utc TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                actor TEXT NOT NULL, role TEXT NOT NULL, operation TEXT NOT NULL)""")
            _verify(db, tenant)
        with staged.open('rb') as stream:
            os.fsync(stream.fileno())
        os.link(staged, path)
        _sync(path.parent)


def _receipt(row):
    if row is None:
        raise StoreError(404, '未找到该订单。')
    status = ('completed' if row['completedAt'] is not None else
              'accepted' if row['receivedAt'] is not None else 'pending')
    return {**row, 'items': json.loads(row['items']), 'status': status}


def _audit(db, actor, role, operation, **changes):
    payload = json.dumps({'type': operation, **changes}, ensure_ascii=False, allow_nan=False,
                         separators=(',', ':'))
    db.execute("INSERT INTO audit(actor,role,operation) VALUES (?,?,?)", (actor, role, payload))


class HostedStore(Store):
    def __init__(self, directory='/state', notify=None):
        self.notify = notify
        self.tenant = os.environ.get('SAIG_TENANT', '')
        if not re.fullmatch(r'[a-z][a-z0-9-]{1,30}', self.tenant):
            raise ValueError('缺少有效的商户配置。')
        folder = Path(directory)
        self.path = folder / 'app.sqlite3'
        marker = folder / 'provision'
        self.lock = (folder / 'worker.lock').open('a')
        try:
            fcntl.flock(self.lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            if os.path.lexists(marker):
                if (marker.is_symlink() or not marker.is_file() or
                        marker.read_text().strip() != self.tenant + ':17'):
                    raise RuntimeError('开账标志与商户或应用不一致。')
            elif not self.path.exists():
                raise RuntimeError('店铺数据卷缺失，请核查或从备份恢复。')
            if not self.path.exists():
                _new_database(self.path, self.tenant)
            if self.path.is_symlink() or not self.path.is_file():
                raise RuntimeError('店铺数据库必须是普通文件。')
            self.uri = self.path.resolve().as_uri() + '?mode=rw'
            with closing(sqlite3.connect(self.uri, uri=True)) as db:
                _verify(db, self.tenant)
            self.source = self.path.stat()
            if marker.exists():
                marker.unlink()
                _sync(folder)
        except BaseException:
            self.close()
            raise

    def close(self):
        self.lock.close()

    @contextmanager
    def _db(self, write=False):
        # Never let SQLite create a replacement if an open volume goes missing.
        if self.lock.closed or self.path.is_symlink() or not os.path.samestat(self.source, self.path.stat()):
            raise StoreError(503, '店铺数据卷已变化，请联系维护人员。')
        with closing(sqlite3.connect(self.uri, uri=True)) as db, db:
            db.row_factory = sqlite3.Row
            db.execute('PRAGMA foreign_keys=ON')
            db.execute('PRAGMA synchronous=FULL')
            db.execute('BEGIN IMMEDIATE' if write else 'BEGIN')
            _identity(db, self.tenant)
            yield db

    @contextmanager
    def _menu_write(self, actor, operation):
        with self._db(write=True) as db:
            old = {row['id']: row for row in self._menu(db)}
            yield db
            changes = [{'before': old.get(r['id']), 'after': r}
                       for r in self._menu(db) if r != old.get(r['id'])]
            _audit(db, actor, 'owner', operation, changes=changes)
        if self.notify:
            self.notify('menu')

    @staticmethod
    def _get(db, order_id):
        return _receipt(db.execute(ORDER_ROWS + ' WHERE o.id=?', (order_id,)).fetchone())

    def place(self, data, actor):
        _validate_order(data)
        key = data['key'].lower()
        fingerprint = json.dumps([data['mode'], sorted(data['items'], key=lambda line: line['id'])],
                                 sort_keys=True)
        with self._db(write=True) as db:
            prior = db.execute("""SELECT id, request, customer FROM orders JOIN order_state ON order_id=id
                                  WHERE requestKey=?""", (key,)).fetchone()
            if prior:
                if prior['customer'] != actor or prior['request'] != fingerprint:
                    raise StoreError(409, '订单标识已使用，请核对原订单。')
                return self._get(db, prior['id'])
            if db.execute('SELECT COUNT(*) FROM order_state WHERE completedAt IS NULL').fetchone()[0] >= ACTIVE_LIMIT:
                raise StoreError(409, '后厨待办已满，请稍后再试。')
            items, total = self._deduct_stock(db, data)
            created = time.time_ns() // 1_000_000
            order_id = db.execute("""INSERT INTO orders
                (requestKey, request, mode, items, total, createdAt) VALUES (?,?,?,?,?,?)""",
                (key, fingerprint, data['mode'], json.dumps(items, ensure_ascii=False), total, created)).lastrowid
            db.execute("INSERT INTO order_state(order_id,customer) VALUES (?,?)", (order_id, actor))
            order = self._get(db, order_id)
            _audit(db, actor, 'customer', 'order.place', order=order)
        # Only successful commits invalidate other browsers. Retries return inside the transaction.
        if self.notify:
            self.notify('menu', 'orders')
        return order

    def orders(self, customer=None, scope='all'):
        if scope not in ('all', 'history', 'active'):
            raise StoreError(400, '请选择待办或历史订单。')
        clause = ' AND s.customer=?' if customer else ''
        parameters = (customer,) if customer else ()
        result = []
        with self._db() as db:
            if scope != 'history':
                result.extend(_receipt(row) for row in db.execute(
                    ORDER_ROWS + ' WHERE s.completedAt IS NULL' + clause + ' ORDER BY s.order_id ASC LIMIT ?',
                    (*parameters, ACTIVE_LIMIT)))
            if scope != 'active':
                result.extend(_receipt(row) for row in db.execute(
                    ORDER_ROWS + ' WHERE s.completedAt IS NOT NULL' + clause +
                    ' ORDER BY s.completedAt DESC,s.order_id DESC LIMIT ?', (*parameters, HISTORY_LIMIT)))
        return result

    def guest_order(self, order_id, key, customer):
        with self._db() as db:
            return _receipt(db.execute(ORDER_ROWS + ' WHERE o.id=? AND o.requestKey=? AND s.customer=?',
                                       (order_id, key.lower(), customer)).fetchone())

    def transition(self, order_id, action, actor):
        with self._db(write=True) as db:
            order = self._get(db, order_id)
            status = order['status']
            now = time.time_ns() // 1_000_000
            if action == 'ack':
                if status == 'completed':
                    raise StoreError(409, '该订单已经完成。')
                if status == 'accepted':
                    return order
                db.execute("UPDATE orders SET receivedAt=? WHERE id=?", (max(now, order['createdAt']), order_id))
            elif action == 'complete':
                if status == 'pending':
                    raise StoreError(409, '请先接单，备好菜品后再标记完成。')
                if status == 'completed':
                    return order
                db.execute("UPDATE order_state SET completedAt=? WHERE order_id=?",
                           (max(now, order['receivedAt']), order_id))
            else:
                raise StoreError(400, '无效的订单操作。')
            result = self._get(db, order_id)
            _audit(db, actor, 'kitchen', 'order.' + action, order_id=order_id,
                   before=status, after=result['status'], receivedAt=result['receivedAt'],
                   completedAt=result['completedAt'])
        if self.notify:
            self.notify('orders')
        return result
