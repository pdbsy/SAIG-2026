import { randomUUID,createHash } from 'node:crypto'
import {initialBio,interpret,planProfile} from './personal.mjs'
import { mergeAddresses } from './public/addresses.js'
import {createAgent, rejection, contactAgent, queryAgent, rpcError} from './a2a.mjs'
import {planner,record,originalInvite,propose,audit,exhaust} from './dispatch.mjs'
import {authorize,settle,post,wallet} from './ledger.mjs'
import {blocked,safeText,comments,guardReply,challenges,defaults,configure,outbound} from './guard.mjs'
import {personalRecords,metrics,addRecord,createBook,evidence,reviewCase,belongs} from './trust.mjs'
import {diary,diaryOptions,examples,styles,voice} from './voices.mjs'
import { places, routeFor, number, ownSchedule, profile, validateSchedules, validTime, mins, hhmm, canReply, offerKey, connectedOffers, alongTrip } from './public/campus.js'

const names = ['小禾','阿杰','小满','文竹','安安','东东','小雨','海星','言言','小棠','林森','飞鱼','嘉木','小蓝','果果','星野','阿南','七七','云朵','小夏']
const profilesByAccount=names.map((name,i)=>{
  const id=String.fromCharCode(65+i)
  return {id,name,...profile(id),online:true,
    trait:styles[i%3],policy:defaults(),limits:{single:50,daily:100},
    preferences:[['饭类'],['饭类'],['面食','点心']][i]??[['饭类','面食','点心','其他'][i%4]],
    bio:initialBio(id),rules:{blockedCanteens:id==='A'?['一食堂']:[],onlyPreferred:false,custom:[]},
    credit:[91,92,89][i]??80+i}
})

const isObject = o => !!o && typeof o==='object' && !Array.isArray(o)

function check(ok, message='当前角色或订单进度不允许这项操作。') {
  if(!ok) throw Error(message)
}
function validate(fields,time) {
  const {item,place,pickup,deadline,meal,fee} = fields
  check([item,place,pickup].every(v=>typeof v==='string' && v.trim() && v.length<=40),'请补全餐品、食堂和交付地点。')
  check(validTime(deadline)&&mins(deadline)>=mins(time)+10,'截止时间须比当前模拟时间晚至少 10 分钟。')
  check([meal,fee].every(n=>Number.isSafeInteger(n) && n>=0) && meal+fee<=100,'餐费和跑腿费须为非负整数，合计不超过 100 积分。')
  return {item:item.trim(),pickup:pickup.trim(),place:place.trim(),deadline,meal,fee}
}
function fresh(time="11:30",tables={},addresses={}) {
  return {time,tables,addresses,declined:[],task:'T11-'+randomUUID().slice(0,8),rev:0,phase:'compose',requester:null,text:'',source:null,draft:null,
    candidate:null,terms:null,confirmed:[],invited:[],matches:[],ratings:{},balances:Object.fromEntries(profilesByAccount.map(p=>[p.id,100])),events:[]}
}
async function transition(s,model,people,actor,{type,data,id},trip,ctx) {
  const me=people.find(p=>p.id===actor)
  const {orders,journal,plan,now}=ctx
  const a = actor===s.requester
  const helper = actor===s.candidate
  // Public event ids are server-generated. The receipt id stays with its payer for replay.
  const owner = (payload={})=>record(s,'owner:'+actor,'server',type==='invite'?'match':type,payload,type==='receive'?id:undefined)
  switch(type) {
    case 'campus': {
      check((s.phase==='compose'&&(!s.requester||a))||(a&&s.phase==='draft'),'推送后地址、课表和发单时间已锁定，请先撤回订单。')
      check('time' in data||'tables' in data||'addresses' in data,'请提供模拟时间、课表或地址。')
      if('time' in data) {
        check(validTime(data.time),'请使用 24 小时制时间。')
        s.time=data.time
      }
      if('addresses' in data){
        s.addresses=data.addresses===null?{}:mergeAddresses(s.addresses,data.addresses)
        for(const address of Object.values(s.addresses)){
          safeText(address.name)
          check(!/\d{3}/.test(address.name.normalize('NFKC').replace(/\D/g,'')),'请使用虚拟公共建筑名称，不要填写房间号码。')
        }
      }
      const map={...places,...s.addresses}
      if('tables' in data) {
        if(data.tables===null)delete s.tables[number(actor)]
        else Object.assign(s.tables,ownSchedule(data.tables,actor,map))
      }
      if(data.addresses===null && Object.keys(s.tables).length) {
        try {validateSchedules(s.tables,map)} catch {throw Error('课表正在使用导入的教学楼，请先更新或恢复课表。')}
      }
      s.rev++
      owner('addresses' in data?{time:s.time,addresses:data.addresses?.length??0}:
        {time:s.time,updated:data.tables===null?'reset':Object.keys(data.tables??{})})
      break
    }
    case 'parse': {
      check((s.phase==='compose' && (!s.requester||a)) || (a && s.phase==='draft'))
      s.requester=actor
      check(typeof data.text==='string' && data.text.trim() && data.text.length<=240,'请用 240 字以内描述虚拟求助。')
      safeText(data.text)
      s.text=data.text.trim()
      s.source=data.source??model.mode
      check(s.source===model.mode,'任务卡解析使用当前云端比赛模型，请重新提交。')
      s.draft=await model.parse(s.text,s.time)
      s.phase='draft'
      owner({source:s.source})
      record(s,'agent:'+actor,'owner:'+actor,'draft',s.draft)
      break
    }
    case 'match':
    case 'invite':
      check(a && s.phase==='draft')
      s.draft=validate(data,s.time)
      outbound(s.draft)
      check(!routeFor(s.draft,actor,{...places,...s.addresses}).gender||me.policy.dorm,'你已禁止披露楼栋，请选择公共地点。')
      authorize(s,me,orders,journal,data.approval)
      check(me.policy.posts.filter(t=>now()-t<60000).length<6,'发单过于频繁，每分钟最多发布 6 次。')
      plan.publish(s,owner,data.approval)
      me.policy.posts=[...me.policy.posts.slice(-5),now()]
      break
    case 'reply': {
      check(canReply(s,actor) &&
        typeof data.accept==='boolean','邀请已结束或此账号未收到邀请。')
      owner({accept:data.accept})
      if (!data.accept) {
        s.declined.push(actor)
        s.events.push(rejection(s,originalInvite(s,actor),'owner','owner','主人已婉拒'))
        plan.expand(s)
        break
      }
      s.group=data.group?.map(row=>row.task)??[s.task]
      propose(s,actor,trip)
      break
    }
    case 'timeout':
      check(a&&s.phase==='invited'&&data.round===s.round&&typeof data.final==='boolean')
      plan.timeout(s,data.final)
      break
    case 'cancel': // 委托人的取消由 retire 处理。接单主人取消时保留委托方的任务卡。
    case 'withdraw':
      check(helper,'只有本单的接单主人可以取消接单。')
      check(['confirm','agreed'].includes(s.phase),'仅可在取餐前取消接单。已取餐请从订单发起争议。')
      record(s,'owner:'+actor,'server','withdraw',{})
      exhaust(s,'接单人退出交接，自动解冻','withdrawn')
      s.candidate=null
      s.terms=null
      s.group=null
      s.along=false
      s.auto=false
      s.confirmed=[]
      break
    case 'dispute':
      check((a||helper)&&['picked','delivered'].includes(s.phase)&&['未收到餐品','交接异常','餐品不符'].includes(data.reason))
      s.dispute={reason:data.reason,by:actor,previous:s.phase}
      owner({reason:data.reason})
      s.phase='dispute'
      break
    case 'edit':
      check(a && ['invited','unmatched','confirm','agreed'].includes(s.phase))
      if(s.hold)settle(s,'撤回修改，解除原担保',false,record)
      owner()
      s.rev++
      s.auto=false
      s.rounds=[]
      s.asked=[]
      s.round=0
      s.phase='draft'
      s.confirmed=[]
      s.terms=null
      s.group=null
      s.along=false
      s.candidate=null
      s.declined=[]
      s.invited=[]
      s.matches=[]
      break
    case 'confirm': {
      check(s.phase==='confirm' && (a || helper) && !s.confirmed.includes(actor))
      const amount=a?'pay':'receive'
      check(data.meet===true && data[amount]===s.terms.total && Object.keys(data).length===2,'请本人核对本版费用，并明确同意见面。')
      owner({[amount]:s.terms.total,meet:true})
      s.confirmed.push(actor)
      if (s.confirmed.length===2) s.phase='agreed'
      break
    }
    case 'pickup':
      check(helper&&s.phase==='agreed'&&s.confirmed.length===2,'双方确认后，只有接单人能确认取餐。')
      owner({pickup:s.terms.pickup,item:s.terms.item})
      s.phase='picked'
      break
    case 'deliver':
      check(helper && s.phase==='picked','请接单人先确认取餐，再报告送达。')
      owner()
      s.phase='delivered'
      break
    case 'receive': {
      check(a && s.phase==='delivered')
      owner()
      settle(s,'本人确认收货，解冻并结算餐费与跑腿费',true,record)
      s.phase='review'
      break
    }
    case 'rate': {
      check(s.phase==='review' && (a || helper) && !s.ratings[actor])
      const {stars,comment=''}=data
      check(Number.isInteger(stars) && stars>=1 && stars<=5 && typeof comment==='string' && comment.length<=80,'请选择 1–5 星，留言不超过 80 字。')
      check(comments.includes(comment.trim()),'请从安全评价短语中选择，禁止夹带个人信息。')
      s.ratings[actor]={target:a?s.candidate:s.requester,stars,comment:comment.trim()}
      owner(s.ratings[actor])
      if (Object.keys(s.ratings).length===2) s.phase='done'
      break
    }
    default: throw Error('未知操作。')
  }
}

// Each order has its own permissions and version. The wallet and calendar belong to the session.
export function createDemo(model,{now=Date.now}={}) {
  let orders=[fresh()],version=0,busy=false
  const history=[]
  const people=structuredClone(profilesByAccount)
  const agents=new Map(people.map(p=>[p.id,createAgent(p)]))
  const journal=[],archive=[],withdrawnDiaries=[],book=createBook(now())
  const plan=planner(people,agents,()=>orders,now)
  const who=id=>people.find(p=>p.id===id)
  function rescore(){for(const p of people)p.credit=metrics(book,p.id).points}
  rescore()
  function commit(next,prev){
    post(journal,next,prev.events.length)
    orders=orders.map(o=>o.task===next.task?next:o)
  }
  function tick(){
    if(busy)return
    for(const o of orders){
      if(o.phase!=='invited'||now()<o.roundEnd)continue
      const next=structuredClone(o)
      while(next.phase==='invited'&&now()>=next.roundEnd)plan.timeout(next,now()>=next.expires)
      commit(next,o)
      version++
    }
  }
  // Pending investigations and operator IDs never enter a user's view. A
  // notice is private to one participant even when several share an outcome.
  const noticeIds=new Map()
  function noticesFor(id,records){
    const ownTasks=new Set(records.map(r=>r.task))
    return book.cases.filter(c=>c.members.includes(id)&&c.status!=='待复核'&&
      c.log.some(entry=>entry.status==='已确认')).map(c=>{
      const key=id+':'+c.id
      if(!noticeIds.has(key))noticeIds.set(key,randomUUID())
      return {id:noticeIds.get(key),status:c.status,at:c.log.at(-1).at,
        tasks:c.tasks.filter(task=>ownTasks.has(task)),
        canAppeal:c.status==='已确认'&&!c.log.some(entry=>entry.status==='申诉中')}
    })
  }
  const composedDiaries=new Map(),pendingDiaries=new Set()
  const diaryId=entry=>createHash('sha256').update(JSON.stringify(entry)).digest('hex')
  const decorateDiary=(id,entry)=>{
    const entryId=diaryId(entry),generated=composedDiaries.get(id+':'+entryId)
    return {...entry,entryId,...(generated?{generated}:{} )}
  }
  function desk(id){
    const p=who(id)
    const {blocked,dorm,auto,audit}=p.policy
    const mine=orders.filter(o=>belongs(o,id))
    const records=personalRecords(book,id)
    const diaries=[...mine,...archive.filter(o=>belongs(o,id))].map(o=>diary(o,id)).filter(Boolean)
    diaries.push(...withdrawnDiaries.filter(row=>row.id===id).map(row=>row.entry))
    return {wallet:wallet(id,orders,journal),limits:p.limits,auto,blocked,dorm,audit,comments,
      trust:metrics(book,id),records,notices:noticesFor(id,records),
      styles,diaries:diaries.map(entry=>decorateDiary(id,entry)),examples:examples.map(entry=>decorateDiary(id,entry)),disputes:[...mine,...archive.filter(o=>belongs(o,id))].filter(o=>o.dispute).map(o=>({task:o.task,...o.dispute}))}
  }
  function reviews(){
    return {cases:book.cases.map(c=>evidence(book,c)),disputes:[...orders,...archive].filter(o=>o.dispute).map(o=>({
      task:o.task,rev:o.rev,reason:o.dispute.reason,previous:o.dispute.previous,total:o.terms.total,fee:o.terms.fee,
      decision:o.dispute.decision,steps:o.events.filter(e=>e.rev===o.rev&&['confirm','pickup','deliver','dispute','resolve'].includes(e.type)).map(e=>e.type)}))}
  }
  function resolve(data){
    check(!busy,'正在处理订单，请稍后复核。')
    if(data.caseId){
      reviewCase(book,data)
      rescore()
    }else{
      const o=orders.find(o=>o.task===data.task)
      check(o&&o.phase==='dispute'&&o.rev===data.rev&&['退款','放款'].includes(data.decision),'争议已处理或订单无效。')
      const next=structuredClone(o)
      next.dispute.decision=data.decision
      record(next,'server','owner:'+o.requester,'resolve',{decision:data.decision})
      settle(next,'模拟人工裁定'+data.decision,data.decision==='放款',record)
      next.phase=data.decision==='放款'?'review':'refunded'
      commit(next,o)
      orders=orders.map(other=>({...other,balances:next.balances}))
      if(next.phase==='refunded'){
        addRecord(book,{task:o.task,requester:o.requester,candidate:o.candidate,at:now(),ok:false,given:0,received:0})
        rescore()
      }
    }
    version++
    return reviews()
  }
  const previews=new Map()
  const actors=Object.fromEntries(people.map(p=>[p.id,randomUUID()]))
  const seen=new Map()
  const read=(order=orders[0])=>({order,orders,history,version,actors,people,mode:model.mode,desk})
  function openAccount(id) {
    check(actors[id],'未知模拟账号。')
    return read()
  }
  function remember(cmd,key,order){
    seen.set(cmd.task+':'+cmd.id,{key,task:order.task})
    version++
    return read(order)
  }
  function retire(order){
    if(order.hold){
      const start=order.events.length
      settle(order,'本人取消或重开，解除担保',false,record)
      record(order,'owner:'+order.requester,'server','cancel',{})
      post(journal,order,start)
      if(order.auto&&order.candidate)audit(who(order.candidate),order,'委托人已取消代接单，无需再取餐')
    }
    if(order.requester&&order.voices)archive.unshift(order)
    orders=orders.filter(o=>o!==order)
    for(const key of seen.keys())if(key.startsWith(order.task+':'))seen.delete(key)
    if(!orders.length)orders=[{...fresh(order.time,order.tables,order.addresses),balances:order.balances}]
    version++
    return read()
  }
  // Re-evaluate unanswered invitations only. A preview never writes an event.
  function checkPending(person,rules,map,preferences=person.preferences){
    const actor=person.id
    const agent=createAgent({...person,rules,preferences})
    const rejections=new Map()
    for(const o of orders){
      if(!canReply(o,actor))continue
      const answer=contactAgent(o,agent,originalInvite(o,actor),map)
      if(answer.type==='reject')rejections.set(o.task+'@'+o.rev,answer)
    }
    return rejections
  }
  function install(person,rules,bio,rejections,preferences=person.preferences){
    const actor=person.id
    person.rules=rules
    person.preferences=preferences
    for(const o of orders){
      const answer=rejections.get(o.task+'@'+o.rev)
      if(!answer)continue
      const next=structuredClone(o)
      next.invited=next.invited.filter(id=>id!==actor)
      next.matches=next.matches.filter(m=>m.id!==actor)
      next.events.push(answer)
      plan.expand(next)
      commit(next,o)
    }
    person.bio=bio
    person.preferences=preferences
    previews.delete(actor)
  }
  async function send(token,cmd) {
    tick()
    const actor=Object.keys(actors).find(id=>actors[id]===token)
    check(actor && isObject(cmd) && isObject(cmd.data),'请使用当前演示的主人身份。')
    check(typeof cmd.id==='string' && /^[\w-]{1,80}$/.test(cmd.id) && !('from' in cmd),'无效消息。')
    const order=orders.find(o=>o.task===cmd.task)
    check(order,'订单已更换，请刷新。')
    const key=JSON.stringify([actor,cmd])
    const previous=seen.get(cmd.task+':'+cmd.id)
    if(previous){
      check(previous.key===key,'消息编号冲突。')
      return read(orders.find(o=>o.task===previous.task))
    }
    check(cmd.rev===order.rev,'条款已更新，请刷新并重新确认。')
    check(!busy,'上一项操作尚未完成，请稍后重试。')
    const me=who(actor)
    const data=cmd.data
    if(cmd.type==='audience'){
      check(order.requester===actor&&order.phase==='draft')
      const draft=validate(data,order.time)
      outbound(draft)
      const {matches}=plan.rank({...order,draft,asked:[]})
      return {preview:{count:matches.length,earliest:matches.map(m=>m.eta).sort()[0]??null}}
    }
    if(cmd.type==='probe'){
      const peer=who(data.peer)
      check(peer&&peer!==me)
      const hits=me.policy.hits.filter(h=>h.peer===data.peer&&now()-h.at<60000)
      const result=blocked(me,peer)?'已拉黑，不再接收':hits.length>=3?'触发限频，每人每分钟 3 次':guardReply(data.text)
      me.policy.hits=[...me.policy.hits.filter(h=>now()-h.at<60000).slice(-59),{peer:data.peer,at:now()}]
      return {preview:{result}}
    }
    if(cmd.type==='diary_generate'){
      check(Object.keys(data).length===1&&typeof data.entryId==='string'&&/^[a-f0-9]{64}$/.test(data.entryId),'请选择本人事件记录或预置虚构样例。')
      const find=()=>{const mine=desk(actor);return [...mine.diaries,...mine.examples].find(entry=>entry.entryId===data.entryId)}
      const entry=find()
      check(entry,'该事件记录已更新或不属于本人，请刷新后重试。')
      if(entry.generated)return {preview:{entryId:entry.entryId,generated:entry.generated}}
      check(model.mode==='cloud'&&typeof model.composeDiary==='function','日记需要比赛模型，请配置授权后重试。')
      const name=actor+':'+entry.entryId
      check(!pendingDiaries.has(name),'正在编排本篇日记，请稍等。')
      pendingDiaries.add(name)
      try{
        const options=diaryOptions(entry.entries)
        const generated=await model.composeDiary({style:entry.style,role:entry.role,options})
        check(generated?.source==='cloud'&&generated.entries?.length===options.length&&generated.entries.every((text,i)=>options[i].includes(text)),'比赛模型未返回合规日记。')
        check(find(),'事件记录已更新，请核对后重新生成。')
        composedDiaries.set(name,generated)
        // Bound the presentation cache; no order, balance, authorization or history is changed.
        if(composedDiaries.size>200)composedDiaries.delete(composedDiaries.keys().next().value)
        return {preview:{entryId:entry.entryId,generated}}
      }finally{pendingDiaries.delete(name)}
    }
    if(cmd.type==='rounds'){
      check(Object.keys(data).every(k=>k==='texts'),'试派只支持虚构求助文本。')
      return {preview:await (await import('./rounds.mjs')).replay(data.texts,model)}
    }
    if(cmd.type==='trial')return {preview:{checks:challenges.map(t=>guardReply(t))}}
    if(cmd.type==='auto'){
      configure(me,data)
      audit(me,null,data.enabled?'本人已开启或调整自主接单':'本人已关闭自主接单')
      if(data.enabled)for(const o of orders)plan.reconsider(o,me)
    }else if(cmd.type==='privacy'){
      check(Object.keys(data).length===2&&typeof data.dorm==='boolean'&&Array.isArray(data.blocked)&&data.blocked.length<=19&&
        data.blocked.every(id=>who(id)&&id!==actor))
      me.policy.dorm=data.dorm
      me.policy.blocked=[...new Set(data.blocked)]
      for(const o of orders){
        if(!o.requester||!['invited','confirm','agreed'].includes(o.phase))continue
        const next=structuredClone(o)
        if((o.requester===actor&&!data.dorm&&routeFor(o.draft,actor,{...places,...o.addresses}).gender)||
          (o.candidate&&blocked(who(o.requester),who(o.candidate)))){
          exhaust(next,'隐私许可撤回，终止交接并解冻','revoked')
          next.candidate=null
          next.terms=null
          next.group=null
          next.confirmed=[]
        }else if(o.phase==='invited'){
          for(const id of o.invited){
            if(canReply(o,id)&&blocked(who(o.requester),who(id))){
              next.declined.push(id)
              next.events.push(rejection(next,originalInvite(o,id),'agent','policy','邀请已失效'))
            }
          }
          plan.expand(next)
        }
        commit(next,o)
      }
    }else if(cmd.type==='limits'){
      check(Object.keys(data).length===2&&Number.isInteger(data.single)&&Number.isInteger(data.daily)&&
        data.single>=1&&data.single<=100&&data.daily>=1&&data.daily<=1000,'单笔限额 1–100，每日 1–1000。')
      me.limits={single:data.single,daily:data.daily}
    }else if(cmd.type==='voice'){
      check(styles.includes(data.trait))
      me.trait=data.trait
    }else if(cmd.type==='appeal'){
      const target=book.cases.find(c=>typeof data.noticeId==='string'&&noticeIds.get(actor+':'+c.id)===data.noticeId)
      check(target&&Object.keys(data).length===2,'请从本人的信用结果提交申诉。')
      reviewCase(book,{caseId:target.id,revision:target.revision,reason:data.reason},actor)
      rescore()
    }else if(cmd.type==='resolve')throw Error('普通账号不能裁定。')
    if(['auto','privacy','limits','voice','appeal'].includes(cmd.type))
      return remember(cmd,key,orders.find(o=>o.task===order.task))
    if(cmd.type==='profile_preview'){
      const person=people.find(p=>p.id===actor)
      const map={...places,...order.addresses}
      const current=person.rules
      const data=cmd.data
      let changes
      if(Object.hasOwn(data,'remove')){
        check(Object.keys(data).length===1)
        const rule=current.custom.find(r=>r.label===data.remove)
        check(rule,'这条规则已修改，请刷新。')
        changes=[{...rule,remove:true}]
      }else{
        const {text,source=model.mode}=data
        check(Object.keys(data).every(k=>['text','source'].includes(k))&&typeof text==='string'&&text.trim()&&text.length<=240,'请用 240 字以内描述本人的修改。')
        check(source===model.mode,'个人表达使用当前比赛模型，请重新提交。')
        if(source==='cloud')safeText(text)
        const phrase=source==='cloud'?await model.profile(text,order.time):text
        changes=interpret(phrase,people,map)
      }
      check(orders.includes(order)&&current===person.rules,'资料或订单已更新，请重新预览。')
      const plan=planProfile(person,changes)
      const pending=[...checkPending(person,plan.rules,map,plan.preferences).keys()]
      const id=randomUUID()
      previews.set(actor,{id,plan,pending,task:order.task,rev:order.rev})
      return {preview:{id,updates:plan.updates,affected:pending.length,source:data.remove?'rule':data.source??model.mode}}
    }
    if(cmd.type==='profile_apply'){
      const entry=previews.get(actor)
      check(cmd.data.confirm===true&&Object.keys(cmd.data).length===2&&entry&&entry.id===cmd.data.previewId&&
        entry.task===cmd.task&&entry.rev===cmd.rev,'请本人重新预览并确认修改。')
      const person=people.find(p=>p.id===actor)
      const {rules,bio,preferences}=entry.plan
      const rejected=checkPending(person,rules,{...places,...order.addresses},preferences)
      check([...rejected.keys()].join(',')===entry.pending.join(','),'受影响的邀请已变化，请重新预览。')
      install(person,rules,bio,rejected,preferences)
      return remember(cmd,key,orders.find(o=>o.task===order.task))
    }
    if(cmd.type==='rules'){
      const {blockedCanteens,onlyPreferred}=cmd.data
      const map={...places,...order.addresses}
      const names=new Set(Object.entries(map).filter(([id])=>id.startsWith('F')).map(([,p])=>p.name))
      check(Object.keys(cmd.data).length===2&&Array.isArray(blockedCanteens)&&blockedCanteens.length<=names.size&&
        blockedCanteens.every(n=>names.has(n))&&typeof onlyPreferred==='boolean','请核对本人的接单规则和食堂名称。')
      const person=people.find(p=>p.id===actor)
      const rules={...person.rules,blockedCanteens:[...new Set(blockedCanteens)],onlyPreferred}
      install(person,rules,person.bio,checkPending(person,rules,map))
      return remember(cmd,key,orders.find(o=>o.task===order.task))
    }
    if(cmd.type==='reset'){
      check(orders.length===1&&(!order.requester||actor===order.requester)&&
        !['picked','delivered','review','done','dispute','refunded'].includes(order.phase),'已取餐或已结算，不能重置。')
      return retire(order)
    }
    if(cmd.type==='next'){
      check(belongs(order,actor)&&['done','refunded'].includes(order.phase),'请先完成本单互评。')
      return retire(order)
    }
    if(cmd.type==='cancel'&&actor===order.requester){
      check(['compose','draft','invited','confirm','agreed','unmatched'].includes(order.phase),'取餐后不能直接取消，请从订单发起争议。')
      return retire(order)
    }
    if(cmd.type==='start'){
      check(order.requester&&orders.length<40&&!orders.some(o=>o.requester===actor&&['compose','draft'].includes(o.phase)),'请先处理已有草稿。')
      const next={...fresh(order.time,order.tables,order.addresses),requester:actor,balances:order.balances}
      if(cmd.data.copy){
        check(canReply(order,actor),'仅能从本人收到的有效邀请复制需求。')
        const d=order.draft
        next.draft={...d}
        next.text=`从${d.pickup}带${d.item}，${d.deadline}前送到${d.place}，餐费${d.meal}积分，跑腿费${d.fee}积分。`
        next.source='copy'
        next.phase='draft'
        record(next,'owner:'+actor,'server','copy',{...d},cmd.id)
      }
      orders=[...orders,next]
      return remember(cmd,key,next)
    }
    if(cmd.type==='campus')check(orders.length===1,'有多笔订单时不能修改公共时间、地址和课表。')
    let targets=[order],trip=null
    if(cmd.type==='reply'&&(cmd.data.group!==undefined||cmd.data.combine!==undefined)){
      const group=cmd.data.group
      const along=cmd.data.combine==='along'
      check(along||cmd.data.combine===undefined,'不支持这种合并方式。')
      check(Array.isArray(group)&&group.length>=2&&group.length<=20&&canReply(order,actor),'请重新核对合并邀请。')
      targets=group.map(row=>{
        const o=orders.find(o=>o.task===row?.task)
        check(o&&o.rev===row.rev&&canReply(o,actor)&&(along||offerKey(o)===offerKey(order)),'合并单已变化，请重新核对后答复。')
        return o
      })
      check(targets[0]===order&&new Set(targets).size===targets.length,'请核对合并单号。')
      if(along){
        const map={...places,...order.addresses}
        check(targets.some(o=>offerKey(o)!==offerKey(order))&&connectedOffers(targets,actor,map),'请只合并有顺路关系的不同邀请。')
        if(cmd.data.accept){
          trip=alongTrip(targets,actor,map)
          check(trip,'合送时间不足，请拆开后分别答复。')
        }
      }
    }
    if(['parse','match','invite','campus'].includes(cmd.type))check(order.events.length<1200,'本单记录已满，请取消后重新发单。')
    busy=true
    try {
      // All group members must be available. Publish only after every transition succeeds.
      const drafts=new Map()
      // For group rejections a new round can begin on several orders at once.
      // An automatic reply on one must make its helper busy for the rest.
      const pendingPlan=targets.length===1?plan:planner(people,agents,()=>orders.map(o=>drafts.get(o.task)??o),now)
      for(const target of targets){
        const draft=structuredClone(target)
        await transition(draft,model,people,actor,cmd,trip,{orders,journal,plan:pendingPlan,now})
        drafts.set(target.task,draft)
      }
      for(const o of targets)post(journal,drafts.get(o.task),o.events.length)
      const current=drafts.get(order.task)
      orders=orders.map(o=>drafts.get(o.task)??(cmd.type==='receive'?{...o,balances:current.balances}:o))
      if(cmd.type==='withdraw'||cmd.type==='cancel'){
        // 退出后不再可见原单。仅留本人这一版的脱敏日记，不关联之后的改单。
        const entry=diary(current,actor)
        if(entry)withdrawnDiaries.unshift({id:actor,entry})
        if(order.auto)audit(me,order,'你已取消代接单，委托人的跑腿费已解冻')
      }
      if(current.phase==='done'){
        const {task,requester,candidate,terms,ratings,events,group}=current
        addRecord(book,{task,requester,candidate,at:now(),ok:true,given:ratings[requester].stars,received:ratings[candidate].stars})
        rescore()
        history.unshift({task,requester,candidate,terms,ratings,groupSize:group?.length??1,
          events:events.filter(e=>['confirm','pickup','deliver','receive','transfer','rate'].includes(e.type)&&e.rev===current.rev)})
      }
      return remember(cmd,key,current)
    } finally {busy=false}
  }
  function screen(token,request){
    const id=request?.id
    if(request?.jsonrpc!=='2.0'||!(typeof id==='string'||Number.isSafeInteger(id)))return rpcError(id,-32600,'请求格式无效。')
    if(request.method!=='message/send')return rpcError(id,-32601,'只支持 message/send。')
    const message=request.params?.message
    const to=message?.parts?.[0]?.data?.to
    const person=people.find(p=>'agent:'+p.id===to)
    const order=orders.find(o=>o.task===message?.contextId)
    if(!order?.requester||actors[order.requester]!==token||!person)return rpcError(id,-32602,'无效账号、收件人或任务。')
    try {
      check(!['draft','unmatched'].includes(order.phase)&&!blocked(who(order.requester),person))
      validate(order.draft,order.time)
      return queryAgent(request,order,person)
    }catch{return rpcError(id,-32602,'请先补全有效的任务卡。')}
  }
  return {read,send,openAccount,screen,tick,reviews,resolve}
}
