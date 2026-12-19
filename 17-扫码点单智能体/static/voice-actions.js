// Only explicitly sent text goes to the menu assistant.
// No selector, JavaScript or command text from a provider is executed.
const variants={別:'别',確:'确',認:'认',單:'单',購:'购',車:'车',這:'这',個:'个',湯:'汤',飯:'饭',點:'点',語:'语',開:'开',關:'关',麵:'面',還:'还',飲:'饮',換:'换',幫:'帮',請:'请',聽:'听',閉:'闭',讀:'读',減:'减',訂:'订',歷:'历',覽:'览',擇:'择',選:'选',顯:'显',餘:'余',帶:'带',刪:'删',來:'来',盤:'盘',兩:'两',裡:'里',實:'实',結:'结',賬:'账',帳:'帐',買:'买',錢:'钱',夠:'够',樣:'样',謝:'谢',沒:'没',號:'号',過:'过',頁:'页',給:'给',說:'说',聲:'声',簡:'简',麥:'麦',風:'风',類:'类',顧:'顾',蝦:'虾',雞:'鸡',醬:'酱',魚:'鱼',漿:'浆',滷:'卤',鹵:'卤',熱:'热',繼:'继',續:'续',幾:'几'}
const clean=text=>text.normalize('NFKC').toLowerCase().replace(/[\u3400-\u9fff]/g,c=>variants[c]||c).trim()
const compact=text=>clean(text).replace(/[\s,、。.!！]/g,'')
const amounts={一:1,两:2,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10,one:1,two:2,three:3,four:4,five:5}
const number=s=>amounts[s]||Number(s)
const groups={
  '全部':'全部','菜单':'全部','全部菜品':'全部',menu:'全部',all:'全部',
  '主食':'主食',mains:'主食','小菜':'小菜','配菜':'小菜',sides:'小菜','饮品':'饮品','饮料':'饮品',drinks:'饮品',
  '汤品':'汤品',soups:'汤品','甜品':'甜品',desserts:'甜品'
}
const synonyms={
  noodle:['炸酱面','面条','noodles'],tomato:['西红柿炒蛋','西红柿炒鸡蛋','番茄炒鸡蛋','tomatoandeggs'],
  egg:['卤鸡蛋','braisedegg'],soy:['soymilk']
}
function target(name,menu){
  name=name.replace(/^(?:刚才|刚刚|之前)(?:点的|要的|的|那一?[杯碗份盘个])(?=.)/,'')
  if(!name||/^(?:(?:刚才|刚刚)?(?:这|那)(?:个|份|杯|碗|道菜|一份)|它|it|this|that)$/.test(name))return {current:true}
  if(name==='面'){
    const noodles=menu.filter(i=>i.name.endsWith('面'))
    return {id:noodles.length===1?noodles[0].id:null}
  }
  const index=name.match(/^第([一二三四五六七八九十\d])(?:个|道|份|款)?(?:菜)?$/)
  if(index)return {index:number(index[1])-1}
  const exact=menu.filter(i=>[i.name,i.nameEn].some(n=>n&&compact(n)===name))
  const hits=exact.length?exact:menu.filter(i=>synonyms[i.id]?.includes(name))
  return {id:hits.length===1?hits[0].id:null}
}

function removal(q,menu){
  const match=q.match(/^(?:我)?(?:先)?(?:不要|取消掉?|去掉|拿掉|删掉|移除|别加|不点|remove|cancel|no)(.{1,48}?)(?:了)?(?:(?:帮我|给我)?(?:去掉|删掉|拿掉))?$/)
    ||q.match(/^(?:把)?(.{1,48}?)(?:都|先)?(?:不要了?|取消掉?|删掉|去掉|拿掉|移除)$/)
  if(!match)return
  const name=match[1].replace(/^(?:那|这)一?[杯碗个份盘](?=.)/,'')
  const count=name.match(/^([1-9]\d?|[一二两三四五六七八九十])[份碗杯盘个颗道](?=.)/)
  const dest=target(count?name.slice(count[0].length):name,menu)
  if(dest.id||dest.index!==undefined||dest.current)
    return count?{action:'minus',...dest,qty:number(count[1])}:{action:'remove',...dest}
}

// A streaming caption is a replacement for the entire phrase. Only accept
// complete clauses naming unambiguous menu items. No substring-based adds.
function spokenOrder(raw,menu){
  if(/[?？]|吗|多少|什么|怎么|推荐|介绍|口味|食材|价格|还有|过敏|不吃|不喝|不想|算了|不对/.test(raw))return
  if(/^[a-z\d ,.'-]+$/.test(raw)){
    const sentence=raw.replace(/[. ]+$/,'').replace(/(?:,? please)$/,'').replace(/^(?:please )?(?:add |i want |i'd like )?/,'')
    const how=sentence.match(/,? (to go|takeout|dine in)$/)
    const items=[]
    for(const part of (how?sentence.slice(0,-how[0].length):sentence).split(/,? and |, */)){
      const line=part.match(/^(?:(a|one|two|three|four|five|[1-9]\d?) )?(?:(?:bowls?|cups?|servings?) of )?(.+)$/)
      if(!line)return
      const {id}=target(compact(line[2]),menu)
      if(!id)return
      items.push({id,qty:!line[1]||line[1]==='a'?1:number(line[1])})
    }
    return {action:'order',items,mode:how?(how[1]==='dine in'?'堂食':'打包'):null}
  }
  let body=raw.replace(/\s+/g,'').replace(/[。.!！,]+$/,'').replace(/(?:谢谢你?|就好|吧)$/,'')
  const ending=body.match(/(?:可以了|就这些|买单|结账)$/)?.[0]
  if(ending)body=body.slice(0,-ending.length).replace(/[。.,]+$/,'')
  const how=body.match(/(?:打包|带走|外带|堂食)$/)?.[0]
  if(how)body=body.slice(0,-how.length).replace(/[。.,]+$/,'')
  if(!body)return
  const items=[]
  for(let part of body.split(/[,、。.！!]+|以及|和|(?=再来|再加|还要|再要|不要|取消)/).filter(Boolean)){
    part=part.replace(/^(?:嗯|呃|小陶)?(?:麻烦你|请你|请|麻烦)?(?:帮我|给我|替我)?/,'')
    const cancel=removal(part,menu)
    if(cancel?.id){
      items.push({id:cancel.id,cancel:true,qty:cancel.qty})
      continue
    }
    const removing=items.at(-1)?.cancel
    const verb=part.match(/^(?:我想要|我想点|我要点|我要|我点|还要|再要|再来|再加|加上|点上|加|来|要|点)/)
      ||(removing&&part.match(/^换成/))
    if(verb)part=part.slice(verb[0].length)
    const count=part.match(/^([1-9]\d?|[一二两三四五六七八九十])?([份碗杯盘个颗道])/)
    if(count)part=part.slice(count[0].length)
    const post=!count&&part.match(/([1-9]\d?|[一二两三四五六七八九十])([份碗杯盘个颗道])$/)
    if(post)part=part.slice(0,-post[0].length)
    const {id}=target(part,menu)
    if(!id||(!verb&&!count&&!post&&part.length===1))return
    const unit=count?.[2]||post?.[2]
    const allowed={noodle:'碗份',soy:'杯份',tomato:'盘份道',egg:'个颗份'}[id]
    if(unit&&allowed&&!allowed.includes(unit))return
    const qty=number(count?.[1]||post?.[1]||'1')
    // In “不要豆浆和卤蛋”, the second name shares the same negation.
    items.push(removing&&!verb?{id,cancel:true,qty:count||post?qty:undefined}:{id,qty})
  }
  if(items.length)return {action:'order',items,mode:how?(how==='堂食'?'堂食':'打包'):null,end:ending?endCue(ending):null}
}

// Questions and exclusions must never become orders even on a weak fallback.
export function orderRequest(text){
  const raw=clean(text)
  return !/[?？]|吗|呢|多少|什么|怎么|能否|推荐|介绍|口味|食材|价格|还有|过敏|不|别|取消|去掉|删除|撤销|算了|几块|预算|\b(?:what|how|why|any|can|could|not|no|without|remove|cancel|recommend)\b/.test(raw)
    && /来|点|加|要|[份杯碗盘个]|\b(?:add|order|one|two|three|four|five|please|want|like)\b/.test(raw)
}

// Ambiguous endings never stop listening or advance to checkout.
export function endCue(text){
  const raw=clean(text)
  const words=compact(raw).replace(/(?:呢|呀|啊)$/,'')
  if(/^(?:我)?(?:还没说完|先别买单|还要看看|再等一下|我再看一下)(?:我还要看看)?$/.test(words))return 'continue'
  if(/^(?:嗯|那)?就(?:这样|这些|这么多)(?:就)?可以了(?:谢谢)?$/.test(words))return 'finish'
  if(/^(?:今天的菜|今天)?就?先?点到这里(?:好了|吧)?$/.test(words))return 'finish'
  if(/^(?:(?:先|暂时)?(?:别|不要|不用|不)(?:买单|结账|结束)|还没点完|我还没点完|我还没说完|先等等|等一下|等一等|再想想|我再想想|继续听|不要结束|notyet|keepgoing|donotstop|wait)$/.test(words))return 'continue'
  if(/[?？]|吗|怎么|能否|还没|还要|还想|先别|先不|不要|不想|不用买|别买|别结|什么时候|比如|如果|说的是|差不多多少钱|多少钱|还有|怎么样|没点完|不够|买单前|买单后|还得|再加|还得加|能不能|是不是/.test(raw))return null
  const plain=words.replace(/^(?:嗯|那就|那|好嘞|好|行)(?=可以了|就这些|就这样|买单|结账)/,'')
    .replace(/^(?:小陶)?(?:麻烦你|请你|请|麻烦)?(?:帮我|给我|替我|我要|我想|please)?/,'').replace(/(?:谢谢你|谢谢|多谢|please|thanks|thankyou)$/,'').replace(/[啊呀啦吧哦哈]$/,'')
  if(/^(?:去)?(?:买单|埋单|结账|结帐|结算|付款|付钱|算账|结一下账|买一下单|买单了|结账了|checkout|pay|thebill|check|bill|canihavethebill)$/.test(plain))return 'checkout'
  if(/^(?:可以了|好了|就这样了?|就这些了?|就这么多了?|就到这里?|就行了|吃这些就够了|已经够了|够了|点好了|点完了|我点完了|没了|不用了|不点了|结束|结束点单|停止点单|结束语音|停止语音|done|i'?mdone|that'?sall|thatwillbeall|that'?sit|enough|finished)$/.test(plain))return 'finish'
  if(raw.length<=80&&/买单|埋单|结.{0,3}[账帐算]|算.{0,3}[账帐钱]|付.{0,3}[钱款]|收钱|可以了|好了|完了|够了|就这些|就这么|就行|就这样|差不多了|结束|到这|到此|齐了|不用再|先这样|收工|\b(?:bill|check|pay|checkout|done|finished|enough|that'?s all)\b/.test(raw))return 'interpret'
  return null
}

export function voiceAction(text,menu){
  let raw=clean(text)
  // Only the entire, standalone phrase can confirm. Never strip questions or negations.
  if(/^(?:确\s*认\s*下\s*单|(?:confirm|place)(?:\s+my)?\s+order)[.!。！]*$/.test(raw))return {action:'submit'}
  if(/^(?:发送|send)[.!。！]*$/.test(raw))return {action:'send'}
  // Correct only known dish names. A new dish with the heard name wins.
  for(const [heard,name] of [['鱼子炸酱面','鱼籽炸酱面'],['鱼仔炸酱面','鱼籽炸酱面'],['炸浆面','炸酱面'],['鲁蛋','卤蛋'],['卤旦','卤蛋']]){
    if(menu.some(row=>row.name.includes(name))&&!menu.some(row=>row.name.includes(heard)))raw=raw.replaceAll(heard,name)
  }
  if(!menu.some(row=>row.name.includes('大包')))raw=raw.replace(/([浆面蛋汤饭菜。，,成要带我])大包(?=[吧啊呀呢啦，,。.!！\s]|$)/g,'$1打包')
  const q=compact(raw).replace(/^(?:嗯|呃|那个|小陶)?(?:麻烦你|请你|请|麻烦)?(?:帮我|给我|替我|please)?/,'')
    .replace(/(?:吧|谢谢|please)$/,'').replace(/^(?:先)(?=看看|看一下|查看|打开)/,'')
    .replace(/(?:唐食|糖食)(?=好了$|就行$)/,'堂食')
  if(/^(?:停止|关闭|退出|结束|取消)(?:语音(?:点单|控制|模式|操作|输入)?|麦克风|监听|收音|听写)$|^(?:别听了|stoplistening|exitvoice|turnoffthemic)$/.test(q))return {action:'stop'}
  // A correction can replace an earlier quantity, but it cannot be used
  // to fuzzily match or invent the separate "Place order" confirmation.
  let revision=q.match(/^(?:我想要|来|我要|要)?(.{0,18}?)(?:要|来)?[一二两三四五六七八九十1-9](?:份|碗|盘|杯|个)(?:不对|说错了|算了|还是)(?:改成|只要|要|还是)?([一二两三四五六七八九十1-9])(?:份|碗|杯|个|盘)(?:就行了?|就好|就可以了)?$/)
  if(!revision)revision=q.match(/^(.{0,18}?)(?:我只要|只要|就要|我只想要|还是要|改回|还是改成)([一二两三四五六七八九十1-9])(?:个|盘|份|碗|杯)(?:就行了?|就好)?$/)
  if(revision)return {action:'set',...target(revision[1],menu),qty:number(revision[2])}
  if(/^(?:算了|不对|那|我想了下)?(?:还是|就|那就|给我)?(?:改成|改为|换成|选|用)?(?:在这儿吃|在这吃|在店里吃|堂食)(?:好了|吧|就行)?$/.test(q))return {action:'mode',mode:'堂食'}
  if(/^(?:算了|不对|那|我想了下)?(?:还是|就|那就|给我)?(?:改成|改为|换成|选|用)?(?:打包|带回去吃|带走)(?:好了|吧|就行)?$/.test(q))return {action:'mode',mode:'打包'}
  if(/^(?:这道菜|这个|这份|这碗|这杯)先不要了?$/.test(q))return {action:'back'}
  if(/^(?:撤销|撤回|取消)(?:刚才的?|刚刚的?|上一(?:步|个|份|次))?(?:操作|加的|点的)?$|^undo(?:last)?$/.test(q))
    return {action:'undo',generic:q==='取消'}
  if(/^(?:我)?(?:先)?(?:不要|别|取消)(?:确认)?下单了?$/.test(q))return {action:'back'}
  if(/^(?:就)?把(?:刚才你|你刚才)推荐的那(?:道|份)(?:给我|帮我)?(?:添上|加上)呗?$/.test(q))return {action:'apply',current:true}
  const remove=removal(q,menu)
  if(remove)return remove
  const order=spokenOrder(raw,menu)
  if(order)return order
  const put=q.match(/^(?:把)?(?:刚才|刚刚)?(?:这|那)(?:个|一?碗|份|道|杯|盘)(.{0,18}?)(?:给我|帮我)?(?:放进|加到|放到|放入|加入)(?:我的)?(?:餐单|购物车)(?:里|里边|里面)?$/)
  if(put)return {action:'apply',...target(put[1]||'这个',menu)}
  if(/^(?:哎|爱|诶|好|行|那)?(?:这个不错|看起来不错|听起来不错|这个挺好|可以)?就(?:选|点|要|来)?(?:它|他|这个|这个了|刚才那个)(?:了|就好|就行)?$/.test(q))return {action:'apply',current:true}
  const cue=endCue(raw)
  const containsDish=menu.some(i=>[i.name,i.nameEn].some(name=>name&&compact(raw).includes(compact(name))))
  if(cue==='interpret'&&(containsDish||/[份盘杯碗]|想吃|推荐|味道|口味|价格|食材/.test(q)))return null
  if(cue)return {action:cue}
  if(/^(?:语音帮助|可以说什么[?？]?|怎么用语音[?？]?|帮助|help|voicehelp)$/.test(q))return {action:'help'}
  if(/^(?:先不要|不要了|先不加|不要这个|算了|取消|关闭回复|关掉推荐|取消推荐|取消下单|不要下单|别下单|返回修改|返回点单|继续点单|返回|回去|返回菜单|上一步|关闭|goback|back|nothanks|cancel|editorder|backtomenu|keepordering|closereply)$/.test(q))return {action:'back'}
  if(/^(?:放入餐单|放进餐单|加到餐单|加入(?:餐单|购物车|菜单)|加进(?:餐单|购物车)|加进去|就(?:要|选|点)?这个|我要这个|要这个|加上这个|这个我要了|都要了?|都加上|全部加入|add(?:this|it|these|all)?(?:to(?:my)?(?:order|cart))?|takethisone)$/.test(q))return {action:'apply'}
  if(/^(?:去确认|去下单|下单|确认餐单|核对(?:一下)?(?:餐单|订单)|(?:打开|看下|看看|查看|看一下)?(?:我的)?(?:餐单|购物车)|review(?:my)?order|review|show(?:my)?cart)$/.test(q))return {action:'review'}
  if(/^(?:(?:查看|打开|看下|看看|看一下|查一下)?(?:我的订单|历史订单|已下订单|订单记录|订单历史)|(?:show|open)?myorders)$/.test(q))return {action:'history'}
  if(/^(?:查看更多订单|查看更多|下一页|loadolderorders|moreorders)$/.test(q))return {action:'more'}
  if(/^(?:听介绍|读给我听|念给我听|读一下|朗读|读出来|介绍一下|listen|readaloud|readit|readittome)$/.test(q))return {action:'listen'}
  if(/^(?:清空餐单|清空购物车|清空|全部清空|clear(?:my)?(?:cart|order))$/.test(q))return {action:'clear'}
  if(/^(?:改为|改成|选|切换到|我要|我想|换成|选择|换到)?(?:打包|带走|外带|带走吃|takeout|togo|makeittogo|switchtotakeout)$/.test(q))return {action:'mode',mode:'打包'}
  if(/^(?:改为|改成|选|切换到|我要|我想|换成|选择|换到)?(?:堂食|在店里吃|在这吃|在这里吃|dinein|switchtodinein)$/.test(q))return {action:'mode',mode:'堂食'}
  if(/^(?:打开大字模式|大字模式|字大一点|放大字体|largetext)$/.test(q))return {action:'large',on:true}
  if(/^(?:关闭大字模式|恢复字号|正常字号|normaltext)$/.test(q))return {action:'large',on:false}
  const group=q.replace(/^(?:切换到|打开|看看|查看|看一下|显示|只看|我想看|show(?:me)?|open)/,'')
  if(Object.hasOwn(groups,group))return {action:'category',group:groups[group]}
  let m=q.match(/^(?:把)?(.{0,48}?)(?:改成|改为|换成|调到|要)([1-9]\d?|[一二两三四五六七八九十])(?:份|碗|杯|盘|个)$/)
    ||q.match(/^(?:change|set)(.{1,48}?)to([1-9]\d?|one|two|three|four|five)$/)
  if(m){
    const dest=target(m[1]==='我'?'':m[1],menu)
    if(dest.id!==null)return {action:'set',...dest,qty:number(m[2])}
  }
  m=q.match(/^(?:把)?(.{0,48}?)(再加|加|多加|再来|减少|减|少)(?:一|1)(?:份|碗|杯|盘|个)(.{0,48})$/)
  if(m&&(!m[1]||!m[3])){
    const dest=target(m[1]||m[3],menu)
    if(dest.id!==null)return {action:/减|少/.test(m[2])?'minus':'plus',...dest}
  }
  m=q.match(/^(?:删除|去掉|移除|删掉|取消|拿掉|remove)(.{1,48})$/)||q.match(/^(?:把)?(.{1,48}?)(?:删掉|去掉|不要了|移除)$/)
  if(m)return {action:'remove',...target(m[1],menu)}
  m=q.match(/^(?:点开|打开|看看|介绍一下|选择|选|点一下|点|showme)(.{1,48})$/)
  if(m){
    const dest=target(m[1],menu)
    if(dest.id||dest.index!==undefined)return {action:'detail',...dest}
  }
  return null
}
