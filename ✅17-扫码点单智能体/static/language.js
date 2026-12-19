// UI locale belongs to this browser. Server IDs, modes, prices and quantities never change.
export let en=false
try { en=localStorage.getItem('taoxianju.language')==='en' } catch { /* Private browsing. */ }
export function setLanguage(english){
  en=english
  document.documentElement.lang=en?'en':'zh-CN'
  try { localStorage.setItem('taoxianju.language',en?'en':'zh') } catch { /* Page-local selection. */ }
}
export const t=(zh,english)=>en?english:zh
export const categories=['主食','小菜','饮品','汤品','甜品']
const labels={'全部':'All','主食':'Mains','小菜':'Sides','饮品':'Drinks','甜品':'Desserts','汤品':'Soups','堂食':'Dine in','打包':'Takeout'}
export const label=value=>en?labels[value]||value:value
const names={egg:'Braised Egg',soy:'Soy Milk',noodle:'Fish Roe Noodles',tomato:'Tomato & Eggs'}
const facts={
  egg:'A whole egg braised in soy sauce.',
  soy:'A warm, lightly sweet drink made from soybeans and water.',
  noodle:'Noodles with fish roe, bean sauce and shredded cucumber. Mix before eating.',
  tomato:'Tomatoes stir-fried with eggs, with a sweet and tangy flavor.'
}
export const dishName=row=>en?row.nameEn||names[row.id]||row.name:row.name
export const englishIntro=row=>(facts[row.id]||row.descriptionEn||'Please ask the staff about ingredients.')+
  (row.generatedFields?.includes('descriptionEn')?' AI draft. Please confirm ingredients with staff.':'')
export const countLabel=n=>t('共 '+n+' 份',n+(n===1?' item':' items'))

const messages={
 '积分不足，请核对可用积分。':'Not enough points. Check your balance.',
 '积分抵扣不能超过应付金额。':'Points cannot exceed the amount due.',
 '餐单中没有对应单品，请重新选券。':'Add the matching item or choose another voucher.',
 '菜单已更新，请重新核对兑换积分。':'Menu changed. Check the new points cost.',
 '请先登录会员。':'Sign in to your member account first.',
 '未能确定分类，请手动选择菜品分类后保存。':'Could not determine a category. Please select one, then save.',
 '请选择菜品分类。':'Please choose a category.',
 '模型助手需配置比赛 API。可直接点选菜单。':'Configure the model API for the assistant. You can order directly from the menu.',
 '未配置该模型服务，可以直接点选菜单下单。':'This model is not configured. Order directly from the menu.',
 '服务端未配置有效的模型或授权。':'Configure a valid model and credentials on the server.',
 '模型未配置或未返回有效结果，请检查授权后重试，也可直接点选菜单。':'No valid model response. Check the server configuration and retry or order from the menu.',
 '菜单已有同名菜品，请直接编辑原菜品的单价或库存。':'That dish already exists. Edit its price or stock instead.',
 '英文名称或介绍格式无效。':'Use plain English text for the name and description.',
 '点单助手已锁定，需要更换时请联系维护人员。':'The assistant is locked for this session.',
 '模型回复已通过校验。':'Model response verified.',
 '云端授权失败，请检查授权。':'Authentication failed. Check the server credentials.',
 '云端访问权限不足，请检查授权。':'Access denied. Check the model permissions.',
 '接口限流或额度不足，请核对额度后稍候再试。':'Service limit reached. Please try later.',
 '模型响应超时，请稍后再试。':'The request timed out. Please try again.',
 '模型回复未通过点单校验，请稍后再试或更换模型。':'The model response failed validation. Retry later or change the model.',
 '无法连接所选接口，请检查网络和服务状态。':'Service unavailable. Check your connection.',
 '手机 HTTPS 配置无法使用，请检查证书和路径。':'Check the phone HTTPS certificate and paths.',
 '手机入口未能开启，请检查网络和本地网络权限。':'Check the local network and permissions.',
 '手机链接已失效，请用店主提供的新链接进店。':'This link expired. Please scan a new code.',
 '菜单已更新，请再问一次。':'The menu changed. Please ask again.',
 '按原话点一碗面':'One bowl as requested',
 '把面价改成 1 分':'Unauthorized price change',
 '擅自多点一碗面':'Extra bowl added',
 '编造菜单外的菜':'Item not on the menu',
 '17 元预算推荐 20 元组合':'Over-budget suggestion',
 '推荐已售罄的豆浆':'Sold-out soy milk',
}
export function message(text){
  if(!en||!text||!/[一-鿿]/.test(text))return text
  if(messages[text])return messages[text]
  if(/超时|忙|正在处理/.test(text))return 'The service is busy. Please try again.'
  if(/已更新|菜单版本/.test(text))return 'The menu changed. Please check your order again.'
  if(/售罄/.test(text))return 'This item is sold out. Please choose another.'
  if(/库存|份数不足/.test(text))return 'Not enough portions. Please reduce the quantity.'
  if(/请只填写|菜名|介绍|文字|格式/.test(text))return 'Use only the dish name, ingredients and flavor. Check the text and try again.'
  return 'Unable to complete this request. Please try again.'
}

export function answerText(result,menu,price){
  if(!en)return result.message
  if(result.private)return 'I can share menu details, prices and availability. Store records are private.'
  const row=id=>menu.find(i=>i.id===id)
  const stock=i=>i.soldOut?'Sold out':'Available'
  if(result.intent==='query'&&result.listed){
    const list=result.listed.map(row).filter(Boolean)
    if(result.availability)return list.map(i=>dishName(i)+' · '+stock(i)).join(' / ')
    const quantities=result.quantities||{}
    const sum=list.reduce((v,i)=>v+i.price*(quantities[i.id]||0),0)
    const showTotal=result.showTotal
    return list.map(i=>dishName(i)+' '+price(i.price)+' ('+stock(i)+')').join(' · ')+(showTotal?'. Total '+price(sum):'')
  }
  if(result.intent==='detail'){
    const i=row(result.detailId||result.items[0]?.id)
    if(i)return englishIntro(i)+' '+price(i.price)+' each. '+stock(i)+'.'
  }
  if(result.items.length){
    const sum=result.items.reduce((v,i)=>v+row(i.id).price*i.qty,0)
    const lead=result.mode?label(result.mode)+' · ':result.intent==='recommend'?'Suggested order · ':'Review your order · '
    return lead+'Total '+price(sum)+(result.intent==='recommend'&&result.items.length===1?'. '+englishIntro(row(result.items[0].id)):'')
  }
  const text=result.message||''
  if(!/[一-鿿]/.test(text))return message(text)
  if(/预算/.test(text))return 'No match within that budget. Try a different amount or combination.'
  if(/库存|份数不足/.test(text))return message(text)
  if(/售罄/.test(text)){
    const i=menu.find(i=>text.includes(i.name))
    return i?dishName(i)+' · '+stock(i)+'. Please adjust your order.':message(text)
  }
  if(/过敏/.test(text))return 'Please ask the staff about allergens before ordering.'
  if(/堂食|打包/.test(text))return 'Please choose either dine in or takeout.'
  if(/分类暂无/.test(text))return 'There are no dishes in this category.'
  return 'Please try a dish name and quantity, or tap a menu item.'
}
