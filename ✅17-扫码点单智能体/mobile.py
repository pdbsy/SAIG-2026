"""An opt-in guest-only listener. Never bind the management server to the LAN."""
from http.server import ThreadingHTTPServer
import ipaddress
import json
from pathlib import Path
import secrets
import socket
import ssl
import sys
import threading

PRIVATE = [ipaddress.ip_network(n) for n in ('192.168.0.0/16', '172.16.0.0/12', '10.0.0.0/8')]
TLS_SETTINGS = Path(__file__).with_name('phone-https.json')


def guest_tls():
    """Optional, operator-provided certificate. Never silently downgrade to HTTP."""
    try:
        settings = TLS_SETTINGS.read_text(encoding='utf-8')
    except FileNotFoundError:
        return None
    try:
        data = json.loads(settings)
        paths = [Path(data[field]) for field in ('certificate','private_key')]
        if any(not p.is_absolute() or not p.is_file() or
               p.resolve().is_relative_to(Path(__file__).resolve().parent) for p in paths):
            raise ValueError()
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(*paths,password=lambda:b'')
        return context
    except (ValueError, TypeError, KeyError, OSError, RecursionError) as exc:
        raise ValueError('手机 HTTPS 配置无法使用，请检查证书和路径。') from exc


def is_private(value):
    return any(ipaddress.ip_address(value) in network for network in PRIVATE)


def lan_addresses():
    # Only offer private interface addresses, never the management listener.
    if sys.platform == "win32":
        try:
            entries = socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET, socket.SOCK_STREAM)
            return sorted({row[4][0] for row in entries if is_private(row[4][0])})
        except OSError:
            return []
    try:
        import fcntl
    except ImportError:
        return []
    addresses = []
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        for _, name in socket.if_nameindex():
            if not name.startswith(('en', 'eth', 'wl', 'bridge')):
                continue
            try:
                command = 0xc0206921 if sys.platform == 'darwin' else 0x8915
                info = fcntl.ioctl(sock, command, name.encode()[:15].ljust(40,b'\0'))
                address = socket.inet_ntoa(info[20:24])
                if is_private(address) and address not in addresses:
                    addresses.append(address)
            except OSError:
                continue
    return sorted(addresses, key=lambda ip: not ip.startswith('192.168.'))


class GuestListener(ThreadingHTTPServer):
    # A mobile browser can open six parallel sockets for the page modules.
    request_queue_size = 32

    def __init__(self, shop, address, handler, *, lan_demo=False, resume=None):
        self.shop = shop
        self.active = True
        # A rolling restart may hand over a live invitation in memory. This
        # parameter is internal only. New invitations always rotate the code.
        port,self.code = resume if resume else (0,secrets.token_urlsafe(12))
        # The owner may explicitly request a trusted-LAN mock session. A
        # certificate failure never silently selects the unencrypted mode.
        self.tls = None if lan_demo else guest_tls()
        self.scheme = 'https' if self.tls else 'http'
        super().__init__((address, port), handler)
        self.host = f'{address}:{self.server_port}'
        self.link = f'{self.scheme}://{self.host}/join/{self.code}'
        self.thread = threading.Thread(target=self.serve_forever, args=(.1,), daemon=True)
        self.thread.start()

    def verify_request(self, request, client_address):
        return self.active and (is_private(client_address[0]) or client_address[0] == '127.0.0.1')

    def finish_request(self, request, client_address):
        if self.tls is None:
            return super().finish_request(request, client_address)
        # Handshake in each guest thread, leaving the accept loop free for other phones.
        request.settimeout(8)
        try:
            with self.tls.wrap_socket(request,server_side=True) as secure:
                super().finish_request(secure, client_address)
        except (ssl.SSLError, TimeoutError, ConnectionError):
            pass

    def stop(self):
        self.active = False
        with self.shop.condition:
            self.shop.condition.notify_all()
        self.shutdown()
        self.server_close()
