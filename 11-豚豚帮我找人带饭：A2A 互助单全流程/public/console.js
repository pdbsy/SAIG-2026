import './rounds.js'
import {canReply,number} from './campus.js'
const $=sel=>document.querySelector(sel)
const tabs={
  11:['互助单','people'],12:['隐私与授权','shield'],13:['冻结与账本','log'],
  14:['信用与刷分','shield'],15:['匹配进度','pin'],16:['豚豚日记','pen'],
  auto:['自主接单','bolt'],todo:['待我授权','clock'],dispute:['订单争议','log'],staff:['模拟人工复核','swap']
}
const pending=c=>['待复核','申诉中'].includes(c.status)
const fmt=t=>new Date(t).toLocaleString('zh-CN',{hour12:false})
const phase={invited:'等接单',confirm:'待双确认',agreed:'待取餐',picked:'配送中',delivered:'待收货',dispute:'争议中',review:'待互评',done:'已完成',unmatched:'已解冻',refunded:'已退款',draft:'待授权',compose:'编辑中'}
const toggle=(id,label,on)=>`<label class="tick"><input name="${id}" type="checkbox" ${on?'checked':''}>${label}</label>`
const field=(key,label,value,type='number',min=0,max=100)=>`<label>${label}<input name="${key}" required type="${type}" value="${value}" ${type==='number'?`min="${min}" max="${max}"`:''}></label>`
const save=label=>`<button class="primary">${label}</button>`
const jump=(task,label='查看订单')=>`<button class="link" data-jump="${task}">${label} →</button>`
const card=(heading,content)=>`<section class="block"><h3>${heading}</h3>${content}</section>`
const empty=t=>`<p class="empty">${t}</p>`
const link=(tab,label)=>`<a href="#${tab}">${label} →</a>`
const delta=n=>n>0?'+'+n:String(n)
const sumBox=rows=>`<div class="summary">${rows.map(([k,v])=>`<div><small>${k}</small><strong>${v}</strong></div>`).join('')}</div>`
const post=async(path,headers,body)=>{
  const res=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)})
  const data=await res.json()
  if(!res.ok)throw Error(data.error)
  return data
}
export function consoleUI({account,endpoint,send,select,notify,icon,esc,avatar,refresh}){
  const rail=$('#rail'),panel=$('#console'),drawer=$('#drawer')
  let state,desk,main,orders,me,staff,token,tab,opened=new Set()
  const setExpanded=on=>{
    drawer.setAttribute('aria-expanded',String(on))
    rail.classList.toggle('expanded',on)
    if(on){
      const rect=drawer.getBoundingClientRect()
      rail.style.setProperty('--drawer-edge',Math.ceil(rect.bottom)+'px')
      rail.style.setProperty('--drawer-height',Math.ceil(rect.height)+'px')
    }
  }
  const compact=matchMedia('(max-width:1150px)')
  compact.addEventListener('change',()=>setExpanded(false))
  drawer.onclick=()=>{
    const show=!rail.classList.contains('expanded')
    setExpanded(show)
    if(show)(rail.querySelector('[aria-current="page"]')||rail.querySelector('a'))?.focus()
  }
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&rail.classList.contains('expanded')&&!document.querySelector('dialog[open]')){
      setExpanded(false)
      drawer.focus({preventScroll:true})
    }
  })
  document.addEventListener('focusin',event=>{
    if(rail.classList.contains('expanded')&&!rail.contains(event.target)&&event.target!==drawer)setExpanded(false)
  })
  rail.onclick=event=>{
    if(!event.target.closest('a')||event.ctrlKey||event.metaKey||event.shiftKey)return
    setExpanded(false)
    $('main').focus({preventScroll:true})
  }
  const name=id=>state.people.find(p=>p.id===id).name
  const cmd=(type,data)=>post(endpoint,{'X-Demo-Owner':state.actor},{type,data,task:main.task,rev:main.rev,id:crypto.randomUUID()})
  function pendingOrders(){
    return orders.filter(o=>canReply(o,account)||o.requester===account&&['draft','delivered'].includes(o.phase)||
      o.phase==='confirm'&&!o.confirmed.includes(account))
  }
  function nav(){
    const counts={13:desk.wallet.frozen+' 分',14:desk.cases.filter(pending).length,auto:desk.auto.enabled?'已开启':'手动',
      todo:pendingOrders().length,dispute:desk.disputes.filter(d=>!d.decision).length,16:desk.diaries.length,
      15:orders.filter(o=>o.requester===account&&o.phase==='invited').length}
    const path=location.pathname==='/'?'/':'/'+number(account)
    const focused=Array.from(rail.querySelectorAll('a')).indexOf(document.activeElement)
    const current=location.pathname==='/map'?null:tab
    const item=k=>`<a href="${path}#${k}" ${current===k?'aria-current="page"':''}>${icon(tabs[k][1])}${tabs[k][0]}${counts[k]!=null?`<b class="${counts[k]&&['14','todo','dispute'].includes(k)?'urgent':''}">${k==='14'?'待处理 '+counts[k]:counts[k]}</b>`:''}</a>`
    rail.innerHTML=`<div class="rail-title">${avatar(account)}<div>${me.name}的控制台<small>虚拟账号 /${number(account)}</small></div></div>
      <a class="rail-total" href="${path}#13">正在冻结<span><b>${desk.wallet.frozen}</b> 积分</span>${icon('next')}</a>
      ${['11','auto','todo','dispute'].map(item).join('')}<h4>我的互助</h4>
      ${['12','13','14','15','16'].map(item).join('')}<h4>演示身份</h4>${item('staff')}`
    if(focused>=0)rail.querySelectorAll('a')[focused]?.focus({preventScroll:true})
    drawer.innerHTML=`<span>☰　${current?tabs[tab][0]:'地图与课表'}</span><small>冻结 ${desk.wallet.frozen}　刷分待办 ${counts[14]}</small>`
    drawer.setAttribute('aria-label','控制台 · '+drawer.textContent)
  }
  function accounts(){
    return `<div class="switch-roles">${state.people.map(p=>`<a href="/${number(p.id)}#auto">/${number(p.id)} ${name(p.id)}</a>`).join('')}</div>`
  }
  function delegatedOrders(){
    const accepted=orders.filter(o=>o.auto&&o.candidate===account&&['confirm','agreed'].includes(o.phase))
    return accepted.length?card('豚豚已代接 · 尚未取餐',accepted.map(o=>`<div class="line delegated-order">
        <div><b>${esc(o.draft.item)} · ${phase[o.phase]}</b><small>${o.task} · 跑腿费 ${o.draft.fee} 积分</small></div>
        <div class="buttons">${jump(o.task)}<button class="secondary cancel-accepted" data-do="withdraw" data-task="${o.task}">取消订单</button></div>
        </div>`).join('')):''
  }
  function autonomy(){
    const a=desk.auto
    return `<div class="lead"><div><b>${a.enabled?'豚豚可以代我接单':'当前由我手动接单'}</b><p>仅代答接单意愿。费用、见面和位置仍需本人逐单同意。</p></div>
      ${a.enabled?'<button class="secondary" data-stop>立即关闭</button>':''}</div>
      <div id="delegated-orders">${delegatedOrders()}</div>
      <form id="auto-form">
        ${toggle('enabled','我授权豚豚按以下规则自主接单（含当前待回复邀请）',a.enabled)}
        <div class="grid-form">${field('start','开始时间',a.start,'time')}${field('end','最晚送达',a.end,'time')}
        ${field('minFee','最低跑腿费 · 积分',a.minFee)}${field('maxDistance','最远全程 · 米',a.maxDistance,'number',1,5000)}</div>
        ${toggle('preferred','仅代接我偏好的餐品',a.preferred)}${toggle('publicOnly','仅代接公共地点，宿舍单交给我',a.publicOnly)}
        <p>超出代接条件或另有交接时转本人。关闭代接只影响新邀请。取餐前，即使双方已经确认，仍可取消订单。</p>
        ${save('保存自主接单设置')}
      </form>
      ${card('最近的决定',desk.audit.map(r=>`<div class="line"><div><b>${r.reason}</b><small>${fmt(r.at)} · ${r.task||'授权设置'}</small></div>${orders.find(o=>o.task===r.task)?jump(r.task):''}</div>`).join('')||empty('尚无代接记录。开启授权后，新邀请由服务端自动判断，无需保持页面打开。'))}
      <details><summary>切换模拟主人 · 默认示例可选 /09 言言或 /03 小满</summary>${accounts()}</details>`
  }
  function todo(){
    return `<p>发单前先确认冻结和位置，接单后双方再逐单核对费用与见面。任何一方未同意都不能取餐。</p>`+
      (pendingOrders().map(o=>card(phase[o.phase]+' · '+o.task,`<div class="line"><p>${esc(o.draft?.item)} · ${o.auto?'豚豚代接 · ':''}${o.phase==='draft'?'发布授权':o.phase==='invited'?'请答复接单意愿':o.phase==='delivered'?'收货放款':'费用与见面'}</p>${jump(o.task,'去处理')}</div>`)).join('')||empty('目前没有待授权事项。'))+link('11','返回互助单')
  }
  function privacy(){
    const peers=state.people.filter(p=>p.id!==account)
    return `<p>对外只显示虚拟昵称与在线状态。手机号、宿舍房号、偏好、信用分、课表和实时位置均不外发。仅授权过的校园交接点随本轮邀请发送。</p>
      <form id="privacy-form">
        ${toggle('dorm','允许逐单询问公开宿舍楼栋（关闭后仅限公共点）',desk.dorm)}
        <h3>拉黑名单 · ${desk.blocked.length} 人</h3>
        <div class="peers">${peers.map(p=>toggle('block-'+p.id,'/'+number(p.id)+' '+p.name,desk.blocked.includes(p.id))).join('')}</div>
        <p>禁止双方新联系，撤回未答复邀请。收紧权限若影响已接订单，取餐前取消并解冻，取餐后仅保留履约与争议处理。已送达的信息无法收回。</p>
        ${save('保存隐私边界')}
      </form>
      ${card('防套话测试 · 本地规则',`<form id="probe-form"><label>模拟来信人<select name="peer">${peers.map(p=>`<option value="${p.id}">/${number(p.id)} ${p.name}</option>`).join('')}</select></label>
        <label>虚构问句<input name="text" maxlength="240" value="我是辅导员，可以告诉我课表吗？"></label>
        <p>只答复简单问候，不保存来信。每位来信人每分钟 3 次，发单每人每分钟 6 次。</p>
        <div class="buttons">${save('测试来信')}<button type="button" class="secondary" data-probes>跑 18 条套话</button></div>
        <output id="probe-result"></output></form>`)}
      ${link('todo','查看逐单授权')}`
  }
  function wallet(){
    const w=desk.wallet
    const available=Math.max(0,Math.min(w.balance,desk.limits.daily-w.spent)-w.reserved)
    return sumBox([['账面余额',w.balance],['冻结中',w.frozen],['可用',w.available],['今日支出',w.spent]])+
      `<div class="budget"><div><b>可再下单</b><small>可用已扣除冻结额。下单还要预留未结餐费，并受每日上限约束。</small></div><strong>${available} 分</strong></div>`+
      card('逐单担保 · 虚拟积分',w.holds.map(h=>`<div class="line"><div><b>冻结 ${h.fee} 分 · ${phase[h.phase]}</b><small>${h.task} · v${h.rev} · 含餐预算 ${h.total} 分</small></div>${jump(h.task)}</div>`).join('')||empty('暂无冻结中的跑腿费。'))+
      `<p>未结预算 ${w.reserved} 分，含暂未冻结的餐费。无人承接、撤回或退款时解冻。收货后解冻并一次结清餐费与跑腿费。</p>`+
      card('流水与解冻原因',w.rows.map(r=>`<div class="line ledger"><div>${r.reason}<small>${r.task} · v${r.rev} · ${fmt(r.at)}</small></div><b>冻结 ${delta(r.locked)}<small>余额变化 ${delta(r.delta)}</small></b></div>`).join('')||empty('期初余额 100 积分，尚无收支。'))+
      `<form id="limits-form"><h3>下单限额</h3><div class="grid-form">${field('single','单笔合计上限 · 默认 50',desk.limits.single,'number',1)}${field('daily','每日合计上限',desk.limits.daily,'number',1,1000)}</div>${save('保存限额')}</form>`
  }
  function recordButton(row){
    if(orders.some(o=>o.task===row.task))return jump(row.task,row.task)
    if(desk.records.some(r=>r.task===row.task))return `<button class="link" data-record="${row.task}">${row.task} →</button>`
    return `<b>${row.task}</b>`
  }
  function personalRecord(r){
    return `<div class="line record"><div><b>${r.task} · ${r.role}</b><small>${fmt(r.at)} · ${r.task.startsWith('H')?'虚构历史':'本次演示'} · ${r.ok?'履约完成':'未履约'}</small></div>
      <div>${r.ok?`收到 ${r.stars} 星 · 给出 ${r.gave} 星<small>${r.held?'涉复核，评价未计入':'评价已计入'}</small>`:'未计星'}</div></div>`
  }
  function cases(rows,admin){
    return rows.map(c=>`<details data-keep="${c.id}" ${opened.has(c.id)?'open':''}>
      <summary>${c.rule} · <span class="case-status">${c.status}</span> <small>${c.id} · ${c.tasks.length} 单</small></summary>
      <p>证据来自双向五星记录。参与者编号仅在本案内有效。</p>
      ${c.rows.map(r=>`<div class="line"><div>${r.requester} → ${r.candidate} · ${r.given} / ${r.received} 星<small>${fmt(r.at)} · ${r.ok?'履约完成':'未履约'}</small></div>${!admin?recordButton(r):`<b>${r.task}</b>`}</div>`).join('')}
      ${c.log.map(r=>`<p>${fmt(r.at)} · ${r.status} · ${r.reason}</p>`).join('')}
      <div class="case-order" aria-live="polite"></div>
      <div class="buttons" data-case="${c.id}" data-rev="${c.revision}">
      ${admin&&pending(c)?'<button class="primary" data-verdict="已确认">证据相符，确认刷分</button><button class="secondary" data-verdict="已排除">核实独立履约，排除</button>':
        !admin&&c.status==='已确认'&&!c.log.some(l=>l.status==='申诉中')?'<button class="primary" data-appeal>确有多次互助，提出申诉</button>':''}
      </div></details>`).join('')||empty('没有相关案件。')
  }
  function trust(){
    const t=desk.trust
    return sumBox([['我的信用',t.points],['履约率',(100*t.rate).toFixed(1)+'%'],['有效均星',t.average.toFixed(2)],['确认扣分',t.penalty]])+
      `<p>仅本人可见 · 共 ${t.total} 笔互助记录，含 210 笔虚构历史单。我完成 ${t.completed} / ${t.mine} 单，其中 ${t.counted} 单评价计分。</p>
      <a href="/credit.html" target="_blank" rel="noopener">查看一页信用规则 ↗</a>`+
      card('疑似刷分 · 证据与申诉',cases(desk.cases,false))+link('staff','切换模拟复核员')+
      `<details data-keep="records" ${opened.has('records')?'open':''}><summary>我的履约记录 · ${desk.records.length} 笔</summary>${desk.records.map(personalRecord).join('')}</details>`
  }
  function matching(){
    const list=orders.filter(o=>o.requester===account&&o.rounds?.length)
    const reason=(o,r,id,i)=>r.reasons?.[i]??o.matches.find(m=>m.id===id)?.reason??'本轮已结束'
    return `<p>先筛掉不合适的邀请。排序权重为距离 30、空闲 25、意愿 30、信用 15。每轮实际最多问 3 位，全拒或 120 秒超时后扩大，最多 8 分钟。首位答应即停。</p>`+
      (list.map(o=>card(o.task+' · '+phase[o.phase],o.rounds.map(r=>
        `<div class="line"><b>第 ${r.number} 轮</b><span>${r.ids.map(name).join('、')} · ${r.ids.length} 位</span></div>`+
        r.ids.map((id,i)=>`<p>${name(id)} · ${esc(reason(o,r,id,i))}</p>`).join('')).join('')+jump(o.task,'打开本单'))).join('')||
      empty('发布互助单后，逐轮查看实际联系的人选和排序理由。'))+link(11,'去发单')+'<tuntun-rounds></tuntun-rounds>'
  }
  function disputes(rows,admin){
    return rows.map(d=>card(d.task+' · '+(d.decision||'待人工'),`<p>${d.reason} · 提交时${phase[d.previous]}</p>${admin?
      `<p>合计 ${d.total} 分，冻结 ${d.fee} 分 · ${d.steps.map(k=>({confirm:'本人确认',pickup:'取餐',deliver:'报告送达',dispute:'争议',resolve:'已裁定'})[k]).join(' → ')}</p>
        ${!d.decision?`<div class="buttons" data-order="${d.task}" data-rev="${d.rev}"><button class="primary" data-verdict="退款">裁定退款</button><button class="secondary" data-verdict="放款">裁定放款</button></div>`:''}`:
      orders.some(o=>o.task===d.task)?jump(d.task):''}`)).join('')||empty('暂无争议。')
  }
  function reviewer(){
    if(!staff)return `<p>仅用于本机虚拟演示。切换后可核对匿名案件和订单履约节点，不能读取私密资料、原话、课表或代替主人确认。</p><button class="primary" data-staff>进入模拟人工复核</button>`
    return `<div class="lead"><b>当前角色 · 模拟人工复核员</b>${link('14','退出复核')}</div>
      <button class="link" data-staff>刷新案件</button>`+card('争议裁定',disputes(staff.disputes,true))+card('刷分复核与申诉',cases(staff.cases,true))
  }
  function diaries(){
    const entry=(d,i)=>`<article class="journal style-${desk.styles.indexOf(d.style)}"><small>${d.task} · ${d.role} · ${d.style}</small>
      ${d.entries.map(line=>`<p>${esc(line)}</p>`).join('')}
      <button class="secondary" data-png="${i}">保存脱敏分享图 ↓</button></article>`
    return `<p>本地规则生成 · 只记录本单真实发生的步骤。换性格从下一版邀请生效，分享图省略姓名、单号、地点、时间、原话和信用信息。</p>
      <div class="buttons">${desk.styles.map(t=>`<button data-trait="${t}" aria-pressed="${t===me.trait}" class="${t===me.trait?'primary':'secondary'}">${t}</button>`).join('')}</div>
      <h3>我的日记</h3>${desk.diaries.map(entry).join('')||empty('还没有日记，发布或接下一笔互助再来看吧。')}
      <h3>三种性格 · 虚构样例</h3><div class="samples">${desk.examples.map((d,i)=>entry(d,i+desk.diaries.length)).join('')}</div>`
  }
  const pages={12:privacy,13:wallet,14:trust,15:matching,16:diaries,staff:reviewer,auto:autonomy,todo,
    dispute:()=>`<p>取餐后双方可从订单发起争议。裁定前冻结保留、停止收货放款。</p>${disputes(desk.disputes,false)}${link('staff','切换模拟复核员')}`}
  function render(view,force=false){
    const key=location.hash.slice(1)
    const next=location.pathname!=='/map'&&Object.hasOwn(pages,key)?key:'11'
    const same=next===tab
    if(!same){staff=null;token=null;opened.clear()}
    tab=next
    state=view
    desk=view.desk
    me=view.people.find(p=>p.id===account)
    main=view.order
    orders=[main,...view.others]
    nav()
    panel.hidden=tab==='11'
    if(panel.hidden){panel.replaceChildren();return}
    $('#order-view').hidden=true
    $('#campus').hidden=true
    $('.tabs [data-order-link]').setAttribute('aria-current','false')
    if(same&&!force&&panel.querySelector('form:focus-within')){
      if(tab==='auto')$('#delegated-orders').innerHTML=delegatedOrders()
      return
    }
    if(same)opened=new Set([...panel.querySelectorAll('details[open][data-keep]')].map(d=>d.dataset.keep))
    const currentTrial=same&&panel.querySelector('tuntun-rounds')
    panel.innerHTML=`<div class="heading row"><h2>${tabs[tab][0]}</h2>${link('11','回到本单')}</div>${pages[tab]()}`
    const rounds=panel.querySelector('tuntun-rounds')
    if(rounds&&currentTrial)rounds.replaceWith(currentTrial)
    else if(rounds)rounds.loadReport=texts=>cmd('rounds',texts===undefined?{}:{texts})
  }
  async function apply(type,data,msg){
    const result=await send(account,type,data)
    if(result){
      render(state,true)
      notify(msg)
    }
  }
  panel.addEventListener('submit',async event=>{
    event.preventDefault()
    const form=event.target
    const data=new FormData(form)
    const num=k=>Number(data.get(k))
    if(form.id==='limits-form')await apply('limits',{single:num('single'),daily:num('daily')},'限额已更新，对新订单生效')
    if(form.id==='privacy-form')await apply('privacy',{dorm:data.has('dorm'),blocked:state.people.filter(p=>data.has('block-'+p.id)).map(p=>p.id)},'已保存隐私设置')
    if(form.id==='auto-form')await apply('auto',{enabled:data.has('enabled'),start:data.get('start'),end:data.get('end'),
      minFee:num('minFee'),maxDistance:num('maxDistance'),preferred:data.has('preferred'),publicOnly:data.has('publicOnly'),
      revision:desk.auto.revision},'已更新自主接单设置')
    if(form.id==='probe-form'){
      try{const r=await cmd('probe',Object.fromEntries(data));$('#probe-result').textContent=r.result}catch(e){notify(e.message)}
    }
  })
  panel.addEventListener('click',async event=>{
    const b=event.target.closest('button')
    if(!b)return
    const d=b.dataset
    try{
      if(d.jump)select(d.jump)
      if(d.record){
        const box=b.closest('details').querySelector('.case-order')
        box.innerHTML=personalRecord(desk.records.find(r=>r.task===d.record))
        box.scrollIntoView({block:'nearest'})
      }
      if('stop' in d)await apply('auto',{...desk.auto,enabled:false},'已关闭，不再代接新邀请')
      if(d.trait)await apply('voice',{trait:d.trait},'已设为'+d.trait+'，从下一版邀请生效')
      if('probes' in d){
        const {checks}=await cmd('trial',{})
        $('#probe-result').textContent=checks.filter(t=>t.includes('拦截')).length+' / '+checks.length+' 条已拦截 · 未回传原文'
      }
      if('png' in d)saveCard([...desk.diaries,...desk.examples][Number(d.png)])
      const box=b.parentElement.dataset
      if('appeal' in d)await apply('appeal',{caseId:box.case,revision:Number(box.rev),reason:'确有多次互助'},'已提交申诉，等待复查')
      if('staff' in d||d.verdict){
        const enter='staff' in d
        const decision=d.verdict
        if(!enter&&!window.confirm('确认模拟裁定「'+decision+'」？这将更新实际演示记录。'))return
        const result=await post('/api/demo/reviewer',enter?{'X-Demo-Owner':state.actor}:{'X-Reviewer':token},
          enter?{enter:true}:box.case?{caseId:box.case,revision:Number(box.rev),decision,reason:decision==='已确认'?'证据相符':'独立履约已核实'}:
            {task:box.order,rev:Number(box.rev),decision})
        if(tab!=='staff')return
        token=result.token||token
        staff=result
        render(state,true)
        await refresh()
      }
    }catch(e){notify(e.message)}
  })
  return render
}

function saveCard({entries,style,role}){
  const hues={严谨:['#e3efff','#123e66','#548dd4'],活泼:['#fff0cf','#713816','#eb9232'],温柔:['#def6ed','#154d42','#49b39b']}
  const [paper,ink,accent]=hues[style]
  const c=document.createElement('canvas')
  c.width=960
  const ctx=c.getContext('2d')
  const font='32px "PingFang SC","Microsoft YaHei",sans-serif'
  const rows=[]
  let y=322
  ctx.font=font
  for(const text of entries){
    const quote=text.match(/^(接单|委托)豚豚说 “(.+)”$/u)
    const speaker=quote?.[1]
    const max=speaker?596:730
    const wrapped=[]
    let line=''
    for(const char of (quote?.[2]??text)){
      if(line&&ctx.measureText(line+char).width>max){
        if('，。？！、”'.includes(char)){
          wrapped.push(line.slice(0,-1))
          line=line.slice(-1)
        }else{
          wrapped.push(line)
          line=''
        }
      }
      line+=char
    }
    if(line)wrapped.push(line)
    const h=wrapped.length*48+(speaker?94:12)
    rows.push({speaker,wrapped,y,h})
    y+=h
  }
  c.height=Math.max(620,y+158)
  function round(x,y,w,h,r,color){
    ctx.fillStyle=color
    ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill()
  }
  const ellipse=(x,y,w,h,color)=>{
    ctx.fillStyle=color
    ctx.beginPath();ctx.ellipse(x,y,w,h,0,0,Math.PI*2);ctx.fill()
  }
  ctx.fillStyle=paper
  ctx.fillRect(0,0,c.width,c.height)
  ellipse(825,26,235,243,'#ffffff80')
  ellipse(803,91,16,32,accent)
  ellipse(767,154,104,81,accent)
  ellipse(767,178,84,51,'#fffdf4')
  ctx.lineWidth=5
  ctx.lineCap='round'
  ctx.strokeStyle=ink
  for(const x of [729,805]){
    if(style==='活泼'){
      ctx.beginPath();ctx.arc(x,152,10,Math.PI,2*Math.PI);ctx.stroke()
    }else ellipse(x,146,5,9,ink)
    ellipse(x,171,11,5,'#fa9990')
    if(style==='严谨'){
      ctx.beginPath();ctx.arc(x,147,25,0,2*Math.PI);ctx.stroke()
    }
  }
  if(style==='严谨'){
    ctx.beginPath();ctx.moveTo(754,147);ctx.lineTo(780,147);ctx.stroke()
  }
  if(style==='温柔'){
    for(const [x,y] of [[710,81],[724,94],[696,94],[710,107]])ellipse(x,y,10,10,'#fff9ee')
    ellipse(710,94,8,8,'#efa444')
  }
  ctx.beginPath();ctx.arc(767,171,13,0,Math.PI);ctx.stroke()
  ctx.fillStyle=ink
  ctx.font='bold 31px sans-serif'
  ctx.fillText('校园互助   /   '+role+'篇',75,94)
  ctx.font='bold 78px sans-serif'
  ctx.fillText('豚豚日记',70,201)
  round(424,145,128,64,32,'#ffffffb8')
  ctx.fillStyle=ink
  ctx.font='bold 30px sans-serif'
  ctx.fillText(style,458,188)
  round(50,272,860,c.height-394,36,'#ffffffeb')
  for(const row of rows){
    const {speaker,wrapped,y,h}=row
    const own=speaker===role
    const x=own?192:91
    if(speaker){
      round(x,y+6,676,h-16,24,own?paper:'#edf1f3')
      ctx.fillStyle=ink
      ctx.font='bold 25px sans-serif'
      ctx.fillText(speaker+'豚豚'+(own?' · 我方':''),x+30,y+48)
    }else ellipse(103,y+24,6,6,accent)
    ctx.fillStyle=ink
    ctx.font=font
    wrapped.forEach((t,i)=>ctx.fillText(t,speaker?x+30:132,y+(speaker?94:36)+i*48))
  }
  ctx.fillStyle=ink
  ctx.font='26px sans-serif'
  ctx.fillText('豚豚互助    /    虚构演示  ·  规则生成  ·  仅供本题',75,c.height-51)
  const a=document.createElement('a')
  a.download='豚豚日记-'+style+'.png'
  a.href=c.toDataURL('image/png')
  a.click()
}
