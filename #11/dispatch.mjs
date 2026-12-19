import {packet,invitation,contactAgent,rejection} from './a2a.mjs'
import {places,routeFor,mins,hhmm,canReply} from './public/campus.js'
import {dispatchPlan,assessInvitation,explainMatch} from './schedules.mjs'
import {blocked,autoReason} from './guard.mjs'
import {settle} from './ledger.mjs'
import {voice} from './voices.mjs'

export const record=(o,from,to,type,data,id)=>o.events.push(packet(o,from,to,type,data,id))
export const originalInvite=(o,id)=>o.events.find(e=>e.rev===o.rev&&e.type==='invite'&&e.to==='agent:'+id)
export const roundMs=120000
const stamp=t=>'2026-12-18T'+t+':00+08:00'
export function propose(o,id,trip,automatic=false){
  const {deadline,meal,fee}=o.draft
  o.candidate=id
  o.auto=automatic
  o.group??=[o.task]
  o.along=!!trip
  if(automatic)record(o,'agent:'+id,'agent:'+o.requester,'auto',{accept:true})
  const eta=trip?trip.arrivals.get(o.task):o.matches.find(m=>m.id===id).eta
  o.terms={...o.draft,deadline:stamp(deadline),eta:stamp(eta),meet_at:stamp(trip?eta:hhmm(mins(deadline)-5)),total:meal+fee}
  // A receiving agent can verify a proposal but cannot grant owner consent.
  if(o.terms.total!==o.hold.total||o.terms.fee!==o.hold.fee||o.terms.meet_at>o.terms.deadline||
    o.terms.eta>o.terms.meet_at)throw Error('提议与已授权预算或时间不符。')
  o.phase='confirm'
  const text=voice(o.voices[id],'propose')
  const proposal=packet(o,'agent:'+id,'agent:'+o.requester,'propose',{...o.terms,text})
  o.events.push(proposal)
  record(o,proposal.to,proposal.from,'terms_checked',{replyTo:proposal.id,text:voice(o.voices[o.requester],'terms_checked'),requiresOwners:true})
}
export function exhaust(o,reason,cause='unmatched'){
  o.phase='unmatched'
  record(o,'server','agent:'+o.requester,'unmatched',{reason,cause})
  settle(o,reason,false,record)
}
export const audit=(p,o,reason)=>{
  p.policy.audit.unshift({task:o?.task,at:Date.now(),reason})
  p.policy.audit.length=Math.min(40,p.policy.audit.length)
}
export function planner(people,agents,getOrders,now){
  const who=id=>people.find(p=>p.id===id)
  function rank(o){
    const eligible=people.filter(p=>!blocked(p,who(o.requester))&&!o.asked?.includes(p.id))
    return dispatchPlan(o.draft,eligible,o.requester,o.time,o.tables,{...places,...o.addresses})
  }
  function consider(o,p,m){
    const rule=p.policy.auto
    if(!rule.enabled)return false
    const {gender}=routeFor(o.draft,o.requester,{...places,...o.addresses})
    const reason=autoReason(rule,o,m,getOrders(),!!gender)
    audit(p,o,reason?reason+'，交还本人':'符合已授权的时段、费用、路程与隐私条件，豚豚已代接')
    if(reason)return false
    propose(o,p.id,null,true)
    return true
  }
  function expand(o,at=now()){
    if(o.phase!=='invited'||o.invited.some(id=>canReply(o,id)))return
    const {matches}=rank(o)
    if(!matches.length||at>=o.expires){
      if(at>=o.expires)exhaust(o,'无人接单超时，自动解冻','expired')
      else exhaust(o,'已无合适人选，自动解冻')
      return
    }
    o.round++
    o.roundEnd=Math.min(o.expires,at+roundMs)
    o.invited=[]
    o.matches=[]
    o.declined=[]
    const round={number:o.round,ids:[],reasons:[],at,ends:o.roundEnd}
    o.rounds.push(round)
    for(const m of matches.slice(0,3)){
      const p=who(m.id)
      const invite=invitation(o,p.id)
      const answer=contactAgent(o,agents.get(p.id),invite,{...places,...o.addresses})
      o.events.push(invite,answer)
      o.asked.push(p.id)
      round.ids.push(p.id)
      round.reasons.push(answer.type==='reject'?'未通过接单方筛选':explainMatch(m)+' · 预计 '+m.eta)
      if(answer.type==='reject')continue
      o.voices[p.id]=p.trait
      o.invited.push(p.id)
      o.matches.push(m)
      if(consider(o,p,m))break
      record(o,invite.to,'owner:'+p.id,'ask_owner',{replyTo:invite.id,text:voice(p.trait,'invite')})
    }
    expand(o,at)
  }
  function publish(o,owner,approval){
    o.rev++
    o.round=0
    o.asked=[]
    o.rounds=[]
    o.invited=[]
    o.voices={[o.requester]:who(o.requester).trait}
    o.expires=now()+4*roundMs
    const plan=rank(o)
    owner({requirements:o.draft,approval,excluded:plan.excluded,pool:plan.matches.length,time:o.time,
      text:voice(o.voices[o.requester],'match')})
    record(o,'server','owner:'+o.requester,'freeze',{fee:o.draft.fee,reason:'本人授权，冻结跑腿费'})
    o.phase='invited'
    expand(o)
  }
  function timeout(o,final=false){
    if(final)return exhaust(o,'无人接单超时，自动解冻','expired')
    for(const id of o.invited.filter(id=>canReply(o,id))){
      o.declined.push(id)
      o.events.push(rejection(o,originalInvite(o,id),'agent','timeout','本轮已超时'))
    }
    // A simulated skip consumes the rest of the current window too.
    const at=Math.min(now(),o.roundEnd)
    o.expires-=o.roundEnd-at
    expand(o,at)
  }
  function reconsider(o,p){
    if(!canReply(o,p.id))return
    const map={...places,...o.addresses}
    const {match}=assessInvitation(o.draft,p,o.requester,o.time,o.tables,map)
    if(!match||blocked(p,who(o.requester)))return
    o.matches=o.matches.map(m=>m.id===p.id?match:m)
    consider(o,p,match)
  }
  return {publish,expand,rank,timeout,reconsider}
}
