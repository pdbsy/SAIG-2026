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


def answer_for(intent, language, mode, question='', previous=None):
    photo = requested_photo(question) if question else None
    if photo:
        intent = photo
    item = ITEMS[intent]
    engine = 'demo'
    reason = ''
    handoff = False
    corrected = set()
    parts = {intent: item['answer'][language]}
    if mode == 'cloud':
        engine = 'fallback'
        reason = 'disabled'
        if qwen.available():
            try:
                answers, handoff, corrected = qwen.generate(
                    ITEMS, question or item['question'][language], language, previous or [])
                # Keep a verified photo request usable if the model returns no photo
                # or confuses a facility with an unrelated service at the same location.
                if (photo
                        and not any(ITEMS[key].get('album') for key in answers)
                        and (not answers or all(ITEMS[key].get('photo') == item['photo'] for key in answers))):
                    answers = {intent: item['answer'][language]}
                    corrected = {intent}
                    handoff = False
                if photo in answers and all(ITEMS[key].get('album') for key in answers):
                    handoff = False
                if item.get('city') and (not answers or intent in answers or
                         all(ITEMS[k].get('city') or k in ('T01','T03','N03','BISTRO') for k in answers)):
                    if intent not in answers:
                        corrected.add(intent)
                    answers = {intent: item['answer'][language], **answers}
                # Keep unrelated service answers in mixed requests, never repeat boilerplate
                # about taxis, reception or hotel dining after selecting a specific map topic.
                if any(ITEMS[key].get('city') for key in answers):
                    remove = {'T01','T03'} if 'T02' in answers or 'BUS' in answers else set()
                    if any(k in answers for k in ('NOODLES','BEEF','SWEET')):
                        remove.update(('N04','N03'))
                        if not re.search(r'小酒馆|bistro|marchand', question, re.I):
                            remove.add('BISTRO')
                    answers = {k:v for k,v in answers.items() if k not in remove}
                    corrected.intersection_update(answers)
                    if all(ITEMS[k].get('city') for k in answers):
                        handoff = False
                parts = answers or {'UNKNOWN': ITEMS['UNKNOWN']['answer'][language]}
                engine = 'cloud' if answers else 'insufficient'
                reason = ''
                if corrected:
                    engine = 'mixed' if len(corrected) < len(answers) else 'fallback'
                    reason = 'invalid'
            except qwen.Unavailable as exc:
                reason = str(exc)
    first = next(iter(parts))
    primary = ITEMS[first]
    handoff = handoff or any(ITEMS[key].get('handoff') for key in parts)
    return {'id': first, 'category': primary['category'], 'text': '\n'.join(parts.values()),
            'parts': [{'id': code, 'text': answer, 'local': code in corrected} for code, answer in parts.items()],
            'source': primary.get('source'), 'locator': primary.get('locator', {}).get(language),
            'handoff': handoff, 'limited': any(bool(ITEMS[key].get('limited')) for key in parts),
            'engine': engine, 'reason': reason, 'model': qwen.MODEL if engine in ('cloud','mixed','insufficient') else None}


CONFIRM_SECONDS = 30
ACTIVE = {'waiting', 'accepted', 'confirming'}
DESK_VISIBLE = ACTIVE | {'resolved'}
TOPICS = {c['id']: {k: c[k] for k in LANGUAGES} for c in CATALOG['categories']}
TOPICS['general'] = {'zh': '住客咨询', 'en': 'Guest enquiry'}
LOCAL_TITLES = [
    (r'退房|check[ -]?out', '退房咨询', 'Checkout'),
    (r'入住|check[ -]?in', '入住咨询', 'Check-in'),
    (r'早餐|早饭|breakfast', '早餐安排', 'Breakfast'),
    (r'行李|luggage|baggage', '行李服务', 'Luggage'),
    (r'健身|gym|fitness', '健身中心', 'Fitness centre'),
    (r'地铁|路线|metro|station', '出行路线', 'Directions'),
    (r'停车|车位|parking', '停车咨询', 'Parking'),
    (r'毛巾|打扫|清洁|cleaning|towel', '客房服务', 'Housekeeping'),
]


def finish_translations(ticket):
    for index, message in enumerate(ticket.get('messages', [])):
        translation = message.get('translation', {})
        if translation.get('state') == 'pending':
            fallback = local_translation(message['text'], translation['target'])
            ticket['messages'][index] = {**message, 'translation': fallback}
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
            ticket['naming'] = 'qwen' if title else 'local'


# The offline demo only translates exact bilingual entries, never guesses a reply.
PHRASES = [
    ('您好', 'Hello'), ('你好', 'Hi'), ('谢谢', 'Thank you'), ('非常感谢', 'Thank you very much'),
    ('不客气', "You're welcome"), ('请稍等', 'Please wait a moment'),
    ('请稍等，我帮您确认一下。', 'One moment, please. Let me check for you.'),
    ('我可以帮您确认一下。', 'I can check that for you.'),
    ('可以延迟退房吗？', 'Can I check out late?'),
    ('早餐几点开始？', 'What time does breakfast start?'),
    ('可以寄存行李吗？', 'Can I leave my luggage here?'),
    ('可以帮我叫车吗？', 'Could you call a taxi for me?'),
    ('我需要两条毛巾。', 'I need two towels.'),
    ('请问您想几点退房？', 'What time would you like to check out?'),
    ('早餐可以打包吗？', 'Can I get breakfast to go?'),
    ('早餐从早上七点开始。', 'Breakfast starts at seven in the morning.'),
    ('请问您还需要其他帮助吗？', 'Is there anything else I can help you with?')
]
PHRASES.extend((item['question']['zh'], item['question']['en']) for item in ITEMS.values()
               if not item.get('album') and item.get('source'))
TRANSLATORS = ThreadPoolExecutor(max_workers=2, thread_name_prefix='hotel-translation')
TRANSLATION_SLOTS = threading.BoundedSemaphore(24)


def phrase_key(text):
    return text.strip().casefold().rstrip('。！？.!?').replace('，', ',').replace('’', "'")


def local_translation(text, target):
    key = phrase_key(text)
    for zh, en in PHRASES:
        source, result = (en, zh) if target == 'zh' else (zh, en)
        if phrase_key(source) == key:
            return {'state': 'local', 'target': target, 'text': result}
    return {'state': 'unavailable', 'target': target}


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
            translation = local_translation(original['text'], target)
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
    if ticket['cloud'] and qwen.available() and TRANSLATION_SLOTS.acquire(blocking=False):
        message['translation'] = {'state': 'pending', 'target': target}
        TRANSLATORS.submit(translate_in_background, ticket['id'], len(ticket['messages']) - 1, target)
    else:
        message['translation'] = local_translation(text, target)


def add_message(ticket, sender, text, now):
    ticket['messages'].append({'from': sender, 'text': text, 'at': int(time.time() * 1000)})
    ticket['updated'] = now
    translate_if_needed(ticket, ticket['messages'][-1])
    if sender != 'guest' or ticket['naming'] != 'untitled':
        return
    if re.fullmatch(r'(你好|您好|在吗|人工|转人工|联系前台|前台|hello|hi|help|front desk)[！!？?。,.， ]*', text, re.I):
        return
    ticket['naming'] = 'local'
    for pattern, zh, en in LOCAL_TITLES:
        if re.search(pattern, text, re.I):
            ticket['title'] = {'zh': zh, 'en': en}
            break
    if ticket['cloud'] and qwen.available():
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
    data['translationMode'] = ('qwen' if ticket['cloud'] else 'local') if ticket['language'] == 'en' else None
    if desk:
        data.update(title=ticket['title'], naming=ticket['naming'], count=len(ticket['messages']),
                    last=ticket['messages'][-1] if ticket['messages'] else None)
    if not desk:
        data['awaitingTopic'] = ticket['cloud'] and ticket['naming'] == 'untitled'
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
                or payload.get('mode', 'demo') not in ('cloud', 'demo')):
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
                  'cloud': payload.get('mode') == 'cloud' and qwen.available(), 'revision': 0, 'title': TOPICS[category],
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
            self.send_json(200, {'cloudAvailable': qwen.available(), 'model': qwen.MODEL if qwen.available() else None, 'waitSeconds': TICKET_LIFETIME})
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
            if payload.get('mode') == 'cloud' and 'question' in payload and 'intent' not in payload:
                payload['intent'] = payload.pop('fallback', 'UNKNOWN')
                payload.setdefault('previous', '')
            fields = {'intent', 'language', 'mode'}
            mode = payload.get('mode')
            if mode == 'cloud' and 'question' in payload:
                fields.update(('question', 'previous'))
            if (set(payload) != fields or payload['intent'] not in ITEMS or payload['language'] not in LANGUAGES
                    or mode not in {'demo', 'cloud'}):
                return self.bad_request()
            previous = payload.get('previous', '').split()
            if len(previous) > 4 or any(key not in ITEMS for key in previous):
                return self.bad_request()
            question = ''
            if 'question' in payload:
                try:
                    question = qwen.normalize_question(payload['question'], CATALOG['guards'])
                except ValueError:
                    return self.send_json(422, {'error': 'private_or_invalid'})
            return self.send_json(200, answer_for(payload['intent'], payload['language'], mode, question, previous))
        if self.path == '/api/tickets' or self.path.startswith(('/api/tickets/', '/api/frontdesk/')):
            with TICKET_LOCK:
                status, result = handle_ticket(self.path, payload)
            return self.send_json(status, result)
        return self.send_json(404, {'error': 'not_found'})


def main():
    parser = argparse.ArgumentParser(description='Bagong House guest demo')
    parser.add_argument('--port', type=int, default=8732)
    args = parser.parse_args()
    with HotelServer(('127.0.0.1', args.port), Handler) as server:
        print(f'Bagong House demo: http://127.0.0.1:{args.port}/', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
