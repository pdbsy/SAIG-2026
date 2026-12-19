'use strict';
const $ = s => document.querySelector(s);
const paths = {
  guide: 'M12 21q-5-3-10-2V4q6-1 10 2 4-3 10-2v15q-5-1-10 2ZM12 6v15',
  check: 'm5 12 5 5L20 6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  box: 'M3 7l9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5M12 12v10M7 5l9 5v4',
  meal: 'M3 11h18q-1 9-9 9t-9-9ZM8 21h8M7 8V6m4 2V6m2 2 7-5m-5 6 6-2',
  timer: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM12 14v3',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  next: 'm10 6 6 6-6 6',
  book: 'M5 3h14v18l-4-2-3 2-3-2-4 2ZM9 8h6m-6 5h4',
  clock: 'M4 5v6h6M21 12a8.5 8.5 0 1 1-17-1M4 11q3-9 15-6M12 8v4l3 2',
  close: 'm6 6 12 12M6 18 18 6',
  shield: 'M4 5q5 0 8-3 3 3 8 3v6q0 7-8 11-8-4-8-11ZM8 12l3 3 5-6',
  swap: 'M4 8h16l-4-4m4 12H4l4 4',
  warn: 'M12 9v4m0 3v.5M3 20Q1 20 2 17L11 3q1-2 2 0l9 14q1 3-1 3Z',
  mail: 'M4 3h16v17H4ZM5 11h4q3 6 6 0h4M9 7h6',
  back: 'M20 12H4m6-6-6 6 6 6',
};
function icon(name, size=18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}
const CONSOLE='00';
const isConsole=()=>s.actor===CONSOLE;
const locked=o=>['waiting','doing','sent','review'].includes(o.status);
const reviewPage=location.pathname==='/00';
const startingId=new URLSearchParams(location.search).get('id') ?? location.pathname.slice(1);
const initialId=/^[0-9]{2}$/.test(startingId) && startingId!==CONSOLE ? startingId : '01';
let ownerFilter='', rulesId='01', onlyReview=false;
const myId=()=>isConsole()?rulesId:s.actor;
const wallet=()=>s.accounts[myId()];
const totalLocked=()=>sum(Object.values(s.accounts).map(a=>a.locked));
const totalAvailable=()=>sum(Object.values(s.accounts).map(a=>a.available));
const visibleIds=()=>Object.keys(s.accounts).sort();
const accountName=id=>id===CONSOLE?'00 控制台':id+' '+roleName(id);
const defaultPeer=id=>id==='01'?'02':'01';
const states = {waiting:'待接单', doing:'进行中', sent:'待确认', paid:'已放款', expired:'超时退回', review:'人工处理中', refunded:'人工退回'};
const roleName = actor => actor === 'system' ? '系统' : s.names[actor];
const orderId = id => 'TT' + String(id).padStart(4,'0');
const taskIcon = name => icon(['box','guide','meal'][s.tasks.indexOf(name)], 23);
const sqIcon = name => `<span class="tile">${taskIcon(name)}</span>`;
const person = r => r===CONSOLE?'00 控制台 · 小岚':accountName(r);
const statusChip = o => `<span class="tag ${o.status}">${states[o.status]}</span>`;
const timeText = (ms, full=false) => new Date(ms + 28800000).toISOString().replace('T',' ').slice(full ? 5 : 11,19);
const amountText = n => n > 0 ? '+' + n : n < 0 ? '−' + -n : '0';
const delta = n => `<b class="${n > 0 ? 'in' : n < 0 ? 'out' : 'zero'}">${amountText(n)} 分</b>`;
const lineItem = (label,value) => `<div class="lineItem"><span>${label}</span> <b>${value}</b></div>`;
const actorName = id => id==='system'?'系统':accountName(id);
const key = () => crypto.randomUUID();
const dialog = $('#modal');
let s, token, busy=false, tab='desk', focus=null, selectedTask=0, duration=180, fee='12', filter=0, ask=null;
let snapshotAt=0, noticeTimer, changed=false;
let draft=null;
function button(cmd, text, cls='', val='', more='') {
  return `<button type="button" class="${cls}" data-cmd="${cmd}" data-val="${val}" ${more}>${text}</button>`;
}
function switchTo(role) {
  if (role===CONSOLE || isConsole()) return '';
  return button('role', icon('swap')+'切换到'+person(role), 'primary', role);
}
function say(text, bad=false) {
  clearTimeout(noticeTimer);
  const n = $('#notice');
  n.className = bad ? 'bad visible' : 'visible';
  n.textContent = text;
  noticeTimer = setTimeout(()=>n.className='', bad?6500:3200);
}
async function request(url, body) {
  const headers = {};
  if (token) headers['X-Session'] = token;
  if (body) headers['Content-Type'] = 'application/json';
  const r = await fetch('/api/'+url, {method:body?'POST':'GET',headers, body:body && JSON.stringify(body)});
  const json = await r.json();
  if (!r.ok) {const error=new Error(json.error || '操作失败。'); error.status=r.status; throw error;}
  return json;
}
const current = () => s.orders.find(o=>o.id===focus);
const events = o => s.events.filter(e => e.order === o.id);
const conflictingRules = () => draft && draft.revision!==s.changes.length;
function blockedReason() {
  if (s.orders.length>=300) return '本轮已达 300 单，请重启沙盒再演练。';
  const empty = wallet().available===0;
  if (!wallet().dayLeft) return (empty?'可用余额为 0 分，且':'')+'今日额度已用尽。北京时间 0 点重算额度，退款不恢复额度。';
  if (empty) return '可用余额为 0 分，暂时无法下单。'+(wallet().locked?'已有 '+wallet().locked+' 分冻结，请查看未结订单。':'本轮余额已用完。');
  return '';
}
// 只有本次确认依赖的事实保持不变，才允许沿用确认内容。
function facts(state, cmd) {
  const {action,order}=cmd;
  if(action==='rules'||action==='create') return JSON.stringify(
    [state.actor,state.day,state.accounts[myId()].used,state.accounts[myId()].available,state.single,state.daily,state.changes.length,state.orders.length>=300]);
  const o=state.orders[order-1];
  const affected=action==='skip' && o ? state.orders.filter(x=>x.status==='waiting' && x.due<=o.due).map(x=>x.id) : [];
  return JSON.stringify([state.actor,o,affected]);
}
function syncConfirmation(data) {
  if(!dialog.open || !ask) return;
  if(facts(s,ask)===facts(data,ask)) {
    ask.version=data.version;
    return;
  }
  const o=data.orders[ask.order-1];
  const reason=ask.action==='skip'?'待接单或快进范围已变化':
    o?orderId(o.id)+' 进度已变为“'+states[o.status]+'”':
    data.changes.length!==s.changes.length?'其他窗口已更改限额':'可用余额或当日额度已更新';
  ask=null;
  dialog.querySelector('.actions').innerHTML=button('close','关闭并核对','primary');
  dialog.insertAdjacentHTML('afterbegin','<p class="err" role="alert">'+reason+'。本次操作未执行，请重新核对。</p>');
  dialog.querySelector('.actions button').focus();
}
function update(data) {
  s = data;
  snapshotAt = performance.now();
  if (s.token) token = s.token;
}
async function act(url, body) {
  if (busy) return;
  busy = true;
  try {
    // 提交前读取一次最新快照，覆盖其他窗口刚刚写入、定时同步尚未到达的间隔。
    // 检查后若再发生并发写入，服务端版本检查仍会拒绝本次提交。
    if (url==='action') {
      const latest=await request('state');
      if(latest.version!==s.version || latest.day!==s.day) {
        syncConfirmation(latest);
        update(latest);
        render();
      }
      if(ask!==body || !dialog.open) return;
    }
    const data = await request(url, body);
    const init = !s;
    if (url==='role'||url==='review/login'||body.action==='rules') draft=null;
    update(data);
    if(url==='review/login') {$('nav').hidden=false;$('.guide').hidden=false;}
    if(url==='role'||url==='review/login') {
      history.replaceState(null,'','/'+s.actor);
      $('.brand').href='/'+s.actor;
      ownerFilter=''; onlyReview=false;
      if(isConsole() && tab==='desk' && !init && current()?.status!=='review') focus=null;
      if(!isConsole()) rulesId=s.actor;
    }
    if (init && !isConsole() && s.orders.length) focus = s.orders.at(-1).id;
    if (s.focus) focus = s.focus;
    if (url === 'action') {
      const msg = {create:'下单成功，跑腿费已冻结', accept:'接单成功，积分仍在冻结中', send:'已标记送达，等待下单人确认',
        receive:'已确认收货，积分已转入接单人账户', dispute:'争议已转人工，暂不放款', skip:'已快进，超时未接单的积分已退回',
        refund:'人工处理完成，积分已退给下单人', release:'人工处理完成，积分已转给接单人', rules:'限额已更新，仅对新单生效'};
      say(msg[body.action]);
    }
    dialog.close();
    render();
    if(!init && (!isConsole() || current() || tab!=='desk')) returnToPanel();
    else if(!init) window.scrollTo(0,0);
  } catch(err) {
    if(!s) {
      if(reviewPage) return reviewGate(err.status===403?'访问码无效，请核对本机启动窗口。':'未能连接本机服务，请重试。');
      $('#content').innerHTML = '<p>未能连接本机服务，请确认服务已启动。</p>'+button('reload','重新连接','primary');
    } else {
      dialog.close();
      try { update(await request('state')); render(); } catch {}
      const which=body.order?orderId(body.order)+' ':'';
      say(err.message === 'Failed to fetch' ? '连接中断，操作结果待核对。请刷新检查流水。' : which+'本次操作未执行。'+err.message, true);
    }
  } finally { busy=false; }
}
async function poll() {
  if (!s || busy || document.hidden) return;
  const oldToken=token, version=s.version;
  try {
    const data = await request('state');
    if (busy || oldToken !== token || version !== s.version) return;
    const expired = current()?.status === 'waiting' && data.orders[focus-1]?.status === 'expired';
    const fresh = s.version !== data.version || data.day !== s.day;
    if(fresh) syncConfirmation(data);
    update(data);
    if (fresh) {
      render();
      if (!dialog.open) say(expired ? '超时无人接单，积分已自动退回。' : '已同步最新进度。');
    }
    if(changed) {changed=false; render();}
  } catch(err) {
    if (reviewPage && err.status===403) return reviewGate('复核会话已失效，请重新验证。');
    if (!changed) {changed=true; render();}
  }
}
function clock() {
  if (!s) return;
  const now = s.now+performance.now()-snapshotAt;
  document.querySelectorAll('[data-deadline]').forEach(el=>{
    const left=Math.max(0,Math.ceil((Number(el.dataset.deadline)-now)/1000));
    el.textContent=changed?'待同步':left?String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0'):'正在核验…';
  });
  if ($('#now')) $('#now').textContent=timeText(now,true);
}
function render() {
  const input=document.activeElement;
  const activeButton=input.closest('#content button[data-cmd], #who button[data-cmd]');
  const selectId=input.matches('#filter,#rulesId') ? input.id : '';
  const scrolls=['.orderList','.personList','.activeLocks'].map(k=>[k,$(k)?.scrollTop||0]);
  const caret=['fee','single','daily'].includes(input.id) && [input.id,input.selectionStart,input.selectionEnd,input.selectionDirection];
  document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-current',b.dataset.val===tab?'page':'false'));
  $('nav [data-val="desk"]').textContent=isConsole()?'锁定总览':'互助台';
  const primary=['01','02'];
  const other=!primary.includes(s.actor);
  $('#who').innerHTML=isConsole()?`<div class="roles"><button type="button" class="picked" data-val="00" disabled>模拟复核员 · 小岚</button>${button('logout','退出复核','soft')}</div>
    <div class="sandbox"><i></i> 积分沙盒 · 北京时间 <b id="now"></b></div>`:`<div class="roles"><span>演练编号</span>${primary.map(r=>button('role',
    `<span class="dot ${r==='02'?'helper':''}">${r}</span><span>${roleName(r)}</span>`,
    r===s.actor?'picked':'',r,`aria-pressed="${r===s.actor}"`)).join('')}
    ${button('number',other?`<span class="dot">${s.actor}</span>切换`:icon('swap',16)+'换号',
      other?'picked':'','',`aria-label="切换其他编号" aria-pressed="${other}"`)}</div>
    <div class="sandbox"><i></i> 积分沙盒 <span>·</span> 北京时间 <b id="now"></b>${s.offset?'（已快进）':''}</div>
    ${changed?'<div class="offline">账本连接中断，所示为上次同步结果。'+button('reload','重新连接','text')+'</div>':''}`;
  $('#content').innerHTML=tab==='book'?book():tab==='rules'?rules():isConsole()?overview():desk();
  if ($('#fee')) $('#fee').value=fee;
  if ($('#single') && draft && isConsole()) {
    $('#single').value=draft.single;
    $('#daily').value=draft.daily;
  }
  if (caret && $('#'+caret[0]) && !dialog.open) {
    const field=$('#'+caret[0]);
    field.focus({preventScroll:true});
    field.setSelectionRange(...caret.slice(1));
  } else if (!dialog.open && activeButton) {
    const {cmd,val}=activeButton.dataset;
    const restored=$(`main button[data-cmd="${cmd}"][data-val="${val}"]`);
    (restored || $('#panel'))?.focus({preventScroll:true});
  } else if (!dialog.open && selectId) {
    $('#'+selectId)?.focus({preventScroll:true});
  }
  for(const [k,top] of scrolls)if(top && $(k))$(k).scrollTop=top;
  validate();
  clock();
}
function card() {
  const a=wallet();
  const count=s.orders.filter(o=>locked(o)&&o.buyer===s.actor).length;
  return `<section class="wallet">
    <div><p>${accountName(s.actor)}的可用积分</p><strong>${a.available}</strong><span>分</span></div>
    <div class="pair"><div>冻结${count?' · '+count+' 笔':''}<b>${a.locked} 分</b></div><div>今日剩余额度<b>${a.dayLeft} 分</b></div></div>
  </section>`;
}
function overview() {
  const holds=s.orders.filter(locked);
  const pending=holds.filter(o=>o.status==='review').length;
  const byPerson=Object.fromEntries(visibleIds().map(id=>[id,[]]));
  for(const order of holds)byPerson[order.buyer].push(order);
  const ids=visibleIds().sort((a,b)=>s.accounts[b].locked-s.accounts[a].locked);
  const scope=ownerFilter?byPerson[ownerFilter]:holds;
  const reviews=scope.filter(o=>o.status==='review');
  const shown=(onlyReview?reviews:scope).slice().reverse();
  const walletCards=ids.map(id=>{
    const a=s.accounts[id], n=byPerson[id].length;
    return button('lockedBy',`<span class="personTitle"><b>${accountName(id)}</b><small>${n?n+' 笔锁定':'未锁定'}</small></span>
      <span class="personBalances"><span>可用 <b>${a.available} 分</b></span><span>今日已用 <b>${a.used} 分</b></span></span>
      <span class="personAmount"><small>锁定</small>${a.locked} 分</span>`,
      'personCard'+(ownerFilter===id?' selected':''),id,`data-person="${id}" aria-pressed="${id===ownerFilter}"`);
  }).join('');
  const lockRows=shown.map(o=>{
    const note=o.status==='waiting'?`接单剩余 <b data-deadline="${o.due}"></b>`:o.status==='review'?'等待小岚裁定':o.status==='sent'?'等待下单人确认':'等待接单人送达';
    return button('focus',`<span class="lockWho"><b>${accountName(o.buyer)}</b><small>${orderId(o.id)} · ${o.task}</small></span>
      <span class="lockPeer">${o.helper?'接单 · '+accountName(o.helper):'暂未接单'}<small>${note}</small></span>
      ${statusChip(o)}<span class="lockAmount">${o.amount} 分</span>${icon('next',17)}`,
      'order lockRow'+(focus===o.id?' active':''),o.id);
  }).join('');
  return `<div class="overview">
    <div class="overviewTop">
      <section class="wallet"><div><p>全部锁定积分</p><strong class="lock-total">${totalLocked()}</strong><span>分</span></div>
        <div class="pair"><div>未结订单<b>${holds.length} 笔</b></div><div>待裁定<b>${pending} 笔</b></div></div>
      </section>
      <section class="panel accountPanel">
        <div class="headline"><h1>锁定情况</h1><small>${ids.length} 个账户 · 共 ${totalAvailable()+totalLocked()} 分</small></div>
        <p>选择编号查看每笔冻结，再次点击可查看全部。</p>
        <div class="personList">${walletCards}</div>
      </section>
    </div>
    <section class="panel lockPanel">
      <div class="headline"><h2>${ownerFilter?accountName(ownerFilter)+' · ':''}锁定明细 <span class="count">${shown.length}</span></h2>
        <div class="lockTools">${ownerFilter?button('lockedBy','全部编号','text'):''}
        ${button('reviews','待裁定 '+reviews.length,onlyReview?'reviewOn':'','',`aria-pressed="${onlyReview}"`)}</div>
      </div>
      <div class="activeLocks">${lockRows||`<div class="empty">${icon('lock',26)}<b>${onlyReview?'暂无待裁定订单':'暂无锁定订单'}</b>
        <p>${ownerFilter?'重新选择编号查看其他订单。':'个人下单后，这里会自动显示冻结明细。'}</p></div>`}</div>
      <div class="lockFooter"><span>当前显示 ${sum(shown.map(o=>o.amount))} 分</span>${button('tab','查看全部流水'+icon('next'),'text','book')}</div>
    </section>
    ${current()?`<section class="panel detail consoleDetail" id="panel" tabindex="-1">${ticket(current())}</section>`:''}
  </div>`;
}
function desk() {
  const orders=s.orders.slice().reverse();
  const list=orders.map(o=>button('focus',
    `${sqIcon(o.task)}<span class="grow"><b>${o.task}</b><small>${orderId(o.id)} · ${o.buyer} 发单</small></span>
      <span class="orderValue"><b>${o.amount} 分</b>${statusChip(o)}</span>`,
    'order '+(o.id===focus?'active':''),o.id,`aria-pressed="${o.id===focus}"`)).join('');
  return `<div class="desk">${card()}
    <section class="panel all"><div class="listTitle"><h2>互助单 <span class="count">${orders.length}</span></h2>
    ${button('new',icon('plus',17)+('发起新单'),'text')}</div>
    <div class="orderList">${list||`<div class="empty">${icon('mail',34)}<b>还没有互助单</b><p>发单后，换一个编号就能接单。<br>本页可以核对本单冻结。</p></div>`}</div></section>
    <section class="panel detail" id="panel" tabindex="-1">${current()?ticket(current()):start()}</section>
    </div>`;
}
function start() {
  return `<div class="headline"><h1>发起互助单</h1><span class="safe">${icon('shield',17)}担保结算</span></div>
    <p class="sub">下单先冻结跑腿费，确认收到后再转给接单人。</p>
    <h3>需要同学帮什么忙？</h3>
    <div class="choices">${s.tasks.map((t,i)=>button('task',taskIcon(t)+t,i===selectedTask?'picked':'',i,`aria-pressed="${i===selectedTask}"`)).join('')}</div>
    <div class="caption"><label for="fee">跑腿费</label><span>当前单笔最多 ${wallet().maxFee} 分</span></div>
    <div class="fee">${button('minus',icon('minus'),'','','aria-label="减少 1 积分"')}
    <input id="fee" type="text" inputmode="numeric" maxlength="5" autocomplete="off" placeholder="输入正整数" aria-describedby="checkFee"><b>积分</b>
    ${button('plus',icon('plus'),'','','aria-label="增加 1 积分"')}</div>
    <p class="hint" id="checkFee" aria-live="polite"></p>
    <h3>等多久没人接就退回？</h3>
    <div class="choices waits">${[30,180,600].map((n,i)=>button('wait',['30 秒','3 分钟','10 分钟'][i],duration===n?'picked':'',n,`aria-pressed="${duration===n}"`)).join('')}</div>
    <div class="call">${button('create',icon('lock')+'确认下单并冻结积分','primary')}</div>
    <p class="note">仅使用虚拟积分 · 无人接单自动退回 · 有争议转人工</p>`;
}
function validate() {
  const field=$('#fee');
  if(!field) return;
  const n=Number(fee), max=wallet().maxFee;
  const reason=!max?blockedReason():!/^[1-9]\d*$/.test(fee)?'请输入正整数积分，不能含小数或符号。':
    n<=max?'':max===wallet().available?'可用余额仅剩 '+max+' 分，请填写 1 至 '+max+' 分。':
    max===wallet().dayLeft?'今日额度剩余 '+max+' 分，退款不恢复当日额度。':'超过单笔上限，请改为 '+max+' 分以内。';
  $('#checkFee').className='hint'+(reason?' err':'');
  $('#checkFee').textContent=reason||`冻结后可用 ${wallet().available-n} 分，今日额度剩余 ${wallet().dayLeft-n} 分。`;
  field.setAttribute('aria-invalid',!!reason);
  $('[data-cmd="create"]').disabled=!!reason;
  $('[data-cmd="plus"]').disabled=!max||n>=max;
  $('[data-cmd="minus"]').disabled=!max||n<=1;
}
function resolution(o,dispute) {
  if (o.status==='review') {
    return `<section class="facts" aria-label="争议记录">
      ${lineItem('提出人',accountName(dispute.actor))}
      ${lineItem('原争议',dispute.reason)}
      ${lineItem('本单冻结',o.amount+' 分')}
    </section>`;
  }
  if(locked(o)) return '';
  // 回执以结算那一笔为准，后续收支不会改写当时的余额。
  const e=events(o).at(-1), paid=o.status==='paid';
  return `<section class="facts receipt" aria-label="结算回执">
    <div class="headline"><h3>结算回执</h3><small>流水 #${String(e.num).padStart(3,'0')} · ${timeText(e.at,true)}</small></div>
    ${dispute ? lineItem('原争议',dispute.reason) : ''}
    ${lineItem('处理人',actorName(e.actor))}
    ${lineItem(paid?'放款至':'退回至',accountName(paid?o.helper:o.buyer)+'　+'+o.amount+' 分')}
    ${lineItem('本单冻结','0 分')}
    ${lineItem(o.buyer+' 名下剩余冻结',e.after[1]+' 分')}
  </section>`;
}
function nextAction(o) {
  const st=o.status, r=s.actor, n=o.amount;
  const dispute=events(o).find(e=>e.action==='dispute');
  const buyer=roleName(o.buyer), helper=o.helper?roleName(o.helper):'接单人';
  const state={
    waiting:['等待同学接单',`${buyer}已冻结 ${n} 分，到 ${timeText(o.due)} 仍无人接单将自动退回。`,null,'accept','接下这单'],
    doing:[helper+'已接单','送达后请接单人标记。接单后停止倒计时，积分继续冻结。',o.helper,'send','标记已送达'],
    sent:['等待'+buyer+'确认收货',`${helper}已标记送达。确认收到后，${n} 分才会转给${helper}。`,o.buyer,'receive',`确认收到，放款 ${n} 分`],
    review:['已转人工审核',isConsole()?'请核对双方信息和原争议。裁定后本单结清，无法重复处理。':'积分继续冻结，等待模拟人工复核。',CONSOLE],
    paid:['已放款给'+helper,dispute?'小岚裁定放款，积分已到账。':buyer+'确认收到，积分已到账。'],
    expired:['超时无人接单','积分已自动退回，退款不改变当日额度。'],
    refunded:['已退回给'+buyer,'小岚裁定退回，退款不改变当日额度。'],
  }[st];
  const [title,note,next,cmd,label]=state;
  let actions='';
  if(next===undefined) actions=button('ledger','查看本单对账'+icon('arrow'),'primary',o.id)
    +(isConsole()?button('tab','回到锁定总览','soft','desk'):button('new',icon('plus')+'再发一单','soft'));
  else if(st==='review' && isConsole()) actions=button('refund','退给'+buyer,'primary')+button('release','放给'+helper,'soft');
  else if(st==='waiting' && (r===o.buyer||isConsole())) actions=switchTo(defaultPeer(o.buyer));
  else if(next && r!==next) actions=switchTo(next);
  else actions=button(cmd,label+icon('arrow'),'primary');
  if(st==='waiting' && r===o.buyer) actions+=button('skip',icon('timer')+'快进到超时','soft');
  if(o.reasons?.length) actions+=button('dispute',icon('warn',17)+'有争议，转人工','soft');
  return `<div class="next ${st}"><div class="headline"><h2>${title}</h2>${st==='waiting'?`<span class="timer">${icon('timer')}<b data-deadline="${o.due}"></b></span>`:''}</div>
    ${resolution(o,dispute)}<p>${note}</p><div class="actions">${actions}</div></div>`;
}
function ticket(o) {
  const log=events(o);
  const final=['paid','expired','refunded'].includes(o.status);
  const disputed=log.some(e=>e.action==='dispute');
  const delivered=log.some(e=>e.action==='send');
  const path=o.status==='expired'?['已冻结','超时退回']:disputed?
    ['已冻结','已接单',...(delivered?['已送达']:[]),'转人工',o.status==='refunded'?'已退回':o.status==='paid'?'已放款':'待裁定']:
    ['已冻结','已接单','已送达','已放款'];
  const step=final?path.length:log.length;
  return `<div class="headline"><h1>${o.task}</h1>${statusChip(o)}</div>
    <div class="ticketMeta"><span>${orderId(o.id)}</span> <i></i><span>${timeText(o.created,true)} 下单</span></div>
    <div class="parties">
      ${lineItem('下单人',accountName(o.buyer))}
      ${lineItem('接单人',o.helper?accountName(o.helper):o.status==='expired'?'无人接单':'等待接单')}
      ${lineItem('跑腿费',o.amount+' 分')}
    </div>
    <ol class="steps" aria-label="担保进度">${path.map((v,i)=>`<li class="${i<step?'done':''}" ${i===Math.min(step,path.length-1)?'aria-current="step"':''}><b>${i<step?icon('check',14):i+1}</b>${i<step?v:o.status==='sent'?'待确认':v.replace(/^已/,'待')}</li>`).join('')}</ol>
    ${nextAction(o)}
    <div class="listTitle"><h2>本单流水</h2>${button('ledger','逐笔对账'+icon('next'),'text',o.id)}</div>
    <div class="log">${log.slice().reverse().map(e=>`<div><time>${timeText(e.at)}</time><span>${actorName(e.actor)} · ${e.label}${e.reason?'（'+e.reason+'）':''}</span><strong>${e.delta[0]===0&&e.delta[1]===0?'无变动':(e.delta[1]>0?'冻结 ':e.delta[2]>0?'放款 ':'退回 ')+o.amount+' 分'}</strong></div>`).join('')}</div>`;
}
function sum(a) {return a.reduce((v,n)=>v+n,0);}
function book() {
  const rows=s.events.filter(e=>!filter||e.order===filter);
  const totals=[0,1,2].map(i=>sum(rows.map(e=>e.delta[i])));
  const due=sum(s.orders.filter(locked).map(o=>o.amount));
  const available=totalAvailable(), held=totalLocked();
  const initial=sum(Object.values(s.accounts).map(a=>a.initial));
  const ok=available+held===initial && due===held && !sum(totals);
  const headings=['下单人可用','下单人冻结','接单人可用'];
  const o=s.orders[filter-1];
  return `<section class="panel book" id="panel" tabindex="-1">
    <div class="headline"><h1>流水对账</h1>${button('example',icon('guide')+'读懂账单','text')}</div>
    <p class="sub">按订单核对下单人和接单人的积分变动。时间均为演练时钟的北京时间。</p>
    <div class="summary">
      <div>全部可用<div><strong>${available}</strong> 分</div><small>${visibleIds().length} 个个人账户</small></div>
      <div>担保冻结<div><strong>${held}</strong> 分</div><small>未结订单应冻结 ${due} 分</small></div>
      <div>累计放款<div><strong>${sum(s.events.map(e=>e.delta[2]))}</strong> 分</div><small>${s.orders.filter(o=>o.status==='paid').length} 单已放款</small></div>
      <div class="result ${ok?'':'err'}">${icon('shield',24)}${ok?'总账平衡':'请核对流水'}<div><strong>${available+held}</strong> 分</div><small>期初 ${initial} 分 · 差额 ${available+held-initial} 分</small></div>
    </div>
    <p class="summaryNote">总额为全部可用加担保冻结。累计放款单独统计。“余”表示该笔完成时的余额。</p>
    <div class="filters"><label for="filter">查看</label>
      <select id="filter"><option value="0">全部订单 · ${s.orders.length} 单</option>${s.orders.map(o=>`<option value="${o.id}" ${filter===o.id?'selected':''}>${orderId(o.id)} · ${o.task} · ${o.amount} 分</option>`).join('')}</select>
      ${o?statusChip(o)+button('focus','返回本单'+icon('next'),'text',o.id):''}</div>
    <div class="rows">
      <div class="entry labels"><span>流水号 / 时间</span><span>单号 · 操作</span><span>下单人可用</span><span>下单人冻结</span><span>接单人可用</span></div>
      ${rows.map(e=>`<div class="entry"><div><b>#${String(e.num).padStart(3,'0')}</b><small>${timeText(e.at,true)}</small></div>
      <div><b>${orderId(e.order)} · ${e.label}</b><small>${actorName(e.actor)}${e.reason?' · '+e.reason:''}</small></div>
      ${e.delta.map((n,i)=>`<div><em>${headings[i]}</em>${e.after[i]===null?'<b class="zero">—</b><small>尚未接单</small>':delta(n)+'<small>'+(i===2?s.orders[e.order-1].helper:s.orders[e.order-1].buyer)+' · 余 '+e.after[i]+' 分</small>'}</div>`).join('')}</div>`).join('')||'<div class="empty">还没有流水，下单后会显示每一步。</div>'}
      <div class="entry subtotal"><span>${o?'本单':'全部'}净变动</span><span>合计 ${sum(totals)} 分</span>${totals.map((n,i)=>`<div><em>${headings[i]}</em>${delta(n)}</div>`).join('')}</div>
    </div>
  </section>`;
}
function rules() {
  const can=isConsole();
  return `<div class="rules">
    <section class="panel detail" id="panel" tabindex="-1"><h1>限额设置</h1><p class="sub">所有编号使用相同上限，每人独立累计。调整只影响新单。</p>
    ${can&&conflictingRules()?`<div class="conflict" role="alert">其他窗口已把限额改为单笔 ${s.single} 分、每日 ${s.daily} 分。下方保留你的草稿，请重新核对。${button('restore','放弃草稿，使用最新值','text')}</div>`:''}
    <div class="fields">
      <label>单笔上限 <small>1 至 50 积分</small><input id="single" type="text" inputmode="numeric" maxlength="4" value="${s.single}" ${can?'':'disabled'}></label>
      <label>每日上限 <small>1 至 500 积分</small><input id="daily" type="text" inputmode="numeric" maxlength="4" value="${s.daily}" ${can?'':'disabled'}></label>
    </div>
    <p id="ruleHint" role="alert"></p>
    ${can?button('rules',conflictingRules()?'重新核对草稿':'保存限额','primary'):''}
    <h3>调整记录</h3>
    ${s.changes.slice().reverse().map(c=>`<p>${timeText(c.at,true)} 小岚 · 单笔 ${c.single} 分，每日 ${c.daily} 分</p>`).join('')||'<p>尚未调整，默认单笔 50 分，每日 100 分。</p>'}
    </section>
    <section class="panel detail">
    ${can?`<label>查看个人额度 <select id="rulesId">${visibleIds().map(id=>`<option value="${id}" ${rulesId===id?'selected':''}>${accountName(id)}</option>`).join('')}</select></label>`:''}
    <h2>${accountName(myId())}当前单笔最多可下单</h2><strong class="big">${wallet().maxFee} 分</strong>
    <div class="facts">
      ${lineItem('可用余额',wallet().available+' 分')}
      ${lineItem('已冻结',wallet().locked+' 分')}
      ${lineItem('单笔上限',s.single+' 分')}
      ${lineItem('每日上限',s.daily+' 分')}
      ${lineItem('累计下单',wallet().used+' 分')}
      ${lineItem('今日剩余额度',wallet().dayLeft+' 分')}
    </div>
    <small>统计日 ${s.day} · 北京时间</small>
    ${wallet().maxFee?'':`<p class="err">${blockedReason()}</p>`}
    <h3>额度怎么算？</h3>
    <p>每人单独累计，按北京时间每天 0 点重新计算。退回的积分可以再次使用，但当天额度不会恢复。</p>
    <p>单笔最多能用可用余额、今日剩余额度、单笔上限中的最小值。跨日不解除冻结。每日上限须大于或等于单笔上限。</p></section></div>`;
}
function show(title, html, confirm, data) {
  ask=data && {key:key(),version:s.version,...data};
  dialog.innerHTML=`<div class="headline"><h2 id="dialogTitle">${title}</h2>${button('close',icon('close'),'close','','aria-label="关闭"')}</div>
    ${html}
    ${confirm?`<div class="actions">${button('close','取消','soft')}${button('confirm',confirm,'primary')}</div>`:''}`;
  dialog.showModal();
}
function prepare(action) {
  const o=current();
  const intro=`<p class="identity">操作身份　${person(s.actor)}</p>`;
  if (action==='create') {
    validate();
    if ($('[data-cmd="create"]').disabled) return;
    const task=s.tasks[selectedTask];
    show('核对互助单',intro+`<h3>${task}</h3><div class="facts">
      ${lineItem('本单冻结',fee+' 积分')}
      ${lineItem('可用积分',wallet().available+' → '+(wallet().available-Number(fee))+' 分')}
      ${lineItem('今日剩余额度',wallet().dayLeft+' → '+(wallet().dayLeft-Number(fee))+' 分')}
      </div><p>等待 ${duration===30?'30 秒':duration/60+' 分钟'}无人接单则退回。退回不恢复今日额度。</p>`,
      '确认冻结 '+fee+' 分',{action,task,amount:Number(fee),wait:duration});
    return;
  }
  if (action==='rules') {
    const a=$('#single').value, b=$('#daily').value;
    const n=Number(a), d=Number(b);
    const err=![a,b].every(x=>/^[1-9]\d*$/.test(x))?'请输入正整数。':n>50?'单笔上限最高为 50 分。':
      d>500?'每日上限最高为 500 分。':d<n?'每日上限不能低于单笔上限。':'';
    $('#ruleHint').textContent=err;
    if (err) return;
    const left=Math.max(0,d-wallet().used);
    show(conflictingRules()?'重新核对限额变更':'确认调整限额',intro+
      `<p>当前生效的单笔上限 ${s.single} 分，每日上限 ${s.daily} 分。</p>
      <h3>所有个人编号将改为单笔 ${n} 分，每日 ${d} 分。</h3>
      <p>${accountName(myId())}今日剩余额度将为 ${left} 分，当前单笔最多 ${s.orders.length>=300?0:Math.min(left,n,wallet().available)} 分。已下单的积分不受影响。</p>`,
      conflictingRules()?'确认覆盖最新限额':'确定保存',{action,single:n,daily:d});
    return;
  }
  if (!o) return;
  const dispute=events(o).find(e=>e.action==='dispute');
  const context=dispute?lineItem('提出人',accountName(dispute.actor))+lineItem('原争议',dispute.reason):'';
  const count=s.orders.filter(x=>x.status==='waiting' && x.due<=o.due).length;
  const data={
    accept:['确认接单',`接单后将停止倒计时。送达后还需要${roleName(o.buyer)}确认，才会发放积分。`,'确认接单'],
    send:['物品已送达？','请确认已按约定送到。本步不会放款。','确认已送达'],
    receive:['确认已收到？',`确认后立即将冻结的 ${o.amount} 分转给${roleName(o.helper)}。本单会结清，无法撤销。`,'已收到，确认放款'],
    dispute:['申请人工处理','提交后积分继续冻结，仅审核员可处理。','提交争议'],
    release:['确认裁定放款？',`将本单冻结的 ${o.amount} 分放给${roleName(o.helper)}。本单会结清，无法撤销。`,'确认放给'+roleName(o.helper)],
    refund:['确认裁定退回？',`将本单冻结的 ${o.amount} 分退给${roleName(o.buyer)}。退款不改变当日额度，本单会结清，无法撤销。`,'确认退给'+roleName(o.buyer)],
    skip:['快进至接单截止？',`所有窗口的演练时间将快进至 ${timeText(o.due,true)}，共 ${count} 单会超时退回。已接订单不受影响。`,'确认快进']
  }[action];
  const reason=action==='dispute'?`<label for="reason">争议原因</label><select id="reason">${o.reasons.map(x=>'<option>'+x+'</option>').join('')}</select>`:'';
  show(data[0],intro+`<h3>${orderId(o.id)} · ${o.task}</h3><div class="facts">
    ${lineItem('下单人',accountName(o.buyer))}
    ${o.helper ? lineItem('接单人',accountName(o.helper)) : ''}
    ${lineItem('本单冻结',o.amount+' 分')}${context}
    </div><p>${data[1]}</p>${reason}`,data[2],{action,order:o.id});
}
function guide() {
  show('四种情况怎么演练？',`<div class="help">
  <h3>01　下单冻结</h3><p>用 01 小禾选择一项任务和跑腿费，确认下单。对比可用和冻结积分。</p>
  <h3>02　收货放款</h3><p>切到 02 阿泽接单、标记送达。切回小禾确认已收到，再查阿泽的入账。</p>
  <h3>03　超时退回</h3><p>再发一单，等 30 秒或用小禾快进到超时。无需手动退款。</p>
  <h3>04　争议转人工</h3><p>接单后双方都可提出争议。例如小禾收到错误物品，可选“收到的物品与约定不符”。小岚核实后选择“退给小禾”或“放给阿泽”。原争议和裁定分别记入流水。</p></div>
  <p>01 至 99 可同时冻结多单，也能接别人的单。使用换号或在不同标签打开对应编号。争议由模拟人工裁定，双方可查看本单进度和结算回执。</p>${button('close','知道了','primary')}`);
}
function example() {
  show('如何读懂流水？',`<h3>固定虚构示例 · 本地计算</h3>
    <p>小禾有 200 分，阿泽有 100 分。下单冻结 12 分后，小禾可用 188 分，担保冻结 12 分。阿泽接单时可用仍为 100 分。</p>
    <p>小禾确认收货后，冻结降至 0 分，阿泽变为 112 分。188 + 0 + 112 = 300，前后相等。</p>
    <hr>${s.cloud?`<p>只发送上述固定样例，不发送实际输入、订单或流水。生成可能消耗比赛额度，结果仅供参考。</p>
    ${button('cloud','用云端 AI 讲解这个样例','primary')}<p id="answer" aria-live="polite"></p>`:'<p>模型授权未配置。请在服务端设置 SAIG13_API_KEY 或 SAIG_API_KEY 后重启。账本由确定性规则计算。</p>'}`);
}
async function explain(b) {
  const node=$('#answer');
  b.disabled=true;
  node.textContent='正在生成固定样例讲解…';
  try {
    const res=await request('example',{});
    node.textContent='云端 AI 生成（'+res.model+'）　'+res.answer;
  } catch(e) {node.textContent=e.message; b.disabled=false;}
}
function returnToPanel() {
  const p=$('#panel');
  if (p && ((isConsole() && tab==='desk' && focus) || p.getBoundingClientRect().top<0 || (innerWidth<=760 && p.getBoundingClientRect().top>innerHeight*.44)))
    p.scrollIntoView({block:'start'});
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button[data-cmd]');
  if(!b || busy) return;
  const {cmd,val}=b.dataset;
  if(cmd==='reload') return location.reload();
  if(cmd==='login' && reviewPage && !s) {
    const input=$('#reviewCode'), code=input.value;
    input.value='';
    if(!code) return reviewGate('请输入访问码。');
    return act('review/login',{code});
  }
  if(cmd==='logout' && reviewPage && token) {
    busy=true;
    request('logout',{}).then(()=>reviewGate('已退出复核。')).catch(err=>{
      if(err.status===403) reviewGate('已退出复核。');
      else say('退出未确认，请重试。',true);
    }).finally(()=>busy=false);
    return;
  }
  if(!s) return;
  if(cmd==='close') return dialog.close();
  if(cmd==='guide') return guide();
  if(cmd==='example') return example();
  if(cmd==='cloud') return explain(b);
  if(cmd==='restore') {draft=null; return render();}
  if(cmd==='confirm' && ask) {
    if($('#reason')) ask.reason=$('#reason').value;
    return act('action',ask);
  }
  if(cmd==='number') {
    show('切换演练编号',`<p>01 至 99 均可下单和接单，首次使用新编号会分配 100 虚拟积分。</p>
      <div class="knownIds">${visibleIds().map(id=>button('role',accountName(id),'soft',id)).join('')}</div>
      <label for="number">两位编号</label><input id="number" placeholder="例如 03" inputmode="numeric" autocomplete="off">
      <p role="alert" id="numberHint"></p>
      <div class="actions">${button('close','取消','soft')}${button('enter','进入','primary')}</div>`);
    $('#number').focus();
    return;
  }
  if(cmd==='enter') {
    const id=$('#number').value;
    if(!/^[0-9]{2}$/.test(id) || id===CONSOLE) {$('#numberHint').textContent='请填写 01 至 99 的两位编号。';return;}
    if(id===s.actor)return dialog.close();
    return act('role',{role:id});
  }
  if(cmd==='lockedBy') {
    ownerFilter=ownerFilter===val?'':val;focus=null;
    onlyReview=false;render();
    $('.lockPanel').scrollIntoView({block:'nearest'});return;
  }
  if(cmd==='reviews') {onlyReview=!onlyReview;focus=null;return render();}
  if(cmd==='role') {
    if(reviewPage || val===CONSOLE) return;
    if(s.actor!==val) return act('role',{role:val});
    if(dialog.open)dialog.close();
    return;
  }
  if(cmd==='new') {
    focus=null;
    tab='desk';
    fee=wallet().maxFee?String(Math.min(12,wallet().maxFee)):'';
    if (isConsole()) return;
  }
  else if(cmd==='tab') {tab=val; if(tab==='book') filter=0;
    if(tab==='desk' && isConsole()) {focus=null;onlyReview=false;ownerFilter='';}
  }
  else if(cmd==='focus') {focus=Number(val); tab='desk';}
  else if(cmd==='ledger') {filter=Number(val); tab='book';}
  else if(cmd==='task') selectedTask=Number(val);
  else if(cmd==='wait') duration=Number(val);
  else if(cmd==='minus'||cmd==='plus') {
    fee=String(Math.max(1,(Number(fee)||0)+(cmd==='plus'?1:-1)));
    $('#fee').value=fee;
    return validate();
  } else return prepare(cmd);
  render();
  if (cmd==='tab' || cmd==='ledger') window.scrollTo(0,0);
  else if(cmd==='focus'||cmd==='new') {
    if(e.detail===0) $('#panel')?.focus({preventScroll:true});
    returnToPanel();
  }
  else $(`[data-cmd="${cmd}"][data-val="${val}"]`)?.focus({preventScroll:true});
});
document.addEventListener('change',e=>{
  if(e.target.id==='rulesId') {rulesId=e.target.value;render();}
  if(e.target.id==='filter') {filter=Number(e.target.value); render();}
});
document.addEventListener('input',e=>{
  if(e.target.id==='fee') {fee=e.target.value; validate();}
  if(['single','daily'].includes(e.target.id) && isConsole()) {
    draft={single:$('#single').value,daily:$('#daily').value,revision:draft?.revision??s.changes.length};
  }
});
dialog.addEventListener('keydown',e=>{
  if(e.key==='Enter' && e.target.id==='number') dialog.querySelector('[data-cmd=enter]').click();
});
dialog.addEventListener('close',()=>{ask=null;});
function reviewGate(message='') {
  s=undefined;token=undefined;draft=null;focus=null;ask=null;tab='desk';changed=false;
  dialog.close();
  $('nav').hidden=true;
  $('.guide').hidden=true;
  $('.brand').removeAttribute('href');
  $('#who').innerHTML='';
  $('#content').innerHTML='<section class="panel detail" id="panel"><h1>模拟人工复核</h1><p>仅供本机演示。请输入本次启动终端窗口显示的访问码。</p><label for="reviewCode">访问码</label><input id="reviewCode" type="password" autocomplete="off" maxlength="80"><p id="reviewMessage" role="alert"></p>'+button('login','进入复核','primary')+'</section>';
  $('#reviewMessage').textContent=message;
  $('#reviewCode').focus();
}
document.addEventListener('keydown',e=>{
  if(e.key==='Enter' && e.target.id==='reviewCode') {e.preventDefault();$('[data-cmd=login]').click();}
});
if(reviewPage) {
  reviewGate();
  window.addEventListener('pagehide',()=>{
    if(token) fetch('/api/logout',{method:'POST',headers:{'Content-Type':'application/json','X-Session':token},body:'{}',keepalive:true}).catch(()=>{});
    reviewGate();
  });
  window.addEventListener('pageshow',e=>{if(e.persisted) reviewGate();});
} else act('role',{role:initialId});
setInterval(clock,200);
setInterval(poll,1200);
document.addEventListener('visibilitychange',poll);
