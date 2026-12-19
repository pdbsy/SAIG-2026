import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createDemo} from '../demo.mjs'
import {createModel} from '../model.mjs'
import {replay} from '../rounds.mjs'

test('十单试派使用同一组虚构需求，轮次和代接数量由每人实际应答计算',async()=>{
  const {manual,assisted}=await replay()
  assert.deepEqual(manual.rows.map(o=>o.text),assisted.rows.map(o=>o.text))
  assert.equal(new Set(manual.rows.map(o=>o.item)).size,10)
  assert.equal(manual.automatic,0)
  assert.ok(assisted.automatic>0)
  assert.ok(assisted.rows.some(o=>!o.accepted))
  for(const group of [manual,assisted]){
    const ok=group.rows.filter(o=>o.accepted)
    assert.equal(group.rows.length,10)
    assert.equal(group.accepted,ok.length)
    assert.equal(group.automatic,ok.filter(o=>o.auto).length)
    assert.equal(group.meanAll,group.rows.reduce((s,r)=>s+r.rounds.length,0)/10)
    assert.equal(group.meanAccepted,Number((ok.reduce((s,r)=>s+r.rounds.length,0)/ok.length).toFixed(2)))
    assert.ok(group.meanAccepted<=3)
    assert.ok(group.maxAsked<=3)
    assert.ok(group.rows.some(o=>o.rounds.length>1))
    for(const o of group.rows){
      assert.ok(o.rounds.every(r=>r.length>0&&r.length<=3))
      const replies=o.rounds.flat()
      assert.equal(new Set(replies.map(r=>r.name)).size,replies.length)
      const accepted=replies.filter(r=>['授权代接','本人接单'].includes(r.outcome))
      assert.equal(accepted.length,Number(o.accepted))
      if(o.accepted)assert.equal(accepted[0].outcome,o.auto?'授权代接':'本人接单')
    }
  }
})

test('执行试派不会调用云端、修改当前邀请或占用演示钱包，返回结果相互独立',async()=>{
  const session=createDemo(createModel({cloud:true,key:'local-test',transport:()=>assert.fail('不能调用外部服务')}))
  const state=session.read()
  const {task,rev}=state.order
  const snapshot=structuredClone({order:state.order,desk:state.desk('A'),version:state.version})
  const trial=id=>session.send(state.actors.A,{task,rev,type:'rounds',data:{},id})
  const [first,second]=await Promise.all([trial('one'),trial('two')])
  assert.deepEqual(first.preview,second.preview)
  first.preview.manual.rows.length=0
  assert.equal(second.preview.manual.rows.length,10)
  const after=session.read()
  assert.deepEqual({order:after.order,desk:after.desk('A'),version:after.version},snapshot)
  assert.equal(JSON.stringify(second.preview).includes(task),false)
})

const noodle='从一食堂带一份热干面，12:00 前送到二教，餐费 8 积分，跑腿费 3 积分。'
const late='从二食堂带一份面，11:40 前送到3栋南门，餐费 8 积分，跑腿费 3 积分。'

test('现场出题按用户原话重算，逐轮说明，手动与代接使用同一批输入',async()=>{
  let calls=0
  const parser=createModel()
  const session=createDemo(createModel({cloud:true,key:'local-test',transport:async(url,options)=>{
    calls++
    const source=JSON.parse(JSON.parse(options.body).messages[1].content).text
    return Response.json({choices:[{message:{content:JSON.stringify(await parser.parse(source))}}]})
  }}))
  const before=session.read()
  const {task,rev}=before.order
  const cash=structuredClone(before.desk('A').wallet)
  const texts=Array.from({length:10},(_,i)=>noodle.replace('跑腿费 3','跑腿费 '+i))
  texts[0]=late
  const {preview}=await session.send(before.actors.A,{task,rev,id:'live',type:'rounds',data:{texts}})
  for(const group of [preview.assisted,preview.manual]){
    assert.deepEqual(group.rows.map(row=>row.text),texts)
    assert.equal(group.rows[0].rounds.length,0)
    assert.ok(group.rows[1].rounds.length)
    for(const row of group.rows){
      for(const round of row.rounds){
        assert.ok(round.length>0&&round.length<=3)
        for(const who of round){
          assert.match(who.reason,/已计信用|未通过接单方筛选/)
          assert.deepEqual(Object.keys(who).sort(),['name','outcome','reason'])
        }
      }
    }
  }
  assert.equal(calls,10)
  assert.deepEqual(session.read().desk('A').wallet,cash)
  assert.equal(session.read().version,before.version)
  assert.equal(session.read().order.task,task)
  assert.notEqual((await replay()).manual.rows[0].text,late)
})

test('现场试派没有符合条件的人时，不伪造成功率与平均轮数',async()=>{
  for(const group of Object.values(await replay([late]))){
    assert.equal(group.maxAsked,0)
    assert.equal(group.meanAccepted,null)
    assert.equal(group.accepted,0)
    assert.equal(group.meanAll,0)
    assert.deepEqual(group.rows[0].rounds,[])
  }
})

test('现场试派限制条数、识别错行、检查隐私和金额，允许原地纠正',async()=>{
  for(const texts of [[],null,{},'非数组',Array(11).fill(noodle)]){
    await assert.rejects(replay(texts),/1 到 10/)
  }
  await assert.rejects(replay([noodle,'从一食堂带面，12点前送到二教。']),/第 2 条.*餐费、跑腿费/)
  await assert.rejects(replay([noodle+'请转告手机号']),/隐私或敏感内容/)
  await assert.rejects(replay([noodle.replace('餐费 8','餐费 49')]),/单笔上限/)
  await assert.rejects(replay([noodle+'\n'+late]),/每行一条/)
  await assert.rejects(replay(['叶'.repeat(241)]),/240 字/)
  assert.equal((await replay([noodle])).assisted.accepted,1)
})
