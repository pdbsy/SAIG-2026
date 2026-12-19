// XLSX 和 CSV 的正文保留在浏览器。仅内置样例使用固定字段的快速入口。
'use strict';
const Intake = (() => {
  const limit = 2 * 1024 * 1024;
  const decode = new TextDecoder('utf-8', {fatal:true});
  function requireValue(ok, message='无法读取工作簿，请另存为未加密的 XLSX 或 CSV。') {
    if (!ok) throw new Error(message);
  }

  // 从 ZIP 目录按需读取 XML，限制文件大小、条目数和实际解压量。
  function archive(data) {
    requireValue(data.byteLength <= limit && data.byteLength >= 22, '请选择不超过 2 MB 的 .xlsx 文件。');
    const view = new DataView(data);
    const u16 = i => view.getUint16(i,true), u32 = i => view.getUint32(i,true);
    let end = data.byteLength - 22;
    while (end >= 0 && u32(end) !== 0x06054b50) end--;
    requireValue(end >= 0 && u16(end+10) <= 256 && u16(end+4) === 0);
    const entries = new Map();
    let pos = u32(end+16), remaining = 4*limit;
    for (let i=0;i<u16(end+10);i++) {
      requireValue(pos+46<=end && u32(pos)===0x02014b50 && !(u16(pos+8)&1));
      const length = u16(pos+28), name = decode.decode(data.slice(pos+46,pos+46+length));
      requireValue(!entries.has(name));
      entries.set(name,{method:u16(pos+10), length:u32(pos+20), size:u32(pos+24), offset:u32(pos+42)});
      pos += 46 + length + u16(pos+30) + u16(pos+32);
    }
    return async function xml(name, optional=false) {
      if (!entries.has(name) && optional) return null;
      const entry = entries.get(name);
      requireValue(entry && entry.size<=limit && entry.size<=remaining);
      const {method,length,size,offset} = entry;
      remaining -= size;
      requireValue(offset+30<=end && u32(offset)===0x04034b50 && [0,8].includes(method));
      const start=offset+30+u16(offset+26)+u16(offset+28);
      requireValue(start+length<=end);
      let stream=new Blob([data.slice(start,start+length)]).stream();
      if (method===8) {
        requireValue(typeof DecompressionStream==='function','当前浏览器不支持本机解压，请用新版 Chrome 或 Safari。');
        stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));
      }
      const bytes=new Uint8Array(size), reader=stream.getReader();
      let used=0;
      for (;;) {
        const {done,value}=await reader.read();
        if (done) break;
        if (used+value.length>size) { await reader.cancel(); throw new Error('工作簿解压长度异常。'); }
        bytes.set(value,used);
        used+=value.length;
      }
      requireValue(used===size);
      const source=decode.decode(bytes);
      requireValue(!/<!DOCTYPE|<!ENTITY/i.test(source));
      const doc=new DOMParser().parseFromString(source,'application/xml');
      requireValue(!doc.querySelector('parsererror'));
      return doc;
    };
  }
  const nodes=(e,name)=>[...e.getElementsByTagNameNS('*',name)];
  const text=e=>nodes(e,'t').map(t=>t.textContent).join('');
  async function read(data, tabs=null) {
    const xml=archive(data);
    const book=await xml('xl/workbook.xml'), rels=await xml('xl/_rels/workbook.xml.rels');
    const strings=await xml('xl/sharedStrings.xml',true);
    const shared=strings?nodes(strings,'si').map(text):[];
    const result=Object.create(null);
    const names=tabs||nodes(book,'sheet').filter(s=>!['hidden','veryHidden'].includes(s.getAttribute('state'))).map(s=>s.getAttribute('name'));
    requireValue(names.length<=16,'工作表过多，请保留至多 16 个可见工作表。');
    for(const name of names){
      const tab=nodes(book,'sheet').find(s=>s.getAttribute('name')===name);
      requireValue(tab,'缺少「'+name+'」工作表，请检查是否选错文件。');
      const id=tab.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
      const rel=nodes(rels,'Relationship').find(r=>r.getAttribute('Id')===id);
      const file=rel?.getAttribute('Target')?.replace(/^\/?xl\//,'');
      requireValue(/^worksheets\/[^/]+\.xml$/.test(file));
      const body=await xml('xl/'+file), cells=Object.create(null);
      for(const c of nodes(body,'c')){
        const key=c.getAttribute('r'), type=c.getAttribute('t')||'n';
        if(nodes(c,'f').length){
          requireValue(!tabs,name+' '+key+' 含公式，请粘贴为数值后再导入。');
          cells[key]='#公式';
          continue;
        }
        const raw=nodes(c,'v')[0]?.textContent;
        if (raw==null && type!=='inlineStr') continue;
        const value=type==='s'?shared[Number(raw)]:type==='inlineStr'?text(c):raw;
        requireValue(typeof value==='string' && !['e','b'].includes(type),name+' '+key+' 单元格内容无效。');
        const row=Number(key.match(/\d+$/)?.[0]);
        requireValue(!value.trim() || row<=(tabs?108:2000),name+' 行数超过读取范围。');
        cells[key]=value.trim();
      }
      result[name]=cells;
    }
    return result;
  }
  const labels=['点位编号','点位名称','物料编号','物料名称','宽（mm）','高（mm）','制作数量','计价单位'];
  const schemas={
    '报价单':[...labels,'报价单价（元）'],
    '点位清单':[...labels,'布置要求'],
    '价格表':['物料编号','物料名称','单位','未税单价（元）','计价方式','制作规格']
  };
  function table(name,cells) {
    const headers=schemas[name], lines=[];
    const row=i=>headers.map((_,k)=>cells[String.fromCharCode(66+k)+i]||'');
    requireValue(row(8).every((v,i)=>v===headers[i]),name+' 第 8 行表头与模板不符。');
    for(let i=9;i<=108;i++){
      const r=row(i);
      if (r.some(Boolean)) lines.push({r,at:name+' 第 '+i+' 行'});
    }
    requireValue(lines.length || name==='报价单',name+' 没有明细。');
    return {headers,lines,cells};
  }
  function amount(s,at,max='999999') {
    requireValue(/^\d{1,18}(\.\d{1,2})?$/.test(s) && Quote.cents(s)<=BigInt(max)*100n,at+' 应为非负金额，最多两位小数。');
    return Quote.money(Quote.cents(s),false);
  }
  function percent(s,at) {
    requireValue(/^(?:0|1)(?:\.\d{1,4})?$/.test(s) && Number(s)<=1,at+' 请用百分比格式填写 0% 至 100%，最多两位小数。');
    return String(Number((Number(s)*100).toFixed(2)));
  }
  function positive(v,at) {
    requireValue(/^\d{1,5}$/.test(v) && +v>0,at+' 需要 1 至 99999 的整数。');
    return String(+v);
  }
  function code(v,at){
    requireValue(/^[A-Za-z0-9_-]{1,10}$/.test(v),at+' 编号无效。');
    return v.toUpperCase();
  }
  function combine(quote,price) {
    const q=quote['报价单'], p=quote['点位清单'], m=price['价格表'];
    const project=q.C5;
    requireValue(project && project.length<=40 && project===p.C5 && project===m.C5,'请确认三张工作表 C5 的项目名称相同且不超过 40 字。');
    const tables={'报价单':table('报价单',q),'点位清单':table('点位清单',p),'价格表':table('价格表',m)};
    const materials=new Map(), ids=new Map();
    for(const {r,at} of tables['价格表'].lines){
      const [key,name,unit,raw,method]=r, id=code(key,at);
      requireValue(name && name.length<=24 && !materials.has(id) && ![...materials.values()].some(x=>x.name===name),at+' 物料编号或名称重复、缺失或过长。');
      requireValue(['㎡','套','个','本','件','张','块'].includes(unit) && method===(unit==='㎡'?'按面积':'按数量'),at+' 请核对单位与计价方式。');
      materials.set(id,{id,name,unit,price:amount(raw,at+' 未税单价')});
    }
    function line({r,at},point) {
      const [key,place,material,name,width,height,qty,unit,special]=r;
      const id=code(key,at), mat=code(material,at), ref=materials.get(mat);
      requireValue(ref,at+' 在价格表中找不到物料 '+mat+'。');
      requireValue(name===ref.name && unit===ref.unit,at+' 物料名称或单位与价格表 '+mat+' 不符。');
      requireValue(place && place.length<=24,at+' 请填写不超过 24 字的点位名称。');
      const area=unit==='㎡';
      requireValue(area || (!width && !height),at+' 按数量计价，请留空宽高。');
      const item={id,mat,w:area?positive(width,at+' 宽度'):'',h:area?positive(height,at+' 高度'):'',qty:positive(qty,at+' 数量')};
      if(point){
        requireValue(!ids.has(id),at+' 点位编号重复。');
        ids.set(id,place);
        return {...item,place};
      }
      requireValue(!ids.has(id)||ids.get(id)===place,at+' 点位名称与点位清单不一致。');
      return {...item,price:special?amount(special,at+' 报价单价'):ref.price};
    }
    const points=tables['点位清单'].lines.map(x=>line(x,true));
    const rows=tables['报价单'].lines.map(x=>line(x,false));
    const manual=(key)=>q[key]?amount(q[key],'报价单 '+key,'999999999999999999'):'';
    requireValue((q.C6||'').length<=80,'原单大写最多 80 字。');
    const state={project,prices:[...materials.values()],points,rows,
      benchmark:percent(m.E5,'价格表 E5'),rate:percent(q.H5,'报价单 H5'),
      written:q.C6||'',declared:manual('H6'),taxDeclared:manual('F6')};
    return {state,tables};
  }
  function letter(index) {
    let s='';
    for(let i=index+1;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;
    return s;
  }
  function csv(data) {
    let src;
    try {src=decode.decode(data);}
    catch {src=new TextDecoder('gb18030',{fatal:true}).decode(data);}
    const lines=src.split(/\r?\n/,30);
    const count=sep=>Math.max(...lines.map(l=>l.split(sep).length));
    const sep=[',','\t',';'].sort((a,b)=>count(b)-count(a))[0];
    const cells=Object.create(null);
    let row=1,col=0,word='',quoted=false;
    for(let i=0;i<=src.length;i++){
      const ch=src[i];
      if(ch==='"'){
        if (quoted && src[i+1]==='"'){word+='"';i++;}
        else if(quoted||!word)quoted=!quoted;
        else word+=ch;
      } else if (i===src.length || (!quoted && [sep,'\n','\r'].includes(ch))){
        requireValue(col<256 && row<=2000,'CSV 行列过多。');
        if(word.trim())cells[letter(col)+row]=word.trim();
        word='';
        if(ch===sep)col++;
        else {row++;col=0;if(ch==='\r'&&src[i+1]==='\n')i++;}
      } else word+=ch;
    }
    requireValue(!quoted,'CSV 引号未闭合。');
    return {'CSV':cells};
  }
  return {read,combine,csv,amount,positive,schemas};
})();
