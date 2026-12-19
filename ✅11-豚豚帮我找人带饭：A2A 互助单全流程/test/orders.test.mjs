import {approved} from './approval.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createDemo} from '../demo.mjs'
import {createModel} from '../model.mjs'
import {offerKey,overlap,places,alongTrip} from '../public/campus.js'

const meal={item:'一份番茄饭',pickup:'一食堂',place:'3栋南门',meal:12,fee:3,deadline:'12:00'}
function session(){
  const demo=createDemo(createModel())
  const current=task=>demo.read().orders.find(o=>o.task===task)
  const act=async(actor,o,type,data={},id=randomUUID())=>{
    const {task,rev}=current(o.task)??o
    return (await demo.send(demo.read().actors[actor],{task,rev,id,type,data:approved(type,data)})).order
  }
  const fresh=()=>demo.read().order
  const send=async(patch={})=>{
    await act('A',fresh(),'parse',{text:'一份番茄饭'})
    return act('A',fresh(),'match',{...meal,...patch})
  }
  const copy=async(order,patch={})=>{
    const compose=await act('T',order,'start')
    const draft=await act('T',compose,'parse',{text:'帮我带一份饭'})
    return act('T',draft,'match',{...order.draft,...patch})
  }
  const complete=async(o)=>{
    const {requester:p}=o
    await act(p,o,'confirm',{pay:15,meet:true})
    await act('C',o,'confirm',{receive:15,meet:true})
    await act('C',o,'pickup')
    await act('C',o,'deliver')
    await act(p,o,'receive')
    await act('C',o,'rate',{stars:4})
    return act(p,o,'rate',{stars:5})
  }
  return {demo,current,act,send,copy,complete}
}
async function reachHelper(act,o,id){
  while(o.phase==='invited'&&!o.invited.includes(id)){
    for(const peer of o.invited)o=await act(peer,o,'reply',{accept:false})
  }
  assert.ok(o.invited.includes(id))
  return o
}
const group=(...orders)=>({accept:true,group:orders.map(({task,rev})=>({task,rev}))})
const along=(...orders)=>({...group(...orders),combine:'along'})

test('阿南和小禾去不同宿舍，言言一次合接，取餐一站、交付两站，分别约见与收款',async()=>{
  const {act,current,send,demo}=session()
  const a=await send()
  const draft=await act('Q',a,'start',{copy:true})
  const q=await act('Q',draft,'match',{...meal,item:'一份蛋炒饭',place:'1栋南门',fee:4})
  assert.match(overlap(a,q,'I',places),/同一食堂取餐，送餐同路 61 米/)
  const trip=alongTrip([a,q],'I',places)
  assert.deepEqual(trip.stops.map(p=>p.id),['T1','F1','D1','D3'])
  assert.deepEqual(trip.stops[1].tasks.sort(),[a.task,q.task].sort())
  assert.equal(trip.total,122+261+558)
  assert.equal(trip.pickupMinutes,3)
  assert.deepEqual(alongTrip([q,a],'I',places).legs,trip.legs)
  await act('I',q,'reply',along(q,a),'once')
  await act('I',q,'reply',along(q,a),'once')
  for(const o of demo.read().orders){
    assert.equal(o.candidate,'I')
    assert.equal(o.phase,'confirm')
    assert.equal(o.events.filter(e=>e.type==='propose').length,1)
    assert.deepEqual(o.confirmed,[])
    assert.equal(o.terms.total,o.requester==='A'?15:16)
    assert.equal(o.terms.meet_at,o.terms.eta)
    assert.equal(o.terms.eta.slice(11,16),trip.arrivals.get(o.task))
  }
  assert.ok(current(q.task).terms.meet_at<current(a.task).terms.meet_at)
  await assert.rejects(act('I',q,'confirm',{meet:true,receive:31}))
  await act('I',q,'confirm',{meet:true,receive:16})
  await act('Q',q,'confirm',{meet:true,pay:16})
  await act('I',q,'pickup')
  await act('I',q,'deliver')
  await act('Q',q,'receive')
  assert.deepEqual(current(a.task).confirmed,[])
  assert.equal(current(a.task).balances.A,100)
  assert.equal(current(a.task).balances.I,116)
})
test('顺路合接要求本人仍有全部有效邀请，拒绝无关路段、赶不上时间或单号重复',async()=>{
  for(const patch of [{pickup:'二食堂',place:'二教'},{place:'1栋南门',deadline:'11:45'}]){
    const {act,send,demo}=session()
    if(!patch.deadline)await act('A',demo.read().order,'campus',{time:'11:50'})
    const a=await reachHelper(act,await send({deadline:patch.deadline?'11:48':'12:20'}),'C')
    const compose=await act('T',a,'start')
    const draft=await act('T',compose,'parse',{text:'一份饭'})
    const b=await reachHelper(act,await act('T',draft,'match',{...a.draft,...patch}),'C')
    if(patch.deadline){
      assert.equal(alongTrip([a,b],'C',places),null)
      await assert.rejects(act('C',a,'reply',along(a,b)),/时间/)
    }else{
      assert.equal(overlap(a,b,'C',places),'')
      await assert.rejects(act('C',a,'reply',along(a,b)),/顺路/)
    }
    assert.ok(demo.read().orders.every(o=>o.candidate===null))
  }
  for(const change of ['cancel','edit','reply']){
    const {act,current,send,copy}=session()
    const a=await send(),b=await copy(a,{place:'1栋南门'})
    await assert.rejects(act('C',a,'reply',along(a,a)))
    await assert.rejects(act('T',a,'reply',along(a,b)))
    await act(change==='reply'?'I':'T',b,change,change==='reply'?{accept:true}:{})
    await assert.rejects(act('C',a,'reply',along(a,b)))
    assert.equal(current(a.task).phase,'invited')
  }
})

test('同款两单再合并顺路单，一起婉拒只影响本人，另两人抢单仅一人整组成功',async()=>{
  const {act,send,copy,demo}=session()
  const a=await send(),b=await copy(a)
  const draft=await act('Q',a,'start',{copy:true})
  const c=await act('Q',draft,'match',{...meal,place:'1栋南门'})
  const data=along(a,b,c)
  await act('I',a,'reply',{...data,accept:false})
  await assert.rejects(act('I',a,'reply',data))
  assert.ok(demo.read().orders.every(o=>o.declined.length===1&&o.declined[0]==='I'&&o.phase==='invited'))
  const results=await Promise.allSettled(['C','D'].map(id=>act(id,a,'reply',data)))
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  const accepted=demo.read().orders
  assert.equal(new Set(accepted.map(o=>o.candidate)).size,1)
  assert.ok(accepted.every(o=>o.phase==='confirm'&&o.group.length===3&&!o.confirmed.length))
  assert.equal(accepted[0].terms.eta,accepted[1].terms.eta)
  assert.ok(accepted[2].terms.eta<accepted[0].terms.eta)
})
test('同款合接保留两个订单号，独立授权结算，换单继承余额与互评',async()=>{
  const {demo,current,act,send,copy,complete}=session()
  const a=await send(),b=await copy(a)
  assert.notEqual(a.task,b.task)
  assert.equal(offerKey(a),offerKey(b))
  await act('C',a,'reply',group(a,b),'accept-both')
  await act('C',a,'reply',group(a,b),'accept-both')
  for(const o of demo.read().orders){
    assert.equal(o.candidate,'C')
    assert.equal(o.events.filter(e=>e.type==='propose').length,1)
    assert.deepEqual(o.confirmed,[])
  }
  await assert.rejects(act('A',b,'confirm',{pay:15,meet:true}))
  await complete(a)
  assert.equal(current(b.task).phase,'confirm')
  assert.equal(current(b.task).balances.C,115)
  await act('A',a,'next')
  await assert.rejects(act('A',a,'receive'))
  await complete(b)
  await act('T',b,'next')
  const {order,history}=demo.read()
  assert.equal(order.phase,'compose')
  assert.deepEqual([order.balances.A,order.balances.T,order.balances.C],[85,85,130])
  assert.equal(history.length,2)
  assert.ok(history.every(o=>o.events.filter(e=>e.type==='transfer').length===1))
})
test('不同费用或校门不能冒充同款。撤销或抢单后合接不得部分成功',async()=>{
  for(const patch of [{place:'2栋南门'},{place:'3栋西门'},{fee:4},{deadline:'12:05'},{item:'两份番茄饭'}]){
    const {demo,act,send,copy}=session()
    const a=await send(),b=await copy(a,patch)
    assert.notEqual(offerKey(a),offerKey(b))
    assert.match(overlap(a,b,'C',places),/同一食堂取餐，送餐同路/)
    await assert.rejects(act('C',a,'reply',group(a,b)))
    assert.ok(demo.read().orders.every(o=>o.candidate===null))
  }
  for(const change of ['cancel','edit','reply']){
    const {act,current,send,copy}=session()
    const a=await send(),b=await copy(a)
    await act(change==='reply'?'I':'T',b,change,change==='reply'?{accept:true}:{})
    await assert.rejects(act('C',a,'reply',group(a,b)))
    assert.equal(current(a.task).phase,'invited')
  }
})
test('两名同学同时合接仅一人成功，不允许非收件人代接和重复单号',async()=>{
  const {demo,act,send,copy}=session()
  const a=await send(),b=await copy(a)
  await assert.rejects(act('B',a,'reply',group(a,b)))
  await assert.rejects(act('T',a,'reply',group(a,b)))
  await assert.rejects(act('C',a,'reply',group(a,a)))
  const results=await Promise.allSettled(['C','D'].map(id=>act(id,a,'reply',group(a,b))))
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(new Set(demo.read().orders.map(o=>o.candidate)).size,1)
})
test('先双确认再取餐。越权、跳步、重复和取餐后修改均被拒绝',async()=>{
  const {current,act,send}=session()
  const o=await send()
  await act('C',o,'reply',{accept:true})
  await assert.rejects(act('C',o,'pickup'))
  await act('A',o,'confirm',{pay:15,meet:true})
  await act('C',o,'confirm',{receive:15,meet:true})
  await assert.rejects(act('C',o,'deliver'))
  await assert.rejects(act('A',o,'pickup'))
  await assert.rejects(act('D',o,'pickup'))
  await act('C',o,'pickup',{},'p1')
  await act('C',o,'pickup',{},'p1')
  await assert.rejects(act('C',o,'pickup'))
  await assert.rejects(act('A',o,'receive'))
  await assert.rejects(act('A',o,'edit'))
  await assert.rejects(act('A',o,'cancel'))
  assert.equal(current(o.task).events.filter(e=>e.type==='pickup').length,1)
  assert.equal(current(o.task).balances.A,100)
})
test('连续六单后余额不足则发单前拦截，地图时间和课表保留',async()=>{
  const {demo,act,send,complete}=session()
  await act('C',demo.read().order,'campus',{time:'11:31',tables:{'03':[]},addresses:[{name:'实验楼',x:80,y:80,type:'教学楼'}]})
  for(let i=0;i<6;i++){
    const a=await reachHelper(act,await send(),'C')
    await act('C',a,'reply',{accept:true})
    await complete(a)
    await act('A',a,'next')
  }
  await assert.rejects(send(),/余额不足/)
  const {order,history}=demo.read()
  assert.equal(order.balances.A,10)
  assert.equal(order.balances.C,190)
  assert.equal(order.time,'11:31')
  assert.deepEqual(order.tables,{'03':[]})
  assert.equal(Object.values(order.addresses)[0].name,'实验楼')
  assert.equal(history.length,6)
})
