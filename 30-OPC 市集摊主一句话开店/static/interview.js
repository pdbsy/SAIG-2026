// An interview draft belongs to this page and this shop only. The server gets
// the confirmed answers on generation. Closing the dialog keeps the draft.
export function makeInterview({api, show, esc, icon, modal, body, publish, refresh}) {
  let draft=null, loading=false;
  const number=i=>String(i+1).padStart(2,'0');
  const count=()=>draft.rows.filter(row=>draft.values[row.key]?.trim()).length;
  const current=(lines)=>draft && draft.lines.every((v,i)=>v===lines[i]);
  const changed=lines=>Boolean(draft && (!lines||draft.lines[0]===lines[0]) &&
    draft.rows.some(row=>(draft.values[row.key]||'').trim()!==(draft.saved[row.key]||'')));

  function button(shop,lines,busy){
    const el=document.querySelector('#deepen');
    const active=current(lines);
    const saved=shop?.lines[0]===lines[0]?Object.keys(shop.profile||{}).length:0;
    const n=active?count():saved;
    const label=loading?'正在准备':active?'继续填写':saved?'编辑画像':'深度了解';
    el.disabled=busy||loading;
    el.innerHTML=icon('chat')+`<span>${label}</span><small>${n?n+'/10':'10 问'}</small>`;
    el.title='选填店铺画像，帮助小店助手回答顾客提问';
  }

  async function open(shop,lines,verify=false){
    if(loading)return;
    if(!current(lines)){
      loading=true;refresh();
      try{
        const data=await api('interview',{lines});
        const saved=shop.lines[0]===lines[0]?shop.profile||{}:{};
        const carry=draft?.lines[0]===lines[0]?draft.values:saved;
        draft={lines,name:data.name,rows:data.questions,saved,values:{...carry},index:0,review:Boolean(Object.keys(carry).length)};
      }finally{loading=false;refresh()}
    }
    if(draft.review||verify)review();
    else step(draft.index);
  }

  function header(){
    return `<div class="interview-meta row"><span>${icon('stall')}${esc(draft.name)}</span>
      <span id="filledCount">已答 ${count()} / 10</span></div>
      <div class="question-steps" aria-label="选择问题">${draft.rows.map((row,i)=>
        `<button type="button" aria-label="第 ${i+1} 题 ${row.label}" title="${row.label}" data-go="${i}"
        class="${draft.values[row.key]?.trim()?'answered':''}" aria-current="${!draft.review&&i===draft.index?'step':'false'}">${number(i)}</button>`).join('')}</div>`;
  }
  function bindSteps(){
    for(const el of body.querySelectorAll('[data-go]'))el.onclick=()=>step(Number(el.dataset.go));
  }
  function step(i,error=''){
    draft.index=i;
    draft.review=false;
    const row=draft.rows[i], value=draft.values[row.key]||'';
    show('深度了解',`${header()}
      <div class="row prompt-label"><span>${icon('chat')} ${row.label}</span><button class="text-btn" id="allQuestions">查看全部 ${icon('right')}</button></div>
      <label class="question-title" for="reply">${esc(row.title)}</label>
      <textarea id="reply" rows="3" maxlength="120" placeholder="${esc(row.hint)}">${esc(value)}</textarea>
      <div class="row input-note"><span>顾客可见，只写能确认的虚构信息。</span><span id="letterCount">${value.length} / 120</span></div>
      <div id="replyError" role="alert">${esc(error)}</div>
      ${row.options.length?`<div class="answer-ideas"><span>点选后可修改</span>${row.options.map((text,i)=>`<button class="quick" data-idea="${i}">${esc(text)}</button>`).join('')}</div>`:''}
      <div class="interview-buttons">
        <button class="text-btn" id="previousStep">${icon('back')}${i?'上一题':'稍后继续'}</button>
        <button id="skipStep" class="text-btn" ${value.trim()?'hidden':''}>跳过</button>
        <button class="btn primary" id="nextStep">${i===9?'核对画像':'下一题'}${icon('right')}</button>
      </div>`,'interview');
    const input=body.querySelector('#reply');
    input.oninput=()=>{
      draft.values[row.key]=input.value;
      body.querySelector('#filledCount').textContent='已答 '+count()+' / 10';
      body.querySelector('#letterCount').textContent=input.value.length+' / 120';
      body.querySelector('#replyError').textContent='';
      body.querySelector('#skipStep').hidden=Boolean(input.value.trim());
      body.querySelector(`[data-go="${i}"]`).classList.toggle('answered',Boolean(input.value.trim()));
      refresh();
    };
    body.querySelectorAll('[data-idea]').forEach(el=>el.onclick=()=>{
      input.value=row.options[Number(el.dataset.idea)];input.oninput();
    });
    bindSteps();
    body.querySelector('#previousStep').onclick=()=>i?step(i-1):modal.close();
    body.querySelector('#allQuestions').onclick=review;
    body.querySelector('#skipStep').onclick=body.querySelector('#nextStep').onclick=()=>i===9?review():step(i+1);
    if(error)input.focus();
  }

  function review(){
    draft.review=true;
    show('核对店铺画像',`${header()}
      <p class="sub">点任意一题即可修改。只有确认生成后，顾客才能查看回答并通过助手提问。空白项会跳过。</p>
      <div class="review-list">${draft.rows.map((r,i)=>`
        <button data-go="${i}" class="review-line">
          <span class="review-index">${number(i)}</span>
          <span><b>${esc(r.title)}</b><span class="${draft.values[r.key]?.trim()?'':'omitted'}">${esc(draft.values[r.key]?.trim()||'未填写')}</span></span>
          ${icon('right')}
        </button>`).join('')}</div>
      <div class="interview-buttons">
        <button class="text-btn" id="resume">${icon('back')}继续填写</button>
        <button class="btn primary" id="publishProfile">${icon('spark')}确认并生成</button>
      </div>`,'interview review-modal');
    bindSteps();
    body.querySelector('#resume').onclick=()=>step(draft.index);
    body.querySelector('#publishProfile').onclick=async()=>{
      const chosen=Object.fromEntries(Object.entries(draft.values).filter(([,v])=>v.trim()).map(([k,v])=>[k,v.trim()]));
      modal.close();
      try{await publish(chosen)}
      catch(err){
        const index=draft?.rows.findIndex(row=>row.key===err.field);
        if(index>=0)step(index,err.message);
        else throw err;
      }
    };
  }
  return {open,button,changed,reset(){draft=null}};
}

export function showPortrait(shop,{show,esc,icon},canEdit){
  const rows=shop.topics.map(row=>`
    <section class="fact"><h3>${esc(row.label)}</h3>
      <p>${esc(shop.profile[row.key])}</p>
      <button class="text-btn" data-ask="${esc(row.prompt)}">${icon('chat')}${esc(row.prompt)}</button>
    </section>`).join('');
  show(canEdit?'店铺画像':'小店须知',`
    <div class="portrait-heading">
      <h3>${esc(shop.name)}</h3>
      <p>${esc([shop.owner,shop.intro].filter(Boolean).join(' · '))}</p>
      <p>${esc([shop.place,shop.hours].filter(Boolean).join(' · '))}</p>
    </div>
    <p class="sub">摊主已确认 ${shop.topics.length} 项。点击问题可以直接问小店助手。</p>
    ${rows}
    ${canEdit?'<div class="actions"><button class="btn primary" data-action="interview">编辑店铺画像</button></div>':''}
  `,'portrait-modal');
}
