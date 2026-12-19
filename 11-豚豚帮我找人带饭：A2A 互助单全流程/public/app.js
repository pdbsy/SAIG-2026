import {consoleUI} from './console.js'
import {setHome} from './campus.js'
import {campusPanel,routeGraphic} from './map.js'
import {places as base,locate,routeFor,deliveryRoute,mins,hhmm,offerKey,canReply,overlap,alongTrip,onLeave,simDate} from './campus.js'
const $ = selector=>document.querySelector(selector)
const esc = value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const icon = id=>`<svg aria-hidden="true" class="icon"><use href="#${id}"/></svg>`
const accountNumber=id=>String(id.charCodeAt(0)-64).padStart(2,'0')
// Keep account context per tab; the shared /map URL never contains an owner token.
function currentNumber(){
  if(!/^\/map\/?$/.test(location.pathname)) return location.pathname.slice(1)||'01'
  let saved=history.state?.number
  try {saved??=sessionStorage.getItem('saig11-number')} catch {}
  return /^(0[1-9]|1\d|20)$/.test(saved)?saved:'01'
}
const number=currentNumber()
const account=String.fromCharCode(64+Number(number))
const endpoint='/api/demo/'+number
try {sessionStorage.setItem('saig11-number',number)} catch {}
for(const link of document.querySelectorAll('[data-order-link]')) link.href='/'+number
if(location.hash==='#map'||location.pathname==='/map/') history.replaceState({number},'','/map')
const avatar = id=>['A','B','C'].includes(id)?`<svg aria-hidden="true" class="avatar"><use href="/avatars.svg#${id}"/></svg>`:
  `<span aria-hidden="true" class="avatar generic-avatar color-${id.charCodeAt(0)%5}">${accountNumber(id)}</span>`
const sample = [
  '帮我从一食堂带一份番茄饭，今天中午 12 点前送到 3 栋南门。餐费 12 积分，跑腿给 3 积分。',
  '从二食堂带一份牛肉面，11:50 前送到 二教西门，餐费 18 积分，跑腿费 4 积分。',
  '麻烦从一食堂买一份炒饭，12:05 前送到 一教大厅，餐费 10 积分。'
]
let sampleIndex=0, view, s, busy=false, timer, polling=false, generation=0
const dashboard=consoleUI({account,endpoint,send,notify,icon,esc,avatar,refresh,select(task){
  history.pushState({number},'','/'+number)
  render(selectTask(view,task))
  $('#work').scrollIntoView({block:'start'})
}})
const updates=new BroadcastChannel('saig11-accounts')
const modal=$('#popup')
modal.addEventListener('close',()=>{
  if(!modal.open)modal.replaceChildren()
})
const person=id=>view.people.find(p=>p.id===id)
const name=id=>person(id).name
const requester=()=>s.requester
const mine=()=>requester()===account
const partner=()=>mine()?s.candidate:requester()
const stages=['发单','邀请','双确认','取餐','送达','收货','互评']
const fields={item:'餐品与数量',pickup:'取餐地点',place:'交付地点',deadline:'截止时间',meal:'餐费（积分）',fee:'跑腿费（积分）'}
const position={idle:0,compose:0,draft:0,invited:1,unmatched:1,confirm:2,agreed:3,picked:4,delivered:5,review:6,done:7}

let places=base,route=null
const campus=campusPanel($('#campus'),account,send,notify,esc,(key,address)=>{
  const form=$('#draft')
  if(!form||!mine()||!['pickup','place'].includes(key))return
  form.elements.namedItem(key).value=address
  for(const box of form.querySelectorAll('input[type=checkbox]'))box.checked=false
  updateInputs()
  $('.tabs [data-order-link]').click()
  form.elements.namedItem(key).focus()
})
const pendingInvite=()=>canReply(s,account)
const orders=()=>[s,...(view.others??[])]
const waiting=o=>canReply(o,account)
const ref=o=>o.task+'@'+o.rev
const mergeKey='saig11-merged-'+number
let merges=[],groups=[]
try {
  const saved=JSON.parse(sessionStorage.getItem(mergeKey))
  if(Array.isArray(saved))merges=saved.filter(rows=>Array.isArray(rows)&&rows.length>1&&rows.length<=20)
}catch{}
function saveMerges(next){
  merges=next
  try {sessionStorage.setItem(mergeKey,JSON.stringify(merges))}catch{}
}
const mixed=rows=>rows.some(o=>offerKey(o)!==offerKey(rows[0]))
const onTrip=o=>o.candidate===account&&o.along
function selectTask(result,task) {
  const all=[result.order,...(result.others??[])]
  const selected=all.find(o=>o.task===task)
  return selected?{...result,order:selected,others:all.filter(o=>o!==selected)}:result
}
function offerGroups(){
  // Preview only in this helper's tab. Drop the entire preview on a stale
  // revision or a lost invitation. Accepted trips come from the server.
  const pending=new Set(orders().filter(waiting).map(ref))
  const valid=merges.filter(rows=>rows.every(key=>pending.has(key)))
  if(valid.length!==merges.length)saveMerges(valid)
  const list=[]
  for(const o of orders()){
    const group=list.find(([first])=>waiting(o)&&waiting(first)&&offerKey(first)===offerKey(o)||
      onTrip(o)&&onTrip(first)&&first.group.includes(o.task)&&o.group.includes(first.task))
    if(group)group.push(o)
    else list.push([o])
  }
  for(const refs of merges){
    const matching=list.filter(rows=>rows.some(o=>refs.includes(ref(o))))
    for(const other of matching.slice(1)){
      matching[0].push(...other)
      list.splice(list.indexOf(other),1)
    }
  }
  return list
}
function toggleMerge(task){
  const first=groups[0]
  const other=task&&groups.find(rows=>rows[0].task===task)
  if(!waiting(s)||task&&(!other||other===first||!waiting(other[0])))return
  const keys=[...first,...(other||[])].map(ref)
  const rest=merges.filter(rows=>!rows.some(key=>keys.includes(key)))
  saveMerges(task?[...rest,keys]:rest)
  render(view)
  $('#stage').scrollIntoView({block:'nearest'})
}
const actionLabels={dispute:'争议中',refunded:'已退款',compose:'发单',draft:'核对',invited:'待答复',confirm:'待确认',agreed:'待取餐',picked:'配送中',delivered:'待收货',review:'待互评',done:'已完成',unmatched:'已解冻'}
function taskSwitch(){
  const tabs=groups.length<2?'':groups.map(([o,...rest])=>{
    const who=o.requester===account?'我发的':rest.length&&mixed([o,...rest])?'顺路合送':name(o.requester)
    const label=rest.length?(rest.length+1)+' 单合并':o.phase==='invited'&&o.requester===account?'等接单':actionLabels[o.phase]
    return `<button data-do="task" data-task="${o.task}" aria-pressed="${o===s}">${who} · ${label}</button>`
  }).join('')
  const add=view.canStart&&s.phase!=='done'?'<button class="new-order" data-do="start">＋ 我要发单</button>':''
  const history=view.historyCount?`<button data-do="history">历史订单 · ${view.historyCount}</button>`:''
  const cancel=mine()&&['compose','draft','invited','confirm','agreed','unmatched'].includes(s.phase)?
    `<button data-do="cancel">${s.phase==='unmatched'?'关闭本单':'取消订单'}</button>`:''
  $('#task-switch').innerHTML=tabs+add+history+cancel
  $('#task-switch').hidden=!tabs&&!add&&!history&&!cancel
}
function detour(m){
  const note=m?.onWay
  return note?`<span class="along">顺路单 · ${note.reason}${note.extra?'多走 '+note.extra+' 米':'无需绕路'}</span>`:''
}
function sharedNotes(){
  const notes=[]
  for(const rows of groups.slice(1)){
    const o=rows[0]
    if(!waiting(o)&&!(o.candidate===account&&['confirm','agreed','picked'].includes(o.phase)))continue
    let detail
    for(const from of groups[0]){
      detail=rows.map(to=>overlap(from,to,account,places)).find(Boolean)
      if(detail)break
    }
    if(!detail)continue
    const canMerge=waiting(o)
    const who=rows.length===1?name(o.requester):name(o.requester)+'等 '+rows.length+' 单'
    notes.push(`<button class="shared-note" data-do="${canMerge?'merge':'task'}" data-task="${o.task}">
      <b>${offerKey(s)===offerKey(o)?'同款单':'部分顺路'}</b><span>${who} · 送到${esc(o.draft.place)} · ${o.draft.deadline} 前<br>${detail}</span>
      <b class="merge-link">${canMerge?'合并订单':'查看已接单'}${icon('next')}</b></button>`)
  }
  return notes.length?`<div class="shared-notes">${notes.join('')}</div>`:''
}
function reply(accept){
  const group=groups[0].map(o=>({task:o.task,rev:o.rev}))
  const data={accept}
  if(group.length>1){
    data.group=group
    if(mixed(groups[0]))data.combine='along'
  }
  send(account,'reply',data)
}
const myLocation=()=>view.timetable?locate(account,s.time,view.timetable.rows,places):null
function showTab(){
  const map=location.pathname==='/map'
  $('#order-view').hidden=map
  $('#campus').hidden=!map
  $('.tabs a[href="/map"]').setAttribute('aria-current',map?'page':'false')
  const orderLink=$('.tabs [data-order-link]')
  orderLink.setAttribute('aria-current',map?'false':'page')
  const inbox=s?orders().filter(waiting):[]
  orderLink.classList.toggle('new-invite',!!inbox.length&&map)
  $('#incoming').hidden=!(map&&inbox.length)
  if(inbox.length) $('#incoming').textContent=inbox.length+' 笔带饭邀请，点此查看并答复 →'
  if(view) document.title=(map?'地图与课表 · ':'')+name(account)+' /'+number+' · 豚豚互助'
  if(view)dashboard(view)
  if(map&&view) {
    campus(view)
    $('#campus [data-do="route"]').hidden=!route
  }
}
function navigate(){
  $('#notice').hidden=true
  showTab()
  window.scrollTo(0,0)
}
window.addEventListener('popstate',navigate)
window.addEventListener('hashchange',navigate)
document.addEventListener('click',event=>{
  const link=event.target.closest('a[href="/map"],a[data-order-link]')
  if(!link||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey) return
  event.preventDefault()
  if(link.id==='incoming')render(selectTask(view,orders().find(waiting)?.task))
  if(location.pathname!==link.pathname||location.hash) history.pushState({number},'',link.pathname)
  navigate()
})
function notify(message) {
  clearTimeout(timer)
  $('#notice').textContent=message
  $('#notice').hidden=false
  timer=setTimeout(()=>$('#notice').hidden=true,4200)
}
// A role switch never grants access to that student's private timetable.
async function loadTimetable(result) {
  if(!result.canReadTimetable){result.timetable=null;return}
  if(view?.actor===result.actor&&view.version===result.version&&view.timetable){
    result.timetable=view.timetable
    return
  }
  const response=await fetch(endpoint+'/timetable',{headers:{'X-Demo-Owner':result.actor}})
  if(!response.ok)throw Error('无法读取本人课表。')
  result.timetable=await response.json()
}
async function send(owner,type,data={},id=crypto.randomUUID(),target=s) {
  if(busy || owner!==account) return
  busy=true
  generation++
  $('#notice').hidden=true
  document.body.classList.add('busy')
  $('#stage').dataset.progress=type==='parse'?(data.source==='cloud'?'云端正在整理需求…':'正在整理需求…'):'豚豚处理中…'
  $('#work').inert=true
  try {
    const res=await fetch(endpoint, {
      method:'POST',headers:{'Content-Type':'application/json','X-Demo-Owner':view.actor,...(type==='campus'?{'X-Demo-Import':'timetable'}:{})},
      body:JSON.stringify({id,task:target.task,rev:target.rev,type,data})
    })
    const result=await res.json()
    if(!res.ok) {modal.close();notify(result.error);return}
    await loadTimetable(result)
    const firstDrop=type==='reply'&&data.accept&&data.combine==='along'&&
      route?.stops.find(stop=>stop.kind==='drop')?.tasks[0]
    render(firstDrop?selectTask(result,firstDrop):result)
    updates.postMessage({task:s.task})
    if(type==='reply'&&data.accept&&route) $('#stage').scrollIntoView({block:'start'})
    else if(!['campus','profile_apply'].includes(type)&&!modal.open && $('#work').getBoundingClientRect().top<0) $('#work').scrollIntoView({block:'start'})
    return result.order
  } catch(err) {
    console.error(err)
    modal.close()
    notify('未能取得最新进度，请刷新页面核对。')
  } finally {
    $('#work').inert=false
    busy=false
    document.body.classList.remove('busy')
  }
}
function title(label,action='') {
  return `<div class="row heading"><h2>${label}</h2>${action}</div>`
}
const edit=()=>`<button class="link" data-do="edit">${icon('pen')}修改任务</button>`
const primary=(action,label,arrow=true)=>`<button class="primary" data-do="${action}">${label}${arrow?icon('arrow'):''}</button>`
const openLink=(id,label)=>`<button class="secondary" data-do="open-account" data-id="${id}">${label}${icon('arrow')}</button> <a class="quiet-link" href="/${accountNumber(id)}">在本页切换</a>`
function openAccount(id) {
  if(!id || id===account) return
  const url='/'+accountNumber(id)
  const child=window.open(url,'saig11-account-'+id,'popup,width=1080,height=850')
  if(child) { try {child.focus()} catch {} }
  else notify('新窗口未打开，可点击账号链接在本页切换。')
}
function example(time){
  const initial=sample[sampleIndex].replace('3 栋南门',person(account).building+' 栋南门')
  if(time==='11:30')return initial
  const deadline=hhmm(Math.min(1439,mins(time)+[30,20,35][sampleIndex]))
  return initial.replace(/今天中午 12 点|11:50|12:05/,deadline)
}
function compose() {
  const cloud=view.mode==='cloud'
  const initial=example(s.time)
  return title('今天想吃什么？',`<span class="owner">${avatar(account)}${name(account)} · 委托人 ${accountNumber(account)}</span>`)+`
    <label class="prompt"><textarea aria-label="虚拟带饭需求" maxlength="240" placeholder="想吃什么、在哪取、送到哪、最晚几点送达，餐费和跑腿费各多少？">${esc(s.text || initial)}</textarea>
    <span id="count"></span></label>
    ${cloud?'<div class="parse-note">云端仅解析本次原话，每次生成消耗一次调用。只填虚构需求，请勿输入个人信息或密钥。</div>':''}
    <div class="row actions compose-actions"><button class="link" data-do="example">${icon('swap')}换个示例</button>
    <div class="buttons">${cloud?'<button class="secondary" data-do="parse">模拟解析</button>'+primary('cloud-parse','云端生成任务卡'):primary('parse','生成任务卡')}</div></div>
    ${cloud?'':'<div class="parse-note">模拟解析会整理为 6 项需求，可核对并复制 JSON。<button class="link" data-do="cloud-help">如何用云端解析</button></div>'}
    <div class="dispatch-note">${icon('people')}<span>邀请先发给同学的豚豚。宿舍限同性，有课或不符合接单规则时自动拒绝。</span></div>`
}

function draft() {
  const source=s.source??view.mode
  return title('核对任务卡','<button class="link" data-do="back">返回修改原话</button>')+`
    <div class="original">
      <div class="row"><span id="parse-source">${source==='copy'?'同款需求 · 请核对后发单':source==='cloud'?'云端解析':'模拟解析'}</span><span id="field-count"></span></div>
      <p>${esc(s.text)}</p>
    </div>
    <form id="draft">
      <div class="fields">${Object.entries(fields).map(([key,label])=>`
        <label>${label}<input name="${key}" required ${['meal','fee'].includes(key)?'type="number" inputmode="numeric" min="0" step="1" max="100"':key==='deadline'?'type="time"':'maxlength="40" list="options-'+key+'"'} value="${esc(s.draft[key])}" placeholder="请补充"></label>`).join('')}</div>
      <datalist id="options-pickup"></datalist><datalist id="options-place"></datalist>
      <a class="address-link" href="/map">${icon('pin')}从地图选择或导入地址</a>
      <p id="draft-warning"  class="warning" role="status" hidden></p>
      <details class="json-box">
        <summary>${icon('code')}需求 JSON<span>随表单更新</span>${icon('next')}</summary>
        <div class="json-content">
          <pre id="request-json" aria-label="需求 JSON"></pre>
          <div class="row"><small>空缺为 null，费用单位为积分</small><button type="button" class="link" data-do="copy-json">复制 JSON</button></div>
        </div>
      </details>
      <div id="audience"></div>
      <div class="permissions">
        <label><input type="checkbox" name="consentFee" required><span id="approve-fee">授权本单费用</span></label>
        <label><input type="checkbox" name="consentPlace" required><span id="approve-place">同意本单交接位置随邀请披露</span></label>
      </div>
      <div class="row actions"><div id="total"></div>
      <button type="submit" class="primary">确认并分轮邀请${icon('arrow')}</button></div>
      <p class="hint">每轮最多 3 位，首位接单后停止邀请。双方都确认才能见面，收货时一次结算。</p>
    </form>`
}

// The preview, clipboard and match command share one normalized representation.
function requirements(form) {
  return Object.fromEntries(Object.keys(fields).map(key=>{
    const input=form.elements.namedItem(key)
    let value=input.value.trim()||null
    if(input.type==='number') {
      const n=input.valueAsNumber
      value=Number.isSafeInteger(n)&&n>=0?n:null
    }
    return [key,value]
  }))
}
async function copyRequirements() {
  const preview=$('#request-json')
  try {
    await navigator.clipboard.writeText(preview.textContent)
    notify('已复制这 6 项需求')
  } catch {
    const range=document.createRange()
    range.selectNodeContents(preview)
    window.getSelection().removeAllRanges()
    window.getSelection().addRange(range)
    notify('已选中需求 JSON，请手动复制。')
  }
}

function routeCard(large=false) {
  const {stops,legs,total,minutes,pickupMinutes,departure,eta}=route
  const joint=!!route.arrivals
  const focus=!joint&&s.phase==='picked'?2:0
  const walking=(leg,i)=>stops[i].id===stops[i+1].id?'同一地点，无需步行':
    leg.metres+' 米 · 步行'+(leg.minutes<1?'不到 1 分钟':'约 '+leg.minutes+' 分钟')
  const purpose=(stop,i)=>{
    if(!joint)return ['预计出发','取餐','交付'][i]
    const who=stop.tasks.map(task=>name(groups[0].find(o=>o.task===task).requester)).join('、')
    return stop.at+' '+(stop.kind==='start'?'出发':stop.kind==='pickup'?'取餐 · '+stop.tasks.length+' 单':'交付 · '+who)
  }
  const list=stops.map((stop,i)=>`<li data-stop="${i+1}" data-kind="${stop.kind??''}"><span>${i+1}</span>
    <div><small>${purpose(stop,i)}</small><b>${esc(stop.name)}</b>
    ${legs[i]?`<p>${walking(legs[i],i)}</p>`:''}</div></li>`).join('')
  return `<section class="delivery-route${large?' enlarged':''}" data-focus="${focus}" aria-label="配送路线图">
    <div class="row route-head">
      <strong>${joint?'合送路线图':large?'全程':'配送路线图'}<span>${total} 米 · 约 ${minutes} 分钟</span></strong>
      ${large?'':`<button class="link" data-do="route" aria-label="放大路线图">放大${icon('next')}</button>`}
    </div>
    ${large&&!joint?`<div class="leg-switch" aria-label="查看路段" role="group">
      ${['全程','去取餐','去交付'].map((label,i)=>`<button data-do="route-leg" data-focus="${i}" aria-pressed="${i===focus}">${label}</button>`).join('')}</div>`:''}
    <div class="route-content">${routeGraphic(route,esc)}<ol>${list}</ol></div>
    <div class="route-eta"><strong>预计 ${eta} ${joint?'全部送达':'送达'}</strong><span>按 ${departure} 出发 · 含取餐 ${pickupMinutes} 分钟</span></div>
    <p class="route-note">${joint?'各段沿校园道路走最短路线，每次中途交付留 1 分钟。':'沿虚拟校园道路走最短路线 · '}交接以双方确认的时间为准</p>
  </section>`
}

function terms() {
  const {item,pickup,place,deadline,meal,fee}=s.draft
  const meet=s.terms?.meet_at.slice(11,16)
  return `<div class="ticket">
    ${s.group?.length>1?`<div class="bundle-tag">合接 ${s.group.length} 单 · 本单委托人 ${name(requester())} · 分单确认和结算</div>`:''}
    <div class="row"><strong>${esc(item)}</strong><strong>${meal+fee} 积分</strong></div>
    <div class="row route">${route&&!route.arrivals?'':`<span>${icon('pin')}${esc(pickup)} ${icon('arrow')} ${esc(place)}</span>`}
    <span>餐费 ${meal} ＋ 跑腿 ${fee}</span></div>
    ${meet&&mine()?`<div class="route">${icon('pin')}按 ${s.time} 出发，预计 ${s.terms.eta.slice(11,16)} 送达</div>`:''}
    <div class="route">${icon('clock')}${meet?(s.confirmed.length===2?'约定 ':'提议 ')+meet+' 见面 · ':''}${deadline} 前送达</div>
  </div>`+(route?routeCard():'')
}
function quote(id) {
  return `<div class="quote">${avatar(id)}<div><strong>${name(id)}的豚豚</strong>
    <p>${esc(s.events.findLast(e=>e.type==='ask_owner')?.data.text)}</p></div></div>`
}
function tripBoard(preview){
  const group=groups[0]
  const n=group.length
  const total=group.reduce((sum,o)=>sum+o.draft.meal+o.draft.fee,0)
  const fees=group.reduce((sum,o)=>sum+o.draft.fee,0)
  const eta=o=>o.terms?.eta.slice(11,16)??route?.arrivals.get(o.task)??''
  const sorted=group.slice().sort((a,b)=>eta(a).localeCompare(eta(b))||a.requester.localeCompare(b.requester))
  const rows=sorted.map(o=>{
    const d=o.draft
    const info=`${avatar(o.requester)}<span class="order-info"><b>${name(o.requester)} · ${esc(d.item)}</b>
      <span>${esc(d.pickup)} → ${esc(d.place)}</span>
      <small>${eta(o)?'预计 '+eta(o)+' 送达 · ':''}${d.deadline} 前</small></span>
      <span class="order-cost"><b>${d.meal+d.fee} 积分</b>
      ${preview?`<small>餐费 ${d.meal} <span>＋</span> <span>跑腿 ${d.fee}</span></small>`:`<small>${o.phase==='confirm'&&o.confirmed.includes(account)?'等对方确认':actionLabels[o.phase]}</small>`}</span>`
    return preview?`<div class="member">${info}</div>`:
      `<button class="member" data-do="task" data-task="${o.task}" aria-pressed="${s===o}">${info}${icon('next')}</button>`
  }).join('')
  const summary=route?.arrivals?`<div class="trip-path">
    <span>${route.stops.map(p=>esc(p.name)).join(' → ')}</span>
    <div class="row"><span>${route.total} 米 · 约 ${route.minutes} 分钟</span>
    <button class="link" data-do="route">看路线图${icon('next')}</button></div></div>`:''
  return `<section class="bundle trip-board" aria-label="顺路合并订单">
    <div class="row trip-total"><strong>顺路合并 · ${n} 单</strong><span>共 <b>${total}</b> 积分 · 跑腿 ${fees} 积分</span></div>
    ${rows}${preview?summary:'<small>点击上方订单，分别确认费用、见面和取餐。</small>'}
  </section>`
}
function mergedInvitation(){
  const n=groups[0].length
  return title('已合并顺路邀请','<button class="link" data-do="split">拆开订单</button>')+
    tripBoard(true)+sharedNotes()+`<p class="sub${route?'':' warning'}">${route?
      '还未接单。一起接单后，请与每位同学分别确认费用和见面时间。':
      '合送时间不足，无法在各单截止前 5 分钟到达。请拆开订单分别答复。'}</p>
    <div class="row actions"><strong>${name(account)}本人答复</strong>
      <div class="buttons"><button data-do="decline" class="secondary">全部婉拒</button>
      <button class="primary" data-do="accept" ${route?'':'disabled'}>一起接 ${n} 单</button></div>
    </div>`
}
function agentSummary(){
  const events=s.events.filter(e=>e.rev===s.rev)
  const received=events.filter(e=>e.type==='invite')
  const priority={policy:1,canteen:2,food:3,unavailable:4,dorm:5}
  const rejected=events.filter(e=>e.type==='reject'&&e.data.source==='agent')
    .sort((a,b)=>priority[a.data.code]-priority[b.data.code])
  const rows=rejected.map(e=>{
    const id=e.from.slice(-1)
    return `<button class="reject-row" data-do="wire" data-receipt="${e.id}" data-rejected="${id}">
      ${avatar(id)}<span><b>${name(id)}的豚豚</b><small>${esc(e.data.reason)}</small></span>
      <code>reject</code>${icon('next')}</button>`
  })
  const example=s.phase==='invited'&&events.find(e=>e.type==='eligible'&&s.invited.includes(e.from.slice(-1))&&!s.declined.includes(e.from.slice(-1)))
  return `<section class="agent-summary" aria-label="A2A 筛选结果">
    <div class="row"><strong>A2A · 累计联系 ${received.length} 位</strong>
    ${example?`<button class="link" data-do="wire" data-receipt="${example.id}">通过回执 ${icon('code')}</button>`:''}</div>
    <p>每轮最多 3 位 · ${rejected.length} 条超时或退回</p>
    ${rows[0]??''}
    ${rows.length>1?`<details><summary>查看其余 ${rows.length-1} 条拒绝原因</summary>${rows.slice(1).join('')}</details>`:''}
  </section>`
}
async function showWire(id){
  const receipt=s.events.find(e=>e.id===id)
  const invite=s.events.find(e=>e.type==='invite'&&e.id===receipt?.data.replyTo)
  if(!invite||!mine())return
  let request,reply
  try{
    const {inviteRequest}=await import('./a2a.js')
    request=inviteRequest(invite)
    const response=await fetch('/api/demo/a2a',{method:'POST',
      headers:{'Content-Type':'application/json','X-Demo-Owner':view.actor},body:JSON.stringify(request)})
    reply=await response.json()
    const initial=reply.result?.parts?.[0]?.data
    if(!response.ok||reply.id!==invite.id||initial?.data?.replyTo!==invite.id||
      initial.from!==invite.to||initial.to!==invite.from)throw Error()
  }catch{
    notify('未能读取本版 A2A 回执，请刷新后再试。')
    return
  }
  if(!s.events.some(e=>e.id===id&&e.rev===s.rev))return
  const code=value=>`<pre>${esc(JSON.stringify(value,null,2))}</pre>`
  const recipient=name(invite.to.slice(-1))
  popup('A2A 消息 · '+recipient+'的豚豚',`<div class="wire">
    <p>${name(requester())}的豚豚 → ${recipient}的豚豚 · ${esc(receipt.data.reason??'符合规则，已转交主人')}</p>
    <p>JSON-RPC · message/send · <a class="quiet-link" href="/.well-known/agent-card.json" target="_blank" rel="noopener">Agent Card</a></p>
    ${reply.result.messageId!==receipt.id?'<h3>规则调整后的拒绝</h3>'+code(receipt):''}
    <h3>首次筛选回执</h3>${code(reply)}
    <h3>原始邀请</h3>${code(request)}</div>`)
}
function invitation() {
  if(mine()){
    const count=s.invited.length
    return title('第 '+s.round+' 轮 · 正在邀请',edit())+`
      <p class="speech">${s.style} · ${esc(s.events.findLast(e=>e.type==='match')?.data.text)}</p>
      ${agentSummary()}
      <p class="sub">${count-s.declined.length} 人待回复 · ${s.declined.length} 人已婉拒。第一位接单后，其他邀请自动结束。</p>
      ${terms()}
      <div class="timeout"><small>每轮 120 秒 · 最多 8 分钟</small><button class="link" data-do="skip">模拟本轮超时</button><button class="link" data-do="expire">模拟整单超时</button></div>
      <div class="push-heading"><b>已转交主人</b><span>打开账号可演示本人回复</span></div>
      <div class="push-list">${s.matches.map(m=>`<div class="push-row" data-pushed="${m.id}">
        ${avatar(m.id)}<div><b>${name(m.id)} · <a class="quiet-link" href="/${accountNumber(m.id)}">/${accountNumber(m.id)}</a></b>
        <p>预计 ${m.eta} 送达 · ${m.reason}</p></div>
        ${s.declined.includes(m.id)?'<span class="status muted">已婉拒</span>':`<button class="link" data-do="open-account" data-id="${m.id}" aria-label="查看${name(m.id)}收件箱">查看页面${icon('next')}</button>`}
      </div>`).join('')}</div>`
  }
  const m=s.matches.find(m=>m.id===account)
  const group=groups[0],n=group.length
  if(mixed(group))return mergedInvitation()
  const per=s.draft.meal+s.draft.fee
  const bundle=n>1?`<div class="bundle"><div class="row"><strong>同款合并 · ${n} 单</strong><b>共 ${per*n} 积分</b></div>
    <p>${esc(s.draft.item)} × ${n} 单 · 同一取餐点和交付点</p>
    ${group.map(o=>`<div class="row member"><span>${name(o.requester)} /${accountNumber(o.requester)}</span><span>${per} 积分 · 跑腿 ${s.draft.fee} 积分</span></div>`).join('')}
    <small>下方是每单的约定。合接后请逐单确认费用、见面和取餐。</small></div>`:''
  return title(n>1?'豚豚筛出 '+n+' 笔相同的带饭邀请':name(requester())+'的豚豚发来邀请')+`
    <p class="checked-by">${icon('shield')}${name(account)}的豚豚已核对课表、路线和接单规则，等你答复。</p>
    ${bundle}${sharedNotes()}${detour(m)}
    <p class="sub">预计你在${esc(places[m.spot].name)}，沿路走 ${m.distance} 米去取餐，取餐后再走 ${m.delivery} 米。按 ${s.time} 出发，含取餐约 ${m.minutes} 分钟，预计 ${m.eta} 送达。${m.preferred?'符合你的餐品偏好。':''}</p>
    ${terms()}${n===1?quote(account):''}
    <div class="row actions"><strong>${name(account)}本人答复</strong>
      <div class="buttons"><button data-do="decline" class="secondary">${n>1?'全部婉拒':'拒绝接单'}</button>${primary('accept',n>1?'一起接 '+n+' 单':'愿意接单',false)}</div></div>
    <a class="delegate-link" href="#auto">${view.desk.auto.enabled?'查看豚豚未代接的原因':'让豚豚按我的条件接单'} →</a>
    ${view.canStart?'<button data-do="copy-order" class="link copy-order">我也发一份同款</button>':''}`
}
const cancelAccepted=()=>'<button class="link cancel-accepted" data-do="withdraw">取消订单</button>'
function acceptedNotice(){
  if(!s.auto)return ''
  const ownerText=mine()?'对方豚豚已代接 · 已停止其他邀请':'我的豚豚已代接 · 符合时段、费用、路程与隐私规则'
  const next=s.phase==='agreed'?'双方已确认交接。':s.confirmed.includes(account)?'你已确认，等待对方。':'费用与见面仍需本人确认。'
  return `<div class="auto-win"><b>${ownerText}</b><p>${next}取餐前可取消订单。</p></div>`
}
function confirmCard(id) {
  const ok=s.confirmed.includes(id)
  return `<section class="decision" data-owner="${id}">
    <div class="who">${avatar(id)}${name(id)} · ${id===requester()?'委托人':'接单人'} ${accountNumber(id)}</div>
    ${ok?`<p data-confirmed>${icon('check')}已确认费用和见面</p>`:`
      <label><input type="checkbox" name="points">${id===requester()?'确认结算':'确认收取'} ${s.terms.total} 积分</label>
      <label><input type="checkbox" name="meet">同意上述时间地点见面</label>
      <button data-do="confirm" class="primary" disabled>${name(id)}本人确认</button>`}
    </section>`
}
function confirmation() {
  const helper=s.candidate
  const other=partner()
  const proposal=s.events.findLast(e=>e.type==='propose')?.data.text
  const response=s.events.findLast(e=>e.type==='terms_checked')?.data.text
  const message=s.confirmed.length?`等待${name(s.confirmed[0]===requester()?helper:requester())}本人确认，暂未约定见面。`:
    route?'已接单，路线图已送达。双方确认费用和见面安排后再出发。':
    '等双方本人逐项确认。'
  return title('双方核对交接安排',mine()?edit():cancelAccepted())+acceptedNotice()+
    `<div class="speech exchange" role="group" aria-label="本单协商">
      <p><b>${name(helper)}的豚豚</b><span>${esc(proposal)}</span></p>
      <p><b>${name(requester())}的豚豚</b><span>${esc(response)}</span></p>
    </div><p class="sub">${message}</p>${terms()}
    <div class="pair">${confirmCard(account)}<section class="decision counterpart"><div class="who">${avatar(other)}${name(other)} · 对方</div>
      <p>${s.confirmed.includes(other)?'已确认费用和见面':'待本人确认'}</p>${openLink(other,'打开'+name(other)+'账号')}</section></div>`
}
function handover() {
  const delivered=s.phase==='delivered'
  const waitingPickup=s.phase==='agreed'
  const id=delivered?requester():s.candidate
  const titleText=delivered?'已送达，等待收货':waitingPickup?'双方已确认，等待取餐':'已取餐，正在配送'
  const action=delivered?primary('receive','确认收货并扣 '+s.terms.total+' 积分',false):
    waitingPickup?primary('pickup','确认取餐',false):primary('deliver','我已送达')
  const tip=delivered?'拿到餐品后，请委托人确认收货并结算虚拟积分。':
    waitingPickup?`请${name(id)}在${esc(s.terms.pickup)}拿到${esc(s.terms.item)}后点击确认。`:
    `${name(id)}已确认取餐，请送至${esc(s.terms.place)}后再报告送达。`
  return title(titleText,waitingPickup?(mine()?edit():cancelAccepted()):'')+(waitingPickup?acceptedNotice():'')+`<p class="sub">${tip}</p>`+terms()+`
    <div class="row actions"><div class="who">${avatar(id)}${name(id)} /${accountNumber(id)}</div>
    ${id===account?action:`<div class="buttons">${openLink(id,'打开'+name(id)+'账号')}</div>`}</div>`
}
function reviewCard(id) {
  const score=s.ratings[id]
  return `<form class="decision rating" data-owner="${id}">
    <div class="who">${avatar(id)}${name(id)} 评价 ${name(id===requester()?s.candidate:requester())}</div>
    ${score?`<div data-rated><div class="stars">${'★'.repeat(score.stars)}${'☆'.repeat(5-score.stars)}</div>
      <p>${esc(score.comment)||'已评价'}</p></div>`:`
      <div class="stars">${[1,2,3,4,5].map(i=>`<label><input required type="radio" name="stars" value="${i}" aria-label="${i} 星"><span aria-hidden="true">★</span></label>`).join('')}</div>
      <select name="comment" aria-label="评价留言">${view.desk.comments.map(t=>`<option value="${t}">${t||'选择短评（可选）'}</option>`).join('')}</select>
      <button class="primary">提交评价</button>`}
  </form>`
}
function review() {
  const done=s.phase==='done'
  const other=partner()
  const peer=s.ratings[other]
  return title(done?'互评完成，谢谢搭把手！':'已收货，给对方评个星吧')+`
    <p class="sub">${esc(s.draft.item)} · ${name(requester())} −${s.terms.total} 积分，${name(s.candidate)} ＋${s.terms.total} 积分。虚拟积分已记账。</p>
    <div class="pair">${reviewCard(account)}<section class="decision counterpart"><div class="who">${avatar(other)}${name(other)} · 对方评价</div>
      ${peer?`<div class="stars">${'★'.repeat(peer.stars)}${'☆'.repeat(5-peer.stars)}</div><p>${esc(peer.comment)||'已评价'}</p>`:`<p>等待对方本人评价</p>${openLink(other,'打开'+name(other)+'账号')}`}</section></div>
    ${done?`<div class="row actions"><button data-do="log" class="link">${icon('log')}回顾本单</button>${primary('next',view.multiple?'继续处理订单':'再来一单')}</div><p class="hint">积分和互评已存入本次演示的历史订单。</p>`:''}`
}

function idle() {
  const declined=s.declined.includes(account)
  const ended=s.invited.includes(account)&&!declined
  return title(declined?'本次已婉拒':ended?'本次邀请已结束':'暂时没有给你的邀请')+`
    <p class="sub">${declined?'其他收到邀请的同学仍可自行答复。':ended?'已有同学接单，感谢关注。':onLeave(person(account).rules,s.time)?'你正在请假，豚豚会自动拒绝时段重叠的邀请。':myLocation()?.busy?'你正在上课，豚豚不会打扰你。':'你的豚豚在线，收到互助邀请时本页会自动更新。'}</p>
    <div class="idle-account">${avatar(account)}<div><b>${name(account)}</b><p>${person(account).trait} · 偏好 ${person(account).preferences.join('、')}</p></div></div>
    ${declined||ended?`<div class="row actions"><span class="hint">本单无需你继续处理。</span><div class="buttons">${openLink(s.requester,'打开'+name(s.requester)+'账号')}</div></div>`:''}
    ${s.phase==='done'&&view.canStart?`<div class="row actions">${primary('start','继续发单')}</div>`:''}`
}

function status(id) {
  if(id===account&&onLeave(person(id).rules,s.time)&&id!==s.candidate&&id!==requester())return '请假中'
  if(s.declined.includes(id)) return '已婉拒'
  if(id!==requester() && id!==s.candidate) return s.invited.includes(id)?(s.phase==='invited'?'待答复':'已结束'):id===account&&myLocation()?.busy?'上课中':'在线'
  if(s.phase==='done') return '已互评'
  if(s.phase==='refunded')return '已退款'
  if(s.phase==='dispute')return '待复核'
  if(s.ratings[id]) return '已评价'
  if(s.phase==='confirm') return s.confirmed.includes(id)?'已确认':'待确认'
  return ({compose:'在线',draft:'核对中',invited:id===requester()?'等待中':'待回复',agreed:id===requester()?'等取餐':'待取餐',picked:id===requester()?'等送达':'配送中',
    delivered:id===requester()?'待收货':'已送达',review:'待评价',unmatched:'未匹配'})[s.phase]
}
function sidebar() {
  const online=view.people.filter(p=>p.online)
  const shown=[...new Set([account,requester(),s.candidate,...s.invited,'A','B','C','D'].filter(Boolean))].slice(0,3).map(person)
  return `<div class="row"><h2>在线豚豚 <small>${online.length}</small></h2>
    <button data-do="roster" class="link" aria-label="同学名册">全部 20 人${icon('next')}</button></div>
    <div class="friends">${shown.map(p=>`
      <div class="friend">
        <div class="portrait">${avatar(p.id)}</div>
        <div class="profile"><b>${p.name}</b><span>${p.id===account?'当前账号':p.id===requester()?'委托人':p.id===s.candidate && s.terms?'接单人':'账号'} /${accountNumber(p.id)}</span>
          <p>${p.id===account?esc(p.preferences.join('、')):'虚拟同学'}</p></div>
        <div class="friend-actions"><span class="status ${status(p.id)==='已婉拒'||status(p.id)==='上课中'?'muted':''}">${status(p.id)}</span>
        ${p.id===account?'':`<button data-do="open-account" data-id="${p.id}" class="link" aria-label="打开${p.name}账号">打开${icon('next')}</button>`}</div>
      </div>`).join('')}</div>
      <a class="to-map" href="/map">${icon('pin')}<span>${view.timetable?'校园地图与我的课表':'查看校园地图'}</span>${icon('next')}</a>`
}
// The browser validates addresses locally. Only aggregate availability leaves
// the server, and an earlier response must not replace a newer draft preview.
let audienceTimer, audienceRequest, audienceVersion=0
function stopAudiencePreview(){
  clearTimeout(audienceTimer)
  audienceVersion++
  audienceRequest?.abort()
  audienceRequest=null
}
function updateDraftConsent(form){
  form.querySelector('[type="submit"]').disabled=!$('#draft-warning').hidden||
    !form.elements.consentFee.checked||!form.elements.consentPlace.checked
}
function previewAudience(data) {
  const current=audienceVersion
  const label=$('#availability')
  const command={id:crypto.randomUUID(),task:s.task,rev:s.rev,type:'audience',data}
  audienceTimer=setTimeout(async()=>{
    if(current!==audienceVersion||!label.isConnected)return
    const request=audienceRequest=new AbortController()
    try {
      const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-Demo-Owner':view.actor},
        signal:request.signal,body:JSON.stringify(command)})
      if(!res.ok)throw Error()
      const {count,earliest}=await res.json()
      if(current!==audienceVersion)return
      label.textContent=count?`预计 ${count} 人可送 · 预计最早 ${earliest} 送达`:'预计无人能送，建议调整时间或交付点。'
    }catch{
      if(current===audienceVersion)label.textContent='暂时无法预估，发单时由豚豚核对。'
    }finally{
      if(audienceRequest===request)audienceRequest=null
    }
  },150)
}
function updateInputs() {
  stopAudiencePreview()
  if($('#count')) {
    const text=$('#stage textarea').value
    $('#count').textContent=text.length+' / 240'
    for(const btn of document.querySelectorAll('.compose-actions .buttons button')) btn.disabled=!text.trim()
  }
  const form=$('#draft')
  if(!form) return
  const data=requirements(form)
  const missing=Object.keys(fields).filter(k=>data[k]===null)
  const {meal,fee,deadline}=data
  const sum=meal===null||fee===null?null:meal+fee
  const messages=[]
  const invalidFee=['meal','fee'].some(k=>form.elements[k].value && data[k]===null)
  if(invalidFee) messages.push('费用须为非负整数。')
  else if(missing.length) messages.push('请补充'+missing.map(k=>fields[k]).join('、')+'。')
  if(deadline && mins(deadline)<mins(s.time)+10) messages.push('截止时间须比模拟发单时间 '+s.time+' 晚至少 10 分钟。')
  $('#audience').textContent=''
  const {limits,wallet,dorm}=view.desk
  if(!messages.length && sum<=limits.single){
    try{
      const route=routeFor(data,account,places)
      if(route.gender&&!dorm)messages.push('你已禁止披露楼栋，请改选公共交接点。')
      $('#audience').innerHTML=`<strong id="availability">正在预估可送人数…</strong> · ${route.gender?'限'+route.gender+'生接单':'公共交付点'}<br>${esc(places[route.pickup].name)} → ${esc(places[route.drop].name)}，送餐段 ${route.delivery} 米 · <a href="/map">查看地图</a>`
      previewAudience(data)
    }catch(e){messages.push(e.message)}
  }
  if(sum>limits.single) messages.push('合计超过单笔上限 '+limits.single+' 积分，请调整费用。')
  else if(sum+wallet.reserved>wallet.balance) messages.push('订单预算超过余额，请调整费用。')
  else if(sum+wallet.reserved+wallet.spent>limits.daily)messages.push('超过当日限额，请调整费用。')
  $('#approve-fee').textContent='我同意本单预算 '+(sum??'—')+' 积分，现在冻结跑腿费 '+(fee??'—')+' 积分'
  $('#approve-place').textContent='仅向分轮获邀者披露 '+(data.pickup||'取餐点')+' → '+(data.place||'交付点')
  for(const k of Object.keys(fields)) {
    const input=form.elements.namedItem(k)
    input.setAttribute('aria-invalid',String(data[k]===null || !input.validity.valid || (input.type==='number' && sum>limits.single)))
  }
  $('#field-count').textContent='已填 '+(6-missing.length)+' / 6 项'
  $('#draft-warning').textContent=messages.join(' ')
  $('#draft-warning').hidden=!messages.length
  $('#request-json').textContent=JSON.stringify(data,null,2)
  $('#total').innerHTML=sum===null?'待补全费用':`合计 <b>${sum}</b> 积分`
  $('#total').classList.toggle('warning',sum>limits.single)
  updateDraftConsent(form)
}
function render(result,phase=result.order.phase) {
  // Preserve the other owner's unfinished form only for this exact version and step.
  const preserve=s && result!==view && s.task===result.order.task && s.phase===result.order.phase &&
    (result.order.events.at(-1)?.type==='campus'||s.events.length===result.order.events.length&&s.rev===result.order.rev)
  const previous=preserve ? $('#stage').dataset.phase:null
  if(previous==='compose'&&!s.text&&$('#stage textarea')?.value===example(s.time)) $('#stage textarea').value=example(result.order.time)
  if(previous==='compose'||previous==='draft') phase=previous
  const sameRevision=s && s.task===result.order.task && s.rev===result.order.rev
  if(!sameRevision&&$('#draft'))for(const box of document.querySelectorAll('#draft input[type=checkbox]'))box.checked=false
  const unchanged=sameRevision && s.phase===phase
  const pending=unchanged ? [...document.querySelectorAll('.decision[data-owner]')].filter(card=>{
    const id=card.dataset.owner
    return !result.order.confirmed.includes(id) && phase==='confirm' ||
      !result.order.ratings[id] && phase==='review'
  }) : []
  const cancelButton=modal.open&&modal.querySelector('[data-do=cancel-ok]')
  if(s&&s.task!==result.order.task&&modal.open&&!cancelButton)modal.close()
  if(s&&s.task!==result.order.task&&phase==='compose')sampleIndex=0
  view=result
  s=view.order
  setHome(account,person(account).building)
  places={...base,...s.addresses}
  groups=offerGroups()
  const preview=waiting(s)&&mixed(groups[0])
  const together=onTrip(s)&&groups[0].length===s.group.length&&
    ['confirm','agreed','picked','delivered'].includes(s.phase)
  const before=route
  route=preview||together?alongTrip(groups[0],account,places):deliveryRoute(s,account)
  if(modal.querySelector('.delivery-route') && (!route||!sameRevision||
    before?.stops.map(p=>p.tasks).flat().join()!==route.stops.map(p=>p.tasks).flat().join())){
    modal.close()
    modal.replaceChildren()
  }
  $('.weekday b').textContent=s.time
  const me=person(account)
  const filters=me.rules?[...me.rules.blockedCanteens.map(n=>'不去'+n),...(me.rules.onlyPreferred?['只接偏好餐品']:[])]:[]
  renderPersonal(me,filters)
  $('#account').innerHTML=`<div class="who">${avatar(account)}<span><b>${me.name}</b> <small>当前账号 /${accountNumber(account)}</small></span></div>
    ${me.bio?'<button data-do="personal" class="link my-profile">个人资料'+icon('next')+'</button>':''}
    <a href="#auto" class="auto-link">${view.desk.auto.enabled?'豚豚代接 · 已开启':'让豚豚帮我接单'}</a>
    <a class="account-balance" href="#13">可用 ${view.desk.wallet.available} 分</a>
    ${me.rules?`<button class="rules-link" data-do="rules" aria-label="接单规则">${icon('shield')}接单规则<span>${filters.length?esc(filters.join('、')):'按课表、宿舍和时间筛选'}</span>${icon('next')}</button>`:''}`
  $('[data-do="reset"]').hidden=view.multiple||view.hasHistory||!!s.requester&&!mine()||['picked','delivered','review','done','dispute','refunded','idle'].includes(s.phase)
  $('[data-do="log"]').hidden=!!s.requester&&!mine()&&account!==s.candidate&&!pendingInvite()
  $('#mode').textContent=view.mode==='mock'?'模拟响应 · 0 消耗':'云端解析可用'
  $('#mode').classList.toggle('cloud',view.mode==='cloud')
  // 争议或退款只能标记实际走过的步骤，不能把未发生的收货和互评打勾。
  const interrupted=['dispute','refunded'].includes(phase)
  const pos=interrupted?(s.events.some(e=>e.rev===s.rev&&e.type==='deliver')?5:4):position[phase]
  $('#steps').innerHTML=stages.map((label,i)=>{
    const status=pos!==i?label:phase==='dispute'?'争议':phase==='refunded'?'退款':phase==='unmatched'?'解冻':label
    return `<li class="${pos===i?'active':pos>i?'past':''}"${pos===i?' aria-current="step"':''}><span aria-hidden="true">${pos>i?icon('check'):i+1}</span>${status}</li>`
  }).join('')
  taskSwitch()
  const content={compose,draft,invited:invitation,confirm:confirmation,agreed:handover,picked:handover,delivered:handover,
    unmatched:()=>{
      const result=s.events.findLast(e=>e.type==='unmatched')?.data
      const heading=result?.cause==='withdrawn'?'接单人已取消订单':result?.cause==='revoked'?'授权已撤回':'暂时无人接单'
      return title(heading,edit())+'<p class="sub">'+esc(result?.reason)+'</p>'+terms()+agentSummary()
    },
    dispute:()=>title('已转模拟人工复核')+terms()+'<p>冻结保留，裁定前不能收货或结算。</p><a href="#dispute">查看争议进度 →</a>',
    refunded:()=>title('复核完成 · 已退款')+terms()+primary('next','继续处理订单'),
    review,done:review}
  const involved=s.phase!=='idle'&&(!s.requester||mine()||account===s.candidate||pendingInvite())
  $('#steps').hidden=!involved
  if(!preserve||!['compose','draft'].includes(previous)){
    const overview=onTrip(s)&&groups[0].length>1?tripBoard(false):''
    $('#stage').innerHTML=overview+(involved?content[phase]:idle)()
    if(['picked','delivered'].includes(phase))$('#stage').insertAdjacentHTML('beforeend','<button class="link" data-do="dispute">交接有问题，发起争议</button>')
    if(['review','done','unmatched','confirm','agreed','picked','delivered'].includes(phase)&&involved)
      $('#stage').insertAdjacentHTML('beforeend','<a class="diary-link" href="#16">打开本单日记 →</a>')
  }
  if(cancelButton){
    const target=cancelTarget(cancelButton)
    if(!target||target.phase!==cancelButton.dataset.phase&&!(cancelButton.dataset.phase==='confirm'&&target.phase==='agreed')){
      modal.close()
      notify(target?.phase==='picked'?'已确认取餐，无法直接取消。交接有问题可发起争议。':'订单已变化，请重新查看。')
    }
  }else if(modal.open && !mine() && !pendingInvite() && account!==s.candidate) modal.close()
  for(const card of pending) {
    $('#stage .decision[data-owner="'+card.dataset.owner+'"]')?.replaceWith(card)
  }
  $('#stage').dataset.phase=involved?phase:'idle'
  $('#side').innerHTML=sidebar()
  if($('#draft')){
    const options=rows=>rows.map(p=>`<option>${esc(p.name)}</option>`).join('')
    $('#options-place').innerHTML=options(Object.values(places).filter(p=>!p.gender||p.gender===me.gender))
    $('#options-pickup').innerHTML=options(Object.keys(places).filter(id=>id.startsWith('F')).map(id=>places[id]))
  }
  updateInputs()
  showTab()
}

function eventLabel(e) {
  const who=e.from.split(':')[1]
  const actor=who?name(who):'系统'
  const d=e.data
  switch(e.type) {
    case 'copy': return actor+'复制了同款需求，等待核对后发单'
    case 'parse': return actor+'提交任务原话（仅本人可见）'
    case 'draft': return '豚豚整理好任务卡，交给主人核对'
    case 'campus': return 'addresses' in d?actor+(d.addresses?'导入 '+d.addresses+' 个地址':'清空导入地址'):actor+'更新模拟课表或时间 · '+d.time
    case 'match': return actor+'授权逐轮披露交接点 · '+d.text
    case 'auto': return actor+'的豚豚按授权代接，停止其他邀请'
    case 'withdraw': return actor+'本人取消接单，交接确认已失效'
    case 'freeze': return '冻结跑腿费 '+d.fee+' 积分'
    case 'refund': return d.reason
    case 'dispute': return '提交争议 · '+d.reason
    case 'resolve': return '模拟人工裁定'+d.decision
    case 'invite': return actor+'的豚豚 → '+name(e.to.slice(-1))+'的豚豚 · invite'
    case 'eligible': return actor+'的豚豚核验通过 · 预计 '+d.match.eta+' 送达'
    case 'ask_owner': return actor+'的豚豚询问主人 · '+d.text
    case 'reject': return actor+'的豚豚返回 reject · '+d.reason
    case 'reply': return actor+(d.accept?' 愿意接单':' 拒绝了本次邀请')
    case 'terms_checked': return actor+'的豚豚 · '+d.text
    case 'propose': return actor+' 提议 '+d.meet_at.slice(11,16)+' 在'+d.place+'见面，共 '+d.total+' 积分'
    case 'confirm': return actor+' 确认费用和见面条件'
    case 'edit': return actor+'撤回本版条件，原确认已失效'
    case 'unmatched': return d.reason
    case 'pickup': return actor+' 在'+d.pickup+'确认取到'+d.item
    case 'deliver': return actor+' 报告已送达'
    case 'receive': return actor+' 确认收货'
    case 'transfer': return name(d.payer)+'转给'+name(d.recipient)+' '+d.points+' 虚拟积分'
    case 'rate': return actor+' 给'+name(d.target)+'评了 '+d.stars+' 星'
    default: return e.type
  }
}
function popup(label,body) {
  const refresh=modal.open
  modal.innerHTML=title(label,`<button data-do="close" aria-label="关闭">${icon('close')}</button>`)+body
  modal.querySelector('h2').id='dialog-title'
  if(!refresh) modal.showModal()
  else (modal.querySelector('.tools button')||modal.querySelector('[data-do="close"]')).focus({preventScroll:true})
  modal.scrollTop=0
}
function askToCancel(order) {
  if(!order)return notify('订单已更新，请重新查看。')
  const helper=order.candidate===account
  const held=['invited','confirm','agreed'].includes(order.phase)
  const item=order.draft?.item
  const subject=helper?'你接下的订单':'你发布的订单'
  const effect=held?`此次交接和已有确认将失效，${helper?'委托人':'你'}的 ${order.draft.fee} 积分跑腿费会自动解冻，不收取餐费。`:
    order.phase==='unmatched'?'本单担保已解除，关闭后不能从原单重新发布。':'这份草稿将被移除。'
  const policy=order.auto&&helper&&view.desk.auto.enabled?'豚豚仍会按你的授权接新单。':''
  const action=order.phase==='unmatched'?'关闭本单':'取消订单'
  popup(action,`<p>${held?subject:'本单'} · ${esc(order.task)}</p>${item?`<p><b>${esc(item)}</b></p>`:''}
    <p class="cancel-note">${effect}其他订单不受影响。${policy}</p>
    <div class="buttons"><button class="secondary" data-do="close">返回</button>
    <button class="primary" data-do="cancel-ok" data-ref="${ref(order)}" data-phase="${order.phase}" data-helper="${helper}">确认${action}</button></div>`)
}
function cancelTarget(button){
  const role=button.dataset.helper==='true'?'candidate':'requester'
  return orders().find(o=>ref(o)===button.dataset.ref&&o[role]===account)
}
async function cancelOrder(button) {
  const order=cancelTarget(button)
  const helper=button.dataset.helper==='true'
  modal.close()
  if(!order)return notify('订单已变化，请重新查看。')
  if(['picked','delivered','dispute','review','done','refunded'].includes(order.phase))
    return notify('已确认取餐，无法直接取消。交接有问题可发起争议。')
  const result=await send(account,helper?'withdraw':'cancel',{},crypto.randomUUID(),order)
  if(result)notify(['confirm','agreed','invited'].includes(order.phase)?
    '已取消订单，跑腿费已解冻。':order.phase==='unmatched'?'已关闭本单。':'已取消本单。')
}
async function replayReceipt() {
  const receipt=s.events.find(e=>e.type==='receive')
  if(!receipt || receipt.task!==s.task || receipt.rev!==s.rev) return
  const before=s.balances
  const after=await send(account,'receive',{},receipt.id)
  if(!after || !$('#replay-result')) return
  const same=Object.keys(before).every(k=>after.balances[k]===before[k])
  const count=after.events.filter(e=>e.type==='transfer').length
  $('#replay-result').textContent= same && count===1 ? '已重放 · 仍只有 1 笔记账' : '余额或笔数异常，请检查记录'
}
function logs(json=false) {
  const rows=s.events.map(e=>`<li><small>v${e.rev} · <time datetime="${esc(e.at)}">${new Date(e.at).toLocaleTimeString('zh-CN',{hour12:false})}</time></small><span>${esc(eventLabel(e))}</span></li>`)
  popup('消息记录',`<div class="row tools"><code>${s.task}</code>
    <button class="link" data-do="${json?'log':'json'}">${icon(json?'log':'code')}${json?'查看进度':'查看 JSON'}</button></div>
    ${!json && mine() && s.events.some(e=>e.type==='receive')?`<div class="replay">
      <div class="row"><b>收货核验</b><button class="link" data-do="replay">${icon('refresh')}重放收货消息</button></div>
      <p id="replay-result" aria-live="polite">用原消息编号再次提交，核对余额和记账笔数。</p>
    </div>`:''}
    ${json?`<pre>${esc(JSON.stringify(s.events,null,2))}</pre>`:rows.length?`<p class="sub">按发生顺序排列 · 本机时间</p><ol class="log">${rows.join('')}</ol>`:'<p>生成任务卡后，消息会出现在这里。</p>'}`)
}
function roster() {
  popup('同学名册',`<p class="sub">共 20 位虚拟同学，当前 ${view.people.filter(p=>p.online).length} 位在线。点击账号地址可在本页切换，或打开独立页面。</p>
    ${view.people.map(p=>`<div data-student class="row student"><b>/${accountNumber(p.id)} · ${p.name}</b>
      <span>${p.id===account?p.trait:'虚拟同学'}</span><span>${status(p.id)}</span>
      <small class="${p.online?'':'muted'}">${p.online?'在线':'离线'}</small><div class="student-pref">${p.id===account?esc(p.preferences.join("、")):""}
      ${p.id===account?' · 当前账号':`<span><a href="/${accountNumber(p.id)}" class="quiet-link">切换</a> <button class="link" data-do="open-account" data-id="${p.id}">打开页面${icon('next')}</button></span>`}</div></div>`).join('')}`)
}
const personalInput=$('#personal-text'),profilePreview=$('#profile-preview')
let profileRequest=0,preview=null
function focusProfile(text){
  if(text!==undefined){
    personalInput.value=text
    resetPreview()
  }
  personalInput.focus({preventScroll:true})
  $('#personal').scrollIntoView({block:'start'})
}
function resetPreview(){
  profileRequest++
  preview=null
  profilePreview.hidden=true
  profilePreview.replaceChildren()
  $('#profile-cloud').disabled=$('#profile-check').disabled=!personalInput.value.trim()
}
function renderPersonal(me,filters){
  if(!me.bio)return
  $('#personal').hidden=false
  $('#profile-cloud-hint').hidden=$('#profile-cloud').hidden=view.mode!=='cloud'
  if(preview&&(preview.task!==s.task||preview.rev!==s.rev))resetPreview()
  const custom=me.rules.custom
  const away=onLeave(me.rules,s.time)
  const classes=view.timetable?.rows??[]
  const hereNow=myLocation()
  const state=away?'请假中':!hereNow?'在线':hereNow.busy?'上课中':'空闲'
  const slots=classes.map(r=>{
    const active=r.start<=s.time&&s.time<r.end
    const overlap=custom.some(c=>c.kind==='leave'&&c.start<simDate+'T'+r.end&&c.end>simDate+'T'+r.start)
    return `<li class="${active?'now':''}"><time>${r.start}–${r.end}</time>
      <span>${esc(r.course)}${overlap?'<small>与请假重叠</small>':''}</span><small>${esc(r.place)}</small></li>`
  }).join('')
  const reminders=custom.map(r=>`<li class="${r.kind==='leave'?'leave':''}"><span>${esc(r.label)}</span>
    <button data-remove-rule="${esc(r.label)}" aria-label="移除${esc(r.label)}">移除</button></li>`).join('')
  $('#bio').innerHTML=`<div class="row bio-title"><h3>个人简介 <small>Bio</small></h3>
    <button class="link" data-say="简介改成${esc(me.bio)}">${icon('pen')}编辑简介</button></div>
    <div class="bio-owner">${avatar(account)}<div><b>${me.name} <small>/${number}</small></b>
    <p>${me.gender}宿${me.building}栋 · ${me.trait}</p></div>
    <span class="status${away||hereNow?.busy?' muted':''}">${state}</span></div>
    <p class="bio-intro">${esc(me.bio)}</p>
    <div class="bio-prefs"><b>餐品喜好</b>${me.preferences.map(k=>`<span>${esc(k)}</span>`).join('')}</div>
    <div class="row bio-title"><h3>今日课表 <small>仅本人可见</small></h3>${view.timetable?`<a href="/map">调整课表${icon('next')}</a>`:''}</div>
    ${!view.timetable?'<p class="hint">演示其他角色时，课程和上课地点会隐藏。</p>':slots?`<ul class="bio-classes">${slots}</ul>`:'<p class="hint">今天没有课程。</p>'}
    <div class="row bio-title"><h3>接单与请假</h3><button class="link" data-do="rules">食堂与餐品限制${icon('next')}</button></div>
    <ul class="bio-rules">${filters.map(text=>`<li>${esc(text)}</li>`).join('')}${reminders}</ul>
    ${!filters.length&&!reminders?'<p class="hint">按课表、宿舍和送达时间筛选。</p>':''}`
}
async function previewProfile(data){
  if(busy)return
  resetPreview()
  const seq=profileRequest,task=s.task,rev=s.rev
  const cloud=data.source==='cloud'
  $('#profile-cloud').disabled=$('#profile-check').disabled=true
  profilePreview.hidden=false
  profilePreview.textContent=cloud?'云端正在整理这句话…':'豚豚正在核对规则…'
  try{
    const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-Demo-Owner':view.actor},
      body:JSON.stringify({id:crypto.randomUUID(),type:'profile_preview',task,rev,data})})
    const result=await response.json()
    if(seq!==profileRequest)return
    if(!response.ok)throw Error(result.error)
    if(task!==s.task||rev!==s.rev)throw Error('订单有变化，请重新预览。')
    preview={id:result.id,task,rev}
    profilePreview.innerHTML=`<strong>${cloud?'云端识别':'本地识别'} · 待确认</strong>
      <ul>${result.updates.map(line=>`<li>${esc(line)}</li>`).join('')}</ul>
      <small>${result.affected?`确认后将自动拒绝 ${result.affected} 笔待答复邀请。`:'当前没有需要退回的邀请。'}已接订单不受影响。</small>
      <div class="buttons"><button class="link" id="profile-cancel">取消</button>
      <button class="primary" id="profile-save">确认修改</button></div>`
    profilePreview.scrollIntoView({block:'nearest'})
  }catch(e){
    if(seq!==profileRequest)return
    profilePreview.innerHTML=`<span class="warning">${esc(e.message||'无法识别，请换个说法。')}</span>`
  }finally{
    if(seq===profileRequest)$('#profile-cloud').disabled=$('#profile-check').disabled=!personalInput.value.trim()
  }
}
personalInput.addEventListener('input',resetPreview)
$('#personal-form').addEventListener('submit',event=>{
  event.preventDefault()
  if(personalInput.value.trim())previewProfile({text:personalInput.value,source:'mock'})
})
$('#personal').addEventListener('click',async event=>{
  const btn=event.target.closest('button')
  if(!btn||busy)return
  if(btn.dataset.say!==undefined)focusProfile(btn.dataset.say)
  if(btn.dataset.removeRule){
    personalInput.value=''
    await previewProfile({remove:btn.dataset.removeRule})
  }
  if(btn.id==='profile-cloud'&&personalInput.value.trim())previewProfile({text:personalInput.value,source:'cloud'})
  if(btn.id==='profile-cancel')resetPreview()
  if(btn.id==='profile-save'&&preview){
    const seq=profileRequest
    const result=await send(account,'profile_apply',{previewId:preview.id,confirm:true})
    if(seq===profileRequest){
      if(result)personalInput.value=''
      resetPreview()
    }
    if(result)notify('个人资料已更新，豚豚已重新核对待答复邀请。')
  }
})
resetPreview()
function editRules(){
  const me=person(account)
  const options=Object.entries(places).filter(([id])=>id.startsWith('F'))
  popup(me.name+'的接单规则',`<form id="agent-rules">
    <p class="sub">你的豚豚会先检查宿舍限制、课表和送达时间，再按下面的规则决定是否问你。</p>
    <fieldset><legend>不去哪些食堂取餐</legend>
      ${options.map(([,p])=>`<label><input type="checkbox" name="skip" value="${esc(p.name)}" ${me.rules.blockedCanteens.includes(p.name)?'checked':''}>不去${esc(p.name)}</label>`).join('')}
    </fieldset>
    <label><input type="checkbox" name="strict" ${me.rules.onlyPreferred?'checked':''}>只接偏好餐品（${me.preferences.join('、')}）</label>
    <p class="hint">保存后，不符合规则的待答复邀请和新邀请将被自动拒绝。已接的订单和你自己发的单不受影响。</p>
    <div class="buttons"><button type="button" class="secondary" data-do="close">取消</button>
      <button type="submit" class="primary">保存接单规则</button></div>
  </form>`)
}
async function showHistory(){
  try{
    const res=await fetch(endpoint+'/history',{headers:{'X-Demo-Owner':view.actor}})
    if(!res.ok)throw Error()
    const rows=await res.json()
    popup('我的历史订单',`<div class="past-orders">${rows.map(o=>{
      const payer=o.requester===account
      const peer=payer?o.candidate:o.requester
      const t=o.terms
      const rating=id=>`<p>${id===account?'我的评价':'对方评价'} · ${o.ratings[id].stars} 星 ${esc(o.ratings[id].comment)}</p>`
      return `<details><summary><b>${esc(t.item)} · ${name(peer)}</b><strong>${payer?'−':'＋'}${t.total} 积分</strong></summary>
        <small>${o.task} · ${payer?'我委托':'我接单'}${o.groupSize>1?' · 合接 '+o.groupSize+' 单':''}</small>
        <p>${esc(t.pickup)} → ${esc(t.place)} · ${t.meet_at.slice(11,16)} 交接</p>
        ${rating(account)}${rating(peer)}
        <ol class="log">${o.events.map(e=>`<li>${esc(eventLabel(e))}</li>`).join('')}</ol></details>`
    }).join('')||'暂时没有完成的订单。'}</div>`)
  }catch{notify('暂时无法读取历史订单，请稍后重试。')}
}
document.addEventListener('input',event=>{
  if(event.target.closest('#campus,#console'))return
  if(event.target.closest('#draft')){
    if(event.target.type==='checkbox')return updateDraftConsent(event.target.form)
    for(const box of document.querySelectorAll('#draft input[type=checkbox]'))box.checked=false
  }
  const section=event.target.closest('.decision')
  if(section && !section.classList.contains('rating')) {
    section.querySelector('button').disabled=section.querySelectorAll(':checked').length!==2
  }
  if(!section) updateInputs()
})
document.addEventListener('submit',event=>{
  event.preventDefault()
  const form=event.target
  if(form.id==='agent-rules'){
    const data=new FormData(form)
    modal.close()
    send(account,'rules',{blockedCanteens:data.getAll('skip'),onlyPreferred:data.has('strict')}).then(result=>{
      if(result)notify('接单规则已保存，豚豚已重新核对待答复邀请。')
    })
  } else if(form.id==='draft') {
    if(!form.querySelector('[type="submit"]').disabled){
      stopAudiencePreview()
      const d=requirements(form)
      send(account,'match',{...d,approval:{freeze:d.fee,budget:d.fee+d.meal,location:d.place,pickup:d.pickup}})
    }
  } else if(form.matches('.rating')) {
    const rating=Object.fromEntries(new FormData(form))
    send(form.dataset.owner,'rate',{...rating,stars:Number(rating.stars)})
  }
})
document.addEventListener('click',event=>{
  const btn=event.target.closest('button[data-do]')
  if(!btn || busy || !s) return
  switch(btn.dataset.do) {
    case 'example':
      sampleIndex=(sampleIndex+1)%sample.length
      $('#stage textarea').value=example(s.time)
      updateInputs()
      break
    case 'back': render(view,'compose');break
    case 'cloud-help':
      popup('启用云端解析',`<p>云端可把一句求助整理成任务卡，也能把接单偏好和请假时间整理成待确认的设置。匹配、代接、积分和信用复核都在本机执行。</p>
        <p>在本项目目录打开终端，运行下方命令。按提示隐藏输入自己的接口密钥。Windows 可将 python3 换成 py -3。</p>
        <pre>python3 -B launcher.py --cloud --port 18711</pre>
        <p>以启动器打印的地址为准，各角色使用同一端口。仅点击云端解析时发送虚构需求，可能产生费用。请勿提交真实资料。</p>
        <p class="hint">仅在点击“云端生成任务卡”或“云端识别”时提交本次虚构原话，可能产生费用。网页无需填写密钥。</p>`)
      break
    case 'cloud-parse':
    case 'parse': send(account,'parse',{text:$('#stage textarea').value,source:btn.dataset.do==='cloud-parse'?'cloud':'mock'});break
    case 'copy-json': copyRequirements();break
    case 'edit':
      popup('修改任务',`<p>本次邀请与已有确认将失效。修改后需重新询问并由双方再次确认。</p>
        <div class="buttons"><button class="secondary" data-do="close">取消</button>${primary('edit-ok','撤回并修改',false)}</div>`)
      break
    case 'edit-ok': modal.close();send(account,'edit');break
    case 'open-account': openAccount(btn.dataset.id);break
    case 'merge': toggleMerge(btn.dataset.task);break
    case 'split': toggleMerge();break
    case 'task': render(selectTask(view,btn.dataset.task));break
    case 'start': send(account,'start');break
    case 'copy-order': send(account,'start',{copy:true});break
    case 'accept': reply(true);break
    case 'skip':
    case 'expire':send(account,'timeout',{round:s.round,final:btn.dataset.do==='expire'});break
    case 'withdraw':askToCancel(btn.dataset.task?orders().find(o=>o.task===btn.dataset.task):s);break
    case 'dispute':popup('发起争议','<p>提交后暂停收货，保持冻结，等待模拟人工裁定。</p><select id="dispute-reason"><option>未收到餐品</option><option>交接异常</option><option>餐品不符</option></select>'+primary('dispute-ok','提交争议',false));break
    case 'dispute-ok':{
      const reason=$('#dispute-reason').value
      modal.close()
      send(account,'dispute',{reason})
      break
    }
    case 'route':
      if(route) popup('配送路线图',routeCard(true))
      break
    case 'route-leg':
      if(route) {
        const panel=btn.closest('.delivery-route')
        panel.dataset.focus=btn.dataset.focus
        for(const tab of panel.querySelectorAll('[data-do="route-leg"]')) tab.setAttribute('aria-pressed',String(tab===btn))
      }
      break
    case 'decline': reply(false);break
    case 'confirm': {
      const card=btn.closest('[data-owner]')
      const id=card.dataset.owner
      if(card.querySelectorAll(':checked').length===2)
        send(id,'confirm',{[id===requester()?'pay':'receive']:s.terms.total,meet:true})
      break
    }
    case 'pickup': send(account,'pickup');break
    case 'deliver': send(account,'deliver');break
    case 'receive': send(account,'receive');break
    case 'roster': roster();break
    case 'personal': focusProfile();break
    case 'rules': editRules();break
    case 'wire': showWire(btn.dataset.receipt);break
    case 'history': showHistory();break
    case 'next': send(account,'next');break
    case 'cancel':askToCancel(s);break
    case 'cancel-ok':cancelOrder(btn);break
    case 'log': logs();break
    case 'replay': replayReceipt();break
    case 'json': logs(true);break
    case 'close': modal.close();break
    case 'reset':
      popup('重新演示',`<p>放弃当前未取餐的订单，保留积分、历史订单、模拟时间、地址和课表。</p>
        <div class="buttons"><button class="secondary" data-do="close">取消</button>${primary('restart','确认重开',false)}</div>`)
      break
    case 'restart': modal.close();sampleIndex=0;send(account,'reset');break
  }
})
modal.addEventListener('click',event=>{
  if(event.target!==modal) return
  const {left,right,top,bottom}=modal.getBoundingClientRect()
  if(event.clientX<left||event.clientX>right||event.clientY<top||event.clientY>bottom) modal.close()
})

async function refresh() {
  if(busy||polling) return
  polling=true
  const requestedGeneration=generation
  try {
    const response=await fetch(endpoint)
    if(response.status===503 && !view) {
      $('#stage').textContent=(await response.json()).error+' 页面将自动重试。'
      $('#mode').textContent='等待空位'
      return
    }
    if(!response.ok) throw Error('连接失败')
    const result=await response.json()
    if(busy||generation!==requestedGeneration) return
    const order=result.order
    if(!('canReadTimetable' in result)){$('#stage').textContent='请重启本题网页服务后再使用校园地图和分轮邀请。';return}
    await loadTimetable(result)
    if(busy||generation!==requestedGeneration)return
    const selected=s?selectTask(result,s.task):result
    const current=selected.order
    if(!s||view.version!==result.version||s.task!==current.task||s.events.length!==current.events.length||s.phase!==current.phase||s.rev!==current.rev) render(selected)
    else {
      const changed=view.people.some((p,i)=>p.online!==result.people[i].online)
      view=selected
      s=current
      if(changed) $('#side').innerHTML=sidebar()
    }
  } catch(error) {
    if(!view) $('#stage').textContent='无法连接演示服务，请确认本机服务运行后刷新。'
  } finally {polling=false}
}
updates.addEventListener('message',refresh)
window.addEventListener('focus',refresh)
setInterval(refresh,1000)
refresh()
