import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {createDemo} from '../demo.mjs'
import {createModel} from '../model.mjs'
import {makeServer} from '../server.mjs'
import {invitation} from '../a2a.mjs'
import {inviteRequest} from '../public/a2a.js'

const meal={item:'一份番茄饭',pickup:'一食堂',place:'3栋南门',deadline:'12:00',meal:12,fee:3}
const text='帮我从一食堂带一份番茄饭，今天中午 12 点前送到 3 栋南门。餐费 12 积分，跑腿给 3 积分。'
function setup(){
  const demo=createDemo(createModel())
  const state=()=>demo.read().order
  const act=(id,type,data={},patch={})=>demo.send(demo.read().actors[id],
    {task:state().task,rev:state().rev,id:randomUUID(),type,data,...patch})
  return {act,state,demo}
}

test('邀请先到 19 个豚豚，每条消息只有一张筛选回执，未通过的豚豚绝不打扰主人',async()=>{
  const {act,state}=setup()
  await act('Q','parse',{text})
  await act('Q','match',meal,{id:'push'})
  await act('Q','match',meal,{id:'push',rev:0})
  const {events,invited,confirmed,candidate}=state()
  const invites=events.filter(e=>e.type==='invite')
  assert.equal(invites.length,19)
  assert.equal(new Set(invites.map(e=>e.to)).size,19)
  assert.equal(new Set(events.map(e=>e.id)).size,events.length)
  for(const msg of invites){
    assert.equal(msg.from,'agent:Q')
    assert.notEqual(msg.to,msg.from)
    assert.deepEqual(msg.data,{requirements:meal,time:'11:30'})
    const answers=events.filter(e=>['reject','eligible'].includes(e.type)&&e.data.replyTo===msg.id)
    assert.equal(answers.length,1)
    const [answer]=answers
    assert.equal(answer.from,msg.to)
    assert.equal(answer.to,msg.from)
    const id=msg.to.slice(-1)
    const asked=events.filter(e=>e.type==='ask_owner'&&e.data.replyTo===msg.id)
    assert.equal(asked.length,answer.type==='eligible'?1:0)
    assert.equal(invited.includes(id),asked.length===1)
    if(asked.length)assert.equal(asked[0].to,'owner:'+id)
    else await assert.rejects(act(id,'reply',{accept:true}))
  }
  assert.equal(events.find(e=>e.from==='agent:A').data.code,'canteen')
  assert.equal(events.find(e=>e.from==='agent:B').data.code,'dorm')
  assert.equal(events.find(e=>e.from==='agent:G').data.code,'course')
  assert.equal(candidate,null)
  assert.deepEqual(confirmed,[])
  await assert.rejects(act('A','reject',{code:'owner'}))
  await assert.rejects(act('A','start',{copy:true}))
  await act('C','reply',{accept:false})
  assert.equal(state().events.at(-1).data.source,'owner')
  await act('I','reply',{accept:true})
  assert.equal(state().candidate,'I')
})

test('01 不去一食堂，兼容别名，能去二食堂，仍可委托别人去一食堂',async()=>{
  const {act,state}=setup()
  await act('D','parse',{text})
  for(const pickup of ['一食堂','1食堂','第一食堂','一食堂南门']){
    await act('D','match',{...meal,pickup})
    const o=state()
    assert.equal(o.events.find(e=>e.rev===o.rev&&e.from==='agent:A').data.reason,'不去一食堂')
    assert.ok(!o.invited.includes('A'))
    await act('D','edit')
  }
  await act('D','match',{...meal,pickup:'二食堂'})
  assert.ok(state().invited.includes('A'))
  await act('A','reply',{accept:true})
  await act('D','cancel')
  await act('A','parse',{text})
  await act('A','match',meal)
  assert.ok(state().invited.includes('C'))
})

test('主人可设置食堂和餐品；收紧规则立即退回待答复邀请，不影响已接单，也不能修改别人的规则',async()=>{
  const {act,state,demo}=setup()
  const blocked={blockedCanteens:['一食堂'],onlyPreferred:false}
  await assert.rejects(act('C','rules',{...blocked,actor:'A'}))
  await assert.rejects(act('C','rules',{...blocked,blockedCanteens:['一教']}))
  await act('D','parse',{text})
  await act('D','match',meal)
  await act('A','rules',{blockedCanteens:[],onlyPreferred:false})
  assert.ok(!state().invited.includes('A'))
  await act('C','rules',{blockedCanteens:[],onlyPreferred:true})
  assert.equal(state().events.at(-1).data.code,'food')
  await assert.rejects(act('C','reply',{accept:true}))
  await act('D','edit')
  await act('D','match',meal)
  assert.ok(state().invited.includes('A'))
  assert.ok(!state().invited.includes('C'))
  await act('A','reply',{accept:true})
  await act('A','rules',blocked)
  assert.equal(state().candidate,'A')
  assert.equal(demo.read().people[0].rules.blockedCanteens[0],'一食堂')
})

test('零人符合时仍有 19 个 reject，未接单、未扣分，无 ask_owner',async()=>{
  const {act,state}=setup()
  await act('A','parse',{text})
  await act('A','match',{...meal,deadline:'11:40'})
  assert.equal(state().phase,'unmatched')
  assert.equal(state().events.filter(e=>e.type==='reject').length,19)
  assert.ok(state().events.some(e=>e.type==='reject'&&e.data.code==='late'))
  assert.equal(state().events.filter(e=>e.type==='ask_owner').length,0)
  assert.equal(state().balances.A,100)
})

test('A2A Agent Card 与 message/send 预检、正式回执重读、越权和过期消息保护',async t=>{
  const server=makeServer(createModel())
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const base='http://127.0.0.1:'+server.address().port
  const card=await (await fetch(base+'/.well-known/agent-card.json')).json()
  assert.equal(card.url,base+'/api/demo/a2a')
  assert.equal(card.protocolVersion,'0.3.0')
  const first=await fetch(base+'/api/demo/17')
  const cookie=first.headers.get('set-cookie').split(';')[0]
  const {actor,order}=await first.json()
  const get=async n=>(await fetch(base+'/api/demo/'+n,{headers:{cookie}})).json()
  const post=(url,req,token=actor)=>fetch(url,{method:'POST',headers:{cookie,origin:base,
    'content-type':'application/json','x-demo-owner':token},body:JSON.stringify(req)})
  const send=async(type,data={},rev=0)=>(await (await post(base+'/api/demo/17',
    {id:randomUUID(),type,task:order.task,rev,data})).json()).order
  const draft=await send('parse',{text})
  const request=inviteRequest(invitation(draft,'A'))
  const rpc=async(req,token)=>(await post(card.url,req,token)).json()
  const reply=await rpc(request)
  assert.equal(reply.result.role,'agent')
  assert.equal(reply.result.parts[0].data.type,'reject')
  assert.equal(reply.result.parts[0].data.data.code,'canteen')
  assert.equal((await rpc(inviteRequest(invitation(draft,'I')))).result.parts[0].data.type,'eligible')
  assert.equal((await get('17')).order.phase,'draft')
  assert.equal((await get('09')).order.draft,null)
  assert.equal((await rpc(request,(await get('01')).actor)).error.code,-32602)
  assert.equal((await rpc({...request,method:'approve'})).error.code,-32601)
  assert.equal((await post(card.url,request,'wrong')).status,403)
  const o=await send('match',meal)
  assert.equal((await rpc(request)).error.code,-32602)
  const invite=o.events.find(e=>e.type==='invite'&&e.to==='agent:A')
  const issued=inviteRequest(invite)
  const result=await rpc(issued)
  assert.deepEqual(result.result.parts[0].data,o.events.find(e=>e.type==='reject'&&e.data.replyTo===invite.id))
  assert.deepEqual(await rpc(issued),result)
  const rejected=await get('01')
  assert.equal(rejected.order.draft,null)
  assert.deepEqual(rejected.order.events,[])
  assert.ok(!rejected.people.find(p=>p.id==='I').rules)
  issued.params.message.parts[0].data.data.requirements.fee=42
  assert.equal((await rpc(issued)).error.code,-32602)
  assert.equal((await get('17')).order.events.length,o.events.length)
})
