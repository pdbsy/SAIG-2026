import {randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {number,places} from './public/campus.js'
import {assessInvitation} from './schedules.mjs'
import {inviteRequest,agentResponse} from './public/a2a.js'

export function agentCard(base){
  return {protocolVersion:'0.3.0',name:'豚豚校园互助',version:'1.0.0',
    description:'20 个虚拟账号的带饭邀请筛选。返回 eligible 或 reject，不能代替主人接单。',
    url:base+'/api/demo/a2a',preferredTransport:'JSONRPC',capabilities:{streaming:false,pushNotifications:false},
    defaultInputModes:['application/json'],defaultOutputModes:['application/json'],
    securitySchemes:{owner:{type:'apiKey',in:'header',name:'X-Demo-Owner'}},security:[{owner:[]}],
    skills:[{id:'meal-invite',name:'核验带饭邀请',description:'在同一模拟会话中核验发单人的任务卡，按 to 路由到收件豚豚。',tags:['invite','校园互助']}]}
}

export function packet(order,from,to,type,data,id=randomUUID()){
  return {v:1,id,task:order.task,rev:order.rev,from,to,type,at:new Date().toISOString(),data}
}
export function invitation(order,id){
  return packet(order,'agent:'+order.requester,'agent:'+id,'invite',
    {requirements:order.draft,time:order.time})
}
export function rejection(order,invite,source,code,reason){
  return packet(order,invite.to,invite.from,'reject',{replyTo:invite.id,source,code,reason})
}
export function rpcError(id,code,message){
  return {jsonrpc:'2.0',id:typeof id==='string'||Number.isSafeInteger(id)?id:null,error:{code,message}}
}

// One receiving agent per virtual account. Its local state never travels in
// the invitation. The same receiver is used by the in-process bus and HTTP.
export function createAgent(person){
  function receive(request,order,map){
    const id=request?.id
    if(request?.jsonrpc!=='2.0'||!(typeof id==='string'||Number.isSafeInteger(id)))return rpcError(id,-32600,'请求格式无效。')
    if(request.method!=='message/send')return rpcError(id,-32601,'只支持 message/send。')
    const msg=request.params?.message
    const event=msg?.parts?.[0]?.data
    if(!event||msg.kind!=='message'||msg.role!=='user'||!Array.isArray(msg.parts)||msg.parts.length!==1||
      msg.parts[0].kind!=='data'||typeof msg.messageId!=='string'||!/^[\w-]{1,80}$/.test(msg.messageId)||
      event.id!==msg.messageId||event.v!==1||event.type!=='invite'||event.to!=='agent:'+person.id||
      !person.online||person.id===order.requester||event.from!=='agent:'+order.requester||
      msg.contextId!==order.task||event.task!==order.task||event.rev!==order.rev||
      event.data?.time!==order.time||!isDeepStrictEqual(event.data.requirements,order.draft)){
      return rpcError(id,-32602,'邀请身份、订单版本或内容不匹配。')
    }
    const key=number(person.id)
    const tables={[key]:order.tables[key]}
    const result=assessInvitation(event.data.requirements,person,order.requester,event.data.time,tables,map)
    const answer=result.match?
      packet(order,event.to,event.from,'eligible',{replyTo:event.id,match:result.match}):
      rejection(order,event,'agent',result.code,result.reason)
    return agentResponse(answer,id)
  }
  return {receive}
}

export function contactAgent(order,agent,invite,map){
  const reply=agent.receive(inviteRequest(invite),order,map)
  const answer=reply.result?.parts[0].data
  if(reply.id!==invite.id||answer?.from!==invite.to||answer.to!==invite.from||
    answer.data.replyTo!==invite.id||answer.rev!==order.rev||answer.task!==order.task||
    !['eligible','reject'].includes(answer.type))throw Error('豚豚回执不匹配，请重新发单。')
  return answer
}

// A direct HTTP client may check a draft or replay a receipt. Only the
// authorized match command can broadcast or put anything in an owner inbox.
export function queryAgent(request,order,person){
  const msg=request.params?.message
  if(order.phase==='draft'){
    return createAgent(person).receive(request,order,{...places,...order.addresses})
  }
  const invite=order.events.find(e=>e.type==='invite'&&e.rev===order.rev&&e.id===msg?.messageId)
  if(invite&&isDeepStrictEqual(request,inviteRequest(invite,request.id))){
    const answer=order.events.find(e=>e.data.replyTo===invite.id&&['eligible','reject'].includes(e.type))
    if(answer)return agentResponse(answer,request.id)
  }
  return rpcError(request.id,-32602,'请使用当前版本的原始邀请查询回执。')
}
