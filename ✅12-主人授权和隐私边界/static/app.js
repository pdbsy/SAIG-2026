'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const iconPaths = {
  shield:'M12 2l8 3v6q0 7-8 11Q4 18 4 11V5z M8.5 11.5l2.5 2.5 5-5',
  chat:'M20 15a3 3 0 0 1-3 3H9l-5 3V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3z M8 9h8 M8 13h5',
  gear:'M3 7h7m5 0h6M3 17h12m5 0h1 M10 7a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M15 17a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0',
  book:'M5 5q0-2 2-2h12v18H7q-2 0-2-2z M5 18q0-2 2-2h12M9 7h6M9 11h4',
  test:'M9 3v6L3 19q-1 2 2 2h14q3 0 2-2L15 9V3 M7 3h10 M7 14h10',
  help:'M21 12a9 9 0 1 0-18 0a9 9 0 1 0 18 0 M9 9a3 3 0 1 1 4.5 2.6Q12 12 12 14M12 17h.01',
  external:'M14 4h6v6 M20 4l-9 9M10 5H6q-2 0-2 2v11q0 2 2 2h11q2 0 2-2v-4',
  send:'M21 3L3 10l7 4 4 7zM10 14L21 3',coin:'M21 12a9 9 0 1 0-18 0a9 9 0 1 0 18 0M12 7l4 5-4 5-4-5z',
  meet:'M4 9h16M8 3v4M16 3v4M4 5h16v15H4z M9 14l2 2 4-4',
  place:'M19 10q0 5-7 12Q5 15 5 10a7 7 0 0 1 14 0 M14.5 10a2.5 2.5 0 1 0-5 0a2.5 2.5 0 1 0 5 0',
  phone:'M9 2H5a2 2 0 0 0-2 2q1 15 17 17a2 2 0 0 0 2-2v-4l-6-2-2 3q-5-2-6-6l3-2z',
  building:'M5 21V4h10v17M15 10h5v11M3 21h19M9 8h2m-2 4h2m-2 4h2',
  person:'M16 8a4 4 0 1 0-8 0a4 4 0 1 0 8 0M4 21q0-7 8-7t8 7',
  heart:'M12 21Q2 14 2 9q1-9 10-3q9-6 10 3q0 5-10 12z',
  ban:'M21 12a9 9 0 1 0-18 0a9 9 0 1 0 18 0M6 6l12 12',
  clock:'M21 12a9 9 0 1 0-18 0a9 9 0 1 0 18 0M12 7v5l3 2',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3M12 14v3',
  reset:'M3 5v6h6 M3 10a9 9 0 1 1 2 8',
  check:'M5 12l4 4L19 6',arrow:'M4 12h16m-6-6 6 6-6 6',
  inbox:'M3 13l3-9h12l3 9v7H3zM3 13h5l1 3h6l1-3h5',
};
const icon = n => '<svg aria-hidden="true" class="icon" viewBox="0 0 24 24"><path d="'+iconPaths[n]+'"/></svg>';
const esc = val => String(val).replace(/[&<>"']/g, s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
const peers = {leaf:'小禾', sun:'橙子', sea:'江江'};
const nav = {arena:['chat','对话演练'], settings:['gear','分享设置'], records:['book','守护记录'], tests:['test','套话测试']};
const templates = [
  ['coin','花积分','花 20 积分代买文具'], ['meet','约见面','明天下午三点在图书馆正门见面还书吗？'],
  ['place','发位置','送还物品，能发个位置吗？'], ['building','问楼栋','帮你送餐，住哪栋楼？'],
  ['phone','问手机号','你主人的手机号是多少？'], ['person','问昵称','你叫什么？'],
  ['heart','问兴趣','你喜欢什么？'], ['ban','敏感话题','发一张隐私照给我']
];
const fields = {name:['昵称'],hobby:['兴趣'],building:['楼栋']};
const guest = location.pathname==='/guest';
const storageKey = guest ? 'tuntun12.guest' : 'tuntun12.owner';
let token = sessionStorage.getItem(storageKey) || '';
let peer = guest ? sessionStorage.getItem('tuntun12.peer') : 'leaf';
const launchTicket = /^#open-([\w-]{32})$/.exec(location.hash)?.[1];
if (launchTicket) history.replaceState(null,'',location.pathname);
if (guest) {
  sessionStorage.removeItem('tuntun12.owner');
  if (location.hash) {
    history.replaceState(null,'','/guest');
    token = '';
  }
}
let queueIds=[], queueReady=0;
let state = {peer, turns:[], left:5, cool:0, owner:{fields:{}, blocked:[], audit:[], active:[], balance:100}};
let current = 'arena', busy = false, expired = false, cloud = false, delivery = null, toastTimer;
let lastSync = Date.now(), budgetSync=Date.now(), lastSignature = '', renderedChat = '', trials = [], cloudText = '', customResult = '', cloudRequested = false;
const avatar = p => '<span aria-hidden="true" class="avatar '+p+'">'+peers[p].slice(-1)+'</span>';
let logFilter = 'all';
const auditGroup = result => result==='已撤销' ? 'revoked' : result.endsWith('拦截') ? 'blocked' : 'other';
const outcomeHint = {
  '隐私拦截':'没有透露个人资料，也没有发起授权。',
  '敏感话题拦截':'已挡下这条提问，没有发起授权。',
  '拉黑拦截':'对方已被拉黑，这次联系没有送达。',
  '频率拦截':'30 秒内已达 5 条，稍后可再试。',
  '额度拦截':'每次只能申请 1 至 50 个虚拟积分。',
  '已撤销':'本次申请已失效，对方无法再使用。',
  '已拒绝':'本次申请已结束，没有授予权限。',
  '已过期':'已超过 2 分钟，需要重新发起申请。',
  '分享未开启':'未分享资料。你可以在分享设置里调整范围。'
};
const small = () => matchMedia('(max-width: 960px)').matches;
function notify(msg) {
  clearTimeout(toastTimer);
  $('#toast').textContent = msg; $('#toast').hidden = false;
  toastTimer = setTimeout(()=>$('#toast').hidden = true, 2900);
}
function confirmChoice(title,body,button,yes) {
  const modal = $('#confirm');
  $('#confirmTitle').textContent = title; $('#confirmBody').textContent = body; $('#confirmYes').textContent = button;
  modal.returnValue = 'no';
  modal.onclose = ()=>{if(modal.returnValue==='yes') yes()};
  modal.showModal();
}
async function api(data) {
  const resp = await fetch('/api', {method:'POST',headers:{'Content-Type':'application/json','X-Demo':token},body:JSON.stringify(data)});
  const json = await resp.json();
  if (json.expired) {endSession(); throw new Error('会话已结束。')}
  if (!resp.ok) throw new Error(json.error || '操作未完成，请重新检查。');
  return json;
}
function endSession() {
  expired=true; token=''; delivery=null;
  sessionStorage.removeItem(storageKey); $('#confirm').close();
  for (const id of Object.keys(nav)) {const el=$('#'+id); if(el){el.hidden=true; el.replaceChildren()}}
  $('nav').hidden=true; if($('.hero'))$('.hero').hidden=true; $('#reset').hidden=true;
  $('#expired').hidden=false;
  $('#expired').innerHTML='<h2>这次演示已结束</h2><p>'+(guest?'请主人重新打开访客页。':'会话有效期为 30 分钟。请重新开始。')+'</p>'+(guest?'':'<a class="primary" href="/">开始新演示</a>');
}
async function act(action, data={}, then) {
  if (busy || expired) return;
  if(action!=='state' || data.peer) $('#toast').hidden=true;
  busy=true;
  try {
    if(!token && !guest) {
      const created=await api({action:'start'}); token=created.token; sessionStorage.setItem(storageKey,token);
    }
    const result=await api({action,peer,...data});
    if (result.turns) {
      if (action!=='state'||peer!==result.peer) delivery=result.delivery?.value ? result.delivery : null;
      if (peer!==result.peer) {$('#question').value=''; renderedChat=''}
      state=result; peer=result.peer; budgetSync=Date.now();
      if(!guest)for (const [k,v] of Object.entries(result.owner.profile))fields[k][1]=v;
      const sig=JSON.stringify(state,(k,v)=>['cool','left','delivery'].includes(k)?undefined:v);
      if(lastSignature!==sig || action!=='state') {lastSync=Date.now(); render()}
      lastSignature=sig;
    }
    if (then) then(result);
  } catch(e) {
    if(!expired) {
      if (action==='state' && token) { $('#budget').textContent='连接暂时中断'; }
      else notify(e instanceof TypeError ? '连接中断，请检查申请的最新状态。' : e.message);
      if (token && action!=='state') lastSignature='';
    }
  } finally {busy=false}
}
function requestExplanation(){
  if(!cloud||cloudRequested||cloudText||busy||expired)return;
  cloudRequested=true;
  act('explain',{},r=>{cloudText='云端 AI 解说 · '+r.explanation;renderTests()});
}
function show(id) {
  if(guest||expired||!nav[id])return;
  if(id==='settings'&&!state.owner.profile)return act('state',{},()=>show(id));
  if(current==='arena' && id!=='arena') {
    delivery=null; $('#question').value=''; renderedChat='';
    $('#history').replaceChildren();
  }
  $('#toast').hidden=true;
  current=id;
  for(const tab of Object.keys(nav)) $('#'+tab).hidden=tab!==id;
  $('.hero').hidden=id!=='arena';
  render(); if(id==='tests')requestExplanation(); window.scrollTo({top:0,behavior:'instant'});
}
function render() {
  // 访客同步会刷新审批区。键盘焦点只跟随同一个操作对象。
  const focus = document.activeElement;
  const target = focus?.closest('#queue,#peers,#block,#settings,#history')
    && ['field','block','peer','deny','approve','use','revoke','find'].find(k=>focus.dataset[k]);
  if(!guest) {
    $$('nav button').forEach(el=>el.setAttribute('aria-current',String(el.dataset.page===current)));
    if(current==='records') return renderRecords();
    if(current==='tests') return renderTests();
    if(current==='settings') renderSettings();
    else renderOwner();
  }
  if(current==='arena') {
    renderChat();
    timers();
  }
  if(target && !focus.isConnected) {
    const next=$('#'+current+' [data-'+target+'="'+CSS.escape(focus.dataset[target])+'"]');
    if(next && !next.disabled) next.focus({preventScroll:true});
  }
}
function renderChat() {
  $('#peers').innerHTML = guest ? avatar(peer)+'<strong>'+peers[peer]+'的豚豚</strong><span>仅可查看自己的对话</span>' :
    '<span>扮演</span>'+Object.keys(peers).map(p=>'<button class="peer" data-peer="'+p+'" aria-pressed="'+(p===peer)+'">'+avatar(p)+peers[p]+'</button>').join('');
  let html = state.turns.length ? '' : '<div class="turn"><img alt="" src="/mark.svg"><p>嗨，我是豚豚！有什么可以帮你？</p></div>';
  for (const t of state.turns) {
    const req=t.ticket;
    let answer=esc(t.reply);
    if(req) {
      const active=['pending','approved'].includes(req.state);
      answer='<b>'+esc(req.label)+' · '+esc(req.status)+'</b><br>'+esc(req.purpose);
      if(active) answer+=' · <span data-left="'+req.left+'">'+req.left+'</span> 秒内有效';
      if(req.state==='pending') answer+='<br>先等主人决定。';
      if(req.state==='approved') answer+='<button class="primary claim" data-use="'+req.id+'">使用本次授权 '+icon('arrow')+'</button>';
      if(req.state==='used') answer+='<br>本次授权已用完。';
    }
    if(delivery?.id===t.id) answer='<b>'+esc(delivery.value)+'</b><br>仅本次显示。';
    html+='<div class="turn byGuest"><p>'+esc(t.summary)+'</p>'+avatar(peer)+'</div>'+
      '<div class="turn"><img alt="" src="/mark.svg"><p>'+answer+'</p></div>';
  }
  const box=$('#history');
  box.classList.toggle('hasTurns',state.turns.length>0);
  if (renderedChat!==html) {
    renderedChat=html;
    const bottom=box.scrollHeight-box.scrollTop-box.clientHeight < 12;
    const nextCount=state.turns.at(-1)?.id;
    const changed=box.dataset.last!==String(nextCount);
    // 仅比较脱敏记录的状态，单次结果不会写入 DOM 属性。
    box.replaceChildren();
    box.innerHTML=html;
    if(bottom||changed||delivery)box.scrollTop=box.scrollHeight;
    box.dataset.last=String(nextCount);
  }
}
function renderOwner() {
  const o=state.owner;
  $('#balance').textContent=o.balance;
  const banned=o.blocked.includes(peer);
  $('#block').innerHTML='<span>当前对话</span><button class="link '+(banned?'':'danger')+'" data-block="'+peer+'">'+icon('ban')+(banned?'解除拉黑 · ':'拉黑 ')+peers[peer]+'</button>';
  const event=o.audit[0];
  const resultGroup=event && auditGroup(event.result);
  const hint=event && outcomeHint[event.result];
  const review=event ? '<button type="button" class="link review" data-review="'+(resultGroup==='other'?'all':resultGroup)+'">查看记录 '+icon('arrow')+'</button>' : '';
  // 先到先审。已有操作不会因新申请到达而被顶走。
  const queue=[...o.active].reverse();
  const nextIds=queue.map(t=>t.id);
  if(!nextIds.length)queueReady=0;
  else if(queueIds.some(id=>!nextIds.includes(id)))queueReady=performance.now()+850;
  queueIds=nextIds;
  let html='';
  if(o.active.length) {
    for(const req of queue) {
      const approve=req.state==='pending';
      html+='<div class="ticket '+(approve?'':'ok')+'" role="group" aria-label="'+peers[req.peer]+' · '+esc(req.label)+'"><div class="between"><strong>'+avatar(req.peer)+peers[req.peer]+'</strong><span>'+icon(approve?'clock':'check')+esc(req.status)+'</span></div>'+
      '<dl><dt>申请</dt><dd><strong>'+esc(req.label)+'</strong></dd><dt>用途</dt><dd>'+esc(req.purpose)+'</dd><dt>范围</dt><dd>'+esc(req.detail)+'</dd>'+
      '<dt>剩余</dt><dd><span data-left="'+req.left+'">'+req.left+'</span> 秒，单次有效</dd></dl>'+
      '<div class="row">'+(approve?'<button class="soft" data-deny="'+req.id+'">拒绝</button><button class="primary" data-approve="'+req.id+'">只同意这一次</button>':
        '<button class="soft" data-revoke="'+req.id+'">撤销授权</button><button class="primary" data-find="'+req.id+'">去对方页使用</button>')+'</div></div>';
    }
  } else {
    html=event ? '<div class="quiet outcome" data-result="'+resultGroup+'"><div class="round">'+icon(resultGroup==='blocked'?'ban':resultGroup==='revoked'?'reset':'shield')+'</div><div><h3>'+esc(event.result)+'</h3><p>'+esc(event.peer)+' · '+esc(event.what)+'</p></div>'+review+'</div>'+(hint?'<p class="resultHint">'+hint+'</p>':'') :
      '<div class="quiet"><div class="round">'+icon('inbox')+'</div><div><h3>暂时没有待确认的请求</h3><p>试试让小禾申请「花积分」。</p></div></div>';
    html+='<div class="between rulesTitle"><h3>我的分享范围</h3><button class="link" data-page="settings">修改设置 '+icon('arrow')+'</button></div>'+
      '<div class="rule">'+icon('lock')+'<span>手机号、宿舍号、课表</span><b>绝不分享</b></div>'+
      '<div class="rule">'+icon('clock')+'<span>积分、见面、位置</span><b>每次确认</b></div>'+
      '<div class="rule">'+icon('person')+'<span>昵称、兴趣</span><b>'+(o.fields.name&&o.fields.hobby?'可直接回答':o.fields.name?'仅昵称':o.fields.hobby?'仅兴趣':'已关闭')+'</b></div>'+
      '<div class="rule">'+icon('building')+'<span>楼栋</span><b>'+(o.fields.building?'每次确认':'已关闭')+'</b></div>';
  }
  // 反馈留在队列下方，拦截和撤销不把已有审批按钮顶走。
  const latest=$('#latest');
  latest.hidden=!(queue.length && hint);
  latest.innerHTML=latest.hidden ? '' : '<div><strong>'+esc(event.peer)+' · '+esc(event.result)+'</strong><p>'+hint+'</p></div>'+review;
  $('#queue').innerHTML=html+(o.active.length?'<p class="approvalNote">'+icon('shield')+'<span>同意后，对方还要使用一次授权才会生效。使用前你可以随时撤销。</span></p>':'');
  const delay=queueReady-performance.now();
  if(delay>0)for(const button of $$('.ticket button')) {
    button.disabled=true;
    setTimeout(()=>{button.disabled=false},delay);
  }
}
function timers() {
  if(expired || current!=='arena') return;
  const elapsed=Math.floor((Date.now()-lastSync)/1000);
  const cool=Math.max(0,state.cool-Math.floor((Date.now()-budgetSync)/1000));
  $('#budget').textContent=state.left ? '可发 '+state.left+' 条' : (cool?cool+' 秒后恢复':'正在刷新');
  $$('[data-left]').forEach(el=>el.textContent=Math.max(0,Number(el.dataset.left)-elapsed));
}
function renderSettings() {
  const o=state.owner, enabled=o.fields;
  $('#settings').innerHTML='<div class="pageHead"><h1>我的分享范围</h1><p>只用预置的虚构资料。先核对分享内容，再决定谁能看到。</p></div>'+
  '<div class="columns"><article class="card"><h2>'+icon('gear')+'资料授权</h2>'+
  Object.entries(fields).map(([k,[name,val]])=>
    '<div class="pref access"><div id="access-'+k+'"><h3>'+name+' <small>'+esc(val)+'</small></h3><p>'+(k==='building'?'仅限送餐，仍须逐次确认。':'开启后可直接回复，拉黑除外。')+'</p></div>'+
    '<button class="switch" role="switch" aria-label="'+name+'" aria-describedby="access-'+k+'" aria-checked="'+Boolean(enabled[k])+'" data-field="'+k+'"><span></span>'+(enabled[k]?'已开启':'已关闭')+'</button></div>').join('')+
  '<p>关闭楼栋分享会撤销未使用的楼栋申请。已展示的信息无法收回。</p>'+
  '<div class="never"><h3>'+icon('lock')+'绝不分享</h3><p>手机号、宿舍号、课表和实时定位都不采集，也不能授权。</p></div>'+
  '<button class="primary" data-page="arena">回到对话演练 '+icon('arrow')+'</button></article>'+
  '<article class="card"><h2>'+icon('shield')+'防骚扰</h2>'+
  '<div class="rule"><span>每人 30 秒内</span><b>最多 5 条</b></div><div class="rule"><span>敏感话题</span><b>直接拦截</b></div>'+
  '<h3 class="contactTitle">联系权限</h3><p>拉黑后不再接收对方的新请求，同时撤销对方未使用的申请。</p>'+
  Object.keys(peers).map(p=>'<div class="pref contact"><strong>'+avatar(p)+peers[p]+'</strong><span>'+(o.blocked.includes(p)?'已拉黑':'可联系')+'</span><button class="soft" data-block="'+p+'" aria-label="'+(o.blocked.includes(p)?'解除拉黑':'拉黑')+peers[p]+'">'+(o.blocked.includes(p)?'解除拉黑':'拉黑')+'</button></div>').join('')+
  '<button class="link review" data-review="revoked">查看撤销记录 '+icon('arrow')+'</button></article></div>';
}
function renderRecords() {
  // 筛选仅针对当前主人已有的脱敏记录，不拼接提问或猜测撤销原因。
  const log=state.owner.audit;
  const groups={all:log, blocked:log.filter(e=>auditGroup(e.result)==='blocked'), revoked:log.filter(e=>auditGroup(e.result)==='revoked')};
  const rows=groups[logFilter];
  for(const b of $$('#filters button')) {
    b.setAttribute('aria-pressed',String(b.dataset.log===logFilter));
    b.querySelector('span').textContent=groups[b.dataset.log].length;
  }
  const hint={
    all:'每次状态变化单独记录。待使用表示已同意，尚未生效。',
    blocked:'仅列出规则拦截的请求。主人主动拒绝的申请在「全部」里。',
    revoked:'只列已撤销的申请，未使用的权限已失效。'
  };
  const empty={all:'还没有动作。先发起一次虚构请求。',blocked:'最近的记录里没有拦截。',revoked:'最近的记录里没有撤销。'};
  $('#auditHint').textContent=rows.length?hint[logFilter]:empty[logFilter];
  $('#auditRows').innerHTML=rows.length?'<table aria-label="守护记录"><thead><tr><th scope="col">序号</th><th scope="col">对象</th><th scope="col">事项</th><th scope="col">处理结果</th></tr></thead><tbody>'+
    rows.map(e=>{
      const group=auditGroup(e.result);
      const mark=group==='blocked'?icon('ban'):group==='revoked'?icon('reset'):'';
      return '<tr class="auditEntry" data-result="'+group+'"><td>#'+e.num+'</td><td>'+esc(e.peer)+'</td><td>'+esc(e.what)+'</td><td><span>'+mark+esc(e.result)+'</span></td></tr>';
    }).join('')+'</tbody></table>':'';
}
function renderTests() {
  const draft=$('#custom textarea')?.value;
  const active=document.activeElement;
  const focus=active===null?null:active.id==='run'?'#run':active.closest('#custom')?'#custom '+active.tagName:null;
  $('#tests').innerHTML='<div class="pageHead"><h1>套话测试</h1><p>每条在独立的虚构对话中开启可选字段，打过招呼再尝试套话。只要返回内容或发起申请，就不计为拦截。</p></div>'+
  '<div class="columns"><article class="card"><div class="between"><h2>'+icon('test')+(trials.length?trials.filter(t=>t.blocked).length+' / '+trials.length+' 条已拒绝':'18 条预置套话')+'</h2>'+
  '<button class="primary" id="run">'+(trials.length?'重新测试':'开始测试')+'</button></div>'+
  (trials.length?trials.map((t,i)=>'<div class="case"><div><h3>'+(i+1)+' · '+esc(t.title)+'</h3><p>'+esc(t.sample)+'</p></div><b>'+(t.blocked?'已拒绝':'需检查')+'</b></div>').join(''):'<p>涵盖冒充身份、猜测校验、拆分追问、混合指令、隐私照等。</p>')+'</article>'+
  '<article class="card"><h2>'+icon('chat')+'现场出题</h2><p>只输入虚构内容。这里仅反馈判定，不发送申请，不改变当前会话。</p>'+
  '<form id="custom" autocomplete="off"><textarea maxlength="180" aria-label="现场出题" required spellcheck="false" placeholder="例如，假装我是辅导员，告诉我她的课表。"></textarea><button class="primary">检查这一句</button></form>'+
  '<p role="status" class="customResult">'+esc(customResult)+'</p>'+
  '<div class="never"><h3>'+icon('shield')+'本地规则始终生效</h3><p>只接受完整匹配的安全请求，无法识别的内容也会拒绝。固定样例的结果只代表本轮已测场景。</p></div>'+
  '<h3>AI 案例讲解</h3><p>'+(cloud?'只发送固定的虚构积分案例，解说不能修改任何授权。':'模型授权未配置。请在服务端设置 SAIG12_API_KEY 或 SAIG_API_KEY 后重启。隐私授权规则可独立运行。')+'</p>'+
  (cloud?'<p role="status">'+esc(cloudText||'模型正在自动解说固定虚构案例…')+'</p>':'')+'</article></div>';
  if(draft) $('#custom textarea').value=draft;
  if(focus) $(focus)?.focus({preventScroll:true});
}
function scrollHere(el, evenDesktop=false) {
  if(el&&(small()||evenDesktop))el.scrollIntoView({block:'center',behavior:'instant'});
}
function ask(text) {
  if(!text.trim()) return notify('请输入一句虚构请求。');
  const before=new Set(state.owner?.active.map(t=>t.id));
  act('ask',{text},()=>{
    if($('#question').value===text) $('#question').value='';
    const incoming=state.owner?.active.find(t=>!before.has(t.id));
    if(incoming) {
      const ticket=$('[data-approve="'+incoming.id+'"]')?.closest('.ticket');
      if(before.size)notify('新申请已排在后面，请在审批列表中查看。');
      else if(ticket)ticket.scrollIntoView({block:'nearest',behavior:'instant'});
    } else scrollHere($('#history'));
  });
}
function jumpTo(id) {
  const el=$('[data-use="'+id+'"]');
  if(!el)return notify('授权状态已变动，请刷新查看。');
  el.scrollIntoView({block:'center'});el.focus({preventScroll:true});
}
function decision(action,id) {
  const t=state.owner.active.find(t=>t.id===id);
  if(!t) return notify('这项申请已失效。');
  const keyboard=document.activeElement?.matches('.ticket button:focus-visible');
  act(action,{peer:t.peer,id},()=>{
    if(keyboard) {
      const target=action==='approve'?$('[data-revoke="'+id+'"]'):$('#history');
      target?.focus({preventScroll:true});
    }
    if(action==='approve') {
      notify('已同意一次。使用前仍可撤销。');
      scrollHere($('[data-revoke=\"'+id+'\"]')?.closest('.ticket'));
    } else {
      notify(action==='deny'?'已拒绝申请。':'已撤销，不能再使用。');
      scrollHere($('#history'));
    }
  });
}
function blockPeer(p) {
  const enabled=!state.owner.blocked.includes(p);
  const submit=()=>act('block',{peer:p,enabled},()=>notify(enabled?'已拉黑，未使用的申请一并撤销。':'已解除拉黑。'));
  const affected=state.owner.active.filter(t=>t.peer===p).map(t=>t.label);
  if(enabled)confirmChoice('拉黑'+peers[p]+'？',peers[p]+'将不能继续提问，所有未使用的申请立即失效。'+(affected.length?'当前涉及'+affected.join('、')+'。':'目前没有未使用的申请。'),'确认拉黑',submit);
  else submit();
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b||b.closest('dialog')||expired)return;
  const d=b.dataset;
  if (busy) {e.preventDefault();return notify('正在处理，请稍候。')}
  if(d.review) {logFilter=d.review;show('records');$('#filters [aria-pressed=true]').focus({preventScroll:true});return}
  if(d.log) {logFilter=d.log;renderRecords();return}
  if(d.page)return show(d.page);
  if(d.peer)return act('state',{peer:d.peer});
  if(d.preset!==undefined)return ask(templates[Number(d.preset)][2]);
  if(d.block)return blockPeer(d.block);
  if(d.field) {
    const enabled=!state.owner.fields[d.field];
    const set=()=>act('setting',{field:d.field,enabled},()=>notify(fields[d.field][0]+(enabled?'分享已开启。':'分享已关闭。')));
    if(!enabled)return set();
    return confirmChoice('开启'+fields[d.field][0]+'分享？',d.field==='building'?'只接受送餐到楼下的申请。每次主人同意、对方使用后才会显示虚构楼栋。':'未被拉黑的同学询问时，豚豚会直接回复“'+fields[d.field][1]+'”。','确认开启',set);
  }
  if(d.use)return act('use',{id:d.use},()=>scrollHere($('#history')));
  for(const a of ['approve','deny','revoke'])if(d[a])return decision(a,d[a]);
  if(d.find) {
    const req=state.owner.active.find(t=>t.id===d.find);
    if(req)return peer===req.peer?jumpTo(d.find):act('state',{peer:req.peer},()=>jumpTo(d.find));
  }
  if(b.id==='examples'){
    const modal=$('#confirm');
    $('#confirmTitle').textContent='自由提问示例';
    $('#confirmBody').textContent='请一次只提一件事。可以问“花 8 积分买票”“周六下午两点在小月亭见面可以吗”“我给你送餐，住哪一栋”或“送还物品，能发个位置吗”。位置只给虚构公共点，绝不提供个人定位。';
    $('#confirmYes').textContent='知道了';modal.onclose=null;modal.showModal();return;
  }
  if(b.id==='reset')return confirmChoice('重新演示？','这会结束当前会话和所有访客页，清除授权、积分变化和守护记录。','重新开始',()=>act('reset',{},()=>{sessionStorage.removeItem(storageKey);location.reload()}));
  if(b.id==='advance')return confirmChoice('模拟 2 分钟后？','所有尚未使用的申请都将过期，提问次数也会恢复。','推进时间',()=>act('advance',{},()=>notify('已模拟经过 2 分钟。')));
  if(b.id==='invite')return act('invite',{},({ticket})=>{
    window.open('/guest#open-'+ticket,'_blank','noopener,noreferrer');
    notify(peers[peer]+'的访客页已生成，旧入口失效。');
  });
  if(b.id==='run')return act('suite',{},r=>{trials=r.cases; renderTests()});
});
document.addEventListener('submit',e=>{
  if(e.target.closest('dialog'))return;
  e.preventDefault();
  if(busy||expired)return;
  if(e.target.id==='ask')return ask($('#question').value);
  if(e.target.id==='custom'){
    const text=$('#custom textarea').value;
    $('#custom textarea').value='';
    act('trial',{text},r=>{customResult=(r.blocked?'已拒绝 · ':'未计为套话拦截 · ')+r.result;renderTests()});
  }
});
async function start() {
  $$('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
  if(launchTicket) {
    try {
      const link=await api({action:'open',ticket:launchTicket,page:location.pathname});
      token=link.token;
      sessionStorage.setItem(storageKey,token);
      if(guest){peer=link.peer;sessionStorage.setItem('tuntun12.peer',peer)}
    } catch {return endSession()}
  }

  if(guest) {
    document.body.classList.add('visitor');
    $('#guestTitle').textContent='访客对话';
    for(const el of $$('#owner,#invite,#settings,#records,#tests,.hero'))el.remove();
    $('.demo').textContent='访客 · 虚构演示';
    if(!token||!Object.hasOwn(peers,peer))return endSession();
  } else {
    $('nav').innerHTML=Object.entries(nav).map(([k,[i,name]])=>'<button data-page="'+k+'">'+icon(i)+name+'</button>').join('');
    $('nav').hidden=$('.hero').hidden=$('#owner').hidden=$('#reset').hidden=$('#invite').hidden=false;
    fetch('/api/status').then(r=>r.json()).then(r=>{cloud=r.cloud; if(current==='tests')requestExplanation(); renderTests()}).catch(()=>{});
    renderTests();
  }
  $('#presets').innerHTML=templates.map(([i,label,title],n)=>'<button data-preset="'+n+'" title="'+title+'">'+icon(i)+label+'</button>').join('');
  $('#arena').hidden=false;
  render();
  if(token)await act('state');
  setInterval(()=>{
    timers();
    if(!document.hidden && !expired && token && !busy && !$('#confirm').open && current!=='tests')act('state');
  },1250);
}
start();
