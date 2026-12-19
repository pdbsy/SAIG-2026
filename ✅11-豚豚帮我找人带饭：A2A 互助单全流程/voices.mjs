// Every public line, including the share card, comes from fixed event tokens.
// Neither prompts nor order fields nor user comments are interpolated.
const lines={
  accepted:['对方已同意接单。','有人愿意搭把手啦！','对方愿意帮忙，真好。'],
  delegated:['对方豚豚已按授权代接。','对方豚豚代接啦，等双方点头！','对方豚豚已代接，还要等本人确认。'],
  declined:['有同学婉拒了邀请。','有位搭子这次来不了。','有位同学不方便，没关系。'],
  unavailable:['有一份邀请未通过筛选。','有个邀请没对上条件。','这份邀请的条件不太合适。'],
  timeout:['本轮有邀请超时。','这轮有人没来得及回。','有邀请暂时没等到答复。'],
  expand:['已扩大邀请范围。','我又去问了下一组！','我再问问其他合适的同学。'],
  sent:['你已提交评价。','你的评价送出去啦！','你的反馈已送达。'],
  draft:['六项任务已整理，请核对。','小饭单写好啦，帮我看看吧！','我整理好了，慢慢看看有没有漏的。'],
  match:['条件已核对，按排名分轮邀请。','我去找顺路的搭子啦！','我先问问合适的同学，尽量少打扰。'],
  invite:['发现带饭邀请，请确认是否愿意接单？','来了一份顺路小任务，想搭把手吗？','有人想托你带份饭，现在方便吗？'],
  reply:['已记录接单意愿。','这份忙，咱们接啦！','谢谢你愿意搭把手。'],
  auto:['已按授权代接，仍须本人确认交接。','条件都合拍，我代接啦！交接还等你点头。','按你的心意先接下了，见面还请你决定。'],
  terms_checked:['条件相符，等双方确认。','都对上啦，等两边点头！','都核对好了，请两边慢慢确认。'],
  propose:['请核对条件，同意交接吗？','都对上啦，这样碰头行吗？','按卡片碰面，你方便吗？'],
  agree:['双方已确认交接条件。','两边都点头啦，可以出发！','两边都确认好了，路上慢一点。'],
  pickup:['取餐完成。','餐品到手，向下一站出发！','餐品已经取好了，安心等一会儿。'],
  deliver:['送达已报告，等待收货。','送到啦，等一个收货确认！','已经送到，记得先核对餐品。'],
  receive:['委托方已确认收货。','收到啦，交接成功！','已经确认收到，辛苦了。'],
  transfer:['积分结算完成。','积分结清，这趟圆满啦！','积分已结清，谢谢这次互相照顾。'],
  rate:['收到一份评价。','又收下一颗心意！','一份反馈已经好好收下了。'],
  done:['双方互评已归档。','双向评价集齐，给今天比个耶！','两份评价都收好了，愿善意继续传下去。'],
  unmatched:['本轮求助结束，无人承接。','这次没约上，换个时间再试吧！','暂时没人方便，稍后再试也好。'],
  withdrawn:['接单人已退出，本次交接取消。','搭子退出了，这趟先取消。','接单人临时退出了，这次交接先取消。'],
  ownWithdrawal:['你已取消接单，无需取餐。','你取消了这单，不用跑这一趟啦！','你已取消这次帮忙，不用去取餐了。'],
  revoked:['授权已撤回，本次交接取消。','授权收回啦，这单先停下。','授权已经收回，咱们先停下交接。'],
  expired:['整单超时，无人接单。','时间到啦，这次没人接单。','等到截止时间也没人接单，稍后再试吧。'],
  refund:['担保已解除。','冻结解开啦！','冻结已解除，安心。'],
  dispute:['等待人工核对。','已提交，等处理结果啦！','别着急，已经请人帮忙核对。'],
  payVerdict:['人工复核决定放款。','复核结束，决定放款啦。','已经核实，按裁定放款。'],
  returnVerdict:['人工复核决定退款。','复核结束，这笔要退款啦。','已经核实，按裁定退款。'],
  edit:['原条件已撤回。','旧卡片撤回，等你重新出题！','上次的约定已取消。'],
  cancel:['本次委托已取消。','这单先收起来啦！','这次就先到这里吧。']
}
export const styles=['严谨','活泼','温柔']
export function voice(trait,type){
  return lines[type]?.[Math.max(0,styles.indexOf(trait))]
}
// Only fixed event sentences may become diary candidates. Quotes retain their original speaker.
export function diaryOptions(entries){
  return entries.map(entry=>{
    const quote=entry.match(/^(接单|委托)豚豚说 “(.+)”$/u)
    const sentence=quote?.[2]??entry
    const alternatives=Object.values(lines).find(list=>list.includes(sentence))||[sentence]
    const wrap=text=>quote?quote[1]+'豚豚说 “'+text+'”':text
    return [...new Set([entry,...alternatives.map(wrap)])]
  })
}
export function diary(o,id){
  const style=o.voices?.[id]
  if(!style)return null
  const owner=o.requester===id
  const events=o.events.filter(e=>e.rev===o.rev)
  const entries=[]
  for(const e of events){
    if(!owner&&['draft','match','edit'].includes(e.type))continue
    if(e.type==='ask_owner'&&(owner||e.to!=='owner:'+id))continue
    if(e.type==='invite'){
      if(owner&&o.rounds?.slice(1).some(r=>r.ids[0]===e.to.slice(-1)))entries.push(voice(style,'expand'))
      continue
    }
    if(e.type==='reject'){
      if(owner){
        const text=voice(style,e.data.code==='timeout'?'timeout':e.data.source==='agent'?'unavailable':'declined')
        if(entries.at(-1)!==text)entries.push(text)
      }
      continue
    }
    if(e.type==='reply'&&!e.data.accept)continue
    if(e.type==='unmatched'){
      const key=['withdrawn','revoked','expired'].includes(e.data.cause)?e.data.cause:'unmatched'
      entries.push(voice(style,!owner&&key==='withdrawn'?'ownWithdrawal':key))
      continue
    }
    if(e.type==='resolve'){
      entries.push(voice(style,e.data.decision==='放款'?'payVerdict':'returnVerdict'))
      continue
    }
    if(e.type==='confirm'&&events.filter(r=>r.type==='confirm')[1]===e)entries.push(voice(style,'agree'))
    if(e.type==='terms_checked'){
      entries.push('委托豚豚说 “'+voice(o.voices[o.requester],'terms_checked')+'”')
      continue
    }
    if(e.type==='propose'){
      entries.push('接单豚豚说 “'+voice(o.voices[e.from?.slice(-1)??o.candidate],'propose')+'”')
      continue
    }
    const key=e.type==='ask_owner'?'invite':e.type==='rate'&&e.from==='owner:'+id?'sent':
      owner&&e.type==='auto'?'delegated':owner&&e.type==='reply'?'accepted':e.type
    const line=voice(style,key)
    if(line)entries.push(line)
  }
  if(o.phase==='done')entries.push(voice(style,'done'))
  if(!entries.length)return null
  return {task:o.task,rev:o.rev,style,role:owner?'委托':'帮忙',entries}
}
export const examples=styles.map((style,i)=>diary({
  task:'示例 '+(i+1),rev:1,requester:'A',candidate:'B',voices:{A:style,B:styles[(i+1)%3]},
  phase:['done','confirm','unmatched'][i],confirmed:i===0?['A','B']:[],
  events:[['match','reply','propose','terms_checked','confirm','confirm','pickup','deliver','receive','transfer','rate','rate'],
    ['match','auto','propose','terms_checked'],['match','unmatched','refund']][i].map((type,j)=>({type,rev:1,from:j===10?"owner:A":"owner:B",data:{accept:true}}))
},'A'))
