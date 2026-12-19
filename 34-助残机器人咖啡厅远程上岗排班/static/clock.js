'use strict';
const $ = id => document.getElementById(id);
const format = t => Number(t.slice(5,7))+'月'+Number(t.slice(8,10))+'日';
const offset = (stamp,seconds) => new Date(Date.parse(stamp+'Z')+seconds*1000).toISOString().slice(0,19);
let state, pending=false, revision=0, signature='';
const clockUpdates = window.BroadcastChannel && new BroadcastChannel('saig34.clock');
const selected = () => state.shifts.find(s=>s.id===$('shift').value);
function notify(message,error=false){
  $('message').classList.toggle('error',error);
  $('message').textContent=message;
}
function render(){
  $('time').textContent=state.clock.slice(11);
  $('date').textContent=format(state.clock)+' · 北京时间';
  $('mode').textContent=state.running ? state.speed+' 倍走时' : state.controlled ? '已暂停' : '上岗自动定位';
  const active=state.records.find(r=>r.status!=='已结算');
  const staff=id=>state.employees.find(e=>e.id===id)?.name || '缺岗';
  $('current').textContent=active ? staff(active.employee)+' · '+active.status+' · 已工作 '+Math.floor(active.seconds/60)+' 分 '+active.seconds%60+' 秒' :
    '调整时间会同步到所有虚拟员工页';
  $('auto').disabled=!!active;
  const choices=state.shifts.filter(s=>s.employee);
  const key=JSON.stringify(choices);
  if(key!==signature){
    signature=key;
    const before=selected()?.id;
    $('shift').replaceChildren(...choices.map(s=>new Option(s.employee+' '+staff(s.employee)+' · '+format(s.start)+' '+s.start.slice(11,16)+' 至 '+(s.start.slice(0,10)===s.end.slice(0,10)?'':'次日 ')+s.end.slice(11,16),s.id)));
    $('shift').value=before||active?.shift_id||choices.find(s=>s.employee==='E04')?.id||choices[0]?.id||'';
  }
  const s=selected();
  for(const b of document.querySelectorAll('[data-speed]')) {
    b.setAttribute('aria-pressed',String(Number(b.dataset.speed)===(state.running?state.speed:0)));
    b.disabled=!!active && state.clock>=active.shift_end && b.dataset.speed!=='0';
  }
  for(const b of document.querySelectorAll('[data-offset]')) b.disabled=!s||!!active;
  $('shift-end').disabled=!s||!!(active && active.shift_id!==s.id);
  $('open-staff').hidden=!s;
  if(s) {
    $('open-staff').href='/'+s.employee.slice(1);
    $('open-staff').textContent='打开'+staff(s.employee)+'的员工页 ↗';
  }
}
async function update(payload){
  if(pending)return;
  const ticket=++revision;
  pending=!!payload;
  try{
    const response=await fetch(payload?'/api/action':'/api/state',payload?{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
    }:{});
    const data=await response.json();
    if(ticket!==revision)return;
    if(!response.ok)throw Error(data.error);
    state=payload?data.state:data;
    if(payload||!$('value').value)$('value').value=state.clock;
    render();
    if(payload){
      notify(data.message);
      clockUpdates?.postMessage('refresh');
    }
  }catch(error){notify(error.message || '连接失败，请重试。',true);}
  finally{if(ticket===revision)pending=false;}
}
const setClock=clock=>update({action:'set_clock',clock});
$('shift').onchange=render;
for(const b of document.querySelectorAll('[data-offset]')) b.onclick=()=>setClock(offset(selected().start,Number(b.dataset.offset)));
$('shift-end').onclick=()=>setClock(selected().end);
for(const b of document.querySelectorAll('[data-speed]')) b.onclick=()=>update({action:'clock_run',speed:Number(b.dataset.speed)});
for(const b of document.querySelectorAll('[data-jump]')) b.onclick=()=>update({action:'clock_jump',seconds:Number(b.dataset.jump)});
$('auto').onclick=()=>update({action:'clock_auto'});
$('exact').onsubmit=event=>{event.preventDefault();setClock($('value').value);};
$('big').onclick=()=>{
  const large=document.documentElement.classList.toggle('large');
  $('big').setAttribute('aria-pressed',String(large));
  $('big').textContent=large?'恢复字号':'大字模式';
};
update();
setInterval(()=>{if(!document.hidden)update();},1000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)update();});
