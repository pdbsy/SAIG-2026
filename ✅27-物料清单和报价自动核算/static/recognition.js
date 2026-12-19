// 非固定版式的导入。Qwen 只分配列角色，原值、关联、换算与核查均留在本页。
'use strict';
const Recognition = (() => {
  const fields={name:'物料名称',sku:'物料编码',price:'未税单价',unit:'计价单位',qty:'数量',
    place:'点位名称',id:'点位编号',width:'宽 / 长',height:'高',size:'合并尺寸',rate:'税率'};
  const roles={quote:'报价明细',prices:'价格基准',points:'点位需求（可选）'};
  const units=['㎡','套','个','本','件','张','块','台','组','项','只','支','条','幅','面','份','箱','包','批','盏','根','卷','架','对','片','座','册','把','套装'];
  const check=(ok,msg)=>{if(!ok)throw new Error(msg);};
  const normal=x=>String(x??'').normalize('NFKC').trim();
  const key=x=>normal(x).replace(/\s/g,'').toUpperCase();
  const distinct=list=>[...new Set(list.filter(Boolean))];
  const unit=s=>/^(平方米|平米|平方|m2|m\^2|sqm)$/i.test(normal(s))?'㎡':normal(s);
  const num=s=>normal(s).replace(/^[¥￥]\s*/,'').replace(/元$/,'').replace(/^(\d{1,3}(?:,\d{3})+)(\.\d+)?$/,v=>v.replace(/,/g,''));
  const sumRow=/^(?:[含未]税|价税|不含税|金额|原单)?(?:小计|合计|总计|总额|总价|税率|税点|税额|税金|备注|大写|人民币大写|金额大写|说明|制单人|经办人|签字)(?:$|[（(：:\s])/;
  function parseSheet(name,cells){
    const rows=new Map();
    for(const [ref,value] of Object.entries(cells)){
      const hit=/^([A-Z]+)(\d+)$/.exec(ref);
      if(!hit||!value)continue;
      const n=Number(hit[2]);
      if(!rows.has(n))rows.set(n,{});
      rows.get(n)[hit[1]]=value;
    }
    const lines=[...rows].sort((a,b)=>a[0]-b[0]);
    const headers=lines.filter(([,r])=>Object.keys(r).length>=2);
    const score=([,r])=>Object.values(r).reduce((a,v)=>a+(
      /^(?:[¥￥]?[+-]?\d[\d.% ,]*|#公式)$/.test(v)?-5:
      /名称|品名|单位|规格|单价|用量|数量|编码|编号|宽|高度|价格|项目|物料|货号|qty|price|item|unit/i.test(v)?4:
      v.length<=20?1:-1),0);
    const best=[...headers].sort((a,b)=>score(b)-score(a))[0];
    if(!best)return null;
    return {name,rows,headers,lines,head:best[0]};
  }
  function sheets(book,prefix) {
    const list=Object.entries(book).map(([name,cells])=>parseSheet(name,cells)).filter(Boolean);
    check(list.length && list.length<=9,'请提供 1 至 9 张有表头和明细的可见工作表。');
    return Object.fromEntries(list.map((s,i)=>[prefix+(i+1),s]));
  }
  function headerData(books) {
    const result={};
    for(const [id,s] of Object.entries(books)){
      if(!s.head)continue;
      const entries=Object.entries(s.rows.get(s.head));
      check(entries.length<=32 && entries.every(([k])=>k.length<=2),s.name+' 的表头超过 32 列或列号过大。请调整表头后重试。');
      result[id]=Object.fromEntries(entries.map(([k,v])=>[k,v.replace(/[<>\x00-\x1f]/g,' ').slice(0,48)]));
    }
    return result;
  }
  function money(v,where,max) {
    return Intake.amount(num(v),where,max);
  }
  function rate(v){
    const raw=normal(v), n=raw.replace(/%$/,'');
    if(!/^\d+(\.\d+)?$/.test(n))return '';
    const result=Number(n)*(raw.endsWith('%')||Number(n)>1?1:100);
    return result<=100 && Math.abs(result*100-Math.round(result*100))<1e-6?String(+result.toFixed(2)):'';
  }
  function metadata(tab,pattern){
    const index=s=>[...s].reduce((n,c)=>26*n+c.charCodeAt(0)-64,0);
    for(const [n,r] of tab.lines){
      if(n===tab.head)continue;
      const cols=Object.keys(r);
      for(const col of cols){
        const [label,inline]=normal(r[col]).split(/[:：]/);
        if(!pattern.test(label.trim()))continue;
        const next=cols.find(c=>index(c)===index(col)+1);
        const value=inline?.trim()||r[next]||'';
        if(value && value!=='#公式')return value;
      }
    }
    return '';
  }
  function entries(tab,map){
    const out=[];
    const cols=Object.keys(map).filter(k=>fields[k] && map[k]);
    check(new Set(cols.map(k=>map[k])).size===cols.length,tab.name+' 有字段共用同一列，请检查。');
    for(const [n,row] of tab.lines){
      if(n<=tab.head)continue;
      const at=tab.name+' 第 '+n+' 行';
      const item=Object.fromEntries(cols.map(k=>[k,row[map[k]]||'']));
      const content=Object.values(row);
      if(sumRow.test(normal(content[0])) || (!item.name&&!item.sku&&!item.qty&&content.some(v=>sumRow.test(normal(v)))))continue;
      if(!Object.values(item).some(Boolean))continue;
      check(item.name||item.sku,at+' 缺少物料名称或编码。请检查表头行和列对应关系。');
      check(!Object.values(item).includes('#公式'),at+' 需要读取的字段含公式，请将该列粘贴为值。');
      out.push({...item,at,n});
    }
    check(out.length && out.length<=100,tab.name+' 需要 1 至 100 行有效明细，请确认表头。');
    return out;
  }
  const lengthUnit=label=>{
    const s=normal(label).toLowerCase();
    if(/毫米|mm/.test(s))return 'mm';
    if(/厘米|cm/.test(s))return 'cm';
    if(/米|(?:^|[^a-z])m(?:$|[^a-z])/.test(s))return 'm';
    return '';
  };
  function dimension(s,defaultUnit,at) {
    const hit=/^(\d+)(?:\.(\d+))?\s*(毫米|厘米|米|mm|cm|m)?$/i.exec(normal(s));
    check(hit,at+' 无法确定尺寸，请检查宽、高或规格列。');
    const places={mm:0,cm:1,m:3}[lengthUnit(hit[3])||defaultUnit];
    const fraction=(hit[2]||'').replace(/0+$/,'');
    check(fraction.length<=places,at+' 换算后需为整数毫米。');
    return Intake.positive(String(Number(hit[1]+fraction.padEnd(places,'0'))),at+' 尺寸');
  }
  function dimensions(x,header,map,fallback){
    let a=x.width,b=x.height;
    const scale=k=>lengthUnit(header[map[k]])||fallback;
    if(a && b)return [dimension(a,scale('width'),x.at),dimension(b,scale('height'),x.at)];
    const match=/^(\d+(?:\.\d+)?\s*(?:mm|cm|m|毫米|厘米|米)?)\s*[xX×*＊]\s*(\d+(?:\.\d+)?\s*(?:mm|cm|m|毫米|厘米|米)?)$/i.exec(normal(x.size));
    check(match,x.at+' 按面积计价，请匹配宽高两列或“宽×高”尺寸列。');
    const shared=lengthUnit(match[2])||lengthUnit(match[1])||scale('size');
    return [dimension(match[1],shared,x.at),dimension(match[2],shared,x.at)];
  }

  function extract(books,map,options) {
    const list={}, headers={};
    for(const role of Object.keys(roles)){
      if(role==='points'&&!map.points)continue;
      const m=map[role], tab=books[m.table];
      check(tab && tab.head,'请选择'+roles[role]+'的工作表及表头行。');
      check(m.name||m.sku,roles[role]+'至少需要物料名称或编码。');
      if(role==='prices')check(m.price,'请确认价格表中的未税单价列。');
      else check(m.qty,roles[role]+'需要数量列。');
      headers[role]=tab.rows.get(tab.head);
      if(m.price)check(!/合计|小计|总价|总额|含税|amount|total/i.test(headers[role][m.price].replace(/(?:不|未)含税/g,'')),'单价列疑似含税价或合计，请匹配未税单价。');
      list[role]=entries(tab,m);
    }
    check(!map.points||map.points.table!==map.quote.table,'点位清单和报价明细不能使用同一张工作表。');
    const byName=new Map(),bySku=new Map(),prices=[];
    const detail=[...list.quote,...(list.points||[])];
    let derivedUnits=0;
    for(const x of list.prices){
      let u=unit(x.unit||options.defaultUnit);
      if(!u){
        const same=detail.filter(y=>x.sku&&y.sku?key(x.sku)===key(y.sku):x.name&&key(x.name)===key(y.name));
        const found=distinct(same.map(y=>unit(y.unit)));
        if(found.length===1){u=found[0];derivedUnits++;}
      }
      check(units.includes(u),x.at+' 缺少或不支持计价单位，请确认单位列或指定缺省单位。');
      const name=x.name||x.sku;
      check(name.length<=60 && (!x.sku||!bySku.has(key(x.sku))),x.at+' 物料编号重复或名称过长，无法唯一查价。');
      const matches=byName.get(key(name))||[];
      check(!matches.length || (x.sku&&matches.every(r=>bySku.has(key(r.id)))),x.at+' 同名物料需要不同的物料编码。');
      const id=x.sku||'AUTO-'+x.n;
      check(!prices.some(p=>p.id===id),x.at+' 编号冲突。');
      const ref={id,name,unit:u,price:money(x.price,x.at+' 未税单价')};
      prices.push(ref);
      if(x.sku)bySku.set(key(x.sku),ref);
      byName.set(key(name),[...matches,ref]);
    }
    const refIds=new Map(), places=new Map();
    let assumed=0,lookups=0;
    function parse(x,role){
      const matches=byName.get(key(x.name))||[];
      const ref=(x.sku&&bySku.get(key(x.sku))) || (matches.length===1&&matches[0]);
      check(ref||matches.length<=1,x.at+' 价格表中有多条同名物料，请按编码匹配。');
      check(ref,x.at+' 找不到匹配价格，请核实物料编号或名称。');
      if(x.name && map.prices.name)check(key(x.name)===key(ref.name),x.at+' 物料名称与编号指向不同记录。');
      if(x.sku && map.prices.sku)check(key(x.sku)===key(ref.id),x.at+' 两表的物料编号不一致。');
      if(x.unit)check(unit(x.unit)===ref.unit,x.at+' 与价格表单位不一致。');
      const [w,h]=ref.unit==='㎡'?dimensions(x,headers[role],map[role],options.scale):['',''];
      const qty=Intake.positive(normal(x.qty).replace(/\.0+$/,''),x.at+' 数量');
      const place=x.place||x.id||ref.name;
      if(map.points)check(map[role].id?key(x.id):key(x.place),x.at+' 缺少用于对照的点位编号或名称。');
      const id=key(x.id)||key(x.place)||('R'+x.n);
      const r={id,mat:ref.id,w,h,qty};
      if(role==='points'){
        check(!refIds.has(id),x.at+' 点位不唯一，请指定唯一点位编号。');
        refIds.set(id,place);
        return {...r,place};
      }
      if(!x.price)lookups++;
      if(!map.points && !x.id){
        r.id='R'+x.n;
        assumed++;
      }
      places.set(r.id,place);
      return {...r,price:x.price?money(x.price,x.at+' 原单单价'):ref.price};
    }
    if(map.points)check((map.points.id&&map.quote.id)||(!map.points.id&&!map.quote.id&&map.points.place&&map.quote.place),
      '独立点位清单和报价明细需要共同的点位编号，或都按唯一点位名称核对。');
    const points=(list.points||[]).map(x=>parse(x,'points'));
    const rows=list.quote.map(x=>parse(x,'quote'));
    if(!map.points){
      for(const {price,...r} of rows){
        if(points.some(p=>p.id===r.id))continue;
        points.push({...r,place:places.get(r.id)});
      }
    }
    const readRate=(role,v)=>{
      const lineRates=distinct(list[role].map(r=>r.rate).filter(Boolean).map(x=>{
        const n=rate(x);
        check(n!=='','无法解析税率，请检查列映射。');
        return n;
      }));
      check(lineRates.length<=1,'发现多种税率，请按税率拆分报价后核算。');
      if(v==='')return lineRates[0];
      const n=rate(v+'%');
      check(n!=='' && (!lineRates.length||lineRates[0]===n),'税点超出范围或与行税率不一致。');
      return n;
    };
    let taxRate=readRate('quote',options.rate), benchmark=readRate('prices',options.benchmark);
    check(taxRate!==undefined||benchmark!==undefined,'未找到税点，请填写报价税点或基准税点。免税请明确填 0。');
    const linkedTax=taxRate===undefined||benchmark===undefined;
    taxRate??=benchmark;
    benchmark??=taxRate;
    const optionalMoney=v=>v?money(v,'手填金额','999999999999999999'):'';
    const state={project:options.project||'本机导入报价',prices,rows,points,rate:taxRate,benchmark,
      taxDeclared:optionalMoney(options.tax),declared:optionalMoney(options.gross),written:options.words,
      noPointList:!map.points,linkedTax};
    const tables={};
    for(const name of Object.keys(Intake.schemas)){
      const lines=name==='价格表'?prices.map(p=>[p.id,p.name,p.unit,p.price,p.unit==='㎡'?'按面积':'按数量','']):
        (name==='报价单'?rows:points).map((r,i)=>{
          const ref=prices.find(p=>p.id===r.mat);
        return [r.id,r.place||places.get(r.id),r.mat,ref.name,r.w,r.h,r.qty,ref.unit,name==='报价单'?list.quote[i].price?r.price:'':''];
        });
      if(name==='点位清单'&&!map.points)continue;
      tables[name]={headers:Intake.schemas[name],lines:lines.map(r=>({r}))};
    }
    return {state,tables,custom:true,lookups,assumed,derivedUnits};
  }

  const columns={
    quote:['name','sku','qty','price','unit','place','id','width','height','size','rate'],
    prices:['name','sku','price','unit','rate'],
    points:['name','sku','qty','place','id','width','height','size','unit']
  };
  function defaults(q,p){
    const tax=/^(?:基准|报价|增值税|适用)?(?:税率|税点)(?:\s*\(%\)|%)?$/;
    const title=/^(?:项目|项目名|项目名称|适用项目|工程名称)$/;
    return {
      project:metadata(q,title)||metadata(p,title),
      rate:rate(metadata(q,tax)),benchmark:rate(metadata(p,tax)),
      tax:metadata(q,/^(?:原单)?税额(?:\(元\))?$/),
      gross:metadata(q,/^(?:原单)?(?:含税额|价税合计|含税合计|含税总额|含税总价)(?:\(元\))?$/),
      words:metadata(q,/^(?:原单|人民币|金额|合计)?大写(?:金额)?$/)
    };
  }
  let generation=0;
  const el=id=>document.getElementById(id);
  function reset(){
    generation++;
    el('recognition').hidden=true;
    el('mapping').replaceChildren();
    el('headerChoices').replaceChildren();
    el('modelStatus').textContent='';
    el('recognize').disabled=false;
  }
  function setup(quote,prices,custom,update){
    const books={...sheets(quote,'Q'),...sheets(prices,'P')};
    const box=el('mapping'),status=el('modelStatus'),button=el('recognize');
    const choose=el('headerChoices');
    el('recognition').hidden=false;
    button.hidden=!custom;
    el('headerPicker').hidden=!custom;
    el('moreSamples').hidden=custom;
    el('headerPicker').open=custom;
    if(!custom)for(const table of Object.values(books))table.head=8;
    choose.innerHTML=Object.entries(books).map(([id,s])=>{
      const title=(id[0]==='Q'?'报价单':'价格表')+' · '+s.name;
      const opts=s.headers.map(([n,r])=>[n,'第 '+n+' 行 · '+Object.keys(r).length+' 列　'+Object.values(r)[0].slice(0,48)]);
      return '<div>'+select(title,id,[[0,'忽略这张表'],...opts],s.head)+'<p class="headerText"></p></div>';
    }).join('');
    // 手机及长表头下，原生菜单可能只显示行号和前几列，补列出本次送给本机的列名。
    function showHeader(node){
      const table=books[node.name], detail=node.closest('div').querySelector('.headerText');
      detail.textContent=table.head?Object.values(table.rows.get(table.head)).map(v=>v.slice(0,48)).join(' / '):'';
      detail.id='header-'+node.name;
      node.setAttribute('aria-describedby',detail.id);
    }
    choose.querySelectorAll('select').forEach(showHeader);
    function clear(){
      generation++;
      box.replaceChildren();
      button.disabled=false;
      status.textContent='';
      update(null);
    }
    choose.onchange=e=>{
      books[e.target.name].head=Number(e.target.value);
      showHeader(e.target);
      clear();
    };
    function candidates(role){
      return Object.entries(books).filter(([id,s])=>id[0]===(role==='prices'?'P':'Q')&&s.head)
        .map(([id,s])=>[id,s.name+' · 第 '+s.head+' 行']);
    }
    function showMap(seed,proof){
      const map={};
      for(const role of Object.keys(roles)){
        const initial=role==='points'?null:{table:candidates(role)[0][0]};
        map[role]=seed?.[role]||initial;
      }
      function block(role){
        const table=map[role]?.table, options=candidates(role);
        if(role==='points')options.unshift(['','无独立清单']);
        const picker=select(roles[role],role+'-table',options,table||'');
        if(!table)return picker;
        const header=books[table].rows.get(books[table].head);
        const choices=[['','未匹配'],...Object.entries(header).map(([k,v])=>[k,k+' · '+v.slice(0,60)])];
        return picker+columns[role].map(k=>select(fields[k],role+'-'+k,choices,map[role][k])).join('');
      }
      function display(){
        const d=defaults(books[map.quote.table],books[map.prices.table]);
        const entry=(k,title,placeholder='选填')=>'<label>'+title+'<input type="text" name="'+k+
          '" placeholder="'+placeholder+'" value="'+esc(d[k])+'"></label>';
        box.innerHTML=Object.keys(roles).map(role=>'<div class="mapGrid">'+block(role)+'</div>').join('')+
          '<p>请确认物料名称或编码、数量和价格表单价。报价单价留空时查价格表。按面积计价可选宽高两列或合并尺寸。</p>'+
          '<div class="mapGrid">'+entry('project','项目名称','本机导入报价')+entry('rate','报价税点 (%)','如 6')+
          entry('benchmark','基准税点 (%)','如 6')+select('未标注时的尺寸单位','scale',[['mm','毫米 mm'],['cm','厘米 cm'],['m','米 m']],'mm')+
          select('价格表缺省单位','defaultUnit',[['','以原表为准'],...units.map(u=>[u,u])],'')+'</div>'+
          '<details><summary>原单金额与大写 · '+([d.tax,d.gross,d.words].filter(Boolean).length)+' 项已读取</summary>'+
          '<div class="mapGrid">'+entry('tax','原单税额 (元)')+entry('gross','原单含税合计 (元)')+entry('words','原单大写金额')+'</div></details>'+
          '<div class="readerLine"><p id="mapNotice" role="status">未填写的税点优先读取税率列，再沿用另一表的税点。免税请填 0。</p>'+
          '<button id="applyMap">应用并预览</button></div>';
        el('applyMap').onclick=()=>{
          const notice=el('mapNotice');
          try{
            const resultMap={};
            for(const role of Object.keys(roles)){
              if(!map[role]){resultMap[role]=null;continue;}
              const part={table:map[role].table};
              for(const field of columns[role]){
                const col=box.querySelector('[name="'+role+'-'+field+'"]').value;
                if(col)part[field]=col;
              }
              resultMap[role]=part;
            }
            const values={};
            for(const k of [...Object.keys(d),'scale','defaultUnit'])values[k]=box.querySelector('[name="'+k+'"]').value.trim();
            const output=extract(books,resultMap,values);
            update({...output,modelProof:proof});
            notice.textContent='已读取 '+output.state.rows.length+' 行报价、'+output.state.prices.length+' 项价格。请在下方核对预览后开始核算。';
            notice.className='';
            el('sourceTable').closest('article').scrollIntoView({block:'center'});
          }catch(error){
            update(null);
            notice.className='bad';
            notice.textContent=error.message;
          }
        };
      }
      display();
      box.oninput=()=>{
        update(null);
        el('mapNotice').className='';
        el('mapNotice').textContent='对应关系或输入已变化，请重新应用。';
      };
      box.onchange=e=>{
        const [role,field]=e.target.name.split('-');
        if(field!=='table')return;
        const table=e.target.value;
        const previous=[...box.querySelectorAll('select,input')].filter(node=>!node.name.startsWith(role+'-'));
        map[role]=table?{table}:null;
        display();
        for(const node of previous){
          if(node.name.includes('-')||['scale','defaultUnit'].includes(node.name)||role==='points')
            box.querySelector('[name="'+node.name+'"]').value=node.value;
        }
      };
    }
    async function recognizeHeaders(){
      check(candidates('quote').length && candidates('prices').length,'报价单和价格表各需保留至少一张工作表。');
      const response=await fetch('/api/recognize',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(headerData(books))});
      const data=await response.json();
      check(response.ok && ['local','cloud'].includes(data.source) && data.model && data.mapping,
        data.error||'模型未返回有效结果。');
      return data;
    }
    async function verifyPreset(){
      const token=generation;
      status.textContent='模型正在核对预置报价表、点位清单和价格表的列名…';
      try {
        const data=await recognizeHeaders();
        check(token===generation,'原件已变化，请重新开始。');
        const expected={
          quote:{name:'报价单', fields:{id:'B',place:'C',sku:'D',name:'E',width:'F',height:'G',qty:'H',unit:'I',price:'J'}},
          points:{name:'点位清单', fields:{id:'B',place:'C',sku:'D',name:'E',width:'F',height:'G',qty:'H',unit:'I'}},
          prices:{name:'价格表', fields:{sku:'B',name:'C',unit:'D',price:'E'}}
        };
        for(const [role,target] of Object.entries(expected)){
          const item=data.mapping[role];
          check(item && books[item.table]?.name===target.name && books[item.table].head===8 &&
            Object.entries(target.fields).every(([field,col])=>item[field]===col),
            target.name+' 的模型字段与预置原件未核对一致，请重新识别。');
        }
        const proof={model:data.model,source:data.source};
        status.textContent=proof.model+(proof.source==='local'?' · 本机':' · API')+' 已核对三张预置表的列对应关系。';
        return proof;
      } catch(error) {
        if(token===generation)status.textContent=error.message+' 本次核算尚未生成。';
        throw error;
      }
    }
    async function start(){
      clear();
      const token=generation;
      try{
        button.disabled=true;
        status.textContent='模型正在识别工作表和列名，请稍候…';
        const data=await recognizeHeaders();
        if(token!==generation)return;
        showMap(data.mapping,{model:data.model,source:data.source});
        status.textContent=data.model+(data.source==='local'?' · 本机':' · API')+' 已完成识别，请核对各列，按需修改后再应用。';
      }catch(error){
        if(token===generation)status.textContent=error.constructor===Error?error.message:'本机识别服务不可用，请调整表头后重试。';
      }finally{
        if(token===generation)button.disabled=false;
      }
    }
    button.onclick=start;
    return verifyPreset;
  }
  return {setup,reset,units};
})();
