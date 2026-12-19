// Pickup orders are stored on the local server. Only an explicit form submit creates one.
export function makeOrders({api,show,esc,icon,picture,modal,body,current,chat,history,customerView}){
  const status={pending:'待接单',accepted:'已接单',declined:'已婉拒',cancelled:'已取消',picked:'已取货'};
  const actionNames={accepted:'确认接单',declined:'婉拒',cancelled:'取消预订',picked:'确认已取货'};
  const hints={pending:'等待摊主确认，暂未锁定库存。',accepted:'请按约定时间到摊位，向摊主出示取货号。',declined:'本次预订未接单，可重新选择商品或时间。',cancelled:'订单已取消，无需到摊位取货。',picked:'取货完成，谢谢光临！'};
  const fmt=price=>price===''?'价格待确认':'¥'+esc(price);
  const countText=n=>String(n).padStart(2,'0');
  const clock=m=>countText(Math.floor(m/60))+':'+countText(m%60);
  const week=['周一','周二','周三','周四','周五','周六','周日'];
  const offText=r=>r.start===0&&r.end===1440?'全天':clock(r.start)+'–'+clock(r.end);
  const offLabel=r=>(week[r.day]||'每个出摊日')+' '+offText(r);
  const timeText=value=>value.replace('T',' ');
  const submitId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
  const one=s=>body.querySelector(s);
  const call=(kind,params={})=>api('orders/'+kind,{id:current().id,...params});
  const pending=()=>'<p class="sub" role="status">正在查询本店预订…</p>';
  let seq=0, manager=false, draft=null, showingList=false, breaks=[];
  function thumb(index){
    return picture(current(),index);
  }
  function lines(items){
    return items.map(p=>`<div class="order-line"><span>${esc(p.name)} × ${p.qty}</span><b>${fmt(p.price)}${p.unit?' / '+esc(p.unit):''}</b></div>`).join('');
  }
  function chatCard(message,i){
    if(message.orders||message.orderCode)return `<button class="order-chat-link" data-order="mine">${icon('list')}${message.orderCode?'查看预订 · '+esc(message.orderCode):'我的预订'}${icon('right')}</button>`;
    const d=message.orderDraft;
    if(!d)return '';
    return `<div class="order-draft">
      ${d.items.map(p=>`<div class="order-preview">${thumb(p.index)}<b>${esc(p.name)} × ${p.qty}</b></div>`).join('')}
      ${d.items.length?`<div class="order-line"><span>预订合计</span><strong>${fmt(d.total)}</strong></div>`:''}
      <button class="btn primary" data-order="draft" data-message="${i}">${icon('clock')}${d.items.length?'选择取货时间':'选择商品'}${icon('right')}</button>
    </div>`;
  }
  function isCurrent(ticket){
    return ticket===seq && modal.open && modal.classList.contains('order-modal');
  }
  function view(title,html,kind=''){
    seq++;
    showingList=kind==='order-list';
    show(title,html,'order-modal '+kind);
    return seq;
  }
  function error(text){
    const err=one('.order-error');
    if(err){err.textContent=text;err.scrollIntoView({block:'nearest'})}
    else view('预订提示',`<p>${esc(text)}</p><div class="actions"><button class="btn" data-order="back">返回</button></div>`);
  }
  function open(items=[],message=null,fromChat=false){
    const s=current();
    draft={shop:s.id,counts:s.products.map((p,i)=>items.find(item=>item.index===i)?.qty||0),message,fromChat,request:submitId()};
    loadTimes();
  }
  function loadTimes(warning=''){
    const ticket=view('预订商品',pending());
    call('options').then(data=>{
      if(!isCurrent(ticket))return;
      if(data.closed||!data.days.length)return error(data.closed||'接下来两周没有可取货的营业时段，请向摊主确认。');
      draft.days=data.days;draft.breaks=data.breaks||[];
      if(!data.days.some(d=>d.date===draft.date))draft.date=data.days[0].date;
      draft.time='';
      form();
      if(warning)error(warning);
    }).catch(e=>{if(isCurrent(ticket))error(e.message)});
  }
  function orderItems(){
    return draft.counts.map((qty,index)=>({qty,index})).filter(p=>p.qty);
  }
  function summary(){
    const items=orderItems(), s=current();
    const count=items.reduce((sum,p)=>sum+p.qty,0);
    const cents=items.reduce((sum,p)=>sum+Math.round(Number(s.products[p.index].price)*100)*p.qty,0);
    const amount=items.every(p=>s.products[p.index].price!=='')?String(cents/100):'';
    return {count,amount,items:items.map(p=>({...s.products[p.index],...p}))};
  }
  function refresh(){
    const {count,amount}=summary();
    one('#orderCount').textContent='共 '+count+' 件';
    one('#orderPrice').textContent=amount===''?'价格待确认':'¥'+amount;
    one('#reviewOrder').disabled=!count||!draft.time;
    body.querySelectorAll('.order-menu-row').forEach((row,i)=>{
      row.classList.toggle('chosen',draft.counts[i]>0);
      row.querySelector('output').textContent=draft.counts[i];
      row.querySelector('[data-step="-1"]').disabled=draft.counts[i]===0;
      row.querySelector('[data-step="1"]').disabled=draft.counts[i]>=99;
    });
  }
  function times(){
    const day=draft.days.find(d=>d.date===draft.date), values=[],labels=[];
    for(const [start,end] of day.ranges){
      const next=Math.ceil(start/15)*15,first=next>end?start:next;
      labels.push(clock(first)+'–'+clock(end+1));
      for(let m=first;m<=end;m+=15)values.push(clock(m));
    }
    one('#orderTime').innerHTML='<option value="">选择时间</option>'+[...new Set(values)].sort().map(t=>`<option value="${t}">${t}</option>`).join('');
    one('#orderTime').value=draft.time;
    const weekday=(new Date(day.date+'T00:00:00Z').getUTCDay()+6)%7;
    const rest=draft.breaks.filter(r=>r.day===-1||r.day===weekday);
    one('#pickupHours').textContent='可取货　'+labels.join('、');
    one('#pickupRest').textContent=rest.length?'休息　'+rest.map(offText).join('、'):'';
    refresh();
  }
  function form(){
    const s=current();
    const rule=s.profile?.reserve?.trim();
    const note=!rule?'本店尚未说明留货规则，需等摊主确认。':
      /^(可以|支持|可以预[订定]|支持预[订定]|可以留货|都可以)[。！!]*$/.test(rule)?
        '本店可申请预订，取货时间以摊主接单为准。':'摊主说明　'+esc(rule);
    view('预订商品',`
      <p class="order-caption">${icon('stall')}${esc(s.name)} · 到摊自提</p>
      <div class="order-menu">${s.products.map((p,i)=>`<div class="order-menu-row">
        ${thumb(i)}
        <div class="order-name"><b>${esc(p.name)}</b><small>${fmt(p.price)}${p.unit?' / '+esc(p.unit):''}</small></div>
        <div class="order-stepper">
          <button aria-label="减少${esc(p.name)}" data-step="-1" data-index="${i}">−</button>
          <output>${draft.counts[i]}</output>
          <button aria-label="增加${esc(p.name)}" data-step="1" data-index="${i}">+</button>
        </div></div>`).join('')}</div>
      <h3 class="order-section">希望什么时候来取？</h3>
      <div class="order-when"><select id="orderDay" aria-label="取货日期">${draft.days.map(day=>`<option value="${day.date}">${esc(day.label)}</option>`).join('')}</select>
        <select id="orderTime" aria-label="取货时间"></select></div>
      <div class="pickup-hours" aria-live="polite">
        <b id="pickupHours"></b><span id="pickupRest"></span>
      </div>
      <p class="order-location">${icon('clock')}出摊　${esc(s.hours||'出摊时间待摊主确认')}</p>
      <p class="order-location">${icon('pin')}${esc(s.place||'取货地点待摊主确认')}</p>
      <p class="order-note">${note}</p>
      <p class="order-error" role="alert"></p>
      <div class="order-bottom"><div><small id="orderCount"></small><strong id="orderPrice"></strong></div>
        <button id="reviewOrder" class="btn primary" data-order="review">核对预订${icon('right')}</button></div>
      <div class="order-foot"><button class="text-btn" data-order="back">${icon('back')}${draft.fromChat?'返回对话':'返回店铺'}</button><button class="text-btn" data-order="mine">我的预订</button></div>
    `,'order-form');
    one('#orderDay').value=draft.date;
    one('#orderDay').onchange=e=>{draft.date=e.target.value;draft.time='';times()};
    one('#orderTime').onchange=e=>{draft.time=e.target.value;one('.order-error').textContent='';refresh()};
    times();
  }
  async function review(btn){
    const s=current(),ticket=seq;
    if(!draft.time||!summary().count||s.id!==draft.shop)return;
    const when=draft.date+'T'+draft.time;
    btn.disabled=true;
    try{
      const data=await call('options');
      if(!isCurrent(ticket)||when!==draft.date+'T'+draft.time)return;
      const [h,m]=draft.time.split(':').map(Number),minute=h*60+m;
      if(data.closed||!data.days.find(d=>d.date===draft.date)?.ranges.some(([a,b])=>a<=minute&&minute<=b))
        return loadTimes('这个时间已不可取货，请选其他营业时段。');
      draft.days=data.days;draft.breaks=data.breaks||[];
    }catch(e){if(isCurrent(ticket))error(e.message);return}
    finally{if(isCurrent(ticket))refresh()}
    const {count,amount,items}=summary();
    if(!count)return;
    view('核对预订',`<div class="order-ticket">
      <h3>${esc(s.name)}</h3><p class="order-location">${icon('clock')}${draft.date}　${draft.time} 取货</p>
      <p class="order-location">${icon('pin')}${esc(s.place||'取货地点待确认')}</p>
      <div class="order-receipt">${lines(items)}</div>
      <div class="order-line"><span>共 ${count} 件</span><strong>${fmt(amount)}</strong></div></div>
      <p class="order-note">模拟预订 · 提交后等待摊主接单，不扣款、不锁库存。</p>
      <p class="order-error" role="alert"></p>
      <div class="order-bottom"><button class="text-btn" data-order="edit">${icon('back')}修改</button>
        <button class="btn primary" data-order="submit">提交预订</button></div>`,'order-review');
  }
  async function submit(btn){
    const ticket=seq, d=draft;
    if(!d||d.shop!==current().id||d.pending)return;
    btn.disabled=d.pending=true;btn.textContent='提交中…';
    try{
      const r=await call('create',{items:orderItems(),request:d.request,pickup:d.date+'T'+d.time});
      if(d.message){
        d.message.text='已提交预订，取货号 '+r.code+'。可以到“我的预订”查看接单进度。';
        d.message.orderCode=r.code;delete d.message.orderDraft;
      }
      if(d===draft)draft=null;
      if(isCurrent(ticket))receipt(r,d.fromChat);
    }catch(e){
      if(isCurrent(ticket)&&e.message.includes('取货时间已过'))return loadTimes('这个时间已不可取货，请选其他营业时段。');
      if(isCurrent(ticket)){btn.disabled=false;btn.textContent='重新提交';error(e.message)}
    }finally{d.pending=false}
  }
  function receipt(r,fromChat){
    view('已提交预订',`<div class="order-success"><span>${icon('check')}</span>
        <p>取货号</p><b>${esc(r.code)}</b><span class="order-state pending">${status[r.status]}</span></div>
      <div class="order-ticket"><h3>${esc(current().name)}</h3>
        <p class="order-location">${icon('clock')}${timeText(r.pickup)}</p>
        <p class="order-location">${icon('pin')}${esc(current().place||'取货地点待确认')}</p>
        <div class="order-receipt">${lines(r.items)}</div>
        <div class="order-line"><span>合计</span><strong>${fmt(r.total)}</strong></div>
      </div>
      <p class="order-note">${hints[r.status]} 模拟预订，无需付款。</p>
      <div class="order-bottom">
        <button class="text-btn" data-order="${fromChat?'chat':'back'}">${icon('back')}${fromChat?'返回对话':'返回店铺'}</button>
        <button class="btn primary" data-order="mine">我的预订${icon('right')}</button></div>`,'order-result');
  }
  function card(r){
    const next=manager?(r.status==='pending'?['declined','accepted']:r.status==='accepted'?['cancelled','picked']:[]):(['pending','accepted'].includes(r.status)?['cancelled']:[]);
    return `<article class="order-ticket" data-code="${esc(r.code)}">
      <div class="order-line"><h3>取货号 ${esc(r.code)}</h3><span class="order-state ${r.status}">${status[r.status]}</span></div>
      <p class="order-location">${icon('clock')}${timeText(r.pickup)} 取货</p>
      <div class="order-receipt">${lines(r.items)}</div>
      <div class="order-line"><small>${r.created} 提交</small><strong>${fmt(r.total)}</strong></div>
      ${r.pickupBlock?`<p class="order-note">${esc(r.pickupBlock)}</p>`:manager?'':`<p class="order-note">${hints[r.status]}</p>`}
      ${!next.length?'':`<div class="order-buttons">${next.map(key=>`<button class="btn ${['accepted','picked'].includes(key)?'primary':''}" data-order="change" data-status="${key}" ${key==='picked'&&r.pickupBlock?'disabled':''}>${actionNames[key]}</button>`).join('')}</div>`}
      </article>`;
  }
  // Retain the seller's search across refresh and order transitions, never across shops.
  let filters={};
  function bindOrders(orders){
    const shop=current().id;
    if(filters.shop!==shop)filters={shop,day:'',state:'',term:''};
    const controls=one('.work-filters');
    const [term,day,state]=controls.querySelectorAll('input,select');
    for(const date of [...new Set(orders.map(r=>r.pickup.slice(0,10)))].sort())day.add(new Option(date,date));
    for(const [key,label] of Object.entries(status))state.add(new Option(label,key));
    term.value=filters.term;
    day.value=filters.day;
    state.value=filters.state;
    const download=one('#prepCsv');
    function apply(){
      filters={shop,term:term.value,day:day.value,state:state.value};
      const query=term.value.trim().toLowerCase();
      const matched=orders.filter(r=>(!day.value||r.pickup.startsWith(day.value))&&
        (!state.value||state.value===r.status)&&
        [r.code,...r.items.map(p=>p.name)].some(x=>x.toLowerCase().includes(query)))
        .sort((a,b)=>a.pickup.localeCompare(b.pickup));
      const prep=new Map();
      const accepted=matched.filter(r=>r.status==='accepted');
      for(const r of accepted)for(const p of r.items){
        const date=r.pickup.slice(0,10),key=date+':'+p.index;
        if(!prep.has(key))prep.set(key,[date,p.name,p.unit||'件',0]);
        prep.get(key)[3]+=p.qty;
      }
      const rows=[...prep.values()];
      one('#prepCount').textContent='匹配 '+matched.length+' 单 · 待取货 '+accepted.length+' 单';
      one('#prepList').innerHTML=rows.map(([date,name,unit,n])=>
        '<div class="work-line"><span>'+date+'　'+esc(name)+'</span><b>'+n+' '+esc(unit)+'</b></div>').join('');
      download.disabled=!rows.length;
      download.onclick=()=>exportRows('备货-'+shop,[['取货日期','商品','单位','已接单数量'],...rows]);
      one('#orderResults').innerHTML=matched.map(card).join('')||'<p class="order-empty">没有匹配的预订</p>';
    }
    controls.oninput=apply;
    one('#clearOrders').onclick=()=>{term.value=day.value=state.value='';apply();term.focus()};
    apply();
  }
  async function list(asManager=false){
    manager=Boolean(asManager&&!customerView);
    const heading=manager?'预订订单':'我的预订';
    const ticket=view(heading,pending(),'order-list');
    try{
      const {orders,breaks:off=[]}=await call(manager?'manage':'mine');
      if(!isCurrent(ticket))return;
      breaks=off;
      const waiting=orders.filter(row=>row.status==='pending').length;
      const active=orders.filter(row=>row.status==='accepted').length;
      body.innerHTML=`
        <div class="order-foot"><b>${esc(current().name)}</b>
          <button class="text-btn" data-order="refresh">${icon('switch')}刷新</button></div>
        <p class="sub">${manager?'待接单 '+waiting+' · 待取货 '+active+' · 共 '+orders.length+' 单':'我的预订 · '+esc(current().place||'地点待确认')}</p>
        ${manager?`<div class="order-foot rest-summary">
          <span>${breaks.length?'休息　'+breaks.map(offLabel).join('、'):esc(current().hours||'出摊时间未填写')}</span>
          <button class="text-btn" data-order="rest">${icon('clock')}设置休息时间</button></div>`:''}
        <p class="order-error" role="alert"></p>
        ${manager&&orders.length?`<div class="work-filters">
          <label>取货号或商品<input type="search" placeholder="如 Q0001" maxlength="60"></label>
          <label>取货日期<select><option value="">全部日期</option></select></label>
          <label>进度<select><option value="">全部状态</option></select></label>
          <button type="button" id="clearOrders">清空筛选</button>
        </div><p id="prepCount" class="sub" role="status"></p>
        <div id="prepList"></div><button type="button" class="text-btn" id="prepCsv">导出备货表 CSV</button>
        <div id="orderResults"></div>`:orders.length?orders.map(card).join(''):`<div class="order-empty">${icon('list')}<p>暂时没有预订</p></div>`}
        <div class="order-bottom">
          <small>仅模拟预订 · 不扣款</small>
          ${manager?'<button class="text-btn" data-action="close">返回店铺预览</button>':'<button class="btn primary" data-order="new">预订商品</button>'}
        </div>`;
      if(manager&&orders.length)bindOrders(orders);
    }catch(e){if(isCurrent(ticket))error(e.message)}
  }
  function breakRow(row={day:-1}){
    const options=(first,selected)=>Array.from({length:96},(_,i)=>{
      const m=(i+first)*15;
      return `<option value="${m}" ${m===selected?'selected':''}>${clock(m)}</option>`;
    }).join('');
    return `<div class="rest-row">
      <div class="order-foot">
        <select aria-label="休息日期">${['每个出摊日',...week].map((d,i)=>`<option value="${i-1}" ${row.day===i-1?'selected':''}>${d}</option>`).join('')}</select>
        <button class="text-btn" data-order="removeRest">移除</button>
      </div>
      <div class="rest-times">
        <select aria-label="开始休息"><option value="">开始休息</option>${options(0,row.start)}</select>
        <span>至</span>
        <select aria-label="恢复取货"><option value="">恢复取货</option>${options(1,row.end)}</select>
      </div>
    </div>`;
  }
  function rest(){
    view('设置休息时间',`
      <p class="order-caption">${icon('stall')}${esc(current().name)}</p>
      <p class="order-location">${icon('clock')}${esc(current().hours||'请先填写出摊时间')}</p>
      <p class="sub">选好休息时段后，顾客只能约其他营业时间。全天休息可选 00:00 至 24:00。</p>
      <div id="offList">${breaks.length?breaks.map(breakRow).join(''):breakRow()}</div>
      <button class="text-btn add-rest" data-order="addRest">＋ 添加休息时段</button>
      <p class="order-error" role="alert"></p>
      <div class="order-bottom">
        <button class="text-btn" data-order="manage">${icon('back')}返回订单</button>
        <button class="btn primary" data-order="saveRest">保存休息时间</button>
      </div>`,'rest-editor');
  }
  async function saveRest(btn){
    const ticket=seq;
    const rows=[...body.querySelectorAll('.rest-row')].map(row=>{
      const [day,start,end]=[...row.querySelectorAll('select')].map(el=>el.value===''?null:Number(el.value));
      return {day,start,end};
    });
    if(rows.some(r=>r.start===null||r.end===null||r.start>=r.end))return error('请选好休息时间，结束时间须晚于开始时间。');
    btn.disabled=true;
    try{
      await call('breaks',{breaks:rows});
      if(isCurrent(ticket))list(true);
    }catch(e){if(isCurrent(ticket)){btn.disabled=false;error(e.message)}}
  }
  async function change(btn){
    const row=btn.closest('[data-code]'), key=btn.dataset.status;
    if(!btn.dataset.sure && key!=='accepted'){
      row.querySelector('.order-buttons').innerHTML=`<button class="text-btn" data-order="refresh">返回</button><button class="btn primary" data-order="change" data-sure="1" data-status="${key}">${key==='picked'?'确定已交付？':key==='declined'?'确定婉拒？':'确定取消？'}</button>`;
      return;
    }
    const ticket=seq;
    row.querySelectorAll('button').forEach(b=>b.disabled=true);
    try{
      await call(manager?'update':'cancel',{code:row.dataset.code,status:key});
      if(isCurrent(ticket))list(manager);
    }catch(e){if(isCurrent(ticket))error(e.message+' 请刷新查看。')}
  }
  const actions={
    draft(btn){const m=history()[Number(btn.dataset.message)];if(m?.orderDraft)open(m.orderDraft.items,m,true)},
    new(){open([],null,modal.classList.contains('chat-modal')&&modal.open)},
    product(btn){open([{index:Number(btn.dataset.index),qty:1}])},
    mine(){list()}, manage(){list(true)}, refresh(){list(manager)}, change, review, submit, rest, saveRest,
    addRest(){
      if(one('#offList').children.length>=14)return error('最多添加 14 个休息时段。');
      one('#offList').insertAdjacentHTML('beforeend',breakRow());
      one('#offList').lastElementChild.querySelector('select').focus();
    },
    removeRest(btn){btn.closest('.rest-row').remove();one('.order-error').textContent=''},
    edit(){if(!draft.pending){draft.request=submitId();form()}},
    back(){if(draft?.fromChat)chat();else modal.close()},chat
  };
  document.addEventListener('click',e=>{
    const btn=e.target.closest('button');
    if(!btn||btn.disabled)return;
    if(btn.dataset.step){
      draft.counts[Number(btn.dataset.index)]+=Number(btn.dataset.step);refresh();
    }
    if(btn.dataset.order)actions[btn.dataset.order]?.(btn);
  });
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&showingList&&modal.open&&modal.classList.contains('order-list'))list(manager);
  });
  return {chatCard,list,open};
}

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
