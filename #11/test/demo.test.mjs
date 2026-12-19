import {dispatchPlan} from '../schedules.mjs'
import {approved} from './approval.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createDemo } from '../demo.mjs'
import { createModel } from '../model.mjs'

const text = '帮我从一食堂带一份番茄饭，今天中午 12 点前送到 3 栋南门。餐费 12 积分，跑腿给 3 积分。'
const fields = {pickup:'一食堂',item:'一份番茄饭',place:'3栋南门',deadline:'12:00',meal:12,fee:3}
const pay = {pay:15, meet:true}, earn = {receive:15, meet:true}

function fixture(model = createModel()) {
  const demo = createDemo(model)
  const view = () => demo.read()
  const state = () => view().order
  const act = (owner, type, data = {}, overrides = {}) => {
    const {task,rev} = state()
    return demo.send(view().actors[owner], {id:randomUUID(), task, rev, type, data:approved(type,data), ...overrides})
  }
  async function invite() {
    await act('A','parse',{text})
    await act('A','invite',fields)
  }
  async function proposed() {
    await invite()
    await act('I','reply',{accept:false})
    await act('C','reply',{accept:true})
  }
  async function agreed() {
    await proposed()
    await act('A','confirm',pay)
    await act('C','confirm',earn)
  }
  return {act,view,state,invite,proposed,agreed}
}

test('拆卡后同时推送，言言拒绝后小满可接单',async()=>{
  const {view,act,state,invite}=fixture()
  assert.equal(view().people.filter(p=>p.online).length,20)
  assert.ok(view().people.every(p=>p.trait && p.building && p.gender))
  await invite()
  assert.equal(state().candidate,null)
  assert.ok(['C','I'].every(id=>state().invited.includes(id)))
  await act('I','reply',{accept:false})
  assert.equal(state().candidate,null)
  assert.equal(state().rev,1)
  await assert.rejects(act('I','reply',{accept:true}))
  await act('C','reply',{accept:true})
  const proposal = state().events.find(e=>e.type==='propose')
  assert.equal(proposal.from,'agent:C')
  assert.equal(proposal.data.meet_at,'2026-12-18T11:55:00+08:00')
  assert.equal(proposal.data.total,15)
  assert.equal(state().phase,'confirm')
  assert.deepEqual(state().confirmed,[])
})
test('未授权、冒充代理、少一方、费用错、未同意见面都不能履约', async () => {
  const {act,state,proposed}=fixture()
  await proposed()
  for(const [role,data] of [['D',pay],['B',earn],['A',{pay:16,meet:true}],['A',{pay:15,meet:false}],['C',pay]]) {
    await assert.rejects(act(role,'confirm',data))
  }
  await assert.rejects(act('B','confirm',earn,{from:'owner:C'}))
  await act('A','confirm',pay)
  await assert.rejects(act('A','confirm',pay))
  await assert.rejects(act('C','deliver'))
  await assert.rejects(act('A','receive'))
  assert.equal(state().phase,'confirm')
  assert.deepEqual(state().confirmed,['A'])
  assert.equal(state().balances.A,100)
  await act('C','confirm',earn)
  assert.equal(state().phase,'agreed')
  await assert.rejects(act('A','receive'))
  await assert.rejects(act('B','deliver'))
})
test('完成群发、拒接、双确认、收货转账和双向互评，消息重放不重复扣分', async () => {
  const {act,state,agreed}=fixture()
  await agreed()
  await act('C','pickup')
  await act('C','deliver')
  assert.equal(state().balances.A,100)
  await assert.rejects(act('C','receive'))
  await assert.rejects(act('A','rate',{stars:5}))
  const receipt = {id:randomUUID()}
  await act('A','receive',{},receipt)
  await act('A','receive',{},receipt)
  await assert.rejects(act('A','receive'))
  await assert.rejects(act('A','rate',{stars:5},receipt))
  assert.equal(state().phase,'review')
  assert.deepEqual([state().balances.A,state().balances.B,state().balances.C],[85,100,115])
  assert.ok(Object.entries(state().balances).filter(([id])=>!['A','B','C'].includes(id)).every(([,balance])=>balance===100))
  assert.equal(state().events.filter(e=>e.type==='transfer').length,1)
  await assert.rejects(act('B','rate',{stars:5}))
  await assert.rejects(act('C','rate',{stars:6}))
  await act('C','rate',{stars:4,comment:'准时取餐'})
  await assert.rejects(act('C','rate',{stars:1}))
  assert.equal(state().phase,'review')
  await act('A','rate',{stars:5})
  assert.equal(state().phase,'done')
  assert.deepEqual(state().events.filter(e=>e.type==='rate').map(e=>[e.from,e.data.target,e.data.stars]),
    [['owner:C','A',4],['owner:A','C',5]])
  assert.equal(new Set(state().events.map(e=>e.id)).size,state().events.length)
})
test('改单使已确认条款失效，旧版本及旧订单都不能再次生效', async () => {
  const {act,state,agreed}=fixture()
  await agreed()
  const {rev,task}=state()
  await act('A','edit')
  await act('A','invite',{...fields,fee:4})
  await act('C','reply',{accept:true})
  assert.deepEqual(state().confirmed,[])
  await assert.rejects(act('A','confirm',{meet:true,pay:16},{rev}))
  await act('A','reset')
  assert.equal(state().phase,'compose')
  await assert.rejects(act('A','parse',{text},{task}))
})
test('合计 50 可询问，超额、负数、非整数与无效时间不能发出', async () => {
  const {act,state}=fixture()
  await act('A','parse',{text})
  assert.deepEqual(state().draft,fields)
  for(const patch of [{meal:48},{fee:-1},{fee:1.2},{fee:null},{deadline:'11:29'},{place:''}]) {
    await assert.rejects(act('A','invite',{...fields,...patch}))
    assert.equal(state().phase,'draft')
  }
  await act('A','invite',{...fields,meal:47})
  assert.equal(state().candidate,null)
  await act('C','reply',{accept:true})
  assert.equal(state().terms.total,50)
})
test('全拒与空闲时段不匹配都有明确终态，无虚拟转账', async () => {
  const {act,state,invite}=fixture()
  await invite()
  while(state().phase==='invited')for(const id of state().invited) await act(id,'reply',{accept:false})
  assert.equal(state().phase,'unmatched')
  await act('A','edit')
  await act('A','invite',{...fields,deadline:'15:00'})
  assert.equal(state().phase,'unmatched')
  assert.equal(state().balances.A,100)
})
test('重复并发请求只有一次生效，云端失败不留下半条订单',async()=>{
  let fail=true
  const {act,state}=fixture({...createModel(), async parse() {
    if(fail) throw Error('模拟服务异常')
    return fields
  }})
  const before=structuredClone(state())
  await assert.rejects(act('A','parse',{text}),/模拟服务异常/)
  assert.deepEqual(state(),before)
  fail=false
  await act('A','parse',{text})
  await Promise.allSettled([act('A','invite',fields),act('A','invite',fields)])
  assert.equal(state().events.filter(e=>e.type==='invite').length,3)
  assert.deepEqual(state().events.filter(e=>e.type==='ask_owner').map(e=>e.to).sort(),state().invited.map(id=>'owner:'+id).sort())
})

test('不同偏好与距离改变实际邀请前三位',async()=>{
  const snapshots=[]
  for(const [item,pickup] of [['一份牛肉面','一食堂'],['一份番茄饭','二食堂']]){
    const {act,state}=fixture()
    await act('A','parse',{text})
    await act('A','match',{...fields,item,pickup,place:'二教'})
    snapshots.push(state())
  }
  const [a,b]=snapshots
  assert.equal(a.invited.length,3)
  assert.notDeepEqual(a.invited,b.invited)
  const c=s=>dispatchPlan(s.draft,fixture().view().people,'A',s.time,{}).matches.find(p=>p.id==='C')
  assert.ok(c(a).preferred&&!c(b).preferred)
  assert.ok(c(a).distance<c(b).distance)
  assert.ok(Number.isFinite(c(a).score))
})

test('模拟服务拒绝云端请求，不冒充真实解析，也不记录失败的原话',async()=>{
  const {act,state}=fixture()
  await assert.rejects(act('A','parse',{text,source:'cloud'}),/云端/)
  assert.equal(state().phase,'compose')
  assert.equal(state().text,'')
})

test('/04 可发单、/20 收到群发并通过独立身份收货互评', async () => {
  const demo=createDemo(createModel())
  demo.openAccount('D')
  demo.openAccount('T')
  const act=(actor,type,data={})=>{
    const {order,actors}=demo.read()
    return demo.send(actors[actor],{id:randomUUID(),task:order.task,rev:order.rev,type,data:approved(type,data)})
  }
  await act('D','parse',{text})
  await assert.rejects(act('A','parse',{text}))
  await act('D','match',fields)
  while(!demo.read().order.invited.includes('T')&&demo.read().order.phase==='invited')for(const id of demo.read().order.invited)await act(id,'reply',{accept:false})
  const {order}=demo.read()
  assert.equal(order.requester,'D')
  assert.ok(order.matches.some(p=>p.id==='T'))
  assert.ok(!order.matches.some(p=>p.id==='D'))
  await act('T','reply',{accept:true})
  await act('D','confirm',pay)
  await assert.rejects(act('A','confirm',earn))
  await act('T','confirm',earn)
  await act('T','pickup')
  await act('T','deliver')
  await act('D','receive')
  await act('D','rate',{stars:5})
  await act('T','rate',{stars:4})
  const current=demo.read().order
  assert.equal(current.phase,'done')
  assert.equal(current.balances.D,85)
  assert.equal(current.balances.T,115)
  assert.equal(current.balances.A,100)
  assert.equal(current.ratings.T.target,'D')
})
