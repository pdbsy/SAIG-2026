import {approved} from './approval.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { makeServer } from '../server.mjs'
import { createModel } from '../model.mjs'
import { invitation } from '../a2a.mjs'
import { inviteRequest } from '../public/a2a.js'

async function open(t,model=createModel()) {
  const server=makeServer(model)
  server.listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  return 'http://127.0.0.1:'+server.address().port
}

test('默认模型拆单，拒绝无模型解析，六字段出模型，重复提交与后续邀约不再计费',async t=>{
  const calls=[]
  const expected={item:'两份热干面',pickup:'二食堂',place:'3栋南门',deadline:'12:05',meal:16,fee:0}
  const base=await open(t,createModel({cloud:true,key:'test-placeholder',transport:async(url,options)=>{
    calls.push(JSON.parse(options.body))
    const raw={...expected,approved:true,confirmed:['A'],total:999}
    return Response.json({choices:[{message:{content:JSON.stringify(raw)}}]})
  }}))
  const url=base+'/api/demo/01'
  const res=await fetch(url)
  const cookie=res.headers.get('set-cookie').split(';')[0]
  const {actor,order}=await res.json()
  const send=async(id,type,data)=>{
    const reply=await fetch(url,{method:'POST',headers:{origin:base,cookie,'x-demo-owner':actor,'content-type':'application/json'},
      body:JSON.stringify({id,task:order.task,rev:0,type,data:approved(type,data)})})
    const result=await reply.json()
    assert.doesNotMatch(JSON.stringify(result),/test-placeholder/)
    assert.equal(reply.status,200,result.error)
    return result.order
  }
  const text='二食堂的热干面带两份，12点05之前到3栋南门，一共16积分，免跑腿费'
  const rejected=await fetch(url,{method:'POST',headers:{origin:base,cookie,'x-demo-owner':actor,'content-type':'application/json'},
    body:JSON.stringify({id:'local',task:order.task,rev:0,type:'parse',data:{text,source:'mock'}})})
  assert.equal(rejected.status,400)
  assert.equal(calls.length,0)
  const parse=()=>send('cloud','parse',{text})
  const card=await parse()
  assert.equal(card.source,'cloud')
  assert.deepEqual(card.draft,expected)
  assert.equal(card.phase,'draft')
  assert.deepEqual(card.confirmed,[])
  assert.deepEqual((await parse()).draft,expected)
  const pushed=await send('m','match',expected)
  assert.equal(pushed.phase,'invited')
  assert.equal(pushed.invited.length,3)
  for(const id of 'BCDEFGHIJKLMNOPQRST'){
    const route=String(id.charCodeAt(0)-64).padStart(2,'0')
    const {order:inbox}=await (await fetch(base+'/api/demo/'+route,{headers:{cookie}})).json()
    if(!pushed.invited.includes(id)){
      assert.equal(inbox.draft,null)
      assert.deepEqual(inbox.events,[])
      assert.equal(inbox.text,'')
    }else{
      assert.deepEqual(inbox.draft,expected)
      assert.deepEqual(inbox.events.map(e=>[e.type,e.from,e.to]),[['ask_owner','agent:'+id,'owner:'+id]])
    }
  }
  assert.equal(calls.length,1)
  assert.deepEqual(JSON.parse(calls[0].messages[1].content),{text})
})

test('浏览器会话独立，刷新保留订单，拒绝外部来源和其他会话身份',async t=>{
  const base=await open(t)
  const url=base+'/api/demo'
  const a=await fetch(url)
  assert.equal(a.status,200)
  const cookie=a.headers.get('set-cookie').split(';')[0]
  const {order,actor,mode}=await a.json()
  assert.equal(mode,'mock')
  const b=await (await fetch(url)).json()
  assert.notEqual(order.task,b.order.task)
  const body=JSON.stringify({id:'m1',task:order.task,rev:0,type:'parse',data:{text:'帮我带饭'}})
  const post=(token,origin=base)=>fetch(url,{method:'POST',body,headers:{
    'content-type':'application/json',cookie,origin,'x-demo-owner':token
  }})
  assert.equal((await post(actor,'https://example.org')).status,403)
  assert.equal((await post(b.actor)).status,400)
  assert.equal((await post(actor)).status,200)
  const refreshed=await (await fetch(url,{headers:{cookie}})).json()
  assert.equal(refreshed.order.phase,'draft')
})

test('慢解析期间重发只触发一次推理，扩容时保留正在写入的会话',async t=>{
  let release,started,calls=0
  const waiting=new Promise(resolve=>{release=resolve})
  const firstCall=new Promise(resolve=>{started=resolve})
  const base=await open(t,createModel({cloud:true,key:'test-only',transport:async()=>{
    calls++
    started()
    await waiting
    return Response.json({choices:[{message:{content:'{"item":"一份饭"}'}}]})
  }}))
  const url=base+'/api/demo/01'
  const response=await fetch(url)
  const {actor,order}=await response.json()
  const cookie=response.headers.get('set-cookie').split(';')[0]
  const send=()=>fetch(url,{method:'POST',headers:{origin:base,cookie,'x-demo-owner':actor,'content-type':'application/json'},
    body:JSON.stringify({id:'once',task:order.task,rev:0,type:'parse',data:{text:'带一份饭',source:'cloud'}})})
  const original=send()
  try {
    await Promise.race([firstCall,original.then(()=>assert.fail('未进入模拟推理'))])
    const duplicate=await send()
    assert.equal(duplicate.status,400)
    assert.match((await duplicate.json()).error,/尚未完成/)
    for(let i=0;i<65;i++) {
      const res=await fetch(url)
      assert.equal(res.status,200)
      await res.arrayBuffer()
    }
  } finally {release()}
  assert.equal((await original).status,200)
  const replay=await send()
  assert.equal(replay.status,200)
  const current=(await replay.json()).order
  assert.equal(current.task,order.task)
  assert.equal(current.draft.item,'一份饭')
  assert.equal(current.events.length,2)
  assert.equal(calls,1)
})
test('20 个账号地址共用演示订单，每页仅发放本人的操作凭证',async t=>{
  const base=await open(t)
  const first=await fetch(base+'/api/demo/01')
  const cookie=first.headers.get('set-cookie').split(';')[0]
  const initial=await first.json()
  const tokens=new Set()
  for(let i=1;i<=20;i++) {
    const route=String(i).padStart(2,'0')
    assert.equal((await fetch(base+'/'+route)).status,200)
    const response=await fetch(base+'/api/demo/'+route,{headers:{cookie}})
    const profile=await response.json()
    assert.equal(profile.order.task,initial.order.task)
    assert.equal(profile.account,String.fromCharCode(64+i))
    assert.equal(profile.actors,undefined)
    tokens.add(profile.actor)
  }
  assert.equal(tokens.size,20)
  const last=await (await fetch(base+'/api/demo/20',{headers:{cookie}})).json()
  assert.equal(last.people.filter(p=>p.online).length,20)
  const req={id:'m20',task:last.order.task,rev:0,type:'parse',data:{text:'帮我带饭'}}
  const submit=actor=>fetch(base+'/api/demo/20',{method:'POST',headers:{'content-type':'application/json',cookie,origin:base,'x-demo-owner':actor},body:JSON.stringify(req)})
  assert.equal((await submit(initial.actor)).status,400)
  assert.equal((await submit(last.actor)).status,200)
  assert.equal((await (await fetch(base+'/api/demo/01',{headers:{cookie}})).json()).order.requester,null)
  assert.equal((await fetch(base+'/21')).status,404)
})
test('地图独立入口直接载入网页，不占用账号编号',async t=>{
  const base=await open(t)
  for(const path of ['/map','/map/']){
    const response=await fetch(base+path)
    assert.equal(response.status,200)
    assert.match(response.headers.get('content-type'),/^text\/html/)
    assert.match(await response.text(),/href="\/map"/)
  }
  assert.equal((await fetch(base+'/api/demo/map')).status,404)
})
test('课表只由会话本人读取，其他角色、批量导入和重置都不能越权',async t=>{
  const base=await open(t)
  const url=n=>base+'/api/demo/'+n
  const response=await fetch(url('03'))
  const cookie=response.headers.get('set-cookie').split(';')[0]
  const owner=await response.json()
  const get=async n=>(await fetch(url(n),{headers:{cookie}})).json()
  const read=(n,actor)=>fetch(url(n)+'/timetable',{headers:{cookie,...(actor?{'X-Demo-Owner':actor}:{})}})
  const peer=await get('01')
  const verifyClean=value=>assert.doesNotMatch(JSON.stringify(value),/"tables"|"course"|"free"|"score"|隐私测试课|课程冲突|取餐后去上课/)
  assert.equal(owner.canReadTimetable,true)
  assert.equal(peer.canReadTimetable,false)
  verifyClean(owner)
  verifyClean(peer)
  const own=await (await read('03',owner.actor)).json()
  assert.equal(own.rows.length,3)
  assert.equal(own.custom,false)
  for(const [n,token] of [['03',null],['03',peer.actor],['01',owner.actor],['01',peer.actor],['03',(await (await fetch(url('03'))).json()).actor]]){
    const res=await read(n,token)
    assert.equal(res.status,403)
    verifyClean(await res.json())
  }
  let seq=0
  const send=async(n,actor,order,type,data={},status=200)=>{
    const res=await fetch(url(n),{method:'POST',headers:{cookie,origin:base,'content-type':'application/json','X-Demo-Owner':actor},
      body:JSON.stringify({task:order.task,rev:order.rev,id:'p'+(++seq),type,data:approved(type,data)})})
    const result=await res.json()
    assert.equal(res.status,status,result.error)
    verifyClean(result)
    return result.order
  }
  const rows=[{course:'隐私测试课',start:'11:07',end:'11:53',place:'二教'}]
  for(const tables of [{'01':rows},{'03':[],'01':rows}])
    await send('03',owner.actor,owner.order,'campus',{tables},400)
  const o=await send('03',owner.actor,owner.order,'campus',{tables:{'03':rows}})
  for(const tables of [null,{'01':[]},{'03':[]}])await send('01',peer.actor,o,'campus',{tables},403)
  assert.deepEqual(await (await read('03',owner.actor)).json(),{rows,custom:true})
  const draft=await send('01',peer.actor,o,'parse',{text:'帮我从一食堂带一份番茄饭，今天中午12点前送到3栋南门。餐费12积分，跑腿给3积分。'})
  const poll=async event=>{
    const res=await fetch(url('a2a'),{method:'POST',headers:{cookie,origin:base,'content-type':'application/json','X-Demo-Owner':peer.actor},
      body:JSON.stringify(inviteRequest(event))})
    const rpc=await res.json()
    verifyClean(rpc)
    return rpc.error??rpc.result.parts[0].data
  }
  assert.equal((await poll(invitation(draft,'C'))).code,-32602)
  const sent=await send('01',peer.actor,draft,'match',draft.draft)
  assert.ok(!sent.invited.includes('C'))
  assert.ok(sent.matches.length&&sent.matches.every(m=>Object.keys(m).length===3))
  assert.ok(!sent.events.find(e=>e.type==='invite'&&e.to==='agent:C'))
  const invite=sent.events.find(e=>e.type==='invite'&&e.to==='agent:I')
  assert.deepEqual(Object.keys((await poll(invite)).data.match),['id','eta'])
  const other=await get('20')
  const second=await send('20',other.actor,sent,'start',{})
  const copy=await send('20',other.actor,second,'parse',{text:'带一份饭'})
  await send('20',other.actor,copy,'match',sent.draft)
  const helper=await get('09')
  assert.equal(helper.others.length,1)
  verifyClean(helper)
  await send('09',helper.actor,sent,'reply',{accept:true})
  for(const n of ['01','03','09','20'])verifyClean(await get(n))
  assert.deepEqual((await (await read('03',owner.actor)).json()).rows,rows)
})
test('默认课表不作为网页脚本或静态文件提供',async t=>{
  const base=await open(t)
  assert.equal((await fetch(base+'/schedules.mjs')).status,404)
  for(const path of ['campus.js','app.js','map.js']){
    const script=await (await fetch(base+'/'+path)).text()
    assert.doesNotMatch(script,/大学英语|高等数学|程序设计|查看同学课表|点击同学查看课表/)
  }
})
test('只提供演示资源，不暴露服务端文件',async t=>{
  const base=await open(t)
  assert.equal((await fetch(base+'/server.mjs')).status,404)
  assert.equal((await fetch(base+'/')).status,200)
  for(const path of ['app.js','style.css','campus.svg','avatars.svg','map.js','campus.js','addresses.js','roads.js']) {
    assert.equal((await fetch(base+'/'+path)).status,200)
  }
})

test('多订单只返回各自收件箱，合接后历史和积分按本人隔离，不能通过重置清除',async t=>{
  const base=await open(t)
  const url=n=>base+'/api/demo/'+n
  const first=await fetch(url('01'))
  const cookie=first.headers.get('set-cookie').split(';')[0]
  const initial=await first.json()
  const get=async n=>(await fetch(url(n),{headers:{cookie}})).json()
  const tokens={'01':initial.actor}
  for(const n of ['02','03','04','20'])tokens[n]=(await get(n)).actor
  let seq=0
  const send=async(n,o,type,data={},status=200)=>{
    const res=await fetch(url(n),{method:'POST',headers:{cookie,origin:base,'content-type':'application/json','x-demo-owner':tokens[n]},
      body:JSON.stringify({task:o.task,rev:o.rev,type,data:approved(type,data),id:'m'+(++seq)})})
    const result=await res.json()
    assert.equal(res.status,status,result.error)
    return result.order
  }
  const req={item:'一份饭',pickup:'一食堂',place:'3栋南门',deadline:'12:00',meal:12,fee:3}
  const draft=await send('01',initial.order,'parse',{text:'带份饭'})
  const a=await send('01',draft,'match',req)
  const compose=await send('20',a,'start')
  const other=await send('20',compose,'parse',{text:'第二位同学的原话'})
  const b=await send('20',other,'match',req)
  const inbox=await get('03')
  assert.deepEqual(inbox.others.map(o=>o.task),[b.task])
  assert.equal(inbox.others[0].text,'')
  assert.equal(inbox.others[0].matches.length,1)
  assert.equal((await get('02')).others.length,0)
  await send('03',a,'reply',{accept:true,group:[a,b].map(({task,rev})=>({task,rev}))})
  assert.equal((await get('04')).order.terms,null)
  assert.equal((await get('04')).others.length,0)
  await send('01',a,'confirm',{pay:15,meet:true})
  await send('03',a,'confirm',{receive:15,meet:true})
  await send('03',a,'pickup')
  await send('03',a,'deliver')
  await send('01',a,'receive')
  await send('03',a,'rate',{stars:5})
  await send('01',a,'rate',{stars:5})
  await send('01',a,'reset',{},400)
  const history=(n,who=n)=>fetch(url(n)+'/history',{headers:{cookie,'x-demo-owner':tokens[who]}})
  assert.equal((await history('01','03')).status,403)
  assert.deepEqual(await (await history('20')).json(),[])
  assert.equal((await (await history('03')).json())[0].task,a.task)
  assert.equal((await get('03')).historyCount,1)
  assert.equal((await get('20')).order.balances.C,undefined)
  assert.equal((await get('03')).order.balances.C,115)
})
