// A historical corpus precedes the current sandbox balance. Only completed,
// mutually rated orders can generate evidence. A flag is never a verdict.
const day=86400000
const pair=(a,b)=>[a,b].sort().join('')
const perfect=o=>o.ok&&o.given===5&&o.received===5
export const belongs=(o,id)=>o.requester===id||o.candidate===id

export function addRecord(book,row){
  if(book.rows.some(r=>r.task===row.task))return
  book.rows.push(row)
  if(!perfect(row))return
  const {requester:a,candidate:b,at}=row
  const past=book.rows.filter(r=>perfect(r)&&at-r.at>=0&&at-r.at<=7*day)
  // A verdict (including one on appeal) consumes this evidence for the
  // corresponding rule. A new case must independently meet that threshold.
  function unreviewed(rule){
    const closed=new Set(book.cases.filter(c=>c.rule===rule&&c.status!=='待复核').flatMap(c=>c.tasks))
    return past.filter(o=>!closed.has(o.task))
  }
  function flag(rule,evidence){
    const tasks=[...new Set(evidence.map(o=>o.task))]
    const members=[...new Set(evidence.flatMap(r=>[r.requester,r.candidate]))].sort()
    const key=rule+members.join('')
    const open=book.cases.find(c=>c.rule===rule&&c.status==='待复核'&&(c.key===key||c.tasks.some(t=>tasks.includes(t))))
    if(open){
      open.members=[...new Set([...open.members,...members])]
      open.tasks=[...new Set([...open.tasks,...tasks])]
      open.revision++
      return
    }
    book.cases.push({id:'R'+String(book.cases.length+1).padStart(3,'0'),rule,key,tasks,members,
      status:'待复核',revision:1,log:[]})
  }
  const repeated=unreviewed('7 天同伴互刷').filter(r=>pair(r.requester,r.candidate)===pair(a,b))
  if(repeated.length>=4)flag('7 天同伴互刷',repeated)
  const burst=unreviewed('10 分钟集中五星').filter(r=>r.candidate===b&&at-r.at<=600000)
  if(new Set(burst.map(r=>r.requester)).size>=3)flag('10 分钟集中五星',burst)
  const today=unreviewed('24 小时三人闭环').filter(r=>at-r.at<=day)
  for(const second of today.filter(r=>r.requester===b&&r.candidate!==a)){
    const third=today.find(r=>r.requester===second.candidate&&r.candidate===a)
    if(third)flag('24 小时三人闭环',[row,second,third])
  }
}

export function createBook(now){
  const book={rows:[],cases:[]}
  const id=i=>String.fromCharCode(65+i%20)
  for(let i=0;i<200;i++){
    const ok=i%13!==0
    addRecord(book,{task:'H'+(1001+i),requester:id(i),candidate:id(i+1+Math.floor(i/20)),
      at:now-(215-i)*day,ok,given:ok?3+i%3:0,received:ok?4+i%2:0})
  }
  for(const [index,[requester,candidate,minutes]] of [
    ['A','C',8000],['A','C',6900],['A','C',4900],['C','A',3200],
    ['D','I',2000],['Q','I',1997],['A','I',1994],
    ['A','Q',960],['Q','L',850],['L','A',710]
  ].entries()){
    addRecord(book,{task:'H'+(1201+index),at:now-minutes*60000,requester,candidate,ok:true,given:5,received:5})
  }
  return book
}
export function metrics(book,id){
  const mine=book.rows.filter(o=>belongs(o,id))
  const valid=mine.filter(r=>r.ok)
  const cases=book.cases.filter(c=>c.members.includes(id))
  const held=new Set(cases.filter(c=>c.status!=='已排除').flatMap(c=>c.tasks))
  const counted=valid.filter(o=>!held.has(o.task))
  const average=counted.length?counted.reduce((sum,r)=>sum+(r.requester===id?r.received:r.given),0)/counted.length:3
  const rate=valid.length/Math.max(1,mine.length)
  const penalty=12*cases.filter(c=>c.status==='已确认').length
  return {total:book.rows.length,mine:mine.length,completed:valid.length,rate,average,counted:counted.length,
    penalty,points:Math.max(0,Math.round(70*rate+6*average-penalty))}
}
// Only the operator endpoint consumes these anonymised, case-local aliases.
export function evidence(book,c){
  const {id,rule,status,revision,log,members,tasks}=c
  const alias=x=>'参与者'+(members.indexOf(x)+1)
  const rows=tasks.map(task=>{
    const {requester,candidate,ok,at,given,received}=book.rows.find(r=>r.task===task)
    return {task,requester:alias(requester),candidate:alias(candidate),ok,at,given,received}
  })
  return {id,rule,status,revision,log,tasks,rows}
}
export const reasons=['证据相符','独立履约已核实','记录有误','确有多次互助','请求复查']
export function reviewCase(book,{caseId,revision,decision,reason},actor){
  const c=book.cases.find(c=>c.id===caseId)
  if(!c||c.revision!==revision||!reasons.includes(reason))throw Error('证据或复核进度已变化，请刷新。')
  if(actor){
    if(!c.members.includes(actor)||c.status!=='已确认'||c.log.some(l=>l.status==='申诉中')||
      !reasons.slice(3).includes(reason))throw Error('仅限当事人对已确认的记录申诉一次。')
    c.status='申诉中'
  }else{
    if(!['待复核','申诉中'].includes(c.status)||!['已确认','已排除'].includes(decision)||
      !(decision==='已确认'?reason===reasons[0]:reasons.slice(1,3).includes(reason)))throw Error('请核对裁定与理由。')
    c.status=decision
  }
  c.revision++
  c.log.push({status:c.status,reason,at:Date.now()})
}

// Only a participant gets this order's actual task key and personal rating.
export function personalRecords(book,id){
  const pending=new Set(book.cases.filter(c=>c.status!=='已排除').flatMap(c=>c.tasks))
  return book.rows.filter(r=>belongs(r,id)).reverse().map(r=>({
    task:r.task,at:r.at,role:r.requester===id?'委托':'接单',ok:r.ok,held:pending.has(r.task),
    stars:id===r.requester?r.received:r.given,gave:id===r.requester?r.given:r.received
  }))
}
