'use strict';

const $ = id => document.getElementById(id);
const route = location.pathname.slice(1);
const apiRoot = '/api/' + route;
const fontKey = 'saig34.large.' + route;
const day = stamp => Number(stamp.slice(5,7)) + '月' + Number(stamp.slice(8,10)) + '日';
const time = stamp => stamp.slice(11,16);
const span = shift => day(shift.start) + '　' + time(shift.start) + ' 至 ' +
  (shift.start.slice(0,10) === shift.end.slice(0,10) ? '' : '次日 ') + time(shift.end);
const duration = seconds => [Math.floor(seconds/3600), Math.floor(seconds/60)%60, seconds%60]
  .map(n => String(n).padStart(2, '0')).join(':');
let state, selected = '', pending = false, revision = 0;
const shift = () => state.shifts.find(item => item.id === selected);
const record = () => state.records.find(item => item.shift_id === selected);
const lesson = $('lesson').textContent.trim().replace(/\s+/g, '');
const trainingSpeech = lesson + '学完后，请说“完成培训”。';
let trainingOpen = false;
let pickedShift = '';
const actions = [...document.querySelectorAll('#next-actions button')];
const stopChannel = window.BroadcastChannel && new BroadcastChannel('saig34.stop');
const stopQuestion = $('stop-ask').textContent;
let stopDeadline = 0, stopTimeout, sendingStop = false, stopError = '', stopRequest;

function renderStop() {
  const asking = !!stopDeadline;
  const status = state?.report_status;
  $('stop-question').hidden = $('cancel-stop').hidden = !asking;
  $('emergency-stop').disabled = !!status || sendingStop;
  $('stop-label').textContent = status ? '已急停' : sendingStop ? '正在急停' : asking ? '确认急停' : '急停';
  const message = stopError || (status ? (status==='已收到' ? '管理台已收到，等待解除模拟急停。' : '模拟急停已生效，已通知管理台。') :
    state?.stopped ? '模拟急停中，请等待管理台解除。' : '');
  if ($('stop-state').textContent !== message) $('stop-state').textContent=message;
  $('stop-hint').hidden = asking || !!message;
}
function endQuestion() {
  clearTimeout(stopTimeout);
  stopDeadline = 0;
  renderStop();
  if (state) showVoice();
}
function askStop() {
  stopError = '';
  stopDeadline = Date.now()+30000;
  stopTimeout = setTimeout(()=>{
    endQuestion();
    notify('未收到确认，未触发急停。');
  },30000);
  renderStop();
  showVoice();
  $('stop-question').scrollIntoView({block:'nearest'});
  return stopQuestion;
}
async function triggerStop() {
  if (sendingStop || state?.report_status) return '模拟急停已生效。';
  sendingStop = true;
  stopError = '';
  revision++;
  endQuestion();
  silence();
  try {
    const result = await api('/action',{action:'emergency_stop'});
    state = result.state;
    render();
    stopChannel?.postMessage('changed');
    notify(result.message);
    return result.message;
  } catch {
    stopError = '未确认急停成功，请立即重试并联系现场人员。';
    notify(stopError,true);
    return stopError;
  } finally {
    sendingStop = false;
    renderStop();
  }
}
$('emergency-stop').onclick = ()=>{ stopRequest=triggerStop(); };
$('cancel-stop').onclick = ()=>{
  silence();
  endQuestion();
  notify('已取消，未触发急停。');
  $('emergency-stop').focus({preventScroll:true});
};

// Only complete utterances reach here. A first utterance can only ask the
// question, even when it already contains the words “确认急停”.
function stopCommand(words) {
  if (stopDeadline && Date.now()>=stopDeadline) endQuestion();
  if (stopDeadline) {
    if (/^(退出语音|关闭语音|停止语音|关闭麦克风|别听了)$/.test(words)) {
      stopVoice();
      return '';
    }
    if (/^(?:只是?|仅|只要|没事只是?)(?:暂停计时|暂停|休息一下)$/.test(words) || words==='休息一下') {
      endQuestion();
      return press($('my-pause'));
    }
    if (/^(?:是|是的|是出事了|是的出事了|出事了|有事|有事了|确认|确定|是的确认|确认(?:急|即|紧急|急刹)?停(?:止)?|确定急停|确认出事了)$/.test(words)) {
      $('emergency-stop').click();
      return stopRequest;
    }
    if (/没事|没有|不是|不用|不要|不需要|取消|误触|没出事|别停|不确认|没问题|误报|^不$|^否$/.test(words)) {
      endQuestion();
      return '已取消，未触发急停。';
    }
    return stopQuestion;
  }
  if (!words.includes('停')) return null;
  if (sendingStop || state.report_status) return '模拟急停已触发。';
  if (/^(?:取消急停|不要急停|不用急停|别急停)$/.test(words)) return '未触发急停。';
  return askStop();
}

function notify(text = '', error = false) {
  $('notice').classList.toggle('error', error);
  $('notice').textContent = text;
}

async function api(endpoint, data) {
  const response = await fetch(apiRoot + endpoint, data ? {
    method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(data)
  } : {});
  const result = await response.json();
  if (!response.ok) throw Error(result.error || '暂时无法完成，请重试。');
  return result;
}

function setLarge(enabled, save = true) {
  document.documentElement.classList.toggle('large', enabled);
  $('big-text').setAttribute('aria-pressed', String(enabled));
  $('big-text').textContent = enabled ? '恢复字号' : '大字模式';
  if (save) {
    try { localStorage.setItem(fontKey, String(enabled)); } catch {}
  }
  return enabled ? '已开启大字模式。' : '已恢复原来字号。';
}

const secondsBetween = (from,to) => Math.round((Date.parse(to+'Z') - Date.parse(from+'Z'))/1000);
const inFuture = () => state.controlled && shift() && !record() && state.clock < shift().start;
const outsideShift = () => state.controlled && shift() && !record() &&
  (state.clock < shift().start || state.clock >= shift().end);
const reminderKey = 'saig34.reminders.' + route;
let reminders = true, pendingSpeech = '', liveReminder = '', reminderSpeech;
const seenReminders = new Map();
try { reminders = localStorage.getItem(reminderKey) !== 'off'; } catch {}
function sayDuration(seconds) {
  const h=Math.floor(seconds/3600), m=Math.floor(seconds/60)%60, s=seconds%60;
  return (h ? h+'小时' : '') + (m ? m+'分钟' : '') + (s || !seconds ? s+'秒' : '');
}
function sayTime(stamp) {
  return day(stamp)+Number(stamp.slice(11,13))+'点'+(Number(stamp.slice(14,16)) ? Number(stamp.slice(14,16))+'分' : '整');
}
function timeReport() {
  const s=shift(), r=record();
  const now='现在是模拟北京时间'+sayTime(state.clock)+'。';
  if(!s)return now+'还没有安排班次。';
  if(r?.status==='已结算')return now+'本班已结算。';
  if(state.clock<s.start)return now+sayTime(s.start)+'上岗，还有'+sayDuration(secondsBetween(state.clock,s.start))+'。';
  if(state.clock>=s.end)return now+'本班时间已结束。';
  return now+(r ? r.status : '已到上岗时间')+'，距离下班还有'+sayDuration(secondsBetween(state.clock,s.end))+'。';
}
function workSummary() {
  const r=record();
  if(!r)return '本班还没有开始工作。';
  return '本班已工作'+sayDuration(r.seconds)+'，'+(r.status==='已结算'?'模拟结算':'预计收入')+r.amount+'元。';
}
function tellTime() {
  const text=timeReport();
  notify(text);
  return text;
}
function setReminders(enabled) {
  reminders = enabled;
  try { localStorage.setItem(reminderKey, enabled ? 'on' : 'off'); } catch {}
  renderServices();
  return enabled ? '已开启班前提醒。班前十分钟、五分钟和到点各提醒一次。' : '班前提醒已关闭。';
}

// Only the current window matters. Opening at e.g. 04:59 never plays two alerts.
function reminderWindow(seconds) {
  if (!reminders || !shift() || record() || state.clock >= shift().end || seconds > 600) return '';
  return seconds <= 0 ? 'due' : seconds <= 300 ? 'soon' : 'upcoming';
}
function reminderText(seconds) {
  if (seconds > 0) return '班前提醒，还有' + sayDuration(seconds) + '上岗。';
  const next = !state.employee.trained_at ? '请先完成培训。' :
    state.robot_busy ? '机器人使用中，请稍等。' : '可以开始上岗。';
  return '到上岗时间了。' + next;
}
function remind() {
  if (!state) return;
  const s = shift(), seconds = s ? secondsBetween(state.clock,s.start) : 0;
  const stage = reminderWindow(seconds);
  const key = s && reminderKey + '.' + s.id + '.' + s.start;
  const token = stage && key + '.' + stage;
  if (liveReminder !== token) {
    if (reminderSpeech && endSpeech === reminderSpeech) silence();
    liveReminder = token;
    pendingSpeech = '';
    $('reminder-alert').textContent = '';
    if (stage) {
      // Only check storage on entry. If it is unavailable, deduplicate in memory.
      let last = seenReminders.get(key);
      try { last = localStorage.getItem(key) || last; } catch {}
      if (last !== stage) {
        seenReminders.set(key, stage);
        try { localStorage.setItem(key, stage); } catch {}
        $('reminder-alert').textContent = reminderText(seconds);
        pendingSpeech = token;
      }
    }
  }
  if (!stage || pendingSpeech !== token || endSpeech || capture.muted ||
      (capture.active && (capture.processing || capture.detected || !capture.ready))) return;
  // Local voices may arrive asynchronously on a fresh page.
  if (!localVoice()) return;
  pendingSpeech = '';
  read(reminderText(seconds), false);
  reminderSpeech = endSpeech;
}
function renderClock() {
  const s = shift(), seconds = s ? secondsBetween(state.clock,s.start) : 0;
  const stage = reminderWindow(seconds);
  $('reminder-toggle').textContent = reminders ? '关闭班前提醒' : '开启班前提醒';
  $('countdown').hidden = !state.controlled && !stage;
  $('countdown').className = stage;
  $('reminder-label').hidden = !stage;
  if (stage) $('reminder-label').textContent = reminderText(seconds);
  const remaining = !stage && inFuture() ? ' · 距上岗 ' + duration(seconds) : '';
  $('clock-line').textContent = '虚拟时间 ' + day(state.clock) + ' ' + state.clock.slice(11,19) +
    remaining + (state.controlled && !state.running ? ' · 已暂停' : '');
  remind();
}
function renderServices() {
  $('staff-tools').hidden=!state.employee.trained_at;
  $('tell-time').textContent=record()?'现在几点':'班前报时';
  renderClock();
}

function workCommand(phrase) {
  if (/^(报时|班前报时|报个时|报一下时间|现在几点了?|现在是什么时间|几点了?|还有多久(?:上班|上岗|下班)|离(?:上班|上岗|下班)还有多久|我还有多久上班|什么时候上班|我?今天几点上班|我?几点(?:上班|上岗|下班)|现在时间|查看时间|上班时间|距离上班还有多久|现在几点钟了?)$/.test(phrase))return tellTime();
  if (/^(工资多少|查工资|查看工时|今天赚了多少钱|我赚了多少钱|我工作了多久|我上了多久班|工作了多久|我上了多长时间|我挣了多少钱)$/.test(phrase))return workSummary();
  if (/^(?:开启|打开|设置|取消|关闭)?(?:班前提醒|上班提醒|到点提醒我|上班前提醒我)$/.test(phrase)){
    return setReminders(!/^(关闭|取消)/.test(phrase));
  }
  return null;
}

function step() {
  const s = shift(), r = record();
  if (state.stopped) return ['模拟急停中', '查看班次', r?.status==='已暂停' ? ['my-finish'] : []];
  if (r?.status === '已结算') return ['已结算', '查看结算', []];
  if (!state.employee.trained_at) return trainingOpen
    ? ['培训中', '完成培训', ['my-train']]
    : ['待培训', '开始培训', ['start-training']];
  if (!s) return ['暂无班次', '查看班次', ['edit-needs']];
  if (state.robot_busy) return ['机器人使用中', '查看班次', []];
  if (outsideShift()) return [inFuture()?'未到上岗时间':'班次已结束', '班前报时', []];
  if (!r) return ['可以上岗', '开始上岗', ['my-start']];
  if (state.clock >= s.end) return ['班次已结束', '下岗结算', ['my-finish']];
  if (r.status === '已暂停') return ['已暂停', '继续计时', ['my-resume','my-finish']];
  return ['计时中', '休息一下', ['my-pause','my-finish']];
}

function showVoice() {
  const [,phrase,buttons] = step();
  const listening = capture.active;
  numberControls();
  $('voice-button').setAttribute('aria-pressed', String(listening));
  $('voice-stop').hidden = !listening;
  if(state?.hosted){
    $('voice-button').removeAttribute('aria-pressed');
    $('voice-button').classList.add('text-command');
    $('voice-label').textContent='输入文字指令';
    $('voice-sub').textContent='试用环境未装语音模型，可用键盘或点按下方按钮';
    return;
  }
  const label = listening ? voicePhase : '开始语音操作';
  if ($('voice-label').textContent !== label) $('voice-label').textContent = label;
  const hint = buttons.length === 2 ? '“' + phrase + '” 或 “下岗结算”' : '“' + phrase + '”';
  const prompt = stopDeadline ? '请说“确认急停”或“没事”' : !listening ? '开启一次，就能说“' + phrase + '”' :
    voicePhase === '正在打开麦克风' ? '首次使用请允许麦克风' :
    voicePhase === '正在准备' ? '马上就好' :
    voicePhase === '正在识别' ? '请稍等' :
    voicePhase === '正在朗读' ? '读完后可以接着说' :
    buttons.length === 1 && buttons[0] !== 'edit-needs' ? '说' + hint + ' 或 “点一号”' : '请说' + hint;
  if ($('voice-sub').textContent !== prompt) $('voice-sub').textContent = prompt;
}

let lastHistory = '';
function renderHistory() {
  const list = $('my-records');
  const settled = state.records.filter(row => row.status === '已结算');
  const signature = JSON.stringify(settled);
  if (signature === lastHistory) return;
  lastHistory = signature;
  if (!settled.length) {
    list.textContent = '暂无结算记录。';
    return;
  }
  // The voice command “查看结算” also reads the full text of these rows.
  const rows = settled.map(row => {
    const article = document.createElement('article');
    article.className = 'record';
    const heading = document.createElement('h3');
    heading.textContent = '工作 ' + duration(row.seconds);
    const amount = document.createElement('strong');
    amount.textContent = '模拟结算 ' + row.amount + ' 元。';
    const segments = document.createElement('p');
    segments.textContent = row.segments.map(([a,b]) => day(a) + ' ' + time(a) +
      ' 至 ' + day(b) + ' ' + time(b)).join('，') + '。';
    heading.append('。',amount);
    article.append(heading,segments);
    return article;
  });
  list.replaceChildren(...rows);
}

function render(resetForm = false) {
  const e = state.employee;
  if(state.hosted)document.querySelector('.employee-link').hidden=true;
  if (state.report_status && stopDeadline) endQuestion();
  if (state.report_status) stopError = '';
  renderStop();
  if (e.trained_at) trainingOpen = false;
  const ownActive = state.records.find(r => r.status !== '已结算');
  if (ownActive) selected = ownActive.shift_id;
  if (!ownActive && state.controlled && state.shifts.length > 1 && (!pickedShift || pickedShift !== selected)) {
    const upcoming = state.shifts.find(s=>s.end>state.clock && !state.records.some(r=>r.shift_id===s.id));
    if (upcoming) selected = upcoming.id;
  }
  if (!shift()) selected = state.shifts.find(s => !state.records.some(r => r.shift_id === s.id))?.id || state.shifts[0]?.id || '';
  const s = shift(), r = record();
  renderServices();
  const [status,,buttons] = step();
  const title = e.name + '，你好';
  if ($('employee-title').textContent !== title) {
    document.title = e.name + '的班次 · 咖啡值班台';
    $('route-label').textContent = e.id;
    $('employee-title').textContent = title;
    let large = e.support === '希望大字显示';
    try {
      const preference = localStorage.getItem(fontKey);
      if (preference !== null) large = preference === 'true';
    } catch {}
    setLarge(large, false);
  }
  $('shift-summary').textContent = !s ? '还没有排班，可以先填写可工作时间。' :
    span(s) + (state.robot_busy && !r ? ' · 请稍后再上岗' : '');
  $('work-state').hidden = false;
  if ($('work-state').textContent !== status) $('work-state').textContent = status;
  $('work-state').classList.toggle('wait', ['已暂停','待培训','机器人使用中'].includes(status));
  $('training').hidden = !trainingOpen;
  $('training-badge').textContent = e.trained_at ? '培训已完成 · ' + day(e.trained_at) + ' ' + time(e.trained_at) : '尚未完成培训';
  $('work-totals').hidden = !r;
  const settled = r?.status === '已结算';
  $('my-duration').textContent = duration(r?.seconds || 0);
  $('pay-label').textContent = settled ? '模拟结算' : '预计收入';
  $('my-payment').textContent = '¥' + (r?.amount || '0.00');
  const focused = document.activeElement;
  for (const button of actions) button.hidden = !buttons.includes(button.id);
  if (actions.includes(focused) && focused.hidden) {
    (buttons.length ? $(buttons[0]) : $('voice-button')).focus({preventScroll:true});
  }
  $('voice-button').disabled = false;

  $('shift-picker').hidden = state.shifts.length < 2;
  $('my-shift').disabled = !!ownActive;
  const options = $('my-shift').options;
  if (options.length !== state.shifts.length || state.shifts.some((item,i) => item.id !== options[i].value)) {
    $('my-shift').replaceChildren(...state.shifts.map(item => new Option(span(item), item.id)));
  }
  $('my-shift').value = selected;
  if (resetForm || !$('needs').open) {
    $('my-available-start').value = e.window.start.slice(0,16);
    $('my-available-end').value = e.window.end.slice(0,16);
    $('my-support').value = e.support;
  }
  renderHistory();
  weekly?.render(e.week);
  if (e.week) {
    const next = state.shifts.filter(s=>s.roster===e.week.monday);
    const summary = e.week.pending ? '时段已更新，等待管理台同步。' :
      next.length ? '下周已排班　'+next.map(span).join('，') :
      e.week.generated && e.week.slots.length ? '已同步，暂未排到合适的班次。' : '';
    const status = $('week-roster');
    if (status.textContent !== summary) status.textContent = summary;
    status.classList.toggle('waiting',e.week.pending);
  }
  showVoice();
}

async function action(kind, data = {}) {
  if (pending || sendingStop || !state) return '';
  const id = selected;
  pending = true;
  const version = ++revision;
  const send = async (action, fields = {}) => {
    const result = await api('/action', {action, shift_id:id, ...fields});
    if (version !== revision) throw Error('急停处理中，请核对最新状态。');
    state = result.state;
    return result.message;
  };
  try {
    const s = shift();
    const starting = kind === 'start' && !record();
    if (!state.employee.trained_at && (starting || kind === 'train') && !trainingOpen) {
      throw Error('请先选择“开始培训”。');
    }
    if (starting && !state.employee.trained_at) throw Error('学完三步后，请选择“完成培训”。');
    if (starting && !s) throw Error('暂时没有可上的班次。');
    if (starting && state.robot_busy) throw Error('机器人正在使用中，请稍等。');
    if (starting && outsideShift()) throw Error(timeReport());
    let message = await send(kind, kind === 'train' ? {read:true} : data);
    render(kind === 'availability');
    if (kind === 'week') return message;
    const short = {
      support: '操作需求已保存。', train: '培训已完成。', start: '已上岗。', pause: '计时已暂停。', resume: '已继续计时。',
      finish: '已下岗，模拟结算 ' + (record()?.amount || '0.00') + ' 元。'
    };
    if (kind !== 'start' || starting) message = short[kind] || message;
    notify(message);
    return message;
  } catch (error) {
    render();
    const message = error instanceof TypeError ? '连接中断，请稍后再试。' : error.message;
    if (kind === 'week') throw Error(message);
    notify(message, true);
    return message;
  } finally {
    pending = false;
  }
}

function startTraining() {
  if (state.employee.trained_at) return '已完成培训。';
  trainingOpen = true;
  notify();
  render();
  if (!capture.active) $('training').focus();
  else $('training').scrollIntoView({block:'nearest'});
  return trainingSpeech;
}

function pageText() {
  const r = record();
  const [status, phrase] = step();
  const details = trainingOpen ? lesson : r ?
    '已工作' + Math.floor(r.seconds/60) + '分钟' + r.seconds%60 + '秒，模拟收入' + r.amount + '元。' : '';
  return $('employee-title').textContent + '。' + $('shift-summary').textContent + '。' + status + '。' +
    ($('reminder-label').hidden ? '' : $('reminder-label').textContent) +
    details + '可以说，' + phrase + '。下周可工作时段，可以说“读出下周时段”或“复制上一周”。';
}

let endSpeech;
function silence() {
  if (endSpeech) {
    endSpeech();
    speechSynthesis.cancel();
  }
}

function localVoice() {
  const voices = window.speechSynthesis?.getVoices().filter(v => v.localService) || [];
  return voices.find(v => /^zh[-_](CN|Hans)/i.test(v.lang)) || voices.find(v => /^zh/i.test(v.lang));
}
function speak(text, explicit = false) {
  silence();
  const voice = localVoice();
  if (!voice) {
    if (explicit) notify('本机没有可用的中文朗读声音，可使用系统读屏。', true);
    return;
  }
  return new Promise(resolve => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = .95;
    $('read-label').textContent = '停止朗读';
    const timeout = setTimeout(silence, 45000);
    const finish = () => {
      if (endSpeech !== finish) return;
      clearTimeout(timeout);
      endSpeech = null;
      $('read-label').textContent = '朗读本页';
      resolve();
    };
    endSpeech = finish;
    u.onend = finish;
    u.onerror = () => {
      if (endSpeech === finish && explicit) notify('暂时无法朗读，可使用系统读屏。', true);
      finish();
    };
    try { speechSynthesis.speak(u); } catch { u.onerror(); }
  });
}
window.speechSynthesis?.getVoices();

const simplified = {
  開:'开',關:'关',暫:'暂',繼:'继',續:'续',崗:'岗',語:'语',聲:'声',啟:'启',閉:'闭',練:'练',
  結:'结',計:'计',時:'时',訓:'训',課:'课',讀:'读',體:'体',請:'请',確:'确',認:'认',聽:'听',
  點:'点',擊:'击',鈕:'钮',號:'号',個:'个',選:'选',項:'项',還:'还',幹:'干',麼:'么',讓:'让',現:'现',這:'这',鍵:'键',換:'换',調:'调',幾:'几',錄:'录',進:'进',鐘:'钟',詢:'询',領:'领',幫:'帮',學:'学',頁:'页',顯:'显',麥:'麦',風:'风'
};
function normalize(text) {
  return text.normalize('NFKC').replace(/[，。！？、：\s.,!?:「」“”"'《》]/g, '')
    .replace(/./gu, c => simplified[c] || c);
}

// Work only with first-party employee controls. Never click arbitrary page
// content, untrusted recognition output, or a hidden/disabled business action.
const weekly = typeof WeeklyTimes === 'undefined' ? null : new WeeklyTimes();
const activators = [
  ...actions, $('tell-time'), $('read-page'), $('big-text'),
  ...document.querySelectorAll('#more summary, #more button:not(#run-command), #more a.employee-link'),
  ...document.querySelectorAll('#week button')
];
const nameOf = el => el.textContent.trim().replace(/\s+/g,'');
function available(el) {
  if (!el || el.disabled || el.closest('[hidden]')) return false;
  for (let p=el.parentElement; p; p=p.parentElement) {
    if (p.tagName === 'DETAILS' && !p.open && p.firstElementChild !== el) return false;
  }
  return true;
}
function visibleControls() {
  return activators.filter(available);
}
function numberControls() {
  let index = 0;
  for (const el of activators) {
    if (capture.active && available(el)) {
      const number = String(++index);
      if (el.dataset.voice !== number) el.dataset.voice = number;
    } else if (el.hasAttribute('data-voice')) el.removeAttribute('data-voice');
  }
}
for (const details of document.querySelectorAll('details')) details.addEventListener('toggle', numberControls);

let spokenClick;
function runControl(handler) {
  if (spokenClick) {
    spokenClick.result = handler(true);
  } else {
    handler(false);
  }
}
function highlight(el) {
  el.classList.add('voice-hit');
  el.scrollIntoView({block:'nearest'});
  setTimeout(()=>el.classList.remove('voice-hit'),900);
}
async function press(el) {
  if (!available(el) || !activators.includes(el)) return nextHint();
  if (pending) return '正在处理，请稍等。';
  highlight(el);
  const task = {};
  spokenClick = task;
  try { el.click(); } finally { spokenClick = null; }
  if (el.tagName === 'SUMMARY') {
    numberControls();
    const section = el.parentElement;
    if (section.open) section.scrollIntoView({block:'nearest'});
    return (section.open ? '已打开' : '已收起') + nameOf(el) + '。';
  }
  return await task.result || '';
}
function nextHint() {
  if (record()?.status === '已结算') return '本班已结束，模拟结算 ' + record().amount + ' 元。';
  if (outsideShift() && state.employee.trained_at) return timeReport();
  if (!state.employee.trained_at && !trainingOpen) return '请先选择“开始培训”。';
  return '现在可以说“' + step()[1] + '”。';
}
function reveal(id, open = true) {
  const panel = $(id);
  if (id !== 'more' && open) $('more').open = true;
  panel.open = open;
  numberControls();
  panel.querySelector('summary').scrollIntoView({block:'nearest'});
  return (open ? '已打开' : '已收起') + nameOf(panel.querySelector('summary')) + '。';
}
function handlePanel(phrase) {
  const closing = /^(收起|关掉|关闭|折叠)/.test(phrase);
  const name = phrase.replace(/^(展开|打开|查看|进入|收起|关掉|关闭|折叠)/,'');
  for (const [id,aliases] of [
    ['more',['更多','选项']], ['needs',['排班需求','我的需求','填写可工作时间','可工作时间']],
    ['history',['结算记录','培训记录']], ['commands',['语音帮助','文字指令']]
  ]) {
    const panel = $(id);
    if (name !== nameOf(panel.querySelector('summary')) && !aliases.includes(name)) continue;
    if (!closing && phrase === name && available(panel.querySelector('summary'))) return press(panel.querySelector('summary'));
    return reveal(id, !closing);
  }
  return null;
}
function integer(word) {
  if (/^\d+$/.test(word)) return Number(word);
  const digits = '零一二三四五六七八九';
  word = word.replaceAll('两','二').replaceAll('〇','零');
  const parts = word.split('十');
  if (parts.length === 2) return (parts[0] ? digits.indexOf(parts[0]) : 1)*10 + digits.indexOf(parts[1]);
  return Number([...word].map(c => digits.indexOf(c)).join(''));
}
function clockValue(raw, fallbackDay) {
  const value = raw.replace(/：/g,':').replace(/\s/g,'');
  const m = value.match(/^(?:([一二三四五六七八九十\d]+)月([一二三四五六七八九十\d]+)[日号])?(上午|下午|早上|晚上|中午)?([零〇一二两三四五六七八九十\d]+)(?:点|时|:)(半|[零〇一二两三四五六七八九十\d]+分?)?$/);
  if (!m) return null;
  let hour = integer(m[4]);
  const minute = m[5] === '半' ? 30 : integer((m[5] || '0').replace('分',''));
  if (['下午','晚上','中午'].includes(m[3]) && hour < 12) hour += 12;
  if (m[3] === '上午' && hour === 12) hour = 0;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  const two = n => String(n).padStart(2,'0');
  const date = m[1] ? fallbackDay.slice(0,4)+'-'+two(integer(m[1]))+'-'+two(integer(m[2])) : fallbackDay;
  const valueISO = date + 'T' + two(hour) + ':' + two(minute);
  const field = document.createElement('input');
  field.type = 'datetime-local';
  field.value = valueISO;
  return field.value || null;
}
function fillByVoice(phrase) {
  const support = [...$('my-support').options].find(o => [o.value,o.value.replace(/^希望/,'')].includes(
    phrase.replace(/^(选择|我需要|需要|我希望|改为|改成)/,'')));
  if (support) {
    reveal('needs');
    $('my-support').value = support.value;
    highlight($('my-support'));
    return '已选择' + support.value + '。要保存，请说“提交操作需求”。';
  }
  const range = phrase.match(/^(?:我|我的)?(?:工作时间|排班时间|可用时段|可工作时间|上班时间|可以工作)(?:是|从|改到|改成|改为|设为)?(.+?)(?:到|至)(.+)$/);
  if (!range) return null;
  const start = $('my-available-start'), end = $('my-available-end');
  const a = clockValue(range[1],start.value.slice(0,10));
  const b = a && clockValue(range[2],a.slice(0,10));
  if (!b || b <= a) return '请说明开始和结束时间。跨日时请说出两天的日期。';
  reveal('needs');
  start.value = a;
  end.value = b;
  highlight(start);
  return '已填写' + day(a) + time(a) + '至' + day(b) + time(b) + '。要保存，请说“保存可用时段”。';
}

// Map casual requests to the same buttons as touch and keyboard. A sentence
// must resolve unambiguously; partial matches never start a shift or settle it.
async function command(raw, spokenTargets = null) {
  if (!state) return null;
  const words = normalize(raw.replace(/(\d)[:：](\d)/g,'$1点$2'));
  const emergency = stopCommand(words);
  if (emergency !== null) return emergency;
  const phrase = words.replace(/^(?:你好|麻烦你?|请你?|能不能|能否|可以|帮我|给我|替我|为我|我现在想|我想要?|我要|我需要|我准备|现在|来|把)+/,'')
    .replace(/(?:可以吗|好吗|吧|谢谢|一下好吗|好不好|一下子)$/,'');
  if (/不要|不想|我不|不用|不需要|暂不|先不|还没|别帮|先别|别提交|不提交/.test(words)) return null;
  const work = workCommand(phrase);
  if (work !== null) return work;
  if (phrase === '别听了') { stopVoice(); return ''; }
  if (!phrase || /不要|别|不想|不能|取消|不用|先不|不需要|不可以|不准|还没|没有|别再/.test(phrase)) return null;
  const target = phrase.replace(/^(?:点击|点按|按下|点开|选择|按|点|执行)(?:一下)?(?:这个|那个)?/,'').replace(/(?:这个|那个|的)?(?:按钮|按键|键)$/,'');
  const weekResult = weekly?.command(target);
  if (weekResult != null) return weekResult;
  if (/^(退出语音|停止语音|关闭语音|关掉语音|停止聆听|退出语音操作|关闭语音控制|关闭麦克风|关掉麦克风|别听了)$/.test(target)) {
    stopVoice();
    return '';
  }
  if (/^(我能做什么|能做什么|有什么按钮|有哪些按钮|读出按钮|怎么操作|下一步做什么|该怎么做|帮助|有什么功能|怎么用|我可以说什么)$/.test(target)) {
    return '可以说，' + visibleControls().slice(0,7).map((el,i)=> (i+1)+'号，'+nameOf(el)).join('。') + '。';
  }
  const number = target.match(/^第?([零一二两三四五六七八九十\d]+)(?:号|个)$/);
  if (number || (/^(?:点击|点|按|选择)/.test(phrase) && /^[一二两三四五六七八九十\d]+$/.test(target))) {
    const index = integer(number ? number[1] : target);
    const el = visibleControls()[index-1];
    if (el && spokenTargets && (spokenTargets[index-1]?.el !== el || spokenTargets[index-1]?.label !== nameOf(el))) {
      return '按钮已变化，请说“读出按钮”。';
    }
    return el ? press(el) : '没有这个编号。请说“读出按钮”。';
  }
  if (/^(往|向)?(上|下)(翻|滑|滚动|翻页|滑动)(一下|一页)?$/.test(target) || /^(上一页|下一页)$/.test(target)) {
    const up = target.includes('上');
    window.scrollBy(0,innerHeight*(up ? -.7 : .7));
    return up ? '已向上翻。' : '已向下翻。';
  }
  if (/^(回到顶部|返回顶部|回到上面|回到首页|回到主界面|滑到底部|翻到底部|到底部)$/.test(target)) {
    const bottom = target.includes('底部');
    window.scrollTo(0,bottom ? document.documentElement.scrollHeight : 0);
    return bottom ? '已到页面底部。' : '已回到顶部。';
  }
  if (/^(返回|返回上一步|收起|收起来)$/.test(target)) {
    const last = [...document.querySelectorAll('details[open]')].filter(d => available(d.querySelector('summary'))).pop();
    if (last) return reveal(last.id,false);
    window.scrollTo(0,0);
    return '已回到顶部。';
  }
  const exact = visibleControls().filter(el => normalize(nameOf(el)) === target);
  if (exact.length === 1) return press(exact[0]);
  const panel = handlePanel(target);
  if (panel !== null) return panel;
  if (/^(查看班次|查班|查看我的班次|我的班次|看一下我的班次|帮我读一下|读一下|朗读|读给我听|念一下|读一下本页|读一下页面|读一遍|再读一遍|我?(?:今天)?(?:是)?几点(?:上班|下班|上岗)|什么时候上班)$/.test(target)) return press($('read-page'));
  if (/^(打开大字|开启大字|放大|大字|把?字放大|字体放大|字调大|字体调大|字太小了|放大字体|大一点|字大一点|字放大一点|看不清)(模式|一点|一些|一下)?$/.test(target)) {
    return document.documentElement.classList.contains('large') ? '已是大字模式。' : press($('big-text'));
  }
  if (/^(关闭大字|关闭大字模式|恢复原来字号|恢复字号|缩小|缩小字体|字调小|字缩小)(一点|一下)?$/.test(target)) {
    return document.documentElement.classList.contains('large') ? press($('big-text')) : '已是原来字号。';
  }
  if (/^(朗读培训|阅读培训|听培训|读一下培训|再读一次培训)$/.test(target)) return state.employee.trained_at ? lesson : startTraining();
  if (/^(查看结算|结算多少|我赚了多少钱|今天赚了多少钱|工资多少)$/.test(target)) return $('my-records').textContent;
  const alternatives = [
    ['start-training', /^(开始培训|开始学习|参加培训|培训|去培训|打开培训|上课|我要参加培训|学一下|开始上课)$/],
    ['my-train', /^(完成培训|完成培训打卡|我已学完完成培训|我已学完|培训完成|我?学完了|我?看完了|我?听完了|我?学好了|我?培训完了|我?培训已完成|培训打卡|我?已经学完了|我?学完了完成培训)$/],
    ['my-start', /^(开始上岗|上岗|开始上工|上班|开始上班|开始工作|上班打卡|打卡上班|签到上班|开始值班|上班了|去上班)$/],
    ['my-pause', /^(暂停计时|暂停|暂停一下|暂停工作|休息|休息一下|休息一会儿?|休息会儿?|先休息一下|停一下|歇一会儿?|歇会儿?|暂停一下计时)$/],
    ['my-resume', /^(继续计时|继续|恢复计时|继续上班|接着上班|继续工作|接着工作|我回来了|恢复工作)$/],
    ['my-finish', /^(下岗结算|下岗|下班|下班了|结束工作|下班打卡|打卡下班|下班结算|结束今天的工作|结束本班)$/]
  ];
  const match = alternatives.find(([,pattern])=>pattern.test(target));
  if (match) return press($(match[0]));
  if (/^(开始|下一步|点下一步|开始吧)$/.test(target)) {
    const main = actions.filter(available);
    if (main.length === 1 && ['start-training','my-start'].includes(main[0].id)) return press(main[0]);
    return nextHint();
  }
  const shiftIndex = target.match(/^(?:切换到|选)?第([一二两三四五六七八九十\d]+)(?:个班次|班)$/);
  if (shiftIndex && !$('my-shift').disabled) {
    const option = $('my-shift').options[integer(shiftIndex[1])-1];
    if (!option) return '没有这个班次。';
    $('my-shift').value = option.value;
    $('my-shift').dispatchEvent(new Event('change'));
    return '已选' + option.textContent + '。';
  }
  return fillByVoice(target);
}

let voicePhase = '', misses = 0, atSpeechStart = null;
function showCaption(text, final=false) {
  $('voice-caption').hidden = !text;
  $('voice-caption').textContent = text ? (final ? '听到：' : '听写中：') + text.slice(-60) : '';
}
function phase(text) {
  voicePhase = text;
  if (text === '听到声音了') atSpeechStart = visibleControls().map(el => ({el, label:nameOf(el)}));
  if (state) showVoice();
  if (text.includes('聆听') && reminders) queueMicrotask(remind);
  if (text !== '听到声音了') {
    $('voice-state').textContent = text.includes('聆听') ? text + '。' + $('voice-sub').textContent : text;
  }
}

async function heard(text) {
  const ticket = capture.generation;
  showCaption(text,true);
  $('voice-text').value = text;
  notify();
  const response = await command(text, atSpeechStart);
  if (ticket !== capture.generation) return;
  let feedback = response;
  if (response === null) {
    misses++;
    feedback = '请说“' + step()[1] + '”。';
    notify('还在听。' + feedback);
    if (misses > 1) feedback = '';
  } else {
    misses = 0;
    if (response !== trainingSpeech && !$('notice').classList.contains('error')) notify(response);
  }
  if (feedback) {
    phase('正在朗读');
    const guide = /^(培训已完成|已上岗|计时已暂停|已继续计时)/.test(feedback);
    const hint = guide ? '可以说，' + step()[1] + '。' : '';
    await speak(feedback + hint);
  }
  if (ticket === capture.generation) phase('正在准备');
}

const capture = new OpenDiveCapture(phase, heard, message => {
  endQuestion();
  phase('语音已关闭');
  notify(message, true);
}, level => { $('mic-meter').style.width = level + '%'; }, showCaption);

function stopVoice(report = true) {
  endQuestion();
  silence();
  if (capture.active) capture.stop(false, report);
  capture.muted = false;
  atSpeechStart = null;
  if (state) showVoice();
}
$('voice-button').onclick = () => {
  if(state?.hosted){
    $('more').open=$('commands').open=true;
    $('voice-text').focus();
    return;
  }
  if (capture.active) return stopVoice();
  if (pending) return;
  silence();
  notify();
  misses = 0;
  capture.start();
};
// Every speech activation calls the same enabled element as a user click.
// Keep the microphone muted while the page itself is speaking.
$('big-text').onclick = () => runControl(() => setLarge(!document.documentElement.classList.contains('large')));
$('reminder-toggle').onclick = () => runControl(voice => {
  const message = setReminders(!reminders);
  if (!voice) notify(message);
  return message;
});
window.addEventListener('storage', event => {
  if (event.key !== reminderKey) return;
  reminders = event.newValue !== 'off';
  if (state) renderServices();
});
async function read(text,explicit=true) {
  if (endSpeech) {
    silence();
    return;
  }
  const ticket = capture.generation;
  capture.muted = true;
  if (capture.active) phase('正在朗读');
  try { await speak(text, explicit); }
  finally {
    if (ticket === capture.generation) {
      capture.muted = false;
      if (capture.active) {
        capture.resetCapture();
        phase('正在准备');
      }
    }
  }
}
$('read-page').onclick = () => runControl(voice => {
  if (!state) return '';
  return voice ? pageText() : read(pageText());
});
$('start-training').onclick = () => runControl(() => startTraining());
$('read-lesson').onclick = () => runControl(voice => {
  if (state && !state.employee.trained_at) startTraining();
  return voice ? lesson : read(lesson);
});
$('my-shift').onchange = event => {
  selected = pickedShift = event.target.value;
  notify();
  render();
};
$('edit-needs').onclick = () => runControl(voice => {
  reveal('needs');
  if (!voice) $('my-available-start').focus();
  return '已打开排班需求。可以说，工作时间从上午九点到上午十一点。';
});
for (const button of document.querySelectorAll('[data-action]')) {
  button.onclick = event => {
    if (event.detail > 1 || pending) return;
    runControl(() => action(button.dataset.action));
  };
}
$('tell-time').onclick = () => runControl(voice => {
  const text=tellTime();
  if (!voice) read(text,false);
  return text;
});
$('needs-form').onsubmit = event => {
  event.preventDefault();
  runControl(() => action('availability', {start:$('my-available-start').value, end:$('my-available-end').value}));
};
$('support-form').onsubmit = event => {
  event.preventDefault();
  runControl(() => action('support', {support:$('my-support').value}));
};
$('command-form').onsubmit = async event => {
  event.preventDefault();
  notify();
  const message = await command($('voice-text').value);
  if (message === null) notify('请试试“' + step()[1] + '”。', true);
  else if (message !== trainingSpeech && !$('notice').classList.contains('error')) notify(message);
};
window.addEventListener('keydown', event => {
  if (event.key === 'Escape') stopVoice();
  if (event.repeat && ['Enter',' '].includes(event.key) && event.target.tagName === 'BUTTON') event.preventDefault();
});
window.addEventListener('pagehide', () => stopVoice(false));
// React to /clock even when the browser throttles background intervals.
const clockUpdates = window.BroadcastChannel && new BroadcastChannel('saig34.clock');
if (clockUpdates) clockUpdates.onmessage = () => refresh();
if (stopChannel) stopChannel.onmessage = () => refresh();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopVoice(false);
  else refresh();
});

let refreshing = false, disconnected = false;
async function refresh() {
  if (refreshing || pending || sendingStop || (document.hidden && !reminders)) return;
  refreshing = true;
  const observed = revision;
  try {
    const next = await api('/state');
    if (observed !== revision) return;
    if (disconnected) notify();
    disconnected = false;
    if (JSON.stringify(next) !== JSON.stringify(state)) {
      const reset = !state;
      state = next;
      render(reset);
    } else if (pendingSpeech) remind();
  } catch {
    disconnected = true;
    notify('暂时连不上值班台，正在重试。', true);
  } finally { refreshing = false; }
}
refresh();
setInterval(refresh, 1000);
