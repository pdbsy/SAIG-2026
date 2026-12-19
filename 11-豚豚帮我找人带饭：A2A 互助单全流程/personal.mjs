import {resolvePlace,number,hhmm,simDate} from './public/campus.js'

const bios=[
  '习惯提前看好路线，顺路时很乐意搭把手。','爱打球，也爱在校园里找好吃的。','喜欢热干面和点心，交接前会仔细核对。','习惯列清单，喜欢把每件事都安排好。',
  '喜欢拍校园里的花和猫，常走湖边的小路。','慢热但守时，午休时常去食堂。','喜欢边散步边听歌，很熟悉宿舍区。','爱逛社团市集，路上遇到同学会打招呼。',
  '喜欢番茄饭，出发前会先核对取餐点。','爱看电影，课后喜欢在校园散步。','面食爱好者，最喜欢刚出锅的拌面。','常在教学楼自习，习惯提前到约定地点。',
  '喜欢拼模型，做事讲究有条理。','喜欢画画，随身带着一本速写本。','周末爱骑车，喜欢尝试食堂的新菜。','常在湖边散步，喜欢安静的校园小路。',
  '喜欢规划路线，熟悉一教附近的食堂。','爱听音乐，课间常去买点心。','习惯随身带伞，喜欢在校园里慢慢走。','喜欢和室友分享新发现的食堂美食。'
]
export const initialBio=id=>bios[id.charCodeAt(0)-65]
const day=simDate
const nextDay=date=>new Date(Date.parse(date+'T00:00Z')+86400000).toISOString().slice(0,10)
const pad=n=>String(n).padStart(2,'0')
function invalid(message){throw Error(message)}
function chineseNumber(text){
  if(/^\d+$/.test(text))return Number(text)
  const digits='零一二三四五六七八九'
  const n=text.replaceAll('两','二').replaceAll('〇','零')
  if(/^[一二三四五]?十[一二三四五六七八九]?$/.test(n)){
    const [t,u]=n.split('十')
    return (t?digits.indexOf(t):1)*10+(u?digits.indexOf(u):0)
  }
  if(/^[零一二三四五六七八九]{1,2}$/.test(n))return Number([...n].map(x=>digits.indexOf(x)).join(''))
  return NaN
}
const badTime='请写清起止时间，例如「11:30 到 13:00 请假」。'
function endpoint(raw,first){
  if(first&&/^\d{1,2}[日号]$/.test(raw))raw=first.date.slice(0,8)+raw
  const calendar=raw.match(/^(?:今天|今日|明天|后天|(?:(\d{4})[年/-])?(\d{1,2})[月/-](\d{1,2})[日号]?)/)
  let date=first?.date??day
  if(calendar){
    const [word,,month,d]=calendar
    date=month?(calendar[1]||'2026')+'-'+pad(month)+'-'+pad(d):
      word==='明天'?nextDay(day):word==='后天'?nextDay(nextDay(day)):day
    const value=Date.parse(date+'T00:00Z')
    if(!Number.isFinite(value)||new Date(value).toISOString().slice(0,10)!==date)invalid('日期无效，请检查月份和日期。')
    raw=raw.slice(word.length)
    if(!raw)return {date}
  }
  const m=raw.match(/^(凌晨|早上|上午|中午|下午|傍晚|晚上)?([零〇一二两三四五六七八九十\d]{1,3})(?:(?:点钟?|时|:)(半|一刻|三刻|[零〇一二两三四五六七八九十\d]{1,3})?分?)?$/)
  if(!m||raw.endsWith(':'))invalid(badTime)
  const period=m[1]||(!calendar&&first?.period)||''
  let hour=chineseNumber(m[2])
  const minute=!m[3]?0:({'半':30,'一刻':15,'三刻':45})[m[3]]??chineseNumber(m[3])
  if(!Number.isInteger(hour)||!Number.isInteger(minute)||minute>59||hour>24||hour===24&&(!first||minute!==0))invalid(badTime)
  if(hour===24)return {date:nextDay(date),time:'00:00'}
  if((['下午','傍晚','晚上'].includes(period)||period==='中午'&&hour<=5)&&hour<12)hour+=12
  if(['凌晨','上午','早上'].includes(period)&&hour===12)hour=0
  return {date,time:hhmm(hour*60+minute),period}
}
function leaveRange(raw){
  if(['全天','今天','今天全天','一天','今日'].includes(raw))raw=day+'到'+day
  if(/^(?:明天|后天|(?:(?:\d{4})[年/-])?\d{1,2}[月/-]\d{1,2}[日号]?)(?:全天)?$/.test(raw)){
    const date=raw.replace(/全天$/,'')
    raw=date+'到'+date
  }
  // Parse a date first so hyphens inside an ISO date are not mistaken for a range.
  const pieces=raw.split(/到|至|~|～|—|–/)
  const pair=pieces.length===1?raw.match(/^(.+?)-(.+)$/)?.slice(1):pieces
  if(pair?.length!==2)invalid(badTime)
  const a=endpoint(pair[0]),b=endpoint(pair[1],a)
  if(!!a.time!==!!b.time)invalid(badTime)
  const start=a.date+'T'+(a.time??'00:00')
  const end=(b.time?b.date:nextDay(b.date))+'T'+(b.time??'00:00')
  if(end<=start)invalid('结束时间要晚于开始时间。跨天请写明“明天”或完整日期。')
  const show=d=>d===day?'今天':(d.slice(0,4)==='2026'?'':d.slice(0,4)+'年')+d.slice(5).replace('-','月')+'日'
  const label=a.time?show(a.date)+' '+a.time+'–'+(a.date===b.date?'':show(b.date)+' ')+b.time+' 请假':
    (a.date===b.date?show(a.date):show(a.date)+'至'+show(b.date))+' 全天请假'
  return {kind:'leave',start,end,label}
}
function classify(raw,people,map){
  const target=raw.replace(/^(?:从|去|送到|送往|送至)/,'').replace(/(?:取餐|送餐)$/,'').replace(/的$/,'')
  if(!target)invalid('请说明不接哪类单，例如「不接奶茶单」。')
  const who=people.find(p=>p.name===target||[number(p.id),'/'+number(p.id)].includes(target))
  if(who)return {kind:'person',value:who.id,label:'不接'+who.name+'的单'}
  const spot=resolvePlace(target,map)
  if(spot?.startsWith('F'))return {kind:'canteen',value:map[spot].name,label:'不去'+map[spot].name}
  if(spot)return {kind:'place',value:map[spot].name,label:'不送到'+map[spot].name}
  if(['宿舍','寝室','宿舍楼'].includes(target))return {kind:'dorm',label:'不接宿舍单'}
  if(/^[男女]生?(宿舍|宿|寝室|寝)$/.test(target))return {kind:'dorm',value:target[0],label:'不接'+target[0]+'宿单'}
  if(['饭类','面食','点心','其他'].includes(target))return {kind:'category',value:target,label:'不接'+target+'单'}
  const fee=target.match(/^(?:跑腿费|跑腿|小费)(?:低于|不到|少于|小于|<)(\d{1,2})(?:积分|分|元)?$/)
  if(fee&&Number(fee[1])>0&&Number(fee[1])<=50)return {kind:'fee',value:Number(fee[1]),label:'不接跑腿费低于 '+Number(fee[1])+' 积分的单'}
  if(!/^[\p{L}\p{N}·]{1,24}$/u.test(target)||/食堂|宿舍|教学楼|号楼|栋|楼下|跑腿|积分|以下|以上|太远|请假|不接|所有|任何|以及|或者|取消|都不|今天|明天|时间|小时|点前|点后/.test(target))
    invalid('没认出这个条件，请填写地图上的地点、同学名或具体餐品。')
  return {kind:'item',value:target,label:'不接餐品含「'+target+'」的单'}
}
function parseChange(input,people,map){
  const bio=input.match(/^(?:把|将)?(?:我的?)?(?:个人简介|自我介绍|简介|签名|bio)\s*(?:改成|改为|修改为|写成|设为|设置为|换成|是|:)\s*(.+)$/iu)
  if(bio){
    const value=bio[1].trim().replace(/^["“「](.*)["”」]$/,'$1')
    if(!value||value.length>80||/[<>]/.test(value))invalid('个人简介请用 1–80 字纯文本。')
    return {kind:'bio',value}
  }
  const s=input.normalize('NFKC').replace(/\s+/g,'').replace(/^(?:请(?!假))?(?:帮我|给我|我想|我要|我|麻烦)?/,'').replace(/[。!]+$/,'')
  if(/^(?:取消请假|销假|结束请假|恢复接单|我回来了|回来了)$/.test(s))return {kind:'clearLeave'}
  if(/^(?:只接偏好餐品|只接喜欢的餐品|只接偏好的单)$/.test(s))return {kind:'strict',value:true}
  if(/^(?:不限餐品|取消只接偏好餐品)$/.test(s))return {kind:'strict',value:false}
  const preference=s.match(/^(?:把)?(?:我的?)?(?:喜欢吃?|爱吃|偏好|喜好|餐品偏好|口味)(?:改成|改为|换成|设为|是|:)?(.+)$/)
  if(preference){
    const value=[...new Set(preference[1].split(/和|、|与|以及|还有/).map(part=>{
      if(!/^[\p{L}\p{N}·]{1,12}$/u.test(part)||/不接|不去|请假|取消|简介|拒接/.test(part))
        invalid('请列出具体喜好，例如“我喜欢面食和点心”。')
      if(['米饭','饭'].includes(part))return '饭类'
      if(['面条','面'].includes(part))return '面食'
      return part
    }))]
    if(value.length>6)invalid('请最多填写 6 项餐品喜好。')
    return {kind:'preferences',value}
  }
  if(/请假|休假|休息|暂停接单|不接单/.test(s)){
    const range=s.replace(/^(?:请假|休假|休息|暂停接单|不接单)(?:了)?/,'').replace(/(?:请假|休假|休息|暂停接单|不接单)(?:了|啦)?$/,'').replace(/^(今天|明天|后天)?从/,'$1')
    return leaveRange(range)
  }
  const m=s.match(/^(取消不接|取消不去|取消不送到|恢复接|可以接|可以去|恢复去|不再接|不想接|不接|不去|不送到|拒接|拒绝接)(.+?)(?:的?订单|的?单子|的?单)?(?:了|啦)?$/)
  if(!m)invalid('没听懂这句。试试「不接奶茶单」「11点到13点请假」或「简介改成喜欢散步」。')
  return m[2].split(/和|、|以及/).map(part=>{
    const rule=classify(part,people,map)
    if(m[1].endsWith('去')&&rule.kind!=='canteen')invalid('请用地图上的食堂名称，例如「不去一食堂」。')
    return {...rule,remove:/^(取消|恢复|可以)/.test(m[1])}
  })
}
export function interpret(text,people,map){
  if(typeof text!=='string'||!text.trim()||text.length>240)invalid('请用 240 字以内描述要修改的内容。')
  if(/kcnact|sk[a-z0-9_]{16,}|bearer|api_?key|密钥/i.test(text.normalize('NFKC').replace(/[\s-]+/g,'')))
    invalid('请移除敏感信息，只填写虚构资料。')
  const input=text.trim().replace(/^((?:把|将)?(?:我的?)?(?:个人简介|自我介绍|简介|签名|bio))：/i,'$1:').replace(/(请假|休假)[,，]\s*从/g,'$1从')
  const lines=input.split(/[;；\n]+/).flatMap(s=>/^(?:把|将)?(?:我的?)?(?:个人简介|自我介绍|简介|签名|bio)/i.test(s.trim())?[s]:s.split(/[,，。]+/)).map(s=>s.trim()).filter(Boolean)
  if(!lines.length||lines.length>8)invalid('每次可修改 1 至 8 项，用逗号或分号隔开。')
  const changes=lines.flatMap(line=>parseChange(line,people,map))
  if(changes.length>8)invalid('请一次最多修改 8 项。')
  return changes
}

export function planProfile(person,changes){
  const rules=structuredClone(person.rules),updates=[]
  let bio=person.bio,preferences=person.preferences
  for(const change of changes){
    const {kind,value,label,remove}=change
    if(kind==='bio'){
      if(value!==bio){bio=value;updates.push('简介改为「'+value+'」')}
    }else if(kind==='preferences'){
      if(value.join()!==preferences.join()){preferences=value;updates.push('餐品喜好改为'+value.join('、'))}
    }else if(kind==='strict'){
      if(rules.onlyPreferred!==value){rules.onlyPreferred=value;updates.push(value?'只接偏好餐品':'取消只接偏好餐品')}
    }else if(kind==='clearLeave'){
      const remaining=rules.custom.filter(r=>r.kind!=='leave')
      if(remaining.length!==rules.custom.length){rules.custom=remaining;updates.push('取消全部请假时段')}
    }else if(kind==='canteen'){
      const had=rules.blockedCanteens.includes(value)
      if(remove&&had)rules.blockedCanteens=rules.blockedCanteens.filter(n=>n!==value)
      else if(!remove&&!had)rules.blockedCanteens.push(value)
      else continue
      updates.push((remove?'取消 · ':'新增 · ')+label)
    }else{
      const {remove:ignored,...rule}=change
      const found=rules.custom.findIndex(r=>r.label===label)
      if(remove&&found>=0)rules.custom.splice(found,1)
      else if(!remove&&found<0)rules.custom.push(rule)
      else continue
      updates.push((remove?'取消 · ':'新增 · ')+label)
    }
  }
  if(rules.custom.length>32)invalid('接单规则最多 32 条，请先移除不再需要的条件。')
  if(!updates.length||bio===person.bio&&preferences.join()===person.preferences.join()&&JSON.stringify(rules)===JSON.stringify(person.rules))invalid('没有需要修改的内容，请检查当前简介和规则。')
  return {rules,bio,preferences,updates}
}
