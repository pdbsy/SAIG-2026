// A2A 0.3 JSON-RPC. The structured part is also the persisted order event.
function message(event,role){
  return {kind:'message',role,messageId:event.id,contextId:event.task,
    parts:[{kind:'data',data:event}]}
}
export function inviteRequest(event,id=event.id){
  return {jsonrpc:'2.0',id,method:'message/send',params:{message:message(event,'user')}}
}
export function agentResponse(event,id=event.data.replyTo){
  return {jsonrpc:'2.0',id,result:message(event,'agent')}
}
