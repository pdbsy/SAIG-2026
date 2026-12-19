import {approved} from './approval.mjs'
// Local-only HTTP load test. The target is always our own ephemeral mock server.
import { Agent, request } from 'node:http'
import { once } from 'node:events'
import { Worker, isMainThread, parentPort } from 'node:worker_threads'
import { setTimeout as pause } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { makeServer } from '../server.mjs'
import { createModel } from '../model.mjs'

const sample='帮我从一食堂带一份番茄饭，今天中午 12 点前送到 3 栋南门。餐费 12 积分，跑腿给 3 积分。'
const parallel=(n,fn)=>Promise.all(Array.from({length:n},(_,i)=>fn(i)))
const round=x=>Number(x.toFixed(2))
const pct=(times,p)=>round([...times].sort((a,b)=>a-b)[Math.ceil(times.length*p)-1])
async function run(label,scenario) {
  const worker=new Worker(new URL(import.meta.url),{env:{}})
  const agent=new Agent({keepAlive:true,maxSockets:128,maxFreeSockets:128})
  try {
    const [port]=await once(worker,'message')
    const base='http://127.0.0.1:'+port
    const durations=[],status={}
    let start
    const measure=()=>{durations.length=0;for(const k of Object.keys(status))delete status[k];start=performance.now()}
    function http(who,cookie,token,command) {
      const path='/api/demo/'+String(who.charCodeAt(0)-64).padStart(2,'0')
      const headers=cookie?{cookie}:{}
      if(command) Object.assign(headers,{origin:base,'x-demo-owner':token,'content-type':'application/json'})
      const t=performance.now()
      return new Promise((resolve,reject)=>{
        const req=request(base+path,{method:command?'POST':'GET',headers,agent,signal:AbortSignal.timeout(5000)},res=>{
          let body=''
          res.setEncoding('utf8')
          res.on('data',chunk=>body+=chunk)
          res.on('error',reject)
          res.on('end',()=>{
            try {
              const data=JSON.parse(body)
              durations.push(performance.now()-t)
              const code=res.statusCode
              status[code]=(status[code]??0)+1
              if(code===200) {
                assert.equal(data.mode,'mock')
                assert.equal(data.account,who)
              }
              resolve({code,data,cookie:res.headers['set-cookie']?.[0].split(';')[0]})
            } catch(e){reject(e)}
          })
        })
        req.on('error',reject)
        req.end(command?JSON.stringify(command):undefined)
      })
    }
    async function session() {
      const first=await http('A')
      assert.equal(first.code,200)
      const {cookie}=first
      const actors={A:first.data.actor}
      let order=first.data.order, seq=0
      async function get(who='A') {
        const res=await http(who,cookie)
        assert.equal(res.code,200)
        assert.equal(res.data.order.task,order.task,'会话在读取时丢失')
        actors[who]=res.data.actor
        return res.data
      }
      await Promise.all([get('B'),get('C'),get('D')])
      const post=(who,type,data={},id='n'+(++seq),rev=order.rev)=>
        http(who,cookie,actors[who],{task:order.task,rev,id,type,data:approved(type,data)})
      async function step(...args) {
        const res=await post(...args)
        assert.equal(res.code,200,args[1]+' '+(res.data.error||res.code))
        if(!['reset','next'].includes(args[1])) assert.equal(res.data.order.task,order.task)
        return order=res.data.order
      }
      async function prepare(payer='A',helper='C') {
        // /01's agent refuses F1 pickup. Use F2 when /01 is the helper.
        const {draft}=await step(payer,'parse',{text:helper==='A'?sample.replace('一食堂','二食堂'):sample})
        assert.equal(draft.meal+draft.fee,15)
        const pushed=await step(payer,'match',draft)
        assert.equal(pushed.events.filter(e=>e.type==='invite').length,3)
        while(!order.invited.includes(helper)&&order.phase==='invited'){
          for(const who of order.invited){
            await get(who)
            await step(who,'reply',{accept:false})
            order=(await get(payer)).order
          }
        }
        assert.ok(order.invited.includes(helper))
        assert.equal((await step(helper,'reply',{accept:true})).phase,'confirm')
      }
      async function deliver(payer='A',helper='C') {
        await prepare(payer,helper)
        await step(payer,'confirm',{pay:15,meet:true})
        await step(helper,'confirm',{receive:15,meet:true})
        assert.equal((await step(helper,'pickup')).phase,'picked')
        verifyDelivery(await step(helper,'deliver'))
      }
      async function complete() {
        const [payer,helper]=(await get()).order.balances.A===100?['A','C']:['C','A']
        await deliver(payer,helper)
        await step(payer,'receive')
        await step(helper,'rate',{stars:4})
        await step(payer,'rate',{stars:5})
        verifyDone((await get()).order)
      }
      return {get,post,step,prepare,deliver,complete}
    }
    measure()
    const details=await scenario({session,measure,newVisitor:()=>http('A')})
    const ms=performance.now()-start
    console.log(JSON.stringify({label,...details,requests:durations.length,status,ms:round(ms),
      rps:round(durations.length*1000/ms),p50ms:pct(durations,.5),p95ms:pct(durations,.95),p99ms:pct(durations,.99)}))
  } finally {
    agent.destroy()
    await worker.terminate()
  }
}
function verifyDelivery(o) {
  assert.equal(o.phase,'delivered')
  assert.equal(o.confirmed.length,2)
  assert.equal(Object.keys(o.balances).length,1)
  assert.equal(Object.values(o.balances)[0],o.requester==='A'?100:85)
  assert.ok(!o.events.some(e=>e.type==='transfer'))
}
function verifyPayment(o) {
  assert.deepEqual(o.balances,{A:o.requester==='A'?85:100})
  for(const [type,n] of Object.entries({confirm:2,pickup:1,deliver:1,receive:1,transfer:1}))
    assert.equal(o.events.filter(e=>e.type===type).length,n)
}
function verifyDone(o) {
  verifyPayment(o)
  assert.equal(o.phase,'done')
  assert.equal(o.events.filter(e=>e.type==='rate').length,2)
  assert.deepEqual([o.ratings.A.target,o.ratings.C.target,o.ratings[o.requester].stars,o.ratings[o.candidate].stars],['C','A',5,4])
}
async function main(){
  for(const clients of [1,8,32,64]) await run('orders',async({session,measure})=>{
    const group=await parallel(clients,session)
    await group[0].complete()
    await group[0].step('A','next')
    const orders=[],cycles=8
    measure()
    await Promise.all(group.map(async s=>{
      for(let i=0;i<cycles;i++){
        const t=performance.now()
        await s.complete()
        orders.push(performance.now()-t)
        await s.step('A','next')
      }
    }))
    return {clients,completed:orders.length,orderP95ms:pct(orders,.95)}
  })
  await run('same-order',async({session,measure})=>{
    const cycles=10
    const sessions=await parallel(cycles,session)
    measure()
    for(let i=0;i<cycles;i++) {
      const s=sessions[i]
      await s.prepare()
      const invalid=[['B','confirm',{receive:15,meet:true}],['A','confirm',{pay:15,meet:false}],
        ['A','receive'],['C','deliver'],['A','confirm',{pay:15,meet:true},undefined,0]]
      await parallel(40,async j=>assert.equal((await s.post(...invalid[j%invalid.length])).code,400))
      const burst=async(who,type,data={},same=true)=>{
        const responses=await parallel(32,()=>s.post(who,type,data,same?who+type:undefined))
        assert.equal(responses.filter(r=>r.code===200).length,same?32:1)
        assert.ok(responses.every(r=>[200,400].includes(r.code)))
      }
      await Promise.all([burst('A','confirm',{pay:15,meet:true}),burst('C','confirm',{receive:15,meet:true})])
      assert.equal((await s.post('C','deliver')).code,400)
      await burst('C','pickup',{},i%2===0)
      await burst('C','deliver',{},false)
      verifyDelivery((await s.get()).order)
      await burst('A','receive',{},i%2===0)
      await Promise.all([burst('C','rate',{stars:4}),burst('A','rate',{stars:5})])
      verifyDone((await s.get()).order)
      await s.step('A','next')
    }
    return {completed:cycles,receiptSubmissions:cycles*32,transfers:cycles}
  })
  await run('simultaneous-accept',async({session,measure})=>{
    const cycles=20
    let replies=0
    measure()
    for(let i=0;i<cycles;i++){
      const s=await session()
      const {draft}=await s.step('A','parse',{text:sample})
      const {invited}=await s.step('A','match',draft)
      assert.equal(invited.length,3)
      for(const who of invited){
        const inbox=(await s.get(who)).order
        assert.deepEqual(inbox.invited,[who])
        assert.equal(inbox.events.length,1)
        assert.equal(inbox.events[0].type,'ask_owner')
      }
      const outcomes=await Promise.all(invited.map(who=>s.post(who,'reply',{accept:true})))
      replies+=outcomes.length
      assert.equal(outcomes.filter(r=>r.code===200).length,1)
      assert.equal(outcomes.filter(r=>r.code===400).length,invited.length-1)
      const {order:o}=await s.get()
      assert.equal(o.candidate,invited[outcomes.findIndex(r=>r.code===200)])
      assert.equal(o.phase,'confirm')
      assert.equal(o.events.filter(e=>e.type==='propose').length,1)
      assert.equal(o.confirmed.length,0)
      await s.step('A','reset')
    }
    return {replies,accepted:cycles}
  })
  await run('capacity',async({session,newVisitor,measure})=>{
    const group=await parallel(64,session)
    await Promise.all(group.map(s=>s.deliver()))
    measure()
    const visitors=await parallel(16,newVisitor)
    const receipts=await Promise.all(group.map(s=>s.post('A','receive')))
    for(const r of receipts) {
      assert.ok([200,409].includes(r.code))
      if(r.code===200) verifyPayment(r.data.order)
    }
    const lost=receipts.filter(r=>r.code===409).length
    assert.equal(lost,0)
    assert.ok(visitors.every(r=>r.code===503))
    await group[0].step('A','rate',{stars:5})
    await group[0].step('C','rate',{stars:5})
    assert.equal((await newVisitor()).code,200)
    return {pending:64,newAccepted:visitors.filter(r=>r.code===200).length,lost}
  })
  await run('poll',async({session,measure})=>{
    const s=await session()
    await s.deliver()
    measure()
    const t=performance.now()
    for(let i=0;i<10;i++) {
      await parallel(20,async j=>{
        const id=String.fromCharCode(65+j)
        const {order}=await s.get(id)
        if(id==='A'||id==='C') verifyDelivery(order)
        else {
          assert.equal(order.phase,'idle')
          assert.equal(order.draft,null)
          assert.equal(order.terms,null)
          assert.deepEqual(order.confirmed,[])
          assert.deepEqual(order.events,[])
        }
      })
      await pause(Math.max(0,t+(i+1)*1000-performance.now()))
    }
    return {accounts:20,rounds:10}
  })
}
if(isMainThread) await main()
else {
  const server=makeServer(createModel({transport:()=>assert.fail('no cloud')}))
  server.listen(0,'127.0.0.1',()=>parentPort.postMessage(server.address().port))
}
