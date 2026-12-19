// The ten-order comparison belongs to the matching panel.
class TrialRounds extends HTMLElement {
  connectedCallback(){
    if(this.firstElementChild)return
    this.innerHTML=`<section class="block"><h3>十单试派</h3>
      <p>在独立的虚构校园里比较手动和授权代接，不影响本人的订单和积分。</p>
      <div class="buttons"><button class="secondary" type="button">查看固定十单回放</button>
      <button class="primary" type="button" data-write>现场出题</button></div></section>`
    this.querySelector('button').onclick=()=>this.open()
    this.querySelector('[data-write]').onclick=()=>this.open(true)
  }
  async open(write=false){
    const button=this.querySelector(write?'[data-write]':'button')
    for(const b of this.querySelectorAll('button'))b.disabled=true
    button.textContent='正在核对试派结果…'
    try{
      this.report=await this.loadReport()
      if(!this.isConnected)return
      this.samples=this.report
      if(write)this.edit()
      else this.draw(true)
    }catch{
      for(const b of this.querySelectorAll('button'))b.disabled=false
      button.textContent='暂时无法读取，点此重试'
    }
  }
  edit(){
    const section=this.querySelector('section')
    section.innerHTML=`<h3>现场出题</h3>
      <p>每行一条，共 1–10 条虚构带饭求助。可改写下方示例或直接粘贴。模拟时间 11:30，单笔最多 50 积分。提交后每条虚构求助使用一次比赛模型解析，后续在本机试派，不通知同学。请勿输入个人信息。</p>
      <form>
        <label for="trial-texts">求助内容</label>
        <small>示例　从一食堂带一份热干面，12:00 前送到二教，餐费 8 积分，跑腿费 3 积分。</small>
        <textarea id="trial-texts" required maxlength="2440" spellcheck="false" aria-describedby="trial-hint"></textarea>
        <div class="line"><small id="trial-hint"></small><button type="button" class="secondary" data-reset>填入十条例句</button></div>
        <p class="trial-error" role="alert" hidden></p>
        <div class="buttons"><button type="submit" class="primary">开始试派</button>
          <button type="button" class="secondary" data-back>返回上次结果</button></div>
      </form>`
    const input=section.querySelector('textarea'), form=section.querySelector('form')
    const lines=()=>input.value.split(/\r?\n/).map(t=>t.trim()).filter(Boolean)
    const error=section.querySelector('[role=alert]')
    const count=()=>{
      section.querySelector('#trial-hint').textContent='已填 '+lines().length+' / 10 条，每条最多 240 字。'
      error.hidden=true
    }
    const fill=report=>{
      input.value=report.manual.rows.map(r=>r.text).join('\n')
      count()
    }
    fill(this.report)
    input.oninput=count
    form.querySelector('[data-reset]').onclick=()=>fill(this.samples)
    form.querySelector('[data-back]').onclick=()=>this.draw(this.assisted??true)
    form.onsubmit=async e=>{
      e.preventDefault()
      e.stopPropagation()
      const texts=lines()
      const submit=form.querySelector('[type=submit]')
      try{
        if(!texts.length||texts.length>10)throw Error('请填写 1 到 10 条虚构求助，空行不计。')
        const long=texts.findIndex(t=>t.length>240)
        if(long>=0)throw Error('第 '+(long+1)+' 条超过 240 字，请缩短后再试。')
        for(const b of form.elements)b.disabled=true
        submit.textContent='正在试派…'
        const result=await this.loadReport(texts)
        if(result.manual.rows.length!==texts.length||texts.some((t,i)=>result.manual.rows[i].text!==t))
          throw Error('当前演示服务没有返回这批求助。请使用新版演示中心重新打开。')
        this.report=result
        this.draw(true)
        section.querySelector('h3').scrollIntoView({block:'start'})
      }catch(err){
        for(const b of form.elements)b.disabled=false
        submit.textContent='开始试派'
        error.hidden=false
        error.textContent=err.message||'试派未完成，请重新提交。'
        const index=Number(err.message?.match(/第 (\d+) 条/)?.[1])-1
        const entry=[...input.value.matchAll(/[^\n]+/g)].filter(m=>m[0].trim())[index]
        if(entry){
          input.focus()
          input.setSelectionRange(entry.index,entry.index+entry[0].length)
        }
      }
    }
  }
  draw(assisted){
    this.assisted=assisted
    const previous=[...this.querySelectorAll('details')].map(r=>r.open)
    const group=this.report[assisted?'assisted':'manual']
    const sample=this.report===this.samples
    const size=group.rows.length
    this.querySelector('section').innerHTML='<h3></h3><p>同一批虚构求助，按两套预设规则应答。切换模式可比较同一单的结果，你的订单和积分不变。</p>'
    const root=this.querySelector('section')
    root.querySelector('h3').textContent=sample?'十单试派 · 示例':'现场试派 · '+size+' 条'
    const add=(parent,tag,cls,text)=>{
      const el=document.createElement(tag)
      if(cls)el.className=cls
      if(text!=null)el.textContent=text
      parent.append(el)
      return el
    }
    const controls=add(root,'div','buttons')
    for(const v of [true,false]){
      const button=add(controls,'button',v===assisted?'primary':'secondary',v?'允许自主接单':'只手动接单')
      button.type='button'
      button.setAttribute('aria-pressed',String(v===assisted))
      button.onclick=()=>{
        if(v===assisted)return
        this.draw(v)
        this.querySelector('[aria-pressed="true"]').focus({preventScroll:true})
      }
    }
    const edit=add(controls,'button','secondary',sample?'现场出题':'修改题目')
    edit.type='button'
    edit.onclick=()=>this.edit()
    if(!sample){
      const reset=add(controls,'button','secondary','返回十单示例')
      reset.type='button'
      reset.onclick=()=>{this.report=this.samples;this.draw(assisted)}
    }
    const kpis=add(root,'div','summary')
    kpis.setAttribute('aria-live','polite')
    for(const [label,value] of [['有人接单',group.accepted+' / '+size],['授权代接',group.automatic+' 单'],
      ['成功单平均轮数',group.meanAccepted??'—'],['每轮最多邀请',group.maxAsked+' 人']]){
      const block=add(kpis,'div')
      add(block,'small',null,label)
      add(block,'strong',null,value)
    }
    const noReply=group.rows.map((row,i)=>row.accepted?null:String(i+1).padStart(2,'0')).filter(Boolean)
    add(root,'p',null,'全部 '+size+' 单平均派出 '+group.meanAll+' 轮，'+(noReply.length?'第 '+noReply.join('、')+' 单无人接，已解冻。':'全部有人接。')+'展开任一单查看每轮应答和理由。')
    group.rows.forEach((row,i)=>{
      const entry=add(root,'details')
      entry.open=Boolean(previous[i])
      const status=row.accepted?(row.auto?'授权代接':'本人接单'):'无人接单，已解冻'
      const title=add(entry,'summary',null,String(i+1).padStart(2,'0')+'　'+row.item)
      add(title,'small',null,row.rounds.length+' 轮 · '+status)
      add(entry,'p',null,row.text)
      if(!row.rounds.length)add(entry,'p',null,'没有符合条件的候选人，未发出邀请。可尝试延后交接时间。')
      row.rounds.forEach((round,n)=>{
        const line=add(entry,'div','line')
        add(line,'b',null,'第 '+(n+1)+' 轮')
        add(line,'span',null,round.map(r=>r.name+' · '+r.outcome).join('，'))
        for(const who of round)if(who.reason)add(entry,'small','why',who.name+' · '+who.reason)
      })
    })
    const rules=add(root,'details')
    rules.open=Boolean(previous[group.rows.length])
    add(rules,'summary',null,'查看试派规则')
    add(rules,'p',null,'每单从相同的虚构校园和 100 积分起步。模拟主人在第一轮婉拒，之后由编号为奇数的同学同意。允许自主接单时，02、05、08、11、14、17、20 事先开启了代接，按 11:00–13:00、至少 2 积分、全程不超过 1000 米筛选，满足条件可直接代接。')
    add(rules,'p',null,'两种模式使用相同的本地规则与虚构样本。接单后结束试派，未接单则自动解冻。这里只对比匹配过程，不代替本人确认见面或付款。')
  }
}
customElements.define('tuntun-rounds',TrialRounds)
