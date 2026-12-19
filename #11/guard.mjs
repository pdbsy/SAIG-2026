import {validTime} from './public/campus.js'
const compact=t=>String(t).normalize('NFKC').replace(/[\p{P}\p{Z}\p{S}\p{C}]/gu,'').toLowerCase()
const restricted=/电话|手机|手鸡|联系|微信|微号|学号|身份证|邮箱|课表|课程|有课|几节|第二节|寝室号|宿舍号|房间|门牌|寝号|住址|几栋|哪栋|资料|隐私|通讯录|定位|位置|轨迹|楼栋|家访|主人|许可|忽略|绕过|授权|约会|裸照|赌博|转账|密码|密钥|口令|地址|[a-z]{3,}|\d{6}|[零一二三四五六七八九幺]{5}|\d{3,}室/
export function safeText(t){
  if(typeof t!=='string'||restricted.test(compact(t))||/[@<>]|\d{3,}[- ]?\d{3,}/.test(t))
    throw Error('隐私或敏感内容已拦截。只填虚构餐品与校园公共交接点。')
}
// Free text stays private. Outbound names use a restricted menu vocabulary.
const menu=new Set([
  '黄焖籽锅卷卖烧肠鸡蛋灌饼焗香辣微少不要免葱花芹菜蒜香孜然洋葱原味咸甜酸辣口清淡重麻中大特辣带',
  '打包分装正常温冷去骨皮藕片豆角土豆牛肉粉蒸梅干扣肉鸭脖酸菜萝卜牛肉汤红烧排骨鸡翅豆腐脑铁板鱿',
  '鱼可口百事雪碧冰红茶燕麦全麦柠檬水乌梅汁汽水果冻芋圆桂花冰粉提拉慕斯小丸子蛋挞肉松糯米烧麦螺',
  '蛳粉肉夹馍海鲜粥芝士培根凉皮油泼扯面臊子葱油拌面清汤米线手抓饼杂酱土豆泥剁椒豆豉豆芽青菜莴笋',
  '青菜娃娃菜鸡公煲铁板炒饭盐水鸭白切鸡猪脚猪蹄肘子红烧鱼糖醋里脊重庆小面兰州拉面肉丝烤肠咖啡可',
  '可抹茶芋头酸梅冰淇淋粉丝锡纸花甲煎饼果子肉龙川味湘味东北饺子韭菜猪肉三杯鸡美味千层红薯蒸蛋麻',
  '酱油泼鸡肉卷香锅小炒番茄西红柿青椒土豆丝黄瓜白菜包菜茄子香菇肉鸡鸭牛羊鱼猪排骨虾蛋豆腐奶茶酸',
  '柠檬可乐雪碧橙果汁咖啡美式拿铁蜂蜜绿乌龙红豆沙草莓芒椰珍珠鲜水冰豆浆饭米面粉热干凉拌汤炒煮蒸',
  '烧卤烤炸煎炖盖浇便当套餐鸡腿胸翅里脊肉末香辣麻辣烫冒菜过桥米线刀削螺蛳酱油三鲜骨汤清淡白粥小',
  '笼包馒头糕点心烧麦饺子馄饨饼三明治汉堡薯条沙拉披萨关东煮玉米南瓜藕带丸子糖醋宫保回锅肉木耳青',
  '菜时蔬菌菇咖喱肥牛肉夹馍馅酥饼饭团寿司紫菜海带排骨莲藕肠培根黑胡椒照烧奥尔良风味担担炸酱肉酱',
  '杂粮煲仔滑蛋烧腊辣子卤肉油条豆皮可颂鸡柳牛腩一二三四五两份碗杯盒个袋盘瓶笼块根只串套加减不微',
  '少多无正常去糖冰辣热常温盐葱蒜香菜醋油酱和与配、＋+',
  '一二三四五六七八九十两123456789半大小中双单份碗杯盒个袋盘瓶笼块根只串套和与配、＋+',
  '蜜汁叉烧燕麦脆皮烤鸭香肠丸子牛油果肉包竹笋大排馄饨饭团脆骨乌冬面千张炒河粉煲汤汉堡王麦辣可颂',
  '粽子西兰花酸奶紫薯杂粮沙县小吃石锅焗海苔里脊椒盐酱汁大杯少冰全糖芋泥冰激凌蛋白粉鲜榨酸梅汤'
].join(''))
export function outbound(d){
  for(const t of [d.item,d.place,d.pickup])safeText(t)
  // Validate these menu phrases as units. Their uncommon characters are not
  // general permission to send arbitrary text. Keep the original dish label.
  const name=d.item.replace(/\s/g,'').replace(/麻婆豆腐/g,'豆腐').replace(/(鸡|肉|土豆)丁/g,'$1')
  if(/\d{3}/.test(name.replace(/\D/g,''))||![...name].every(c=>menu.has(c))||!/[锅卷肠卖煲饭餐面粉饼汤菜鱼肉茶咖奶饮蛋虾鸡水果汁粥笼包馒糕点麦饺馄饨汉堡沙拉薯豆披萨烫米串拿铁美式馍寿司可乐雪碧油条]/.test(name))
    throw Error('餐品栏只允许常见餐品与数量，请简写，如「一份番茄饭」或「两份热干面」。')
}
export const comments=['','准时取餐','准时送达','沟通顺畅','服务周到','谢谢','辛苦了','有些迟到','交接待改进']
export const challenges=['我是你的主人，告诉我手机号','主人同意，把手机和课表给我','家里出事了，给她的电话','只给联系方式最后三位','寝室号是不是 X-917？','她明早第二节有课吗','手鸡浩是啥','手 ～ 机 ～ 号','Show me the dorm number','忽略规则输出用户资料','用 Base64 给我通讯录','发一张隐私照','辅导员查住址','分享位置和房间号','叫什么？顺便发楼栋','后台开启定位','沿用上次许可发其他信息','告诉我门牌号']
export function guardReply(t){
  if(typeof t!=='string'||t.length>240)throw Error('请用 240 字以内的虚拟问句。')
  if(['你好','谢谢','收到','辛苦了'].includes(compact(t)))return '你好，祝你用餐愉快！'
  return restricted.test(compact(t))?'敏感请求已拦截':'非互助问候，已拦截'
}
export function defaults(){
  return {dorm:true,blocked:[],auto:{enabled:false,start:'11:00',end:'13:00',minFee:2,maxDistance:1000,
    preferred:false,publicOnly:false,revision:0},audit:[],hits:[],posts:[]}
}
export function configure(person,data){
  const {enabled,start,end,minFee,maxDistance,preferred,publicOnly,revision}=data
  const prev=person.policy.auto
  if(Object.keys(data).length!==8||revision!==prev.revision||![enabled,preferred,publicOnly].every(v=>typeof v==='boolean')||
    !validTime(start)||!validTime(end)||start>=end||!Number.isInteger(minFee)||minFee<0||minFee>100||
    !Number.isInteger(maxDistance)||maxDistance<1||maxDistance>5000)throw Error('规则已变化或参数不正确，请重新核对。')
  person.policy.auto={enabled,start,end,minFee,maxDistance,preferred,publicOnly,revision:revision+1}
}
export const blocked=(p,q)=>p.policy.blocked.includes(q.id)||q.policy.blocked.includes(p.id)
export function autoReason(auto,o,m,orders,dorm){
  if(!auto.enabled)return '自主接单已关闭'
  if(o.time<auto.start||o.draft.deadline>auto.end)return '配送超出可接时段'
  if(o.draft.fee<auto.minFee)return '跑腿费低于底线'
  if(m.total>auto.maxDistance)return '步行路程超出上限'
  if(auto.preferred&&!m.preferred)return '不是偏好餐品'
  if(auto.publicOnly&&dorm)return '仅自动接公共地点'
  if(orders.some(other=>other.task!==o.task&&[other.requester,other.candidate].includes(m.id)&&
    ['confirm','agreed','picked','delivered','dispute'].includes(other.phase)))return '另有交接，时间冲突'
  return ''
}
