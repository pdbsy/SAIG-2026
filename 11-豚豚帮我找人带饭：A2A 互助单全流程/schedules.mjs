// Timetables stay on the server. The browser only receives its own rows.
import {setHome,places,number,locate,routeFor,foodKind,simDate,resolvePlace,dorm,distance,
  walkingSpeed,walkMinutes,pickupMinutes,mins,arrival} from './public/campus.js'

// Building assignments are only installed on the server. Clients get their own.
for(const [i,building] of [3,4,2,1,5,6,3,4,2,5,6,1,4,3,5,2,1,6,4,3].entries())setHome(String.fromCharCode(65+i),building)
const subjects=['高等数学','大学英语','程序设计','大学物理','线性代数','数字媒体','设计基础','经济学']
const defaults=Array.from({length:20},(_,i)=>{
  const lesson=(start,end,j)=>({start,end,course:subjects[(i+j)%subjects.length],place:(i+j)%2?'二教':'一教'})
  const mid=[['10:00','11:20'],['10:10','11:25'],['09:55','11:25'],['10:00','10:50'],
    ['10:30','11:55'],['11:45','12:30'],['11:00','12:00'],['10:10','11:30']][i%8]
  return [lesson('08:00',i%2?'09:30':'09:40',1),lesson(...mid,0),
    lesson(i%3?'14:00':'13:30',i%3?'15:35':'15:10',3),
    ...(i%3===0?[lesson('16:00','17:40',4)]:[])]
})
export const scheduleFor=(id,tables)=>tables[number(id)]??defaults[id.charCodeAt(0)-65]

export function assessInvitation(fields,p,requester,time,tables,map=places){
  const {pickup,drop,gender,delivery}=routeFor(fields,requester,map)
  const reject=(code,reason)=>({code,reason})
  if(gender&&p.gender!==gender)return reject('dorm','宿舍要求同性接单')
  const personal=p.rules?.custom??[]
  if(personal.some(r=>r.kind==='leave'&&r.start<simDate+'T'+fields.deadline&&r.end>simDate+'T'+time))
    return reject('leave','配送时段与请假重叠')
  const classes=scheduleFor(p.id,tables)
  if(classes.some(row=>row.start<fields.deadline&&row.end>time))return reject('course','配送时段与课程冲突')
  if(p.rules?.blockedCanteens.includes(map[pickup].name))return reject('canteen','不去'+map[pickup].name)
  const kind=foodKind(fields.item)
  const item=fields.item.normalize('NFKC').replace(/\s+/g,'').toLowerCase()
  const preferred=p.preferences.some(pref=>['饭类','面食','点心','其他'].includes(pref)?
    pref===kind:item.includes(pref.toLowerCase()))
  if(personal.some(r=>{
    switch(r.kind){
      case 'person':return r.value===requester
      case 'item':return item.includes(r.value.toLowerCase())
      case 'category':return r.value===kind
      case 'dorm':return !!gender&&(!r.value||gender===r.value)
      case 'place':return map[drop].name===r.value
      case 'fee':return fields.fee<r.value
      default:return false
    }
  }))return reject('policy','不符合个人接单条件')
  if(p.rules?.onlyPreferred&&!preferred)return reject('food','只接偏好餐品')
  const {spot}=locate(p.id,time,classes,map)
  const metres=distance(spot,pickup,map)
  const total=metres+delivery
  const minutes=walkMinutes(total)+pickupMinutes
  if(mins(time)+minutes>mins(fields.deadline)-5)return reject('late','赶不上交接时间')
  const next=classes.find(r=>r.start>=fields.deadline)
  const end=next?.start??'23:59'
  const classSoon=next&&mins(next.start)-mins(fields.deadline)<=30
  const goal=classSoon?resolvePlace(next.place,map):dorm(p.id)
  const extra=Math.max(0,delivery+distance(drop,goal,map)-distance(pickup,goal,map))
  const onWay=extra<=walkingSpeed?{extra,reason:classSoon?'取餐后去上课':'取餐后回宿舍'}:null
  const score=30*Math.max(0,1-metres/1000)+25*Math.min((mins(end)-mins(fields.deadline))/30,1)+(preferred?30:15)+.15*p.credit
  return {match:{id:p.id,spot,distance:metres,delivery,total,minutes,eta:arrival(time,minutes),credit:p.credit,
    food_kind:kind,preferred,onWay,score:Math.round(score*10)/10}}
}
export const rankMatches=(a,b)=>b.score-a.score||a.distance-b.distance||a.id.localeCompare(b.id)
// An invitation may explain relevance, never another owner's score or timetable.
export function explainMatch(m) {
  return (m.distance<=200?'取餐较近':'路程可行')+' · 时段合适 · '+(m.preferred?'意愿较高':'愿意接此类')+' · 已计信用'
}
// Draft preview only. Eligibility of other accounts is decided by their agents.
export function dispatchPlan(fields,people,requester,time,tables,map=places) {
  const route=routeFor(fields,requester,map)
  const matches=[],excluded={dorm:0,course:0,late:0,canteen:0,food:0,leave:0,policy:0}
  for(const p of people){
    if(!p.online||p.id===requester)continue
    const {match,code}=assessInvitation(fields,p,requester,time,tables,map)
    if(match)matches.push(match)
    else excluded[code]++
  }
  return {matches:matches.sort(rankMatches),excluded,...route}
}

