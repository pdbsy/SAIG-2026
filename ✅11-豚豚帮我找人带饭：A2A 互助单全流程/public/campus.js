import {roadNetwork} from './roads.js'

// One virtual day. The SVG and the server share this coordinate system (metres).
export const places={
  D1:{name:'女宿1栋',x:105,y:64,gender:'女'},
  D2:{name:'女宿2栋',x:330,y:64,gender:'女'},
  D3:{name:'女宿3栋',x:555,y:64,gender:'女'},
  T1:{name:'一教',x:165,y:178},
  T2:{name:'二教',x:495,y:178},
  F1:{name:'一食堂',x:165,y:300},
  F2:{name:'二食堂',x:495,y:300},
  D4:{name:'男宿4栋',x:105,y:414,gender:'男'},
  D5:{name:'男宿5栋',x:330,y:414,gender:'男'},
  D6:{name:'男宿6栋',x:555,y:414,gender:'男'}
}
const buildings=[]
export function setHome(id,building){buildings[id.charCodeAt(0)-65]=building}
export const number=id=>String(id.charCodeAt(0)-64).padStart(2,'0')
export const dorm=id=>'D'+buildings[id.charCodeAt(0)-65]
export const profile=id=>({gender:places[dorm(id)].gender,building:Number(dorm(id)[1])})
export const validTime=t=>typeof t==='string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)
export const mins=t=>Number(t.slice(0,2))*60+Number(t.slice(3))
export const hhmm=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')
export function distance(a,b,map=places){
  return roadNetwork(map).shortest(a,b).metres
}
export const walkingSpeed=75
export const pickupMinutes=3
export const walkMinutes=metres=>Math.ceil(metres/walkingSpeed)
export function arrival(time,minutes){
  const n=mins(time)+minutes
  return (n>=1440?'次日 ':'')+hhmm(n%1440)
}
export function resolvePlace(input,map=places){
  if(typeof input!=='string') return null
  const key=input.normalize('NFKC').replace(/\s+/g,'').toLowerCase()
  const suffix=/(?:[东南西北]门口?|门口|大门|楼下|大厅|大堂|入口|门前|正门)$/
  if(map!==places) {
    for(const value of [key,key.replace(suffix,'')]){
      const id=Object.keys(map).find(id=>map[id].name.replaceAll(' ','').toLowerCase()===value)
      if(id)return id
    }
  }
  const s=key.replace(/[一二三四五六]/g,n=>'一二三四五六'.indexOf(n)+1)
    .replace(/([1-6]号)楼下$/,'$1楼')
    .replace(suffix,'')
  const publicSpot=s.match(/^第?([12])号?(食堂|教(?:学楼)?)$/)
  if(publicSpot) return (publicSpot[2]==='食堂'?'F':'T')+publicSpot[1]
  const m=s.match(/^(?:([男女])生?)?(?:宿舍|宿|寝室|寝|公寓)?第?([1-6])号?(栋|楼|幢|舍|宿舍)?$/)
  if(!m||(!m[3]&&!/[宿寝寓]/.test(s))) return null
  const id='D'+m[2]
  return m[1] && m[1]!==places[id].gender?null:id
}
export function routeFor(fields,requester,map=places) {
  const pickup=resolvePlace(fields.pickup,map),drop=resolvePlace(fields.place,map)
  if(!pickup?.startsWith('F')) throw Error('请填写地图中已有的食堂，或先在地图导入食堂地址。')
  if(!drop) throw Error('地图无法识别交付点，请使用已有地点或先导入地址。')
  const gender=map[drop].gender
  if(gender && buildings[requester.charCodeAt(0)-65] && gender!==profile(requester).gender) throw Error('宿舍单限同性接单，请填写本人同性宿舍或改为公共交付点。')
  return {pickup,drop,gender,delivery:distance(pickup,drop,map)}
}

// The successful reply already carries the frozen match and accepted addresses.
// A clock preview must never change this route.
export function deliveryRoute(order,account) {
  if(order.candidate!==account||!order.terms||!['confirm','agreed','picked','delivered'].includes(order.phase)) return null
  const match=order.matches.find(m=>m.id===account)
  if(!match) return null
  const map={...places,...order.addresses}
  const {pickup,drop}=routeFor(order.terms,order.requester,map)
  const stops=[match.spot,pickup,drop].map((id,i)=>({
    id,x:map[id].x,y:map[id].y,
    name:[map[id].name,order.terms.pickup,order.terms.place][i]
  }))
  const network=roadNetwork(map)
  const legs=stops.slice(1).map((stop,i)=>{
    const {points,metres}=network.shortest(stops[i].id,stop.id)
    return {points,metres,minutes:Math.round(metres/walkingSpeed*10)/10}
  })
  return {stops,legs,total:match.total,minutes:match.minutes,pickupMinutes,
    departure:order.time,eta:match.eta,access:network.access}
}

export function ownSchedule(data,id,map=places) {
  const key=number(id)
  if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).length!==1||!Object.hasOwn(data,key))
    throw Error('只能导入本人 /'+key+' 的课表，请使用本人的 JSON 模板。')
  return validateSchedules(data,map)
}
export function validateSchedules(data,map=places) {
  if(!data || typeof data!=='object'||Array.isArray(data)||!Object.keys(data).length) throw Error('课表应为以 01 至 20 为键的 JSON 对象。')
  const result={}
  for(const [key,rows] of Object.entries(data)) {
    if(!/^(0[1-9]|1\d|20)$/.test(key)||!Array.isArray(rows)||rows.length>12) throw Error('账号应为 01 至 20，每人最多 12 节课。')
    result[key]=rows.map(row=>{
      const {course,start,end,place}=row??{}
      const spot=resolvePlace(place,map)
      if(typeof course!=='string'||!course.trim()||course.length>24||!validTime(start)||!validTime(end)||start>=end||!spot?.startsWith('T'))
        throw Error('/'+key+' 课程无效，请核对课程名、起止时间和教学楼。')
      return {course:course.trim(),start,end,place:map[spot].name}
    }).sort((a,b)=>a.start.localeCompare(b.start))
    if(result[key].some((row,i,list)=>i>0 && row.start<list[i-1].end)) throw Error('/'+key+' 的课程时间重叠。')
  }
  return result
}
export function locate(id,time,rows,map=places) {
  const lesson=rows.find(r=>r.start<=time&&time<r.end)
  if(lesson) return {spot:resolvePlace(lesson.place,map),busy:true,reason:'上课中',lesson}
  const next=rows.find(r=>r.start>time)
  const last=rows.filter(r=>r.end<=time).at(-1)
  if(next && mins(next.start)-mins(time)<=10) return {spot:resolvePlace(next.place,map),busy:false,reason:'课前准备'}
  if(last && mins(time)-mins(last.end)<15) return {spot:resolvePlace(last.place,map),busy:false,reason:'刚下课'}
  if((time>='11:45'&&time<'12:35')||(time>='17:40'&&time<'18:30'))
    return {spot:id.charCodeAt(0)%2?'F1':'F2',busy:false,reason:'预计用餐'}
  return {spot:dorm(id),busy:false,reason:'预计在宿舍'}
}
export function foodKind(item) {
  if (/饺|包子|馒头|糕|面包|烧麦|点心|饼/.test(item)) return '点心'
  if (/面|粉|米线|馄饨/.test(item)) return '面食'
  if (/饭|便当|套餐|米饭|盖浇|黄焖鸡/.test(item)) return '饭类'
  return '其他'
}
// Each receiving agent applies its own rules. Only this agent needs its schedule.
export const simDate='2026-12-18'
export const onLeave=(rules,time)=>rules?.custom?.some(r=>r.kind==='leave'&&r.start<=simDate+'T'+time&&simDate+'T'+time<r.end)
// Keep door names, quantities, both prices and the deadline in the identity.
// Two orders at different entrances of one building must not collapse together.
export function offerKey(order){
  return JSON.stringify([order.time,...['item','pickup','place','deadline','meal','fee'].map(k=>{
    const v=order.draft[k]
    return typeof v==='string'?v.normalize('NFKC').trim().replace(/\s+/g,' '):v
  })])
}
export const canReply=(o,id)=>o.phase==='invited'&&o.invited.includes(id)&&!o.declined.includes(id)

// Compare directed road edges. Opposite directions on the same road do not count.
export function overlap(a,b,id,map){
  const network=roadNetwork(map)
  const route=o=>{
    const {pickup,drop}=routeFor(o.draft,o.requester,map)
    const spot=o.matches.find(m=>m.id===id).spot
    return {pickup,drop,toFood:network.shortest(spot,pickup).points,toDoor:network.shortest(pickup,drop).points}
  }
  const shared=(first,second)=>{
    const edge=(a,b)=>a+'>'+b
    const keys=new Set(first.slice(1).map((v,i)=>edge(first[i],v)))
    return Math.round(second.slice(1).reduce((sum,v,i)=>{
      const u=second[i]
      return sum+(keys.has(edge(u,v))?Math.hypot(v[0]-u[0],v[1]-u[1]):0)
    },0))
  }
  const x=route(a),y=route(b)
  const approach=shared(x.toFood,y.toFood),delivery=shared(x.toDoor,y.toDoor)
  const notes=[]
  if(x.pickup===y.pickup)notes.push('同一食堂取餐')
  else if(approach)notes.push('去取餐同路 '+approach+' 米')
  if(delivery)notes.push('送餐同路 '+delivery+' 米')
  if(x.drop===y.drop)notes.push('同一交付建筑')
  return notes.join('，')
}

// Only join invitations linked by a shared road, pickup or delivery building.
// The server checks this independently of the browser's suggested grouping.
export function connectedOffers(orders,id,map){
  const reached=new Set([orders[0]])
  for(const a of reached){
    for(const b of orders)if(!reached.has(b)&&overlap(a,b,id,map))reached.add(b)
  }
  return reached.size===orders.length
}

// A canteen visit collects all meals there. A delivery requires its own pickup
// first. Different entrances stay separate even if their map coordinates match.
export function alongTrip(orders,id,map){
  const network=roadNetwork(map)
  const departure=orders[0].time
  const origin=orders[0].matches.find(m=>m.id===id).spot
  const byKey=new Map()
  function station(kind,spot,name,task){
    const key=kind+':'+spot+(kind==='drop'?':'+name:'')
    if(!byKey.has(key))byKey.set(key,{kind,id:spot,name,tasks:[],needs:new Set(),latest:Infinity})
    const stop=byKey.get(key)
    stop.tasks.push(task)
    return stop
  }
  for(const o of [...orders].sort((a,b)=>a.requester.localeCompare(b.requester))){
    const {pickup,drop}=routeFor(o.draft,o.requester,map)
    const collect=station('pickup',pickup,o.draft.pickup,o.task)
    const deliver=station('drop',drop,o.draft.place,o.task)
    deliver.needs.add(collect)
    deliver.latest=Math.min(deliver.latest,mins(o.draft.deadline)-5)
  }
  const stops=[...byKey.values()]
  const start=mins(departure)
  let paths=[{last:origin,clock:start,total:0,visits:[]}]
  // Exhaust small trips. Bound the number of alternatives for many imported
  // locations, while keeping every retained trip within all time windows.
  for(let i=0;i<stops.length;i++){
    const next=[]
    for(const path of paths){
      const visited=new Set(path.visits.map(v=>v.stop))
      for(const stop of stops){
        if(visited.has(stop)||[...stop.needs].some(p=>!visited.has(p)))continue
        const leg=network.shortest(path.last,stop.id)
        const arrivalTime=path.clock+leg.metres/walkingSpeed
        const at=Math.ceil(arrivalTime-1e-9)
        if(at>stop.latest)continue
        // Schedule a minute for handover before heading to another stop.
        const clock=stop.kind==='pickup'?arrivalTime+pickupMinutes:at+1
        next.push({last:stop.id,clock,total:path.total+leg.metres,
          visits:[...path.visits,{stop,leg,at}]})
      }
    }
    if(!next.length)return null
    next.sort((a,b)=>a.total-b.total||a.clock-b.clock)
    paths=stops.length<=7?next:next.slice(0,96)
  }
  const {visits,total}=paths[0]
  const arrivals=new Map()
  const point=(kind,id,name,tasks,at)=>({kind,id,name,tasks,at,x:map[id].x,y:map[id].y})
  const itinerary=[point('start',origin,map[origin].name,[],departure)]
  const legs=[]
  for(const {stop:{kind,id:spot,name,tasks},at,leg} of visits){
    if(kind==='drop')for(const task of tasks)arrivals.set(task,hhmm(at))
    itinerary.push(point(kind,spot,name,tasks,hhmm(at)))
    legs.push({...leg,minutes:Math.round(leg.metres/walkingSpeed*10)/10})
  }
  const end=visits.at(-1).at
  return {stops:itinerary,legs,total,departure,arrivals,minutes:end-start,eta:hhmm(end),
    pickupMinutes:stops.filter(p=>p.kind==='pickup').length*pickupMinutes,access:network.access}
}
