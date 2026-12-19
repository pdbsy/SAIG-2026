import {connectAccess} from '/access.js';
import {makeInterview, showPortrait} from '/interview.js';
import {scene, picture, sky, sketchNames, needsDrawing} from '/art.js';
import {makeOrders} from '/orders.js';

let hosted=false;
const paths = {
  heart:'M12 21 3.9 13C-1.6 7.1 5.9-.6 12 5.8 18.1-.6 25.6 7.1 20.1 13Z',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  stall:'M4 4h16l2 5a2.5 2.5 0 0 1-5 0a2.5 2.5 0 0 1-5 0a2.5 2.5 0 0 1-5 0a2.5 2.5 0 0 1-5 0zM4 11v10h16V11M9 21v-6h6v6',
  help:'M22 12a10 10 0 1 1-20 0a10 10 0 0 1 20 0M9 9a3 3 0 1 1 5 2.2c-1.2 1-2 1-2 2.6M12 17h.01',
  external:'M13 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-8M15 3h6v6M21 3L11 13',
  qr:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM21 14v3M14 21h3M21 20v1h-1',
  edit:'M12 4H5q-2 0-2 2v13q0 2 2 2h13q2 0 2-2v-7M10 14l.6-3.4L18 3a2.3 2.3 0 0 1 3.2 3.2l-7.6 7.4L10 14z',
  switch:'M3 10a9 9 0 0 1 15-5l3 3M21 3v5h-5M21 14A9 9 0 0 1 6 19l-3-3M3 21v-5h5',
  down:'M6 9l6 6 6-6', right:'M9 6l6 6-6 6', back:'M20 12H4m7-7l-7 7 7 7',
  spark:'M10 3Q10 12 2 13Q10 14 10 22Q11 14 19 13Q11 12 10 3ZM19 2V8M16 5H22',
  screen:'M4 3h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V5q0-2 2-2zM12 17v4M8 21h8',
  list:'M9 5V3h6v4H9zM9 5H6q-2 0-2 2v12q0 2 2 2h12q2 0 2-2V7q0-2-2-2h-3M8 14l3 3 5-6',
  shield:'M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8 12l3 3 5-6',
  close:'M6 6l12 12M6 18L18 6',
  pin:'M12 22S4 15 4 10a8 8 0 0 1 16 0c0 5-8 12-8 12M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  clock:'M22 12a10 10 0 1 1-20 0a10 10 0 0 1 20 0M12 6v6l4 2',
  copy:'M9 9h12v12H9zM15 5V3H3v12h2',
  download:'M12 3v12m-5-5 5 5 5-5M3 16v5h18v-5',
  send:'M3 4l19 8-19 8 3-8zM6 12h15',
  person:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0',
  chat:'M21 11a9 8.5 0 0 1-9 8.5c-1.3 0-2.6-.2-3.8-.7L3 21l1-5a9 8.5 0 1 1 17-5M8 11h.1M12 11h.1M16 11h.1',
  photo:'M3 4h18v16H3zM3 17l6-6 5 5 3-3 4 4M17 8a1 1 0 1 1-2 0a1 1 0 1 1 2 0',
  check:'M4 12l5 5L20 6'
};
const icon = key => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
$$('[data-i]').forEach(el=>el.outerHTML=icon(el.dataset.i));
const fields=$$('#builder textarea'), modal=$('#modal'), body=$('#dialogBody');
const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const customerView = document.body.dataset.view==='customer';
const address = id => '/s/'+id;
let shop, samples=[], cloud=false, chatAPI=false, buildAPI=false, busy=false, dirty=false, timer, selected, chatPending=false;
const assistantName='Qwen 3.8 Flash';
const chats = new Map();
const access=connectAccess({customerView,current:()=>shop,api,notify,paused,apply(open){
  if(!shop)return;
  shop.open=open;
  const sample=samples.find(s=>s.id===shop.id);
  if(sample)sample.open=open;
  update();
  if(!open&&modal.classList.contains('share-modal'))modal.close();
}});
function paused(expired=false){
  if(!customerView)return;
  modal.close();
  body.replaceChildren();
  $('#customer').hidden=true;
  $('#customerStore').replaceChildren();
  $('#loading').hidden=true;
  $('.top-end').hidden=true;
  document.title='店铺暂未开放 · 街角市集';
  $('#paused').hidden=false;
  if(expired){
    $('#paused h1').textContent='店铺链接已失效';
    $('#paused p').textContent='请向摊主获取新的店铺链接。';
    $('#paused small').textContent='';
  }
  chats.clear();
  refreshWishes=()=>{};
}
const lines = () => fields.map(t=>t.value.trim());
const same = (a,b) => a.every((v,i)=>v===b[i]);

function modeData(enabled){
  return enabled?{mode:'api',fictional:true}:{mode:'local'};
}
function modeDialog(){
  show('生成与问答模式',`
    <p class="sub">${chatAPI?'小店助手使用 API':'智能问答未启用，可直接预订'}${customerView?'':buildAPI?'，建店使用 API':'，建店使用本机规则'}。打开页面不会请求模型。</p>
    <div class="check-block"><h3>小店助手 · ${assistantName}</h3>
    <p>仅可读取当前店铺。提问时发送本次问题、店铺介绍、商品和标价、出摊安排及已确认的店铺画像。助手不能改价、改店或读取其他店铺。</p>
    <p>追问时会带上刚刚讨论的话题、商品和已举例次数，不发送聊天原文、问卷草稿或店面图。助手可以举例和推荐，标价按本店登记回答。</p>
    ${customerView?'':'<h3>建店 · Qwen4 Max</h3><p>生成店铺时仅发送三句话。</p>'}
    </div>
    <p class="hint">${cloud?'调用可能消耗比赛额度。请确认店铺资料和问题均为虚构内容。选择仅在本页有效。':'请重新双击启动，输入自己的 API Key 后再试。'}</p>
    <div class="actions"><button class="btn" data-action="offline">关闭云端问答</button><button class="btn primary" data-action="online" ${cloud?'':'disabled'}>${customerView?'使用 API':'建店和问答用 API'}</button></div>`);
}
function setMode(assistant, builder=assistant) {
  chatAPI=Boolean(assistant&&cloud);
  buildAPI=Boolean(builder&&cloud&&!customerView);
  $('#mode').innerHTML=(chatAPI?(customerView||buildAPI?'API 模式':'助手 API'):cloud?'启用助手':'AI 待配置')+icon('down');
  if(hosted){
    $('#mode').innerHTML='受邀试用'+icon('down');
    $('#mode').setAttribute('aria-label','查看受邀试用说明');
    $('footer span').textContent='虚构资料 · 仅限本商户授权账号';
  }
  modal.close();
}
function sourceLabel(data) {
  if(data.engine==='api')return (data.model==='qwen3.8-flash'?assistantName:data.model==='qwen4-max'?'Qwen4 Max':'SAIG API')+' · 本机已核对';
  return '本机规则';
}
async function api(path, data) {
  let response;
  try {
    response = await fetch('/api/'+path, data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{});
  } catch { throw new Error('本机服务未连接，请检查服务后重试。') }
  const result = await response.json();
  if(!response.ok){
    if(result.closed&&customerView)paused();
    throw Object.assign(new Error(result.error||'操作失败，请重试。'),{field:result.field,status:response.status,closed:result.closed,sellerOnly:result.sellerOnly});
  }
  return result;
}
function notify(text) {
  const el=$('#toast');
  clearTimeout(timer); el.textContent=text; el.hidden=false;
  timer=setTimeout(()=>el.hidden=true,2600);
}
function show(title,content,type='') {
  $('#modalTitle').textContent=title;
  modal.className=type; body.innerHTML=content;
  if(!modal.open)modal.showModal();
  modal.scrollTop=0;
}
modal.addEventListener('click', e=>{
  const r=modal.getBoundingClientRect();
  if(e.target===modal && (e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))modal.close();
});
function banner(s) {
  const owner = s.owner ? `<span class="owner">${icon('person')}摊主 · ${esc(s.owner)}</span>`:'';
  return `<div class="banner ${s.cover?'has-cover':''}" style="--sky:${sky(s.theme)}">
    ${s.cover?`<img class="cover-photo" alt="AI 生成的店面示意图" src="${customerView?'/api/store-cover/'+s.id:'/api/images/'+s.cover}" style="object-position:center ${s.focus??50}%">`:scene(s.theme)}
    <div class="sign">
      ${owner}<h2 ${customerView?'aria-level="1"':''} class="${s.name.length>6?'long':s.name.length>4?'wide':''}">${esc(s.name)}</h2>
      ${s.intro?`<p>${esc(s.intro)}</p>`:''}
    </div>
  </div>`;
}
const price = p=>p.price?`<strong><small>¥</small>${esc(p.price)}</strong>${p.unit?`<span>/ ${esc(p.unit)}</span>`:''}`:'<span>价格待确认</span>';
function renderStore(s, target) {
  target.innerHTML = `${(s.engine==='api'&&customerView)?'<p class="engine-info">'+esc(sourceLabel(s))+'</p>':''}<div class="store-banner">${banner(s)}
    <div class="banner-tools">
     ${s.cover?'<span class="ai-label">AI 生成</span>':''}
     ${customerView?'':`<button class="change-cover" data-action="coverDialog" aria-label="换店面图" title="换店面图">${icon('photo')}<span>换店面图</span></button>`}
    </div></div>
    <div class="details">
      <span>${icon('pin')}${esc(s.place||'地点待确认')}</span>
      <span>${icon('clock')}${esc(s.hours||'时间待确认')}</span>
      ${s.topics?.length?`<button data-action="portrait" class="portrait-link">${icon('list')}${customerView?'小店须知':'店铺画像'} · ${s.topics.length} 项${icon('right')}</button>`:''}
    </div>
    <div class="row product-head"><h3>${s.category?esc(s.category):'本店商品 <span>'+s.products.length+'</span>'}</h3>
      <div class="order-tools">${!customerView&&productModel?'<button class="text-btn auto-art" role="switch" aria-label="实时配图" title="Qwen Image 3.0 Pro · 仅为缺图商品配图" data-action="autoArt">实时配图</button>':'<small>插画仅作示意</small>'}<button class="order-shortcut" data-order="${customerView?'new':'manage'}">${icon('list')}${customerView?'预订商品':'预订订单'}</button></div>
    </div>
    ${s.category?`<div class="category-info">编号仅作占位，款式和价格待确认。${customerView?'':'<button class="text-btn" data-action="editVariants">填写款式</button>'}</div>`:''}
    <div class="products ${s.products.length===2?'pair':''}">${s.products.map((p,i)=>`
      <button class="product" data-action="product" data-index="${i}">
      ${picture(s,i)}<span class="product-info"><b>${esc(p.name)}</b>
      <span class="price">${price(p)}</span>${customerView?'':'<span class="art-note" role="status"></span>'}</span></button>`).join('')}</div>
    <div class="assistant">
      <button class="ask-title" data-action="chat"><span class="bubble">${icon('chat')}</span>问问小店助手</button>
      ${quickTopics(s)}
      <button class="icon-btn go" data-action="chat" aria-label="打开店铺问答">${icon('right')}</button>
    </div>
    <div class="return-wishes">
      <span class="wish-count" aria-live="polite">${icon('heart')}<span>正在查看期待人数…</span></span>
      ${customerView?'<button id="wishBtn" aria-pressed="false" disabled>'+icon('heart')+'希望你再来</button>':
        '<button id="wishRefresh" class="text-btn">'+icon('switch')+'刷新</button>'}
    </div>`;
  watchWishes(target,s.id);
  if(!customerView)paintArtwork();
}
let refreshWishes=()=>{};
function watchWishes(target,id){
  const box=target.querySelector('.return-wishes'),count=box.querySelector('.wish-count span');
  const btn=box.querySelector('#wishBtn'),refresh=box.querySelector('#wishRefresh');
  let wanted=false,busy=false,ticket=0;
  async function sync(write=false){
    if(busy||!box.isConnected||id!==shop.id)return;
    const version=++ticket;
    if(write){busy=true;btn.disabled=true}
    try{
      const result=await (write?api('wishes',{id,wanted:!wanted}):api((customerView?'wishes/':'studio/wishes/')+id));
      if(version!==ticket||!box.isConnected)return;
      wanted=result.wanted;
      count.innerHTML='<b>'+Number(result.count)+'</b> 人'+(customerView?'期待下次出摊':'希望你再来');
      if(btn){
        btn.innerHTML=icon('heart')+(wanted?'已期待 · 撤回':'希望你再来');
        btn.setAttribute('aria-pressed',String(wanted));btn.disabled=false;
      }
    }catch(e){
      if(version!==ticket)return;
      if(write)notify(e.message);
      else count.textContent='暂时无法获取期待人数';
    }finally{if(write){busy=false;btn.disabled=false}}
  }
  if(btn)btn.onclick=()=>sync(true);
  if(refresh)refresh.onclick=()=>sync();
  refreshWishes=()=>sync();
  refreshWishes();
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshWishes()});
setInterval(()=>{if(!document.hidden)refreshWishes()},15000);
function quickTopics(s){
  const topics=(s.topics||[]).slice().sort((a,b)=>Number(b.key==='delivery')-Number(a.key==='delivery'));
  const prompts=topics.slice(0,2).map(t=>[t.label,t.prompt]);
  if(!prompts.length)prompts.push(['有哪些商品？','有哪些商品？']);
  if(prompts.length<2)prompts.push(['几点出摊？','几点出摊？']);
  return prompts.map(([label,question])=>`<button class="quick" data-ask="${esc(question)}">${esc(label)}</button>`).join('');
}
function actionRow(s) {
  return `<div class="row sample-footer">
    <div class="sample-names">${s.products.map(p=>esc(p.name)).join(' · ')}</div>
    <div class="row">
      <a href="${address(s.id)}" target="_blank" rel="noopener" class="text-btn">逛逛小店${icon('external')}</a>
      <button class="btn primary" data-action="load" data-id="${s.id}">使用样例</button>
    </div>
  </div>`;
}
function page(isMarket=false) {
  $('#studio').hidden=isMarket; $('#market').hidden=!isMarket;
  $$('nav button').forEach(btn=>btn.setAttribute('aria-current',btn.dataset.action===(isMarket?'market':'edit')?'page':'false'));
  if(isMarket)$('#cards').innerHTML=samples.map(s=>`<article class="panel">${banner(s)}${actionRow(s)}</article>`).join('');
  window.scrollTo(0,0);
}
async function shops(){
  if(customerView)return;
  show('我的店铺','<p class="sub">正在读取店铺链接…</p>','shop-links');
  try{
    const {links}=await api('studio/links');
    if(!modal.open||!modal.classList.contains('shop-links'))return;
    const list=links.map(s=>`<a class="shop-link" href="/seller?edit=${s.id}" target="_blank" rel="noopener">
      <div><b>${esc(s.name)}</b>${s.id===shop.id?' <small>当前</small>':''}
        <p>${s.id.startsWith('sample-')?'样例 '+s.id.slice(7):'链接尾号 '+esc(s.id.slice(-6))} · ${s.products} 件商品 · ${s.topics} 项画像</p>
      </div>
      <span class="${s.open?'':'closed'}">${s.open?'已开放':'已关闭'}${icon('external')}</span></a>`).join('');
    body.innerHTML=`<p class="sub">每个分享链接独立管理。点开对应店铺，在新页面切换顾客访问或处理订单。</p><div class="links-list">${list}</div>`;
  }catch(e){if(modal.classList.contains('shop-links'))body.textContent=e.message}
}
function update() {
  fields.forEach(t=>{
    t.closest('label').querySelector('small').textContent=t.value.length+' / '+t.maxLength;
    t.style.height='auto';
    t.style.height=Math.min(t.scrollHeight+2,156)+'px';
  });
  dirty=!same(lines(),shop.lines);
  $('#sync').textContent=dirty?'待重新生成':shop.id.startsWith('sample-')?'虚构样例':shop.engine==='api'?'Qwen4 Max':'本机已生成';
  $('#sync').title=sourceLabel(shop);
  $('#mode').disabled=busy;
  $('#sync').classList.toggle('dirty',dirty);
  for(const el of $$('[data-action="open"],[data-action="share"],[data-action="check"],[data-action="coverDialog"],[data-action="editVariants"],#store [data-order="manage"]'))el.disabled=dirty||busy;
  access.paint(busy);
  for(const el of $$('#studio [data-action="open"],#studio [data-action="share"]'))el.disabled=dirty||busy||!shop.open;
  $('#preview').classList.toggle('stale',dirty);
  interview.button(shop,lines(),busy);
  $('.generate').disabled=busy;
  $('.generate').innerHTML=icon('spark')+(busy?(buildAPI?'Qwen4 Max 正在生成…':'正在生成…'):'生成店铺页');
}
function load(s,keepDraft=false) {
  if(!keepDraft)interview.reset();
  resetSketches();
  shop=s; fields.forEach((el,i)=>el.value=s.lines[i]);
  $('#error').hidden=true;
  renderStore(shop,$('#store'));
  update();
  scheduleArtwork();
}
function choose(id) {
  selected=samples.find(s=>s.id===id);
  if((dirty&&lines().some(Boolean))||interview.changed()){
    show('使用「'+selected.name+'」样例？',`<p>当前未生成的改动和问卷草稿将被替换。</p><div class="actions"><button class="btn" data-action="close">保留改动</button><button class="btn primary" data-action="replace">替换内容</button></div>`);
    return;
  }
  replace();
}
function replace() {
  modal.close(); page(); load(selected);history.replaceState(null,'','/');
  notify('已载入「'+shop.name+'」');
}
$('#builder')?.addEventListener('input',e=>{
  $('#error').hidden=true;update();
  if(e.target===fields[1]){
    resetSketches();
    if(!e.isComposing)previewItems();
  }
  if(!dirty)scheduleArtwork();
});
fields[1]?.addEventListener('compositionend',previewItems);
const interview=customerView?null:makeInterview({api,show,esc,icon,modal,body,publish:generate,refresh:update});

function validLines(){
  const index=lines().findIndex(v=>!v);
  if(index<0)return true;
  fields[index].focus();fail('第 '+(index+1)+' 句还没有填写。');return false;
}
async function startInterview(verify=false){
  if(busy||!validLines())return;
  $('#error').hidden=true;
  try{await interview.open(shop,lines(),verify)}
  catch(err){fail(err.message)}
}
$('#builder')?.addEventListener('submit',e=>{
  e.preventDefault();
  generate().catch(err=>fail(err.message));
});
async function generate(confirmed){
  if(busy||!validLines())return;
  const draft=lines();
  const sameStore=draft[0]===shop.lines[0];
  if(!confirmed&&(interview.changed(draft)||(sameStore&&dirty&&shop.topics?.length))){
    return startInterview(true);
  }
  busy=true;update();
  try{
    const coverData=sameStore?{cover:shop.cover,focus:shop.focus}:{};
    const profile=confirmed??(sameStore?shop.profile:{});
    const result=await api('shops',{lines:draft,profile,source:shop.id,...modeData(buildAPI),...coverData});
    if(!same(draft,lines()))return;
    load(result);
    history.replaceState(null,'','/?edit='+result.id);
    notify(result.topics?.length?
      '店铺已生成，助手可回答 '+result.topics.length+' 项画像问题':'店铺已生成，请核对商品与价格');
    if(matchMedia('(max-width: 960px)').matches){
      $('#preview').focus({preventScroll:true});
      $('#preview').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    }
  }catch(err){
    if(err.field&&confirmed)throw err;
    fail(err.message);
  }finally{busy=false;update();scheduleArtwork()}
}
function fail(msg){
  $('#error').textContent=msg;$('#error').hidden=false;
}
function guide(){
  if(customerView)return show('逛店指南',`
    <div class="guide">
      <h3>看商品，问助手</h3><p>点开商品可以查看标价。也可以请小店助手推荐搭配或介绍取货方式。</p>
      <h3>预订与取货</h3><p>选择商品和取货时间，核对后提交。摊主接单后，请在预约当天的营业时间到摊取货。“我的预订”里可以查看进度和取消。</p>
      <h3>期待下次出摊</h3><p>点“希望你再来”告诉摊主，同一浏览器只计一次，也可以撤回。</p>
      <p class="hint">模拟预订，不扣款。请只使用虚构信息，勿填写真实联系方式。问答模式可在页面顶部查看。</p>
    </div>`);
  show('使用指南',`
  <div class="guide">
    <h3>01　用三句话介绍小店</h3>
    <p>第一句写“我是小满，我的店叫半日咖啡，卖咖啡和面包”。第二句写“冰美式 16 元/杯，黄油可颂 12 元/个”。第三句写“我在市集 07 号摊，周末 10:00–18:00 出摊”。</p>
    <h3>02　生成并核对商品</h3>
    <p>支持 1 至 8 件商品，逗号分隔。没有报价只写品名。“各种高达模型”会先拆成模型1、模型2两张占位卡，点“填写款式”可修改。点击“生成店铺页”，再点“核对信息”。修改后请重新生成。信息来自原文，插画为 AI 生成示意图。</p>
    ${productModel?'<p>开启“实时配图”后，第二句停顿时用 qwen-image-3.0-pro 为缺图的虚构商品逐件配图，每张可能消耗比赛额度。点开“新图待确认”的商品核对后应用。改价、调序复用已生成的图。</p>':localArt?'<p>当前为离线演示，点击商品可手动在本机绘图。Qwen 实时配图需启动时输入授权。</p>':''}
    <p>点横幅的“换店面图”可以用图片 API 生成一张示意图，确认应用后顾客页会同步更新。仅适用于虚构场景，单独消耗图片额度。</p>
    <h3>03　深度了解（选填）</h3>
    <p>填完三句话，在生成按钮旁选“深度了解”。10 道问题可以逐题回答或跳过，也可以点数字跳题。“查看全部”核对后再确认生成。店铺画像会给顾客看，不填隐私、报价或功效。关闭后在当前页面可继续，刷新会清除未确认的草稿。</p>
    <h3>04　试问小店助手</h3>
    <p>点“问问小店助手”，可以请它推荐搭配、追问“举个例子”或“换一个”。云端版默认由 ${assistantName} 结合本店资料提供建议。具体标价和服务以摊主确认为准。</p>
    <h3>05　预订和接单</h3>
    <p>对助手说“帮我留一份可颂”，或在商品详情点“预订这件商品”。选择取货时间，核对后提交。顾客可在“我的预订”查进度或取消。摊主在工作台点“预订订单”，可设置休息时间、接单、婉拒或确认取货。仅营业时可取货。预订仅作演示，不锁库存、不扣款，${hosted?'预订按账号保存。':'服务重启后清空。'}</p>
    <p>顾客点“希望你再来”，摊主就能看到期待人数。每个浏览器在同一店铺链接只计一次，可随时撤回。</p>
    <h3>06　顾客访问与分享</h3>
    <p>在“店铺预览”上方切换“顾客访问”。关闭后，当前链接及二维码暂停访问，已打开的店铺会自动显示暂停页。重新开放可继续用原链接。休息时间只限制取货，不影响逛店。</p>
    <p>${hosted?'二维码和链接仅供本商户授权顾客访问。店铺保留最多 200 个版本，满额后停止新建。':'二维码和链接仅限本机访问，手机扫码无法访问这台电脑。自建店铺保存在服务内存中，只保留最近 200 份，重启失效。'}请使用虚构资料，不填写真实隐私。</p>
    <p class="hint">${hosted?'当前仅开放离线规则，试用资料按商户保存。':cloud?'默认按原文建店。确认资料为虚构后，可在右上角开启云端问答。请只使用虚构资料和问题。':'可直接建店、预订。云端问答请先配置授权。'}</p>
  </div>`);
}
function share() {
  if(!customerView&&!shop.open)return notify('请先开放顾客访问。');
  const link=location.origin+address(shop.id);
  show('扫码分享',`
    <div class="share">
      <img width="210" height="210" alt="指向本机店铺页的二维码" src="/api/qr/${shop.id}">
      <h3>${esc(shop.name)}</h3>
      <a class="text-btn" download="街角开店-本机预览.png" href="/api/qr/${shop.id}">${icon('download')}下载二维码</a>
      <p class="hint">${hosted?'仅限本商户受邀顾客登录后访问，请使用本次试用的受信任网络。':'仅当前电脑可打开。手机扫码后无法连接这台电脑，请在本机复制链接或直接打开。'+(shop.id.startsWith('sample-')?'':'自建链接在服务重启或被新快照替换后失效。')}</p>
      <div class="copy-line"><input aria-label="本机链接" readonly value="${esc(link)}"><button class="text-btn" data-action="copy">${icon('copy')}复制</button></div>
      <a href="${address(shop.id)}" class="btn primary" target="_blank" rel="noopener">${icon('external')}${hosted?'打开受邀店铺页':'打开本机店铺页'}</a>
    </div>`,'share-modal');
}
function check(){
  const rows=['店名和介绍','商品和价格','出摊安排'];
  show('核对信息',`<p class="sub">对照原文查看生成结果。需要修改时，请返回工作台编辑三句话。</p>
    ${shop.lines.map((v,i)=>`<div class="check-block"><h3>${rows[i]}</h3><p>${esc(v)}</p>
      ${[esc([shop.name,shop.owner,shop.intro].filter(Boolean).join(' · ')),
        shop.products.map(p=>`<div class="row"><b>${esc(p.name)}${p.placeholder?'（占位）':''}</b><span class="price">${price(p)}</span></div>`).join(''),
        esc((shop.place||'地点待确认')+' · '+(shop.hours||'时间待确认'))][i]}</div>`).join('')}
    ${shop.topics?.length?`<div class="check-block"><h3>店铺画像</h3>${shop.topics.map(t=>`<p><b>${esc(t.label)}</b>　${esc(shop.profile[t.key])}</p>`).join('')}</div>`:''}
    <p class="sub">${esc(sourceLabel(shop))}</p>
    <div class="actions"><button class="btn" data-action="correct">返回修改</button><button class="btn primary" data-action="share">核对完毕，分享</button></div>`);
}
function chatLog(){
  if(!chats.has(shop.id))chats.set(shop.id,[]);
  return chats.get(shop.id);
}
const orders=makeOrders({api,show,esc,icon,picture,modal,body,current:()=>shop,chat,history:chatLog,customerView});
function messages() {
  const log=$('#messages');
  if(!log)return;
  const greeting='想挑点什么？可以问我怎么选，也可以直接说想预订哪款。';
  const history=chatLog();
  log.innerHTML=`<div class="message">你好！这里是${esc(shop.name)}。${esc(greeting)}</div>`
    +history.map((m,i)=>`<div class="message ${m.user?'user':'reply'}">${esc(m.text)}${m.choices&&i===history.length-1?
      `<div class="clarify">${m.choices.map(v=>`<button class="quick" data-ask="${esc(v)}">${esc(v)}</button>`).join('')}</div>`:''}${orders.chatCard(m,i)}</div>`).join('');
  log.scrollTop=log.scrollHeight;
  const last=history[history.length-1];
  if(!last?.user){
    const facts=shop.topics||[];
    const topic=last?.focus?.topic;
    const follow=topic?(topic==='pick'?'换一个建议':last.focus.round?'再举一个例子':'举个例子'):null;
    const prompts=[...new Set([follow,'帮我推荐一下',facts.find(t=>t.key==='pay')?.prompt,
      facts.find(t=>t.key==='delivery')?.prompt,facts[0]?.prompt,'这个多少钱？','在哪出摊？','可以送货吗？'].filter(Boolean))].slice(0,4);
    const mine=Boolean(last?.orderDraft||last?.orderCode||last?.orders);
    $('.prompts').innerHTML=(customerView?`<button class="quick order-quick" data-order="${mine?'mine':'new'}">${mine?'我的预订':'预订商品'}</button>`:'')
      +prompts.slice(0,customerView?3:4).map(q=>`<button class="quick" data-ask="${esc(q)}">${esc(q)}</button>`).join('');
  }
}
function chat(){
  show('小店助手',`
    <div id="messages" role="log" aria-label="问答记录"></div>
    <p id="chatNotice" role="status"></p>
    <div class="prompts"></div>
    <form id="askForm">
      <input id="question" aria-label="向本店提问" placeholder="问问商品，或说想留哪一款…" maxlength="100" autocomplete="off" required>
      <button aria-label="发送问题" class="icon-btn">${icon('send')}</button>
    </form>`,'chat-modal');
  messages();
  $('#askForm').onsubmit=e=>{e.preventDefault();ask($('#question').value.trim())};
}
async function ask(question) {
  if(!question || chatPending)return;
  if(!modal.open||!$('#messages'))chat();
  chatPending=true;
  const form=$('#askForm');
  form.querySelector('button').disabled=true;
  $('#chatNotice').textContent='';
  form.querySelector('input').placeholder=chatAPI?'正在想怎么回答…':'正在查询…';
  const id=shop.id, log=chatLog();
  const previous=log[log.length-1]?.choices?log[log.length-2]?.text:undefined;
  const focus=log[log.length-1]?.focus;
  $('#question').value=''; log.push({text:question,user:true});messages();
  try{
    const result=await api(!customerView&&!shop.open?'studio/ask':'ask',{id,question,previous,focus,...modeData(chatAPI),readShop:chatAPI});
    if(!customerView&&(result.orderDraft||result.orders)){
      log.push({text:'顾客可在店铺页提交或查看自己的预订。你可以在后台的“预订订单”中处理订单。'});
    }else log.push(result);
  }
  catch(err){log.push({text:err.message}); if(shop.id===id)form.querySelector('input').value=question}
  finally{
    chatPending=false; form.querySelector('button').disabled=false;
    form.querySelector('input').placeholder='问问商品，或说想留哪一款…';
    if(shop.id===id)messages()
  }
}
const imageDrafts=new Map();
let imagePending=false, imageConfigured=false;
const sceneText={
  model:'江畔的拼装模型摊，陈列原创复古机器人模型，远处有芦苇、江面和大桥',
  coffee:'阳光下的街边咖啡车，遮阳篷、咖啡杯和枝叶繁茂的行道树',
  flower:'河边的鲜花摊，花桶里插着向日葵和各色鲜花',
  clay:'古朴的陶器小铺，木架上陈列着陶碗、花瓶和茶杯',
  bread:'街角的面包摊，藤篮装着可颂和吐司，树影洒在遮阳篷上',
  paper:'江边的手账文具摊，桌上有本子、胶带和风景明信片',
  market:'老街市集上的小摊，彩色条纹遮阳篷、木质柜台和远处的街景'
};
function coverDialog(){
  const draft=imageDrafts.get(shop.id)||{subject:sceneText[shop.theme],format:'b64_json',style:shop.theme==='model'?'blue':'print',focus:shop.focus??50};
  imageDrafts.set(shop.id,draft);
  const candidate=draft.cover||shop.cover;
  show('更换店面图',`
    <div id="coverSample">${banner({...shop,cover:candidate,focus:draft.focus})}</div>
    <p class="row caption"><span>${draft.cover?'新图预览 · 尚未应用':shop.cover?'当前店面图 · AI 生成':'当前店面图 · 本机插画'}</span>
    ${candidate?`<a href="/api/images/${candidate}" download="AI生成-店面图" class="text-btn">${icon('download')}下载原图</a>`:''}</p>
    ${candidate?`<label class="slider">上下取景<input type="range" min="0" max="100" value="${draft.focus}" id="crop"></label>`:''}
    <label class="cover-label">画面描述<textarea id="subject" maxlength="100" rows="2" ${draft.pending?'disabled':''}>${esc(draft.subject)}</textarea></label>
    <div class="styles">${[['print','复古印刷'],['blue','蓝色丝印'],['watercolor','清新水彩']].map(([v,title])=>`<button data-style="${v}" aria-pressed="${draft.style===v}" ${draft.pending?'disabled':''}>${title}</button>`).join('')}</div>
    <label class="image-format">图片返回方式
      <select id="imageFormat" ${draft.pending?'disabled':''}>
        <option value="b64_json" ${draft.format==='b64_json'?'selected':''}>直接返回图片</option>
        <option value="url" ${draft.format==='url'?'selected':''}>临时链接下载</option>
      </select>
    </label>
    <p class="sub">${imageConfigured?'仅发送画面描述和所选风格。请使用虚构场景，每次消耗 1 张比赛图片额度。':'本机未启用图片服务，请重新启动并输入图片授权。'}</p>
    <p class="image-note" role="status">${draft.pending?'正在生成，可能需要几分钟。可关闭弹窗，请勿刷新页面。':esc(draft.error||'')}</p>
    <div class="actions">
      ${shop.cover&&!draft.pending?'<button class="text-btn restore" data-action="restore">恢复插画</button>':''}
      <button class="btn ${candidate?'':'primary'}" data-action="draw" ${!imageConfigured||imagePending?'disabled':''}>${icon('spark')}${draft.pending?'生成中…':draft.cover?'再生成 1 张':'生成 1 张'}</button>
      ${candidate?`<button class="btn primary" data-action="applyCover" ${draft.pending?'disabled':''}>应用到店铺</button>`:''}
    </div>
    <small class="provider">SAIG 图片 API · qwen-image-3.0-pro</small>`,'cover-modal');
  $('#imageFormat').onchange=e=>draft.format=e.target.value;
  $('#subject').oninput=e=>draft.subject=e.target.value;
  if(candidate)$('#crop').oninput=e=>{
    draft.focus=Number(e.target.value);
    $('#coverSample .cover-photo').style.objectPosition='center '+draft.focus+'%';
  };
  body.querySelectorAll('[data-style]').forEach(b=>b.onclick=()=>{
    draft.style=b.dataset.style;
    body.querySelectorAll('[data-style]').forEach(el=>el.setAttribute('aria-pressed',el===b));
  });
}
async function draw(){
  if(imagePending||!imageConfigured)return;
  const id=shop.id,draft=imageDrafts.get(id);
  if(!draft.subject.trim()){ $('#subject').focus();return }
  imagePending=draft.pending=true;draft.error='';coverDialog();
  try {
    const response=await api('cover',{id,subject:draft.subject,style:draft.style,format:draft.format,count:1,fictional:true});
    const probe=new Image();
    probe.src='/api/images/'+response.cover;
    await probe.decode();
    draft.cover=response.cover;draft.focus=50;
  } catch(e){
    draft.error=e.name==='EncodingError'?'图片无法显示，原图未变。':e.message;
  } finally{
    imagePending=draft.pending=false;
    if(modal.open && $('#coverSample'))coverDialog();
    else if(shop.id===id)notify(draft.error||'店面图已生成，点“换店面图”查看');
  }
}
async function applyImage(reset=false){
  const id=shop.id, draft=imageDrafts.get(id);
  const cover=reset?null:(draft.cover||shop.cover);
  try{
    const result=await api('cover/apply',{id,cover,focus:draft.focus});
    if(shop.id!==id||dirty||!modal.open||!$('#coverSample'))return;
    modal.close();imageDrafts.delete(id);
    load(result,true);history.replaceState(null,'','/?edit='+result.id);
    notify(reset?'已恢复本机插画':'已换图，请使用新的分享码');
  } catch(e){if($('.image-note'))$('.image-note').textContent=e.message}
}
function editVariants(){
  const rows=shop.products.map((p,i)=>`<div class="variant-row"><input maxlength="24" aria-label="款式${i+1}名称" value="${esc(p.name)}">
    <input aria-label="款式${i+1}价格" placeholder="价格可空" inputmode="decimal" maxlength="9"><span>元</span></div>`).join('');
  show('填写款式',`<p class="sub">“${esc(shop.category)}”目前只有品类。请核实款式，可直接修改名称，暂时不定价就留空。</p>
    ${rows}<p class="sub">不需要的款式可清空名称。更多款式可以在第二句话里用逗号分开。</p>
    <p class="image-note" role="alert"></p>
    <div class="actions"><button class="btn" data-action="close">取消</button>
    <button class="btn primary" data-action="saveVariants">${buildAPI?'确认并用 API 生成':'确认并生成'}</button></div>`);
}
function saveVariants(){
  const entries=[];
  for(const row of $$('.variant-row')){
    const [name,amount]=[...row.querySelectorAll('input')].map(el=>el.value.trim());
    if(!name&&!amount)continue;
    if(!name||/[，,、；;。]/.test(name)||(amount&&!/^\d{1,6}(?:\.\d{1,2})?$/.test(amount))){
      $('.image-note').textContent='每行填写一件商品，价格最多两位小数，也可留空。';return;
    }
    entries.push(name+(amount?' '+amount+'元':''));
  }
  if(!entries.length){$('.image-note').textContent='请至少填写一款。';return}
  fields[1].value=entries.join('，');
  modal.close();update();$('#builder').requestSubmit();
}

let localArt=false, liveArt=false, productModel='', drawingKey='', remaining=0;
const readyNames=new Set();
const canDraw=()=>Boolean(productModel||localArt);
const drawingOptions=()=>productModel?{mode:'api',fictional:true,count:1}:{mode:'local'};
function reserveImage(){
  if(!remaining)return false;
  remaining--;
  paintArtwork();
  return true;
}
function configureArt(){
  if(!productModel)return;
  if(remaining){
    remaining=0;
    if(dirty)previewItems();
    paintArtwork();scheduleArtwork();
    notify(drawingKey?'当前图片完成后暂停':'已暂停实时配图');
    return;
  }
  show('开启实时配图？',`
    <p>输入商品后停顿约 1 秒，Qwen 会依次为缺少插画的商品配图。每张可能消耗 1 次图片额度。</p>
    <p class="sub">仅发送虚构商品名和固定的插画要求。改价和调序可复用已有图片，核对后再展示给顾客。</p>
    <div class="actions"><button class="btn" data-action="oneArt">仅生成 1 张</button>
      <button class="btn primary" data-action="sessionArt">本页持续配图</button></div>
    <small class="provider">SAIG 图片 API · qwen-image-3.0-pro</small>`);
}
function enableArt(limit){
  modal.close();
  remaining=limit;
  if(dirty)previewItems();
  paintArtwork();scheduleArtwork();
}
const productDrafts=new Map();
const attempted=new Set(), artErrors=new Map();
let sketches=null, sketchTimer, drawingTimer;
const keyFor=i=>shop.id+':'+i;
function paintArtwork(){
  const toggle=$('#store .auto-art');
  if(!toggle)return;
  toggle.setAttribute('aria-checked',String(remaining>0));
  $$('#store .products .product').forEach((card,index)=>{
    const key=keyFor(index), draft=productDrafts.get(key);
    const tag=draft?.draft||'';
    if((card.dataset.draft||'')!==tag){
      const preview=draft?{...shop,productPictures:{[index]:draft.image}}:shop;
      card.querySelector('.picture').outerHTML=picture(preview,index);
      card.dataset.draft=tag;
    }
    const note=card.querySelector('.art-note');
    note.textContent=drawingKey===key?'Qwen 绘制中…':draft?'新图待确认':artErrors.has(key)?'未完成，点开查看':
      queued(index)?'等待绘制':'';
  });
}
function queued(i){
  return productModel&&(remaining>0||readyNames.has(shop.products[i].name))&&!attempted.has(keyFor(i))&&!shop.productPictures?.[i]&&
    !productDrafts.has(keyFor(i))&&needsDrawing(shop.products[i],shop.theme);
}
function resetSketches(){
  clearTimeout(sketchTimer);
  sketches=null;
  $('#itemSketches')?.remove();
}
function showSketches(){
  const box=$('#itemSketches');
  if(!box||!sketches)return;
  const s=sketches;
  const pending=s.queue.length>0;
  box.innerHTML=`<div class="sketch-strip">${s.products.map((p,i)=>`<div>${picture(s,i)}<span>${esc(p.name)}</span></div>`).join('')}</div>
    <div class="sketch-status"><span role="status">${s.error?esc(s.error):pending?'Qwen 配图中，可先生成店铺页':s.painted?'AI 预览 · 生成店铺后可确认新图':s.hint}</span>
    ${productModel&&s.eligible&&!pending&&!s.painted&&!remaining?'<button type="button" class="text-btn" data-action="autoArt">实时配图</button>':''}</div>`;
}
async function previewItems(){
  resetSketches();
  const items=lines()[1];
  if(!items||items===shop.lines[1])return;
  const box=document.createElement('div');
  box.id='itemSketches';
  fields[1].closest('label').after(box);
  const s=sketches={items,theme:shop.theme,products:[],productPictures:{},queue:[],hint:'商品图预览 · 仅摊主可见'};
  if(liveArt){
    try{
      const result=await api('product-art/preview',{id:shop.id,items});
      if(sketches!==s)return;
      Object.assign(s,result);
    }catch{
      if(sketches===s)box.textContent='商品信息待补全，暂不生成配图。';
      return;
    }
  }else{
    const catalog=[...shop.products,...samples.flatMap(x=>x.products)];
    s.products=sketchNames(items).map(name=>catalog.find(p=>p.name===name)||{name});
  }
  if(sketches!==s||!s.products.length)return;
  const eligible=[];
  s.products.forEach((p,i)=>{
    const old=shop.products.findIndex(x=>x.name===p.name);
    const sameStore=lines()[0]===shop.lines[0];
    const existing=sameStore&&(productDrafts.get(keyFor(old))?.image||shop.productPictures?.[old]);
    if(existing)s.productPictures[i]=existing;
    else if(productModel&&needsDrawing(p,s.theme))eligible.push(i);
  });
  s.eligible=eligible.length;
  if(eligible.length&&remaining)s.hint='输入停顿后由 Qwen 配图';
  showSketches();
  if(liveArt&&eligible.length)sketchTimer=setTimeout(()=>{
    if(s!==sketches)return;
    s.queue=eligible.filter(i=>remaining>0||readyNames.has(s.products[i].name));
    if(remaining===1)s.queue=s.queue.slice(0,1);
    scheduleArtwork(0);
  },850);
}
// One image request at a time. Re-evaluate the current shop and line after every
// request, so rapid edits or switching stores cannot paint an obsolete item.
function scheduleArtwork(delay=160){
  clearTimeout(drawingTimer);
  if(!productModel||customerView)return;
  drawingTimer=setTimeout(async()=>{
    if(drawingKey||busy)return;
    if(!dirty){
      const index=shop.products.findIndex((_,i)=>queued(i));
      if(index>=0)await changeArt('auto',index);
      return;
    }
    const s=sketches;
    if(!s?.queue.length)return;
    const index=s.queue[0],name=s.products[index].name;
    const cacheOnly=readyNames.has(name);
    if(!cacheOnly&&!reserveImage()){s.queue=[];showSketches();return}
    drawingKey='sketch';
    showSketches();
    try{
      const result=await api('product-art/preview',{id:shop.id,items:s.items,index,cacheOnly,...drawingOptions()});
      readyNames.add(name);
      const probe=new Image();
      probe.src=result.image;
      await probe.decode();
      s.productPictures[index]=result.image;
      s.painted=true;
    }catch(e){
      remaining=0;s.queue=[];s.error=e.message;
      if(s!==sketches)notify('配图已暂停，请核对额度后再试');
    }
    finally{
      s.queue.shift();
      drawingKey='';
      paintArtwork();
      if(sketches===s)showSketches();
      scheduleArtwork();
    }
  },delay);
}
function drawingTools(index,draft){
  const pending=drawingKey===shop.id+':'+index;
  return `<div class="local-drawing">
    <p class="sub" role="status">${pending?(productModel?'Qwen 正在配图，可关闭弹窗。':'正在本机绘制，可关闭弹窗。'):draft?'请核对预览，确认后再展示给顾客。':productModel?'仅发送虚构商品名和固定的插画要求。每次生成可能消耗 1 张图片额度。':'本机离线绘图，不占 API 额度。'}</p>
    <div class="drawing-buttons">
      <button class="btn" data-action="drawItem" ${pending?'disabled':''}>${icon('spark')}${pending?'绘制中…':draft?'再画一张':productModel?'Qwen 生成 1 张':'本机生成商品图'}</button>
      ${draft?`<button class="btn primary" data-action="applyItem" ${pending?'disabled':''}>应用商品图</button>`:''}
    </div>
    ${!pending&&draft?'<button class="text-btn" data-action="discardItem">放弃预览</button>':
        !pending&&shop.productPictures?.[index]?'<button class="text-btn" data-action="restoreItem">恢复默认插画</button>':''}
    ${productModel?'<small class="provider">qwen-image-3.0-pro · 每次生成 1 张</small>':''}
    <div role="alert" class="image-note">${esc(artErrors.get(keyFor(index))||'')}</div>
  </div>`;
}
async function changeArt(action,autoIndex){
  const view=$('.detail-view');
  const auto=action==='auto';
  if((!auto&&!view)||customerView||busy||dirty||!canDraw())return;
  const index=auto?autoIndex:Number(view.dataset.product), id=shop.id, key=keyFor(index);
  const visible=()=>modal.open&&shop.id===id&&$('.detail-view')?.dataset.product===String(index);
  const redraw=()=>productDetail(index);
  if(drawingKey===key)return;
  if(action==='discard'){productDrafts.delete(key);artErrors.delete(key);paintArtwork();redraw();return}
  try{
    if(action==='draw'||auto){
      if(drawingKey)throw new Error('正在绘制另一件商品，请稍后再试。');
      const name=shop.products[index].name,cacheOnly=auto&&readyNames.has(name);
      if(auto&&!cacheOnly&&!reserveImage())return;
      attempted.add(key);artErrors.delete(key);
      drawingKey=key;paintArtwork();
      if(visible())redraw();
      try{
        const result=await api('product-art',{id,index,auto,cacheOnly,...drawingOptions()});
        if(auto)readyNames.add(name);
        const probe=new Image();
        probe.src=result.image;
        await probe.decode();
        productDrafts.delete(key);
        productDrafts.set(key,result);
        if(productDrafts.size>12)productDrafts.delete(productDrafts.keys().next().value);
        if(!auto&&!visible()&&shop.id===id)notify(shop.products[index].name+' 的预览已生成，点商品查看');
      }finally{
        drawingKey='';
        paintArtwork();scheduleArtwork();
        if(visible())redraw();
      }
      return;
    }
    const draft=action==='restore'?null:productDrafts.get(key)?.draft;
    if(draft===undefined)return;
    const result=await api('product-art/apply',{id,index,draft});
    attempted.add(key);
    productDrafts.delete(key);
    const sample=samples.find(s=>s.id===id);
    if(sample)sample.productPictures=result.productPictures;
    if(shop.id!==id)return;
    shop.productPictures=result.productPictures;
    renderStore(shop,$('#store'));update();
    artChannel?.postMessage(id);
    if(visible())modal.close();
    notify(draft?'商品图已更新，原链接有效':'已恢复默认插画');
  }catch(e){
    const error=e.name==='EncodingError'?'图片无法显示，原图未变。':e.message;
    if(auto){remaining=0;artErrors.set(key,error);paintArtwork();if(!visible()){notify('实时配图已暂停，请点商品查看原因');return}}
    if(visible()&&$('.local-drawing .image-note'))$('.local-drawing .image-note').textContent=error;
    else notify(error);
  }
}
const artChannel=typeof BroadcastChannel==='function'?new BroadcastChannel('market30-art'):null;
if(customerView&&artChannel)artChannel.onmessage=async({data:id})=>{
  if(id!==shop?.id||$('#customer').hidden)return;
  try{
    const latest=await api('shops/'+id);
    if(id!==shop.id||$('#customer').hidden)return;
    shop.productPictures=latest.productPictures;
    $$('#customerStore .products .product').forEach((card,i)=>card.querySelector('.picture').outerHTML=picture(shop,i));
    const detail=$('.detail-view');
    if(detail)detail.querySelector('.picture').outerHTML=picture(shop,Number(detail.dataset.product));
  }catch{/* Access checks and refresh still work if a tab misses an update. */}
};
function productDetail(i){
    const p=shop.products[i];
    const editable=canDraw()&&!customerView&&!busy&&!dirty&&!p.placeholder;
    const draft=editable&&productDrafts.get(shop.id+':'+i);
    const preview=draft?{...shop,productPictures:{[i]:draft.image}}:shop;
    show(p.name,`<div class="detail-view" data-product="${i}">${picture(preview,i)}<div class="price">${price(p)}</div>
    <p class="sub">${draft?'预览中，顾客页尚未更新':p.placeholder?'占位编号，具体款式待确认':'本店登记的商品'} · AI 插画仅作示意</p>
    ${customerView?'':`<p>摊主原文</p><p class="sub">${esc(shop.lines[1])}</p>`}
    ${editable?drawingTools(i,draft):''}
    ${p.placeholder&&!customerView&&!busy&&!dirty?'<button class="btn" data-action="editVariants">填写款式和价格</button>':''}
    ${!customerView||p.placeholder?'':`<button class="btn primary" data-order="product" data-index="${i}">${icon('clock')}预订这件商品</button>`}
    <button class="btn" data-ask="${esc(p.name)}多少钱？">${icon('chat')}问问这件商品的价格</button></div>`);
}
const actions = {
  autoArt:configureArt, oneArt(){enableArt(1)}, sessionArt(){enableArt(Infinity)},
  product(btn){productDetail(Number(btn.dataset.index))},
  drawItem(){changeArt('draw')},applyItem(){changeArt('apply')},
  discardItem(){changeArt('discard')},restoreItem(){changeArt('restore')},
  interview(){startInterview()},
  portrait(){showPortrait(shop,{show,esc,icon},!customerView&&!busy&&!dirty)},
  coverDialog,draw,applyCover(){applyImage()},restore(){applyImage(true)},editVariants,saveVariants,
  edit(){page();update()},market(){page(true)},shops,guide,share,check,chat,
  open(){window.open(address(shop.id),'_blank','noopener')},
  close(){modal.close()},
  choose(){
    show('换个样例','<p class="sub">选择虚构摊主，载入完整的三句话和店铺预览。</p>'+samples.map(s=>`<button class="sample-row" data-action="load" data-id="${s.id}">
    ${picture(s,0)}<span><b>${esc(s.name)}</b><small>${esc(s.owner+' · '+s.intro)}</small></span>
    ${icon(shop.id===s.id&&!dirty?'check':'right')}</button>`).join(''));
  },
  clear(){
    show('清空三句话？','<p>原预览保留到下次生成，未生成的改动会丢失。</p><div class="actions"><button class="btn" data-action="close">取消</button><button class="btn primary" data-action="empty">确认清空</button></div>');
  },
  empty(){modal.close();interview.reset();resetSketches();fields.forEach(t=>t.value='');$('#error').hidden=true;update();fields[0].focus()},
  correct(){modal.close();fields[0].focus()},
  load(btn){choose(btn.dataset.id)},replace,
  mode:modeDialog, offline(){setMode(false)}, online(){setMode(true)},
  async copy(btn){
    const input=$('.copy-line input');
    try{await navigator.clipboard.writeText(input.value);btn.textContent='已复制'}
    catch{input.focus();input.select();btn.textContent='请手动复制'}
  }
};
document.addEventListener('click',e=>{
  const button=e.target.closest('button');
  if(!button||button.disabled)return;
  if(button.dataset.ask)ask(button.dataset.ask);
  if(button.dataset.action)actions[button.dataset.action]?.(button);
});
async function init(){
  if(customerView){
    shop=await api('shops/'+location.pathname.split('/').pop());
    hosted=!!shop.hosted;cloud=shop.cloud;setMode(false,false);
    document.title=shop.name+' · 街角市集';
    $('#customer').hidden=false;
    renderStore(shop,$('#customerStore'));
    if(new URLSearchParams(location.search).get('chat')==='1')chat();
    else if(new URLSearchParams(location.search).get('orders')==='1')orders.list();
    else if(new URLSearchParams(location.search).get('reserve')==='1')orders.open();
  }else{
    await api('studio',{});
    const data=await api('samples');
    hosted=!!data.hosted;samples=data.shops; cloud=data.cloud;imageConfigured=data.images;localArt=Boolean(data.localArt);liveArt=Boolean(data.liveArt);
    productModel=data.productModel==='qwen-image-3.0-pro'?data.productModel:'';
    setMode(false,false);
    $('#nav').hidden=false;
    page();load(samples[0]);
    const id=new URLSearchParams(location.search).get('edit');
    if(id&&/^[A-Za-z0-9_-]+$/.test(id)){
      try{load(await api('studio/'+id))}
      catch{notify('原店铺已过期，已载入虚构样例')}
    }
    if(new URLSearchParams(location.search).get('interview')==='1')await startInterview();
    else if(id===shop.id&&new URLSearchParams(location.search).get('orders')==='1')orders.list(true);
  }
  $('#loading').hidden=true; $('footer').hidden=false;
}
init().catch(err=>{
  if(err.closed&&customerView)return;
  if(err.sellerOnly){
    $('.top-end').hidden=true;
    $('#loading').innerHTML='<div class="seller-lock">'+icon('shield')+'<h2>重新进入摊主后台</h2><p>'+esc(err.message)+'</p><a class="btn primary" href="/seller'+esc(location.search)+'">打开摊主后台</a></div>';
    return;
  }
  $('#loading').innerHTML=esc(err.message)+'<p><a href="'+(customerView?esc(location.pathname):'/')+'">'+(customerView?'重新打开店铺':'返回摊主后台')+'</a></p>';
});
