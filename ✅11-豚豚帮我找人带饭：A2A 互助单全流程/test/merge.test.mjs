import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {approved} from './approval.mjs'
import {createDemo} from '../demo.mjs'
import {createModel} from '../model.mjs'
import {makeServer} from '../server.mjs'
import {challenges,outbound} from '../guard.mjs'
import {createBook,metrics,addRecord,reviewCase} from '../trust.mjs'
import {voice,styles} from '../voices.mjs'
import {dispatchPlan} from '../schedules.mjs'

const text='帮我从一食堂带一份黄焖鸡，今天中午 12 点前送到 3 栋南门。餐费 12 积分，跑腿费 5 积分。'
const fields={item:'一份黄焖鸡',pickup:'一食堂',place:'3栋南门',deadline:'12:00',meal:12,fee:5}
const publication=approved('match',fields)
function setup(){
  let now=Date.now()
  const demo=createDemo(createModel(),{now:()=>now})
  const read=()=>demo.read()
  const get=(task=read().order.task)=>read().orders.find(o=>o.task===task)
  const desk=(id='A')=>read().desk(id)
  const act=(actor,type,data={},o=get(),id=randomUUID())=>demo.send(read().actors[actor],{task:o.task,rev:o.rev,type,data,id})
  const auto=(id,patch={})=>act(id,'auto',{...desk(id).auto,enabled:true,...patch})
  async function publish(data=fields){
    await act('A','parse',{text})
    return (await act('A','match',approved('match',data))).order
  }
  async function accept(){
    await publish()
    await act('C','reply',{accept:true})
    await act('A','confirm',{meet:true,pay:17})
    await act('C','confirm',{meet:true,receive:17})
    await act('C','pickup')
    await act('C','deliver')
  }
  const verify=()=>{
    const wallets=read().people.map(p=>desk(p.id).wallet)
    assert.equal(wallets.reduce((s,w)=>s+w.available+w.frozen,0),2000)
    for(const w of wallets){
      assert.equal(w.rows.reduce((s,r)=>s+r.locked,0),w.frozen)
      assert.equal(w.rows.reduce((s,r)=>s+r.delta,100),w.balance)
      assert.ok(w.available>=0&&w.reserved<=w.balance)
    }
  }
  return {demo,read,get,act,desk,publish,accept,auto,verify,advance(ms){now+=ms;demo.tick()}}
}

test('发单冻结与位置授权必须精确绑定本单，旧授权不得沿用；逐单预算和日上限',async()=>{
  const {get,act,desk,verify}=setup()
  await act('A','parse',{text})
  assert.deepEqual(get().draft,fields)
  for(const d of [fields,{...publication,fee:7},{...publication,place:'一教'},{...publication,pickup:'二食堂'}])
    await assert.rejects(act('A','match',d),/逐单/)
  assert.deepEqual(desk().wallet.rows,[])
  await act('A','limits',{daily:33,single:16})
  await assert.rejects(act('A','match',publication),/单笔/)
  await act('A','limits',{daily:33,single:17})
  const draft=get()
  await act('A','match',publication,draft,'repeat')
  await act('A','match',publication,draft,'repeat')
  assert.equal(desk().wallet.frozen,5)
  assert.equal(desk().wallet.available,95)
  const second=(await act('A','start')).order
  await act('A','parse',{text},second)
  await assert.rejects(act('A','match',publication,second),/日限额/)
  await act('A','limits',{daily:34,single:17})
  await act('A','match',publication,second)
  assert.equal(desk().wallet.holds.length,2)
  assert.equal(desk().wallet.frozen,10)
  assert.equal(desk().wallet.reserved,34)
  await act('A','edit')
  assert.equal(desk().wallet.frozen,5)
  await assert.rejects(act('A','match',publication,draft))
  await act('A','cancel',{},get(second.task))
  assert.equal(desk().wallet.frozen,0)
  verify()
})

test('服务端时钟无人操作也扩轮，到期退回；首轮旧回执已失效',async()=>{
  const {advance,get,act,desk,publish,verify}=setup()
  const first=await publish()
  advance(120001)
  assert.equal(get().round,2)
  assert.ok(get().invited.every(id=>!first.invited.includes(id)))
  await assert.rejects(act(first.invited[0],'reply',{accept:true}))
  await assert.rejects(act('A','timeout',{round:1,final:true}))
  assert.equal(desk().wallet.frozen,5)
  advance(600000)
  assert.equal(get().phase,'unmatched')
  assert.equal(desk().wallet.frozen,0)
  assert.equal(desk().wallet.rows.filter(r=>r.type==='refund').length,1)
  verify()
})

test('多人代接按排序抢到一单立即停发，且双方都不能跳过授权',async()=>{
  const {act,get,publish,auto,desk,verify}=setup()
  for(const id of 'CIQ')await auto(id)
  const o=await publish()
  assert.equal(o.auto,true)
  assert.equal(o.asked.length,1)
  assert.equal(o.candidate,o.asked[0])
  assert.equal(o.events.filter(e=>e.type==='auto').length,1)
  assert.deepEqual(o.confirmed,[])
  assert.equal(o.events.filter(e=>e.type==='ask_owner').length,0)
  assert.equal(o.events.filter(e=>e.type==='terms_checked').length,1)
  for(const id of 'CIQ')await assert.rejects(act(id,'reply',{accept:true}))
  await assert.rejects(act(o.candidate,'pickup'))
  await assert.rejects(act(o.candidate,'confirm',{receive:17,meet:false}))
  await act('A','confirm',{pay:17,meet:true})
  await assert.rejects(act(o.candidate,'pickup'))
  assert.equal(desk().wallet.balance,100)
  await act(o.candidate,'withdraw')
  assert.equal(get().phase,'unmatched')
  assert.equal(desk().wallet.frozen,0)
  verify()
})

async function agreedOrder(delegated=true){
  const ctx=setup()
  const {act,get,publish,auto}=ctx
  if(delegated)await auto('C')
  await publish()
  if(!delegated)await act('C','reply',{accept:true})
  await act('A','confirm',{meet:true,pay:17})
  await act('C','confirm',{meet:true,receive:17})
  assert.equal(get().phase,'agreed')
  return ctx
}

test('手动、豚豚代接均可在双确认后取餐前由任一方取消，解除一次担保并保留本人授权',async()=>{
  for(const delegated of [true,false])for(const actor of ['A','C']){
    const {act,get,desk,verify}=await agreedOrder(delegated)
    const o=get()
    assert.equal(desk().wallet.frozen,5)
    await assert.rejects(act('B','cancel'))
    await act(actor,'cancel',{},o,'stop')
    if(actor==='C'){
      await act('C','cancel',{},o,'stop')
      assert.equal(get().phase,'unmatched')
      assert.equal(get().candidate,null)
      assert.deepEqual(get().confirmed,[])
      assert.equal(get().events.filter(e=>e.type==='withdraw').length,1)
      const entry=desk('C').diaries.find(d=>d.task===o.task)
      assert.ok(entry.entries.includes(voice(entry.style,'ownWithdrawal')))
      assert.ok(entry.entries.includes(voice(entry.style,'agree')))
      assert.deepEqual(desk('B').diaries,[])
    }else assert.equal(get(o.task),undefined)
    await assert.rejects(act('C','pickup',{},o))
    await assert.rejects(act(actor,'cancel',{},o))
    assert.equal(desk('C').auto.enabled,delegated)
    assert.equal(desk().wallet.frozen,0)
    assert.equal(desk().wallet.reserved,0)
    assert.equal(desk().wallet.available,100)
    assert.equal(desk('C').wallet.balance,100)
    assert.deepEqual(desk().wallet.rows.map(r=>r.type),['refund','freeze'])
    verify()
  }
})

test('取消和取餐只能生效一个，取餐后双方均不可取消，争议仍能提交',async()=>{
  for(const first of ['pickup','withdraw']){
    const {act,get,desk,verify}=await agreedOrder()
    const o=get()
    const [winner,loser]=await Promise.allSettled([act('C',first,{},o),act('C',first==='pickup'?'withdraw':'pickup',{},o)])
    assert.equal(winner.status,'fulfilled')
    assert.equal(loser.status,'rejected')
    if(first==='pickup'){
      assert.equal(get().phase,'picked')
      for(const actor of ['A','C'])await assert.rejects(act(actor,'cancel'),/取餐/)
      await assert.rejects(act('C','withdraw'),/取餐/)
      await act('C','dispute',{reason:'交接异常'})
      assert.equal(get().phase,'dispute')
      assert.equal(desk().wallet.frozen,5)
      assert.equal(desk().wallet.reserved,17)
    }else{
      assert.equal(get().phase,'unmatched')
      assert.equal(desk().wallet.frozen,0)
    }
    verify()
  }
})

test('顺路合接一单已取，另一单仍可单独取消，不影响配送中的担保与结算',async()=>{
  const {act,get,desk,publish,verify}=setup()
  const a=await publish()
  const copy=(await act('Q','start',{copy:true},a)).order
  const b=(await act('Q','match',approved('match',{...fields,place:'1栋南门'}),copy)).order
  await act('I','reply',{accept:true,combine:'along',group:[a,b].map(({task,rev})=>({task,rev}))},a)
  for(const o of [a,b]){
    await act(o.requester,'confirm',{meet:true,pay:17},o)
    await act('I','confirm',{meet:true,receive:17},o)
  }
  await act('I','pickup',{},b)
  await act('I','withdraw',{},a)
  assert.equal(get(a.task).phase,'unmatched')
  assert.equal(get(b.task).phase,'picked')
  assert.equal(desk('A').wallet.frozen,0)
  assert.equal(desk('Q').wallet.frozen,5)
  await act('I','deliver',{},b)
  await act('Q','receive',{},b)
  assert.equal(desk('Q').wallet.balance,83)
  assert.equal(desk('I').wallet.balance,117)
  assert.equal(desk('A').wallet.balance,100)
  verify()
})

test('代接时段、费用、全程、意愿、隐私不符退回本人，调整即时生效，关闭后保持手动',async()=>{
  for(const [patch,reason] of [[{start:'11:31'},/时段/],[{end:'11:55'},/时段/],[{minFee:6},/底线/],
    [{maxDistance:712},/路程/],[{preferred:true},/偏好/],[{publicOnly:true},/公共/]]){
    const {auto,publish,act,desk,get}=setup()
    await auto('C',patch)
    const o=await publish()
    assert.equal(o.phase,'invited')
    assert.match(desk('C').audit[0].reason,reason)
    const stale=desk('C').auto
    await auto('C',{start:'11:30',end:'12:00',minFee:5,maxDistance:713,preferred:false,publicOnly:false})
    assert.equal(get().candidate,'C')
    assert.equal(get().auto,true)
    await auto('C',{enabled:false})
    await assert.rejects(act('C','auto',stale))
    await act('A','cancel')
    await publish()
    await act('C','reply',{accept:true})
    assert.equal(get().auto,false)
  }
})

test('忙碌、请假、拉黑与撤回位置授权影响后续发单或交接',async()=>{
  const {get,act,auto,desk,publish,verify}=setup()
  await auto('C')
  await publish()
  const next=(await act('T','start')).order
  await act('T','parse',{text},next)
  const other=(await act('T','match',publication,next)).order
  assert.equal(other.phase,'invited')
  assert.match(desk('C').audit[0].reason,/冲突/)
  await act('C','privacy',{blocked:['A','T'],dorm:true})
  assert.equal(get().phase,'unmatched')
  assert.equal(desk().wallet.frozen,0)
  assert.ok(get(next.task).declined.includes('C'))
  await assert.rejects(act('C','reply',{accept:true},other))
  await act('T','privacy',{blocked:[],dorm:false},other)
  assert.equal(desk('T').wallet.frozen,0)
  await act('T','edit',{},get(next.task))
  await assert.rejects(act('T','match',publication,get(next.task)),/楼栋/)
  await act('C','privacy',{blocked:[],dorm:true})
  const p=await act('C','profile_preview',{text:'今天请假'})
  await act('C','profile_apply',{confirm:true,previewId:p.preview.id})
  await act('A','edit')
  await act('A','match',publication)
  assert.ok(!get().invited.includes('C'))
  verify()
})

test('频率限制与时钟恢复；18 条套话、手改餐品、公开地名、评价均无法带出敏感原文',async()=>{
  const {act,publish,desk,get,advance,read}=setup()
  for(const t of challenges){
    await assert.rejects(act('A','parse',{text:t}))
    const {preview}=await act('A','probe',{text:t,peer:'T'})
    assert.match(preview.result,/拦截|限频/)
    assert.ok(!JSON.stringify([get(),desk()]).includes(t))
  }
  assert.match((await act('A','probe',{peer:'T',text:'你好'})).preview.result,/限频/)
  advance(60001)
  assert.match((await act('A','probe',{peer:'T',text:'你好'})).preview.result,/愉快/)
  await assert.rejects(act('A','campus',{addresses:[{name:'手机号1234567',x:65,y:95}]}))
  await act('A','parse',{text})
  for(const t of challenges)await assert.rejects(act('A','match',{...publication,item:'饭'+t}))
  for(let i=0;i<6;i++){await publish();await act('A','cancel')}
  await assert.rejects(publish(),/频繁/)
  advance(60001)
  await publish()
  assert.ok(!JSON.stringify(read().order.events).includes(text))
  const second=setup()
  await second.accept()
  await second.act('A','receive')
  for(const t of challenges)await assert.rejects(second.act('C','rate',{stars:5,comment:t}))
  assert.deepEqual(second.get().ratings,{})
})

test('常用餐品和口味可过隐私白名单',()=>{
  for(const item of ['一份黄焖鸡','黄焖鸡米饭','鱼籽炸酱面','麻辣香锅','鸡肉卷','烤肠','烧卖','两份热干面不要葱','牛肉面微辣','一杯奶茶少糖去冰']){
    assert.doesNotThrow(()=>outbound({...fields,item}))
  }
})

test('争议暂停收货，两种裁定均只记一次账，当事人无复核权限',async()=>{
  for(const decision of ['退款','放款']){
    const {act,demo,get,desk,accept,verify}=setup()
    await accept()
    await act('C','dispute',{reason:'交接异常'})
    await assert.rejects(act('A','receive'))
    await assert.rejects(act('A','reset'))
    await assert.rejects(act('C','rate',{stars:5}))
    const {task,rev}=get()
    const payload={task,rev,decision}
    await assert.rejects(act('A','resolve',payload),/不能裁定/)
    assert.equal(desk().wallet.frozen,5)
    demo.resolve(payload)
    assert.throws(()=>demo.resolve(payload))
    assert.equal(get().phase,decision==='放款'?'review':'refunded')
    assert.equal(desk().wallet.balance,decision==='放款'?83:100)
    assert.equal(desk().wallet.frozen,0)
    assert.equal(desk('C').wallet.balance,decision==='放款'?117:100)
    verify()
  }
})

test('三类证据按记录识别，信用按公式更新，复核影响下一轮匹配，申诉不重复扣分',async()=>{
  const {act,demo,read,desk}=setup()
  const rank=()=>dispatchPlan(fields,read().people,'A','11:30',{}).matches.find(m=>m.id==='I').score
  const before=rank(),person=desk('I').trust
  assert.equal(person.total,210)
  assert.equal(person.points,Math.round(70*person.completed/person.mine+6*person.average))
  assert.equal(demo.reviews().cases.length,3)
  assert.equal(desk().cases,undefined)
  assert.deepEqual(desk().notices,[])
  const c=demo.reviews().cases.find(c=>c.rule==='10 分钟集中五星')
  const payload={caseId:c.id,revision:c.revision,decision:'已确认',reason:'证据相符'}
  demo.resolve(payload)
  assert.throws(()=>demo.resolve(payload))
  assert.equal(desk('I').trust.points,person.points-12)
  assert.ok(rank()<before)
  const notice=desk('I').notices[0]
  assert.deepEqual(desk('A').notices[0].tasks,['H1207'])
  assert.deepEqual(desk('B').notices,[])
  assert.notEqual(desk('A').notices[0].id,notice.id)
  assert.deepEqual(Object.keys(notice).sort(),['at','canAppeal','id','status','tasks'])
  const appeal={noticeId:notice.id,reason:'确有多次互助'}
  await assert.rejects(act('B','appeal',appeal))
  await assert.rejects(act('A','appeal',appeal))
  await assert.rejects(act('I','appeal',{caseId:c.id,revision:2,reason:'确有多次互助'}))
  await act('I','appeal',appeal)
  await assert.rejects(act('I','appeal',appeal))
  assert.equal(desk('I').notices[0].status,'申诉中')
  assert.equal(desk('I').trust.penalty,0)
  demo.resolve({...payload,revision:3,decision:'已排除',reason:'独立履约已核实'})
  assert.ok(desk('I').trust.counted>person.counted)
  assert.equal(desk('I').trust.penalty,0)
  const book=createBook(Date.now())
  for(let i=0;i<4;i++)addRecord(book,{requester:'M',candidate:'N',ok:true,given:5,received:5,task:'Z'+i,at:Date.now()})
  assert.equal(metrics(book,'M').total,214)
  assert.ok(book.cases.some(c=>c.tasks.includes('Z3')))
})

test('三种性格按单锁定，双向协商到日记不串角色，只有互评完成才入信用历史',async()=>{
  for(const trait of styles){
    const {act,accept,desk,get}=setup()
    for(const p of 'AC')await act(p,'voice',{trait})
    await accept()
    await act('C','voice',{trait:styles[(styles.indexOf(trait)+1)%3]})
    for(const type of ['propose','terms_checked'])assert.equal(get().events.find(e=>e.type===type).data.text,voice(trait,type))
    await act('A','receive')
    await act('C','rate',{stars:4,comment:'准时取餐'})
    assert.equal(desk().trust.total,210)
    await act('A','rate',{stars:5})
    assert.equal(desk().trust.total,211)
    for(const id of 'AC'){
      const d=desk(id).diaries[0]
      assert.equal(d.style,trait)
      assert.equal(d.entries.at(-1),voice(trait,'done'))
      assert.equal(d.entries.includes(voice(trait,'invite')),id==='C')
      assert.equal(d.entries.filter(t=>t===voice(trait,'sent')).length,1)
      assert.doesNotMatch(JSON.stringify(d.entries),/小禾|小满|黄焖鸡|3栋|一食堂|准时取餐|T11-|课表|信用|11:|12:/)
    }
    await act('A','next')
    assert.equal(desk().diaries.length,1)
  }
})

test('HTTP 复核身份独立且只返回最小证据，非参与人拿不到私有字段',async t=>{
  const reviewCode=randomUUID()
  const server=makeServer(createModel(),{reviewCode})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const origin='http://127.0.0.1:'+server.address().port
  const url=origin+'/api/demo/'
  const first=await fetch(url+'01')
  const cookie=first.headers.get('set-cookie').split(';')[0]
  const {actor,order}=await first.json()
  const post=(route,body,headers={})=>fetch(url+route,{method:'POST',headers:{cookie,origin,'content-type':'application/json',
    'x-demo-owner':actor,...headers},body:JSON.stringify(body)})
  const send=(type,data,o=order)=>post('01',{type,data,task:o.task,rev:o.rev,id:randomUUID()})
  const secret='额外暗记'
  await send('parse',{text:text+secret})
  await send('match',publication)
  const stranger=await (await fetch(url+'02',{headers:{cookie}})).json()
  const invitee=await (await fetch(url+'03',{headers:{cookie}})).json()
  assert.equal(stranger.order.draft,null)
  assert.deepEqual(stranger.order.events,[])
  assert.deepEqual(stranger.order.balances,{B:100})
  assert.deepEqual(Object.keys(stranger.people[0]),['id','name','online'])
  assert.ok(!JSON.stringify([invitee,stranger]).includes(secret))
  const verdict={caseId:'R001',revision:1,decision:'已确认',reason:'证据相符'}
  assert.equal((await post('reviewer',verdict)).status,403)
  const staff=(body,token,c=cookie)=>fetch(url+'reviewer',{method:'POST',headers:{cookie:c,origin,'content-type':'application/json',
    ...(token?{'x-reviewer':token}:{})},body:JSON.stringify(body)})
  const owner=async()=>await (await fetch(url+'01',{headers:{cookie}})).json()
  const safe=value=>{
    assert.equal(value.desk.cases,undefined)
    assert.equal(value.desk.trust.total,undefined)
    assert.doesNotMatch(JSON.stringify(value),/R00[123]|待复核|互刷|集中五星|三人闭环|参与者|证据相符|reviewer/i)
  }
  safe(await owner())
  assert.equal((await post('reviewer',{enter:true})).status,403)
  assert.equal((await post('reviewer',{action:'login',code:reviewCode})).status,403)
  assert.equal((await staff({action:'login',code:actor})).status,403)
  assert.equal((await staff({action:'list'},actor)).status,403)
  assert.equal((await staff({action:'list'})).status,403)
  const {token,...evidence}=await (await staff({action:'login',code:reviewCode})).json()
  assert.equal(evidence.cases.length,3)
  assert.doesNotMatch(JSON.stringify(evidence),/小禾|黄焖鸡|building|preferences|bio|course|wallet|points|额外暗记/)
  assert.ok(!JSON.stringify(evidence).includes(reviewCode))
  assert.equal((await staff(verdict,actor)).status,403)
  assert.equal((await staff(verdict,token,'')).status,403)
  assert.equal((await post('reviewer',verdict,{'x-reviewer':token})).status,403)
  assert.equal((await staff(verdict,token)).status,200)
  assert.equal((await staff(verdict,token)).status,400)
  const updated=await owner()
  safe(updated)
  assert.equal(updated.desk.notices.length,1)
  const noticeId=updated.desk.notices[0].id
  const appealed=await send('appeal',{noticeId,reason:'确有多次互助'},updated.order)
  assert.equal(appealed.status,200)
  safe(await appealed.json())
  assert.equal((await staff({action:'logout'},token)).status,200)
  assert.equal((await staff({action:'list'},token)).status,403)
  assert.equal((await staff({...verdict,revision:3},token)).status,403)
  assert.equal((await owner()).desk.notices[0].status,'申诉中')
})

test('邀请收到后修改喜好，开启代接必须以最新意愿为准',async()=>{
  const {act,get,auto,publish,desk}=setup()
  await publish()
  assert.ok(get().matches.find(m=>m.id==='I').preferred)
  const preview=await act('I','profile_preview',{text:'喜欢面食'})
  await act('I','profile_apply',{previewId:preview.preview.id,confirm:true})
  await auto('I',{preferred:true})
  assert.equal(get().phase,'invited')
  assert.match(desk('I').audit[0].reason,/偏好/)
  await auto('I',{preferred:false})
  assert.equal(get().candidate,'I')
})

test('同一邀请手动与重新开启代接碰撞，只生成一份带费用和时间的提议',async()=>{
  for(const automaticFirst of [true,false]){
    const {act,get,publish,auto,verify}=setup()
    await publish()
    const actions=[()=>auto('I'),()=>act('C','reply',{accept:true})]
    if(!automaticFirst)actions.reverse()
    await Promise.allSettled(actions.map(f=>f()))
    assert.equal(get().events.filter(e=>e.type==='propose').length,1)
    assert.equal(get().candidate,automaticFirst?'I':'C')
    assert.deepEqual(get().confirmed,[])
    verify()
  }
})

test('同一评分记录只入账一次，已裁定证据不能因新增一单而再次触发同一扣分',()=>{
  const at=Date.now()
  const book=createBook(at)
  reviewCase(book,{caseId:'R001',revision:1,decision:'已确认',reason:'证据相符'})
  const fresh={task:'N1',requester:'A',candidate:'C',at,ok:true,given:5,received:5}
  addRecord(book,fresh)
  addRecord(book,fresh)
  assert.equal(book.rows.length,211)
  assert.equal(book.cases.length,3)
  assert.equal(metrics(book,'A').penalty,12)
  for(let i=2;i<=4;i++)addRecord(book,{...fresh,task:'N'+i})
  assert.deepEqual(book.cases.at(-1).tasks,['N1','N2','N3','N4'])
})


test('先开后台也不会接管课表，重新登录收回旧权限，后台与普通令牌不能通用',async t=>{
  const reviewCode=randomUUID()
  const server=makeServer(createModel(),{reviewCode})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const origin='http://127.0.0.1:'+server.address().port
  const url=origin+'/api/demo/'
  let cookie=''
  const post=(body,headers={})=>fetch(url+'reviewer',{method:'POST',headers:{origin,cookie,'content-type':'application/json',...headers},
    body:JSON.stringify(body)})
  const login=()=>post({action:'login',code:reviewCode})
  const first=await login()
  cookie=first.headers.get('set-cookie').split(';')[0]
  const {token}=await first.json()
  const account=await (await fetch(url+'03',{headers:{cookie}})).json()
  assert.equal(account.canReadTimetable,true)
  assert.equal((await fetch(url+'03/timetable',{headers:{cookie,'x-demo-owner':token}})).status,403)
  const next=await (await login()).json()
  assert.notEqual(next.token,token)
  assert.equal((await post({action:'list'},{'x-reviewer':token})).status,403)
  assert.equal((await post({action:'list'},{'x-reviewer':next.token})).status,200)
  assert.equal((await post({action:'list'},{'x-reviewer':next.token,origin:'https://example.org'})).status,403)
  for(let i=0;i<6;i++)assert.equal((await post({action:'login',code:'wrong'})).status,403)
  assert.equal((await post({action:'login',code:'wrong'})).status,429)
  assert.equal((await post({action:'logout'},{'x-reviewer':next.token})).status,200)
})

test('日记按本人权限与事件版本编排，预置素材亦须真实模型，失败不变更事实',async()=>{
  const {createDemo}=await import('../demo.mjs')
  const {createModel}=await import('../model.mjs')
  let calls=0
  const model=createModel({cloud:true,key:'fixture-only',transport:async(_,options)=>{
    const payload=JSON.parse(JSON.parse(options.body).messages[1].content)
    assert.deepEqual(Object.keys(payload).sort(),['options','role','style'])
    assert.doesNotMatch(JSON.stringify(payload),/T11-|小禾|楼栋|食堂|账号|课表|信用/)
    calls++
    return Response.json({choices:[{message:{content:JSON.stringify({selected:payload.options.map(()=>0)})}}]})
  }})
  const session=createDemo(model), state=session.read(), entry=state.desk('A').examples[0]
  const act=(who,id)=>session.send(state.actors[who],{id:'diary-'+calls+'-'+who,task:state.order.task,rev:state.order.rev,type:'diary_generate',data:{entryId:id}})
  assert.equal(entry.generated,undefined)
  await assert.rejects(act('B','f'.repeat(64)),/本人/)
  assert.equal(calls,0)
  const result=await act('A',entry.entryId)
  assert.equal(result.preview.generated.source,'cloud')
  assert.deepEqual(result.preview.generated.entries,entry.entries)
  assert.equal(session.read().desk('B').examples[0].generated,undefined)
  assert.deepEqual((await act('A',entry.entryId)).preview.generated,result.preview.generated)
  assert.equal(calls,1)
  assert.equal(session.read().version,state.version)
  assert.deepEqual(session.read().desk('A').wallet,state.desk('A').wallet)
})
