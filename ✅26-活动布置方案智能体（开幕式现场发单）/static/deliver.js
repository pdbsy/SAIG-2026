'use strict';
const Deliver=(()=>{
  const {by,meter,money,quote,proposal,names,themes}=Layout;
  const esc=x=>String(x).replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
  const text=s=>new TextEncoder().encode(s);
  const dec=n=>(n/100).toFixed(2);
  function csv(data){
    // 所有名称均来自固定物料目录，不将客户输入的字段写入表格。
    return text('\ufeff'+data.map(line=>line.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n');
  }
  function materials(s){
    return csv([['点位','品名','宽 × 深 × 高（米）或服务范围','材质或内容','数量','单位'],
      ...quote(s).rows.map(r=>[r.loc,r.name,r.spec,r.material,r.qty/100,r.unit])]);
  }
  function pricing(s){
    const q=quote(s);
    return csv([Layout.quoteHeader,
      ...q.rows.map(r=>[r.loc,r.name,r.qty/100,r.unit,dec(r.price),dec(r.cost)]),
      ['合计','','','','',dec(q.total)]]);
  }
  function rateSheet(s){
    const rows=Object.entries(Layout.rates).map(([code,[name,,unit]])=>[name,unit,dec(s.prices[code])]);
    return new Blob([csv([Layout.rateHeader,...rows])],{type:'text/csv;charset=utf-8'});
  }
  function points(s){
    return csv([['点位','名称','左距（米）','上距（米）','占宽（米）','占深（米）','总高（米）'],
      ...[...s.points,...Layout.pillars(s)].map(p=>[p.id,Layout.displayName(s,p.id)||"预留柱位",p.x/10,p.y/10,p.w/10,p.d/10,(p.h+(p.id==='S'?4:0))/10])]);
  }
  function report(s,view,map,three){
    const q=quote(s), stages=proposal(s), tint=themes[s.theme][1];
    const title=esc(s.title), subtitle=esc(s.subtitle);
    const head=(n,t)=>'<header><b>'+t+'</b><span>'+title+' · '+subtitle+'　 /　0'+n+'</span></header>';
    const custom=q.rows.some(r=>r.source!=='示例');
    const foot='<footer>'+(custom?'本地试算，待复核':'虚构演示报价')+'　·　AI 生成素材　·　效果及点位均为示意，前景遮挡未核实，施工前请复尺</footer>';
    const pos=[...s.points,...Layout.pillars(s)].map(p=>'<tr><td>'+p.id+'　'+(Layout.displayName(s,p.id)||'预留柱位')+'</td><td>'+meter(p.x)+'</td><td>'+meter(p.y)+'</td><td>'+meter(p.w)+'</td><td>'+meter(p.d)+'</td><td>'+meter(p.h+(p.id==='S'?4:0))+'</td></tr>').join('');
    return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+' · 布置方案</title><style>'+
    '*{box-sizing:border-box}body{margin:0;background:#edf0f2;color:#18232d;font:15px/1.5 "PingFang SC","Microsoft YaHei",sans-serif}section{max-width:920px;background:white;margin:24px auto;padding:34px;break-after:page}section:last-child{break-after:auto}header,footer{color:'+tint+';border-bottom:2px solid;padding-bottom:12px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap}header span,footer{font-size:12px}header b{font-size:18px}footer{border:0;border-top:1px solid #dee2e4;padding:14px 0 0;margin-top:20px}img{width:100%;display:block;margin:16px 0}h1{font-size:30px;color:'+tint+';margin:18px 0 8px}h2{font-size:17px;margin:18px 0 6px;color:'+tint+'}p{margin:5px 0;overflow-wrap:anywhere;white-space:pre-line}table{width:100%;border-collapse:collapse;font-size:14px;text-align:left}td,th{padding:9px 5px;border-bottom:1px solid #d5dcdc;font-variant-numeric:tabular-nums}th{color:'+tint+'}td:nth-last-child(-n+3),th:nth-last-child(-n+3){text-align:right}.price{font-size:24px;text-align:right;font-weight:bold;color:'+tint+'} .wrap{overflow-x:auto}article{display:grid;grid-template-columns:1fr 1fr;gap:0 25px} @media screen and (max-width:650px){section{padding:15px;margin:8px auto}article{display:block}table{min-width:630px}h1{font-size:23px}}@page{size:A4 portrait;margin:13mm}@media print{body{background:white;font-size:12px}section{margin:0;padding:0}td,th{padding:7px 3px;font-size:12px}h2{margin:13px 0 4px;font-size:14px}header span{max-width:66%}header b{font-size:16px}img{margin:10px 0}}'+
    '</style></head><body><section>'+head(1,'布置方案与效果示意')+'<h1>'+title+'</h1><p>'+subtitle+'　 /　'+Layout.countLabel(s)+'　 /　'+s.w*s.d/100+' ㎡　 /　'+themes[s.theme][0]+'</p><img alt="效果示意 · AI 生成素材" src="'+view+'"><article>'+
    stages.slice(0,4).map(([n,t])=>'<div><h2>'+n+'</h2><p>'+esc(t)+'</p></div>').join('')+'</article><h2>比赛模型布置说明 · Qwen3.8-Flash</h2><p>'+esc(s.idea)+'</p><p style="font-size:10px">'+(three?'三维空间为示意，环境装修与自然景观不计价。照片参考（未合成） · ':'')+esc(Layout.credit(s,'photo'))+'</p>'+foot+
    '</section><section>'+head(2,'平面点位图')+'<img alt="平面点位示意 · AI 生成素材" src="'+map+'"><h2>定位与占地尺寸（米）</h2><p>以场地左上角为原点，向右为横坐标，向下为纵坐标。舞台总高含 0.4 米地台。</p><div class="wrap"><table><thead><tr><th>点位</th><th>左距</th><th>上距</th><th>宽</th><th>深</th><th>高</th></tr></thead><tbody>'+pos+'</tbody></table></div><h2>场地条件</h2><p>可用净高 '+meter(s.h)+' 米。'+stages[5][1]+'</p>'+foot+
    '</section><section>'+head(3,'物料清单')+'<h2>按点位备料</h2><div class="wrap"><table><thead><tr><th>点位</th><th>物料</th><th>宽 × 深 × 高或服务范围</th><th>材质或内容</th><th>数量</th></tr></thead><tbody>'+
    q.rows.map(r=>'<tr><td>'+r.loc+'</td><td>'+r.name+'</td><td>'+r.spec+'</td><td>'+r.material+'</td><td>'+r.qty/100+' '+r.unit+'</td></tr>').join('')+
    '</tbody></table></div><h2>最终确认需求</h2><p>'+esc(Layout.confirmed(s))+'</p><h2>计量说明</h2><p>'+(s.standing?'站立区按每人 0.7 × 0.9 米示意，现场复核容纳人数。':'席区每席预留 0.7 × 0.9 米。')+'主背板'+(s.options.P?'与合影墙':'')+'按单面画幅面积计量，地台按占地面积计量。每 2 米台宽配一盏灯，余量向上取整。</p>'+foot+
    '</section><section>'+head(4,'项目报价单')+'<h2>人民币 · '+(custom?'含自定义单价，待复核':'虚构演示价目')+'</h2><div class="wrap"><table><thead><tr><th>点位</th><th>项目</th>'+(custom?'<th>单价来源</th>':'')+'<th>计价量</th><th>单价（元）</th><th>金额（元）</th></tr></thead><tbody>'+
    q.rows.map(r=>'<tr><td>'+r.loc+'</td><td>'+r.name+'</td>'+(custom?'<td>'+esc(r.source)+'</td>':'')+'<td>'+r.qty/100+' '+r.unit+'</td><td>'+money(r.price)+'</td><td>'+money(r.cost)+'</td></tr>').join('')+
    '</tbody></table></div><p class="price">合计　¥'+money(q.total)+'</p><h2>计价说明</h2><p>单价 × 计价量，逐行四舍五入到分后汇总。'+(custom?'示例价均为虚构，自填和 CSV 价格须另行核实。':'本单所列单价为最终演示单价，无附加倍率。')+'</p><h2>费用范围</h2><p>'+stages[4][1]+'</p>'+foot+'</section></body></html>';
  }
  // ZIP 存储模式。UTF-8 文件名、CRC32，本地生成，不依赖网络库。
  const crcTable=Array.from({length:256},(_,v)=>{
    for(let k=0;k<8;k++)v=v&1?0xedb88320^(v>>>1):v>>>1;
    return v;
  });
  function crc(bytes) {
    let c=-1;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^-1)>>>0;
  }
  function zip(items) {
    const data=[],dir=[];
    const u16=n=>new Uint8Array([n,n>>8]);
    const u32=n=>new Uint8Array([n,n>>8,n>>16,n>>24]);
    let offset=0,len=0;
    const now=new Date(),dt=(now.getFullYear()-1980)*512+(now.getMonth()+1)*32+now.getDate();
    const clock=now.getHours()*2048+now.getMinutes()*32+(now.getSeconds()>>1);
    for(const [file,bytes] of items) {
      const name=text(file),common=[u16(20),u16(2048),u16(0),u16(clock),u16(dt),u32(crc(bytes)),u32(bytes.length),u32(bytes.length),u16(name.length),u16(0)];
      data.push(u32(0x04034b50),...common,name,bytes);
      dir.push(u32(0x02014b50),u16(20),...common,u16(0),u16(0),u16(0),u32(0),u32(offset),name);
      len+=46+name.length;offset+=30+name.length+bytes.length;
    }
    return new Blob([...data,...dir,u32(0x06054b50),u16(0),u16(0),u16(items.length),u16(items.length),u32(len),u32(offset),u16(0)],{type:'application/zip'});
  }
  function png(canvas) {
    return Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0));
  }
  // 同一版本连续取包与独立文件时复用编码后的图，避免重复合成和栅格化差异。
  // 图像按引用校验，其余字段按值校验，项目被替换后对应缓存可自动回收。
  const rendered=new WeakMap();
  function artwork(s,photo,base){
    const key=JSON.stringify({...s,photo:!!s.photo,plan:!!s.plan})+Studio.key(s);
    const cached=rendered.get(s);
    if(cached&&cached.key===key&&cached.photo===photo&&cached.base===base)return cached;
    const canvas=document.createElement('canvas'),map=document.createElement('canvas');
    canvas.getContext('2d',{willReadFrequently:true});
    map.getContext('2d',{willReadFrequently:true});
    Drawing.plan(map,s,base);const three=Studio.draw(canvas,s,photo,2,true);
    const files={key,photo,base,map:png(map),scene:png(canvas),
      html:report(s,canvas.toDataURL('image/jpeg',.94),map.toDataURL('image/png'),three)};
    rendered.set(s,files);
    return files;
  }
  function output(s,kind,photo,base){
    if(kind==='project')return new Blob([JSON.stringify({format:1,project:s})],{type:'application/json'});
    if(kind==='price')return new Blob([pricing(s)],{type:'text/csv'});
    if(kind==='materials')return new Blob([materials(s)],{type:'text/csv'});
    const {html,scene,map}=artwork(s,photo,base);
    if(kind==='map'||kind==='scene')return new Blob([kind==='map'?map:scene],{type:'image/png'});
    if(kind==='report')return new Blob([html],{type:'text/html'});
    return zip([['布置方案.html',text(html)],['效果示意.png',scene],['平面点位图.png',map],['物料清单.csv',materials(s)],['报价单.csv',pricing(s)],['点位尺寸.csv',points(s)]]);
  }
  return {esc,output,rateSheet};
})();
