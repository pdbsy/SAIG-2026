// The lists are per-account. Never write a transcript or a new name into browser storage.
const $=id=>document.getElementById(id);
const lists={menu:'菜单',stock:'备货单'};
const labels={menu:'加入菜单',stock:'加入备货单',once:'单次记录'};
function node(tag,text,style){
  const el=document.createElement(tag);
  el.textContent=text;
  if(style)el.className=style;
  return el;
}
export function renderCatalog({catalog,summary},cash){
  const {noodles,prep}=summary;
  const grams={'鲜面条':noodles.grams,'鱼籽酱':noodles.sauce,'黄豆':prep.grams};
  $('stock-day').textContent=summary.tomorrow.slice(5)+' · '+({sunny:'晴天',rain:'雨天',unknown:'天气未知'}[prep.weather])+' · 模拟';
  for(const kind of ['menu','stock']){
    const items=catalog.filter(r=>r.list===kind);
    $(kind+'-count').textContent=items.length+' 项';
    const rows=$(kind+'-rows');
    if(!items.length){
      rows.replaceChildren(node('p',kind==='menu'?'暂无菜品，点「＋ 加菜品」添加。':'暂无物料，点「＋ 加物料」添加。','empty'));
      continue;
    }
    rows.replaceChildren(...items.map(r=>{
      const row=node('div','','product');
      row.dataset.product=r.product;
      row.dataset.list=kind;
      const info=node('div','','item-name');
      info.append(node('b',r.product));
      const amount=grams[r.product];
      if(kind==='stock')info.append(node('p',amount?'备 '+amount+' 克':'按需备货','detail'));
      const price=node('div',cash(r.unit_cents)+' / '+r.unit,'catalog-price');
      const use=node('button',kind==='menu'?'记销售':'记进货','soft');
      use.dataset.use='';
      const remove=node('button','移除','plain');
      remove.dataset.forget='';
      remove.setAttribute('aria-label','从'+lists[kind]+'移除'+r.product);
      row.append(info,price,use,remove);
      return row;
    }));
  }
}
export function stagedText(choices={}){
  return Object.entries(choices).map(([key,value])=>{
    const [kind,name]=key.split(':');
    const title=name?(kind==='menu'?'出售':'进货')+name:key;
    return title+' · '+labels[value];
  }).join('　');
}
export function addedText(added=[]){
  return added.map(row=>row.product+'已加入'+lists[row.list]).join('，');
}
export function question(item,position,count){
  $('unknown').hidden=false;
  const selling=item.direction==='income';
  const target=selling?'menu':'stock';
  $('unknown-title').textContent='「'+item.product+'」还不在'+lists[target]+'里';
  $('unknown-desc').textContent=(count>1?'新品 '+position+' / '+count+'　':'')+
    '第 '+item.index+' 笔 · 已识别为'+(selling?'出售':'进货')+' '+item.quantity+item.unit;
  $('add-detected').dataset.choice=target;
  $('add-detected').textContent=labels[target];
  $('unknown-error').textContent='';
  $('needed').replaceChildren(...item.missing.map(index=>{
    const row=node('label','','need-price');
    const amount=item.unmarked[index];
    row.append(node('span','第 '+index+' 笔'+(amount?'的「'+amount+'」是':'补价格')));
    const select=document.createElement('select');
    select.setAttribute('aria-label','第 '+index+' 笔价格类型');
    if(amount)select.add(new Option('请选择',''));
    select.add(new Option('单价','单价'));
    select.add(new Option('总价','总价'));
    if(amount){
      select.dataset.index=index;
      row.append(select);
      return row;
    }
    const input=document.createElement('input');
    input.inputMode='decimal';
    input.placeholder='金额';
    input.maxLength=10;
    input.setAttribute('aria-label','第 '+index+' 笔补充金额');
    input.dataset.index=index;
    row.append(select,input,node('span','元'));
    return row;
  }));
}
export function supplements(){
  const prices={};
  for(const el of $('needed').querySelectorAll('select[data-index]')){
    if(!el.value){
      $('unknown-error').textContent='请选择单价或总价，再决定是否加入清单。';
      el.focus();
      return null;
    }
    prices[el.dataset.index]=el.value;
  }
  for(const el of $('needed').querySelectorAll('input')){
    const value=el.value.trim();
    if(!/^\d+(\.\d{1,2})?$/.test(value)||Number(value)<=0||Number(value)>1000000){
      el.focus();
      $('unknown-error').textContent='请先补充价格，最多两位小数。';
      return null;
    }
    prices[el.dataset.index]=el.previousElementSibling.value+value+'元';
  }
  return prices;
}
