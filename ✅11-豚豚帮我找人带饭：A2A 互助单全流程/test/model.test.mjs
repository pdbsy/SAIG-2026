import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createModel } from '../model.mjs'

test('云端只接收虚构需求，拒绝凭据形态和无关结果，缺项、错误类型与无效时间统一留空',async()=>{
  let calls=0
  const model=createModel({cloud:true,key:'test-only',transport:async()=>{
    const card=++calls===1?{item:'  一份炒饭 ',deadline:'25:80',pickup:[],meal:'12',fee:-1,confirmed:true}:{confirmed:true}
    return Response.json({choices:[{message:{content:'```json\n'+JSON.stringify(card)+'\n```'}}]})
  }})
  await assert.rejects(model.parse('帮我买饭 k-cnact-'+ 'f'.repeat(32)+'-'+'d'.repeat(64)),/虚拟/)
  assert.equal(calls,0)
  assert.deepEqual(await model.parse('带一份炒饭'),{item:'一份炒饭',pickup:null,place:null,deadline:null,meal:null,fee:null})
  await assert.rejects(model.parse('带一份炒饭'),/无效/)
})

test('默认即使有密钥参数也只走模拟响应，缺项留给主人补充',async()=>{
  const model=createModel({key:'fake',transport:()=>assert.fail('禁止联网')})
  assert.equal(model.mode,'mock')
  const card=await model.parse('从二食堂带一份牛肉面，11:50前送到5栋西门，餐费 18 积分')
  assert.deepEqual(card,{item:'一份牛肉面',pickup:'二食堂',place:'5栋西门',meal:18,fee:null,deadline:'11:50'})
  assert.equal((await model.parse('带饭，跑腿费 -3 积分')).fee,null)
  assert.equal((await model.parse('餐费 12.5 积分')).meal,null)
  const free=await model.parse('从二食堂买两份热干面，12点05分前送到三栋，餐费共16积分，免跑腿费。')
  assert.deepEqual(free,{item:'两份热干面',pickup:'二食堂',place:'三栋',deadline:'12:05',meal:16,fee:0})
  assert.equal((await model.parse('帮我带饭，跑腿费待定。')).fee,null)
  assert.equal((await model.parse('帮我带饭，跑腿费0积分。')).fee,0)
})
test('云端需显式打开并配置凭据，模拟传输验证兼容接口，模型不能返回授权',async()=>{
  assert.throws(()=>createModel({cloud:true}),/SAIG_API_KEY/)
  const result={item:'一份饭',pickup:'食堂',place:null,meal:15,fee:0,deadline:'12:00',confirmed:true}
  const requests=[]
  const model=createModel({cloud:true,key:'test-only',name:'qwen4-max',transport:async(url,options)=>{
    requests.push({url,options})
    return Response.json({choices:[{message:{content:JSON.stringify(requests.length===1?result:{text:'这会儿方便帮忙带饭吗？'})}}]})
  }})
  const draft=await model.parse('带饭')
  assert.equal(draft.meal,15)
  assert.equal(draft.fee,0)
  assert.equal(draft.confirmed,undefined)
  assert.equal(await model.dialogue('invite',{trait:'活泼',item:'一份饭'}),'这会儿方便帮忙带饭吗？')
  for(const {url,options} of requests) {
    assert.equal(url,'https://llm.markyin.com/v1/chat/completions')
    assert.equal(options.method,'POST')
    assert.equal(options.headers.Authorization,'Bearer test-only')
    assert.equal(JSON.parse(options.body).model,'qwen4-max')
  }
})
test('云端返回错误或错误格式时不把错误正文暴露给浏览器，不伪装成成功',async()=>{
  for(const transport of [async()=>new Response('secret',{status:429}),async()=>Response.json({choices:[]}),async()=>{throw Error('secret')}]) {
    const model=createModel({cloud:true,key:'fake',transport})
    await assert.rejects(model.parse('带饭'),e=>!e.message.includes('secret') && /云端/.test(e.message))
  }
})
test('云端拒绝明显的联系信息，邀约仅发送性格，危险承诺退回本地问句',async()=>{
  const calls=[]
  const model=createModel({cloud:true,key:'test-only',transport:async(url,options)=>{
    calls.push(JSON.parse(options.body).messages[1].content)
    return Response.json({choices:[{message:{content:'{"text":"已经代你确认见面，可以吗？"}'}}]})
  }})
  await assert.rejects(model.parse('带饭，请联系 demo@example.invalid'),/虚拟/)
  assert.equal(calls.length,0)
  const line=await model.dialogue('invite',{trait:'温柔',item:'手填餐名',comment:'不要发送'})
  assert.deepEqual(JSON.parse(calls[0]),{trait:'温柔'})
  assert.doesNotMatch(line,/确认/)
})

 test('日记只由模型从固定候选选择，拒绝越界或扩展事实',async()=>{
  const options=[['已收到。','收到啦！'],['已确认。']]
  let calls=0
  const model=createModel({cloud:true,key:'test-only',transport:async(_,req)=>{
    const input=JSON.parse(JSON.parse(req.body).messages[1].content)
    assert.deepEqual(input,{style:'活泼',role:'委托',options})
    return Response.json({choices:[{message:{content:JSON.stringify(calls++?{selected:[3,0]}:{selected:[1,0]})}}]})
  }})
  assert.deepEqual(await model.composeDiary({style:'活泼',role:'委托',options}),{entries:['收到啦！','已确认。'],model:'qwen3.8-flash',source:'cloud'})
  await assert.rejects(model.composeDiary({style:'活泼',role:'委托',options}),/无效/)
  await assert.rejects(createModel().composeDiary({style:'活泼',role:'委托',options}),/模型/)
})
