import {en,setLanguage,t,categories,label,dishName,englishIntro,countLabel,message,answerText} from './language.js'
import {banner,dish} from './art.js'
import {qrSvg} from './qr.js'
import {intro,detail,advice} from './advice.js'

const hosted=document.body.hasAttribute('data-hosted')
const role=document.body.dataset.role
const epoch=document.body.dataset.epoch
const hostedRoutes={customer:'/',owner:'/owner',kitchen:'/kitchen'}
if(hosted && !Object.hasOwn(hostedRoutes,role))throw Error('未识别门店身份')
// 托管版不加载本机会员、听写或系统语音模块。
const {membership,savings}=hosted?{savings:()=>''}:await import('./members.js')
const {readAloud,stopReading,dictate,cancelVoice,mountVoice,touchTurn,voiceHint}=hosted?
  {stopReading(){},cancelVoice(){},mountVoice(){},touchTurn:run=>run()}:await import('./speech.js')
const {voiceAction,orderRequest}=hosted?{}:await import('./voice-actions.js')

const $ = sel => document.querySelector(sel)
const route = hosted?hostedRoutes[role]:location.pathname
const phone = document.body.classList.contains('phone')
const main = $('#main')
const bill = $('#bill')
const icons = {
  mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0z M5 10v2a7 7 0 0 0 14 0v-2 M12 19v3 M8 22h8',
  bag:'M4 8h16l1 13H3z M8 10V6a4 4 0 0 1 8 0v4',
  bowl:'M2 11h20q-1 9-10 9T2 11z M9 21h6 M6 8c2-2-2-3 0-5 M11 8c2-2-2-3 0-5 M16 8l5-5',
  shop:'M4 11v10h16V11 M2 9l2-6h16l2 6q-2.5 5-5 0-2.5 5-5 0-2.5 5-5 0-2.5 5-5 0 M10 21v-6h4v6',
  chef:'M5 14C-2 11 3 3 8 6c2-6 8-4 9 0 5-2 9 6 2 8v7H5z M6 17h12 M12 13v-3 M8 13l-1-2 M16 13l1-2',
  plus:'M5 12h14 M12 5v14', minus:'M5 12h14', close:'M6 6l12 12 M18 6L6 18',
  tick:'M4 12l5 5L20 6', arrow:'M3 12h17M13 5l7 7-7 7', send:'M3 4l18 8-18 8 3-8z M6 12h14',
  smile:'M2 12a10 10 0 1 1 20 0c0 6-5 11-13 9l-6 1 1-5Q2 15 2 12z M8 10v1 M16 10v1 M9 15q3 3 6 0',
  clear:'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
  list:'M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21z M9 8h6 M9 12h6',

}
function ico(name) {
  return `<svg class="ico" aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[name]}"/></svg>`
}
const price = n => '¥'+(n/100).toFixed(2).replace(/\.00$/,'')
const total = items => items.reduce((sum,i)=>sum+i.price*i.qty,0)
// The menu exposes availability only. The server checks the real stock at checkout.
const unavailable = i => i.soldOut || (route==='/owner' && i.stock===0)
const maxQuantity=9999 // order line format, independent of stock
const ticket = id => 'A'+String(id).padStart(3,'0')
const clock = ms => new Date(ms).toLocaleTimeString('zh-CN',{hour12:false})
const pictures = Object.fromEntries(['noodle','soy','egg','tomato'].map(id=>[id,dish(id)]))
const desc = {noodle:'鱼籽、炸酱、黄瓜丝',soy:'温热豆浆，细腻微甜',egg:'酱香卤蛋，整颗入味',tomato:'番茄酸甜，鸡蛋鲜嫩'}
if(hosted){
  $('nav')?.remove()
  $('#memberView')?.remove()
}
const nav = [...document.querySelectorAll('nav a')]
function header(){
  $('#language').textContent=t('English','中文')
  $('#language').lang=t('en','zh-CN')
  $('.brand').innerHTML=`<img width="51" height="48" src="/static/logo.svg" alt="">${t('陶仙居<span>面馆</span>','Taoxianju')}`
  $('footer').textContent=t('陶仙居 · 点单演示　|　虚构菜单，无需支付','Taoxianju · Demo menu · No payment required')
  $('#large').innerHTML=`<span aria-hidden="true">A<sup>+</sup></span>${t('大字模式','Large text')}`
  $('#large').title=t('大字模式','Large text')
  document.title=t('陶仙居 · 鱼籽炸酱面','Taoxianju · Noodles')
  if(hosted){
    $('.brand').textContent=t('门店点单','Ordering')
    document.title=t('门店点单','Ordering')
    $('footer').textContent=t('由门店接单与备餐 · 本页不收款','Prepared by the shop · No online payment')
  }
  $('nav')?.setAttribute('aria-label',t('切换演示页面','Switch view'))
  nav.forEach((a,i)=>{
    if(a.pathname===route)a.setAttribute('aria-current','page')
    else {a.target='_blank';a.rel='noopener'}
    a.innerHTML=ico(['bowl','shop','chef'][i])+t(['顾客点单','店主后台','模拟后厨'][i],['Order','Owner','Kitchen'][i])
  })
}
setLanguage(en)
header()
function large(on) {
  document.documentElement.classList.toggle('large',on)
  $('#large').setAttribute('aria-pressed',String(on))
  try { localStorage.setItem('large',on?'1':'0') } catch { /* 当前页面仍可切换字号。 */ }
}
try { large(localStorage.getItem('large')==='1') } catch { large(false) }
$('#large').onclick = ()=>large(!document.documentElement.classList.contains('large'))
let toastTimer
function toast(text) {
  clearTimeout(toastTimer)
  $('#toast').textContent=text
  $('#toast').hidden=false
  toastTimer=setTimeout(()=>$('#toast').hidden=true,3500)
}

let stale=false
function staleView(){
  stale=true
  if($('#stale-view'))return
  const notice=document.createElement('dialog')
  notice.id='stale-view'
  notice.setAttribute('aria-labelledby','stale-title')
  notice.innerHTML=`<h2 id="stale-title">${t('店铺服务已更新','Shop service changed')}</h2>
    <p>${t('请刷新后先核对已有订单，再决定是否重新提交。未保存的修改不会保留。','Refresh and check your orders before submitting again. Unsaved edits will not be retained.')}</p>
    <button class="primary">${t('刷新并重新核对','Refresh and check')}</button>`
  notice.oncancel=e=>e.preventDefault()
  notice.querySelector('button').onclick=()=>location.reload()
  document.body.append(notice)
  notice.showModal()
}
async function api(path,body,headers={}) {
  if(stale)throw new Error(t('请刷新页面。','Please refresh.'))
  const stop=new AbortController()
  const timer=setTimeout(()=>stop.abort(),['/ask','/menu/add'].includes(path)?8500:6500)
  try {
    const opts=body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{headers}
    if(hosted&&body)opts.headers['X-Saig-Epoch']=epoch
    const res=await fetch('/api'+path,{...opts,signal:stop.signal})
    const data=await res.json()
    if(hosted&&data.code==='stale_epoch')staleView()
    if(!res.ok) throw Object.assign(new Error(message(data.error)),{status:res.status})
    return data
  } catch(e) {
    if(e.status) throw e
    throw new Error(t('连接中断，请检查门店服务后重试。','Connection lost. Check the shop server and try again.'))
  } finally {clearTimeout(timer)}
}

let menu=[], cart={}, mode='堂食', notice='', draft=null, previous=[], suggestion=0
let pending=null, sending=false, receipt=null, receiptKey='', reviewChanged=false
// 已确认但结果未知的订单仅在当前托管页面重试。刷新后从本人订单核对。
let inFlight=null
const savedSubmission=()=>hosted?inFlight:sessionStorage.getItem('confirmed')
function saveSubmission(value){
  if(hosted)inFlight=value
  else if(value)sessionStorage.setItem('confirmed',JSON.stringify(value))
  else sessionStorage.removeItem('confirmed')
}
const chosen = ()=>menu.filter(i=>cart[i.id]).map(i=>({...i,qty:cart[i.id]}))
const invalid = i => unavailable(i) || i.qty>maxQuantity

const loyalty=hosted||route==='/kitchen'?null:membership({api,owner:route==='/owner',toast,newKey,
  menu:()=>menu,picture:id=>pictures[id]||'',
  ensureDish:id=>{if(!cart[id])pageAction({action:'plus',id})},
  leaveMenu:()=>{cancelVoice();stopReading();$('#toast').hidden=true}})
let group='全部', customerEvents, lastConfig
function customer() {
  customerEvents?.abort()
  customerEvents=new AbortController()
  const opts={signal:customerEvents.signal}
  main.innerHTML=`
    <section class="poster">
      <small id="provider">${hosted?t('店内点单','Menu'):t('点单演示','Demo')}</small>
      <div class="scene">${banner()}</div>
      <div class="ask">
        <h1>${t('今天想吃点什么<span>？</span>','What sounds good?')}</h1>
        <form id="ask">
          <span class="face">${ico('smile')}</span>
          <input id="question" aria-label="${t('问小陶','Ask Tao')}" placeholder="${t('问小陶，想吃点什么？','Ask Tao about the menu')}" enterkeyhint="send" maxlength="160" autocomplete="off" required>
          ${hosted?'':`<button id="speak" type="button" aria-label="${t('语音输入','Voice order')}" title="${voiceHint()}" aria-pressed="false">${ico('mic')}</button>`}
          <button aria-label="${t('发送','Send')}" type="submit">${ico('arrow')}</button>
        </form>
        <div class="quick">${t(['20元怎么搭配？','想吃酸甜的','推荐一道菜'],['¥20 combo','Sweet and sour','Pick a dish']).map(q=>`<button data-action="ask">${q}</button>`).join('')}</div>
      </div>
    </section>
    ${loyalty?.link()||''}
    <div id="voiceState" role="status" hidden></div>
    <section id="reply" aria-live="polite" hidden></section>
    <div class="columns">
      <section class="dishes">
        <div class="section-title"><h2>${t('今日菜单','Menu')}</h2><span id="count"></span>
          <button class="my-orders" data-action="history" aria-haspopup="dialog">${ico('list')}${t('我的订单','My orders')}</button></div>
        <div id="categories" role="group" aria-label="${t('菜单分类','Categories')}"></div><div id="menu"></div>
      </section>
      <aside id="cart" tabindex="-1" aria-label="${t('我的餐单','Your order')}"></aside>
    </div>`
  const field=$('#question')
  if(!hosted)$('#speak').onclick=startVoice
  field.addEventListener('focus',cancelVoice,opts)
  field.addEventListener('input',e=>{
    // Some keyboards identify dictation even when opened directly in the
    // field. Apply the same menu-only rules after the user taps Send.
    if(e.inputType==='insertFromDictation'||e.inputType==='insertFromVoice')
      field.dataset.dictation='keyboard'
  },opts)
  $('#ask').onsubmit=e=>{
    e.preventDefault()
    const text=field.value.trim()
    field.blur()
    // A keyboard dictation fallback only gets text. It has no microphone
    // access and can never supply the separate live order confirmation.
    if(!hosted&&field.dataset.dictation==='keyboard'){
      delete field.dataset.dictation
      const command=voiceAction(text,menu)
      if(command?.action==='submit'){
        field.value=''
        return toast(t('请在核对页确认下单','Confirm on the order review screen'))
      }
      if(command&&command.action!=='send'){
        field.value=''
        handleSpeech(text,{turn:{prefix:''},signal:opts.signal}).then(result=>{if(result)toast(result)})
        return
      }
    }
    ask(text)
  }
  const compact=matchMedia('(max-width:760px)')
  const dock=()=>{
    if(phone||compact.matches)main.append($('#ask'))
    else $('.quick').before($('#ask'))
  }
  compact.addEventListener('change',dock,opts)
  dock()
  const viewport=window.visualViewport
  const resize=()=>{
    const height=viewport?.height||innerHeight
    const keyboard=field===document.activeElement?Math.max(0,innerHeight-height-(viewport?.offsetTop||0)):0
    document.body.style.setProperty('--keyboard',keyboard+'px')
    document.body.style.setProperty('--view-height',height+'px')
  }
  viewport?.addEventListener('resize',resize,opts)
  viewport?.addEventListener('scroll',resize,opts)
  field.addEventListener('focus',resize,opts)
  field.addEventListener('blur',resize,opts)
  resize()
}

let contextDish=null
function voiceGuide(){
  if(bill.open && bill.classList.contains('past-dialog'))return t('说「返回点单」或「查看更多订单」','Say “Back to menu” or “Load older orders”')
  if(bill.open && pending)return reviewChanged
    ?t('菜单已更新，请说「返回修改」','Menu changed. Say “Go back”')
    :t('核对后说「确认下单」或「返回修改」','Say “Place order” or “Edit order”')
  if(draft?.items.length)return t('说「放入餐单」「听介绍」或「先不要」','Say “Add to order”, “Listen” or “No thanks”')
  const line=chosen().at(-1)
  if(line)return t('说「不要'+line.name+'」或「去确认」','Say “Remove '+dishName(line)+'” or “Review”')
  return t('说「来一碗炸酱面」直接加菜，或说「推荐一道菜」','Say “One bowl of noodles” or “Pick a dish”')
}

function startVoice(){
  const button=$('#speak')
  if(button.getAttribute('aria-pressed')==='true')return cancelVoice()
  if(!draft&&!$('#reply').hidden)dismiss()
  dictate(button,text=>{
    if(bill.open){
      const warning=bill.querySelector('.warn')
      if(warning&&!reviewChanged)warning.textContent=message(text)
      else toast(message(text))
    }else toast(text)
  },handleSpeech,voiceGuide)
}

function voiceTarget(command){
  const candidates=draft?.items.length?draft.items:chosen()
  if(command.current)return candidates.length===1?candidates[0].id:null
  if(command.index!==undefined){
    const cards=draft?.items.length?draft.items:
      [...document.querySelectorAll('#menu article:not([hidden]) .picture')].map(el=>el.dataset)
    return cards[command.index]?.id
  }
  return command.id
}

let lastVoiceEdit=null
function basket(){
  return {cart:{...cart},mode}
}
function restoreBasket(snapshot){
  cart={...snapshot.cart}
  mode=snapshot.mode
  notice=''
  draw()
}
function applySpokenItems(items,nextMode){
  const next={...cart}
  for(const {id,qty,cancel} of items){
    const row=menu.find(i=>i.id===id)
    if(cancel&&row){
      if(qty&&next[id]>qty)next[id]-=qty
      else delete next[id]
      continue
    }
    if(!row||!Number.isInteger(qty)||qty<=0)return t('请说清菜名和份数','Repeat the dish and quantity')
    next[id]=(next[id]||0)+qty
    if(unavailable(row)||next[id]>maxQuantity)return stockWarning(row)
  }
  dismiss()
  restoreBasket({cart:next,mode:nextMode||mode})
  return (items.some(i=>i.cancel)?t('已更新，合计 ','Updated · Total '):t('已加入，合计 ','Added · Total '))+price(total(chosen()))
}
function stockWarning(row){
  return t(row.name+(unavailable(row)?'已售罄':'请减少份数'),dishName(row)+(unavailable(row)?' sold out':' · reduce the quantity'))
}
function voiceQuantity(command){
  const id=voiceTarget(command),row=menu.find(i=>i.id===id)
  if(!row)return t('请说清楚是哪道菜','Please specify one dish')
  const line=command.id&&cart[id]?null:draft?.items.find(i=>i.id===id)
  const old=line?.qty||cart[id]||0
  const qty=command.action==='set'?command.qty:command.action==='remove'?0:
    command.action==='minus'?Math.max(0,old-(command.qty||1)):old+1
  if(!old&&qty<=0)return t('餐单里还没有这道菜','That dish is not in your order')
  if(qty>0&&(unavailable(row)||qty+(line?cart[id]||0:0)>maxQuantity))return stockWarning(row)
  if(line){
    const items=draft.items.map(i=>i.id===id?{id,qty}:i).filter(i=>i.qty>0)
    if(!items.length)dismiss()
    else {
      const sum=items.reduce((n,i)=>n+i.qty*menu.find(row=>row.id===i.id).price,0)
      showAnswer({intent:'order',items,mode:draft?.mode,source:'menu',
        message:(draft?.mode?label(draft.mode)+' · ':'')+t('待加入餐单，合计 ','Suggested order · ')+price(sum)})
    }
  }else{
    if(qty)cart[id]=qty
    else delete cart[id]
    if(draft?.items.some(i=>i.id===id))dismiss()
    notice=''
    draw()
  }
  return dishName(row)+t(qty?' '+qty+' 份':'已移除',qty?' × '+qty:' removed')
}

// Every interim transcript describes the whole utterance, never a delta.
// Replace its previous edit against the original basket, including on a
// correction to a question. Only one completed voice edit can be undone.
const edits=new Set(['order','apply','set','remove','plus','minus','undo','clear'])
function editByVoice(command,turn){
  const before=basket(),prior=lastVoiceEdit,priorDraft=draft,priorMenu=menu
  const result=changeBasket(command)
  const changed=JSON.stringify(before.cart)!==JSON.stringify(cart)||before.mode!==mode
  if(changed&&command.action!=='undo')lastVoiceEdit=before
  turn.restore=()=>{
    lastVoiceEdit=prior
    if(changed)restoreBasket(before)
    if(priorDraft!==draft){
      if(priorDraft&&priorMenu===menu)showAnswer(priorDraft)
      else dismiss()
    }
  }
  return result
}
function changeBasket(command){
  switch(command.action){
    case 'order':return applySpokenItems(command.items,command.mode)
    case 'undo':{
      if(command.generic&&draft){dismiss();return t('已取消推荐','Suggestion dismissed')}
      if(!lastVoiceEdit)return t('没有可撤销的语音操作','No voice edit to undo')
      for(const [id,qty] of Object.entries(lastVoiceEdit.cart)){
        const row=menu.find(i=>i.id===id)
        if(!row||unavailable(row)||qty>maxQuantity)return t('库存已变化，无法撤销','Stock changed. Cannot undo.')
      }
      restoreBasket(lastVoiceEdit)
      lastVoiceEdit=null
      return t('已撤销，合计 ','Undone · Total ')+price(total(chosen()))
    }
    case 'apply':
      if(!draft?.items.length)return t('请先选一道菜','Choose a dish first')
      if((command.current||'id' in command)&&
         (draft.items.length!==1||voiceTarget(command)!==draft.items[0].id))
        return t('请说清楚要选哪一道菜','Please specify one dish')
      return applySpokenItems(draft.items,draft.mode)
    case 'clear':
      pageAction(command)
      return t('已清空餐单','Order cleared')
    default:return voiceQuantity(command)
  }
}

async function handleSpeech(text,{signal,partial=false,turn}){
  if(signal.aborted||sending||document.hidden)return
  const command=voiceAction(text,menu)
  const type=command?.action
  if(partial){
    // Never consult a model, submit, clear or finish from a partial phrase.
    const editable=edits.has(type)&&type!=='clear'&&!command.generic
    if(!editable&&!['large','mode','category','detail','history','review'].includes(type)){
      if(turn.restore&&/[?？]|多少钱|什么|不要|取消|吗|不对/.test(text)){
        turn.restore()
        turn.restore=turn.key=turn.feedback=null
      }
      return
    }
    if(bill.open&&!turn.key&&!(editable&&pending&&!reviewChanged))return
  }
  const key=command&&JSON.stringify(command)
  if(turn.key&&key===turn.key){
    if(!partial&&command.end)return finishVoice(command.end)
    return turn.feedback
  }
  if(turn.restore){
    turn.restore()
    turn.restore=null
  }
  if(partial)turn.key=key
  // A confirmation needs a separate complete phrase on an existing review.
  if(type==='submit'&&turn.key)return t('请单独说「确认下单」','Say “Place order” separately')
  const result=await runSpeech(command,signal,turn,partial)
  if(partial)turn.feedback=result
  return result
}

function finishVoice(action){
  cancelVoice()
  if(bill.open)return
  if(action==='checkout'&&chosen().length){
    review()
    if(bill.open&&draft?.items.length)
      bill.querySelector('.note').textContent=t('仅核对已加入餐单的菜品，未选的推荐菜不计入。模拟订单，无需支付。','Only items added to your order are included. Demo only, no payment.')
    return
  }
  if(draft?.items.length)return toast(t('已结束语音，推荐菜还未加入餐单','Voice ended. The suggestion was not added.'))
  toast(action==='checkout'?t('已结束语音，餐单还是空的','Voice ended. Your cart is empty.'):t('语音已结束','Voice session ended'))
}

async function runSpeech(command,signal,turn,partial){
  const action=command?.action
  if(action==='interpret')return t('还在听，请说「买单」或「可以了」','Still listening. Say “Check out” or “Done”.')
  if(action==='continue')return t('还在听','Still listening')
  if(action==='stop'||action==='finish'||action==='checkout')return finishVoice(action)
  if(action==='help')return t('说「结束语音」可以退出','Say “Stop listening” to exit')
  if(bill.open){
    if(savedSubmission())return cancelVoice()
    if(action==='back'||command?.generic){bill.close();mountVoice();return}
    if(bill.classList.contains('past-dialog')){
      if(action==='more'&&!$('#olderTickets').hidden)$('#olderTickets').click()
      else return t('正在查看历史订单','Viewing previous orders')
      return
    }
    if(!pending||reviewChanged)return t('请先返回修改','Please go back to edit')
    if(action==='mode'){pageAction(command);return label(mode)}
    if(edits.has(action)&&action!=='clear'&&action!=='apply'){
      bill.close()
      pending=null
      mountVoice()
      return editByVoice(command,turn)
    }
    if(action==='submit'&&!partial&&turn.confirmButton&&turn.confirmButton===bill.querySelector('[data-action=submit]:enabled')){
      // No model, audio import or out-of-context transcript can submit an order.
      cancelVoice()
      return submit()
    }
    return t('尚未提交','Not submitted')
  }
  if(!command){
    // Free dictation is editable. Only a separate Send gesture or voice
    // command forwards the finished text to the normal menu assistant.
    turn.keepText=true
    return t('可修改文字，点箭头或说「发送」提问','Edit the text, tap the arrow or say “Send”')
  }
  if(action==='send'){
    const text=turn.prefix.trim()
    if(!text)return t('请先说出问题','Dictate a question first')
    turn.prefix=''
    return ask(text,true,signal,orderRequest(text))
  }
  if(edits.has(action)){
    const result=editByVoice(command,turn)
    if(command.end&&!partial)return finishVoice(command.end)
    return result
  }
  switch(action){
    case 'submit':return t('请先打开确认页','Review your order first')
    case 'back':
      turn.prefix=''
      if(!$('#reply').hidden)dismiss()
      else {group='全部';showMenu()}
      return t('已返回菜单','Back to menu')
    case 'history':openHistory();mountVoice();return
    case 'more':return t('请先打开我的订单','Open My orders first')
    case 'large':
      large(command.on)
      return command.on?t('已开启大字模式','Large text on'):t('已恢复正常字号','Normal text on')
    case 'category':
      if(!menu.some(i=>i.category===command.group)&&command.group!=='全部')return t('该分类暂无菜品','No dishes in this category')
      dismiss()
      pageAction({action,id:command.group})
      $('#categories').scrollIntoView({block:'center'})
      return label(command.group)
    case 'mode':
      pageAction(command)
      if(draft?.items.length){
        const items=draft.items
        const sum=items.reduce((n,i)=>n+i.qty*menu.find(row=>row.id===i.id).price,0)
        showAnswer({...draft,mode,message:label(mode)+' · '+t('待加入餐单，合计 ','Suggested order · ')+price(sum)})
      }
      return label(mode)
    case 'review':
      if(draft?.items.length)return t('当前推荐还没加入餐单','Add or dismiss the suggestion first')
      if(!chosen().length)return t('餐单还是空的','Order is empty')
      if(chosen().some(invalid))return t('请先调整售罄或超量菜品','Check quantities and sold-out dishes')
      dismiss()
      review()
      return label(mode)+' '+price(total(chosen()))
    case 'detail':{
      const id=voiceTarget(command)
      if(!id)return t('请说菜名','Say the dish name')
      showDetail(id)
      return
    }
    case 'listen':
      if(!draft)return t('请先选一道菜','Choose a dish first')
      await touchTurn(()=>speak($('#reply .listen')))
      return
  }
}

function showAnswer(result){
  stopReading()
  draft=result
  previous=result.items
  contextDish=previous.length?result:null
  const reply=$('#reply')
  reply.hidden=false
  $('#toast').hidden=true
  const source=result.source==='fallback'?t('云端未成功 · 本地结果','Cloud failed · Local'):result.localModel?t('本地小模型','Local assistant'):{mock:t('本地规则','Local rules'),cloud:t('大模型识别 · 已校验','AI · Checked'),menu:t('示例菜单','Menu')}[result.source]
  const rows=result.items.map(line=>({...menu.find(i=>i.id===line.id),qty:line.qty}))
  const choices=rows.map(i=>`<button class="choice" data-action="detail" data-id="${i.id}">
    <span class="mini">${pictures[i.id]}</span>
    <span><b>${dishName(i)}</b><small>${t('点图看介绍','View details')}</small></span>
    <strong>${price(i.price)}<small> × ${i.qty}</small></strong></button>`).join('')
  reply.innerHTML=`<div class="response"><div class="reply-title">
      <strong>${t('小陶','Tao')}</strong><small>${source}</small>
      ${hosted?'':`<button class="listen" data-action="listen">${t('听介绍','Listen')}</button>`}
      <button class="close" data-action="dismiss" aria-label="${t('关闭回复','Close reply')}">${ico('close')}</button></div>
      ${choices}<p></p>
      ${result.choices?.length?`<div class="pick-dish">${result.choices.map(line=>`<button data-action="detail" data-id="${line.id}">${dishName(menu.find(i=>i.id===line.id))}</button>`).join('')}</div>`:''}
      ${rows.length?`<div class="reply-buttons"><button class="secondary" data-action="dismiss">${t('先不要','No thanks')}</button>
      <button class="primary" data-action="apply">${t('放入餐单','Add to order')}</button></div>`:''}
    </div>`
  reply.querySelector('p').textContent=answerText(result,menu,price)
  if(result.source==='fallback')reply.querySelector('p').append(t(' 云端未返回有效结果，可稍后重新发送。',' No valid cloud response. Send again to retry.'))
  if(result.transcript)showTranscript(result.transcript)
  $('#question').placeholder=rows.length?t('继续问，比如“这是什么菜？”','Ask what is in it'):t('问小陶，想吃点什么？','Ask Tao about the menu')
}
async function ask(text,spoken=false,signal=null,autoOrder=false) {
  if(!spoken&&!signal)cancelVoice()
  if(!text)return
  const request=++suggestion
  stopReading()
  const earlier=spoken&&draft?.items.length?draft:null
  draft=null
  const reply=$('#reply')
  reply.hidden=false
  reply.textContent=t('小陶正在查看菜单…','Tao is checking the menu…')
  $('#question').value=''
  const abort=()=>{if(request===suggestion)dismiss()}
  signal?.addEventListener('abort',abort,{once:true})
  try {
    const result=await api('/ask',{text,previous})
    if(request!==suggestion)return
    const response=advice(text,menu,contextDish,result)
    if(earlier&&response.intent==='clarify'&&!response.items.length){
      showAnswer(earlier)
      toast(answerText(response,menu,price))
      return
    }
    if(result.source==='fallback')response.source='fallback'
    if(autoOrder&&response.intent==='order'&&response.items.length){
      dismiss()
      const items=response.items.map(({id,qty})=>({id,qty}))
      return editByVoice({action:'order',items,mode:response.mode},{})
    }
    if(response.intent==='detail'&&!response.mode&&contextDish?.mode)response.mode=contextDish.mode
    if(spoken)response.transcript=text
    showAnswer(response)
  } catch(e) {
    if(request===suggestion)showAnswer({items:[],source:'menu',message:e.message+t(' 也可以直接点选菜单。',' You can also order from the menu.')})
  }finally{signal?.removeEventListener('abort',abort)}
}
function showTranscript(text){
  const last=document.createElement('button')
  last.className='transcript'
  last.innerHTML=ico('mic')+`<span></span><b>${t('修改','Edit')}</b>`
  last.querySelector('span').textContent=t('听到“'+text+'”','“'+text+'”')
  last.onclick=()=>{cancelVoice();dismiss();$('#question').value=text;$('#question').focus()}
  $('#reply .reply-title').after(last)
}
function showDetail(id){
  const row=menu.find(i=>i.id===id)
  const qty=contextDish?.items.find(i=>i.id===id)?.qty||1
  suggestion++
  showAnswer({...detail(row,qty,contextDish?.mode),detailId:id})
}
function speak(button){
  if(!draft)return
  const text=draft.items.length?draft.items.map(line=>{
    const row=menu.find(i=>i.id===line.id)
    if(en)return dishName(row)+'. '+englishIntro(row)+' '+row.price/100+' yuan each. Quantity '+line.qty+'. '
    return row.name+'。'+intro(row)+'每份'+row.price/100+'元。'+line.qty+'份，共'+row.price*line.qty/100+'元。'
  }).join(''):answerText(draft,menu,price)
  return readAloud(button,text,toast)
}
function dismiss() {
  suggestion++
  stopReading()
  draft=null
  previous=[]
  contextDish=null
  $('#reply').hidden=true
  $('#question').placeholder=t('问小陶，想吃点什么？','Ask Tao about the menu')
}
function applyDraft() {
  if(!draft?.items.length)return
  const next={...cart}
  for(const {id,qty} of draft.items) {
    const row=menu.find(i=>i.id===id)
    next[id]=(next[id]||0)+qty
    if(!row || unavailable(row) || next[id]>maxQuantity)return toast(t('请调整餐单。','Please adjust your order.'))
  }
  cart=next
  if(draft.mode)mode=draft.mode
  notice=''
  dismiss()
  draw()
  toast(t('已放入餐单，请核对后下单','Added. Review your order before placing it.'))
  return true
}

function categoryOptions(selected){
  return categories.map(c=>`<option value="${c}" ${selected===c?'selected':''}>${label(c)}</option>`).join('')
}
function controls(i,inCart=false) {
  const qty=cart[i.id]||0
  const remove=qty===1 || unavailable(i)
  const prefix=inCart?t('餐单内','In cart, '):''
  return `<div class="controls">
    ${qty?`<button aria-label="${prefix}${remove?t('移除','Remove '):t('减少一份','Decrease ')}${dishName(i)}" data-id="${i.id}" data-action="${remove?'remove':'minus'}">${ico('minus')}</button><b>${qty}</b>`:''}
    ${!unavailable(i)?`<button class="add" aria-label="${prefix}${t('加一份','Add ')}${dishName(i)}" data-id="${i.id}" data-action="plus" ${qty>=maxQuantity?'disabled':''}>${ico('plus')}</button>`:`<span class="sold">${t('已售罄','Sold out')}</span>`}
  </div>`
}

function showMenu() {
  const groups=categories.filter(c=>menu.some(i=>i.category===c)||c==='主食'||c==='小菜')
  if(!groups.includes(group))group='全部'
  $('#categories').innerHTML=['全部',...groups].map(c=>`<button data-action="category" data-id="${c}" aria-pressed="${group===c}">${label(c)}</button>`).join('')
  const visible=i=>group==='全部'||i.category===group
  $('#count').textContent=menu.filter(i=>visible(i)&&!unavailable(i)).length+t(' 款在售',' available')
  const grid=$('#menu')
  const ordered=groups.flatMap(c=>menu.filter(i=>i.category===c))
  const key=JSON.stringify(ordered.map(i=>[i.id,i.category,i.taste,i.ingredients,i.nameEn,i.descriptionEn,i.generatedFields]))
  if(grid.dataset.layout!==key) {
    grid.dataset.layout=key
    grid.innerHTML=ordered.map(i=>`<article id="item-${i.id}">
      <button class="picture" data-action="detail" data-id="${i.id}" aria-label="${t('了解','About ')}${dishName(i)}">${pictures[i.id]}
      <span class="special" data-kind="${i.category}">${label(i.category)}</span></button>
      <div class="info"><div class="dish-title"><h3>${dishName(i)}</h3><small></small></div>
      <p>${en?i.descriptionEn||label(i.category):desc[i.id]||i.taste||i.ingredients||i.category}${i.generatedFields?.some(k=>en?k.endsWith('En'):!k.endsWith('En'))?` <small class="ai-note">${t('AI 参考','AI draft')}</small>`:''}</p><div class="action"></div></div>
    </article>`).join('')
  }
  for(const i of menu) {
    const item=$('#item-'+i.id)
    item.hidden=!visible(i)
    item.classList.toggle('unavailable',unavailable(i))
    item.querySelector('.dish-title small').textContent=unavailable(i)?'':t('在售','Available')
    item.querySelector('.action').innerHTML=`<strong class="price">${price(i.price)}</strong>${controls(i)}`
  }
  $('#emptyCategory')?.remove()
  if(!menu.some(visible))grid.insertAdjacentHTML('afterend',`<p id="emptyCategory" class="note">${t('这个分类暂无菜品。','No dishes in this category yet.')}</p>`)
}

function lines(items, live=false,editable=false) {
  return items.map(i=>`<div class="line">
    <div><b>${dishName(i)}</b><span>${price(i.price)} × <strong>${i.qty}</strong></span>
    ${live && invalid(i)?`<em>${unavailable(i)?t('已售罄','Sold out'):t('请减少份数','Reduce quantity')}</em>`:''}</div>
    ${editable?controls(i,true):''}
    <b>${price(i.qty*i.price)}</b></div>`).join('')
}
function switcher() {
  return `<div class="switcher">${['堂食','打包'].map((m,i)=>`<button aria-pressed="${mode===m}" data-action="mode" data-mode="${m}">${ico(i?'bag':'bowl')}${label(m)}</button>`).join('')}</div>`
}
function draw() {
  const active=document.activeElement
  const region=active.closest('#menu,#cart')
  const focused=region&&active.dataset.action
  const items=chosen(), count=items.reduce((s,i)=>s+i.qty,0)
  const bad=items.some(invalid)
  showMenu()
  $('#cart').innerHTML=`
    <div class="section-title"><h2>${ico('list')}${t('我的餐单','Your order')}</h2>
      ${count?`<button data-action="clear">${ico('clear')}${t('清空','Clear')}</button>`:''}</div>
    ${switcher()}
    <div class="selection">${count?lines(items,true,true):`<div class="empty">${ico('bag')}<p>${t('点一下「＋」选餐吧','Tap + to add a dish')}</p></div>`}</div>
    ${notice?`<p class="warn">${t(notice,'Menu updated. Check prices and quantities.')}</p>`:''}
    <div class="checkout" data-count="${count}"><div>
      <span>${t('合计','Total')} <small>${countLabel(count)}</small></span><b class="price" aria-live="polite">${price(total(items))}</b></div>
      ${count?`<a class="cart-link" href="#cart">${t('改份数','Edit items')}</a>`:''}
      <button class="primary" data-action="review" ${!count?'disabled':''}>${bad?t('调整餐单','Edit order'):t('去确认','Review')} ${ico('arrow')}</button>
    </div>`
  // Redrawing quantity controls must not strand keyboard users at the header.
  if(focused&&!active.isConnected){
    const next=[...region.querySelectorAll('[data-action]:enabled')].filter(b=>b.dataset.id===active.dataset.id)
    const same=next.find(b=>b.dataset.action===focused&&b.dataset.mode===active.dataset.mode)
    const target=same||next.find(b=>b.closest('.controls'))||region.querySelector('.controls button:enabled')||region
    target.focus({preventScroll:true})
    if(target.matches(':focus-visible'))target.scrollIntoView({block:'nearest'})
  }
}
// LAN pages use HTTP. getRandomValues remains available where randomUUID does not.
function newKey() {
  const bytes=crypto.getRandomValues(new Uint8Array(16))
  bytes[6]=(bytes[6]&15)|64
  bytes[8]=(bytes[8]&63)|128
  return Array.from(bytes,(v,i)=>([4,6,8,10].includes(i)?'-':'')+v.toString(16).padStart(2,'0')).join('')
}

// Store one lookup proof per successful order. Never request the staff order
// list, use a cart as a receipt, or reconstruct old prices from today's menu.
const proofPrefix='taoxianju.receipt.'
const proofs=new Map()
function rememberReceipt(id,key) {
  proofs.set(id,key)
  try {localStorage.setItem(proofPrefix+id,key)}
  catch { /* The receipt stays available for the lifetime of this page. */ }
}
function savedReceipts() {
  try {
    for(const name of Object.keys(localStorage)){
      if(!name.startsWith(proofPrefix))continue
      const id=Number(name.slice(proofPrefix.length)), key=localStorage.getItem(name)
      if(Number.isSafeInteger(id)&&id>0&&/^[0-9a-f-]{36}$/i.test(key))proofs.set(id,key)
    }
  } catch { /* In-memory fallback for private browsers. */ }
  return [...proofs.keys()].sort((a,b)=>b-a)
}
function stageName(status){
  return ({pending:t('待接单','Awaiting kitchen'),accepted:t('备餐中','Preparing'),
           completed:t('已完成','Ready')})[status]||t('待核对','Check status')
}
function progress(order){
  const steps=['pending','accepted','completed']
  const times=[order.createdAt,order.receivedAt,order.completedAt]
  return `<ol class="order-progress">${steps.map((status,i)=>
    `<li ${status===order.status?'aria-current="step"':''}>${stageName(status)}
      <small>${times[i]?clock(times[i]):'—'}</small></li>`).join('')}</ol>`
}
function pastTicket(order){
  const date=new Date(order.createdAt).toLocaleDateString(t('zh-CN','en-US'))
  const status=hosted?stageName(order.status):order.receivedAt?t('后厨已收单','Received by kitchen'):t('等待后厨收单','Waiting for kitchen')
  return `<div class="past-head"><h3>${ticket(order.id)} <span>${label(order.mode)}</span></h3>
    <strong class="${order.receivedAt?'taken':'waiting'}">${status}</strong></div>
    <p>${date}　${clock(order.createdAt)} ${t('下单','placed')}</p>
    ${hosted?progress(order):''}
    <div class="selection">${lines(order.items)}</div>${savings(order)}
    <div class="sum"><span>${countLabel(order.items.reduce((n,i)=>n+i.qty,0))}</span>
      <b>${t('合计','Total')} <span class="price">${price(order.total)}</span></b></div>`
}
async function loadTicket(card,id) {
  // Ignore replies from a previous dialog or an older refresh of this card.
  const request=Symbol()
  card.latestRequest=request
  try {
    const order=await api('/orders/'+id,null,{'X-Order-Key':proofs.get(id)})
    if(!card.isConnected||card.latestRequest!==request)return
    card.innerHTML=pastTicket(order)
    if(order.receivedAt)delete card.dataset.pending
  } catch(e){
    if(!card.isConnected||card.latestRequest!==request)return
    const message=e.status===404?t('本机无法查看该订单。','Unavailable on this device.'):e.status===403?t('进店链接已失效，请重新扫码。','Link expired. Scan again.'):t('暂时无法更新，请检查网络。','Unable to update. Check your connection.')
    card.innerHTML=`<div class="past-head"><b>${ticket(id)}</b>
      <button class="secondary" data-action="retry-ticket" data-id="${id}">${t('重新查询','Retry')}</button></div><p>${message}</p>`
    if(e.status===404)delete card.dataset.pending
  }
}
async function hostedHistory(){
  const target=$('#pastTickets')
  if(!bill.open||!target)return
  const key=target.latest=Symbol()
  try{
    const orders=await api('/orders')
    if(!target.isConnected||target.latest!==key)return
    const signature=JSON.stringify(orders.map(o=>[o.id,o.status]))
    if(target.signature===signature)return
    target.signature=signature
    target.innerHTML=orders.map(o=>`<article id="history-${o.id}">${pastTicket(o)}</article>`).join('')||
      `<p>${t('还没有已提交的订单','No orders yet')}</p>`
  }catch(err){
    if(!target.isConnected||target.latest!==key)return
    target.signature=null
    target.textContent=err.message
  }
}
function openHistory(){
  if(bill.open||sending)return
  stopReading()
  if(hosted){
    bill.innerHTML=`<div class="past-header"><div><h2 id="billTitle">${t('我的订单','My orders')}</h2>
      <small>${t('仅本人订单 · 在制和最近 100 条已完成','Your active orders and last 100 completed orders')}</small></div>
      <button class="secondary" data-action="back">${t('返回点单','Back to menu')}</button></div>
      <button class="secondary" data-action="refresh-history">${t('刷新进度','Refresh')}</button>
      <section id="pastTickets" aria-live="polite">${t('正在核对订单…','Loading orders…')}</section>`
    bill.classList.add('past-dialog')
    bill.showModal()
    bill.scrollTop=0
    return hostedHistory()
  }
  const member=loyalty.member()
  const memberOrders=loyalty.orders()
  const ids=member?memberOrders.map(o=>o.id):savedReceipts()
  bill.innerHTML=`<div class="past-header"><div><h2 id="billTitle">${t('我的订单','My orders')}</h2>
    <small>${member?t('当前会员的历史订单','Orders on this membership'):t('本机在此入口提交的订单','Orders placed here on this device')}</small></div>
    <button class="secondary" data-action="back">${t('返回点单','Back to menu')}</button></div>
    <section id="pastTickets" aria-live="polite"></section>
    <button id="olderTickets" class="secondary" hidden>${t('查看更多订单','Load older orders')}</button>`
  bill.classList.add('past-dialog')
  const list=$('#pastTickets'), more=$('#olderTickets')
  if(!ids.length)list.innerHTML=`<div class="empty">${ico('list')}${t('还没有已提交的订单','No orders yet')}</div>`
  const loadMore=()=>{
    for(const id of ids.splice(0,5)){
      const card=document.createElement('article')
      card.id='history-'+id
      card.dataset.pending=id
      card.textContent=ticket(id)+t(' · 正在查询…',' · Loading…')
      list.append(card)
      if(member){
        const order=memberOrders.find(o=>o.id===id)
        card.innerHTML=pastTicket(order)
        delete card.dataset.pending
        card.dataset.memberOrder=id
      }else loadTicket(card,id)
    }
    more.hidden=!ids.length
  }
  more.onclick=loadMore
  loadMore()
  bill.showModal()
  bill.scrollTop=0
}
function review() {
  const items=chosen()
  if(!items.length)return
  if(items.some(invalid)){
    toast('请先移除售罄菜品或减少份数')
    return $('#menu').scrollIntoView({block:'center'})
  }
  $('#toast').hidden=true
  reviewChanged=false
  pending={key:newKey(),mode,items:items.map(({id,qty,version})=>({id,qty,version}))}
  loyalty?.prepare(pending,total(items))
  drawReview()
  bill.showModal()
  mountVoice()
}
function drawReview() {
  const items=chosen()
  const info=loyalty?.review(pending,total(items))||{html:'',total:total(items)}
  bill.innerHTML=`<h2 id="billTitle">${t('确认餐单','Review order')}</h2>${switcher()}
    <div class="selection">${lines(items,true)}</div>
    ${info.html}
    <div class="sum">${pending.memberId?t('实付','Due'):t('合计','Total')} <b class="price">${price(info.total)}</b></div>
    <p class="warn" role="alert">${reviewChanged?t('菜单已更新，请返回修改后重新确认。','The menu changed. Go back and review the new details.'):''}</p>
    <p class="note">${hosted?t('确认后提交给门店，等待后厨接单。本页不收款。','Confirm to submit this order to the kitchen. No online payment.'):t('模拟订单，无需支付。确认后自动发送到模拟后厨。','Demo only. Confirm to send to the simulated kitchen. No payment required.')}</p>
    ${hosted?'':`<button class="review-mic" type="button" ${reviewChanged?'hidden':''}>${ico('mic')} ${t('用语音确认','Use voice controls')}</button>`}
    <div class="buttons"><button data-action="back">${t('返回修改','Edit order')}</button>
      <button class="primary" data-action="submit" ${reviewChanged?'disabled':''}>${t('确认下单','Place order')}</button></div>`
  const chooser=bill.querySelector('#chooseCoupon')
  if(chooser){
    chooser.disabled=reviewChanged
    chooser.onchange=()=>{
      loyalty.choose(pending,chooser.value)
      drawReview()
      bill.querySelector('#chooseCoupon')?.focus({preventScroll:true})
    }
  }
  const spend=bill.querySelector('#spendPoints')
  if(spend){
    spend.disabled=reviewChanged
    spend.onchange=()=>{
      if(spend.checked)pending.pointsUsed=info.maxPoints
      else delete pending.pointsUsed
      drawReview()
      bill.querySelector('#spendPoints')?.focus({preventScroll:true})
    }
  }
  if(!hosted)bill.querySelector('.review-mic').onclick=startVoice
  mountVoice()
}
function showReceipt() {
  const order=receipt
  if(hosted){
    const active=document.activeElement.dataset.action
    bill.innerHTML=`<div class="receipt">
      <h2 id="billTitle" aria-live="polite">${stageName(order.status)}</h2>
      <p>${label(order.mode)} · ${t('取餐号','Order number')}</p><strong>${ticket(order.id)}</strong>
      ${progress(order)}
      <div class="selection">${lines(order.items)}</div>
      <div class="sum">${t('合计','Total')} <b class="price">${price(order.total)}</b></div>
      <div class="buttons">${order.completedAt?'':`<button data-action="refresh-receipt">${t('刷新进度','Refresh')}</button>`}
      <button class="primary" data-action="back">${t('返回菜单','Back to menu')}</button></div></div>`
    if(active)bill.querySelector('[data-action="'+active+'"]')?.focus({preventScroll:true})
    return
  }
  const accepted=!!order.receivedAt
  bill.innerHTML=`<div class="receipt">
    <div class="mark">${ico(accepted?'tick':'chef')}</div>
    <h2 id="billTitle">${accepted?t('后厨已收单','Received by kitchen'):t('等待后厨收单','Waiting for kitchen')}</h2>
    <p>${t('模拟订单','Demo order')} · ${label(order.mode)} · ${clock(order.createdAt)}</p><strong>${ticket(order.id)}</strong>
    <div class="selection">${lines(order.items)}</div>${savings(order)}
    <div class="sum">${t('合计','Total')} <b class="price">${price(order.total)}</b></div>
    ${accepted?'':phone?`<p class="note">${t('已提交到门店，收到回执后会自动更新。','Sent to the shop. Waiting for the kitchen to confirm.')}</p>`:`<p class="note">${t('打开','Open')} <a href="/kitchen" target="_blank" rel="noopener">${t('模拟后厨 ↗','Kitchen ↗')}</a> ${t('即可收单，已打开时请稍候。','to receive the order.')}</p>`}
    <button class="primary" data-action="back">${t('继续点单','Keep ordering')}</button></div>`
}
async function checkReceipt() {
  const current=receipt
  if(!current || (hosted?current.completedAt:current.receivedAt))return
  const updated=await api('/orders/'+current.id,null,{'X-Order-Key':receiptKey})
  if(current===receipt && (hosted?updated.status!==current.status:updated.receivedAt)) {
    receipt=updated
    showReceipt()
  }
}
async function submit() {
  if(sending || !pending || reviewChanged)return
  sending=true
  // Keep precisely the confirmed payload if the response gets lost.
  saveSubmission(pending)
  bill.innerHTML=`<h2 id="billTitle">${t('正在提交餐单…','Sending order…')}</h2>`
  try {
    receiptKey=pending.key
    receipt=await api('/orders',pending)
    if(!hosted&&!pending.memberId)rememberReceipt(receipt.id,receiptKey)
    loyalty?.reset()
    saveSubmission(null)
    pending=null
    cart={};lastVoiceEdit=null;notice='';previous=[]
    dismiss()
    draw()
    showReceipt()
    refresh('sync')
  } catch(e) {
    if(e.status && e.status<500) {
      saveSubmission(null)
      reviewChanged=true
      drawReview()
      bill.querySelector('.warn').textContent=e.message+t('，请返回修改。',' Please edit your order.')
      refresh('sync')
    } else retry()
  } finally {sending=false}
}
function retry() {
  bill.innerHTML=`<h2 id="billTitle">${t('确认订单状态','Check order status')}</h2><p>${t('上次提交尚未收到结果，请用同一个订单号重试，不会重复扣库存。','No confirmation yet. Retry with the same order ID to avoid a duplicate.')}</p><button class="primary" data-action="submit">${t('查询或重试','Check or retry')}</button>`
  if(!bill.open) bill.showModal()
}
bill.oncancel=e=>{cancelVoice();if(sending || savedSubmission() || $('#newDish[aria-busy=true]'))e.preventDefault()}
bill.onclose=()=>{
  if(bill.open)return
  mountVoice()
  pending=null;receipt=null;receiptKey='';reviewChanged=false
  if(bill.classList.contains('past-dialog')){
    bill.classList.remove('past-dialog')
    bill.replaceChildren()
  }
}


function showConfig(c) {
  if(hosted){
    if(c.role!==role||!c.hosted||c.epoch!==epoch)return staleView()
    if($('#provider'))$('#provider').textContent=t('店内菜单 · 本地规则','Menu · Local rules')
    return
  }
  lastConfig=c
  if(route==='/'){
    $('#provider').textContent=c.provider==='cloud'?(c.ready?t('大模型识别 · 仅用虚构信息','AI · Demo data only'):t('云端未配置 · 本地识别','Cloud unavailable · Local')):t('本地识别 · 演示','Offline demo')
    return
  }
  if(route!=='/owner')return
  $('#importAssistant').hidden=c.provider==='cloud'||!!c.diagnostic
}

let stage='active',orderList=[]
const stageMatches=(order,key)=>key==='active'?order.status!=='completed':order.status===key
function orderFilters(){
  return `<div class="queue-stages" role="group" aria-label="${t('按进度筛选','Order status')}">
    ${['active','pending','accepted','completed'].map(key=>
      `<button data-stage="${key}" aria-pressed="${stage===key}">${key==='active'?t('进行中','Active'):stageName(key)} <span>0</span></button>`).join('')}
    </div><div id="kitchenModes" role="group" aria-label="${t('按用餐方式筛选','Filter by service')}">
      ${['全部','堂食','打包'].map(v=>`<button data-filter="${v}" aria-pressed="${kitchenMode===v}">${label(v)} <span>0</span></button>`).join('')}
    </div><p id="queueNote" class="note"></p><section id="orders" aria-live="polite"></section>`
}
function shopCode(){
  const url=location.origin+'/'
  let qr=''
  try{qr=qrSvg(url)}catch{/* Longer domains can use the displayed address. */}
  bill.innerHTML=`<div id="shop-code">
    <h2 id="billTitle">${t('扫码点单','Scan to order')}</h2>
    ${qr||`<p>${t('地址过长，请使用下方网址。','Address too long for the QR. Use this URL.')}</p>`}
    <p>${url}</p>
    <p class="note">${t('请使用本店顾客账号登录。二维码不包含账号和密码。','Use your customer account. The code contains only the shop URL.')}</p>
    <div class="buttons"><button data-action="back">${t('关闭','Close')}</button>
    <button id="print-code" class="primary">${t('打印','Print')}</button></div></div>`
  bill.showModal()
  $('#print-code').onclick=()=>window.print()
}
function hostedStaff(owner){
  const title=owner?t('店主后台','Owner'):t('后厨订单','Kitchen orders')
  document.title=title
  main.innerHTML=`<div class="staff-title"><div><h1>${title}</h1>
    <p>${owner?t('管理菜品和库存，查看订单进度。','Manage dishes, stock and order status.'):
      t('核对取餐号后接单，备好餐品再标记完成。','Check each ticket before accepting it. Mark ready after preparation.')}</p></div>
    <div class="staff-tools"><span class="live" role="status">${t('连接中','Connecting')}</span>
    <button class="secondary" id="refresh-orders">${t('刷新订单','Refresh')}</button>
    ${owner?`<button id="show-code" class="secondary">${t('点单码','Order QR')}</button>`:''}</div></div>
    ${owner?`<div class="owner-columns"><div><div class="menu-editor"><h2>${t('菜品与库存','Menu and stock')}</h2>
      <button id="addDish" class="primary">${ico('plus')}${t('添加菜品','Add dish')}</button></div>
      <section id="products"></section></div>
      <div><h2>${t('订单进度','Order status')}</h2>${orderFilters()}</div></div>`:orderFilters()}`
  if(owner){
    $('#show-code').onclick=shopCode
    $('#addDish').onclick=addDish
  }
  $('#refresh-orders').onclick=()=>refresh('orders')
  $('.queue-stages').onclick=e=>{
    const tab=e.target.closest('[data-stage]')
    if(tab){stage=tab.dataset.stage;drawQueue()}
  }
  $('#kitchenModes').onclick=e=>{
    const tab=e.target.closest('[data-filter]')
    if(tab){kitchenMode=tab.dataset.filter;drawQueue()}
  }
  $('#orders').onclick=e=>{
    const button=e.target.closest('[data-transition]')
    if(button)transition(button)
  }
}

const changing=new Set()
function drawQueue(){
  const sameMode=o=>kitchenMode==='全部'||o.mode===kitchenMode
  const atStage=orderList.filter(o=>stageMatches(o,stage))
  for(const button of document.querySelectorAll('[data-stage]')){
    const key=button.dataset.stage
    button.setAttribute('aria-pressed',String(key===stage))
    button.querySelector('span').textContent=orderList.filter(o=>sameMode(o)&&stageMatches(o,key)).length
  }
  for(const button of document.querySelectorAll('[data-filter]')){
    const key=button.dataset.filter
    button.setAttribute('aria-pressed',String(key===kitchenMode))
    button.querySelector('span').textContent=atStage.filter(o=>key==='全部'||o.mode===key).length
  }
  const visible=atStage.filter(sameMode).sort((a,b)=>stage==='completed'?b.completedAt-a.completedAt:a.createdAt-b.createdAt)
  $('#queueNote').textContent=stage==='completed'?t('最近 100 条完成记录','Last 100 completed orders'):
    t('先显示下单较早的订单','Oldest orders first')
  const actions=role==='kitchen'
  const markup=visible.map(o=>`<article class="ticket" data-order-id="${o.id}" data-order-mode="${o.mode}">
    <div class="section-title"><h2>${ticket(o.id)}</h2><strong>${label(o.mode)}</strong></div>
    <div class="selection">${lines(o.items)}</div>
    <div class="sum">${t('合计','Total')}<b>${price(o.total)}</b></div>
    ${progress(o)}
    ${actions&&o.status!=='completed'?`<button class="primary" data-transition="${o.status==='pending'?'ack':'complete'}"
      data-id="${o.id}" ${changing.has(o.id)?'disabled':''}>
      ${o.status==='pending'?t('接单','Accept'):t('标记完成','Mark ready')} · ${ticket(o.id)}</button>`:''}
    </article>`).join('')||`<p class="blank">${t('当前筛选下暂无订单','No matching orders')}</p>`
  const list=$('#orders')
  if(list.lastMarkup!==markup){
    const focus=document.activeElement.dataset.id, wasFocused=list.contains(document.activeElement)
    list.innerHTML=markup
    list.lastMarkup=markup
    if(wasFocused)(list.querySelector('[data-id="'+focus+'"]')||$('.queue-stages [aria-pressed="true"]')).focus({preventScroll:true})
  }
}
async function transition(button){
  const id=Number(button.dataset.id), action=button.dataset.transition
  if(role!=='kitchen'||changing.has(id))return
  if(action==='complete'){
    const order=orderList.find(o=>o.id===id&&o.status==='accepted')
    if(!order||bill.open)return
    bill.innerHTML=`<h2 id="billTitle">${ticket(id)} · ${label(order.mode)}</h2>
      <div class="selection">${lines(order.items)}</div>
      <p>${t('已备齐以上餐品？顾客将看到订单已完成。','All items ready? The customer will see this order as ready.')}</p>
      <div class="buttons"><button data-action="back">${t('取消','Cancel')}</button>
      <button class="primary" id="mark-ready">${t('确认完成','Confirm ready')}</button></div>`
    bill.showModal()
    const accepted=await new Promise(resolve=>{
      bill.addEventListener('close',()=>resolve(false),{once:true})
      $('#mark-ready').onclick=()=>{resolve(true);bill.close()}
    })
    if(!accepted)return
  }
  changing.add(id)
  button.disabled=true
  try{
    await api('/orders/'+id+'/'+action,{})
    toast(ticket(id)+' · '+stageName(action==='ack'?'accepted':'completed'))
  }catch(err){toast(err.message)}
  finally{
    changing.delete(id)
    if(button.isConnected)button.disabled=false
    refresh('orders')
  }
}

function staffPage() {
  const owner=route==='/owner'
  if(hosted)return hostedStaff(owner)
  const title=owner?t('店主后台','Owner'):t('模拟后厨','Demo kitchen')
  document.title=title+t(' · 陶仙居',' · Taoxianju')
  main.innerHTML=`<div class="staff-title">
    <div><h1>${title}</h1><p>${owner?t('保存后，顾客页面会同步更新。','Saved changes appear on the menu right away.'):t('本页打开时自动收单。关闭页面时，订单会保留到下次打开。','Keep this page open to receive orders. Missed orders appear when you return.')}</p></div>
    <div class="staff-tools"><span class="live" role="status">${t('连接中','Connecting')}</span>
    ${owner?`<button id="restore">${t('恢复样例菜单','Reset samples')}</button>`:''}</div></div>
    ${owner?`${loyalty.link()}<section id="mobileShare"></section><div class="owner-columns"><div><div class="menu-editor"><h2>${t('菜品与库存','Menu and stock')}</h2><button id="addDish" class="primary">${t('添加菜品','Add dish')}</button></div><section id="products"></section></div><div><h2>${t('后厨收单','Kitchen orders')}</h2><section id="orders"></section></div></div><div id="importAssistant" hidden></div>`:
    `<div id="kitchenModes" role="group" aria-label="${t('按用餐方式筛选','Filter by service')}">
      ${['全部','堂食','打包'].map(v=>`<button data-filter="${v}" aria-pressed="${kitchenMode===v}">${label(v)} <span>0</span></button>`).join('')}
    </div>
    <p class="blank" id="noMatches" hidden>${t('暂无这种用餐方式的订单。','No orders for this service yet.')}</p>
    <section id="orders"></section>`}`
  if(!owner)$('#kitchenModes').onclick=e=>{
    const choice=e.target.closest('[data-filter]')
    if(choice){kitchenMode=choice.dataset.filter;showKitchenMode()}
  }
  if(owner)sharing()
  if(owner)$('#restore').onclick=()=>{
    bill.innerHTML=`<h2 id="billTitle">${t('恢复样例菜单','Reset samples')}</h2><p class="note">${t('四款样例餐品将重新上架，恢复原价和各 10 份库存。新增菜品和已有订单会保留。','Restore the four sample dishes, categories, prices and 10 portions each. New dishes and orders stay.')}</p>
      <div class="buttons"><button data-action="back">${t('取消','Cancel')}</button><button id="confirmRestore" class="primary">${t('确认恢复','Reset')}</button></div>`
    bill.showModal()
    $('#confirmRestore').onclick=async e=>{
      e.currentTarget.disabled=true
      try {
        syncMenu(await api('/restore',{}))
        toast('已恢复原价、在售状态和库存')
      } catch(err){toast(err.message)}
      finally{bill.close()}
    }
  }
  if(owner){
    $('#importAssistant').innerHTML=`<h3>${t('已有助手设置文件？','Have an assistant profile?')}</h3>
       <p>${t('选择服务方给你的店内助手或离线助手文件，无需填写密钥。仅本次运行生效。云端问答可能计费。','Choose the shop or offline profile supplied by your provider. Valid for this session. Cloud requests may incur charges.')}</p>
       <input hidden id="assistantFile" type="file" accept=".json">
       <button type="button" id="chooseAssistant" class="secondary">${t('导入助手设置','Import profile')}</button>
       <p role="alert" id="importError"></p>`
    $('#addDish').innerHTML=ico('plus')+t('添加菜品','Add dish')
    $('#addDish').onclick=addDish
    $('#chooseAssistant').onclick=()=>$('#assistantFile').click()
    $('#assistantFile').onchange=async e=>{
      const file=e.target.files[0]
      e.target.value=''
      if(!file)return
      const error=$('#importError'), button=$('#chooseAssistant')
      error.textContent=''
      if(!file.size||file.size>1024){error.textContent=t('请选择服务方提供的助手文件。','Choose an assistant profile from your provider.');return}
      button.disabled=true
      try {
        const data=JSON.parse(await file.text())
        if(!data||Object.keys(data).length!==1||!['local','shop'].includes(data.assistant))throw new SyntaxError()
        await api('/assistant/import',{assistant:data.assistant})
        $('#importAssistant').hidden=true
        toast(data.assistant==='local'?t('已锁定本地助手','Offline assistant selected'):t('已导入，首次提问时验证连接','Imported. The first question will test the connection.'))
        refresh('sync')
      }catch(err){error.textContent=err instanceof SyntaxError?t('请选择不含密钥的助手设置文件。','Choose a profile without credentials.'):err.message}
      finally{button.disabled=false}
    }
  }
}
function products(changes) {
  for(const i of changes) {
    const old=$('#product-'+i.id)
    if(hosted&&old?.dataset.dirty){
      old.querySelector('.stock-conflict')?.remove()
      const warning=document.createElement('div')
      warning.className='stock-conflict'
      warning.setAttribute('role','alert')
      warning.textContent=t('库存或价格已更新。当前在店库存 '+i.stock+' 份，单价 '+price(i.price)+'。请先核对，避免覆盖他人修改。',
        'Menu changed. Current stock '+i.stock+', price '+price(i.price)+'. Check before editing again.')
      const reset=document.createElement('button')
      reset.type='button'
      reset.className='secondary'
      reset.textContent=t('放弃修改并载入最新','Discard edits and reload')
      reset.onclick=()=>{
        delete old.dataset.dirty
        products([i])
        document.getElementById(old.id).elements.price.focus()
      }
      warning.append(reset)
      old.append(warning)
      old.querySelectorAll('button:not(.stock-conflict button)').forEach(b=>b.disabled=true)
      continue
    }
    if(old?.dataset.dirty)toast(dishName(i)+t('库存或价格已更新，请重新编辑。',' changed. Please edit again.'))
    const form=document.createElement('form')
    form.id='product-'+i.id
    form.className='product'
    form.autocomplete='off'
    form.innerHTML=`<div class="product-name"><div class="mini">${pictures[i.id]}</div>
      <div><h3>${dishName(i)}</h3><span class="${unavailable(i)?'sold':'selling'}">${unavailable(i)?t('已售罄','Sold out'):t('在售','Available')} · ${t('剩余 '+i.stock+' 份',i.stock+' left')}</span></div></div>
      <label>${t('单价（元）','Price (¥)')}<input aria-label="${dishName(i)}${t('单价',' price')}" required type="number" min=".01" max="9999.99" step=".01" name="price" value="${(i.price/100).toFixed(2)}"></label>
      <label>${t('可售份数','Portions')}<input aria-label="${dishName(i)}${t('库存',' stock')}" required type="number" name="stock" min="0" max="9999" step="1" value="${i.stock}"></label>
      <div class="buttons"><button type="button" name="toggle" aria-label="${t(i.soldOut?'恢复'+i.name+'在售':'标记'+i.name+'售罄',(i.soldOut?'Restock ':'Mark sold out ')+dishName(i))}">${i.soldOut?t('恢复在售','Restock'):t('标记售罄','Sold out')}</button>
      <button class="primary" aria-label="${t('保存','Save ')}${dishName(i)}" type="submit">${t('保存','Save')}</button></div>`
    form.querySelector('.product-name>div:last-child').insertAdjacentHTML('beforeend',
      `<select name="category" aria-label="${dishName(i)}${t('分类',' category')}">${categoryOptions(i.category)}</select>`)
    if(!desc[i.id]){
      const edit=document.createElement('button')
      edit.type='button'
      edit.className='review-dish'
      edit.textContent=i.generatedFields?.length?t('核对 AI 资料','Review AI details'):t('编辑资料','Edit details')
      edit.setAttribute('aria-label',edit.textContent+' · '+dishName(i))
      edit.onclick=()=>{
        if(form.dataset.dirty)return toast(t('请先保存当前价格、库存和分类。','Save your menu changes first.'))
        reviewDish(i)
      }
      form.elements.category.after(edit)
    }
    if(!i.stock && !i.soldOut) {
      form.elements.toggle.disabled=true
      form.elements.toggle.textContent=t('补货后保存','Restock first')
    }
    form.oninput=()=>form.dataset.dirty='1'
    form.elements.toggle.onclick=()=>{if(form.reportValidity())save(true)}
    form.onsubmit=e=>{e.preventDefault();save(false)}
    async function save(toggle){
      if(form.dataset.saving||form.querySelector('.stock-conflict'))return
      form.dataset.saving='1'
      const payload={id:i.id,category:form.elements.category.value,price:Math.round(Number(form.elements.price.value)*100),
        stock:Number(form.elements.stock.value),soldOut:toggle?!i.soldOut:i.soldOut,version:i.version}
      delete form.dataset.dirty
      if(hosted)for(const field of form.elements)field.disabled=true
      try {
        const data=await api('/menu',payload)
        syncMenu(data)
        toast(dishName(i)+t('已更新',' updated'))
      } catch(err) {
        form.dataset.dirty='1'
        toast(err.message)
        refresh('menu')
      } finally {
        delete form.dataset.saving
        if(hosted&&form.isConnected){
          for(const field of form.elements)field.disabled=false
          if(!i.stock&&!i.soldOut)form.elements.toggle.disabled=true
        }
      }
    }
    if(old)old.replaceWith(form)
    else if(!desc[i.id])$('#products').prepend(form)
    else $('#products').append(form)
  }
}
let kitchenMode='全部'
function showKitchenMode(){
  const tabs=$('#kitchenModes')
  if(!tabs)return
  const orders=[...document.querySelectorAll('#orders .ticket')]
  for(const button of tabs.querySelectorAll('button')){
    const value=button.dataset.filter
    button.setAttribute('aria-pressed',String(value===kitchenMode))
    button.querySelector('span').textContent=orders.filter(o=>value==='全部'||o.dataset.orderMode===value).length
  }
  for(const order of orders)order.hidden=kitchenMode!=='全部'&&order.dataset.orderMode!==kitchenMode
  $('#noMatches').hidden=!orders.length||orders.some(o=>!o.hidden)
}
async function kitchen() {
  const orders=await api('/orders')
  if(hosted){
    orderList=orders
    drawQueue()
    return
  }
  $('#orders').innerHTML=orders.map(order=>`<article class="ticket" data-order-mode="${order.mode}">
     <div class="section-title"><h2>${ticket(order.id)}</h2><strong>${label(order.mode)}</strong></div>
     <div class="selection">${lines(order.items)}</div>${savings(order)}
     <div class="sum">${t('合计','Total')}<b>${price(order.total)}</b></div>
     <div class="times"><span>${t('下单','Placed')} ${clock(order.createdAt)}</span>
     <span>${order.receivedAt?t('收单 ','Received ')+clock(order.receivedAt):t('正在收单…','Receiving…')}</span></div>
     </article>`).join('')||`<div class="blank">${ico('chef')}<h2>${t('等待新订单','Waiting for orders')}</h2><p>${t('顾客确认下单后，餐单将自动出现在这里。','Confirmed orders will appear here.')}</p><a href="/" target="_blank" rel="noopener">${t('打开点单页 ↗','Open menu ↗')}</a></div>`
  // Filtering changes visibility only. Receive every ticket, including hidden ones.
  showKitchenMode()
  for(const o of orders) if(!o.receivedAt)await api('/orders/'+o.id+'/ack',{})
}

function syncMenu(data) {
  // A delayed request from before an addition must never drop a newly shown dish.
  if(data.length<menu.length)return
  // Older running servers may still return the original four bare menu rows.
  for(const row of data){
    if(!row.category||['热菜','小吃'].includes(row.category))row.category=({noodle:'主食',soy:'饮品'})[row.id]||'小菜'
  }
  const changed=data.filter(i=>!menu.some(old=>old.id===i.id && old.version>=i.version))
  if(!changed.length){
    if(hosted&&!menu.length&&route==='/'&&!$('#emptyCategory'))draw()
    if(hosted&&!menu.length&&route==='/owner')$('#products').textContent=t('还没有菜品，请先添加。','Add your first dish.')
    return
  }
  const hadMenu=menu.length>0
  // Ignore out-of-order fetch responses, including the editor's own SSE signal.
  menu=data.map(i=>menu.find(old=>old.id===i.id && old.version>i.version)||i)
  for(const row of changed)if(!desc[row.id])pictures[row.id]=dish('custom',row.category)
  if(route==='/owner'){
    if(hosted&&!hadMenu)$('#products').replaceChildren()
    return products(changed)
  }
  loyalty?.menuChanged()
  if(hadMenu) {
    if(!$('#reply').hidden) {dismiss();toast('菜单有变化，请再问一次。')}
    previous=[]
    if(!sending && !savedSubmission() && changed.some(i=>cart[i.id])) {
      notice=t('菜单已更新，请核对价格和份数。','Menu updated. Check prices and quantities.')
      if(pending) {reviewChanged=true;drawReview()}
      else toast(notice)
    }
  }
  draw()
}

document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-action]')
  if(!btn || btn.disabled)return
  if(['plus','minus','remove','clear','apply','mode'].includes(btn.dataset.action))lastVoiceEdit=null
  if(btn.dataset.action==='submit')cancelVoice()
  touchTurn(signal=>pageAction(btn.dataset,btn,signal))
})
function pageAction({action,id,mode:nextMode},btn,signal){
  switch(action) {
    case 'category':
      group=id
      showMenu()
      $('#categories [aria-pressed=true]').focus({preventScroll:true})
      return
    case 'ask':return ask(btn.textContent,false,signal)
    case 'detail':return showDetail(id)
    case 'listen':return speak(btn)
    case 'dismiss':return dismiss()
    case 'apply':return applyDraft()
    case 'clear':cart={}; break
    case 'mode':
      mode=nextMode
      if(draft?.items?.length)draft.mode=mode
      if(pending){pending.mode=mode;drawReview()}
      break
    case 'plus':
      if((cart[id]||0)>=maxQuantity||unavailable(menu.find(i=>i.id===id)))return
      cart[id]=(cart[id]||0)+1
      break
    case 'minus':cart[id]--;break
    case 'remove':delete cart[id];break
    case 'review':return review()
    case 'history':return openHistory()
    case 'refresh-history':return hostedHistory()
    case 'refresh-receipt':return refresh('orders')
    case 'retry-ticket':return loadTicket(btn.closest('article'),Number(id))
    case 'back':return bill.close()
    case 'submit':return submit()
    default:return
  }
  notice=''
  draw()
}

let refreshInProgress=false, queued=false, reconnect
async function refresh(topic) {
  if(stale)return
  if(refreshInProgress){queued=true;return}
  refreshInProgress=true
  try {
    if((hosted||route!=='/kitchen')&&(topic==='sync'||topic.includes('config')))showConfig(await api('/config'))
    if(stale)return
    if(route!=='/kitchen' && (topic==='sync'||topic.includes('menu')))syncMenu(await api(route==='/owner'?'/owner/menu':'/menu'))
    if(loyalty&&(topic==='sync'||topic.includes('orders')||topic.includes('members'))){
      const prev=loyalty.member()?.id
      await loyalty.refresh()
      if(bill.open&&prev!==loyalty.member()?.id&&bill.classList.contains('past-dialog'))bill.close()
      if(pending?.memberId&&!sending&&!savedSubmission()&&
        !loyalty.stillValid(pending)){
        reviewChanged=true
        drawReview()
        bill.querySelector('.warn').textContent=t('会员身份、积分或券状态变更，请返回重新核对。','Account, points or voucher changed. Review again.')
      }
      if(bill.open&&loyalty.member()){
        for(const node of bill.querySelectorAll('[data-member-order]')){
          const order=loyalty.orders().find(o=>o.id===Number(node.dataset.memberOrder))
          if(order)node.innerHTML=pastTicket(order)
        }
      }
    }
    if(topic==='sync'||topic.includes('orders')){
      if(route==='/kitchen'||route==='/owner')await kitchen()
      if(route==='/'){
        await checkReceipt()
        if(hosted&&bill.open&&$('#pastTickets'))await hostedHistory()
        if(bill.open)for(const card of bill.querySelectorAll('#pastTickets [data-pending]')){
          loadTicket(card,Number(card.dataset.pending))
        }
      }
    }
    if($('.live'))$('.live').textContent=t('店内同步中','Live')
    clearTimeout(reconnect)
  } catch {
    if($('.live'))$('.live').textContent=t('正在重连','Reconnecting')
    else toast('连接中断，正在重试…')
    clearTimeout(reconnect)
    reconnect=setTimeout(()=>refresh('sync'),2000)
  } finally {
    refreshInProgress=false
    if(queued) {queued=false;refresh('sync')}
  }
}
$('#language').onclick=()=>{
  if(hosted&&$('.stock-conflict'))return toast(t('请先核对库存更新。','Please check stock updates first.'))
  cancelVoice()
  stopReading()
  $('#toast').hidden=true
  setLanguage(!en)
  header()
  if(route==='/'){
    const input=$('#question').value, open=!$('#reply').hidden
    customer()
    $('#question').value=input
    draw()
    if(open&&draft)showAnswer(draft)
  }else{
    const edits=[...document.querySelectorAll('.product[data-dirty]')].map(form=>[form.id,new FormData(form)])
    staffPage()
    if(route==='/owner'){
      products(menu)
      for(const [id,fields] of edits){
        const form=document.getElementById(id)
        for(const [key,value] of fields)form.elements[key].value=value
        form.dataset.dirty='1'
      }
    }
    refresh('sync')
  }
  if(lastConfig)showConfig(lastConfig)
  if(loyalty?.visible())loyalty.switchPage()
  else loyalty?.paintLink()
}
if(route==='/'){
  customer()
  const confirmed=savedSubmission()
  if(confirmed){pending=JSON.parse(confirmed);retry()}
} else staffPage()
if(loyalty?.visible())loyalty.switchPage()
else loyalty?.paintLink()
refresh('sync')
if(document.body.hasAttribute('data-relay')){
  // Temporary HTTPS tunnels can buffer server-sent events.
  setInterval(()=>{if(!document.hidden)refresh('menu,orders')},2200)
}else{
  const events=new EventSource('/api/events')
  events.onmessage=e=>refresh(e.data)
  events.onerror=()=>{ if($('.live'))$('.live').textContent=t('正在重连','Reconnecting') }
}
window.addEventListener('pageshow',e=>{if(e.persisted)hosted?location.reload():refresh('sync')})
if(hosted)window.addEventListener('pagehide',()=>{
  inFlight=pending=receipt=draft=null
  orderList=[];cart={};menu=[];previous=[];receiptKey=''
  main.replaceChildren()
  bill.replaceChildren()
  $('#toast').replaceChildren()
})
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh('sync')})


// The guest listener is opened explicitly on one private interface by the owner.
async function sharing(body) {
  const box=$('#mobileShare')
  try {
    const {addresses,link}=await api('/mobile',body)
    const secure=link?.startsWith('https:')
    box.innerHTML=`<div class="share-intro"><h3>${t('手机点单','Mobile ordering')}${secure?' · HTTPS':''}</h3>
      <p>${link?(secure?t('手机连同一 Wi-Fi 后扫码。请先确认设备信任证书，网页听写还需浏览器支持。','Scan on the same Wi-Fi. The device must trust the certificate. Dictation requires browser support.'):t('同一可信 Wi-Fi 扫码。HTTP 未加密，只用虚构会员，可用键盘听写。','Trusted Wi-Fi only. HTTP is unencrypted. Use fictional accounts and keyboard dictation.')):
      addresses.length?t('仅在可信 Wi-Fi 下演示。同网演示使用未加密 HTTP，请用虚构账号。','Trusted Wi-Fi only. LAN demo uses unencrypted HTTP. Use fictional accounts.'):t('未找到局域网地址，请连接 Wi-Fi 后重试。','No local network found. Connect to Wi-Fi and retry.')}</p></div>
      <div class="share-actions">${link?`<input aria-label="${t('手机点单链接','Mobile ordering link')}" readonly id="phoneLink" value="${link}">
      <button class="primary" id="showCode">${t('展示二维码','Show QR code')}</button><button class="secondary" id="copyLink">${t('复制链接','Copy link')}</button>`:
      addresses.length>1?`<select aria-label="${t('局域网地址','Network address')}" id="address">${addresses.map(ip=>`<option>${ip}</option>`).join('')}</select>`:''}
      <button id="toggleLink" class="${link?'secondary':'primary'}">${link?t('关闭手机点单','Stop sharing'):addresses.length?t('开启手机点单','Enable mobile orders'):t('重试','Retry')}</button>
      ${!link&&addresses.length?`<button id="demoLink" class="secondary">${t('同网演示（HTTP）','LAN demo (HTTP)')}</button>`:''}</div>`
    if($('#demoLink'))$('#demoLink').onclick=async e=>{
      const choice=e.currentTarget
      choice.disabled=true
      try{
        await sharing({address:$('#address')?.value||addresses[0],lanDemo:true})
        if(!bill.open)$('#showCode')?.click()
      }finally{choice.disabled=false}
    }
    $('#toggleLink').onclick=async e=>{
      const button=e.currentTarget
      button.disabled=true
      await sharing(link?{address:null}:addresses.length?{address:$('#address')?.value||addresses[0]}:undefined)
      button.disabled=false
    }
    if(link)$('#showCode').onclick=()=>{
      bill.classList.add('qr-dialog')
      bill.innerHTML=`<h2 id="billTitle">${t('陶仙居 · 扫码点单','Taoxianju · Scan to order')}</h2>
        <p>${secure?'HTTPS · ':''}${t('手机连上与电脑相同的 Wi-Fi','Connect your phone to the same Wi-Fi.')}</p>
        ${qrSvg(link)}
        <p>${secure?t('扫码后点「会员登录」，也可直接点单。模拟订单无需支付。','Scan and log in or continue as a guest. No payment required.'):t('扫码后点「会员登录」。同网 HTTP 未加密，只用虚构账号。','Scan for Member login. HTTP is unencrypted. Fictional accounts only.')}</p>
        <button data-action="back" class="primary">${t('返回后台','Back to owner')}</button>`
      bill.addEventListener('close',()=>bill.classList.remove('qr-dialog'),{once:true})
      bill.showModal()
    }
    if(link&&location.hash==='#qr'&&!bill.open){
      history.replaceState(null,'',location.pathname+location.search)
      $('#showCode').click()
    }
    if(link)$('#copyLink').onclick=async ()=>{
      try {await navigator.clipboard.writeText(link);toast('手机点单链接已复制')}
      catch {$('#phoneLink').select();toast('请复制选中的链接')}
    }
  } catch(e) {toast(e.message)}
}

function dishTextFields(){
  return `<div class="dish-pair">
    <label>${t('主要食材','Ingredients')}<input name="ingredients" maxlength="60" placeholder="${t('如乌梅、山楂','e.g. Plum, hawthorn')}"></label>
    <label>${t('口味介绍','Flavor')}<input name="taste" maxlength="32" placeholder="${t('如清爽酸甜','e.g. Sweet and tangy')}"></label>
  </div>
  <label>${t('英文菜名（选填）','English name (optional)')}<input name="nameEn" maxlength="48" placeholder="Plum Drink" autocomplete="off"></label>
  <label>${t('英文介绍（选填）','English description (optional)')}<input name="descriptionEn" maxlength="100" placeholder="A sweet and tangy plum drink."></label>`
}

function reviewDish(item){
  const generated=item.generatedFields||[]
  bill.innerHTML=`<form id="newDish" autocomplete="off">
    <h2 id="billTitle">${item.name} · ${t('菜品资料','Dish details')}</h2>
    <p class="note">${generated.length?t('请核对标有 AI 的内容，尤其是食材。无法确认的内容可以清空。','Check the AI drafts, especially ingredients. Clear any details you cannot verify.'):t('保存后同步更新顾客菜单。','Save to update the customer menu.')}</p>
    ${dishTextFields()}
    <p role="alert" class="warn"></p>
    <div class="buttons"><button type="button" data-action="back">${t('取消','Cancel')}</button>
    <button class="primary" type="submit">${generated.length?t('核对并保存','Confirm and save'):t('保存资料','Save details')}</button></div>
  </form>`
  const form=$('#newDish')
  for(const input of form.querySelectorAll('input')){
    input.value=item[input.name]||''
    if(generated.includes(input.name))input.insertAdjacentHTML('beforebegin',' <small class="ai-note" aria-hidden="true">AI</small>')
  }
  form.onsubmit=async e=>{
    e.preventDefault()
    if(form.hasAttribute('aria-busy'))return
    const review=Object.fromEntries(new FormData(form))
    form.setAttribute('aria-busy','true')
    for(const el of form.elements)el.disabled=true
    try{
      syncMenu(await api('/menu',{id:item.id,version:item.version,review}))
      bill.close()
      toast(t('菜品资料已更新','Dish details updated'))
    }catch(err){
      form.querySelector('.warn').textContent=err.message
      if(err.status===409)refresh('menu')
    }finally{
      form.removeAttribute('aria-busy')
      for(const el of form.elements)el.disabled=false
    }
  }
  bill.showModal()
}

function addDish(){
  bill.innerHTML=`<form id="newDish" autocomplete="off">
    <h2 id="billTitle">${t('添加菜品','Add dish')}</h2>
    <div class="dish-pair basics">
      <label>${t('菜名','Dish name')}<input name="name" maxlength="18" required placeholder="${t('例如，酸梅汤','e.g. Plum Drink')}" autocomplete="off"></label>
      <label>${t('单价（元）','Price (¥)')}<input name="price" type="number" inputmode="decimal" min=".01" max="9999.99" step=".01" required placeholder="6.50"></label>
    </div>
    <p class="note" id="completionHelp"></p>
    <details id="advancedDish">
      <summary>${hosted?t('分类、库存与资料','Category, stock and details'):t('高级选项','Advanced options')+' <small>'+t('选填','Optional')+'</small>'}</summary>
      <div class="dish-pair">
        <label>${t('菜品分类','Category')}<select name="category" aria-label="${t('菜品分类','Category')}" aria-describedby="categoryHelp">
          <option value="">${t('自动分类','Auto-detect')}</option>${categoryOptions()}
        </select></label>
        <label>${t('初始可售份数','Initial portions')}<input name="stock" type="number" inputmode="numeric" min="0" max="9999" step="1" placeholder="${t('默认 10 份','Default 10')}"></label>
      </div>
      <p id="categoryHelp" role="status"></p>
      ${dishTextFields()}
      <p class="note">${hosted?t('库存填 0 即售罄。请核实菜品和食材信息。','Zero stock marks the dish sold out. Verify dish details.'):t('库存填 0 即售罄。请只填写演示菜品资料。','Zero stock marks the dish sold out. Use demo data only.')}</p>
    </details>
    <p role="alert" class="warn"></p>
    <div class="buttons"><button type="button" data-action="back">${t('取消','Cancel')}</button><button class="primary" type="submit">${t('保存菜品','Save dish')}</button></div>
    </form>`
  const form=$('#newDish'), save=form.querySelector('[type=submit]')
  const advanced=$('#advancedDish'),select=form.elements.category,hint=$('#categoryHelp'),warn=form.querySelector('.warn')
  if(hosted){
    advanced.open=true
    select.required=true
    select.options[0].textContent=t('请选择分类','Choose category')
  }
  const needsAI=()=>['category','ingredients','taste','nameEn','descriptionEn'].some(key=>!form.elements[key].value.trim())
  const describe=()=>{
    const stock=form.elements.stock.value||'10'
    if(hosted){
      $('#completionHelp').textContent=t('初始库存 '+stock+' 份。未填的介绍会留空。','Initial stock '+stock+'. No automatic descriptions.')
      return
    }
    const note=!needsAI()?t('资料已填齐，无需调用 AI。','All details filled. No AI request.')
      :lastConfig?.ready?t('保存时由 AI 补全未填的资料，可能消耗额度。','AI fills missing details on save. Charges may apply.')
      :t('离线演示，按菜名自动分类，空白介绍不生成。','Offline demo. Categories use offline rules. Descriptions stay blank.')
    $('#completionHelp').textContent=t('初始库存 '+stock+' 份。','Initial stock '+stock+'. ')+note
    if(!select.hasAttribute('aria-invalid'))hint.textContent=select.value
      ?t('以手选分类为准。','Manual selection takes priority.')
      :lastConfig?.ready?t('留空时由 AI 分类。','Leave blank for AI classification.'):t('使用本地规则分类。','Using offline rules.')
  }
  form.oninput=describe
  select.onchange=()=>{select.removeAttribute('aria-invalid');warn.textContent='';describe()}
  form.addEventListener('invalid',e=>{if(advanced.contains(e.target))advanced.open=true},true)
  describe()
  form.onsubmit=async e=>{
    e.preventDefault()
    if(save.disabled)return
    const data=Object.fromEntries(new FormData(form))
    data.name=data.name.trim()
    if(!data.name){warn.textContent=t('请填写菜品名称。','Enter a dish name.');return}
    data.price=Math.round(Number(data.price)*100)
    for(const key of ['category','stock','ingredients','taste','nameEn','descriptionEn']){
      if(!data[key].trim())delete data[key]
    }
    if('stock' in data)data.stock=Number(data.stock)
    const buttons=[...form.elements]
    select.removeAttribute('aria-invalid')
    describe()
    buttons.forEach(el=>el.disabled=true)
    form.setAttribute('aria-busy','true')
    warn.textContent=''
    save.textContent=lastConfig?.ready&&needsAI()?t('正在补全…','Filling details…'):t('正在保存…','Saving…')
    try{
      const fresh=await api('/menu/add',data)
      syncMenu(fresh)
      if(form.isConnected)bill.close()
      const item=fresh.at(-1)
      const source={
        cloud:t('云端分类','Cloud classification'),
        local:t('本地规则分类','Offline rules'),
        fallback:t('云端未能确认，已用本地规则分类','Cloud result unavailable. Used offline rules')
      }[item.categorySource]
      const info=item.generatedFields?.length?t('已补全资料，请核对','Review AI details'):
        lastConfig?.ready&&needsAI()?t('未生成介绍，可手填','No description generated. Edit details manually.'):''
      const summary=[source,label(item.category),info].filter(Boolean).join(' · ')
      toast(dishName(item)+t('已添加 · ',' added · ')+summary)
      const product=$('#product-'+item.id)
      if(source&&product?.elements.category.value===item.category){
        const status=document.createElement('small')
        status.className='category-source'
        status.textContent=source
        product.elements.category.after(status)
        product.elements.category.addEventListener('change',()=>status.remove(),{once:true})
      }
    }catch(err){
      if(err.status===400||err.status===422)advanced.open=true
      if(err.status===422){
        select.setAttribute('aria-invalid','true')
        hint.textContent=err.message
      }else warn.textContent=err.message
    }finally{
      buttons.forEach(el=>el.disabled=false)
      form.removeAttribute('aria-busy')
      save.textContent=t('保存菜品','Save dish')
      if(select.hasAttribute('aria-invalid'))select.focus()
    }
  }
  bill.showModal()
}
