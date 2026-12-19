import {t,label,dishName} from './language.js'

const $=s=>document.querySelector(s)
const yuan=n=>'¥'+(n/100).toFixed(2).replace(/\.00$/,'')
const stamp='<span class="tao-seal" aria-hidden="true">陶</span>'
const arrow='<span class="tao-arrow" aria-hidden="true">→</span>'
const badge=n=>'NO. '+String(n).padStart(5,'0')
const esc=value=>String(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))
const valid=c=>c.status==='valid'
const title=c=>c.kind==='birthday'?t('生日券','Birthday voucher'):
  c.kind==='item'?t(esc(c.title),esc(dishName({id:c.dish,name:c.title.replace(/单品券$/,'')}))+' voucher'):
  c.kind==='welcome'?t('入会礼券','Welcome voucher'):esc(c.title)+t(' · 节日券',' · Holiday')
const offer=c=>c.kind==='item'?t('抵一份','One portion'):t('满 '+yuan(c.minimum)+' 减 '+yuan(c.amount),yuan(c.amount)+' off '+yuan(c.minimum)+'+')
const dates=c=>c.kind==='welcome'?t('入会即用 · 长期有效','Valid now · No expiry'):
  c.starts===c.ends?c.starts:c.starts+' – '+c.ends
const dateLabel=c=>c.kind==='birthday'?t('生日可用 · 仅限当天','Birthday only')+'<br>'+c.starts:
  c.kind==='item'?t('限一份 · 长期有效','One portion · No expiry'):
  (c.starts===c.ends?t('仅限当天 · ','Valid only on '):'')+dates(c)
const status=c=>({
  valid:t('可使用','Available'),upcoming:t('未生效','Upcoming'),
  used:t('已使用','Used'),expired:t('已过期','Expired')
})[c.status]
const rate=d=>d.rate==null?t('暂无数据','No data'):d.rate+'%'
const ticket=id=>'A'+String(id).padStart(3,'0')
const sealArt=`<svg class="card-art" aria-hidden="true" viewBox="0 0 320 220" fill="none" stroke="currentColor">
  <circle cx="212" cy="96" r="64" fill="currentColor" stroke="none" opacity=".21"/>
  ${Array.from({length:19},(_,i)=>`<path transform="translate(0 ${i*5})" d="M-20 150Q58 164 119 115T225 105T343 49"/>`).join('')}
  <path stroke-width="2" d="M202 64q10-5 14 0 4-8 13-9m-63 27q8-3 12 1 3-6 10-6"/>
  </svg>`

export function membership({api,owner,leaveMenu,toast,newKey,menu,picture,ensureDish}){
  const panel=$('#memberView'),main=$('#main')
  const hash=owner?'#members':'#member'
  const draftKey='tao.join.draft'
  let draft={}
  if(!owner){
    try{draft=JSON.parse(sessionStorage.getItem(draftKey))||{}}catch{/* Private browsing */}
  }
  let state,seq=0,busy=false,tab=draft.join?'join':'login',couponId=null,backScroll=0
  // Keep only an unfinished enrolment in this tab. Never store the PIN.
  function saveDraft(fields){
    draft={join:tab==='join',name:fields?.name.value??draft.name,
      month:fields?.month.value??draft.month,day:fields?.day.value??draft.day}
    try{sessionStorage.setItem(draftKey,JSON.stringify(draft))}catch{/* In memory only */}
  }
  function clearDraft(){
    draft={}
    tab='login'
    try{sessionStorage.removeItem(draftKey)}catch{/* In memory only */}
  }
  const visible=()=>location.hash===hash
  const member=()=>state?.member
  const coupons=()=>state?.coupons||[]
  const item=id=>menu().find(row=>row.id===id)
  const sold=row=>!row||row.soldOut||!row.stock
  const cost=row=>Math.ceil(row.price/state.pointFen)
  const rule=()=>t('实付每满 1 元积 1 分，20 积分抵 1 元','Earn 1 pt per ¥1 spent · 20 pts = ¥1')
  const pts=n=>n+t(' 积分',' pts')
  const getPage=()=>owner?'/members':'/member'
  function link(){
    if(owner)return `<a class="member-door boss" href="#members">${stamp}<strong>${t('会员与复购','Membership')}</strong><span id="memberHint"></span><b>${t('统一发券','Issue vouchers')} ${arrow}</b></a>`
    return `<a class="member-door" href="#member">${stamp}<strong id="memberLabel">${t('会员登录','Member login')}</strong><span id="memberHint"></span><b>${t('会员中心','Membership')} ${arrow}</b></a>`
  }
  function paintLink(){
    const hint=$('#memberHint')
    if(!hint)return
    if(owner){
      hint.textContent=state?t(`${state.members.length} 位会员 · 复购率 ${rate(state)}`,`${state.members.length} members · Repeat rate ${rate(state)}`):''
    }else{
      $('#memberLabel').textContent=member()?.name||t('会员登录','Member login')
      hint.textContent=member()?t(`${state.points} 积分 · ${coupons().filter(valid).length} 张可用券`,`${state.points} pts · ${coupons().filter(valid).length} available`):
        t('入会领生日券和满 30 减 5','Birthday gift & ¥5 off ¥30')
    }
  }
  function top(text,extra=''){
    return `<div class="loyal-top"><a href="#">‹　${owner?t('返回后台','Back to shop'):t('返回点单','Back to menu')}</a><h1>${text}</h1>${extra}</div>`
  }
  function render(force=false){
    paintLink()
    if(!visible())return
    if(!state){panel.textContent=t('正在加载…','Loading…');return}
    if(owner){
      if(force||!$('#bulkForm'))issuePage()
      updateStats()
    }else if(member()){
      wallet()
    }else if(force||!$('#joinForm'))signIn()
  }
  function apply(data,force=false){
    if(data.member?.id!==state?.member?.id)couponId=null
    if(data.member&&!member())clearDraft()
    const changed=JSON.stringify(data)!==JSON.stringify(state)
    state=data
    if(changed||force)render(force)
    else paintLink()
  }
  async function refresh(){
    if(busy)return
    const id=++seq
    try{
      const data=await api(getPage())
      if(id===seq)apply(data)
    }catch{
      if(id===seq&&visible()&&!state){
        panel.innerHTML=top(t('会员中心','Membership'))+`<button id="memberRetry" class="primary">${t('连接失败，点此重试','Connection failed. Retry')}</button>`
        $('#memberRetry').onclick=refresh
      }
    }
  }
  function switchPage(){
    const show=visible()
    if(!show&&panel.hidden)return
    if(show)leaveMenu()
    if(show&&!main.hidden)backScroll=document.body.scrollTop||scrollY
    main.hidden=show
    panel.hidden=!show
    if(show){
      document.title=(owner?t('会员与复购','Membership & repeat orders'):t('会员中心','Membership'))+' · 陶仙居'
      render(true)
      scrollTo(0,0)
      refresh()
    }else{
      document.title=owner?t('店主后台 · 陶仙居','Owner · Taoxianju'):t('陶仙居 · 鱼籽炸酱面','Taoxianju · Noodles')
      panel.replaceChildren()
      if(!owner||location.hash!=='#qr'){scrollTo(0,backScroll);document.body.scrollTop=backScroll}
      paintLink()
    }
  }
  window.addEventListener('hashchange',switchPage)
  async function updateAccount(values){
    if(busy)return
    ++seq
    busy=true
    const locked=panel.querySelectorAll('button:enabled')
    locked.forEach(b=>b.disabled=true)
    try{
      const data=await api('/member',values)
      if(values.action==='logout')clearDraft()
      apply(data,true)
      if(values.action==='join')toast(t('入会资料已保存，生日券和满 30 减 5 已入券包','Membership saved. Both vouchers are in your wallet.'))
      if(values.action==='exchange'){
        $('.coupon-list')?.scrollIntoView({block:'nearest'})
        toast(t('已兑换单品券，剩余 ','Voucher added. Balance ')+pts(state.points))
      }
      if(values.action==='logout')toast(t('已退出会员','Signed out'))
    }catch(e){
      const warning=$('#accountWarning')
      if(warning)warning.textContent=e.message
      else toast(e.message)
    }finally{
      busy=false
      locked.forEach(b=>b.disabled=false)
      if(values.action==='exchange')refresh()
    }
  }
  function signIn(){
    const join=tab==='join'
    // A language change replaces the form. Never persist the PIN or carry it between tabs.
    const previous=$('#joinForm [data-tab][aria-pressed=true]')?.dataset.tab===tab
      ?$('#joinForm').elements:null
    const opts=(n,suffix)=>Array.from({length:n},(_,i)=>`<option value="${String(i+1).padStart(2,'0')}">${i+1}${suffix}</option>`).join('')
    panel.innerHTML=top(t('会员中心','Membership'))+`
      <div class="join-grid">
        <section class="join-about">
          <div class="member-card">${sealArt}<div>${stamp} 陶仙居</div>
            <h2>${t('常来，常有好味道','Welcome back')}</h2>
            <p>${rule()}</p>
            <p>${t('入会即享满 30 减 5，另赠生日券','Join for ¥5 off ¥30 and a birthday voucher')}</p>
          </div>
          <div class="demo-logins"><h3>${t('一键体验','Try a sample account')}</h3>
            <small>${t('首次选择即自愿加入演示会员，示例账号公开共用。','Selecting a shared demo account joins it on first use.')}</small>
            <div><button data-demo="he">${t('小禾','Xiaohe')}<small>${t('示例会员 A','Demo A')}</small></button>
            <button data-demo="qing">${t('阿青','Aqing')}<small>${t('示例会员 B','Demo B')}</small></button></div>
          </div>
        </section>
        <form class="loyal-box" id="joinForm">
          <div class="loyal-tabs"><button type="button" data-tab="login" aria-pressed="${!join}">${t('会员登录','Log in')}</button>
          <button type="button" data-tab="join" aria-pressed="${join}">${t('自愿入会','Join')}</button></div>
          ${join?`<p class="birthday-rule">${t('入会送两张券。满 30 减 5 即领即用，满 15 减 3 仅生日当天可用。','Get ¥5 off ¥30 now and ¥3 off ¥15 on your birthday.')}</p>`:''}
          <p class="loyal-muted">${t('仅用虚构昵称、生日和演示口令，请勿使用真实密码。','Use fictional details and a demo-only PIN. No phone number required.')}</p>
          <label>${t('会员昵称','Nickname')}<input name="name" maxlength="16" required autocomplete="off" placeholder="${t('输入昵称','Enter nickname')}"></label>
          <label>${t('6 位会员口令','6-digit member PIN')}<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required autocomplete="off" placeholder="${t('仅用于本次演示','Demo only')}"></label>
          ${join?`<fieldset><legend>${t('生日（月 / 日）','Birthday (month / day)')}</legend><div class="loyal-two">
            <select aria-label="${t('生日月份','Birth month')}" name="month" required><option value="">${t('选择月份','Month')}</option>${opts(12,t(' 月',''))}</select>
            <select aria-label="${t('生日日期','Birth day')}" name="day" required><option value="">${t('选择日','Day')}</option>${opts(31,t(' 日',''))}</select>
          </div></fieldset>`:''}
          ${join?`<small>${t('昵称和生日会保存在本店。下次用昵称和口令登录即可。','We save your nickname and birthday at this shop. Sign in again with your nickname and PIN.')}</small>`:''}
          <p class="loyal-error" id="accountWarning" role="alert"></p>
          <button type="submit" class="primary">${join?t('我自愿加入会员','Join membership'):t('登录','Log in')}</button>
          <a href="#" class="skip-member">${t('先以游客身份点单','Order as a guest')}</a>
        </form>
      </div>`
    panel.querySelectorAll('[data-demo]').forEach(b=>b.onclick=()=>updateAccount({action:'demo',demo:b.dataset.demo}))
    const form=$('#joinForm')
    if(join){
      for(const key of ['name','month','day'])form.elements[key].value=draft[key]||''
      form.oninput=form.onchange=()=>saveDraft(form.elements)
    }
    if(previous){
      for(const key of ['name','pin'])form.elements[key].value=previous[key].value
    }
    panel.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{
      if(tab===b.dataset.tab)return
      tab=b.dataset.tab
      saveDraft()
      signIn()
    })
    $('#joinForm').onsubmit=e=>{
      e.preventDefault()
      const {name,pin,month,day}=Object.fromEntries(new FormData(e.target))
      updateAccount({action:tab,name:name.trim(),pin,...(join?{birthday:month+'-'+day}:{})})
    }
  }
  function wallet(){
    const m=member()
    const cards=coupons().slice().sort((a,b)=>Number(valid(b))-Number(valid(a)))
    const notices=cards.filter(c=>c.notified&&valid(c))
    panel.innerHTML=top(t('会员中心','Membership'),`<button id="signOut">${t('退出登录','Sign out')}</button>`)+`
    <div class="wallet-grid">
      <div>
        <div class="member-card">${sealArt}<div>${stamp}<strong>${esc(m.name)}</strong> <small>${badge(m.id)}</small></div>
          <h2>${state.points} <span>${t('积分','points')}</span></h2>
          <p>${t('生日','Birthday')} ${m.birthday}　·　${t('累计','Orders')} ${state.orders.length}${t(' 单','')}</p>
          <small>${rule()}</small>
          <button id="jumpRewards">${t('积分换单品券','Redeem points')} ${arrow}</button>
        </div>
        <div class="notify-line"><div><b>${t('站内用券提醒','Voucher reminders')}</b>
          <small>${m.notify?t('已开启，仅在会员页展示','On · only here'):t('默认关闭，不影响领券','Optional · coupons still arrive')}</small></div>
          <button id="noticeToggle">${m.notify?t('一键退订','Unsubscribe'):t('同意提醒','Opt in')}</button>
        </div>
        ${m.notify&&notices.length?`<p class="wallet-note">${t('今日可用','Available today')} · ${notices.map(title).join('、')}</p>`:''}
      </div>
      <section><h2>${t('我的券包','My vouchers')} <small>${cards.filter(valid).length} ${t('张可用','available')}</small></h2>
        <div class="coupon-list">${cards.map(c=>`<article class="voucher ${c.status}">
          <div class="face-value">${c.kind==='item'?`${t('1 份','1 item')}<small>${t('积分兑换','Reward')}</small>`:
            `${yuan(c.amount)}<small>${t('满','Min. ')}${yuan(c.minimum)}${t('可用','')}</small>`}</div>
          <div><strong>${title(c)}</strong><small>${dateLabel(c)}</small></div>
          ${valid(c)?c.kind==='item'&&sold(item(c.dish))?`<b>${t('已售罄','Sold out')}</b>`:
            `<button data-use="${c.id}">${t('去使用','Use')}</button>`:`<b>${status(c)}</b>`}
          </article>`).join('')||`<p class="loyal-empty">${t('还没有优惠券，店主发券后会出现在这里。','No vouchers yet.')}</p>`}
        </div>
        <a href="#" class="primary back-order">${t('返回菜单点单','Order from the menu')} ${arrow}</a>
      </section>
    </div>
    <section id="rewardShop" tabindex="-1">
      <h2>${t('积分换单品券','Redeem points')} <small>${t('可用 ','Balance ')}${pts(state.points)}</small></h2>
      <p class="loyal-muted">${t('每张券可抵对应菜品一份。兑换不预留库存，下单时以在售情况为准。','Each voucher covers one serving. Stock is checked at checkout, not reserved.')}</p>
      <div class="rewards">${menu().slice().sort((a,b)=>a.price-b.price).map(row=>{
        const need=cost(row)-state.points,off=sold(row)
        return `<article><div class="reward-art">${picture(row.id)}</div>
          <h3>${esc(dishName(row))}</h3>
          <strong>${pts(cost(row))}</strong>
          <button data-exchange="${row.id}" ${off||need>0?'disabled':''}>${off?t('已售罄','Sold out'):
            need>0?t('还差 '+need+' 分',need+' pts short'):t('兑换单品券','Redeem')}</button></article>`
      }).join('')}</div>
      <dialog id="exchangeDialog" aria-labelledby="exchangeTitle"></dialog>
    </section>
    <section class="point-log"><h2>${t('消费与积分','Orders & points')}</h2>
      ${[...state.orders,...cards.filter(c=>c.kind==='item')].sort((a,b)=>b.createdAt-a.createdAt).map(o=>o.kind==='item'?
        `<div class="ledger-line"><div><b>${title(o)}</b><small>${new Date(o.createdAt).toLocaleDateString()}</small></div>
          <span>${t('兑换','Redeemed')}</span><em class="debit">−${o.cost} ${t('分','pts')}</em></div>`:
        `<div class="ledger-line"><div><b>${ticket(o.id)} · ${label(o.mode)}</b>
        <small>${new Date(o.createdAt).toLocaleDateString()} ${o.discount?t(' 已省 ',' Saved ')+yuan(o.discount):''}</small></div>
        <b>${yuan(o.total)}</b><em>+${o.earned} ${t('分','pts')}${o.pointsUsed?`<small class="debit">−${o.pointsUsed} ${t('分','pts')}</small>`:''}</em></div>`).join('')||`<p class="loyal-empty">${t('登录后下单，积分会自动到账。','Order while signed in to earn points.')}</p>`}
    </section>`
    $('#signOut').onclick=()=>updateAccount({action:'logout'})
    $('#noticeToggle').onclick=()=>updateAccount({action:'notify',enabled:!m.notify})
    $('#jumpRewards').onclick=()=>{$('#rewardShop').focus();$('#rewardShop').scrollIntoView({block:'start'})}
    panel.querySelectorAll('[data-exchange]').forEach(b=>b.onclick=()=>exchange(item(b.dataset.exchange)))
    panel.querySelectorAll('[data-use]').forEach(b=>b.onclick=()=>{
      couponId=Number(b.dataset.use)
      const selected=cards.find(c=>c.id===couponId)
      if(selected.kind==='item'){
        if(sold(item(selected.dish)))return toast(t('菜品已售罄，券已保留。','Sold out. Your voucher is still valid.'))
        ensureDish(selected.dish)
      }
      location.hash=''
      toast(t('已选优惠券，确认餐单时核对抵扣金额。','Voucher selected. Check the discount at review.'))
    })
  }

  function exchange(row){
    if(busy||sold(row)||cost(row)>state.points)return
    const dialog=$('#exchangeDialog')
    const request={action:'exchange',id:row.id,memberId:member().id,version:row.version,key:newKey()}
    dialog.innerHTML=`<h2 id="exchangeTitle">${t('兑换单品券','Redeem voucher')}</h2>
      <p>${esc(dishName(row))} × 1</p>
      <p class="birthday-rule">${t('扣除 ','Use ')}${pts(cost(row))} · ${t('兑换后剩余 ','Remaining ')}${pts(state.points-cost(row))}</p>
      <p class="loyal-muted">${t('券存入会员中心，使用时再下单。','The voucher goes to your wallet. Order when you use it.')}</p>
      <div class="buttons"><button class="secondary" autofocus>${t('取消','Cancel')}</button>
      <button class="primary">${t('确认兑换','Confirm')}</button></div>`
    dialog.querySelector('.secondary').onclick=()=>dialog.close()
    dialog.querySelector('.primary').onclick=()=>{
      dialog.close()
      updateAccount(request)
    }
    dialog.showModal()
  }

  function issuePage(){
    const previous=$('#bulkForm')
    const search=$('#memberSearch')?.value,sort=$('#memberSort')?.value
    panel.innerHTML=top(t('会员与复购','Membership & repeat orders'))+`
      <div id="memberStats"></div>
      <p class="metric-rule">${t('累计复购率 = 至少下单 2 次的会员人数 ÷ 下过单的会员人数。同日多单计入，游客不计。','All time · members with two or more orders divided by purchasing members. Same-day orders count. Guests excluded.')}</p>
      <section class="directory" aria-labelledby="memberListTitle">
        <div class="directory-header">
          <h2 id="memberListTitle">${t('会员列表','Member list')}</h2>
          <div class="directory-tools">
            <input type="search" id="memberSearch" maxlength="24" autocomplete="off"
              aria-label="${t('搜索会员昵称或编号','Find a member by name or number')}" placeholder="${t('搜索昵称或编号','Name or number')}">
            <select id="memberSort" aria-label="${t('会员排序','Sort members')}">
              <option value="spent">${t('总消费从高到低','Highest spend')}</option>
              <option value="average">${t('平均单消费从高到低','Highest average')}</option>
              <option value="visits">${t('订单数从多到少','Most orders')}</option>
              <option value="id">${t('新会员优先','Newest first')}</option>
            </select>
          </div>
        </div>
        <div id="memberTotals"></div>
        <div class="directory-scroll" tabindex="0" role="region" aria-labelledby="memberListTitle"><table aria-labelledby="memberListTitle">
          <thead><tr>${headings().map(s=>`<th scope="col">${s}</th>`).join('')}</tr></thead>
          <tbody id="memberRows"></tbody>
        </table></div>
        <p class="loyal-muted">${t('总消费按优惠后实付累计。平均单消费按总消费除以订单数计算，含抵扣至 0 元的订单。','Totals use the amount paid after discounts. The average includes orders reduced to ¥0.')}</p>
      </section>
      <div class="boss-grid">
        <form id="bulkForm" class="loyal-box">
          <h2>${t('统一发券','Issue to all members')}</h2>
          <div class="loyal-tabs">
           <button type="button" data-kind="birthday" aria-pressed="true">${t('生日券','Birthday')}</button>
           <button type="button" data-kind="holiday" aria-pressed="false">${t('节日券','Holiday')}</button>
          </div>
          <p class="birthday-rule" id="birthRule">${t('生日可用 · 入会已自动送首张生日券。统一发券时跳过已领过本次生日券的会员。','One per birthday. Members get their first voucher at signup. Existing grants are skipped.')}</p>
          <fieldset id="festival" hidden disabled>
            <label>${t('节日名称','Holiday name')}<input name="title" required maxlength="18" placeholder="${t('如 元旦','e.g. New Year')}"></label>
            <div class="loyal-two">
              <label>${t('生效日期','Start date')}<input name="starts" type="date" required min="${state.today}"></label>
              <label>${t('截止日期（选填）','End date (optional)')}<input name="ends" type="date" min="${state.today}"></label>
            </div>
            <small>${t('不填截止日期则仅生效当天可用。','Omit end date for a single-day offer.')}</small>
          </fieldset>
          <div class="loyal-two">
            <label>${t('满多少元可用','Minimum (¥)')}<input name="minimum" inputmode="decimal" type="number" step="0.01" min="0.01" max="9999.99" required value="15"></label>
            <label>${t('减免金额（元）','Discount (¥)')}<input name="amount" inputmode="decimal" type="number" step="0.01" min="0.01" max="9999.99" required value="3"></label>
          </div>
          <div class="coupon-preview" id="offerPreview"></div>
          <small>${t('仅发入当前会员券包。未同意提醒的会员不会收到消息。','Current members only. No reminders without opt-in.')}</small>
          <button id="issueAll" type="submit" class="primary"></button>
          <p id="issueResult" role="status"></p>
        </form>
        <div class="member-lists">
          <section><h2>${t('发券记录','Campaigns')}</h2><div id="batches"></div></section>
        </div>
      </div>`
    const form=$('#bulkForm'),result=$('#issueResult')
    $('#memberSearch').oninput=$('#memberSort').onchange=()=>{renderDirectory();$('.directory-scroll').scrollTop=0}
    let kind='birthday'
    const fields=form.elements
    const money=x=>Math.round(Number(x)*100)
    function read(){
      const {minimum,amount,title,starts,ends}=Object.fromEntries(new FormData(form))
      return {kind,minimum:money(minimum),amount:money(amount),...(kind==='holiday'?{title:title.trim(),starts,ends:ends||starts}:{})}
    }
    function preview(){
      result.textContent=''
      const data=read()
      fields.ends.min=fields.starts.value||state.today
      $('#offerPreview').textContent=offer(data)+' · '+(kind==='birthday'?t('生日当天','Birthday only'):
        data.starts?dates(data):t('请填写生效日期','Select a start date'))
    }
    function chooseKind(value){
      kind=value
      form.querySelectorAll('[data-kind]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.kind===kind)))
      $('#festival').hidden=$('#festival').disabled=kind!=='holiday'
      $('#birthRule').hidden=kind!=='birthday'
      preview()
    }
    form.querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>chooseKind(b.dataset.kind))
    form.oninput=preview
    if(previous){
      $('#memberSearch').value=search
      $('#memberSort').value=sort
      for(const field of previous.querySelectorAll('input[name]')){
        fields[field.name].value=field.value
      }
      kind=previous.querySelector('[data-kind][aria-pressed=true]').dataset.kind
    }
    chooseKind(kind)
    form.onsubmit=async e=>{
      e.preventDefault()
      if(busy)return
      const data=read()
      result.className='loyal-error'
      if(data.minimum<data.amount){
        result.textContent=t('减免金额不能超过用券门槛。','Discount cannot exceed the minimum spend.')
        return
      }
      busy=true
      ++seq
      $('#issueAll').disabled=true
      try{
        const summary=await api('/members/issue',data)
        result.className='loyal-success'
        result.textContent=t(`已发放 ${summary.sent} 张，跳过重复 ${summary.skipped} 张。`,`${summary.sent} issued, ${summary.skipped} duplicates skipped.`)
      }catch(e){result.textContent=e.message}
      finally{busy=false;await refresh();if(form.isConnected)updateStats()}
    }
  }
  function headings(){
    return [t('会员','Member'),t('订单数','Orders'),t('总消费','Total spent'),t('平均单消费','Avg. per order'),
      t('可用积分','Points'),t('生日','Birthday'),t('最近消费','Last order')]
  }
  function renderDirectory(){
    const query=$('#memberSearch').value.trim().toLowerCase()
    const sort=$('#memberSort').value
    const members=state.members.filter(m=>m.name.toLowerCase().includes(query)||
      badge(m.id).toLowerCase().includes(query))
    members.sort((a,b)=>(b[sort]??-1)-(a[sort]??-1)||b.visits-a.visits||a.id-b.id)
    const cols=headings()
    $('#memberRows').innerHTML=members.map(m=>{
      const cells=[m.visits,yuan(m.spent),m.average==null?'—':yuan(m.average),pts(m.points),m.birthday,m.latest||'—']
      return `<tr><th scope="row">${esc(m.name)}${m.demo?t(' · 示例',' · Demo'):''}
        <small>${badge(m.id)}</small></th>
        ${cells.map((value,i)=>`<td data-label="${cols[i+1]}">${value}</td>`).join('')}</tr>`
    }).join('')||`<tr><td colspan="7" class="directory-empty">${state.members.length?
      t('没有匹配的会员，请换个昵称或编号。','No matching name or number.'):
      t('暂无会员，顾客扫码后可自愿入会。','Customers can join after scanning the shop code.')}</td></tr>`
  }
  function updateStats(){
    const d=state
    const entries=[
      [t('累计复购率','Repeat rate'),rate(d)],
      [t('复购会员','Repeat buyers'),d.repeat],
      [t('消费会员','Buyers'),d.buyers],
      [t('全部会员','Members'),d.members.length]
    ]
    $('#memberStats').innerHTML=entries.map(([k,v])=>`<div><small>${k}</small><strong>${v}</strong></div>`).join('')
    $('#issueAll').disabled=busy||!d.members.length
    $('#issueAll').textContent=d.members.length?t(`发给全部 ${d.members.length} 位会员`,`Issue to all ${d.members.length} members`):
      t('暂无可发放会员','No members yet')
    $('#batches').innerHTML=d.batches.map(c=>`<div class="ledger-line">
      <div><b>${title(c)} · ${offer(c)}</b><small>${c.kind==='birthday'?t('生日可用','Birthday only'):dates(c)} · ${c.issued} ${c.automatic?t('入会自动发放','automatic'):t('发放','issued')}</small></div>
      <b>${t('已发 ','Sent ')}${c.sent}</b><em>${t('已用 ','Used ')}${c.redeemed}</em></div>`).join('')||
      `<p class="loyal-empty">${t('暂无发券记录','No campaigns yet')}</p>`
    $('#memberTotals').innerHTML=`<span>${t('全部会员订单','All member orders')} <b>${d.visits}</b></span>
      <span>${t('总消费','Total spent')} <b>${yuan(d.spent)}</b></span>
      <span>${t('平均单消费','Avg. per order')} <b>${d.average==null?'—':yuan(d.average)}</b></span>`
    renderDirectory()
  }

  // A pending order keeps its account and voucher until the next review.
  function discount(c,pending,subtotal){
    if(c.kind==='item'){
      const dish=item(c.dish)
      return !sold(dish)&&pending.items.some(line=>line.id===c.dish)?dish.price:0
    }
    return subtotal>=c.minimum?c.amount:0
  }
  function prepare(pending,subtotal){
    if(!member())return
    pending.memberId=member().id
    if(coupons().some(c=>c.id===couponId&&valid(c)&&discount(c,pending,subtotal)))pending.couponId=couponId
  }
  function review(pending,subtotal){
    if(!pending?.memberId||pending.memberId!==member()?.id)return {html:'',total:subtotal}
    const available=coupons().filter(c=>valid(c))
    const chosen=available.find(c=>c.id===pending.couponId)
    const saved=chosen?discount(chosen,pending,subtotal):0
    const maxPoints=Math.min(state.points,Math.floor((subtotal-saved)/state.pointFen))
    const used=Math.min(maxPoints,pending.pointsUsed||0)
    const total=subtotal-saved-used*state.pointFen
    const html=`<div class="redeem">
      <div><strong>${esc(member().name)} · ${t('会员用券','Member voucher')}</strong>
        <span>${t('本单预计 +','Earn +')}${Math.floor(total/100)} ${t('分','pts')}</span></div>
      ${available.length?`<select id="chooseCoupon" aria-label="${t('选择优惠券','Choose voucher')}">
          <option value="">${t('不使用优惠券','No voucher')}</option>
          ${available.map(c=>{
            const eligible=discount(c,pending,subtotal)
            const reason=c.kind==='item'?t('（缺少对应单品）',' (item missing)'):t('（未达门槛）',' (below minimum)')
            return `<option value="${c.id}" ${c.id===chosen?.id?'selected':''} ${eligible?'':'disabled'}>${title(c)} · ${offer(c)}${eligible?'':reason}</option>`
          }).join('')}
        </select>`:`<small>${t('当前暂无可用券','No eligible vouchers today')}</small>`}
      ${saved?`<div><span>${t('用券减免','Voucher')}</span><b>−${yuan(saved)}</b></div>`:''}
      ${maxPoints?`<label class="spend-points"><input id="spendPoints" type="checkbox" ${used?'checked':''}>
        <span>${t('使用 ','Spend ')}${pts(used||maxPoints)}</span><b>${t('抵 ','Save ')}${yuan((used||maxPoints)*state.pointFen)}</b></label>`:''}
      ${saved||used?`<div><span>${t('原价 ','Subtotal ')}${yuan(subtotal)}</span><b>${t('共省 ','Saved ')}${yuan(subtotal-total)}</b></div>`:''}
      </div>`
    return {html,total,maxPoints}
  }
  function choose(pending,value){
    delete pending.pointsUsed
    couponId=Number(value)||null
    if(couponId)pending.couponId=couponId
    else delete pending.couponId
  }
  return {refresh,link,paintLink,switchPage,visible,member,prepare,review,choose,
    menuChanged(){
      if(!visible()||!member()||busy)return
      if($('#exchangeDialog')?.open)toast(t('菜单已更新，请重新核对兑换积分。','Menu changed. Check the new points cost.'))
      wallet()
    },
    stillValid:p=>member()?.id===p.memberId&&(p.pointsUsed||0)<=state.points&&(!p.couponId||coupons().some(c=>c.id===p.couponId&&valid(c))),
    orders:()=>state?.orders||[],reset:()=>{couponId=null}}
}

export function savings(order){
  if(order.earned===undefined)return ''
  const parts=[]
  if(order.discount)parts.push(t('原价 ','Subtotal ')+yuan(order.subtotal))
  const redeemed=(order.pointsUsed||0)*5
  if(order.couponTitle)parts.push(esc(order.couponTitle)+' −'+yuan(order.discount-redeemed))
  if(redeemed)parts.push(order.pointsUsed+t(' 积分抵 ',' pts off ')+yuan(redeemed))
  parts.push(t('积分 +','Points +')+order.earned)
  return `<div class="paid-note">${parts.join(' · ')}</div>`
}
