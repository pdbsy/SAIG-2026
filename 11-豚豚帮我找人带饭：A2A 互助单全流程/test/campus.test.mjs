import {approved} from './approval.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { places, locate, distance, resolvePlace, validateSchedules, deliveryRoute, dorm, profile } from '../public/campus.js'
import {scheduleFor,dispatchPlan} from '../schedules.mjs'
import { createDemo } from '../demo.mjs'
import { createModel } from '../model.mjs'
import { randomUUID } from 'node:crypto'

const meal={item:'一份番茄饭',pickup:'一食堂',place:'3栋南门',deadline:'12:00',meal:12,fee:3}
const course={start:'11:10',end:'11:50',place:'二教',course:'模拟实验'}
function setup(){
  const demo=createDemo(createModel())
  const read=()=>demo.read().order
  const act=(who,type,data={},extra={})=>demo.send(demo.read().actors[who],
    {id:randomUUID(),type,data:approved(type,data),rev:read().rev,task:read().task,...extra})
  const draft=()=>act('A','parse',{text:'帮我带饭'})
  return {read,act,draft,people:demo.read().people}
}
test('10 个坐标与 20 张课表，距离由点位决定，宿舍别名无歧义',()=>{
  assert.equal(Object.keys(places).length,10)
  assert.equal(new Set(Object.values(places).map(p=>p.x+','+p.y)).size,10)
  for(const gender of ['女','男']) assert.equal(Object.values(places).filter(p=>p.gender===gender).length,3)
  for(const id of 'ABCDEFGHIJKLMNOPQRST') {
    assert.ok(scheduleFor(id,{}).length>=2)
    assert.equal(locate(id,'01:00',scheduleFor(id,{})).spot,dorm(id))
    assert.ok(places[locate(id,'11:30',scheduleFor(id,{})).spot])
  }
  assert.equal(distance('T1','T1'),0)
  assert.equal(distance('T1','F1'),distance('F1','T1'))
  assert.equal(distance('T1','F1'),Math.abs(places.T1.y-places.F1.y))
  assert.equal(resolvePlace('3 栋南门'),'D3')
  assert.equal(resolvePlace('三号楼下'),'D3')
  assert.equal(resolvePlace('第一教学楼门口'),'T1')
  assert.equal(resolvePlace('二号食堂'),'F2')
  for(const s of ['13栋','男宿3栋','一教女寝','一食堂3栋','巴士站']) assert.ok(!resolvePlace(s))
})
test('导入单人课表只在上课区间内标记有课，拒绝重叠及无效课表',()=>{
  const rows=validateSchedules({'03':[course]})['03']
  assert.equal(locate('C','11:10',rows).spot,'T2')
  assert.equal(locate('C','11:49',rows).busy,true)
  assert.equal(locate('C','11:50',rows).busy,false)
  assert.equal(locate('C','11:09',rows).busy,false)
  for(const bad of [{}, {'99':[course]}, {'03':[course,course]}, {'01':[{...course,end:'28:00'}]}, {'02':[{...course,place:'食堂'}]}]) {
    assert.throws(()=>validateSchedules(bad))
  }
})
test('只联系符合条件的前三位，默认女宿、公共教学楼、男宿分别核验',async()=>{
  for(const [who,place] of [['A','女宿3栋'],['A','二教'],['B','4栋西门']]){
    const {read,act,people}=setup()
    await act(who,'parse',{text:'帮我带饭'})
    await act(who,'match',{...meal,place})
    const o=read()
    assert.equal(o.phase,'invited')
    assert.equal(o.candidate,null)
    const expect=people.filter(p=>p.id!==who && (place==='二教'||profile(p.id).gender===profile(who).gender) &&
      !scheduleFor(p.id,{}).some(c=>c.start<'12:00'&&c.end>'11:30')).map(p=>p.id)
    assert.ok(expect.length>=2)
    assert.deepEqual(o.invited,dispatchPlan(o.draft,people,who,o.time,{}).matches.slice(0,3).map(m=>m.id))
    const counts=o.events.find(e=>e.type==='match').data.excluded
    assert.equal(Object.values(counts).reduce((sum,n)=>sum+n,0)+o.events.find(e=>e.type==='match').data.pool,19)
    assert.deepEqual(o.events.filter(e=>e.type==='invite').map(e=>e.to).sort(),o.invited.map(id=>'agent:'+id).sort())
    assert.deepEqual(o.events.filter(e=>e.type==='ask_owner').map(e=>e.to).sort(),o.invited.map(id=>'owner:'+id).sort())
    assert.ok(o.matches.every(m=>m.distance===distance(locate(m.id,o.time,scheduleFor(m.id,{})).spot,'F1')))
    await assert.rejects(act(who,'choose',{candidate:'C'}))
    const ineligible=people.find(p=>p.id!==who&&!expect.includes(p.id))
    await assert.rejects(act(ineligible.id,'reply',{accept:true}))
  }
})
test('课表导入原子生效，当前及途中有课都不推送，发单后锁定',async()=>{
  const {read,act,draft}=setup()
  await assert.rejects(act('A','campus',{tables:{'03':[course],'04':[course,course]}}))
  assert.deepEqual(read().tables,{})
  await assert.rejects(act('A','campus',{tables:{'03':[course]}}),/只能导入本人/)
  await act('C','campus',{tables:{'03':[course]}})
  await act('D','campus',{tables:{'04':[{...course,start:'11:40'}]}})
  await draft()
  await assert.rejects(act('A','match',{...meal,place:'4栋'}),/同性|宿舍/)
  await assert.rejects(act('A','match',{...meal,place:'未知地点'}),/地图/)
  await act('A','match',meal)
  assert.ok(!read().invited.includes('C')&&!read().invited.includes('D'))
  await assert.rejects(act('A','campus',{time:'12:30'}))
  await act('A','edit')
  await act('A','cancel')
  await act('C','campus',{tables:null})
  assert.deepEqual(Object.keys(read().tables),['04'])
  await act('D','campus',{tables:null})
  await draft()
  await act('A','match',meal)
  assert.ok(read().invited.includes('C')&&read().invited.length===3)
})
test('同一批同意只成功一个，拒接不触发补发，全部拒接结束',async()=>{
  const {act,read,draft}=setup()
  await draft()
  await act('A','match',meal)
  const ids=read().invited
  const rev=read().rev
  await act(ids[0],'reply',{accept:false})
  assert.equal(read().rev,rev)
  await assert.rejects(act(ids[0],'reply',{accept:true}))
  assert.equal(read().events.filter(e=>e.type==='invite').length,3)
  assert.equal(read().events.filter(e=>e.type==='ask_owner').length,ids.length)
  assert.equal(read().events.filter(e=>e.type==='reject'&&e.data.source==='owner').length,1)
  const replies=await Promise.allSettled(ids.slice(1).map(id=>act(id,'reply',{accept:true})))
  assert.equal(replies.filter(x=>x.status==='fulfilled').length,1)
  assert.equal(read().phase,'confirm')
  assert.equal(read().events.filter(e=>e.type==='propose').length,1)
  await act('A','edit')
  await act('A','match',meal)
  while(read().phase==='invited')for(const id of read().invited) await act(id,'reply',{accept:false})
  assert.equal(read().phase,'unmatched')
  assert.ok(Object.values(read().balances).every(v=>v===100))
})
test('过晚出发无法准时交付，零推送',()=>{
  assert.deepEqual(dispatchPlan(meal,setup().people,'A','11:55',{}).matches,[])
})

test('仅首位接单人收到本人路线，接单不产生授权，撤单与收货移除路线',async()=>{
  const {read,act,draft}=setup()
  await draft()
  await act('A','match',meal)
  assert.equal(deliveryRoute(read(),'C'),null)
  const {order}=await act('C','reply',{accept:true})
  assert.deepEqual(order.confirmed,[])
  assert.equal(deliveryRoute(order,'A'),null)
  assert.equal(deliveryRoute(order,'D'),null)
  const route=deliveryRoute(order,'C')
  assert.deepEqual(route.stops.map(p=>p.name),['一教','一食堂','3栋南门'])
  assert.deepEqual(route.stops.map(p=>[p.x,p.y]),[[165,178],[165,300],[555,64]])
  assert.deepEqual(route.legs.map(l=>l.metres),[122,591])
  assert.deepEqual([route.total,route.minutes,route.pickupMinutes],[713,13,3])
  assert.equal(route.eta,'11:43')
  assert.equal(order.terms.eta,'2026-12-18T11:43:00+08:00')
  assert.equal(order.terms.meet_at,'2026-12-18T11:55:00+08:00')
  await act('A','edit')
  assert.equal(deliveryRoute(read(),'C'),null)
  await act('A','campus',{time:'12:00'})
  await act('A','match',{...meal,deadline:'12:35',place:'二教西门'})
  while(!read().invited.includes('C')&&read().phase==='invited')for(const id of read().invited)await act(id,'reply',{accept:false})
  await act('C','reply',{accept:true})
  const second=deliveryRoute(read(),'C')
  assert.equal(second.legs[0].metres,0)
  assert.equal(second.stops[2].name,'二教西门')
  await act('C','confirm',{receive:15,meet:true})
  await act('A','confirm',{pay:15,meet:true})
  assert.deepEqual(deliveryRoute(read(),'C'),second)
  await act('C','pickup')
  await act('C','deliver')
  assert.deepEqual(deliveryRoute(read(),'C'),second)
  await act('A','receive')
  assert.equal(deliveryRoute(read(),'C'),null)
})

test('路线中三站都可以来自虚拟导入地址，门口名称原样保留',async()=>{
  const {read,act,draft}=setup()
  const addresses=[{name:'实践楼',x:60,y:380,type:'教学楼'},
    {name:'湖畔食堂',x:60,y:280,type:'食堂'},{name:'图书馆',x:60,y:180,type:'公共地点'}]
  await act('C','campus',{addresses,tables:{'03':[{...course,place:'实践楼',end:'11:25'}]}})
  await draft()
  await act('A','match',{...meal,pickup:'湖畔食堂',place:'图书馆北门'})
  while(!read().invited.includes('C')&&read().phase==='invited')for(const id of read().invited)await act(id,'reply',{accept:false})
  await act('C','reply',{accept:true})
  const route=deliveryRoute(read(),'C')
  assert.deepEqual(route.stops.map(p=>p.name),['实践楼','湖畔食堂','图书馆北门'])
  assert.equal(route.total,458)
  assert.equal(route.minutes,10)
  assert.equal(route.eta,'11:40')
})
