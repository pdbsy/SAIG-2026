export function wallet(id,orders,journal){
  const holds=orders.filter(o=>o.requester===id&&o.hold).map(o=>({task:o.task,rev:o.rev,...o.hold,phase:o.phase}))
  const frozen=holds.reduce((n,h)=>n+h.fee,0)
  const reserved=holds.reduce((n,h)=>n+h.total,0)
  const balance=orders[0].balances[id]
  const rows=journal.filter(r=>r.id===id)
  const spent=rows.reduce((n,r)=>n-Math.min(0,r.delta),0)
  return {balance,available:balance-frozen,frozen,reserved,spent,holds,rows:rows.slice().reverse()}
}
export function authorize(o,person,orders,journal,approval){
  const {meal,fee,place}=o.draft
  const total=meal+fee
  if(approval?.freeze!==fee||approval?.budget!==total||approval?.location!==place||
    approval?.pickup!==o.draft.pickup||Object.keys(approval).length!==4)
    throw Error('请本人逐单确认费用冻结、预算和交接位置。')
  const account=wallet(person.id,orders,journal)
  if(total>person.limits.single)throw Error('超过单笔上限，请调整费用或本人限额。')
  if(total+account.reserved>account.balance)throw Error('积分余额不足，另有订单占用预算。')
  if(total+account.reserved+account.spent>person.limits.daily)throw Error('超过当日限额，已计入未结订单。')
  o.hold={fee,total}
}
export function settle(o,reason,pay,record){
  if(!o.hold)throw Error('该笔担保已解除。')
  const {total,fee}=o.hold
  const payer=o.requester,recipient=o.candidate
  if(pay){
    if(!recipient||o.confirmed.length!==2||o.balances[payer]<total)throw Error('授权或余额不足。')
    o.balances[payer]-=total
    o.balances[recipient]+=total
  }
  o.hold=null
  record(o,'server','owner:'+payer,pay?'transfer':'refund',{payer,recipient,points:pay?total:0,fee,reason})
}
export function post(journal,o,start){
  for(const event of o.events.slice(start)){
    const {type,data,at,rev,task}=event
    if(!['freeze','refund','transfer'].includes(type))continue
    const row={task,rev,at,type,reason:data.reason}
    journal.push({...row,id:o.requester,delta:-(data.points||0),locked:type==='freeze'?data.fee:-data.fee})
    if(type==='transfer')journal.push({...row,id:o.candidate,delta:data.points,locked:0})
  }
}
