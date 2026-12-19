import {approved} from './approval.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createDemo} from '../demo.mjs'
import {createModel} from '../model.mjs'
import {interpret} from '../personal.mjs'
import {onLeave,places} from '../public/campus.js'

const meal={item:'一杯奶茶',pickup:'一食堂',place:'3栋南门',deadline:'12:00',meal:12,fee:3}
function setup(model=createModel()){
  const demo=createDemo(model),state=()=>demo.read().order
  const person=id=>demo.read().people.find(p=>p.id===id)
  const act=(id,type,data={},msg=randomUUID())=>demo.send(demo.read().actors[id],
    {task:state().task,rev:state().rev,id:msg,type,data:approved(type,data)})
  const preview=async(id,text)=> (await act(id,'profile_preview',{text})).preview
  const confirm=(id,p,msg)=>act(id,'profile_apply',{previewId:p.id,confirm:true},msg)
  const change=async(id,text)=>confirm(id,await preview(id,text))
  async function invite(patch={}){
    for(const id of ['L','D','P','T'])await act(id,'rules',{blockedCanteens:['一食堂'],onlyPreferred:false})
    await act('A','parse',{text:'帮我从一食堂带一份饭'})
    await act('A','match',{...meal,...patch})
  }
  return {act,person,state,invite,preview,confirm,change}
}

test('自然语言支持多条件、课表日时段与整日请假，误写不猜测',()=>{
  const parse=s=>interpret(s,[],places)
  const [milk,leave]=parse('不接奶茶单，今天上午十一点半到下午一点请假了')
  assert.equal(milk.value,'奶茶')
  assert.equal(leave.start,'2026-12-18T11:30')
  assert.equal(leave.end,'2026-12-18T13:00')
  assert.equal(onLeave({custom:[leave]},'11:30'),true)
  assert.equal(onLeave({custom:[leave]},'13:00'),false)
  assert.equal(parse('下午2点到4点请假了')[0].end,'2026-12-18T16:00')
  assert.equal(parse('12月18日到12月21日请假')[0].end,'2026-12-22T00:00')
  assert.equal(parse('我从11:30-13:00不接单')[0].start,leave.start)
  assert.equal(parse('请假11点到14点')[0].end,'2026-12-18T14:00')
  assert.equal(parse('12月18号到20号请假了')[0].end,'2026-12-21T00:00')
  assert.equal(parse('我今天从11点到下午一点请假')[0].end,'2026-12-18T13:00')
  assert.deepEqual(parse('我不接一食堂和奶茶的单了').map(c=>c.kind),['canteen','item'])
  assert.equal(parse('今天23点至明天早上8点请假')[0].end,'2026-12-19T08:00')
  for(const s of ['下午请假','13:00-10:30请假','请假10:75至14:00','2月30日到3月4日请假','不接太远的单','不接奶茶单，随便改吧','不去8食堂'])assert.throws(()=>parse(s))
})
test('预览无副作用，本人确认才重查待答复邀请，不能跨账号、跨版本或重复生效',async()=>{
  const {person,act,state,invite,preview,confirm}=setup()
  await invite()
  const before=structuredClone(state())
  const p=await preview('C','不接奶茶单')
  assert.equal(p.affected,1)
  assert.deepEqual(state(),before)
  await assert.rejects(confirm('D',p))
  await assert.rejects(act('C','profile_apply',{previewId:p.id,confirm:false}))
  const newer=await preview('C','11:45 到 12:30 请假了')
  await assert.rejects(confirm('C',p))
  await confirm('C',newer,'once')
  await confirm('C',newer,'once')
  const answers=state().events.filter(e=>e.type==='reject'&&e.from==='agent:C')
  assert.equal(answers.length,1)
  assert.equal(answers[0].data.code,'leave')
  assert.doesNotMatch(JSON.stringify(answers),/11:45|12:30/)
  assert.equal(person('C').rules.custom.length,1)
  assert.ok(!state().invited.includes('C'))
  await assert.rejects(act('C','reply',{accept:true}))
  await assert.rejects(confirm('C',newer))
  const obsolete=await preview('C','取消请假')
  await act('A','edit')
  await assert.rejects(confirm('C',obsolete))
})
test('时段边界相接不冲突，规则加强不变更已接单或代替授权',async()=>{
  for(const [time,pass] of [['11点到11点半请假',true],['12点到13点请假',true],['明天请假',true],['今天请假',false],['11:59至13:00请假',false]]){
    const {invite,state,change}=setup()
    await change('C',time)
    await invite()
    assert.equal(state().invited.includes('C'),pass,time)
  }
  const {invite,act,state,change,preview,confirm}=setup()
  await invite()
  const pending=await preview('C','今天请假')
  await act('C','reply',{accept:true})
  await assert.rejects(confirm('C',pending),/邀请已变化/)
  await change('C','今天请假')
  assert.equal(state().candidate,'C')
  assert.equal(state().phase,'confirm')
  assert.deepEqual(state().confirmed,[])
})
test('拒接条件覆盖同学、配送点、食堂、餐品与跑腿费，单独移除不影响其余规则',async()=>{
  for(const phrase of ['不接小禾的单','不接01单','不接送到3栋的单','不接宿舍单','不接1食堂的单','不接奶茶单','不接跑腿费低于4积分的单']){
    const {change,invite,state}=setup()
    await change('C',phrase)
    await invite()
    assert.ok(!state().invited.includes('C'),phrase)
    assert.ok(state().invited.includes('I'))
    assert.ok(!state().events.some(e=>e.type==='ask_owner'&&e.to==='owner:C'))
  }
  const {person,act,change,confirm}=setup()
  await change('A','不接奶茶单，11:00到13:00请假')
  await act('A','rules',{blockedCanteens:[],onlyPreferred:true})
  const label=person('A').rules.custom[0].label
  await confirm('A',(await act('A','profile_preview',{remove:label})).preview)
  assert.equal(person('A').rules.custom[0].kind,'leave')
  assert.equal(person('A').rules.onlyPreferred,true)
  await change('A','销假')
  assert.deepEqual(person('A').rules.custom,[])
})
test('Bio 只作展示，喜好可更新并与严格偏好筛选一致',async()=>{
  const {person,state,change,invite}=setup()
  await change('C','我的简介改成不接奶茶单，热爱运动。')
  assert.equal(person('C').bio,'不接奶茶单，热爱运动。')
  assert.deepEqual(person('C').rules.custom,[])
  await change('C','我喜欢米饭和点心，只接偏好餐品')
  assert.deepEqual(person('C').preferences,['饭类','点心'])
  await invite()
  assert.ok(!state().invited.includes('C'))
  const other=setup()
  await other.change('C','喜欢奶茶和热干面，只接偏好餐品')
  await other.invite()
  assert.equal(other.state().matches.find(m=>m.id==='C').preferred,true)
})
test('显式云端仅传本次虚拟输入，模拟返回也需确认，拒绝敏感或带其他操作的响应',async()=>{
  const calls=[]
  const model=createModel({cloud:true,key:'fake',transport:async(url,options)=>{
    calls.push(JSON.parse(options.body).messages[1].content)
    const content=JSON.stringify(calls.length===1?{phrase:'不接奶茶单'}:{phrase:'不接奶茶单',approve:true})
    return Response.json({choices:[{message:{content}}]})
  }})
  const {act,person,confirm}=setup(model)
  const input=text=>act('C','profile_preview',{source:'cloud',text})
  await assert.rejects(input('联系我 demo@example.invalid'))
  assert.equal(calls.length,0)
  const {preview}=await input('奶茶就别叫我了')
  assert.deepEqual(JSON.parse(calls[0]),{text:'奶茶就别叫我了'})
  assert.equal(person('C').rules.custom.length,0)
  await confirm('C',preview)
  assert.equal(person('C').rules.custom.length,1)
  await assert.rejects(input('不要奶茶'))
})
