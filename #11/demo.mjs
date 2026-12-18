import { randomUUID } from 'node:crypto'
import {initialBio,interpret,planProfile} from './personal.mjs'
import { mergeAddresses } from './public/addresses.js'
import {createAgent, invitation, rejection, packet, contactAgent, queryAgent, rpcError} from './a2a.mjs'
import {rankMatches,dispatchPlan} from './schedules.mjs'
import { places, number, ownSchedule, profile, validateSchedules, validTime, mins, hhmm, canReply, offerKey, connectedOffers, alongTrip } from './public/campus.js'

const names = ['小禾','阿杰','小满','文竹','安安','东东','小雨','海星','言言','小棠','林森','飞鱼','嘉木','小蓝','果果','星野','阿南','七七','云朵','小夏']
const profilesByAccount=names.map((name,i)=>{
  const id=String.fromCharCode(65+i)
  return {id,name,...profile(id),online:true,
    trait:['严谨','活泼','温柔','细心','开朗','慢热','随和','热心'][i%8],
    preferences:[['饭类'],['饭类'],['面食','点心']][i]??[['饭类','面食','点心','其他'][i%4]],
    bio:initialBio(id),rules:{blockedCanteens:id==='A'?['一食堂']:[],onlyPreferred:false,custom:[]},
    credit:[91,92,89][i]??80+i}
})
const stamp = t => '2026-12-18T'+t+':00+08:00'
const isObject = o => !!o && typeof o==='object' && !Array.isArray(o)

function check(ok, message='当前角色或订单进度不允许这项操作。') {
  if(!ok) throw Error(message)
}
function validate(fields,time) {
  const {item,place,pickup,deadline,meal,fee} = fields
  check([item,place,pickup].every(v=>typeof v==='string' && v.trim() && v.length<=40),'请补全餐品、食堂和交付地点。')
  check(validTime(deadline)&&mins(deadline)>=mins(time)+10,'截止时间须比当前模拟时间晚至少 10 分钟。')
  check([meal,fee].every(n=>Number.isSafeInteger(n) && n>=0) && meal+fee<=50,'餐费和跑腿费须为非负整数，合计不超过 50 积分。')
  return {item:item.trim(),pickup:pickup.trim(),place:place.trim(),deadline,meal,fee}
}
function fresh(time="11:30",tables={},addresses={}) {
  return {time,tables,addresses,declined:[],task:'T11-'+randomUUID().slice(0,8),rev:0,phase:'compose',requester:null,text:'',source:null,draft:null,
    candidate:null,terms:null,confirmed:[],invited:[],matches:[],ratings:{},balances:Object.fromEntries(profilesByAccount.map(p=>[p.id,100])),events:[]}
}
function record(s,from,to,type,data,id=randomUUID()) {
  s.events.push(packet(s,from,to,type,data,id))
}
function unmatched(s,reason){
  s.phase='unmatched'
  record(s,'server','agent:'+s.requester,'unmatched',{reason})
}

const originalInvite=(o,id)=>o.events.find(e=>e.rev===o.rev&&e.type==='invite'&&e.to==='agent:'+id)
async function broadcast(s,model,people,agents,owner,data) {
  s.draft=validate(data,s.time)
  check(s.balances[s.requester]>=s.draft.meal+s.draft.fee,'积分余额不足，请调整金额。')
  const map=Object.keys(s.addresses).length?{...places,...s.addresses}:places
  s.rev++
  const contacts=people.filter(p=>p.online&&p.id!==s.requester)
  const excluded={dorm:0,course:0,late:0,canteen:0,food:0,leave:0,policy:0}
  const exchanges=contacts.map(p=>{
    const invite=invitation(s,p.id)
    const answer=contactAgent(s,agents.get(p.id),invite,map)
    if(answer.type==='reject')excluded[answer.data.code]++
    return {p,invite,answer}
  })
  const forwarded=exchanges.filter(e=>e.answer.type==='eligible')
  s.matches=forwarded.map(e=>e.answer.data.match).sort(rankMatches)
  s.invited=s.matches.map(m=>m.id)
  s.declined=[]
  owner({requirements:s.draft,agents:contacts.map(p=>p.id),recipients:s.invited,excluded,time:s.time,intentOnly:true})
  for(const {invite,answer} of exchanges)s.events.push(invite,answer)
  if(!forwarded.length){
    unmatched(s,'所有收件豚豚均已拒绝，没有打扰任何主人。请调整需求再试。')
    return
  }
  const prompts=await Promise.all(forwarded.map(async({p,invite})=>{
    const text=await model.dialogue('invite',{trait:p.trait,item:s.draft.item})
    return packet(s,invite.to,'owner:'+p.id,'ask_owner',{replyTo:invite.id,text})
  }))
  s.events.push(...prompts)
  s.phase='invited'
}

async function transition(s,model,people,agents,actor,{type,data,id},trip) {
  const a = actor===s.requester
  const helper = actor===s.candidate
  const owner = (payload={})=>record(s,'owner:'+actor,'server',type==='invite'?'match':type,payload,id)
  switch(type) {
    case 'campus': {
      check((s.phase==='compose'&&(!s.requester||a))||(a&&s.phase==='draft'),'推送后地址、课表和发单时间已锁定，请先撤回订单。')
      check('time' in data||'tables' in data||'addresses' in data,'请提供模拟时间、课表或地址。')
      if('time' in data) {
        check(validTime(data.time),'请使用 24 小时制时间。')
        s.time=data.time
      }
      if('addresses' in data) s.addresses=data.addresses===null?{}:mergeAddresses(s.addresses,data.addresses)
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
      s.text=data.text.trim()
      s.source=data.source??'mock'
      check(s.source==='mock'||(s.source==='cloud' && model.mode==='cloud'),'当前服务未启用云端解析，请使用模拟解析。')
      s.draft=await model.parse(s.text,s.source,s.time)
      s.phase='draft'
      owner({text:s.text,source:s.source})
      record(s,'agent:'+actor,'owner:'+actor,'draft',s.draft)
      break
    }
    case 'match':
    case 'invite':
      check(a && s.phase==='draft')
      await broadcast(s,model,people,agents,owner,data)
      break
    case 'reply': {
      check(canReply(s,actor) &&
        typeof data.accept==='boolean','邀请已结束或此账号未收到邀请。')
      owner({accept:data.accept,...(data.group?{group:data.group}:{}),...(data.combine?{combine:data.combine}:{})})
      if (!data.accept) {
        s.declined.push(actor)
        s.events.push(rejection(s,originalInvite(s,actor),'owner','owner','主人已婉拒'))
        if(s.declined.length===s.invited.length) unmatched(s,'收到邀请的同学都婉拒了，请调整需求后重新推送。')
        break
      }
      s.candidate=actor
      s.group=data.group?.map(row=>row.task)??[s.task]
      s.along=!!trip
      const {deadline,meal,fee}=s.draft
      const trait=people.find(p=>p.id===actor).trait
      const text=await model.dialogue('propose',{trait,item:s.draft.item})
      const eta=trip?trip.arrivals.get(s.task):s.matches.find(m=>m.id===actor).eta
      s.terms={...s.draft,deadline:stamp(deadline),eta:stamp(eta),meet_at:stamp(trip?eta:hhmm(mins(deadline)-5)),total:meal+fee}
      s.phase='confirm'
      record(s,'agent:'+actor,'agent:'+s.requester,'propose',{...s.terms,text})
      break
    }
    case 'edit':
      check(a && ['invited','unmatched','confirm','agreed'].includes(s.phase))
      owner()
      s.rev++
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
      const {total}=s.terms
      check(s.balances[s.requester]>=total && s.confirmed.length===2)
      owner()
      s.balances[s.requester]-=total
      s.balances[s.candidate]+=total
      record(s,'server','owner:'+s.candidate,'transfer',{payer:s.requester,recipient:s.candidate,points:total})
      s.phase='review'
      break
    }
    case 'rate': {
      check(s.phase==='review' && (a || helper) && !s.ratings[actor])
      const {stars,comment=''}=data
      check(Number.isInteger(stars) && stars>=1 && stars<=5 && typeof comment==='string' && comment.length<=80,'请选择 1–5 星，留言不超过 80 字。')
      s.ratings[actor]={target:a?s.candidate:s.requester,stars,comment:comment.trim()}
      owner(s.ratings[actor])
      if (Object.keys(s.ratings).length===2) s.phase='done'
      break
    }
    default: throw Error('未知操作。')
  }
}

// Each order has its own permissions and version. The wallet and calendar belong to the session.
export function createDemo(model) {
  let orders=[fresh()],version=0,busy=false
  const history=[]
  const people=structuredClone(profilesByAccount)
  const agents=new Map(people.map(p=>[p.id,createAgent(p)]))
  const previews=new Map()
  const actors=Object.fromEntries(people.map(p=>[p.id,randomUUID()]))
  const seen=new Map()
  const read=(order=orders[0])=>({order,orders,history,version,actors,people,mode:model.mode})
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
    orders=orders.map(o=>{
      const answer=rejections.get(o.task+'@'+o.rev)
      if(!answer)return o
      const next={...o,invited:o.invited.filter(id=>id!==actor),matches:o.matches.filter(m=>m.id!==actor),events:[...o.events,answer]}
      if(next.invited.length===next.declined.length)unmatched(next,'没有其他待答复的主人，请调整需求再试。')
      return next
    })
    person.rules=rules
    person.bio=bio
    person.preferences=preferences
    previews.delete(actor)
  }
  async function send(token,cmd) {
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
    if(cmd.type==='audience'){
      check(order.requester===actor&&order.phase==='draft')
      const fields=validate(cmd.data,order.time)
      const {matches}=dispatchPlan(fields,people,actor,order.time,order.tables,{...places,...order.addresses})
      return {preview:{count:matches.length,earliest:matches.map(m=>m.eta).sort()[0]??null}}
    }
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
        const {text,source='mock'}=data
        check(Object.keys(data).every(k=>['text','source'].includes(k))&&typeof text==='string'&&text.trim()&&text.length<=240,'请用 240 字以内描述本人的修改。')
        check(source==='mock'||(source==='cloud'&&model.mode==='cloud'&&model.profile),'请使用本地识别。')
        const phrase=source==='cloud'?await model.profile(text,order.time):text
        changes=interpret(phrase,people,map)
      }
      check(orders.includes(order)&&current===person.rules,'资料或订单已更新，请重新预览。')
      const plan=planProfile(person,changes)
      const pending=[...checkPending(person,plan.rules,map,plan.preferences).keys()]
      const id=randomUUID()
      previews.set(actor,{id,plan,pending,task:order.task,rev:order.rev})
      return {preview:{id,updates:plan.updates,affected:pending.length,source:data.source??'mock'}}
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
        !['picked','delivered','review','done'].includes(order.phase),'已取餐或已结算，不能重置。')
      return retire(order)
    }
    if(cmd.type==='next'){
      check(order.phase==='done','请先完成本单互评。')
      return retire(order)
    }
    if(cmd.type==='cancel'){
      check(actor===order.requester&&['compose','draft','invited','confirm','agreed','unmatched'].includes(order.phase))
      return retire(order)
    }
    if(cmd.type==='start'){
      check(order.requester&&!orders.some(o=>o.requester===actor&&o.phase!=='done'),'已有自己的互助单，请先处理。')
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
      for(const target of targets){
        const draft=structuredClone(target)
        await transition(draft,model,people,agents,actor,cmd,trip)
        drafts.set(target.task,draft)
      }
      const current=drafts.get(order.task)
      orders=orders.map(o=>drafts.get(o.task)??(cmd.type==='receive'?{...o,balances:current.balances}:o))
      if(current.phase==='done'){
        const {task,requester,candidate,terms,ratings,events,group}=current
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
      validate(order.draft,order.time)
      return queryAgent(request,order,person)
    }catch{return rpcError(id,-32602,'请先补全有效的任务卡。')}
  }
  return {read,send,openAccount,screen}
}
