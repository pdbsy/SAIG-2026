'use strict';
const $ = id => document.getElementById(id);
let showingNext = false;
let state = null, currentView = "schedule", pending = false, revision = 0;
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const time = stamp => stamp?.slice(11,16) || '';
const date = stamp => `${Number(stamp.slice(5,7))}月${Number(stamp.slice(8,10))}日`;
const weekday = day => '周' + '日一二三四五六'[new Date(day + 'T00:00:00Z').getUTCDay()];
const stamp = value => `${date(value)} ${value.slice(11,19)}`;
const range = item => `${date(item.start)} ${time(item.start)}–${item.start.slice(0,10) === item.end.slice(0,10) ? '' : '次日 '}${time(item.end)}`;
const clockFormat = seconds => [Math.floor(seconds/3600), Math.floor(seconds/60)%60, seconds%60].map(n => String(n).padStart(2,'0')).join(':');
const person = id => state.employees.find(e => e.id === id);
const personName = id => `${person(id).id} ${person(id).name}`;
const money = amount => `¥${Number(amount).toFixed(2)}`;
function feedback(message, error=false, quiet=false) {
  $('stop-error').textContent = error && $('stop-dialog').open ? message : '';
  $('feedback').classList.toggle('sr-only', quiet);
  $('feedback').textContent = message;
  $('feedback').classList.toggle('error', error);
}
const stopChannel = window.BroadcastChannel && new BroadcastChannel('saig34.stop');
function renderStops() {
  const reports=state.stop_reports || [];
  const next=reports.find(report=>!report.acknowledged);
  const dialog=$('stop-dialog');
  $('stop-banner').hidden=!reports.length;
  $('reset').hidden=!!state.hosted;
  $('reset').disabled=!!reports.length;
  $('release-stop').disabled=!!next;
  if (reports.length) {
    $('stop-summary').textContent=reports.map(r=>personName(r.employee)+' · '+stamp(r.time)).join('，')+
      '。解除后需员工手动恢复计时。';
    $('release-stop').dataset.report=reports.at(-1).id;
  }
  if (!next) {
    if(dialog.open) dialog.close();
    return;
  }
  if (dialog.open && Number($('ack-stop').dataset.report)===next.id) return;
  if (dialog.open) dialog.close();
  $('ack-stop').dataset.report=next.id;
  $('stop-details').textContent=personName(next.employee)+' 触发了模拟急停。虚拟时间 '+stamp(next.time)+'。';
  $('stop-effect').textContent=(next.operator ? personName(next.operator)+' 的计时已暂停。' : '当前没有员工计时。')+
    '请核查情况。确认收到后仍保持急停。';
  $('stop-error').textContent='';
  dialog.showModal();
}
$('stop-dialog').addEventListener('cancel',event=>event.preventDefault());
for (const [id,kind] of [['ack-stop','ack_stop'],['release-stop','release_stop']]) {
  $(id).onclick=async event=>{
    if (event.detail>1 || pending) return;
    if (await action(kind,{id:Number($(id).dataset.report)})) stopChannel?.postMessage('changed');
  };
}
async function api(path, payload) {
  const options = payload === undefined ? {} : {method:'POST', headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)};
  let response;
  try { response = await fetch(path, options); } catch { throw new Error('无法连接演示服务，请检查本地服务是否运行。'); }
  const result = await response.json();
  if(!response.ok) throw new Error(result.error || '请求未完成。');
  return result;
}
function showView(view, moveFocus=true) {
  if (currentView !== view) $('feedback').classList.add('sr-only');
  currentView = view;
  $('sync-panel').hidden = !state?.roster || view !== 'schedule';
  for (const block of document.querySelectorAll('.view')) block.hidden = block.id !== view;
  for (const button of document.querySelectorAll('.nav')) {
    if (button.dataset.view === view) button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  }
  if (moveFocus) {
    const heading = $(`${view}-title`);
    heading.setAttribute('tabindex','-1');
    heading.focus({preventScroll:true});
    heading.scrollIntoView({block:'nearest'});
  }
}
function renderSync() {
  const r=state.roster;
  $('sync-panel').hidden=!r || currentView !== 'schedule';
  if (!r) return;
  const submitted=state.employees.filter(e=>e.week.slots.length);
  const names=ids=>ids.map(id=>personName(id)).join('、');
  const line=(id,text)=>{if ($(id).textContent!==text) $(id).textContent=text;};
  line('sync-dates',date(r.monday)+' 至 '+date(r.sunday));
  line('sync-count',submitted.length+' 人已填写 · '+(r.pending.length ?
    r.pending.length+' 人待同步' : r.generated ? '已同步' : '暂无更新'));
  $('sync-count').classList.toggle('waiting',!!r.pending.length);
  line('sync-names',r.pending.length ? '待同步　'+names(r.pending) :
    r.last.length ? '最近同步　'+names(r.last) :
    submitted.length ? '已按最新时段生成。' : '员工填写下周时段后，这里会显示姓名。');
  const assigned=new Set(state.shifts.filter(s=>s.roster===r.monday).map(s=>s.employee));
  const skipped=submitted.filter(e=>!assigned.has(e.id)).map(e=>e.id);
  $('sync-skipped').hidden=!r.generated || r.pending.length>0 || !skipped.length;
  line('sync-skipped',$('sync-skipped').hidden ? '' : '未排上　'+names(skipped)+'。请核对完整班次或同一时段的其他安排。');
}
let optionsVersion=0;
function filterSlots(week){
  const needle=$('staff-search').value.trim().toLowerCase();
  const kind=$('slot-kind').value;
  const visible=week.filter(s=>{
    if(needle&&(!s.employee||!personName(s.employee).toLowerCase().includes(needle)))return false;
    return kind==='all'||(kind==='missing'&&!s.employee)||(kind==='manual'&&s.manual)||
      (kind==='training'&&s.employee&&!person(s.employee).trained_at);
  });
  $('filtered-count').textContent='当前显示 '+visible.length+' 班';
  $('export-week').disabled=!visible.length;
  $('export-week').onclick=()=>exportRows('排班表-'+visible[0].start.slice(0,10),
    [['开始（北京时间）','结束（北京时间）','员工','培训状态','说明'],...visible.map(s=>[s.start,s.end,
      s.employee?personName(s.employee):'缺岗',s.employee?(person(s.employee).trained_at?'已培训':'待培训'):'未安排',
      s.manual?'手动调班':s.reason])]);
  const select=$('change-slot'),old=select.value;
  select.replaceChildren(new Option('选择班次',''),...visible.map(s=>new Option(range(s)+' · '+
    (s.employee?personName(s.employee):'缺岗'),s.id)));
  if(visible.some(s=>s.id===old))select.value=old;
  loadCandidates();
  return visible;
}
async function loadCandidates(){
  const id=$('change-slot').value, version=++optionsVersion;
  const target=$('replacement'),status=$('candidate-status'), save=$('assign-slot');
  target.replaceChildren(new Option('请选择',''));
  target.disabled=save.disabled=true;
  status.textContent='';
  if(!id||!$('change-panel').open)return;
  try{
    const data=await api('/api/replacements',{shift_id:id});
    if(version!==optionsVersion)return;
    const before=data.before;
    if(!data.candidates.length){status.textContent='暂无合适的接班人，请核对培训和可工作时段。';return;}
    for(const eid of data.candidates)target.add(new Option(personName(eid),eid));
    target.disabled=false;
    target.onchange=()=>{save.disabled=!target.value;};
    status.textContent='原安排　'+(before?personName(before):'缺岗')+' · 可选 '+data.candidates.length+' 人';
    save.onclick=async()=>{
      save.disabled=true;
      const ok=await action('reassign',{shift_id:id,before,employee:target.value});
      if(ok){$('change-slot').value='';loadCandidates();status.textContent='调班已保存。';}
      else if(version===optionsVersion){await loadCandidates();status.textContent=$('feedback').textContent;}
    };
  } catch(err){if(version===optionsVersion)status.textContent=err.message;}
}
$('change-panel').ontoggle=loadCandidates;
$('change-slot').onchange=loadCandidates;
$('slot-kind').onchange=$('staff-search').oninput=()=>{if(state)renderSchedule()};
function renderSchedule() {
  const r=state.roster;
  const start=r && (showingNext ? r.monday : r.current);
  const end=r && (showingNext ? r.sunday : new Date(Date.parse(r.monday)-86400000).toISOString().slice(0,10));
  const weekItems=r ? state.shifts.filter(s=>s.start.slice(0,10)>=start && s.start.slice(0,10)<=end) : state.shifts;
  $('current-schedule').setAttribute('aria-pressed',String(!showingNext));
  $('next-schedule').setAttribute('aria-pressed',String(showingNext));
  $('schedule-title').textContent=showingNext ? (r?.generated && r.pending.length ? '下周班表 · 有更新待同步' : '下周班表') : '本周班表';
  $('schedule-period').textContent=r ? date(start)+' 至 '+date(end)+' · 北京时间' : '';
  const items=filterSlots(weekItems);
  const filled=weekItems.filter(s=>s.employee).length;
  $('filled-count').textContent=filled+'/'+weekItems.length;
  $('missing-count').textContent=(weekItems.length-filled)+' 班缺岗';
  $('schedule').querySelector('.legend').hidden=!weekItems.length;
  if(weekItems.length&&!items.length){
    $('schedule-list').innerHTML='<p class="empty">没有匹配的班次，请调整筛选。</p>';
    return;
  }
  if(!items.length){
    $('schedule-list').innerHTML='<p class="empty">'+(showingNext ? '尚未生成下周班表，请点击上方“生成最新排班表”。' : '本周暂无班次。')+'</p>';
    return;
  }
  const grouped = new Map();
  for (const shift of items) {
    const key = shift.start.slice(0,10);
    if (!grouped.has(key)) grouped.set(key,[]);
    grouped.get(key).push(shift);
  }
  const rows = [...grouped].map(([key, shifts]) => `<section class="day"><h3><time datetime="${key}">${date(key)} · ${weekday(key)}</time><span>${shifts.filter(s=>s.employee).length}/${shifts.length} 已排</span></h3><div class="day-slots">${shifts.map(shift => {
    const assigned = shift.employee;
    const overnight = shift.start.slice(0,10) !== shift.end.slice(0,10);
    const text = `${time(shift.start)}–${overnight?'次日 ':''}${time(shift.end)}`;
    if (!assigned) return `<div class="slot unfilled"><b>${text}</b><span>缺岗</span><small>${escape(shift.reason)}</small></div>`;
    const name = escape(personName(assigned));
    const note=(!person(assigned).trained_at?' · 待培训':'')+(shift.manual?' · 已调班':'');
    if(state.hosted)return `<div class="slot"><b>${text}</b><span>${name}${note}</span></div>`;
    return `<a class="slot" data-shift="${escape(shift.id)}" href="/${assigned.slice(1)}" aria-label="打开 ${name} 员工页，${escape(range(shift))}"><b>${text}</b><span class="roster-person"><small>${escape(assigned)}</small> ${escape(person(assigned).name)}${note} <span aria-hidden="true">›</span></span></a>`;
  }).join('')}</div></section>`).join('');
  const list = $('schedule-list');
  if (list.innerHTML === rows) return;
  const previous = document.activeElement?.dataset.shift;
  list.innerHTML = rows;
  if (previous) {
    const match = [...list.querySelectorAll('[data-shift]')].find(item=>item.dataset.shift===previous);
    (match || $('schedule-title')).focus({preventScroll:true});
  }
}
function renderRecords() {
  const records = state.records.filter(r=>r.status==='已结算');
  $('export-pay').disabled=!records.length;
  $('export-pay').onclick=()=>exportRows('模拟结算',[['员工','班次开始','有效秒数','时薪（元）','模拟金额（元）'],
    ...records.map(r=>[personName(r.employee),r.shift_id.split('/')[0],r.seconds,money(state.rate).slice(1),r.amount])]);
  const cents = records.reduce((sum,r)=>sum+Math.round(Number(r.amount)*100),0);
  $('record-count').textContent = '已结算 '+records.length+' 班';
  $('hourly-rate').textContent = money(state.rate);
  $('amount-total').textContent = money(cents/100);
  const rows = records.map(r=>`<article class="record">
    <div class="record-top">
      <div><h3>${escape(personName(r.employee))}</h3><span>${escape(range(state.shifts.find(s=>s.id===r.shift_id)))}</span></div>
      <div class="record-duration">有效时长 <b>${clockFormat(r.seconds)}</b></div>
      <div class="record-paid">已结算 <strong>${money(r.amount)}</strong></div>
    </div>
    <ul aria-label="有效工作区间">${r.segments.map(seg=>`<li>${escape(stamp(seg[0]))} 至 ${escape(stamp(seg[1]))}</li>`).join('')}</ul>
  </article>`).join('');
  $('records-content').innerHTML = rows || '<div class="empty">暂无结算记录。员工完成结算后，工时和金额会显示在这里。</div>';
}
function render() {
  renderStops(); renderSync(); renderSchedule(); renderRecords();
}
async function action(kind, details={}) {
  if(pending) return false;
  pending = true;
  revision++;
  try {
    const result = await api('/api/action',{action:kind,...details});
    state = result.state;
    render();
    feedback(result.message);
    return true;
  } catch(e) { feedback(e.message,true); return false; }
  finally { pending = false; }
}
for(const b of document.querySelectorAll('.nav')) b.addEventListener('click',()=>showView(b.dataset.view));
$('large').addEventListener('click',()=>{
  const enabled = document.documentElement.classList.toggle('large');
  $('large').setAttribute('aria-pressed',String(enabled));
  $('large').textContent = enabled?'关闭大字模式':'大字模式';
  feedback(enabled?'已开启大字模式。':'已关闭大字模式。',false,true);
});
$('reset').addEventListener('click',async()=>{
  if(await action('reset')) {
    showingNext=false;
    render(); showView('schedule');
  }
});
$('current-schedule').onclick=()=>{showingNext=false;renderSchedule();};
$('next-schedule').onclick=()=>{showingNext=true;renderSchedule();};
$('generate-week').onclick=async()=>{
  if (!state?.roster || pending) return;
  const button=$('generate-week');
  button.disabled=true;
  try {
    if(await action('generate_week',{monday:state.roster.monday})){
      showingNext=true;
      renderSchedule();
      showView('schedule');
      $('feedback').classList.remove('sr-only');
    }
  } finally { button.disabled=false; }
};
(async()=>{
  try {
    state=await api('/api/state');
    render();
    feedback('样例已就绪。',false,true);
  } catch(e) { feedback(e.message,true); }
})();
let syncing = false;
async function syncAdmin(){
  if (!state || pending || syncing) return;
  const before = revision;
  syncing = true;
  try {
    const next = await api('/api/state');
    if (pending || before !== revision) return;
    const changed = key => JSON.stringify(state[key]) !== JSON.stringify(next[key]);
    const scheduleChanged = changed('employees') || changed('shifts') || changed('roster');
    if (changed('roster') && currentView === 'schedule') $('feedback').classList.add('sr-only');
    const records = changed('records');
    const stops = changed('stop_reports');
    state = next;
    if (stops) renderStops();
    if (scheduleChanged) {
      renderSync();
      renderSchedule();
    }
    if (records || scheduleChanged) renderRecords();
  } catch(e) { feedback(e.message,true); }
  finally { syncing = false; }
}
setInterval(syncAdmin,1000);
if (stopChannel) stopChannel.onmessage=syncAdmin;
document.addEventListener('visibilitychange',syncAdmin);

function exportRows(title, rows) {
  const cell = value => {
    const text = String(value ?? '');
    return '"' + (/^\s*[=+\-@＝＋－＠]/u.test(text) ? "'" : '') + text.replaceAll('"','""') + '"';
  };
  const content = rows.map(row => row.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff',content],{type:'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = title + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),30000);
}
