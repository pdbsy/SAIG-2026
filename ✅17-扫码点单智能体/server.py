"""Local-only demo. Every browser on this computer shares the same mock shop."""
import argparse
from http.cookies import SimpleCookie, CookieError
from mobile import GuestListener, lan_addresses
import json
import mimetypes
import os
from pathlib import Path
import re
import secrets
import shutil
import sqlite3
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

import agent
import providers
from membership import SESSION_SECONDS
from store import Store, StoreError


ROOT = Path(__file__).resolve().parent
STATIC = ROOT / 'static'
DICTATION = ROOT / 'models' / 'web'
DESKTOP_FILES = {'worker.js','vosk.js','zh.tar.gz','en.tar.gz'}
VIEWS = ('/', '/owner', '/kitchen')
HOSTED_ASSETS = {'app.js', 'advice.js', 'art.js', 'language.js', 'qr.js', 'style.css',
                 'appearance.js', 'appearance.css', 'logo.svg', 'af-rule.svg', 'af-frame.svg',
                 'af-crayon-hand.woff2'}
LIMIT = 16 * 1024
DIAGNOSTICS = {
    'validated': '模型回复已通过校验。',
    'unauthorized': '云端授权失败，请检查授权。',
    'forbidden': '云端访问权限不足，请检查授权。',
    'limited': '接口限流或额度不足，请核对额度后稍候再试。',
    'timeout': '模型响应超时，请稍后再试。',
    'busy': '正在处理其他问答，请稍后再试。',
    'invalid': '模型回复未通过点单校验，请稍后再试。',
    'truncated': '模型回复长度不足或超出限制，请稍后再试。',
    'request_rejected': '云端拒绝了模型请求，请核对服务端模型配置。',
    'unavailable': '无法连接所选接口，请检查网络和服务状态。',
    'unconfigured': '服务端未配置有效的模型或授权。'
}


class ModelRequestError(StoreError):
    def __init__(self, reason):
        self.reason = reason if reason in DIAGNOSTICS else 'unconfigured'
        super().__init__(503, '模型请求失败。' + DIAGNOSTICS[self.reason] + '也可直接点选菜单。')


class Shop(ThreadingHTTPServer):
    # Opening the customer, kitchen and owner views can burst past 5 sockets.
    request_queue_size = 32

    # A notification only invalidates the client's view. Reloading the DB
    # after each reconnect also covers missed events and process restarts.
    def __init__(self, port, database, session=None, *, hosted_dir='/state'):
        self.hosted = 'SAIG_TENANT' in os.environ
        self._session = providers.bind({'assistant':'local'}) if self.hosted else session
        self._session_lock = threading.Lock()
        self._diagnostic = ''
        self.guest = None
        self.guest_lock = threading.Lock()
        self.condition = threading.Condition()
        self.revision = {'menu': 0, 'orders': 0, 'config': 0, 'members': 0}
        self.active = True
        if self.hosted:
            from hosted import HostedStore
            self.epoch = secrets.token_urlsafe(24)
            self.daemon_threads = False
            self.store = HostedStore(hosted_dir, self.notify)
        else:
            self.store = Store(database)
        try:
            super().__init__(('127.0.0.1', port), Handler)
        except BaseException:
            if self.hosted:
                self.store.close()
            raise

    def settings(self, guest):
        with self._session_lock:
            settings = agent.config(self._session)
            # Only public display state. The browser never receives the model
            # identifier, credentials, upstream URL or a way to change them.
            public = {k:settings[k] for k in ('provider','ready','maxConcurrent','timeoutMs')}
            if not guest:
                public['diagnostic'] = self._diagnostic
            return public

    def import_assistant(self, data):
        with self._session_lock:
            if data.get('assistant') == 'local':
                raise StoreError(403,'模型助手需配置比赛 API。可直接点选菜单。')
            if self._session or agent.config()['provider']=='cloud':
                raise StoreError(409,'点单助手已锁定，需要更换时请联系维护人员。')
            try:
                profile = providers.bind(data)
            except providers.NotProvisioned:
                raise StoreError(409,'未配置该模型服务，可以直接点选菜单下单。') from None
            except (ValueError, TypeError, RecursionError):
                raise StoreError(400,'无法识别这个文件，请向服务方索取完整的助手设置文件。') from None
            self._session = profile
            self._diagnostic = ''
        self.notify('config')
        return {'imported':True}

    def question(self, body):
        with self._session_lock:
            session = self._session
        diagnostic = None
        try:
            result = ask(self.store, body, session)
            diagnostic = DIAGNOSTICS.get(result['reason'])
            return result
        except ModelRequestError as error:
            diagnostic = DIAGNOSTICS[error.reason]
            raise
        finally:
            with self._session_lock:
                if session is self._session and diagnostic and diagnostic != self._diagnostic:
                    self._diagnostic = diagnostic
                    self.notify('config')

    def add_dish(self,data):
        with self._session_lock:
            session=self._session
        def complete(dish):
            result, source = agent.complete_dish(dish, session)
            if source != 'cloud' and 'category' not in dish:
                raise StoreError(503, '模型分类未成功，请检查授权后重试或手动填写菜品分类。')
            return result, source
        menu=self.store.add(data,complete)
        self.notify('menu')
        return menu

    def mobile(self, change=None):
        with self.guest_lock:
            addresses = lan_addresses()
            if change is not None:
                if set(change) not in ({'address'}, {'address','lanDemo'}) or type(change.get('lanDemo',False))!=bool:
                    raise StoreError(400, '请选择电脑当前的局域网地址。')
                address = change['address']
                if address is not None and address not in addresses:
                    raise StoreError(400, '请选择电脑当前的局域网地址。')
                if self.guest:
                    self.guest.stop()
                    self.guest = None
                if address:
                    try:
                        self.guest = GuestListener(self, address, Handler, lan_demo=change.get('lanDemo',False))
                    except ValueError:
                        raise StoreError(409, '手机 HTTPS 配置无法使用，请检查证书和路径。') from None
                    except OSError as exc:
                        raise StoreError(409, '手机入口未能开启，请检查网络和本地网络权限。') from exc
            return dict(addresses=addresses, link=self.guest.link if self.guest else None)

    def server_close(self):
        if self.hosted:
            with self.condition:
                self.active = False
                self.condition.notify_all()
            super().server_close()
            self.store.close()
            return
        with self._session_lock:
            self._session = None
        with self.guest_lock:
            if self.guest:
                self.guest.stop()
                self.guest = None
        super().server_close()

    def notify(self, *topics):
        with self.condition:
            for topic in topics:
                self.revision[topic] += 1
            self.condition.notify_all()


ANSWER_FIELDS = ('intent','mode','message','items','source','availability','private',
                 'localModel','listed','showTotal','quantities','detailId','byCategory')


def customer_menu(rows):
    """Only menu facts. Neither a stock count nor the reason for unavailability is public."""
    fields = ('id','name','price','version','category','ingredients','taste',
              'nameEn','descriptionEn','generatedFields')
    result=[]
    for row in rows:
        item={k:row[k] for k in fields if k in row}
        # The relay already receives this projection from the guest listener.
        item['soldOut']=bool(row['soldOut'] or row.get('stock') == 0)
        result.append(item)
    return result


def ask(store, body, session=None):
    text, previous = body.get('text'), body.get('previous', [])
    menu = store.menu()
    ids = {i['id'] for i in menu}
    if not isinstance(text, str) or not 1 <= len(text.strip()) <= 240 or len(text) > 240:
        raise StoreError(400, '请输入 1 到 240 字的点单问题。')
    if not isinstance(previous, list) or len(previous) > len(ids):
        raise StoreError(400, '无效的上次推荐。')
    for item in previous:
        if (not isinstance(item, dict) or set(item) != {'id','qty'}
                or not isinstance(item['id'], str) or item['id'] not in ids
                or type(item['qty']) is not int or not 1 <= item['qty'] <= 9999):
            raise StoreError(400, '请重新选择菜品。')
        ids.remove(item['id'])
    result = agent.answer(text.strip(), menu, previous, session, model_required=True)
    if result['source'] in ('fallback', 'mock'):
        raise ModelRequestError(result['reason'])
    if store.menu() != menu:
        raise StoreError(409, '菜单已更新，请再问一次。')
    return result


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        if getattr(self.server, 'hosted', False):
            self.connection.settimeout(10)

    def log_message(self, *args):
        # Do not store questions, tokens or requests.
        pass

    def respond(self, data, status=200, mime='application/json', cookie=None):
        if mime == 'application/json':
            data = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        if cookie is not None:
            self.send_header('Set-Cookie',cookie)
        self.send_header('Content-Type', mime + '; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
        self.send_header('Referrer-Policy','no-referrer')
        self.end_headers()
        self.wfile.write(data)

    def events(self, shop):
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.send_header('Cache-Control', 'no-cache')
        self.end_headers()
        with shop.condition:
            seen = shop.revision.copy()
        self.wfile.write(b'data: sync\n\n')
        while True:
            with shop.condition:
                shop.condition.wait_for(lambda: seen != shop.revision or not getattr(self.server, 'active', True), timeout=12)
                if not getattr(self.server, 'active', True):
                    return
                changed = [k for k, v in seen.items() if shop.revision[k] != v]
                seen = shop.revision.copy()
            if changed and (getattr(shop,'hosted',False) or isinstance(self.server,GuestListener)):
                # Guest browsers never need staff activity names.
                changed=['sync']
            msg = 'data: '+','.join(changed) if changed else ': keepalive'
            self.wfile.write((msg+'\n\n').encode())

    def desktop_asset(self, name):
        # Only the fixed loopback listener can serve these local files. The
        # worker compiles WASM and bindings in its own isolated context.
        if name not in DESKTOP_FILES or not (DICTATION/name).is_file():
            raise StoreError(404,'本机语音组件不可用。')
        with (DICTATION/name).open('rb') as stream:
            self.send_response(200)
            self.send_header('Content-Type','application/javascript' if name.endswith('.js') else 'application/gzip')
            self.send_header('Content-Length',str((DICTATION/name).stat().st_size))
            self.send_header('Cache-Control','private, max-age=86400')
            self.send_header('Cross-Origin-Resource-Policy','same-origin')
            self.send_header('X-Content-Type-Options','nosniff')
            if name=='worker.js':
                self.send_header('Content-Security-Policy',"default-src 'none'; connect-src 'self'; script-src 'unsafe-eval'")
            self.end_headers()
            shutil.copyfileobj(stream,self.wfile)

    def read_body(self, limit=LIMIT):
        if self.headers.get_content_type() != 'application/json':
            raise StoreError(415, '仅支持 JSON。')
        try:
            size = int(self.headers.get('Content-Length', 0))
            if not 1 <= size <= limit:
                raise StoreError(413, '请求大小不合适。')
            self.connection.settimeout(5)
            body = self.rfile.read(size)
            obj = json.loads(body)
            if not isinstance(obj, dict):
                raise ValueError()
            return obj
        except (ValueError, RecursionError, TimeoutError) as err:
            raise StoreError(400, '请求格式不正确。') from err

    def route(self, post):
        guest = isinstance(self.server, GuestListener)
        shop = self.server.shop if guest else self.server
        host, origin = self.headers.get('Host'), self.headers.get('Origin')
        hosts = (self.server.host,) if guest else (f'127.0.0.1:{shop.server_port}', f'localhost:{shop.server_port}')
        scheme = self.server.scheme if guest else 'http'
        if host not in hosts or (origin and origin != scheme+'://'+host):
            raise StoreError(403, '仅供本机同源访问。')
        if getattr(shop,'hosted',False):
            return self.hosted_route(shop, post)
        path = urlsplit(self.path).path
        jar = SimpleCookie()
        try:
            jar.load(self.headers.get('Cookie', ''))
        except CookieError:
            jar.clear()
        token=jar['tao_member'].value if 'tao_member' in jar else ''
        if not re.fullmatch(r'[a-zA-Z0-9_-]{43}',token):
            token=''
        if guest:
            # Listener identity, not the request Host header, determines the role.
            listener = self.server
            if not post and listener.active and path == '/join/'+listener.code:
                self.send_response(302)
                self.send_header('Location', '/')
                self.send_header('Referrer-Policy', 'no-referrer')
                self.send_header('Cache-Control', 'no-store')
                secure = '; Secure' if listener.scheme=='https' else ''
                self.send_header('Set-Cookie', f'saig17={listener.code}; Path=/; HttpOnly; SameSite=Lax{secure}')
                self.end_headers()
                return
            if not listener.active or 'saig17' not in jar or jar['saig17'].value != listener.code:
                raise StoreError(403, '手机链接已失效，请用店主提供的新链接进店。')
            allowed = (path in ('/api/orders', '/api/ask', '/api/ask/local', '/api/member') if post else
                       path in ('/', '/api/events', '/api/menu', '/api/config', '/api/member') or
                       path.startswith('/static/') or re.fullmatch(r'/api/orders/[0-9]{1,18}', path))
            if not allowed:
                raise StoreError(403, '手机端仅可点单及查看自己的订单。')
        db = shop.store
        if path=='/api/member':
            if post and origin!=scheme+'://'+host:
                raise StoreError(403,'请在本店网页中操作。')
            body=self.read_body(512) if post else None
            profile,session=db.account(body,token)
            cookie=None
            if session is not None:
                age=SESSION_SECONDS if session else 0
                secure='; Secure' if scheme=='https' else ''
                cookie=f'tao_member={session}; Path=/api; Max-Age={age}; HttpOnly; SameSite=Strict{secure}'
            if post:
                shop.notify('members')
            return self.respond(profile,cookie=cookie)
        if not post:
            if not guest and path.startswith('/dictation/'):
                return self.desktop_asset(path.removeprefix('/dictation/'))
            if path=='/api/members':
                return self.respond(db.dashboard())
            if path in VIEWS:
                html = (STATIC/'index.html').read_bytes()
                if guest:
                    html = re.sub(b'<nav.*?</nav>', b'', html, flags=re.S).replace(b'<body>', b'<body class="phone">')
                elif path=='/' and all((DICTATION/name).is_file() for name in DESKTOP_FILES):
                    html = html.replace(b'<body>', b'<body data-dictation>')
                if guest and getattr(self.server,'relay',False):
                    html = html.replace(b'<body',b'<body data-relay')
                return self.respond(html, mime='text/html')
            if path == '/api/mobile':
                return self.respond(shop.mobile())
            if path == '/static/af-crayon-hand.woff2':
                return self.respond((STATIC / 'af-crayon-hand.woff2').read_bytes(), mime='font/woff2')
            if re.fullmatch(r'/static/[a-z0-9_-]+\.(?:js|css|svg)', path):
                file = STATIC / Path(path).name
                if file.is_file():
                    return self.respond(file.read_bytes(), mime=mimetypes.guess_type(file.name)[0])
            if path == '/api/events':
                return self.events(shop)
            if path == '/api/menu':
                return self.respond(customer_menu(db.menu()))
            if path == '/api/owner/menu' and not guest:
                return self.respond(db.menu())
            if path == '/api/check':
                return self.respond(agent.offline_checks())
            if path == '/api/config':
                settings=shop.settings(guest)
                return self.respond({k:settings[k] for k in ('provider','ready')} if guest else settings)
            if path == '/api/orders':
                return self.respond(db.orders())
            if match := re.fullmatch(r'/api/orders/(\d{1,18})', path):
                if guest or 'X-Order-Key' in self.headers:
                    return self.respond(db.guest_order(int(match[1]), self.headers.get('X-Order-Key','')))
                return self.respond(db.get(int(match[1])))
        else:
            if path == '/api/assistant/import':
                if guest or origin!='http://'+host:
                    raise StoreError(403,'仅可在本机店主后台导入。')
                return self.respond(shop.import_assistant(self.read_body(128)))
            data = self.read_body()
            if path=='/api/members/issue':
                if origin!=scheme+'://'+host:
                    raise StoreError(403,'仅可在本机店主后台发券。')
                result=db.issue(data)
                shop.notify('members')
                return self.respond(result)
            if path == '/api/mobile':
                if data.get('lanDemo') and origin!='http://'+host:
                    raise StoreError(403,'仅可在本机店主后台开启同网演示。')
                return self.respond(shop.mobile(data))
            if path == '/api/restore':
                result = db.restore()
                shop.notify('menu')
                return self.respond(result)
            if path == '/api/ask' or (guest and path == '/api/ask/local'):
                # The legacy /api/ask/local bridge must never forward visitor questions
                # to a model. ask rejects local suggestions; that route may only
                # return deterministic public menu availability and safety messages.
                result=(shop.question(data) if path == '/api/ask' else
                        ask(db,data,providers.bind({'assistant':'local'})))
                return self.respond({k:result[k] for k in ANSWER_FIELDS if k in result})
            if path == '/api/menu/add':
                return self.respond(shop.add_dish(data))
            if path == '/api/menu':
                result = db.update(data)
                shop.notify('menu')
                return self.respond(result)
            if path == '/api/orders':
                result = db.place(data,token)
                shop.notify('menu', 'orders')
                return self.respond(result)
            if match := re.fullmatch(r'/api/orders/(\d{1,18})/ack', path):
                result = db.ack(int(match[1]))
                shop.notify('orders')
                return self.respond(result)
        raise StoreError(404, '未找到内容。')

    def hosted_route(self, shop, post):
        users = self.headers.get_all('X-Saig-User', [])
        roles = self.headers.get_all('X-Saig-Role', [])
        if (len(users) != 1 or len(roles) != 1 or roles[0] not in ('owner', 'kitchen', 'customer')
                or len(self.headers.get_all('Host', [])) != 1
                or self.headers.get_all('Origin', []) not in ([], ['http://' + self.headers['Host']])):
            raise StoreError(403, '请登录本店授权账号。')
        actor, role = users[0], roles[0]
        prefix = 'guest_' if role == 'customer' else 'staff_'
        if not re.fullmatch(prefix + r'[a-z0-9_]{1,40}', actor):
            raise StoreError(403, '账号与角色不匹配。')
        url = urlsplit(self.path)
        path, db = url.path, shop.store
        if post:
            allowed = ((role == 'owner' and path in ('/api/menu/add', '/api/menu')) or
                       (role == 'customer' and path in ('/api/ask', '/api/orders')) or
                       (role == 'kitchen' and re.fullmatch(r'/api/orders/[0-9]{1,18}/(ack|complete)', path)))
            if not allowed:
                raise StoreError(403, '本店当前角色不提供该操作。')
            if self.headers.get_all('X-Saig-Epoch', []) != [shop.epoch]:
                return self.respond({'code':'stale_epoch','error':'店铺服务已重新启动，请刷新页面再操作。'}, 409)
        if not post:
            if path == '/' or (role in ('owner', 'kitchen') and path == '/' + role):
                html = (STATIC / 'index.html').read_bytes()
                html = html.replace(b'<body>', f'<body data-role="{role}" data-hosted data-epoch="{shop.epoch}">'.encode())
                html = html.replace(b'<link rel="stylesheet" href="/static/members.css">', b'')
                return self.respond(html, mime='text/html')
            if path.startswith('/static/') and path[8:] in HOSTED_ASSETS:
                file = STATIC / path[8:]
                return self.respond(file.read_bytes(), mime=mimetypes.guess_type(file.name)[0] or 'application/octet-stream')
            if path == '/api/config':
                return self.respond({'hosted':True, 'role':role, 'epoch':shop.epoch, 'provider':'local', 'ready':True})
            if path == '/api/events':
                return self.events(shop)
            if path == '/api/menu':
                return self.respond(customer_menu(db.menu()))
            if role == 'owner' and path == '/api/owner/menu':
                return self.respond(db.menu())
            if path == '/api/orders':
                query = parse_qs(url.query, keep_blank_values=True)
                scope = query.get('scope', ['all'])
                if query.keys() - {'scope'} or len(scope) != 1:
                    raise StoreError(400, '请只选择一个订单范围。')
                return self.respond(db.orders(actor if role == 'customer' else None, scope[0]))
            if match := re.fullmatch(r'/api/orders/([0-9]{1,18})', path):
                order_id = int(match[1])
                if role == 'customer':
                    keys = self.headers.get_all('X-Order-Key', [])
                    return self.respond(db.guest_order(order_id, keys[0] if len(keys)==1 else '', actor))
                return self.respond(db.get(order_id))
        elif role == 'owner' and path in ('/api/menu/add', '/api/menu'):
            data = self.read_body()
            result = db.add(data, actor=actor) if path.endswith('/add') else db.update(data, actor=actor)
            return self.respond(result)
        elif role == 'customer' and path == '/api/ask':
            data = self.read_body()
            if not db.menu():
                raise StoreError(409, '店主尚未上架菜品。')
            result = ask(db, data, shop._session)
            return self.respond({k:result[k] for k in ANSWER_FIELDS if k in result})
        elif role == 'customer' and path == '/api/orders':
            return self.respond(db.place(self.read_body(), actor))
        elif role == 'kitchen' and (match := re.fullmatch(r'/api/orders/([0-9]{1,18})/(ack|complete)', path)):
            if self.read_body():
                raise StoreError(400, '请按订单号操作，无需额外字段。')
            return self.respond(db.transition(int(match[1]), match[2], actor))
        raise StoreError(403, '本店当前角色不提供该操作。')

    def do_GET(self):
        try:
            self.route(self.command == 'POST')
        except ModelRequestError as err:
            self.respond({'error':str(err),'model_error':err.reason}, err.status)
        except StoreError as err:
            self.respond({'error':str(err)}, err.status)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (sqlite3.Error, OSError, RuntimeError):
            self.respond({'error':'店铺服务暂不可用，请刷新核对后再试。'}, 503)
        except (ValueError, OverflowError, RecursionError):
            self.respond({'error':'请求内容无效，请核对后重试。'}, 400)

    do_POST = do_GET


def make_server(port, database, session=None, *, hosted_dir='/state'):
    return Shop(port, database, session, hosted_dir=hosted_dir)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='陶仙居点单演示 · 可在店主网页开启手机点单')
    parser.add_argument('--port', default=8717, type=int)
    parser.add_argument('--db', default=ROOT/'demo.sqlite3', type=Path)
    args = parser.parse_args()
    with make_server(args.port, args.db) as server:
        print(f'陶仙居 · http://127.0.0.1:{server.server_port}/   按 Ctrl+C 停止', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
