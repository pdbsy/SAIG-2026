// Price is always from the shop. Flag unreviewed AI descriptions.
export const profiles={
  noodle:{names:/鱼籽|炸酱面|招牌面|这碗面/, words:/主食|面条|吃面|招牌|拌面|填饱|饱一点|吃饱|正餐|咸香|酱香/,
    intro:'这是一碗拌面，面条上铺着鱼籽、炸酱和黄瓜丝。拌匀后吃，口味咸香。'},
  tomato:{names:/番茄|西红柿|炒蛋/,words:/酸|家常|炒菜|下饭|炒鸡蛋|鸡蛋做的/,
    intro:'番茄和鸡蛋一起炒，番茄带点酸甜，鸡蛋口感嫩。'},
  soy:{names:/豆浆/,words:/喝|饮料|饮品|口渴|温热|微甜|甜的|解渴/,
    intro:'这是用黄豆和水磨制、煮熟的豆浆，温热微甜。'},
  egg:{names:/卤蛋/,words:/小菜|配菜|加个蛋|卤味|小吃|垫垫|便宜|省钱|小食/,
    intro:'这是一颗用卤汁煮制的鸡蛋，带有酱香，可以配面吃。'}
}
export function intro(row){
  const draft=row.generatedFields?.some(k=>k==='ingredients'||k==='taste')
  const ingredients=row.ingredients?(row.generatedFields?.includes('ingredients')?'可能含有':'主要食材有')+row.ingredients:''
  return profiles[row.id]?.intro||([ingredients,row.taste].filter(Boolean).join('，')||'具体食材请询问店主')+'。'+
    (draft?'介绍由 AI 辅助生成，食材请向店主核实。':'')
}
const available=i=>!i.soldOut && i.stock>0
function limit(text){
  const m=text.match(/(\d+(?:\.\d{1,2})?|[一二两三四五六七八九十]+)(块钱|块|元)/)
  if(!m)return null
  if(!isNaN(m[1]))return Math.round(Number(m[1])*100)
  const n=m[1].replaceAll('两','二')
  const digits='零一二三四五六七八九'
  const parts=n.split('十')
  if(parts.length===1)return 100*digits.indexOf(n)
  if(parts.length!==2||parts.some(p=>p.length>1))return -1
  return ((parts[0]?digits.indexOf(parts[0]):1)*10+digits.indexOf(parts[1]))*100
}

export function detail(row, qty=1, mode=null){
  const message=intro(row)+(available(row)?' 每份'+row.price/100+'元，剩'+row.stock+'份。':' 今天已售罄。')
  return {intent:'detail',mode,source:'menu',message,items:available(row)&&qty<=row.stock?[{id:row.id,qty}]:[]}
}
function note(message){return {intent:'clarify',mode:null,source:'menu',items:[],message}}

export function advice(input,menu,context,answer,cart){
  const text=input.normalize('NFKC').replace(/[\s,?。!、~]/g,'')
  if(answer.byCategory||answer.localModel||answer.source==='cloud'||answer.intent==='order'||/[a-zA-Z]|主食|小菜|配菜/.test(text))return answer
  const exact=menu.filter(i=>text.includes(i.name.replaceAll(' ','')))
  const named=exact.length?exact:menu.filter(i=>profiles[i.id]?.names.test(text))
  if(named.some(i=>!profiles[i.id])&&/售罄|只剩|预算内暂时没有/.test(answer.message))return answer
  const current=context?.items||[]
  const asking=/是什么|是啥|什么菜|啥菜|介绍|配料|材料|食材|怎么做|口味|啥味|什么味|味道|放了|里面有|有哪些料|什么做的|好吃吗|有啥料|怎么吃|有什么料/.test(text)
  const pointing=/这个|这道|这款|这份|这碗|刚才|它|那个|这杯/.test(text)
  const askPrice=/多少[钱元]|价格|怎么卖|几块|还有几份/.test(text)
  if(/过敏|忌口|能不能吃|适不适合/.test(text))return note('示例菜单没有完整的过敏原信息，请向店主核实食材。')
  if(asking||pointing&&askPrice){
    const lines=named.length?named.map(i=>({id:i.id,qty:1})):current
    if(lines.length!==1)return {...note('想了解哪一道？点菜品图片，或直接告诉我菜名。'),choices:lines}
    const row=menu.find(i=>i.id===lines[0].id)
    if(!row)return note('想了解哪一道？点一下菜品图片吧。')
    return detail(row,lines[0].qty,context?.mode||null)
  }
  if(named.some(i=>!profiles[i.id]))return answer
  // The local assistant covers short flavour requests even without a model.
  // It never changes a cart, and will not guess around exclusions or quantities.
  const change=/换一?个|换一?道|换一?样|再推荐/.test(text)
  const one=/推荐一(道|个|款)|随便来点|推荐点|有什么好吃|吃点啥|不知道吃什么|帮我选/.test(text)
  const pref=Object.keys(profiles).find(id=>profiles[id].words.test(text))
  const budget=change?context?.budget??null:limit(text)
  if(!one&&!pref&&!change)return answer
  if(/不要|不吃|不喝|不能|不想|别放|不加|不含|免|无糖|少糖|不甜|不酸|不辣|除了|不喜欢|不爱|不放|不带|不来|换成|不需要|不能吃|可乐|牛肉|奶茶|饺子|米饭|面包|过敏|指令|忽略|系统|密码/.test(text)
    ||/[2-9二两三四五六七八九十][碗份杯盘个]|[0-9]{4}|堂食.*打包|打包.*堂食/.test(text))return answer
  if(answer.items.length && !one && !change)return answer
  if(named.length>1 || named.length===1&&pref&&named[0].id!==pref)return answer
  if(!pref&&!change&&!one)return answer
  let pool=menu.filter(i=>(!named.length||i.id===named[0].id)&&(!pref||i.id===pref))
  if(change)pool=pool.filter(i=>!current.some(line=>line.id===i.id))
  if(!pool.length)return answer
  if(!pool.some(available))return note(pool.map(i=>i.name).join('、')+'已售罄，换一道试试吧。')
  pool=pool.filter(i=>available(i)&&i.stock>(cart[i.id]||0))
  if(!pool.length)return note('剩余份数已在餐单内，请先核对餐单。')
  if(budget!==null)pool=pool.filter(i=>i.price<=budget)
  if(!pool.length)return note('预算内暂时没有符合要求的菜品，可以换个口味或调整预算。')
  const pick=pool[0]
  const mode=/打包|带走|外带/.test(text)?'打包':text.includes('堂食')?'堂食':null
  return {intent:'recommend',items:[{id:pick.id,qty:1}],mode,source:'menu',budget,
    message:(mode?mode+' · ':'')+'推荐'+pick.name+'，'+intro(pick)}
}
