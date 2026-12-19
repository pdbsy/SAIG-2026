"""Bagong House demo. Python standard library only."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from uuid import uuid4

import qwen

STATIC = Path(__file__).resolve().parent / 'static'
CATALOG = json.loads((STATIC / 'catalog.json').read_text(encoding='utf-8'))


def photo_record(key, photo):
    """The same caption supplies the gallery, the model and the answer citation."""
    return {
        'id': 'P' + key, 'source': 'P', 'category': 'amenities', 'photo': int(key),
        'hidden': True, 'album': True,
        'locator': {'zh': '酒店相册', 'en': 'Hotel gallery'},
        'question': {'zh': photo['zh'], 'en': photo['en']},
        'answer': {
            'zh': f"这是酒店公开相册中的{photo['zh']}，点开照片可以放大查看。",
            'en': f"Here’s a photo of {photo['subject']} from the hotel’s gallery. Select the image to enlarge it."
        }
    }


CATALOG['items'].extend(photo_record(key, photo) for key, photo in CATALOG['photos'].items())
ITEMS = {item['id']: item for item in CATALOG['items']}
TICKET_LIFETIME = 180
CHAT_IDLE = 1800
TICKET_RETENTION = 600
LANGUAGES = {'zh', 'en'}
CATEGORIES = {item['id'] for item in CATALOG['categories']} | {'general'}
TICKETS = {}
TICKET_LOCK = threading.Lock()
PHOTO_ROUTES = {f'/gallery/{key}.jpg': STATIC.parent / 'gallery' / f'{key}.jpg' for key in CATALOG['photos']}
STATIC_ROUTES = {'/streets.json': ('streets.json', 'application/json'),'/main': ('index.html', 'text/html'),
          '/frontdesk': ('index.html', 'text/html'), '/desk.js': ('desk.js', 'text/javascript'),
          "/af-crayon-hand.woff2": ("af-crayon-hand.woff2", "font/woff2"), "/af-frame.svg": ("af-frame.svg", "image/svg+xml"), "/af-rule.svg": ("af-rule.svg", "image/svg+xml"),
          "/appearance.js": ("appearance.js", "text/javascript"), "/appearance.css": ("appearance.css", "text/css"),
          '/app.js': ('app.js', 'text/javascript'),
                 '/travel.js': ('travel.js', 'text/javascript'), '/metro.json': ('metro.json', 'application/json'),
                 '/style.css': ('style.css', 'text/css')}


def requested_photo(question):
    """A conservative cross-check for a single, explicit gallery subject."""
    rules = CATALOG['photoRequest']
    if not re.search(rules['ask'], question, re.I) or re.search(rules['exclude'], question, re.I):
        return None
    target = re.split(rules['subject'], question, flags=re.I)[-1]
    matches = ['P' + key for key, photo in CATALOG['photos'].items() if re.search(photo['match'], target, re.I)]
    return matches[0] if len(matches) == 1 else None


def answer_for(language, question, previous=None):
    """Only a validated model selection can produce a guest answer."""
    if not qwen.available():
        raise qwen.Unavailable('disabled')
    parts, handoff = qwen.generate(ITEMS, question, language, previous or [])
    photo = requested_photo(question)
    if parts and photo and photo not in parts and all(
            ITEMS[k].get('album') or ITEMS[k].get('photo') == ITEMS[photo]['photo'] for k in parts):
        raise qwen.Unavailable('invalid')
    # De-duplicate travel suggestions without inventing or adding an answer.
    if any(ITEMS[k].get('city') for k in parts):
        remove = {'T01', 'T03'} if 'T02' in parts or 'BUS' in parts else set()
        if any(k in parts for k in ('NOODLES', 'BEEF', 'SWEET')):
            remove.update(('N04', 'N03'))
            if not re.search(r'小酒馆|bistro|marchand', question, re.I):
                remove.add('BISTRO')
        parts = {k: v for k, v in parts.items() if k not in remove}
    engine = 'cloud' if parts else 'insufficient'
    if not parts:
        # An explicit out-of-scope result is distinct from a model/network failure.
        parts = {'UNKNOWN': ITEMS['UNKNOWN']['answer'][language]}
        handoff = True
    elif all(ITEMS[k].get('city') or ITEMS[k].get('album') for k in parts):
        handoff = False
    first = next(iter(parts))
    primary = ITEMS[first]
    return {'id': first, 'category': primary['category'], 'text': '\n'.join(parts.values()),
            'parts': [{'id': code, 'text': answer} for code, answer in parts.items()],
            'source': primary.get('source'), 'locator': primary.get('locator', {}).get(language),
            'handoff': handoff or any(ITEMS[k].get('handoff') for k in parts),
            'limited': any(bool(ITEMS[k].get('limited')) for k in parts),
            'engine': engine, 'model': qwen.MODEL}


CONFIRM_SECONDS = 30
ACTIVE = {'waiting', 'accepted', 'confirming'}
DESK_VISIBLE = ACTIVE | {'resolved'}
TOPICS = {c['id']: {k: c[k] for k in LANGUAGES} for c in CATALOG['categories']}
TOPICS['general'] = {'zh': '住客咨询', 'en': 'Guest enquiry'}


def finish_translations(ticket):
    for index, message in enumerate(ticket.get('messages', [])):
        translation = message.get('translation', {})
        if translation.get('state') == 'pending':
            ticket['messages'][index] = {**message, 'translation': {**translation, 'state': 'unavailable'}}
            ticket['revision'] += 1


def clean_tickets(now):
    for ticket_id, ticket in list(TICKETS.items()):
        status = ticket['status']
        if status == 'waiting' and now - ticket['created'] >= TICKET_LIFETIME:
            ticket.update(status='expired', updated=now)
            finish_translations(ticket)
        elif status == 'confirming' and now >= ticket['confirm_deadline']:
            ticket.update(status='resolved', resolved_by='timeout', updated=now)
            finish_translations(ticket)
        elif status == 'accepted' and now - ticket['updated'] >= CHAT_IDLE:
            ticket.update(status='ended', updated=now)
            finish_translations(ticket)
        elif status not in ACTIVE and now - ticket['updated'] >= TICKET_RETENTION:
            del TICKETS[ticket_id]


def name_connection(key, question, category):
    # No network I/O inside the queue lock. A slow model cannot block pickup.
    try:
        title = qwen.connection_title(question, TOPICS[category]['zh'], CATALOG['guards'])
    except (qwen.Unavailable, ValueError):
        title = None
    with TICKET_LOCK:
        ticket = TICKETS.get(key)
        if ticket and ticket['status'] in ACTIVE:
            if title:
                ticket['title'] = title
            ticket['naming'] = 'qwen' if title else 'unavailable'


TRANSLATORS = ThreadPoolExecutor(max_workers=2, thread_name_prefix='hotel-translation')
TRANSLATION_SLOTS = threading.BoundedSemaphore(24)


def translate_in_background(key, index, target):
    try:
        with TICKET_LOCK:
            ticket = TICKETS.get(key)
            if not ticket or ticket['status'] not in ACTIVE:
                return
            original = ticket['messages'][index]
        try:
            result = qwen.translate_message(original['text'], target, CATALOG['guards'])
            translation = {'state': 'qwen', 'target': target, 'text': result}
        except (qwen.Unavailable, ValueError):
            translation = {'state': 'unavailable', 'target': target}
        with TICKET_LOCK:
            ticket = TICKETS.get(key)
            if ticket and ticket['status'] in ACTIVE and ticket['messages'][index] is original:
                # Replace, rather than mutate, so in-flight JSON snapshots stay consistent.
                ticket['messages'][index] = {**original, 'translation': translation}
                ticket['revision'] += 1
    finally:
        TRANSLATION_SLOTS.release()


def translate_if_needed(ticket, message):
    text = message['text']
    chinese = bool(re.search(r'[一-鿿]', text))
    english = bool(re.search(r'[a-zA-Z]', text))
    if message['from'] == 'guest':
        if not english or (chinese and len(re.findall('[a-zA-Z]+', text)) < 3):
            return
        # Also covers starting an empty call in Chinese and then writing in English.
        ticket['language'] = 'en'
        target = 'zh'
    elif ticket['language'] == 'en' and chinese:
        target = 'en'
    else:
        return
    if qwen.available() and TRANSLATION_SLOTS.acquire(blocking=False):
        message['translation'] = {'state': 'pending', 'target': target}
        TRANSLATORS.submit(translate_in_background, ticket['id'], len(ticket['messages']) - 1, target)
    else:
        message['translation'] = {'state': 'unavailable', 'target': target}


def add_message(ticket, sender, text, now):
    ticket['messages'].append({'from': sender, 'text': text, 'at': int(time.time() * 1000)})
    ticket['updated'] = now
    translate_if_needed(ticket, ticket['messages'][-1])
    if sender != 'guest' or ticket['naming'] != 'untitled':
        return
    if re.fullmatch(r'(你好|您好|在吗|人工|转人工|联系前台|前台|hello|hi|help|front desk)[！!？?。,.， ]*', text, re.I):
        return
    ticket['naming'] = 'unavailable'
    if qwen.available():
        ticket['naming'] = 'pending'
        threading.Thread(target=name_connection, args=(ticket['id'], text, ticket['category']), daemon=True).start()


def ticket_view(ticket, desk=False, summary=False):
    data = {k: ticket[k] for k in ('category', 'language', 'status', 'number')}
    data['id'] = ticket['desk_id' if desk else 'id']
    data['revision'] = ticket['revision']
    if desk:
        data['continued'] = ticket.get('continued', False)
    if ticket['status'] == 'confirming':
        data['confirmUntil'] = ticket['confirm_until']
    if ticket['status'] == 'resolved':
        data['resolvedBy'] = ticket['resolved_by']
    data['translationMode'] = 'qwen' if ticket['language'] == 'en' else None
    if desk:
        data.update(title=ticket['title'], naming=ticket['naming'], count=len(ticket['messages']),
                    last=ticket['messages'][-1] if ticket['messages'] else None)
    if not desk:
        data['awaitingTopic'] = ticket['naming'] == 'untitled'
    if not summary:
        data['messages'] = ticket['messages'].copy()
    return data


def find_ticket(key, desk):
    if desk:
        return next((t for t in TICKETS.values() if t['desk_id'] == key), None)
    return TICKETS.get(key)


def handle_ticket(path, payload):
    """Called with TICKET_LOCK held. Distinct public desk and private guest IDs."""
    now = time.monotonic()
    clean_tickets(now)
    create = path == '/api/tickets'
    desk = path.startswith('/api/frontdesk/')
    action = payload.get('action')
    error = (400, {'error': 'invalid_request'})
    if create:
        if (not {'category', 'language'} <= payload.keys() <= {'category', 'language', 'mode', 'text'}
                or payload['category'] not in CATEGORIES or payload['language'] not in LANGUAGES
                or payload.get('mode', 'cloud') != 'cloud'):
            return error
    elif action == 'message':
        if set(payload) != {'action', 'text'}:
            return error
    elif set(payload) != {'action'} or action not in ({'accept', 'confirm', 'resume', 'end'} if desk else {'cancel', 'continue', 'resolve', 'end'}):
        return error
    if 'text' in payload:
        try:
            qwen.normalize_question(payload['text'], CATALOG['guards'])
            text = ' '.join(payload['text'].split())
        except ValueError:
            return 422, {'error': 'private_or_invalid'}
    if create:
        if len(TICKETS) >= 100:
            return 503, {'error': 'queue_full'}
        category = payload['category']
        desk_id = uuid4().hex
        ticket = {'id': uuid4().hex, 'desk_id': desk_id, 'number': desk_id[:6].upper(),
                  'category': category, 'language': payload['language'], 'status': 'waiting',
                  'revision': 0, 'title': TOPICS[category],
                  'naming': 'untitled', 'messages': [], 'created': now, 'updated': now}
        TICKETS[ticket['id']] = ticket
        if 'text' in payload:
            add_message(ticket, 'guest', text, now)
        return 201, ticket_view(ticket)
    ticket = find_ticket(path.split('/', 3)[-1], desk)
    if not ticket:
        return 404, {'error': 'ticket_not_found'}
    status = ticket['status']
    if action == 'accept' and status == 'waiting':
        ticket.update(status='accepted', updated=now)
    elif action == 'confirm' and status == 'accepted':
        ticket.update(status='confirming', updated=now, continued=False, confirm_deadline=now+CONFIRM_SECONDS,
                      confirm_until=int((time.time()+CONFIRM_SECONDS)*1000))
    elif action in ('continue', 'resume') and status == 'confirming':
        ticket.update(status='accepted', updated=now, continued=action=='continue')
    elif action == 'resolve' and status == 'confirming':
        ticket.update(status='resolved', resolved_by='guest', updated=now)
    elif action == 'message' and (status in {'accepted', 'confirming'} or (not desk and status == 'waiting')):
        if len(ticket['messages']) >= 200:
            return 409, {'error': 'message_limit'}
        if status == 'confirming':
            ticket['status'] = 'accepted'
        ticket['continued'] = False
        add_message(ticket, 'desk' if desk else 'guest', text, now)
    elif action == 'cancel' and status == 'waiting':
        ticket.update(status='cancelled', updated=now)
    elif action == 'end' and status in ACTIVE:
        ticket.update(status='ended', updated=now)
    else:
        return 409, {'error': 'invalid_transition'}
    if ticket['status'] not in ACTIVE:
        finish_translations(ticket)
    return 200, ticket_view(ticket, desk)


class HotelServer(ThreadingHTTPServer):
    # Opening a gallery creates a burst of simultaneous thumbnail connections.
    request_queue_size = 32

    def service_actions(self):
        with TICKET_LOCK:
            clean_tickets(time.monotonic())


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        # No raw request path or body logging.
        pass

    def send_bytes(self, status, body, content_type):
        self.send_response(status)
        self.send_header('Content-Type', content_type if content_type.startswith('image/') else content_type + '; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'private, max-age=3600' if content_type == 'image/jpeg' else 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' https://www.preferredhotels.cn; base-uri 'none'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, status, value):
        self.send_bytes(status, json.dumps(value, ensure_ascii=False).encode(), 'application/json')

    def bad_request(self):
        self.send_json(400, {'error': 'invalid_request'})

    def do_GET(self):
        self.path = self.path.partition('?')[0]
        if self.path in ('/', '/main/', '/frontdesk/'):
            self.send_response(302)
            self.send_header('Location', self.path.rstrip('/') or '/main')
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            return
        if self.path == '/favicon.ico':
            return self.send_bytes(204, b'', 'image/x-icon')
        if self.path == '/catalog.json':
            return self.send_json(200, CATALOG)
        if self.path in STATIC_ROUTES:
            file, content_type = STATIC_ROUTES[self.path]
            self.send_bytes(200, (STATIC / file).read_bytes(), content_type)
        elif self.path in PHOTO_ROUTES:
            try:
                image = PHOTO_ROUTES[self.path].read_bytes()
            except OSError:
                return self.send_json(404, {'error': 'no_local_photo'})
            self.send_bytes(200, image, 'image/jpeg')
        elif self.path == '/api/config':
            self.send_json(200, {'cloudAvailable': qwen.available(), 'model': qwen.MODEL if qwen.available() else None, 'waitSeconds': TICKET_LIFETIME,
                                 'photos': [p.stem for p in PHOTO_ROUTES.values() if p.is_file()]})
        elif self.path == '/api/frontdesk' or self.path.startswith(('/api/tickets/', '/api/frontdesk/')):
            host = self.headers.get('Host', '')
            if (host not in {f'{local}:{self.server.server_port}' for local in ('localhost', '127.0.0.1')}
                    or self.headers.get('Sec-Fetch-Site') == 'cross-site'):
                return self.bad_request()
            with TICKET_LOCK:
                clean_tickets(time.monotonic())
                if self.path == '/api/frontdesk':
                    result = [ticket_view(t, desk=True, summary=True) for t in TICKETS.values() if t['status'] in DESK_VISIBLE]
                else:
                    desk = self.path.startswith('/api/frontdesk/')
                    ticket = find_ticket(self.path.split('/', 3)[-1], desk)
                    result = ticket_view(ticket, desk) if ticket else None
            if result is None:
                return self.send_json(404, {'error': 'ticket_not_found'})
            self.send_json(200, result)
        else:
            self.send_json(404, {'error': 'not_found'})

    def do_POST(self):
        # Suppress cross-site writes; the app only uses application/json fetch.
        try:
            host = self.headers.get('Host', '')
            origin = self.headers.get('Origin')
            if (host not in {f'{local}:{self.server.server_port}' for local in ('localhost', '127.0.0.1')}
                    or (origin and origin != 'http://' + host)):
                return self.bad_request()
            if self.headers.get_content_type() != 'application/json' or self.headers.get('Sec-Fetch-Site') == 'cross-site':
                return self.bad_request()
            size = int(self.headers.get('Content-Length', '0'))
            if size <= 0 or size > 2048:
                return self.bad_request()
            payload = json.loads(self.rfile.read(size))
            if not isinstance(payload, dict) or any(not isinstance(value, str) for value in payload.values()):
                return self.bad_request()
        except (ValueError, RecursionError):
            return self.bad_request()
        if self.path == '/api/answer':
            if (not {'language', 'question'} <= payload.keys() <= {'language', 'question', 'previous', 'mode'}
                    or payload['language'] not in LANGUAGES or payload.get('mode', 'cloud') != 'cloud'):
                return self.bad_request()
            previous = payload.get('previous', '').split()
            if len(previous) > 4 or any(key not in ITEMS for key in previous):
                return self.bad_request()
            try:
                question = qwen.normalize_question(payload['question'], CATALOG['guards'])
            except ValueError:
                return self.send_json(422, {'error': 'private_or_invalid'})
            try:
                result = answer_for(payload['language'], question, previous)
            except qwen.Unavailable as exc:
                reason = str(exc)
                codes = {'busy': 429, 'disabled': 503, 'network': 502, 'auth': 502, 'invalid': 502}
                if reason not in codes:
                    reason = 'invalid'
                return self.send_json(codes[reason], {'error': reason})
            return self.send_json(200, result)
        if self.path == '/api/tickets' or self.path.startswith(('/api/tickets/', '/api/frontdesk/')):
            with TICKET_LOCK:
                status, result = handle_ticket(self.path, payload)
            return self.send_json(status, result)
        return self.send_json(404, {'error': 'not_found'})


def main():
    parser = argparse.ArgumentParser(description='Bagong House guest demo')
    parser.add_argument('--port', type=int, default=8732)
    args = parser.parse_args()
    if not qwen.available():
        parser.error('Qwen authorization required. Run launcher.py to configure access.')
    with HotelServer(('127.0.0.1', args.port), Handler) as server:
        print(f'Bagong House demo: http://127.0.0.1:{args.port}/', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
