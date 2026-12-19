import { createServer } from 'node:http'
import {explainMatch} from './schedules.mjs'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { createModel } from './model.mjs'
import { createDemo } from './demo.mjs'
import { agentCard,rpcError } from './a2a.mjs'
import { canReply,number } from './public/campus.js'
import { scheduleFor } from './schedules.mjs'

const assets=new Map([
  ['/rounds.js','text/javascript'],
  ['/af-crayon-hand.woff2','font/woff2'], ['/af-frame.svg','image/svg+xml'], ['/af-rule.svg','image/svg+xml'],
  ['/appearance.js','text/javascript'], ['/appearance.css','text/css'],
  ['/console.js','text/javascript'],['/console.css','text/css'],['/credit.html','text/html'],
  ['/a2a.js','text/javascript'],
  ['/roads.js','text/javascript'],
  ['/addresses.js','text/javascript'],['/campus.js','text/javascript'],['/map.js','text/javascript'],
  ['/', 'text/html'], ['/style.css','text/css'], ['/app.js','text/javascript'],
  ['/campus.svg','image/svg+xml'], ['/avatars.svg','image/svg+xml']
])
const routes=Array.from({length:20},(_,i)=>String(i+1).padStart(2,'0'))
// Both order logs and direct A2A calls use the same public receipt.
const publicMatch=({id,eta})=>({id,eta})
function publicEvent(event){
  const {type,data}=event
  if(type==='eligible')return {...event,data:{replyTo:data.replyTo,match:publicMatch(data.match)}}
  if(type==='reject'&&data.source==='agent'&&data.code!=='timeout')
    return {...event,data:{...data,code:'unavailable',reason:'本次邀请已撤回'}}
  if(type==='match'){
    return {...event,data:{...data,excluded:undefined}}
  }
  return event
}
function accountView({actors,orders,order,people,version,mode,history,desk},account,isOwner) {
  const involved=o=>o.requester===account||o.candidate===account
  const visible=orders.filter(o=>involved(o)||canReply(o,account)||!o.requester)
  const main=visible.includes(order)?order:visible.find(involved)??visible[0]??order
  function project(o){
    const payer=o.requester===account,helper=o.candidate===account,pending=canReply(o,account)
    const {task,rev,time,addresses}=o
    const shared={task,rev,time,addresses,balances:{[account]:o.balances[account]}}
    if(!payer&&!helper&&!pending){
      return {...shared,phase:o.requester?'idle':'compose',requester:null,candidate:null,draft:null,terms:null,
        text:'',ratings:{},confirmed:[],group:null,invited:[],declined:[],matches:[],events:[]}
    }
    const matches=o.matches.filter(m=>payer||m.id===account).map(m=>{
      if(m.id!==account)return {...publicMatch(m),reason:explainMatch(m)}
      const {id,spot,distance,delivery,total,minutes,eta,preferred,onWay}=m
      return {id,spot,distance,delivery,total,minutes,eta,preferred,
        onWay:onWay&&{extra:onWay.extra,reason:'与预计行程同路'}}
    })
    const events=o.events.filter(e=>{
      if(e.type==='campus')return e.from==='owner:'+account
      if(payer)return e.type!=='ask_owner'
      if(e.rev!==rev)return false
      if(e.type==='ask_owner')return e.to==='owner:'+account
      if(!helper)return false
      if(e.type==='invite')return e.to==='agent:'+account
      if(['eligible','reject','reply','auto'].includes(e.type))return e.from.endsWith(':'+account)
      return ['propose','terms_checked','confirm','pickup','deliver','receive','transfer','rate','dispute','resolve','refund'].includes(e.type)
    }).map(e=>e.type==='receive'&&!payer?{...e,id:undefined}:publicEvent(e))
    const {phase,requester,candidate,draft,terms,ratings,confirmed,along,auto,round,roundEnd,expires}=o
    return {...shared,phase,requester,candidate,draft,terms,ratings,confirmed,along,auto,round,roundEnd,expires,
      source:payer?o.source:null,text:payer?o.text:'',group:helper?o.group:null,
      invited:payer?o.invited:[account],declined:payer?o.declined:[],matches,events,
      rounds:payer?o.rounds:undefined,style:o.voices?.[account]}
  }
  const profiles=people.map(({id,name,online,gender,building,rules,preferences,trait,bio})=>id===account?
    {id,name,online,gender,building,rules,bio,preferences,trait}:{id,name,online})
  return {people:profiles,mode,version,account,actor:actors[account],canReadTimetable:isOwner,order:project(main),desk:desk(account),
    others:visible.filter(o=>o!==main).map(project),
    canStart:!!main.requester&&!orders.some(o=>o.requester===account&&['compose','draft'].includes(o.phase)),
    multiple:orders.length>1,historyCount:history.filter(involved).length,hasHistory:history.some(involved)}
}
async function readBody(req) {
  const chunks=[]
  let bytes=0
  for await (const chunk of req) {
    bytes+=chunk.length
    if(bytes>(req.headers['x-demo-import']==='timetable'?65536:8192)) throw Error('请求过长。')
    chunks.push(chunk)
  }
  try {return JSON.parse(Buffer.concat(chunks).toString())}
  catch {throw Error('消息需要使用 JSON。')}
}

export function makeServer(model) {
  const sessions=new Map()
  // Only explicit extraction requests use the cloud. Dialogue and policy decisions stay local.
  const local=createModel()
  const webModel=model.mode==='cloud'?{
    mode:'cloud',
    profile:model.profile,
    parse:(text,source,time)=>source==='cloud'?model.parse(text,time):local.parse(text),
    dialogue:local.dialogue
  }:model
  const server=createServer(async(req,res)=>{
    const host=req.headers.host
    const port=req.socket.localPort
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'")
    const json=(status,obj)=>res.writeHead(status,{'Content-Type':'application/json;charset=utf-8'}).end(JSON.stringify(obj))
    if(!['127.0.0.1:'+port,'localhost:'+port].includes(host)) return json(403,{error:'仅限本机访问。'})
    const path=req.url.split('?',1)[0]
    if(req.method==='GET'&&path==='/.well-known/agent-card.json')return json(200,agentCard('http://'+host))
    const pageRoute=routes.includes(path.slice(1))||path==='/map'||path==='/map/'?'/':path
    if(req.method==='GET' && assets.has(pageRoute)) {
      const file=pageRoute==='/'?'/index.html':pageRoute
      try{
        const content=await readFile(new URL('./public'+file,import.meta.url))
        res.writeHead(200,{'Content-Type':assets.get(pageRoute)+';charset=utf-8'}).end(content)
      } catch {json(404,{error:'资源不存在。'})}
      return
    }
    const match=req.url.match(/^\/api\/demo\/([0-9]{2})(\/history|\/timetable)?$/)
    const route=req.url==='/api/demo'?'01':match?.[1]
    const cookie='saig11_'+port
    const id=(req.headers.cookie??'').split('; ').find(c=>c.startsWith(cookie+'='))?.split('=')[1]
    let session=sessions.get(id)
    session?.demo.tick()
    if(req.url==='/api/demo/reviewer'){
      if(req.method!=='POST'||req.headers.origin!=='http://'+host||
        req.headers['content-type']?.split(';')[0]!=='application/json'||!session)return json(403,{error:'请从模拟复核台进入。'})
      try{
        const data=await readBody(req)
        if(data.enter===true&&Object.values(session.demo.read().actors).includes(req.headers['x-demo-owner'])){
          session.reviewer??=randomUUID()
          return json(200,{token:session.reviewer,...session.demo.reviews()})
        }
        if(!session.reviewer||req.headers['x-reviewer']!==session.reviewer)return json(403,{error:'请切换至模拟复核员身份。'})
        return json(200,session.demo.resolve(data))
      }catch(e){return json(400,{error:e.message})}
    }
    if(req.url==='/api/demo/a2a'){
      if(req.method!=='POST'||req.headers.origin!=='http://'+host||
        req.headers['content-type']?.split(';')[0]!=='application/json'||!session||
        !Object.values(session.demo.read().actors).includes(req.headers['x-demo-owner']))
        return json(403,rpcError(null,-32001,'需要本机模拟会话和发单人身份。'))
      try{
        const request=await readBody(req)
        const reply=session.demo.screen(req.headers['x-demo-owner'],request)
        if(reply.result){
          const part=reply.result.parts[0]
          part.data=publicEvent(part.data)
        }
        return json(200,reply)
      }catch{return json(400,rpcError(null,-32700,'消息格式无效。'))}
    }
    if(!routes.includes(route)) return json(404,{error:'页面不存在。'})
    const account=String.fromCharCode(64+Number(route))
    if(match?.[2]==='/timetable'){
      if(req.method!=='GET'||account!==session?.calendarOwner||req.headers['x-demo-owner']!==session.demo.read().actors[account])
        return json(403,{error:'课表仅本人可见。'})
      const {tables}=session.demo.read().order
      return json(200,{rows:scheduleFor(account,tables),custom:Object.hasOwn(tables,number(account))})
    }
    if(match?.[2]==='/history'){
      if(!session||req.method!=='GET'||req.headers['x-demo-owner']!==session.demo.read().actors[account])return json(403,{error:'请在本人账号内查看历史订单。'})
      return json(200,session.demo.read().history.filter(o=>o.requester===account||o.candidate===account).map(o=>({...o,
        events:o.events.map(e=>e.type==='receive'&&o.requester!==account?{...e,id:undefined}:e)})))
    }
    if(req.method==='GET') {
      if(!session) {
        const sid=randomUUID()
        if(sessions.size>=64) {
          // Never evict a pending order, including a parse still awaiting its response.
          const available=[...sessions].find(([,entry])=>!entry.writing &&
            entry.demo.read().orders.every(o=>['compose','done'].includes(o.phase)))
          if(!available) return json(503,{error:'当前 64 个演示会话均在处理订单，请稍后重试。'})
          sessions.delete(available[0])
        }
        // The session's first role owns the private calendar. Opening an inbox,
        // switching roles or resetting an order must never transfer that right.
        session={demo:createDemo(webModel),writing:0,calendarOwner:account}
        sessions.set(sid,session)
        res.setHeader('Set-Cookie',cookie+'='+sid+'; SameSite=Strict; HttpOnly; Path=/api/demo')
      }
      const state=session.demo.openAccount(account)
      if(req.headers['x-demo-owner']!==undefined&&req.headers['x-demo-owner']!==state.actors[account])
        return json(403,{error:'账号与当前页面不符。'})
      return json(200,accountView(state,account,session.calendarOwner===account))
    }
    if(req.method!=='POST' || req.headers.origin!=='http://'+host ||
      req.headers['content-type']?.split(';')[0]!=='application/json') {
      return json(403,{error:'请从本机演示页面提交。'})
    }
    if(!session) return json(409,{error:'演示会话已失效，请刷新页面。'})
    const {demo}=session
    session.writing++
    try {
      if(demo.read().actors[account]!==req.headers['x-demo-owner']) throw Error('当前页面只能操作本人的模拟账号。')
      const command=await readBody(req)
      const isOwner=session.calendarOwner===account
      if(!isOwner&&command?.type==='campus'&&Object.hasOwn(command.data??{},'tables'))
        return json(403,{error:'课表仅限本人管理，切换演示角色不会获得权限。'})
      const result=await demo.send(req.headers['x-demo-owner'],command)
      json(200,result.preview??accountView(result,account,isOwner))
    } catch(e) {json(400,{error:e.message})}
    finally {session.writing--}
  })
  let timer
  server.on('listening',()=>{timer=setInterval(()=>{for(const entry of sessions.values())entry.demo.tick()},1000).unref()})
  server.on('close',()=>clearInterval(timer))
  return server
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const cloud=process.argv.slice(2).includes('--cloud')
  const model=cloud ? createModel({cloud,key:process.env.SAIG_API_KEY,name:process.env.SAIG_MODEL}) : createModel()
  const port=Number(process.env.PORT || 8711)
  const launched=process.argv.includes('--launcher')
  const server=makeServer(model)
  server.once('error',err=>{
    if(launched&&port&&err.code==='EADDRINUSE')server.listen(0,'127.0.0.1')
    else {console.error('服务未能启动，请检查端口或使用 launcher.py 自动选择空闲端口。');process.exitCode=1}
  })
  server.once('listening',()=>{
    const actual=server.address().port
    console.log(launched?'READY '+actual:'豚豚互助 · '+(cloud?'已启用可选云端解析':'本地规则，不调用云端')+'  http://127.0.0.1:'+actual+'/')
  })
  server.listen(port,'127.0.0.1')
}
