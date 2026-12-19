import {capture, loadClip} from './recorder.js';
import {renderCatalog, question, stagedText, addedText, supplements} from '/00/catalog.js';

const $ = id => document.getElementById(id);
const $$ = selector => [...document.querySelectorAll(selector)];
const demoDay = '2026-12-18';
const yuan = cents => `${Math.floor(Math.abs(cents)/100)}.${String(Math.abs(cents)%100).padStart(2,'0')}`;
const cash = cents => `${cents < 0 ? '−' : ''}¥${yuan(cents)}`;
const format = r => `${r.product} ${r.quantity}${r.unit} × ${cash(r.unit_cents)}`;
const signed = r => (r.direction === 'income' ? '+' : '−') + cash(r.total_cents);
const desc = r => `${format(r)} · ${signed(r)}`;
const rangeLabel = r => r.day || `${r.start.slice(5)} 至 ${r.end.slice(5)}`;
const addDay = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
const today = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const hosted = () => !!state.config?.hosted;
const getSession = () => hosted() ? '' : sessionStorage.getItem('saig18-session') || '';
const isDemo = () => state.user?.demo;
const state = {
  user:null, config:null, view:'home', day:demoDay, weather:'sunny', data:null,
  edit:null, pending:null, sessionVersion:0, request:0, draft:0, busy:false,
  scenario:{}, page:0, matches:[],
  results:{text:[], synthetic:[], microphone:[]}, recording:null, running:false
};

let expiryTimer;
function renewScreenLock() {
  clearTimeout(expiryTimer);
  if (state.user && !isDemo()) {
    expiryTimer = setTimeout(() => {
      lock();
      if(!hosted())say('account-error','专属账本已锁定，请重新登录。');
    }, 30*60*1000);
  }
}
async function api(route, payload={}) {
  const version = state.sessionVersion;
  if(hosted()&&state.data&&['preview','catalog','remove','reconcile'].includes(route)){
    payload={...payload,epoch:state.data.epoch};
  }
  const response = await fetch('/api/'+route, {
    method:'POST', headers:{'Content-Type':'application/json',...hosted()?{}:{'X-Ledger-Session':getSession()}},
    body:JSON.stringify(payload), cache:'no-store'
  });
  if (hosted() && [401,403].includes(response.status)) {
    lock();
    throw Error('请重新进入共享账本。');
  }
  const result = await response.json();
  if (version !== state.sessionVersion) throw Error('账本已切换。');
  if (response.status === 401) {
    lock();
    say('account-error',result.error,true);
  }
  if (!response.ok) throw Error(result.error || '操作未完成，请重试。');
  renewScreenLock();
  return result;
}
function say(id,text='',error=false) {
  $(id).textContent = text;
  $(id).classList.toggle('error',error);
}
function visible(id,show) { $(id).hidden = !show; }
function focusItem(id) { $(id).scrollIntoView({block:'nearest',behavior:'instant'}); }
function clearPending() {
  state.draft++;
  state.pending = null;
  state.duplicateNote='';
  say('duplicate-note');
  state.review = null;
  visible('unknown',false);
  for(const id of ['chosen','unknown-title','unknown-desc','unknown-error','needed'])$(id).replaceChildren();
  visible('preview-box',false);
  visible('clarify',false);
  $('pending').replaceChildren();
  say('feedback');
  say('model-source');
}
function clearInput() {
  clearPending();
  state.edit = null;
  visible('editing',false);
  $('text').value = '';
  say('voice-tip');
}
function fill(text) {
  clearPending();
  say('voice-tip');
  $('text').value = text;
  $('text').focus();
}
function showAccount() {
  if (!$('accounts').open) $('accounts').showModal();
  visible('logout',!!state.user);
  visible('reset-box',!!isDemo());
  $('accounts').querySelector('.close').hidden = !state.user;
}
function sessionReset() {
  clearTimeout(expiryTimer);
  state.sessionVersion++;
  if (state.recording) state.recording.stop(true);
  state.recording = null;
  state.running = false;
  state.busy = false;
  state.results = {text:[], synthetic:[], microphone:[]};
  state.data = null;
  state.user = null;
  state.weather = 'sunny';
  state.scenario={};
  state.page=0;
  state.matches=[];
  for(const id of ['search','side','status'])$(id).value='';
  $('engine').value=hosted()?'rules':'model';
  selectEngine();
  clearAnalyses();
  setCalculating(false);
  $('dish').value = 'bowls';
  $('filter').value = 'month';
  $('result-mode').value = 'text';
  $('consent').checked = false;
  $('cloud-run').disabled = true;
  $('cloud').open = false;
  $('personal').reset();
  if($('catalog-editor').open)$('catalog-editor').close();
  $('new-product').reset();
  for(const id of ['menu-rows','stock-rows','stock-day','catalog-status','new-error'])$(id).replaceChildren();
  $('record-count').textContent='';
  $('day').value='';
  $('entry-day').textContent='';
  $('pending-count').textContent='';
  $('passed').textContent='待验证';
  $('synthetic-result').textContent='待验证';
  $('live-result').textContent='未试读';
  $('file').value = '';
  for (const id of ['revision','sync-note','selected','report-total','report-sheet','check-note',
    'stats','periods','trend','rows','checks','bars','reason','grams','portions',
    'title','intro','record-count','coverage','cloud-result','account-error','test-tip','fatal']) $(id).replaceChildren();
  $('account-name').textContent = '我的账本';
  clearInput();
  visible('workspace',false);
  if(!hosted())sessionStorage.removeItem('saig18-session');
}
function lock() {
  sessionReset();
  if(hosted())return say('fatal','共享账本已锁定。请刷新页面并重新验证身份。',true);
  sessionStorage.setItem('saig18-locked','yes');
  showAccount();
}
function scope() {
  let id = localStorage.getItem('saig18-demo');
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
    localStorage.setItem('saig18-demo',id);
  }
  return id;
}
async function enter(user) {
  const token = user.token || getSession();
  sessionReset();
  if(!hosted()){
    sessionStorage.setItem('saig18-session',token);
    sessionStorage.removeItem('saig18-locked');
  }
  state.user = user;
  state.day = hosted() ? state.config.today : isDemo() ? demoDay : today();
  $('account-name').textContent = isDemo() ? `店主 ${user.account} · 模拟` : user.account;
  $('mode').textContent = isDemo() ? '模拟账本' : '本机专属';
  $('privacy').textContent = state.config.temporary
    ? '临时演示 · 仅用虚构流水 · 停止演示服务后所有账本清空'
    : (isDemo() ? '虚构流水 · 本机保存 · 真实记账请切换至专属账本' : '专属账本 · 仅本机保存 · 30 分钟无操作后会话失效');
  visible('cloud',isDemo());
  if(hosted()){
    say('mode','共享账本');
    say('privacy','本店员工共享 · 写入会记录操作账号 · 不提供录音和云端推理');
  }
  $('accounts').close();
  updateVoice();
  await refresh();
  if (state.user) {
    visible('workspace',true);
    tab(location.pathname.startsWith('/00')?'catalog':'home');
  }
}
async function login(payload) {
  try { await enter(await api('login',payload)); }
  catch(err) { showAccount(); say('account-error',err.message,true); }
}
function tab(name) {
  if (!state.user || (hosted() && name==='tests')) return;
  if (state.view!==name)state.page=0;
  if (state.recording && state.view !== name) stopCapture(true);
  state.view = name;
  const path=name==='catalog'?'/00':'/';
  if(location.pathname!==path)history.pushState(null,'',path);
  for(const id of ['home','reports','tests','catalog']) visible(id,id===name);
  visible('ledger',name==='home'||name==='reports');
  visible('dates',name==='home'||name==='reports');
  if(name!=='catalog')say('catalog-status');
  visible('more',name==='home');
  visible('filter',name==='reports');
  visible('report-tools',name==='reports');
  $$('[data-tab]').forEach(btn=>{
    btn.classList.toggle('active',btn.dataset.tab===name);
    btn.setAttribute('aria-pressed',String(btn.dataset.tab===name));
  });
  const title = hosted()?'营业记账':isDemo() ? (state.user.account==='A'?'陶仙居鱼籽炸酱面':'店主 B 的练习店') : state.user.account;
  $('title').textContent = {home:title,catalog:'菜单与备货单',reports:'账本报表',tests:'十句试读'}[name];
  $('intro').textContent = {home: isDemo()?'虚构面馆 · 说出今天的销售和进货。':'音频只在本机转写。请核对数量和金额后入账。',
    catalog:'出售记入菜单，进货记入备货单。售价和进价分开保存。',
    reports:'按营业日汇总，周报从周一算起。收支差为销售收入减进货支出。',
    tests:'仅在本机测试，试读与日常记账互相独立。'}[name];
  if(hosted()&&name==='home')say('intro','按营业日记录销售和进货。提交后，本店其他员工刷新即可查看。');
  if (state.data) render();
  if (name==='tests') renderChecks();
  window.scrollTo(0,0);
}
async function refresh() {
  clearAnalyses();
  const seq=++state.request, version=state.sessionVersion;
  const data=await api('dashboard',{day:state.day,weather:state.weather,scenario:state.scenario});
  if (seq!==state.request || version!==state.sessionVersion) return;
  const restarted=hosted()&&state.data&&state.data.epoch!==data.epoch;
  if(restarted){
    clearPending();
    state.edit=null;
    visible('editing',false);
    if($('catalog-editor').open)$('catalog-editor').close();
  }
  state.data = data;
  state.scenario={};
  for(const [field,key] of [['bowls','noodles'],['cups','prep']]){
    if(data.summary[key].scenario)state.scenario[field]=data.summary[key].scenario;
  }
  say('revision',`${hosted()?state.user.account+' · ':''}账本版本 ${data.revision}`);
  say('sync-note',restarted?'账本服务已重新启动，请再次确认当前流水。原有更正请重新选择流水。':'',!!restarted);
  $('day').value=state.day;
  render();
}
async function changeDay(day) {
  if (!day || day < '2000-01-01' || day > '2100-12-31') {
    $('day').value = state.day;
    alert('营业日需在 2000 至 2100 年内。');
    return;
  }
  clearPending();
  state.scenario={};
  state.page=0;
  state.day=day;
  try{await refresh();}
  catch(err){
    if(state.data&&state.day===day){
      state.day=state.data.summary.day.day;
      $('day').value=state.day;
    }
    throw err;
  }
}
function render() {
  const {day,week,month}=state.data.summary;
  $('entry-day').textContent = `${day.day.slice(5)} · 核对后保存${state.edit?'更正':''}`;
  const metrics = [
    ['当日收入',day.income,day.income?`面 ${day.bowls||'—'} 碗 · 豆浆 ${day.cups||'—'} 杯`:'暂无销售记录'],
    ['当日支出',day.expense,day.expense?'原料进货':'暂无进货记录'],
    ['当日收支差',day.net,`合计 ${day.count} 笔流水`],
    ['本周收支差',week.net,rangeLabel(week)]
  ];
  $('stats').innerHTML=metrics.map(([label,value,note])=>
    `<div class="stat"><span>${label}</span><strong>${cash(value)}</strong><small>${note}</small></div>`).join('');
  renderPrep();
  if(state.view==='catalog')renderCatalog(state.data,cash);
  if (state.view==='reports') {
    $('periods').innerHTML = [['day','日报',day],['week','周报',week],['month','近 30 天',month]].map(([key,title,r])=>
      `<button data-period="${key}" aria-pressed="${$('filter').value===key}" class="${$('filter').value===key?'active':''}">
        <div class="row"><b>${title} · ${r.count} 笔</b><span class="hint">${rangeLabel(r)}</span></div>
        <div class="balance"><span>收支差</span><strong>${cash(r.net)}</strong></div>
        <div class="detail"><span>收入</span> ${cash(r.income)}</div>
        <div class="detail"><span>支出</span> ${cash(r.expense)}</div>
        <div class="detail">炸酱面 ${r.bowls||'—'} 碗 · 豆浆 ${r.cups||'—'} 杯</div></button>`).join('');
    const days = state.data.summary.days;
    const max = Math.max(1,...days.flatMap(d=>[d.income,d.expense]));
    $('trend').replaceChildren(...days.map(d=>{
      const b=document.createElement('button');
      b.dataset.day=d.day;
      b.title=`${d.day} · 收入 ${cash(d.income)} · 支出 ${cash(d.expense)}`;
      b.setAttribute('aria-label',b.title);
      for (const value of [d.income,d.expense]) {
        const bar=document.createElement('i');
        bar.style.height=`${value/max*96}%`;
        b.append(bar);
      }
      return b;
    }));
    $('from').textContent=month.start.slice(5);
    $('to').textContent=month.end.slice(5);
  }
  renderRows();
}
function renderPrep() {
  if(!state.data) return;
  const {recent,prep,noodles,tomorrow}=state.data.summary;
  const field=$('dish').value, beans=field==='cups', r=beans?prep:noodles;
  const unit=beans?'杯':'碗';
  $('calc-prep').disabled=!r.covered || state.calculating;
  for(const b of $$('[data-weather]')) {
    b.classList.toggle('active',b.dataset.weather===state.weather);
    b.setAttribute('aria-pressed',String(b.dataset.weather===state.weather));
  }
  $('tomorrow').textContent=tomorrow.slice(5)+' · 模拟天气';
  $('ingredient').textContent=beans?'建议备干黄豆':'建议备鲜面条';
  $('beans').toggleAttribute('hidden',!beans);
  $('noodles').toggleAttribute('hidden',beans);
  $('grams').innerHTML= r.covered ? `${r.grams}<small>克</small>` : '待估算';
  $('portions').textContent=r.covered ? `预计 ${r.portions} ${unit}` : '近 7 天暂无该品销售';
  if(r.covered&&!beans){
    const sauce=document.createElement('span');
    sauce.textContent='鱼籽酱 '+r.sauce+' 克';
    $('portions').append(sauce);
  }
  const max = Math.max(1,...recent.map(d=>d[field]));
  const hasSales=recent.at(-1)[field]>0;
  $('scenario').checked=!!r.scenario;
  say('scenario-label',hasSales?'本日提前售罄':'本日营业，确认零销量');
  $('bars').replaceChildren(...recent.map(d=>{
    const bar=document.createElement('div');
    const zero=r.scenario==='zero'&&d===recent.at(-1);
    bar.innerHTML=`<b>${d[field]||(zero?'0':'—')}</b><i></i><time datetime="${d.day}" title="${d.day}"><span>${d.day.slice(5,7)}/</span>${d.day.slice(8)}</time>`;
    bar.querySelector('i').style.height=(d[field]/max*47)+'px';
    return bar;
  }));
  $('coverage').textContent=`${r.covered} 天${r.scenario==='zero'?'含零销量':'有销售'} · 共 ${r.sold} ${unit}`;
  const weather = {rain:'雨天按客流少两成估算',sunny:'晴天按平日估算',unknown:'天气未知，按平日估算'}[state.weather];
  $('reason').textContent=r.covered?
    `${weather}。日均 ${r.average} ${unit} × ${r.factor}，向上取整为 ${r.portions} ${unit}。${beans?'每杯用干黄豆 40 克。':'每碗用鲜面条 150 克、鱼籽酱 25 克。'}`:
    '先记一笔该商品的销售，再查看用量。仅有进货时暂不估算。';
  if(r.scenario==='sold_out')$('reason').textContent+=' 提前售罄，销量可能低于实际需求。请结合未接订单补量，系统未自动加量。';
  if(r.scenario==='zero')$('reason').textContent+=' 已将本日 0 '+unit+' 计入均值。';
}
const PAGE_SIZE=50;
function amounts(rows) {
  let income=0,expense=0;
  for(const row of rows){
    if(row.direction==='income')income+=row.total_cents;
    else expense+=row.total_cents;
  }
  return `收入 ${cash(income)}　支出 ${cash(expense)}　收支差 ${cash(income-expense)}`;
}
function renderRows() {
  if(!state.data || !['home','reports'].includes(state.view))return;
  const {summary,records} = state.data;
  const report=state.view==='reports', filter=report?$('filter').value:'day';
  const {day}=summary.day;
  const start=filter==='day'?day:summary[filter]?.start;
  const keyword=$('search').value.normalize('NFKC').trim().toLowerCase();
  const side=$('side').value,status=$('status').value;
  const list=records.filter(r=>(filter==='all'||(r.day>=start&&r.day<=day))&&(!report||(
    (!keyword||r.product.toLowerCase().includes(keyword))&&(!side||r.direction===side)
    &&(!status||Boolean(r.cleared)===(status==='cleared')))));
  state.matches=list;
  const pages=Math.ceil(list.length/PAGE_SIZE);
  state.page=Math.max(0,Math.min(state.page,pages-1));
  const current=list.slice(state.page*PAGE_SIZE,(state.page+1)*PAGE_SIZE);
  visible('pages',pages>1);
  $('prev-page').disabled=state.page===0;
  $('next-page').disabled=state.page>=pages-1;
  say('page-index',`${state.page+1} / ${pages}`);
  say('report-total',`筛选结果 · ${list.length} 笔　${amounts(list)}`);
  $('download').disabled=$('print').disabled=list.length===0;
  say('check-note');
  $('record-count').textContent=`当前 ${list.length} 笔 · 共 ${records.length} 笔`;
  $('ledger-title').textContent={day:'当日流水',week:'本周流水',month:'近 30 天流水',all:'全部流水'}[filter];
  $('rows').innerHTML=current.map(r=>{
    const sale=r.direction==='income';
    const check=report&&!r.cleared?`<label class="tick"><input type="checkbox" data-check="${r.id}" aria-label="勾选 ${r.day} ${desc(r)}">待核对</label>`:'';
    const locked=report?`<button class="plain" data-unlock="${r.id}">解除核对</button>`:'';
    const actions=r.cleared?`<span class="hint">已核对</span>${locked}`:
      `${check}<button class="plain" data-edit="${r.id}">更正</button><button class="plain" data-remove="${r.id}">撤销</button>`;
    const number=hosted()?`<small>流水号 ${r.id}</small>`:'';
    return `<div class="record"><time>${r.day}${number}</time><span class="badge ${r.direction}">${sale?'销售':'进货'}</span>
       <div class="name"><b>${r.product}</b><div class="detail">${r.quantity}${r.unit} × ${cash(r.unit_cents)}</div></div>
       <span class="price ${r.direction}">${signed(r)}</span>
       <div class="row-actions">${actions}</div></div>`;
  }).join('') || '<p class="empty">暂无匹配的流水。请调整日期、筛选条件或去记一笔。</p>';
  updateSelection();
}
function updateSelection(){
  const boxes=$$('#rows [data-check]');
  const ids=new Set(boxes.filter(box=>box.checked).map(box=>box.dataset.check));
  const rows=state.matches.filter(r=>ids.has(r.id));
  visible('check-tools',boxes.length>0);
  $('select-all').checked=ids.size>0&&ids.size===boxes.length;
  $('select-all').indeterminate=ids.size>0&&ids.size<boxes.length;
  $('reconcile').disabled=!rows.length;
  say('selected',rows.length?`已选 ${rows.length} 笔　${amounts(rows)}`:'');
  return rows;
}
async function reconcile(rows,cleared) {
  if(!rows.length||state.reconciling)return;
  const message=cleared?`已对照收据核实以下 ${rows.length} 笔流水？\n${amounts(rows)}`:
    `解除 ${rows[0].day} 的${desc(rows[0])} 的核对状态？解除后可更正或撤销。`;
  if(!confirm(message))return;
  state.reconciling=true;
  $('reconcile').disabled=true;
  let saved=false;
  try{
    await api('reconcile',{ids:rows.map(r=>r.id),revision:state.data.revision,cleared});
    saved=true;
    clearPending();
    await refresh();
    say('check-note',`已${cleared?'':'解除'}核对 ${rows.length} 笔，账面金额不变。`);
    focusItem('check-note');
  }catch(err){
    say('check-note',saved?'核对状态已保存，明细刷新失败。请刷新账本。':err.message,true);
    focusItem('check-note');
  }finally{
    state.reconciling=false;
    updateSelection();
  }
}
function exportRows(){
  const head=['营业日','类别','品名','数量','单位','单价（元）','收入（元）','支出（元）','状态','流水号'];
  const rows=state.matches.map(r=>{
    const sale=r.direction==='income',total=yuan(r.total_cents);
    return [r.day,sale?'销售':'进货',r.product,r.quantity,r.unit,yuan(r.unit_cents),
      sale?total:'',sale?'':total,r.cleared?'已核对':'待核对','ID-'+r.id];
  });
  return {head,rows};
}
function download(){
  const {head,rows}=exportRows();
  if(!rows.length)return;
  const cell=value=>'"'+String(value).replace(/"/g,'""')+'"';
  const csv=[head,...rows].map(row=>[...row,row===head?'账本版本':state.data.revision,
    row===head?'账本类型':$('mode').textContent].map(cell).join(',')).join('\r\n');
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob(['\uFEFF'+csv+'\r\n'],{type:'text/csv;charset=utf-8'}));
  link.download=`流水-${state.data.summary.day.day}-v${state.data.revision}.csv`;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),10000);
}
function printSheet(){
  if(state.view!=='reports'||!state.data)return;
  const {head,rows}=exportRows();
  const sheet=$('report-sheet'),table=document.createElement('table');
  sheet.replaceChildren();
  const title=document.createElement('h1');
  title.textContent=`${$('mode').textContent} · ${$('ledger-title').textContent} · 版本 ${state.data.revision}`;
  const range=$('filter').value;
  const period=state.data.summary[range];
  const note=document.createElement('p');
  note.textContent=[range==='all'?'全部日期':period.day||period.start+' 至 '+period.end,
    $('side').selectedOptions[0].text,$('status').selectedOptions[0].text,$('search').value.trim()].filter(Boolean).join(' · ');
  const totals=document.createElement('p');
  totals.textContent=$('report-total').textContent;
  sheet.append(title,note,totals,table);
  const line=(section,values,tag)=>{
    const row=section.insertRow();
    for(const value of values){
      const cell=document.createElement(tag);
      cell.textContent=value;
      row.append(cell);
    }
  };
  line(table.createTHead(),head,'th');
  const body=table.createTBody();
  for(const row of rows)line(body,row,'td');
  document.body.classList.add('printing-ledger');
}
window.addEventListener('beforeprint',printSheet);
window.addEventListener('afterprint',()=>{
  document.body.classList.remove('printing-ledger');
  $('report-sheet').replaceChildren();
});
function selectEngine(){
  clearPending();
  const name=state.config.calculator;
  say('engine-note',hosted()?'按分核算。核对后再确认入账。':!name?'本机未配置大模型，请按说明安装后重新启动。':
    $('engine').value==='model'?name+' 离线计算 · 按分复核后再确认':'由本机按数量和价格核算，未调用大模型。');
}
function setCalculating(active){
  state.calculating=active;
  $('preview').disabled=active;
  $('calc-reports').disabled=active;
  const key=$('dish').value==='bowls'?'noodles':'prep';
  $('calc-prep').disabled=active||!state.data?.summary[key]?.covered;
}
function clearAnalyses(){
  say('prep-answer');
  say('reports-answer');
}
function modelLabel(r){
  return '本机 '+r.model+' · 已复核 · '+(r.elapsed_ms/1000).toFixed(1)+' 秒';
}
async function calculate(task){
  if(state.calculating || !state.data)return;
  const prep=task==='prep', id=task+'-answer', dish=$('dish').value;
  const version=state.sessionVersion, seq=state.request;
  const current=()=>version===state.sessionVersion && seq===state.request && (!prep||dish===$('dish').value);
  setCalculating(true);
  say(id,'本机大模型正在计算…');
  try{
    const r=await api('calculate',{task,dish,day:state.day,weather:state.weather,scenario:state.scenario,revision:state.data.revision});
    if(!current())return;
    const [a,b,c]=r.values;
    const answer=prep?(dish==='bowls'?a+' 碗 · 鲜面条 '+b+' 克 · 鱼籽酱 '+c+' 克':a+' 杯 · 干黄豆 '+b+' 克'):
      '当日 '+cash(a)+'　 本周 '+cash(b)+'　 近 30 天 '+cash(c);
    say(id,answer+'\n'+modelLabel(r));
    focusItem(id);
  }catch(err){if(current())say(id,err.message,true);}
  finally{if(version===state.sessionVersion)setCalculating(false);}
}
function askNext(){
  const r=state.review;
  question(r.items[r.index],r.index+1,r.items.length);
  focusItem('unknown');
}
async function chooseNew(e){
  const choice=e.target.dataset.choice, r=state.review;
  if(!r||!choice)return;
  const item=r.items[r.index];
  if(choice==='wrong'){
    const box=$('text'), pos=box.value.indexOf(item.product);
    clearPending();
    box.focus();
    if(pos>=0)box.setSelectionRange(pos,pos+item.product.length);
    say('feedback',hosted()?'未入账，也未加入清单。请改正品名后重新核对。':
      '未入账，也未加入清单。请改正品名或点麦克风重新说。');
    return;
  }
  const prices=supplements();
  if(!prices)return;
  Object.assign(r.prices,prices);
  r.choices[item.key??item.product]=choice;
  r.index++;
  if(r.index<r.items.length)return askNext();
  await preview(r.choices,r.prices);
}
async function preview(choices={},prices={}) {
  clearPending();
  if(state.calculating){say('feedback','请等本次计算结束后再核对。',true);return;}
  const n=state.draft, version=state.sessionVersion, engine=$('engine').value;
  setCalculating(true);
  if(engine==='model')say('feedback','本机大模型正在计算金额…');
  try {
    const result=await api('preview',{text:$('text').value,day:state.day,edit:state.edit,engine,choices,prices,revision:state.data.revision});
    if(n!==state.draft)return;
    say('feedback');
    if(result.unknown){
      state.review={items:result.unknown,index:0,choices:Object.create(null),prices:{}};
      return askNext();
    }
    state.pending=result.token;
    state.duplicateNote=(result.duplicates||[]).map(item=>{
      const entry=result.entries[item.index-1];
      return `第 ${item.index} 笔 ${entry.product} ${signed(entry)} 与已有 ${item.count} 笔流水相同。最近一笔 ${item.original_id}（${item.cleared?'已核对':'待核对'}）。`;
    }).join('\n');
    if(state.duplicateNote)say('duplicate-note',state.duplicateNote+' 请核实确有另一笔交易。',true);
    say('chosen',stagedText(result.choices));
    if(result.engine==='model'){
      const basis=result.calculated.map(k=>k==='unit_cents'?'单价':'总价');
      say('model-source',modelLabel(result)+' · 计算'+[...new Set(basis)].join('和')+' · 模型返回 '+result.values.map(n=>n+' 分').join('、')+' · 已独立复核');
    }else say('model-source','规则核算 · 已按分检查');
    const previewDay=result.entries[0].day;
    const action=state.edit?'更正原流水':'核对 '+result.entries.length+' 笔';
    $('pending-count').textContent=action+' · 营业日 '+previewDay;
    $('pending').innerHTML=result.entries.map(r=>`<div class="row"><span>${format(r)}</span><b class="${r.direction}">${signed(r)}</b></div>`).join('');
    $('commit').textContent=state.duplicateNote?'确认是独立交易…':state.edit?'确认更正':`确认 ${result.entries.length} 笔入账`;
    if(result.corrected)say('feedback','检测到改口，已按后一次说出的数字计算。');
    visible('preview-box',true);
    focusItem('preview-box');
  } catch(err) {
    if(n!==state.draft)return;
    const help=isDemo()&&err.message.includes('已存在')?' 重新演示可点右上角的店主按钮，选择恢复 30 天样例。':'';
    say('feedback',err.message+help,true);
    visible('clarify',!hosted()&&$('text').value===state.config.boundary);
    focusItem($('clarify').hidden?'feedback':'clarify');
  } finally {if(version===state.sessionVersion)setCalculating(false);}
}
async function commit() {
  if (!state.pending||$('commit').disabled)return;
  const token=state.pending, edit=state.edit;
  const duplicate=!!state.duplicateNote;
  if(duplicate&&!confirm(state.duplicateNote+'\n请再次核实，确有不同的收据或订单，仍要独立记账吗？'))return;
  $('commit').disabled=true;
  let saved;
  try {
    saved=await api('commit',{token,confirm_duplicate:duplicate});
    clearInput();
    if(saved.records.some(r=>r.direction==='income'&&r.product==='鱼籽炸酱面'))$('dish').value='bowls';
    else if(saved.records.some(r=>r.direction==='income'&&r.product==='豆浆'))$('dish').value='cups';
    await refresh();
    const note=addedText(saved.added);
    say('feedback',`${edit?'已更正':'已保存'} ${saved.records.length} 笔。${note?note+'。':'可在当日流水中更正或撤销。'}`);
    focusItem('feedback');
  } catch(err) {
    clearPending();
    say('feedback',saved?'已入账，明细刷新失败。请刷新账本，勿重复提交。':err.message,true);
  }
  finally { $('commit').disabled=false; }
}
async function modify(event) {
  const {edit,remove,unlock}=event.target.dataset;
  if(unlock)return reconcile(state.data.records.filter(r=>r.id===unlock),false);
  if(!edit&&!remove)return;
  const r=state.data.records.find(x=>x.id===(edit||remove));
  if(!r)return;
  if(remove) {
    if(!confirm(`撤销 ${r.day} 的${desc(r)}？确认后同步更新报表。`))return;
    await api('remove',{id:remove,revision:state.data.revision});
    if(state.edit===remove)clearInput();
    else clearPending();
    return refresh();
  }
  if($('text').value.trim()&&!confirm('用这笔流水替换尚未入账的文字？'))return;
  clearInput();
  state.edit=r.id;
  const update = changeDay(r.day);
  tab('home');
  fill(`${r.direction==='income'?'卖了':'进了'}${r.quantity}${r.unit}${r.product}，每${r.unit}${(r.unit_cents/100).toFixed(2)}元`);
  visible('editing',true);
  focusItem('capture');
  await update;
}
async function reset(mode) {
  if(!confirm('将替换当前模拟店铺的所有流水，菜单和备货单也会恢复为初始品项。继续吗？'))return;
  try {
    await api('reset',{mode,revision:state.data.revision});
    clearInput();
    $('dish').value='bowls';
    state.weather='sunny';
    await changeDay(demoDay);
    $('accounts').close();
    tab('home');
    say('feedback',mode==='empty'?'模拟账本已清空。':'已恢复 30 天、150 笔模拟流水。');
  } catch(err) {say('account-error',err.message,true);}
}

async function saveCatalog(data){
  const revision=state.data.revision;
  await api('catalog',{revision,...data});
  clearPending();
  await refresh();
}
async function catalogAction(e){
  const button=e.target.closest('button');
  if(!button)return;
  if(button.dataset.new){
    const menu=button.dataset.new==='menu';
    $('new-product').reset();
    $('new-product').dataset.list=button.dataset.new;
    $('new-unit').value=menu?'份':'斤';
    $('new-name').placeholder=menu?'例如 牛肉面':'例如 西红柿';
    say('new-title',menu?'添加菜品':'添加物料');
    say('add-product',menu?'加入菜单':'加入备货单');
    say('new-error');
    $('catalog-editor').showModal();
    $('new-name').focus();
    return;
  }
  const {product:name,list}=button.closest('[data-product]').dataset;
  const item=state.data.catalog.find(row=>row.product===name&&row.list===list);
  if(!item)return;
  if(button.hasAttribute('data-forget')){
    if(!confirm('从'+(list==='menu'?'菜单':'备货单')+'移除「'+name+'」？已记流水保留，下次录入会重新询问。'))return;
    const index=Array.from($(list+'-rows').children).indexOf(button.closest('[data-product]'));
    await saveCatalog({action:'remove',product:name,list});
    say('catalog-status','已移除「'+name+'」，历史流水保留。');
    const rows=$(list+'-rows').querySelectorAll('[data-use]');
    (rows[Math.min(index,rows.length-1)]||document.querySelector('[data-new="'+list+'"]')).focus({preventScroll:true});
  }else if(button.hasAttribute('data-use')){
    if($('text').value.trim()&&!confirm('用「'+name+'」替换尚未入账的文字？'))return;
    clearInput();
    tab('home');
    const verb=item.list==='menu'?'卖了':'进了';
    fill(verb+'1'+item.unit+name+'，每'+item.unit+(item.unit_cents/100).toFixed(2)+'元');
    $('text').setSelectionRange(verb.length,verb.length+1);
    say('feedback','已带入参考单价。请修改数量和实际价格，再核对金额。');
  }
}
async function addProduct(e){
  e.preventDefault();
  const name=$('new-name').value.trim(),price=$('new-price').value.trim();
  if(!/^\d+(\.\d{1,2})?$/.test(price)||Number(price)<=0||Number(price)>1000000){
    return say('new-error','请填写正数单价，最多两位小数，至多 100 万元。',true);
  }
  $('add-product').disabled=true;
  try{
    await saveCatalog({action:'add',list:$('new-product').dataset.list,product:name,unit:$('new-unit').value,
      unit_cents:Math.round(Number(price)*100)});
    $('catalog-editor').close();
    say('catalog-status','已添加「'+name+'」。现在可以直接说出这个品名记账。');
  }catch(err){say('new-error',err.message,true);}
  finally{$('add-product').disabled=false;}
}
function updateVoice() {
  const ready=state.config.asr;
  const recording=state.recording;
  const active=recording && !recording.index;
  $('speech').classList.toggle('live',!!active);
  $('speech').setAttribute('aria-label',active?'结束并转写':'开始语音记账');
  $('speech').disabled=state.busy||state.running||!!recording?.index;
  $('file-btn').disabled=!ready||!!recording||state.busy||state.running;
  $('synthetic').disabled=!(ready&&state.config.tts)||state.busy||!!recording;
  $('voice-state').textContent=ready?'本机离线转写':'文字模式';
  $('mic-text').textContent=active?'正在听，点一下结束':state.busy?'本机正在转写…':ready?'点一下，说出今天的买卖':'请直接打字或选下方示例';
  $('mic-help').textContent=active?'即将核对本次录音':'音频只在本机处理 · 最长 20 秒';
  $('synthetic').textContent=state.running?'停止后续识别':'合成并识别十句';
  if(!ready||!state.config.tts){
    $('test-info').textContent=ready?'系统合成不可用，可现场试读或运行文字验证。':'未找到本机语音组件，请点击「运行文字验证」。现场试读需设备支持。';
  }
}
function renderChecks(){
  const kind=$('result-mode').value;
  for(const [source,id] of [['text','passed'],['synthetic','synthetic-result'],['microphone','live-result']]){
    const results=state.results[source].filter(Boolean);
    const passed=results.filter(r=>r.pass_).length;
    $(id).textContent=results.length===10?`${passed}/10 句正确`:
      results.length?`${passed} 句正确 · 已测 ${results.length}`:source==='microphone'?'未试读':'待验证';
  }
  $('checks').replaceChildren(...state.config.checks.map(c=>{
    const r=state.results[kind][c.id-1];
    const row=document.createElement('div');
    const active=state.recording?.index===c.id;
    const done=state.results.microphone[c.id-1];
    row.className='check';
    row.innerHTML=`<span class="index">${String(c.id).padStart(2,'0')}</span><div>
      <b>${c.text}</b><p>底稿 · ${desc(c.expected)}</p></div>
      <span class="flag ${r?.pass_?'good':''}">${r?(r.pass_?'一致':'待核对'):'未测'}</span>
      <button class="soft" data-read="${c.id}">${active?'结束录音':done?'已试读':'试读'}</button>`;
    const button=row.querySelector('button');
    button.disabled=!!done || !state.config.asr || state.busy || state.running || (!!state.recording&&!active);
    if(r) {
      const p=document.createElement('p');
      p.textContent=(kind==='text'?'解析':'转写 · '+(r.transcript||'未听清'))+'　'+(r.error||r.actual.map(desc).join('；'));
      row.querySelector('div').append(p);
    }
    return row;
  }));
}
function stopCapture(cancel=false) {
  if(!state.recording)return;
  state.recording.stop(cancel);
  state.recording=null;
  updateVoice();
  renderChecks();
}
async function listen(index=null) {
  if(state.recording) return stopCapture();
  if(state.busy||state.running)return;
  const tip=index?'test-tip':'voice-tip', version=state.sessionVersion;
  if(!state.config.asr){
    say(tip,'语音组件未就绪，请使用文字或点击「一销一进」。',true);
    return;
  }
  if(index){
    $('result-mode').value='microphone';
    renderChecks();
  } else clearPending();
  state.busy=true;
  updateVoice();
  say(tip,'请允许此网页使用麦克风。');
  try {
    const stop=await capture(blob=>processClip(blob,index,version));
    if(state.sessionVersion!==version || state.view!==(index?'tests':'home')){stop(true);return;}
    state.recording={index,stop};
    say(tip,index?`正在录制第 ${index} 句，请按题卡朗读后点击「结束录音」。`:'说完请再点一次红色按钮。');
  } catch(err) {
    say(tip,'麦克风不可用，请检查权限。可改用文字、短录音或内置样例。',true);
    if(!index)$('text').focus();
  } finally {
    state.busy=false;
    updateVoice();
    renderChecks();
  }
}
async function processClip(blob,index,version,mode='microphone') {
  if(version!==state.sessionVersion)return;
  state.recording=null;
  state.busy=true;
  const tip=index?'test-tip':'voice-tip';
  if(!index)clearPending();
  const draft=state.draft;
  updateVoice();
  renderChecks();
  say(tip,'本机正在识别，请稍候…');
  try{
    const pcm=await loadClip(blob);
    if(version!==state.sessionVersion)return;
    const r=await api('listen',{pcm,index,mode});
    if(index) {
      state.results.microphone[index-1]=r;
      say(tip,`第 ${index} 句 · ${r.pass_?'全部字段一致':'与底稿不符，请查看转写'}。`,!r.pass_);
    } else if(draft===state.draft && state.view==='home') {
      fill(r.transcript);
      say(tip,'已由本机模型转写，可先改字再核对。');
      await preview();
    } else {
      say(tip,'营业日或输入已变更，请重新选择录音或重录。',true);
    }
  }catch(err){
    if(version!==state.sessionVersion)return;
    if(index)state.results.microphone[index-1]={pass_:false,actual:[],error:err.message};
    say(tip,err.name==='EncodingError'?'音频无法解码，请改用 WAV 或直接打字。':err.message,true);
  }finally{
    if(version===state.sessionVersion){state.busy=false;updateVoice();renderChecks();}
  }
}
async function synthetic(){
  if(state.running){state.running=false;$('synthetic').disabled=true;return;}
  const version=state.sessionVersion;
  state.running=true;
  state.results.synthetic=[];
  $('result-mode').value='synthetic';
  updateVoice();
  renderChecks();
  try {
    for(const c of state.config.checks) {
      if(!state.running || state.sessionVersion!==version)break;
      say('test-tip',`正在本机合成第 ${c.id} 句并用离线模型转写…`);
      const r=await api('listen',{mode:'synthetic',index:c.id});
      state.results.synthetic[c.id-1]=r;
      renderChecks();
    }
    if(version===state.sessionVersion)say('test-tip',state.running?'合成音频对照完成。麦克风试读单独计分。':'已停止，保留已完成的合成音频对照。');
  }catch(err){if(version===state.sessionVersion)say('test-tip',err.message,true);}
  finally{if(version===state.sessionVersion){state.running=false;updateVoice();renderChecks();}}
}
async function runText(){
  const r=await api('validate');
  state.results.text=r.results;
  $('result-mode').value='text';
  renderChecks();
  say('test-tip',r.boundary?'歧义金额已拦截。下方显示文字解析与人工底稿的逐笔对照。':'歧义金额未拦截。',!r.boundary);
}
function on(id,event,action){
  $(id).addEventListener(event,async e=>{
    try{await action(e);}
    catch(err){if(state.user)alert(err.message || '操作未完成，请重试。');}
  });
}
function click(id,action){on(id,'click',action);}
$$('[data-account]').forEach(b=>b.onclick=()=>login({account:b.dataset.account,scope:scope()}));
$$('[data-tab]').forEach(b=>b.onclick=()=>tab(b.dataset.tab));
$$('[data-weather]').forEach(b=>b.onclick=async()=>{
  try{state.weather=b.dataset.weather;await refresh();}catch(err){say('fatal',err.message,true);}
});
on('personal','submit',e=>{
  e.preventDefault();
  return login({account:$('owner').value.trim(),password:$('password').value,create:e.submitter.value==='new'});
});
on('accounts','close',()=>{$('personal').reset();say('account-error');});
on('accounts','cancel',e=>{if(!state.user)e.preventDefault();});
click('account-button',()=>{stopCapture(true);showAccount();});
click('reload',async()=>{
  clearPending();
  const epoch=state.data.epoch;
  try{
    await refresh();
    if(!state.data||epoch!==state.data.epoch)return;
    if(state.edit&&!state.data.records.some(r=>r.id===state.edit&&!r.cleared)){
      state.edit=null;
      visible('editing',false);
      return say('sync-note','原流水已变化，已退出更正。文字保留，请检查后再操作。',true);
    }
    say('sync-note','已刷新账本。未提交的文字已保留，请重新核对。');
  }catch(err){say('sync-note',err.message,true);}
});
click('logout',async()=>{try{await api('logout');}finally{lock();}});
click('restore',()=>reset('full'));
click('empty',()=>reset('empty'));
click('prev',()=>changeDay(addDay(state.day,-1)));
click('next',()=>changeDay(addDay(state.day,1)));
on('day','change',()=>changeDay($('day').value));
click('multi',()=>fill('卖了三碗炸酱面，每碗十五块，又进了两斤面条，每斤四块'));
click('correction',()=>fill('今天豆浆卖了八杯，不对，九杯，每杯五元'));
click('boundary',()=>fill(state.config.boundary));
click('unit-price',()=>{fill('今天进了两斤黄豆，每斤十块钱');return preview();});
click('total-price',()=>{fill('今天进了两斤黄豆，总价十块钱');return preview();});
click('speech',()=>listen());
click('file-btn',()=>$('file').click());
on('file','change',()=>{
  const blob=$('file').files[0];
  $('file').value='';
  if(blob)return processClip(blob,null,state.sessionVersion,'file');
});
on('text','input',()=>{clearPending();if(!state.recording&&!state.busy)say('voice-tip');});
click('preview',()=>preview());
click('novel',()=>fill('卖了两碗牛肉面，每碗二十块，又进了三斤西红柿，一共十二块'));
click('unknown',chooseNew);
click('catalog',catalogAction);
click('cancel-add',()=>$('catalog-editor').close());
on('new-product','submit',addProduct);
window.addEventListener('popstate',()=>tab(location.pathname.startsWith('/00')?'catalog':'home'));
click('commit',commit);
click('cancel-edit',clearInput);
click('change',()=>{clearPending();$('text').focus();});
on('dish','change',()=>{say('prep-answer');renderPrep();});
on('scenario','change',async()=>{
  const field=$('dish').value, old={...state.scenario};
  if($('scenario').checked)state.scenario[field]=state.data.summary.day[field]?'sold_out':'zero';
  else delete state.scenario[field];
  $('scenario').disabled=true;
  try{await refresh();}
  catch(err){state.scenario=old;renderPrep();say('prep-answer',err.message,true);throw err;}
  finally{$('scenario').disabled=false;}
});
on('engine','change',selectEngine);
click('calc-prep',()=>calculate('prep'));
click('calc-reports',()=>calculate('reports'));
click('more',()=>tab('reports'));
on('filter','change',()=>{state.page=0;render();});
for(const id of ['search','side','status'])on(id,id==='search'?'input':'change',()=>{state.page=0;renderRows();});
click('clear-filter',()=>{
  for(const id of ['search','side','status'])$(id).value='';
  state.page=0;
  renderRows();
  $('search').focus();
});
on('rows','change',updateSelection);
on('select-all','change',()=>{
  for(const box of $$('#rows [data-check]'))box.checked=$('select-all').checked;
  updateSelection();
});
click('reconcile',()=>reconcile(updateSelection(),true));
click('download',download);
click('print',()=>window.print());
for(const [key,step] of [['prev-page',-1],['next-page',1]])click(key,()=>{
  state.page+=step;
  renderRows();
  $('ledger-title').focus();
});
click('periods',e=>{
  const card=e.target.closest('[data-period]');
  if(card){$('filter').value=card.dataset.period;state.page=0;render();$('ledger-title').focus();focusItem('ledger-title');}
});
click('trend',async e=>{
  const b=e.target.closest('[data-day]');
  if(b){$('filter').value='day';await changeDay(b.dataset.day);$('ledger-title').focus();focusItem('ledger-title');}
});
click('rows',modify);
click('validate',runText);
click('synthetic',synthetic);
click('checks',e=>{if(e.target.dataset.read)return listen(Number(e.target.dataset.read));});
click('clear-live',()=>{
  if(state.busy||state.recording)return;
  if(state.results.microphone.length&&!confirm('确定清除本轮麦克风成绩，重新开始十句试读吗？'))return;
  state.results.microphone=[];
  $('result-mode').value='microphone';
  say('test-tip','已开始新一轮，点击每句右侧「试读」。');
  renderChecks();
});
on('result-mode','change',renderChecks);
on('cloud-case','change',()=>{$('consent').checked=false;$('cloud-run').disabled=true;say('cloud-result');});
on('consent','change',()=>{$('cloud-run').disabled=!$('consent').checked;});
click('cloud-run',async()=>{
  if(!$('consent').checked)return;
  $('consent').checked=false;
  $('cloud-run').disabled=true;
  say('cloud-result','正在请求虚构样例对照…');
  try{
    const r=await api('cloud-fixture',{case_id:Number($('cloud-case').value),confirmed:true});
    say('cloud-result',r.message,!r.matched);
  } catch(err){say('cloud-result',err.message,true);}
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden && state.recording){stopCapture(true);say('voice-tip','页面已切换，本段录音已丢弃。');}
});
window.addEventListener('pagehide',()=>{if(state.recording)stopCapture(true);});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
async function init() {
  const response=await fetch('/api/config',{cache:'no-store'});
  if(!response.ok)throw Error('无权访问，请重新登录。');
  state.config=await response.json();
  for(const id of ['prep-model','reports-model'])visible(id,!hosted());
  if(state.config.temporary){
    $('account-notice').textContent='当前为临时演示。所有账本在演示服务停止后清空。仅使用虚构资料和临时口令。';
    $('personal').querySelector('h3').textContent='本机专属账本 · 临时演示';
  }
  for(const unit of state.config.units)$('new-unit').add(new Option(unit,unit));
  if(hosted()){
    for(const el of $$('[data-local]'))el.hidden=true;
    say('entry-title','录入流水');
    say('entry-label','输入买卖方向、数量、品名和单价或总价');
    $('text').placeholder='可以一次输入多笔，用逗号或换行分隔。';
    return enter(await api('session'));
  }
  for(const f of state.config.checks)$('cloud-case').add(new Option(f.text,f.id));
  if(getSession()) {
    try {await enter(await api('session'));}
    catch(err){lock();say('account-error',err.message,true);}
  } else if(sessionStorage.getItem('saig18-locked'))showAccount();
  else await login({account:'A',scope:scope()});
}
init().catch(err=>say('fatal','账本服务未就绪，请刷新后重试。'+err.message,true));
