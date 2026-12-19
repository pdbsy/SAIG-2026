// Sample orders use the same state machine as the live form, never the current session.
import {createDemo} from './demo.mjs'
import {createModel} from './model.mjs'

const samples=[
  ['一','一份黄焖鸡米饭','12:00','3栋南门',12,5],
  ['二','两份热干面','12:05','二教',16,3],
  ['一','三鲜豆皮','12:10','一教',7,2],
  ['二','番茄炒蛋盖饭','12:00','2栋楼下',14,4],
  ['一','鱼籽炸酱面','12:15','1栋西门',16,1],
  ['二','鸡肉卷','12:10','3栋南门',10,2],
  ['一','麻辣香锅','12:05','一教',22,5],
  ['二','一份牛肉拉面','11:55','二教',13,0],
  ['一','烤肠','12:00','2栋楼下',5,2],
  ['二','烧卖','12:10','3栋南门',8,3]
]

const sampleText=samples.map(([num,item,deadline,place,meal,fee])=>
  '请从'+num+'食堂带'+item+'，'+deadline+'前送到'+place+'。餐费'+meal+'积分，跑腿费'+fee+'积分。')

async function simulate(text,allowAutonomy,parsed){
  const sandbox=createDemo({...createModel(),parse:async()=>parsed},{now:()=>Date.parse('2026-12-18T11:30:00+08:00')})
  const view=()=>sandbox.read()
  const order=()=>view().order
  let n=0
  async function send(actor,type,data){
    const {task,rev}=order()
    return sandbox.send(view().actors[actor],{task,rev,type,id:'sample-'+ ++n,data})
  }
  // Fixed, declared behavior for this exercise. No choice depends on who ranked first.
  if(allowAutonomy){
    for(const actor of 'BEHKNQT')await send(actor,'auto',{...view().desk(actor).auto,enabled:true})
  }
  await send('A','parse',{text})
  const draft=order().draft
  const {item,pickup,place,deadline,meal,fee}=draft
  const missing=Object.entries({餐品:item,取餐点:pickup,交接点:place,截止时间:deadline,餐费:meal,跑腿费:fee})
    .filter(([,v])=>v==null||v==='').map(([key])=>key)
  if(missing.length)throw Error('请按例句写清'+missing.join('、')+'。')
  await send('A','match',{...draft,approval:{freeze:fee,budget:meal+fee,location:place,pickup}})
  while(order().phase==='invited'){
    const actor=order().invited.find(id=>!order().declined.includes(id))
    if(!actor||n>=40)throw Error('试派未取得下一位候选人。')
    const accept=order().round>1&&(actor.charCodeAt(0)-64)%2===1
    await send(actor,'reply',{accept})
  }
  const o=order()
  const rounds=o.rounds.map(r=>r.ids.map((id,i)=>({
    name:view().people.find(p=>p.id===id).name,
    reason:r.reasons[i],
    outcome:id===o.candidate?(o.auto?'授权代接':'本人接单'):
      o.events.some(e=>e.type==='reply'&&e.from==='owner:'+id)?'婉拒':'邀请结束'
  })))
  const result={text,item,rounds,accepted:Boolean(o.candidate),auto:Boolean(o.auto)}
  if(o.candidate)await send('A','cancel',{})
  const w=view().desk('A').wallet
  if(w.frozen||w.reserved||w.spent||w.balance!==100)throw Error('试派账目未还原。')
  return result
}

function stats(rows){
  const successes=rows.filter(row=>row.accepted)
  const mean=list=>list.length?Math.round(100*list.reduce((n,r)=>n+r.rounds.length,0)/list.length)/100:null
  return {rows,accepted:successes.length,automatic:rows.filter(r=>r.auto).length,
    meanAccepted:mean(successes),meanAll:mean(rows),maxAsked:Math.max(0,...rows.flatMap(row=>row.rounds.map(r=>r.length)))}
}

async function compare(texts,model=createModel()){
  if(!Array.isArray(texts)||!texts.length||texts.length>10)throw Error('一次可试派 1 到 10 条虚构求助。')
  const manual=[],assisted=[]
  for(const [index,text] of texts.entries()){
    try{
      if(typeof text!=='string'||!text.trim()||text.length>240||/[\r\n]/.test(text))
        throw Error('每行一条虚构求助，最多 240 字。')
      const parsed=await model.parse(text.trim(),'11:30')
      manual.push(await simulate(text.trim(),false,parsed))
      assisted.push(await simulate(text.trim(),true,parsed))
    }catch(error){
      throw Error('第 '+(index+1)+' 条未能试派。'+error.message)
    }
  }
  return {manual:stats(manual),assisted:stats(assisted)}
}

let cached
export async function replay(texts,model){
  // Judge input uses the caller's model once per text, then deterministic dispatch twice.
  if(texts!==undefined)return compare(texts,model)
  // A repeat visit reads the same immutable, fictional cohort. No session data is cached.
  if(!cached)cached=compare(sampleText).catch(error=>{cached=undefined;throw error})
  return structuredClone(await cached)
}
