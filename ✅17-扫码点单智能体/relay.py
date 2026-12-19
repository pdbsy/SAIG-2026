"""Explicit, time-limited HTTPS demo for the guest web page only."""
import argparse
import http.client
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import queue
import re
import secrets
import signal
import ssl
import subprocess
import tempfile
import threading
import time
from urllib.parse import urlsplit

import providers
import server
from mobile import GuestListener, lan_addresses
from store import StoreError

LOCAL = '127.0.0.1'
ASSETS = frozenset('/static/'+name for name in (
    'app.js', 'style.css', 'advice.js', 'art.js', 'language.js', 'logo.svg',
    'speech.js', 'voice-actions.js', 'qr.js','members.js','members.css',
    'appearance.js', 'appearance.css', 'af-crayon-hand.woff2', 'af-frame.svg', 'af-rule.svg'))
ROOT = Path(__file__).resolve().parent


def active_invite(port):
    """The administrative listener is only queried for the current LAN invite."""
    connection = http.client.HTTPConnection(LOCAL, port, timeout=3)
    try:
        connection.request('GET', '/api/mobile')
        response = connection.getresponse()
        if response.status != 200:
            return None
        return json.loads(response.read()).get('link')
    finally:
        connection.close()


class GuestStore:
    """Re-use the live guest listener. No public input selects an upstream URL."""
    def __init__(self, link):
        url = urlsplit(link or '')
        if (url.scheme not in ('http', 'https') or url.hostname not in lan_addresses()
                or url.netloc != f'{url.hostname}:{url.port}'
                or not re.fullmatch('/join/[a-zA-Z0-9_-]{16,48}', url.path)):
            raise ValueError('请在本机店主后台开启手机点单。')
        self.url = url
        self.tls = None
        if url.scheme == 'https':
            self.tls = ssl.create_default_context()
            ca = ROOT/'SAIG17-iPhone.cer'
            if ca.exists():
                self.tls.load_verify_locations(cadata=ca.read_bytes())
        connection = self.connect()
        try:
            connection.request('GET', url.path)
            response = connection.getresponse()
            cookie = SimpleCookie(response.getheader('Set-Cookie', ''))
            if (response.status != 302 or 'saig17' not in cookie or
                    cookie['saig17'].value != url.path.split('/')[-1]):
                raise ValueError('店内手机入口已经更换。')
            self.cookie = 'saig17='+cookie['saig17'].value
        finally:
            connection.close()

    def connect(self):
        if self.tls:
            return http.client.HTTPSConnection(self.url.hostname, self.url.port,
                                               context=self.tls, timeout=5)
        return http.client.HTTPConnection(self.url.hostname, self.url.port, timeout=5)

    def _call(self, path, body=None, key=None, token=''):
        connection = self.connect()
        headers = {'Cookie':self.cookie}
        if token:
            headers['Cookie']+='; tao_member='+token
        if key:
            headers['X-Order-Key'] = key
        if body is not None:
            headers['Content-Type'] = 'application/json'
            headers['Origin'] = f'{self.url.scheme}://{self.url.netloc}'
        try:
            if body is None:
                connection.request('GET', path, headers=headers)
            else:
                connection.request('POST', path, json.dumps(body,ensure_ascii=False).encode(), headers)
            response = connection.getresponse()
            data = json.loads(response.read())
            if response.status != 200:
                raise StoreError(response.status, data.get('error','请重新进店。'))
            if path=='/api/member':
                cookie=SimpleCookie(response.getheader('Set-Cookie',''))
                return data,cookie['tao_member'].value if 'tao_member' in cookie else None
            return data
        except (http.client.HTTPException,OSError,ValueError):
            raise StoreError(503,'店内连接中断，请稍后重试。') from None
        finally:
            connection.close()

    def menu(self):
        return self._call('/api/menu')

    def question(self, data):
        return self._call('/api/ask/local',data)

    def guest_order(self, number, key):
        if not re.fullmatch(r'[a-fA-F0-9-]{36}', key):
            raise StoreError(404,'未找到订单')
        return self._call(f'/api/orders/{int(number)}', key=key)

    def account(self, data=None, token=''):
        return self._call('/api/member',data,token=token)

    def place(self, data, token=''):
        return self._call('/api/orders', data,token=token)


class GuestShop:
    session = providers.bind({'assistant':'local'})

    def __init__(self, store):
        self.store = store

    def settings(self, guest):
        config = server.agent.config(self.session)
        return {k:config[k] for k in ('provider','ready','maxConcurrent','timeoutMs')}

    def question(self, data):
        return self.store.question(data)

    def notify(self, *topics):
        # The original LAN listener notifies the local owner and kitchen.
        pass


class RelayHandler(server.Handler):
    def route(self, post):
        host = self.server.host
        path = urlsplit(self.path).path
        allowed = (path in ('/api/ask','/api/orders','/api/member') if post else (
            path in ('/', '/join/'+self.server.code, '/api/menu', '/api/config','/api/member') or
            path in ASSETS or
            re.fullmatch('/api/orders/[0-9]{1,18}', path)))
        if (not host or not allowed or not self.server.active or
                self.headers.get_all('Host') != [host] or
                (self.server.scheme=='https' and self.headers.get('X-Forwarded-Proto','https')!='https') or
                (post and self.headers.get_all('Origin') != [self.server.scheme+'://'+host])):
            raise StoreError(403,'请使用店主提供的顾客二维码。')
        return super().route(post)


class RelayListener(GuestListener):
    """Only the tunnel client can reach this listener on the loopback address."""
    relay = True
    scheme = 'https'
    tls = None
    host = None

    def __init__(self, store, preview=False):
        self.shop = GuestShop(store)
        self.code = secrets.token_urlsafe(18)
        self.active = True
        ThreadingHTTPServer.__init__(self, (LOCAL, 0), RelayHandler)
        if preview:
            self.host = f'{LOCAL}:{self.server_port}'
            self.scheme = 'http'

    @property
    def invite(self):
        return f'{self.scheme}://{self.host}/join/{self.code}'

    def handle_error(self, request, client_address):
        # Do not propagate request details, even on a tunnel disconnect.
        pass


def start(http):
    threading.Thread(target=http.serve_forever, args=(.15,), daemon=True).start()


class Control(BaseHTTPRequestHandler):
    """A separate, local-only QR display and stop button."""
    def log_message(self, *args):
        pass

    def page(self, body, mime='text/html'):
        self.send_response(200)
        self.send_header('Content-Type',mime+'; charset=utf-8')
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Content-Security-Policy',
            "default-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.headers.get('Host') != self.server.host:
            return self.send_error(403)
        if self.path == '/qr.js':
            return self.page((server.STATIC/'qr.js').read_bytes(),'application/javascript')
        if self.path == '/af-crayon-hand.woff2':
            return self.page((server.STATIC/'af-crayon-hand.woff2').read_bytes(),'font/woff2')
        if self.path == '/af-frame.svg':
            return self.page((server.STATIC/'af-frame.svg').read_bytes(),'image/svg+xml')
        if self.path == '/af-rule.svg':
            return self.page((server.STATIC/'af-rule.svg').read_bytes(),'image/svg+xml')
        if self.path == '/appearance.js':
            return self.page((server.STATIC/'appearance.js').read_bytes(),'application/javascript')
        if self.path == '/show.js':
            return self.page((ROOT/'scan.js').read_bytes(),'application/javascript')
        if self.path == '/status':
            state = self.server.state
            link = self.server.relay.invite if state == 'ready' else None
            return self.page(json.dumps(dict(state=state,link=link)).encode(),'application/json')
        if self.path != '/':
            return self.send_error(404)
        html = (ROOT/'scan.html').read_text().replace('{{preview}}',self.server.preview)
        self.page(html.replace('{{end}}',self.server.until).encode())

    def do_POST(self):
        if (self.path not in ('/stop','/retry') or self.headers.get('Host') != self.server.host
                or self.headers.get('Origin') != 'http://'+self.server.host):
            return self.send_error(403)
        if self.path == '/retry':
            if self.server.state=='offline' and not self.server.stop_event.is_set():
                self.server.state='connecting'
                self.server.retry.set()
            return self.page(b'OK','text/plain')
        self.server.relay.active = False
        self.server.stop_event.set()
        self.page('<meta charset="utf-8"><h2>演示已关闭，原二维码已失效。</h2>'.encode())


def control_server(relay, stop, port, seconds, preview=''):
    http = ThreadingHTTPServer((LOCAL, port), Control)
    http.host = f'{LOCAL}:{http.server_port}'
    http.relay = relay
    http.stop_event = stop
    http.retry = threading.Event()
    http.state = 'connecting'
    http.preview = preview
    http.until = time.strftime('%H:%M',time.localtime(time.time()+seconds))
    return http


def terminate(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=4)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def pipe_lines(stream, events):
    for line in stream:
        if match := re.search(r'https://([a-z0-9-]+\.trycloudflare\.com)\b', line):
            if match[1] != 'api.trycloudflare.com':
                events.put(match[1])
        if 'Registered tunnel connection' in line:
            events.put('ready')
        if 'failed to request quick tunnel' in line.lower():
            events.put('request')
        if 'Failed to dial' in line or 'Unable to establish connection' in line:
            reason = next((s for s in ('timeout','refused','no such host','EOF','reset','certificate','unreachable') if s in line),'unknown')
            events.put('dial/'+reason)
    events.put('end')


def tunnel(relay, binary, home, stop):
    # Only the guest listener is forwarded. No pre-existing provider config,
    # auth or API environment variables are passed to the temporary process.
    address = f'http://{LOCAL}:{relay.server_port}'
    for attempt in range(3):
        if stop.is_set():
            break
        process = subprocess.Popen([str(Path(binary).resolve()),'tunnel','--no-autoupdate',
            '--protocol','http2','--url',address],cwd=home,env={'HOME':home,'PATH':'/usr/bin:/bin'},
            stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
        events = queue.SimpleQueue()
        threading.Thread(target=pipe_lines,args=(process.stdout,events),daemon=True).start()
        ready,host = False,None
        connected = False
        try:
            deadline = time.monotonic()+45
            while time.monotonic()<deadline and not stop.is_set():
                try:
                    event = events.get(timeout=.5)
                except queue.Empty:
                    continue
                if event == 'end':
                    break
                if event == 'ready':
                    ready = True
                elif event == 'request':
                    print('未能申请临时域名。',flush=True)
                elif event.startswith('dial/'):
                    print('尚未连上隧道节点。',event[5:],flush=True)
                else:
                    host = event
                if host and ready:
                    relay.host = host
                    connected = True
                    return process
        finally:
            if not connected:
                terminate(process)
        print(f'临时入口连接尝试 {attempt+1} 未完成。',flush=True)
        stop.wait(1+attempt)
    raise RuntimeError('临时 HTTPS 隧道不可用。')


def verify_public(relay):
    """Only display a QR after an ordinary, certificate-verified HTTPS round trip."""
    host = relay.host
    if not host or not re.fullmatch(r'[a-z0-9-]+\.trycloudflare\.com',host):
        return False

    def get(path, joined=False):
        headers = {'Cookie':'saig17='+relay.code} if joined else {}
        conn = http.client.HTTPSConnection(host,timeout=6)
        try:
            conn.request('GET',path,headers=headers)
            response = conn.getresponse()
            return response.status,response.headers,response.read(256*1024)
        finally:
            conn.close()
    try:
        if get('/api/menu')[0] != 403:
            return False
        status,headers,_ = get('/join/'+relay.code)
        if status!=302 or headers.get('Location')!='/' or 'Secure' not in headers.get('Set-Cookie',''):
            return False
        if 'saig17='+relay.code not in headers['Set-Cookie']:
            return False
        status,_,html = get('/',True)
        if status!=200 or b'data-relay' not in html:
            return False
        if get('/owner',True)[0] != 403 or get('/kitchen',True)[0] != 403:
            return False
        if get('/static/speech.js',True)[2] != (server.STATIC/'speech.js').read_bytes():
            return False
        status,_,menu = get('/api/menu',True)
        return status==200 and isinstance(json.loads(menu),list)
    except (ValueError,OSError,http.client.HTTPException):
        return False


def connect_guest(control, binary, home):
    relay,stop = control.relay,control.stop_event
    while not stop.is_set():
        control.retry.clear()
        relay.code = secrets.token_urlsafe(18)
        process = None
        try:
            process = tunnel(relay,binary,home,stop)
            for _ in range(4):
                if stop.wait(2) or process.poll() is not None:
                    break
                if verify_public(relay):
                    control.state = 'ready'
                    print('HTTPS 顾客入口验证通过，扫码页已就绪。',flush=True)
                    while not stop.wait(.5) and process.poll() is None:
                        pass
                    break
        except (RuntimeError,OSError):
            pass
        finally:
            relay.host = None
            if process is not None:
                terminate(process)
        if not stop.is_set():
            control.state = 'offline'
            print('未接通公网，已停止重试。可以在本机页面重新连接。',flush=True)
            while not stop.is_set() and not control.retry.wait(.5):
                pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--owner-port', type=int, default=8717)
    parser.add_argument('--control-port',type=int,default=0)
    parser.add_argument('--minutes', type=int, default=120)
    parser.add_argument('--cloudflared',required=True,help='cloudflared 客户端路径')
    args = parser.parse_args()
    if not 1<=args.minutes<=120:
        parser.error('请设置 1 到 120 分钟。')
    stop = threading.Event()
    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig,lambda *_:stop.set())
    link = active_invite(args.owner_port)
    store = GuestStore(link)
    if not isinstance(store.menu(),list):
        raise RuntimeError('请检查店内菜单。')
    seconds = args.minutes*60
    end = time.monotonic()+seconds
    with RelayListener(store) as relay, RelayListener(store,preview=True) as preview, \
            control_server(relay,stop,args.control_port,seconds,preview.invite) as control, \
            tempfile.TemporaryDirectory() as home:
        start(relay)
        start(preview)
        start(control)
        worker = threading.Thread(target=connect_guest,args=(control,args.cloudflared,home))
        worker.start()
        try:
            print(f'仅本机扫码和关停 http://{control.host}/ ，至 {control.until}',flush=True)
            while not stop.wait(2) and time.monotonic()<end:
                if active_invite(args.owner_port) != link:
                    break
        finally:
            stop.set()
            relay.active = preview.active = False
            for http in (control,preview,relay):
                http.shutdown()
            worker.join()


if __name__=='__main__':
    try:
        main()
    except (OSError,http.client.HTTPException,StoreError):
        raise SystemExit('连接失败。请检查本机店主后台、手机入口和隧道客户端。') from None
    except (RuntimeError,ValueError) as exc:
        raise SystemExit(str(exc)) from None
