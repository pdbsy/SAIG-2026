"""SAIG #34 local, single-seat simulation. Python 3.10+, standard library."""
import argparse
import base64
import copy
import json
import os
import re
import secrets
import threading
import time
import urllib.request
from datetime import date, datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from voice import VoiceService, VoiceError, NoRedirect

ROOT = Path(__file__).resolve().parent / 'static'
SAMPLE = '12月14日至18日，每天09:00-10:00、10:00-11:00、14:00-15:00、23:30-次日00:30，每班1人。'
EXTRA = '12月14日 11:00-12:00，每班1人。'
AMBIGUOUS = '再加一个晚班'
DAY = date(2026, 12, 14)
RATE = Decimal('30.00')
BASE = 'https://llm.markyin.com/v1/chat/completions'
MODEL = 'qwen4-max'
SUPPORT = ('常规操作', '希望大字显示', '希望语音操作', '希望培训协助', '希望班前提醒')
SYNTHETIC_INSTRUCTIONS = {"week": SAMPLE, "extra": EXTRA, "ambiguous": AMBIGUOUS}


class Problem(ValueError):
    pass


def require(condition, message):
    if not condition:
        raise Problem(message)


def timestamp(value):
    require(isinstance(value, str) and re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?', value), '请输入完整的北京时间日期和时刻。')
    try:
        result = datetime.fromisoformat(value)
    except ValueError:
        raise Problem('日期或时刻无效，请检查输入。') from None
    require(2026 <= result.year <= 2027, '演示日期范围为 2026 至 2027 年。')
    return result


def iso(value):
    return value.isoformat(timespec='seconds')


def interval(start, end):
    start, end = timestamp(start), timestamp(end)
    require(start < end, '结束时间必须晚于开始时间，跨日请选择次日日期。')
    require(end - start <= timedelta(days=1), '单个时段最多 24 小时。')
    return start, end


def slot(start, end):
    start, end = interval(start, end)
    return {'id': f'{iso(start)}/{iso(end)}', 'start': iso(start), 'end': iso(end)}


def shift_at(day, start, end):
    try:
        first = datetime.combine(day, datetime.strptime(start, '%H:%M').time())
        next_day = end.startswith('次日')
        last = datetime.combine(day + timedelta(days=next_day), datetime.strptime(end.removeprefix('次日'), '%H:%M').time())
    except ValueError:
        raise Problem('日期或班次时刻无效。') from None
    return slot(iso(first), iso(last))


def overlaps(a, b):
    return a['start'] < b['end'] and b['start'] < a['end']


def normalized_shifts(items):
    require(isinstance(items, list) and 0 < len(items) <= 60, '请提供 1 至 60 个单人班次。')
    shifts = []
    for item in items:
        require(isinstance(item, dict) and 'start' in item and 'end' in item, '班次需要开始和结束时刻。')
        require(item.get('people', 1) == 1, '当前演示仅支持每班 1 人。')
        shifts.append(slot(item['start'], item['end']))
    shifts.sort(key=lambda s: (s['start'], s['end']))
    for first, second in zip(shifts, shifts[1:]):
        require(not overlaps(first, second), '机器人岗位时段重叠，请修改排班需求。')
    return shifts


def parse_local(text):
    require(isinstance(text, str) and 0 < len(text) <= 500, '请输入 1 至 500 字的虚拟排班指令。')
    compact = re.sub(r'\s+', '', text).strip('。')
    pattern = r'(\d{1,2})月(\d{1,2})日(?:至(\d{1,2})日)?[，,]?(每天)?([\d:次日\-—、]+)[，,]每班1人'
    match = re.fullmatch(pattern, compact)
    require(match, '请明确日期、起止时间和人数。格式示例：12月14日 11:00-12:00，每班1人。')
    month, first, last, daily, times = match.groups()
    require(last is None or daily, '多日需求请写明“每天”。')
    try:
        begin = date(2026, int(month), int(first))
        finish = date(2026, int(month), int(last or first))
    except ValueError:
        raise Problem('排班日期无效。') from None
    require(0 <= (finish - begin).days <= 13, '日期范围最多连续 14 天。')
    result = []
    for item in times.replace('—', '-').split('、'):
        parts = item.split('-')
        require(len(parts) == 2 and all(re.fullmatch(r'(?:次日)?\d\d:\d\d', part) for part in parts) and not parts[0].startswith('次日'), '班次使用 HH:MM-HH:MM 格式，跨日注明次日。')
        for offset in range((finish - begin).days + 1):
            result.append(shift_at(begin + timedelta(days=offset), *parts))
    return normalized_shifts(result)


def parse_cloud(text):
    # Cloud accepts only three project-authored examples. No user information is submitted.
    require(text in SYNTHETIC_INSTRUCTIONS.values(), '云端只接受三个预设虚拟指令。')
    require(os.getenv('SAIG_ENABLE_CLOUD', '1') == '1', '云端模式尚未启用。请配置模型授权后重试。')
    key = os.getenv('SAIG34_API_KEY') or os.getenv('SAIG_API_KEY')
    require(bool(key), '服务器未配置云端访问。请配置模型授权后重试。')
    model = MODEL
    prompt = ('你将虚构机器人咖啡厅班次需求转换为JSON。年份2026，北京时间。'
              '按天展开，单个机器人每班1人。只输出 {"shifts":[{"start":"2026-12-14T09:00:00",'
              '"end":"2026-12-14T10:00:00","people":1}]}。若信息不全，输出 {"shifts":[]}。')
    body = json.dumps({'model': model, 'messages': [{'role': 'system', 'content': prompt}, {'role': 'user', 'content': text}], 'temperature': 0, 'max_tokens': 2500}).encode()
    req = urllib.request.Request(BASE, data=body, headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key})
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=35) as response:
            raw = json.loads(response.read(200_001))['choices'][0]['message']['content'].strip()
        raw = re.sub(r'^```(?:json)?\s*|\s*```$', '', raw)
        result = json.loads(raw)['shifts']
    except (OSError, ValueError, KeyError, IndexError, TypeError, AttributeError):
        raise Problem('云端解析未成功，请检查服务授权并重试。') from None
    require(result, '指令缺少必要日期或时段，请补全。')
    shifts = normalized_shifts(result)
    # Known synthetic examples have an independently specified reference.
    expected = parse_local(text)
    require(shifts == expected, '云端解析与虚拟样例的已知班次不一致，请核对模型响应并重试。')
    return shifts


def make_staff():
    employees = []
    names = ['小麦', '青柚', '晨星', '暖灯', '白桦', '风铃', '松果', '橙子', '海盐', '晚霞', '茶叶', '山雀', '米粒', '银杏', '晴空', '青竹', '月桂', '小满', '云朵', '木棉']
    for index, name in enumerate(names):
        day = DAY + timedelta(days=index // 4)
        start, end = [('09:00', '11:00'), ('09:00', '10:00'), ('14:00', '15:00'), ('23:30', '次日00:30')][index % 4]
        employees.append({'id': f'E{index+1:02}', 'name': name, 'window': shift_at(day, start, end), 'trained_at': None if index == 3 else '2026-12-13T10:00:00',
                          'support': SUPPORT[index % len(SUPPORT)] if index != 3 else '希望语音操作'})
    return employees


def monday(day):
    return day - timedelta(days=day.weekday())


def weekly_windows(employee, weeks, start):
    """An explicit weekly plan (including a week off) supersedes the single sample window."""
    key = (employee['id'], start.isoformat())
    if key in weeks:
        return weeks[key]
    window = employee['window']
    if monday(timestamp(window['start']).date()) == start:
        return [{'start': window['start'], 'end': window['end']}]
    return []


def covers(windows, shift):
    cursor = shift['start']
    for window in windows:
        if window['start'] > cursor:
            break
        cursor = max(cursor, window['end'])
        if cursor >= shift['end']:
            return True
    return False


DAILY = [('09:00','10:00'), ('10:00','11:00'), ('14:00','15:00'), ('23:30','次日00:30')]


def schedule(demand, employees, weeks=None, reserved=()):
    """Maximum-cardinality assignments for a single robot and one shift/person/day."""
    options = {}
    weeks = weeks or {}
    for shift in demand:
        start = monday(timestamp(shift['start']).date())
        options[shift['id']] = [
            e['id'] for e in employees
            if (e['id'], shift['start'][:10]) not in reserved
            and covers(weekly_windows(e, weeks, start - timedelta(days=7)) + weekly_windows(e, weeks, start), shift)
        ]
    owners, assigned = {}, {}
    by_id = {s['id']: s for s in demand}

    def match(sid, tried):
        for employee in options[sid]:
            # Start date defines the shift's working day, including overnight work.
            key = (employee, by_id[sid]['start'][:10])
            if key in tried:
                continue
            tried.add(key)
            previous = owners.get(key)
            if previous is None or match(previous, tried):
                owners[key] = sid
                assigned[sid] = employee
                return True
        return False

    for shift in sorted(demand, key=lambda s: (len(options[s['id']]), s['start'])):
        match(shift['id'], set())
    return [dict(s, employee=assigned.get(s['id']), reason='' if s['id'] in assigned else ('可用人员均已排班' if options[s['id']] else '暂无可用人员')) for s in demand]


class Demo:
    def __init__(self):
        self.stop_sequence = 0
        self.reset()

    def reset(self):
        self.employees = make_staff()
        self.weeks = {}
        self.rosters = {}
        self.demand = parse_local(SAMPLE)
        self.shifts = schedule(self.demand, self.employees)
        self.sessions = {}
        self.stop_reports = []
        self.model_proposals = {}
        self.controlled = False
        self.speed = 1
        self.clock = datetime(2026, 12, 14, 23, 30)
        self.running = False
        self.last_tick = time.monotonic()

    def active(self):
        return next((s for s in self.sessions.values() if s['status'] != '已结算'), None)

    def emergency_stop(self, eid):
        """Latch the shared demo station, leaving payroll and completed work intact."""
        self.sync()
        self.employee(eid)
        if any(item['employee'] == eid for item in self.stop_reports):
            return '模拟急停已生效，管理台已有通知。'
        active = self.active()
        if active and active['status'] == '计时中':
            active['segments'][-1][1] = iso(self.clock)
            active['status'] = '已暂停'
        self.stop_sequence += 1
        self.stop_reports.append({'id': self.stop_sequence, 'employee': eid,
                                  'time': iso(self.clock), 'operator': active['employee'] if active else None,
                                  'acknowledged': False})
        return '已触发模拟急停，已通知管理台。'

    def advance(self, seconds):
        active = self.active()
        self.clock += timedelta(seconds=seconds)
        if active:
            cap = timestamp(active['shift_end'])
            if self.clock >= cap:
                self.clock = cap
                self.running = False

    def sync(self):
        now = time.monotonic()
        if self.running:
            seconds = int(now - self.last_tick)
            if seconds:
                self.advance(seconds * self.speed)
                self.last_tick += seconds
        else:
            self.last_tick = now

    def employee(self, eid):
        employee = next((e for e in self.employees if e['id'] == eid), None)
        require(employee is not None, '请选择有效的虚拟员工。')
        return employee

    def shift(self, sid):
        shift = next((s for s in self.shifts if s['id'] == sid), None)
        require(shift is not None, '请选择现有班次。')
        return shift

    def editable(self):
        require(not self.sessions, '已有上岗记录，请保留本次演示记录或重置样例后修改排班。')

    def week_plan(self, employee):
        previous = monday(self.clock.date())
        start = previous + timedelta(days=7)
        roster = self.rosters.get(start.isoformat())
        slots = weekly_windows(employee, self.weeks, start)
        saved = roster['windows'][employee['id']] if roster else []
        return {'monday': start.isoformat(),
                'previous': weekly_windows(employee, self.weeks, previous),
                'slots': slots, 'pending': saved != slots, 'generated': roster is not None}

    def roster_status(self, employees):
        current = monday(self.clock.date())
        start = current + timedelta(days=7)
        key = start.isoformat()
        roster = self.rosters.get(key)
        return {'current': current.isoformat(), 'monday': key,
                'sunday': (start + timedelta(days=6)).isoformat(),
                'generated': roster is not None,
                'pending': [e['id'] for e in employees if e['week']['pending']],
                'last': roster['last'] if roster else []}

    def generate_week(self, request, model_jobs=None):
        """Snapshot next week's availability under the same lock as employee edits."""
        start = monday(self.clock.date()) + timedelta(days=7)
        key = start.isoformat()
        require(request.get('monday') == key, '日期已跨周，请核对下周日期后重新生成。')
        windows = {e['id']: weekly_windows(e, self.weeks, start) for e in self.employees}
        previous = self.rosters.get(key, {}).get('windows', {})
        changed = [eid for eid, slots in windows.items() if slots != previous.get(eid, [])]
        if previous and not changed:
            return '所有时段均已同步，已显示最新排班表。'
        require(not any(monday(timestamp(s['start']).date()) == start for s in self.demand),
                '该周已有单独设置的排班需求，不能重复生成。')
        keep = [s for s in self.shifts if s.get('roster') != key]
        locked = [s for s in self.shifts if s.get('roster') == key and s['id'] in self.sessions]
        reserved = {(s['employee'], s['start'][:10]) for s in locked}
        dates = {s['start'][:10] for rows in windows.values() for s in rows}
        dates.update(s['start'][:10] for s in locked)
        jobs = [] if model_jobs is None else normalized_shifts(model_jobs)
        if model_jobs is None:
            for i in range(7):
                day = start + timedelta(days=i)
                if i < 5 or day.isoformat() in dates:
                    jobs.extend(shift_at(day,a,b) for a,b in DAILY)
        for job in jobs:
            require(not any(overlaps(job, s) for s in keep), '与已有跨周班次重叠，原排班保留。')
        open_jobs = [s for s in jobs if s['id'] not in self.sessions]
        eligible = [e for e in self.employees if windows[e['id']]]
        assigned = schedule(open_jobs, eligible, self.weeks, reserved)
        latest = locked + [dict(s, roster=key) for s in assigned]
        self.shifts = sorted(keep + latest, key=lambda s:s['start'])
        self.rosters[key] = {'windows': copy.deepcopy(windows), 'last': changed}
        filled = sum(bool(s['employee']) for s in latest)
        return f'已同步 {len(changed)} 人的时段，安排 {filled}/{len(latest)} 班。'

    def model_basis(self):
        return copy.deepcopy((monday(self.clock.date()), self.employees, self.weeks, self.rosters,
                              self.demand, self.shifts, self.sessions, self.stop_reports))

    def stage_model_schedule(self, sample, target, expected_monday, rows):
        self.sync()
        rows = normalized_shifts(rows)
        if target == "next":
            start = monday(self.clock.date()) + timedelta(days=7)
            require(sample == "week" and expected_monday == start.isoformat(),
                    "日期或样例已变化，请重新核对下周班次。")
            shift = start - DAY
            rows = normalized_shifts([slot(iso(timestamp(row["start"])+shift),
                                           iso(timestamp(row["end"])+shift)) for row in rows])
            # Structured employee availability may add a weekend day; include those shifts in the reviewed preview.
            key = start.isoformat()
            dates = {row["start"][:10] for employee in self.employees
                     for row in weekly_windows(employee, self.weeks, start)}
            dates.update(row["start"][:10] for row in self.shifts
                         if row.get("roster") == key and row["id"] in self.sessions)
            first_day = [row for row in rows if row["start"][:10] == key]
            for i in (5,6):
                if (start+timedelta(days=i)).isoformat() in dates:
                    rows.extend(slot(iso(timestamp(row["start"])+timedelta(days=i)),
                                     iso(timestamp(row["end"])+timedelta(days=i))) for row in first_day)
            rows = normalized_shifts(rows)
        else:
            require(target == "current" and expected_monday is None, "样例排班目标无效。")
        token = secrets.token_urlsafe(18)
        self.model_proposals[token] = {"sample":sample, "target":target, "monday":expected_monday,
                                        "rows":rows, "basis":self.model_basis()}
        while len(self.model_proposals) > 8:
            self.model_proposals.pop(next(iter(self.model_proposals)))
        return {"proposal":token, "target":target, "shifts":rows, "mode":"cloud", "model":MODEL}

    def confirm_model_schedule(self, request):
        require(set(request) == {"action", "proposal"} and isinstance(request["proposal"], str),
                "请选择已通过模型解析的待审班次。")
        proposal = self.model_proposals.get(request["proposal"])
        require(proposal is not None and proposal["basis"] == self.model_basis(),
                "待审班次已失效或排班状态已变化，请重新解析后核对。")
        require(not self.stop_reports, "请先处理并解除模拟急停。")
        if proposal["target"] == "next":
            message = self.generate_week({"monday":proposal["monday"]}, proposal["rows"])
        else:
            self.editable()
            require(monday(self.clock.date()) == monday(DAY), "虚拟时钟已离开样例周，请用下周排班。")
            require(not any(s.get("manual") for s in self.shifts), "已有人工调班，请通过原调班流程保留人工安排。")
            items = self.demand + proposal["rows"] if proposal["sample"] == "extra" else proposal["rows"]
            self.replace_demand(items)
            filled = sum(s["employee"] is not None for s in self.shifts)
            message = f"已确认模型班次需求，安排 {filled}/{len(self.shifts)} 班。"
        self.model_proposals.clear()
        return message

    def replace_demand(self, items):
        demand = normalized_shifts(items)
        generated = [s for s in self.shifts if s.get('roster')]
        for s in demand:
            require(monday(timestamp(s['start']).date()).isoformat() not in self.rosters and
                    not any(overlaps(s, other) for other in generated), '与已生成的周排班冲突。')
        self.demand = demand
        self.shifts = sorted(schedule(demand,self.employees,self.weeks) + generated, key=lambda s:s['start'])

    def save_week(self, request):
        employee = self.employee(request.get('employee'))
        plan = self.week_plan(employee)
        require(request.get('monday') == plan['monday'], '虚拟时钟已跨周，请核对新的日期后重试。')
        require(request.get('before') == plan['slots'], '下周时段已在其他页面更新，请核对后重试。')
        start = date.fromisoformat(plan['monday'])
        stop = start + timedelta(days=7)
        if request.get('copy') is True:
            require(plan['previous'], '上一周没有可复制的时段，请直接选择。')
            require(request.get('previous') == plan['previous'], '上一周的时段已变更，请核对后重试。')
            items = [{key: iso(timestamp(value) + timedelta(days=7)) for key, value in row.items()}
                     for row in plan['previous']]
        else:
            items = request.get('slots')
        require(isinstance(items, list) and len(items) <= 42, '每周最多填写 42 个时段。')
        windows = []
        for item in items:
            require(isinstance(item, dict), '请填写开始和结束时间。')
            a, b = interval(item.get('start'), item.get('end'))
            require(start <= a.date() < stop and not (a.second or b.second), '请选择下周的日期，时间精确到分钟。')
            windows.append({'start': iso(a), 'end': iso(b)})
        windows.sort(key=lambda row: row['start'])
        following = weekly_windows(employee, self.weeks, stop)
        all_windows = plan['previous'] + windows + following
        for left, right in zip(all_windows, all_windows[1:]):
            require(not overlaps(left, right), '时段有重叠，请先移除重复的时间。')
        # Weekly edits are proposals. Recorded sessions and other weeks stay fixed.
        for shift in self.shifts:
            if shift['employee'] != employee['id']:
                continue
            if shift.get('roster') == plan['monday'] and shift['id'] not in self.sessions:
                continue
            if start <= timestamp(shift['start']).date() <= stop or timestamp(shift['end']).date() == start:
                require(covers(all_windows, shift), '该时段已有排班，请保留已排班的时间。')
        self.weeks[(employee['id'], plan['monday'])] = windows
        return f'下周已保存 {len(windows)} 个可工作时段。' if windows else '已清空下周可工作时段。'

    def settlement_records(self, eid=None):
        records = []
        for session in self.sessions.values():
            if eid and session['employee'] != eid:
                continue
            record = copy.deepcopy(session)
            seconds = 0
            for start, end in record['segments']:
                finish = timestamp(end) if end else self.clock
                seconds += int((finish - timestamp(start)).total_seconds())
            record['seconds'] = seconds
            record['amount'] = str((RATE * Decimal(seconds) / Decimal(3600)).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP))
            records.append(record)
        return records

    def view(self):
        self.sync()
        records = self.settlement_records()
        employees = [dict(e, week=self.week_plan(e)) for e in self.employees]
        cloud_enabled = (os.getenv('SAIG_ENABLE_CLOUD', '1') == '1'
                         and bool(os.getenv('SAIG34_API_KEY') or os.getenv('SAIG_API_KEY')))
        return {'employees': employees, 'roster': self.roster_status(employees),
                'stop_reports': copy.deepcopy(self.stop_reports),
                'shifts': self.shifts, 'records': records, 'clock': iso(self.clock), 'running': self.running, 'rate': str(RATE),
                'controlled': self.controlled, 'speed': self.speed,
                'cloud_enabled': cloud_enabled,
                'model_parse': {'model': MODEL, 'available': cloud_enabled, 'samples': SYNTHETIC_INSTRUCTIONS}}

    def replacement_options(self, sid):
        shift = self.shift(sid)
        require(sid not in self.sessions, '已有计时记录，不能调班。')
        require(not self.stop_reports, '请先处理模拟急停。')
        start = monday(timestamp(shift['start']).date())
        if shift.get('roster'):
            saved = self.rosters[shift['roster']]['windows']
            require(all(saved[e['id']] == weekly_windows(e, self.weeks, start) for e in self.employees),
                    '可工作时段已更新，请先生成最新排班表。')
        busy = {s['employee'] for s in self.shifts if s['id'] != sid and
                (s['start'][:10] == shift['start'][:10] or overlaps(s, shift))}
        candidates = []
        for person in self.employees:
            if person['id'] in busy or person['id'] == shift['employee'] or not person['trained_at']:
                continue
            windows = weekly_windows(person, self.weeks, start-timedelta(days=7)) + weekly_windows(person, self.weeks, start)
            if covers(windows, shift):
                candidates.append(person['id'])
        return {'before':shift['employee'], 'candidates':candidates}

    def reassign(self, request):
        sid = request.get('shift_id')
        options = self.replacement_options(sid)
        require('before' in request and request['before'] == options['before'], '班次人员已变化，请重新核对。')
        employee = request.get('employee')
        require(employee in options['candidates'], '请选择已培训、覆盖完整时段且当天没有其他班次的员工。')
        self.shift(sid).update(employee=employee, reason='', manual=True)
        return f'已安排 {employee}，员工页可查看本班。'

    def employee_view(self, eid):
        self.sync()
        employee = self.employee(eid)
        shifts = [s for s in self.shifts if s['employee'] == eid]
        own_stop = next((item for item in self.stop_reports if item['employee'] == eid), None)
        return {'employee': copy.deepcopy(dict(employee, week=self.week_plan(employee))),
                'shifts': shifts,
                'records': self.settlement_records(eid),
                'clock': iso(self.clock), 'running': self.running, 'rate': str(RATE),
                'controlled': self.controlled, 'speed': self.speed,
                'stopped': bool(self.stop_reports),
                'report_status': ('已收到' if own_stop['acknowledged'] else '待接收') if own_stop else '',
                'robot_busy': bool(self.active() and self.active()['employee'] != eid)}

    def employee_action(self, eid, request):
        kind = request.get('action')
        require(kind in ('availability', 'week', 'support', 'train', 'start', 'pause', 'resume', 'finish', 'emergency_stop'),
                '此操作仅可在管理台执行。')
        require(request.get('employee', eid) == eid, '只能操作当前虚构员工。')
        if kind == 'emergency_stop':
            return self.emergency_stop(eid)
        request = dict(request, employee=eid)
        if kind in ('start', 'pause', 'resume', 'finish'):
            shift = self.shift(request.get('shift_id'))
            require(shift['employee'] == eid, '只能操作自己的班次。')
        if kind == 'start':
            request['follow_shift'] = not self.controlled
        return self.action(request)

    def clock_action(self, request):
        kind = request['action']
        if kind == 'clock_auto':
            require(not self.active(), '请先结束当前上岗，再恢复自动定位。')
            self.controlled, self.running, self.speed = False, False, 1
            return '已恢复上岗时自动定位并计时。'
        if kind == 'clock_run':
            speed = request.get('speed')
            require(type(speed) is int and speed in (0,1,10,60), '请选择有效的走时速度。')
            self.action({'action':'live', 'running':bool(speed)})
            self.speed, self.controlled = speed or 1, True
            return f'已开始 {speed} 倍走时。' if speed else '时钟已暂停。'
        if kind == 'clock_jump':
            seconds = request.get('seconds')
            require(type(seconds) is int and 1 <= seconds <= 3600, '每次可向前推进 1 秒至 1 小时。')
            self.advance(seconds)
        else:
            target = timestamp(request.get('clock'))
            active = self.active()
            if active:
                require(target >= self.clock, '上岗或暂停期间不能倒拨时间。')
                require(target <= timestamp(active['shift_end']), '不能跳过班次结束时间，请先下岗结算。')
            self.clock = target
        self.controlled, self.running, self.speed = True, False, 1
        self.last_tick = time.monotonic()
        return '虚拟时间已更新，当前手动走时。'

    def action(self, request):
        self.sync()
        kind = request.get('action')
        sid = request.get('shift_id')
        if kind in ('set_clock','clock_jump','clock_run','clock_auto'):
            return self.clock_action(request)
        if kind == 'reset':
            require(not self.stop_reports, '请先处理并解除模拟急停。')
            self.reset()
            return '已恢复 20 位虚拟员工和标准班次。'
        if kind == 'ack_stop':
            report = next((item for item in self.stop_reports if item['id'] == request.get('id')), None)
            require(report, '此通知已处理，请刷新管理台。')
            report['acknowledged'] = True
            return '已确认收到，模拟急停仍然生效。'
        if kind == 'release_stop':
            require(self.stop_reports and self.stop_reports[-1]['id'] == request.get('id')
                    and all(item['acknowledged'] for item in self.stop_reports), '请先确认所有急停通知。')
            self.stop_reports.clear()
            return '已解除模拟急停。计时不会自动恢复。'
        if kind in ('start','resume'):
            require(not self.stop_reports, '模拟急停中，请等待管理台解除。')
        if kind == 'confirm_model_schedule':
            return self.confirm_model_schedule(request)
        if kind == 'reassign':
            return self.reassign(request)
        if kind == 'generate_week':
            return self.generate_week(request)
        if kind in ('schedule', 'add'):
            self.editable()
            items = request.get('shifts')
            require(isinstance(items, list), '缺少班次需求。')
            if kind == 'add':
                items = self.demand + items
            self.replace_demand(items)
            filled = sum(s['employee'] is not None for s in self.shifts)
            return f'排班完成，已安排 {filled}/{len(self.shifts)} 班。'
        if kind == 'week':
            return self.save_week(request)
        if kind == 'availability':
            self.editable()
            employee = self.employee(request.get('employee'))
            window = slot(request.get('start'), request.get('end'))
            key = (employee['id'], monday(timestamp(window['start']).date()).isoformat())
            require(key not in self.weeks, '这周已分时段填写，请在员工页按天选择时间。')
            employee['window'] = window
            self.replace_demand(self.demand)
            return f'{employee["id"]} 的可用时段已更新，班表已重新计算。'
        if kind == 'support':
            employee = self.employee(request.get('employee'))
            require(request.get('support') in SUPPORT, '请选择已有的操作需求。')
            employee['support'] = request['support']
            return '操作需求已保存。'
        if kind == 'train':
            employee = self.employee(request.get('employee'))
            require(request.get('read') is True, '请先阅读课程并确认完成。')
            if employee['trained_at']:
                return '该员工已打卡，原记录保留。'
            employee['trained_at'] = iso(self.clock)
            return f'{employee["id"]} 已完成培训打卡，可以在排定班次内上岗。'
        if kind == 'locate':
            require(not self.active(), '已有上岗计时，请先完成当前班次。')
            shift = self.shift(sid)
            self.clock = timestamp(shift['start'])
            self.running, self.speed = False, 1
            return '模拟时钟已定位到所选班次开始。'
        if kind == 'advance':
            require(not self.running, '请先停止自动走时。')
            seconds = request.get('seconds')
            require(type(seconds) is int and 1 <= seconds <= 3600, '单次可推进 1 至 3600 秒。')
            self.advance(seconds)
            return '模拟时钟已推进。'
        if kind == 'live':
            require(type(request.get('running')) is bool, '请选择走时状态。')
            active = self.active()
            require(not (active and self.clock >= timestamp(active['shift_end']) and request['running']), '已到班次结束，请下岗结算。')
            self.running = request['running']
            self.last_tick = time.monotonic()
            return '模拟时钟自动走时已开启。' if self.running else '已停止自动走时。'
        if kind == 'start':
            shift = self.shift(sid)
            require(shift['employee'], '此班暂无可用人员。')
            existing = self.sessions.get(sid)
            if existing:
                require(existing['status'] != '已结算', '本班已结算，请勿重复上岗。')
                return '本班已经上岗，原计时记录保留。'
            require(self.employee(shift['employee'])['trained_at'], '请先完成本节培训，再开始上岗。')
            if shift.get('roster'):
                windows = weekly_windows(self.employee(shift['employee']), self.weeks, date.fromisoformat(shift['roster']))
                require(covers(windows,shift), '可工作时段已变更，请先让管理台生成最新排班表。')
            require(not self.active(), '机器人当前已有上岗人员，请先完成当前班次。')
            if request.get('follow_shift') is True and not self.controlled:
                if not timestamp(shift['start']) <= self.clock < timestamp(shift['end']):
                    self.clock = timestamp(shift['start'])
                self.running, self.speed, self.last_tick = True, 1, time.monotonic()
            require(timestamp(shift['start']) <= self.clock < timestamp(shift['end']), '模拟时钟须位于排定班次内，请先定位班次。')
            self.sessions[sid] = {'shift_id': sid, 'employee': shift['employee'], 'shift_end': shift['end'], 'status': '计时中', 'segments': [[iso(self.clock), None]]}
            return '上岗成功，开始计时。'
        require(kind in ('pause', 'resume', 'finish'), '未知操作。')
        record = self.sessions.get(sid)
        require(record is not None, '请先开始上岗。')
        if record['status'] == '已结算':
            if kind == 'finish':
                return '本班已结算，原结算记录保留。'
            raise Problem('本班已结算。')
        if kind == 'pause':
            require(record['status'] == '计时中', '当前已暂停。')
            record['segments'][-1][1] = iso(self.clock)
            record['status'] = '已暂停'
            return '已暂停计时，暂停时段不计薪。'
        if kind == 'resume':
            require(record['status'] == '已暂停', '当前正在计时。')
            require(self.clock < timestamp(record['shift_end']), '已到班次结束，请下岗结算。')
            record['segments'].append([iso(self.clock), None])
            record['status'] = '计时中'
            return '已继续计时。'
        if record['status'] == '计时中':
            record['segments'][-1][1] = iso(self.clock)
        record['status'] = '已结算'
        self.running = False
        return '已下岗，模拟结算完成。'


class ScheduleServer(ThreadingHTTPServer):
    # A desktop and phone page can request scripts and artwork together.
    request_queue_size = 32


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def send_bytes(self, data, content_type, status=200):
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        self.wfile.write(data)

    def json(self, payload, status=200):
        self.send_bytes(json.dumps(payload, ensure_ascii=False).encode(), 'application/json; charset=utf-8', status)

    def do_GET(self):
        if self.path == '/api/state':
            with self.server.lock:
                return self.json(dict(self.server.demo.view(), hosted=hasattr(self.server,'store')))
        match = re.fullmatch(r'/api/(0[1-9]|1[0-9]|20)/state', self.path)
        if match:
            with self.server.lock:
                return self.json(self.server.demo.employee_view('E' + match[1]))
        if self.path == '/api/voice/status':
            return self.json(self.server.voice.status())
        paths = {'/clock': ('clock.html','text/html'), '/clock.js': ('clock.js','application/javascript'),
                 '/clock.css': ('clock.css','text/css'), '/': ('index.html', 'text/html'), '/00': ('index.html', 'text/html'), "/af-crayon-hand.woff2": ("af-crayon-hand.woff2", "font/woff2"), "/af-frame.svg": ("af-frame.svg", "image/svg+xml"), "/af-rule.svg": ("af-rule.svg", "image/svg+xml"),
          "/appearance.js": ("appearance.js", "text/javascript"), "/appearance.css": ("appearance.css", "text/css"),
                 '/app.js': ('app.js', 'application/javascript'),
                 '/employee.js': ('employee.js', 'application/javascript'), '/week.js': ('week.js', 'application/javascript'),
                 '/opendive.js': ('opendive.js', 'application/javascript'),
                 '/opendive-audio.js': ('opendive-audio.js', 'application/javascript'), '/style.css': ('style.css', 'text/css')}
        if re.fullmatch(r'/(0[1-9]|1[0-9]|20)', self.path):
            paths[self.path] = ('employee.html', 'text/html')
        if self.path not in paths:
            return self.json({'error': '页面不存在。'}, 404)
        file, mime = paths[self.path]
        self.send_bytes((ROOT / file).read_bytes(), mime + '; charset=utf-8')

    def run_action(self, payload, employee=None):
        demo = self.server.demo
        if employee:
            message = demo.employee_action(employee, payload)
            state = demo.employee_view(employee)
        else:
            require(payload.get('action') != 'generate_week', '请从管理台先用模型解析待审班次，再由店长确认生成。')
            message = demo.action(payload)
            state = demo.view()
        return {'message':message, 'state':state}

    def do_POST(self):
        try:
            require(self.headers.get_content_type() == 'application/json', '请求必须为 JSON。')
            origin = self.headers.get('Origin')
            require(origin is None or origin == f'http://{self.headers.get("Host")}', '仅接受本网页发起的操作。')
            length = int(self.headers.get('Content-Length', '0'))
            audio_request = self.path in ('/api/voice/transcribe', '/api/voice/preview')
            limit = 1_000_000 if audio_request else 100_000
            require(0 < length <= limit, '请求大小无效。')
            payload = json.loads(self.rfile.read(length))
            require(isinstance(payload, dict), '请求格式无效。')
            if self.path == '/api/parse':
                require(set(payload) in ({'sample'}, {'sample','target'}, {'sample','target','monday'})
                        and isinstance(payload['sample'], str) and payload['sample'] in SYNTHETIC_INSTRUCTIONS,
                        '模型解析只接受预置虚构样例编号。手工排班请提交结构化班次。')
                target = payload.get('target','current')
                expected = payload.get('monday')
                require((target == 'current' and expected is None) or
                        (target == 'next' and payload['sample'] == 'week' and isinstance(expected,str)),
                        '请选择有效的样例排班目标。')
                shifts = parse_cloud(SYNTHETIC_INSTRUCTIONS[payload['sample']])
                with self.server.lock:
                    return self.json(self.server.demo.stage_model_schedule(payload['sample'], target, expected, shifts))
            if self.path == '/api/replacements':
                with self.server.lock:
                    return self.json(self.server.demo.replacement_options(payload.get('shift_id')))
            if self.path == '/api/action':
                with self.server.lock:
                    return self.json(self.run_action(payload))
            match = re.fullmatch(r'/api/(0[1-9]|1[0-9]|20)/action', self.path)
            if match:
                eid = 'E' + match[1]
                with self.server.lock:
                    return self.json(self.run_action(payload,eid))
            if audio_request:
                wav = base64.b64decode(payload.get('audio', ''), validate=True)
                preview = self.path == '/api/voice/preview'
                text = self.server.voice.transcribe(wav, preview=preview)
                return self.json({'text': text, 'final': not preview})
            return self.json({'error': '接口不存在。'}, 404)
        except (Problem, VoiceError) as error:
            self.json({'error': str(error)}, 400)
        except (ValueError, TypeError, UnicodeError):
            self.json({'error': '请求格式无效。'}, 400)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8734)
    args = parser.parse_args()
    with ScheduleServer(('127.0.0.1', args.port), Handler) as server:
        server.demo = Demo()
        server.voice = VoiceService()
        server.lock = threading.RLock()
        print(f'咖啡厅远程上岗演示 http://127.0.0.1:{args.port}/', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.voice.close()


if __name__ == '__main__':
    main()
