'use strict';
// 所有几何运算使用整数分米，价格为分，面积计价量为平方米的百分之一。
const Layout = (() => {
  const names = {S:'主舞台', L:'左席区', R:'右席区', D:'签到台', P:'合影墙', G:'入口导视', X:'禁摆区 X', Y:'禁摆区 Y'};
  const themes = {
    sea:   ['江潮蓝','#12334a','#05627a','#7fd4df','#fad37d','水纹与日出','青蓝江面与金色日轮呼应，以渐变水纹引向台口。'],
    bloom: ['春日橘','#af282a','#f16539','#fab591','#fdec84','纸雕花园','叠色花瓣从两侧向中心舒展，浅黄色花心呼应日光。'],
    fern:  ['松石绿','#064337','#088570','#99d3a2','#f1db8e','林间晨雾','青绿山影层叠，以柔金色圆月和渐变线条勾勒远景。'],
    iris:  ['暮光紫','#35215d','#7952cb','#d28df0','#ffe8a4','星河花语','紫色光晕与层叠花形相映，在舞台两侧延续花瓣图案。'],
    summit:['曜石金','#232125','#4c4946','#c4aa82','#ffe6b9','商务会议','墨黑底配香槟色线刻拱廊，中央为演讲预留清晰的视觉焦点。'],
    pop:['电光橙','#422153','#e44218','#ffc12d','#ffecad','品牌快闪','朱橙渐变与大胆的折纸几何形成对角构图。']
  };
  // 每种目录条目都有独立、可编辑的含制作及搭拆的演示单价。
  const rates = {
    deck:['舞台地台','铝合金模块覆防滑地毯','㎡',13800],
    wall:['主视觉背板','铝框软膜印画','㎡',10800],
    light:['洗墙灯','LED 铝壳投光灯','盏',19000],
    chair:['观众椅','折叠钢架软垫椅','把',2200],
    desk:['签到台','铝框覆画面板','张',48000],
    photo:['合影墙','方管框架覆喷绘布','㎡',9500],
    guide:['指引牌','铝板覆膜配底座','套',26000],
    mount:['户外配重','包胶钢块，示例组合','组',36000],
    travel:['运输','往返配送','趟',85000]
  };
  const defaults = key => ({
    key, title:key==='a'?'潮起新境':'花开在野', subtitle:key==='a'?'滨江创意周开幕式':'城市花园节开幕式',
    theme:key==='a'?'sea':'bloom',
    w:key==='a'?200:280, d:key==='a'?160:210, h:key==='a'?55:90, aisle:key==='a'?24:32,
    people:key==='a'?96:144, budget:key==='a'?20000:32000,
    note:key==='a'?'中央通道留空，入口左侧安排签到，右侧安排合影。':'左上角设临时禁摆区，采用可移除布置，地面不打孔。',
    standing:false, planReviewed:false, options:{D:true,P:true,G:true,X:key==='b',Y:false},
    prices:Object.fromEntries(Object.entries(rates).map(([id,row])=>[id,row[3]])),priceSources:{},
    points:[], photo:'',plan:'', idea:'', planBox:[0,0,100,100],
    camera:key==="a"?[47,57,82,121,94,103]:[50,54,89,123,94,110]
  });
  // 单一席位枚举，同时供照片、三维和拖动命中使用。坐标单位为分米。
  function seatPositions(s,p){
    if(s.standing)return [];
    const cols=Math.floor(p.w/7), count=Math.min(seats(s,p.id),capacity(p));
    return Array.from({length:count},(_,i)=>{
      const row=Math.floor(i/cols), n=Math.min(cols,count-row*cols);
      return {x:p.x+(p.w-n*7)/2+(i%cols+.5)*7,y:p.y+row*9+6};
    });
  }
  const dims = {
    S:[60,200,25,50,20,55], L:[7,200,9,360,8,8], R:[7,200,9,360,8,8],
    D:[12,35,6,14,8,12], P:[20,60,6,18,17,35],
    G:[5,15,4,10,12,25], X:[5,200,5,200,0,0],Y:[5,200,5,200,0,0]
  };
  const by = (s,id) => s.points.find(p=>p.id===id);
  const clamp = (v,l,r)=> Math.min(Math.max(v,l),r);
  const centered = (s,w) => Math.floor((s.w-w)/2);
  const seats = (s,id) => id==='L'? Math.ceil(s.people/2):Math.floor(s.people/2);
  const displayName=(s,id)=>s.standing&&'LR'.includes(id)?(id==='L'?'左站区':'右站区'):names[id];
  const countLabel=s=>s.people+(s.standing?' 人站立':' 席');
  const pointLimits=(s,id)=>s.standing&&'LR'.includes(id)?[7,200,9,360,0,0]:dims[id];
  const capacity = p=>Math.floor(p.w/7)*Math.floor(p.d/9);
  const overlaps = (a,b,pad=0)=> a.x < b.x+b.w+pad && b.x < a.x+a.w+pad &&
    a.y < b.y+b.d+pad && b.y < a.y+a.d+pad;
  function path(s) {
    const stage=by(s,'S'), y=stage.y+stage.d;
    return {x:centered(s,s.aisle), y, w:s.aisle,d:s.d-y};
  }
  const point=(id,x,y,w,d,h)=>({id,x,y,w,d,h});
  function pillars(s) {
    if(s.key!=='a'||s.photo||s.plan)return [];
    return [.165,.825].map((f,i)=>point('柱'+(i+1),Math.round(s.w*f)-6,Math.round(s.d*.465)-6,12,12,s.h));
  }
  function badPosition(s,p) {
    return p.x<0 || p.y<0 || p.x+p.w>s.w || p.y+p.d>s.d ||
      (p.id!=='S' && overlaps(p,path(s))) ||
      [...s.points,...pillars(s)].some(q=>q!==p && overlaps(p,q));
  }
  // 遇到已知障碍时在半米网格中选离目标最近且仍处于同侧的可用位置。
  function place(s,p) {
    if (badPosition(s,p)) {
      let best=Infinity, candidate=p;
      for(let x=5; x<=s.w-p.w-5;x+=5) for(let y=5; y<=s.d-p.d-5;y+=5) {
        const test={...p,x,y}, dist=(x-p.x)**2+(y-p.y)**2;
        if(dist>=best || (p.id==='L' && x+p.w>path(s).x) ||
           (p.id==='R' && x<path(s).x+s.aisle) || ('LR'.includes(p.id) && y<path(s).y+10)) continue;
        if (!badPosition(s,test)) {candidate=test;best=dist;}
      }
      p=candidate;
    }
    s.points.push(p);
  }
  function arrange(s) {
    const outside=s.key==='b', old=by(s,'X'),other=by(s,'Y');
    const sw=Math.min(180,Math.floor(s.w*.6/10)*10), sd=s.d>=180?36:30;
    const height=Math.min(outside?40:32,s.h-5);
    s.points=[point('S',centered(s,sw),10,sw,sd,height)];
    if(s.options.X) s.points.push(old||point('X',5,5,24,20,0));
    if(s.options.Y) s.points.push(other||point('Y',s.w-22,5,12,12,0));
    const lane=path(s), side=Math.min(lane.x,s.w-lane.x-lane.w);
    const margin=pillars(s).length?Math.ceil(s.w*.18)+7:8;
    let columns=clamp(Math.ceil(Math.sqrt(seats(s,'L')*1.25)),1,Math.max(1,Math.floor((side-margin)/7)));
    const gap=outside?14:11, roomRows=Math.max(1,Math.floor((s.d-lane.y-gap)/9));
    if(columns>4 && seats(s,'L')%columns && seats(s,'L')%(columns-1)===0 &&
       seats(s,'L')/(columns-1)<=roomRows) columns--;
    for(const id of ['L','R']) {
      const num=seats(s,id), rows=Math.min(roomRows,Math.ceil(num/columns)), width=columns*7;
      const x=id==='L'?lane.x-width:lane.x+lane.w;
      place(s,point(id,x,lane.y+gap,width,rows*9,s.standing?0:8));
    }
    if (s.options.D) place(s,point('D',Math.round(side*.43)-11,s.d-22,22,8,10));
    if (s.options.P) place(s,point('P',s.w-Math.round(side*(outside?.38:.34))-16,s.d-30,32,10,23));
    if (s.options.G) place(s,point('G',lane.x+lane.w+2,s.d-(outside?11:6),8,5,outside?16:12));
    return s;
  }
  // 风格排位只重排既有功能区。保留每项尺寸、点位侧别和核价来源。
  // 按原通道边缘和台口生成候选。只要整套位置有冲突就保持原方案。
  const styles={
    sea:   ['科技发布会','两组席位沿中轴对称，签到与合影分流至后侧。',1.1,0,.42,.65,1.4,2,.25],
    summit:['商务会议','首排贴近台前，签到靠近中轴，合影区沿墙布置。',1,0,.68,.76,1.1,1.6,.38],
    fern:  ['国风文旅','前排退让形成观景留白，侧边合影区向前延伸。',1.8,.15,.31,.79,1.1,3.2,.75],
    bloom: ['户外市集','开幕式席区居中，接待和合影分置外沿，中央留出交流空间。',1.4,0,.23,.74,1.7,2.3,.48],
    iris:  ['庆典开幕式','两侧席区略退，强化入场主轴，签到和合影平行。',1.5,.30,.33,.67,1.5,1.5,.18],
    pop:   ['品牌快闪','合影靠近入口，签到向内，留出拍照等待区。',1.2,.1,.40,.60,2.7,1,.55]
  };
  function styledPlan(s){
    const [,,gap,edge,desk,wall,dz,pz,gz]=styles[s.theme],lane=path(s);
    const points=s.points.map(p=>{
      const q={...p};
      const left=p.x+p.w/2<=s.w/2;
      const start=left?0:lane.x+lane.w, span=left?lane.x:s.w-start;
      if('LR'.includes(p.id)){
        q.x=(left?lane.x-p.w:lane.x+lane.w)+(left?-1:1)*Math.round(10*edge);
        q.y=lane.y+Math.round(gap*10);
      }else if('DPG'.includes(p.id)){
        const share=p.id==='D'?desk:p.id==='P'?1-wall:.09;
        q.x=start+Math.round((left?share:1-share)*(span-p.w));
        q.y=s.d-p.d-Math.round(10*(p.id==='D'?dz:p.id==='P'?pz:gz));
      }
      return q;
    });
    return {...s,points};
  }
  function issues(s) {
    const notes=[], stage=by(s,'S'), lane=path(s);
    for(const [i,p] of s.points.entries()){
      const n=displayName(s,p.id);
      if(p.x<0||p.y<0||p.x+p.w>s.w||p.y+p.d>s.d) notes.push(n+'超出场地，请调整位置或放大场地');
      for(const pillar of pillars(s)) if(overlaps(p,pillar)) notes.push(n+'与样例'+pillar.id+'重叠');
      if(p.h+(p.id==='S'?4:0)>s.h) notes.push(n+'超过可用净高');
      if(p.id!=='S' && overlaps(lane,p)) notes.push(n+'占用中央通道');
      if('LR'.includes(p.id)) {
        if(capacity(p)<seats(s,p.id)) notes.push(n+'只能放 '+capacity(p)+(s.standing?' 个站位':' 把椅子')+'，请扩大区域或减少人数');
        if(p.y<stage.y+stage.d+10) notes.push(n+'和台口之间须按本方案预留 1 米');
        if((p.id==='L' && p.x+p.w>lane.x)||(p.id==='R' && p.x<lane.x+lane.w)) notes.push(n+'应在通道对应侧');
      }
      for(const q of s.points.slice(0,i)) if(overlaps(p,q)) notes.push(n+'与'+displayName(s,q.id)+'重叠');
    }
    if (stage.x>lane.x || stage.x+stage.w<lane.x+lane.w) notes.push('主舞台没有对准中央通道');
    return notes;
  }
  const meter = n=> String(n/10);
  const size=(p)=>[p.w,p.d,p.h].map(meter).join(' × ')+' m';
  const money=c=>(c/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const budgetCents=s=>Math.round(s.budget*100);
  function quote(s) {
    const rows=[];
    function add(loc,code,spec,qty){
      const [name,material,unit]=rates[code], price=s.prices[code];
      const source=s.priceSources[code]||(price===rates[code][3]?'示例':'自填');
      rows.push({loc,code,name,material,unit,spec,qty,price,source,cost:Math.floor((qty*price+50)/100)});
    }
    for(const p of s.points) {
      const {id,w,d,h}=p;
      if(id==='S') {
        add(id,'deck',size({...p,h:4}),w*d);
        add(id,'wall',size({...p,d:3}),w*h);
        add(id,'light','0.26 × 0.20 × 0.30 m',Math.ceil(w/20)*100);
      }
      if(id==='D') add(id,'desk',size(p),100);
      if(id==='P') add(id,'photo',size(p),w*h);
      if(id==='G') add(id,'guide',size(p),100);
      if(!s.standing&&'LR'.includes(id)) add(id,'chair','0.48 × 0.48 × 0.8 m',seats(s,id)*100);
      if(s.key==='b' && 'SPG'.includes(id)) add(id,'mount','0.40 × 0.30 × 0.2 m',100);
    }
    add('全场','travel','含卸货与回运',100);
    return {rows,total:rows.reduce((sum,r)=>sum+r.cost,0)};
  }
  function parseCents(value) {
    if(!/^\d{1,6}(?:\.\d{1,2})?$/.test(value))return null;
    const [whole,fraction='']=value.split('.');
    return Number(whole)*100+Number(fraction.padEnd(2,'0'));
  }
  const rateHeader=['品名','单位','单价（元）'];
  const quoteHeader=['点位','品名','数量','单位','单价（元）','金额（元）'];
  function readRates(raw) {
    // 仅接受本项目的两种固定表格。字段无需逗号、换行或嵌套引号。
    const lines=raw.trim().split(/\r\n?|\n/);
    const cells=(line,n)=>line.split(',').map(value=>{
      const cell=value.trim();
      if(!cell.includes('"'))return cell;
      if(!/^"[^"]*"$/.test(cell))throw new Error('第 '+n+' 行引号或分隔符有误。');
      return cell.slice(1,-1).trim();
    });
    const header=cells(lines[0],1).join(',');
    const full=header===quoteHeader.join(',');
    if(!full&&header!==rateHeader.join(','))throw new Error('表头不匹配，请使用本页下载的 UTF-8 单价模板或报价单。');
    const result={};
    for(let i=1;i<lines.length;i++){
      if(!lines[i].trim())continue;
      const row=cells(lines[i],i+1),prefix='第 '+(i+1)+' 行';
      if(row.length!==(full?6:3))throw new Error(prefix+'列数有误，请去掉千位分隔符。');
      if(full&&i===lines.length-1&&row[0]==='合计'&&row.slice(1,5).every(v=>v===''))continue;
      const [name,unit,value]=full?[row[1],row[3],row[4]]:row;
      const key=Object.keys(rates).find(k=>rates[k][0]===name);
      if(!key)throw new Error(prefix+'品名不在目录中，请与模板核对。');
      if(unit!==rates[key][2])throw new Error(prefix+name+'的单位应为「'+rates[key][2]+'」。');
      const cents=parseCents(value);
      if(cents===null)throw new Error(prefix+name+'单价应为 0 至 999999.99 元，最多两位小数。');
      if(key in result&&result[key]!==cents)throw new Error(prefix+name+'与前面同品名单价不一致。');
      result[key]=cents;
    }
    if(!Object.keys(result).length)throw new Error('价表为空，请至少保留一种物料。');
    return result;
  }
  function stageSavings(s) {
    const total=quote(s).total,target=budgetCents(s);
    if(total<=target||issues(s).length)return null;
    // 限于现有舞台范围内收窄，优先保留原中线并始终覆盖通道。原方案只读。
    const stage=by(s,'S'),lane=path(s);
    let best=null,lowest=total;
    for(let w=stage.w-1;w>=dims.S[0];w--){
      const x=clamp(stage.x+Math.floor((stage.w-w)/2),lane.x+lane.w-w,lane.x);
      const trial={...s,points:s.points.map(p=>p===stage?{...stage,x,w}:p)};
      const cost=quote(trial).total;
      if(cost>=lowest||issues(trial).length)continue;
      best=trial;lowest=cost;
      if(cost<=target)break;
    }
    return best;
  }
  function proposal(s) {
    const {total}=quote(s), stage=by(s,'S'), idx=id=>by(s,id), {options:o}=s;
    const side=p=>p.x+p.w/2<s.w/2?'左侧':'右侧';
    return [
      ['视觉方向',themes[s.theme][6]+'主标题「'+s.title+'」居中，副标题「'+s.subtitle+'」置于下方。'],
      ['场地布置',meter(s.w)+' × '+meter(s.d)+' 米'+(s.key==='a'?'室内会场':'户外广场')+'，共 '+s.w*s.d/100+' ㎡。主舞台宽 '+meter(stage.w)+' 米、深 '+meter(stage.d)+' 米，台高 0.4 米。背景板高 '+meter(stage.h)+' 米。'+(o.X||o.Y?'图中禁摆区保留，不放物料。':'')+(pillars(s).length?'按虚构平面为两根前柱各留 1.2 米见方。':'')],
      ['到场动线','从图下方进入'+(o.G?'，沿'+side(idx('G'))+'导视行进':'')+(o.D?'，在'+side(idx('D'))+'签到':'')+'。经 '+meter(s.aisle)+' 米中央通道分流，左区 '+seats(s,'L')+(s.standing?' 人，右区 ':' 席，右区 ')+seats(s,'R')+(s.standing?' 人，站立观礼，不布置座椅。':' 席。')+(o.P?'散场分批前往'+side(idx('P'))+'合影墙。':'')],
      ['进场顺序','先核实边界及入口 → 放线复核 → 搭建地台与背板 → 安装灯光 → '+(s.standing?'划定站立区域':'摆放座椅')+'与配套物料布置 → 通道复尺、通电试场。'],
      ['报价范围','物料含制作或租用、现场搭拆。配送另列。场租、报批、人员及音响另议。'+(total>budgetCents(s)?'超预算 ¥'+money(total-budgetCents(s))+'，请确认增项或调整方案。':'预算余量 ¥'+money(budgetCents(s)-total)+'。')],
      ['现场复核',s.key==='b'?'户外配重为估价占位，须另核风雨预案、结构、地面及供电条件。':'须向场地方核实门宽、吊顶、承重、用电及走线路径。']
    ];
  }
  function credit(s,kind){
    if(s[kind])return kind==='photo'?'照片由使用者提供 · 已缩放裁切并叠加布置示意':'平面图由使用者提供 · 已缩放裁切并叠加点位';
    if(kind==='plan')return '自绘基准平面';
    const title=s.key==='a'?'Empty_convention_center':'Grand_Place,_Bruxelles,_30-03-2020';
    const author=s.key==='a'?'Erik Drost':'Twindoors';
    const license=s.key==='a'?'CC BY 2.0 https://creativecommons.org/licenses/by/2.0/':'CC0 1.0 https://creativecommons.org/publicdomain/zero/1.0/';
    return author+' · https://commons.wikimedia.org/wiki/File:'+title+'.jpg · '+license+' · 已缩放裁切并叠加布置示意';
  }
  function extract(input) {
    const raw=input.normalize('NFKC').replace(/\s/g,'');
    const result={};
    const pair=raw.match(/(\d+(?:\.\d+)?)米?[×xX*乘](\d+(?:\.\d+)?)(?:米|m)/);
    if(pair){result.w=+pair[1];result.d=+pair[2];}
    const rules={
      people:/(\d+)(?:人|位|席)/,
      budget:/(?:预算|总价|限价)(?:不超过?|控制在|上限|约|为|[:¥￥])*((?:\d{1,3}(?:,\d{3})+(?=[.元块万,。;]|$)|\d+)(?:\.\d+)?)(万)?/,
      aisle:/(?:通道|走道|走廊)(?:预留|留|至少|宽|约|为|:)*(\d+(?:\.\d+)?)(?:米|m)/,
      h:/(?:净高|限高|场高)(?:约|为|:)*(\d+(?:\.\d+)?)(?:米|m)/,
      w:/(?:场宽|面宽|宽度)(?:约|为|:)*(\d+(?:\.\d+)?)(?:米|m)/,
      d:/(?:进深|场深|深度)(?:约|为|:)*(\d+(?:\.\d+)?)(?:米|m)/
    };
    for(const [k,re] of Object.entries(rules)){
      const hit=raw.match(re);
      if(hit){
        const value=Number(hit[1].replaceAll(',',''));
        result[k]=hit[2]==='万'?Number((value*10000).toFixed(6)):value;
      }
    }
    return Object.assign(result,decisions(raw).values);
  }
  // 每个对象分别收集肯定、否定证据。仅在证据一致时给出推断。
  function decisions(note){
    const raw=note.normalize('NFKC').replace(/\s/g,'');
    const votes=new Map(),doubt=new Set();
    const token=/合影(?:墙|区)?|签到(?:台|桌)?|(?:入口)?导视(?:牌)?|禁摆区[XY]?|站立|站着|站席|全站|坐席|座席|入座|座位|(?:观众|座|坐|折叠)?椅(?:子)?/g;
    const deny='(?:不要|不需要|不必|不用|无需|无须|不许|不得|禁止|别|不)';
    const remove='(?:取消|撤下|撤销|撤掉|去掉|去除|移除|删除|移走|放弃|撤去|不设|不摆)';
    const keep='(?:保留|留下|维持|设置|设立|安排|增加|需要|摆放|布置|摆|配备|配|放|设|要)';
    const double=new RegExp('^'+deny+'(?:再|把|将)?'+remove+'$');
    const positive=new RegExp('^'+keep+'$');
    const action=new RegExp(deny+'(?:再|把|将)?'+remove+'|'+deny+'(?:再)?'+keep+'|'+remove+'|'+deny+'|'+keep,'g');
    function signs(context){
      return [...context.matchAll(action)].map(([a])=>double.test(a)||positive.test(a));
    }
    for(const clause of raw.split(/[,。；;！!？?\n]/)){
      const mentions=[...clause.matchAll(token)];
      let last=[];
      for(const [i,m] of mentions.entries()){
        const noun=m[0],standing=/^(?:站立|站着|站席|全站)$/.test(noun);
        const id=noun.startsWith('合影')?'P':noun.startsWith('签到')?'D':noun.includes('导视')?'G':
          noun.startsWith('禁摆区')?(noun.endsWith('Y')?'Y':'X'):'standing';
        if(!votes.has(id))votes.set(id,new Set());
        const previous=mentions[i-1],next=mentions[i+1];
        const before=clause.slice(previous?previous.index+previous[0].length:0,m.index);
        const after=clause.slice(m.index+noun.length,next?next.index:undefined);
        const inGroup=previous&&/^(?:和|及|与|、|还有)$/.test(before);
        // 前置动词归当前对象，后置动词仅在分句末读取，避免误用下一个对象的动词。
        let actions=inGroup?last.slice():signs(before);
        if(!next)actions.push(...signs(after));
        if(/待定|不确定|再议|没定|二选一|是否|可能|要不要|或者|还是|或是/.test(clause))doubt.add(id);
        if(id==='standing'&&!actions.length)actions=[true];
        for(const value of actions)votes.get(id).add(id==='standing'&&!standing?!value:value);
        last=actions;
      }
    }
    const values={},pending=[];
    for(const [id,results] of votes) {
      if(results.size===1&&!doubt.has(id))values[id]=[...results][0];
      else pending.push(id);
    }
    return {values,pending};
  }
  function unresolved(note){
    return decisions(note).pending.map(id=>id==='standing'?'观礼方式':names[id]);
  }
  function unsupported(note){
    const vals=extract(note),alerts=[];
    for(const [id,label,min,max] of [['w','场宽',14,44],['d','进深',12,32],['h','净高',3,20],['aisle','中央通道',1.5,5],['people','人数',2,400],['budget','预算',1,9999999]]){
      if(id in vals&&(vals[id]<min||vals[id]>max))alerts.push(label+'仅支持 '+min+'–'+max+(id==='people'?' 人':id==='budget'?' 元':' 米'));
    }
    if(/(?:两|[二三四五六七八九]|[2-9])\s*(?:张|个|组)\s*签到/.test(note))alerts.push('当前仅支持一张签到台');
    if(/试饮台|自提台|陈列架|西进东出|东西向通道/.test(note))alerts.push('当前仅支持南侧入口的开幕式，不支持试饮陈列和横向通道');
    if(/(?:取消|不要|不设|无需)(?:主)?舞台|无舞台/.test(note))alerts.push('本模板必须设置主舞台');
    return alerts;
  }
  function differences(s){
    const vals=extract(s.note),result=[];
    for(const [k,v] of Object.entries(vals)){
      const labels={people:'人数',budget:'预算',w:'场宽',d:'进深',h:'净高',aisle:'通道',standing:'观礼方式',...names};
      const value=k in s.options?s.options[k]:['w','d','h','aisle'].includes(k)?s[k]/10:s[k];
      const fmt=n=>k==='standing'?(n?'站立':'坐席'):typeof n==='boolean'?(n?'保留':'取消'):n;
      if(value!==v)result.push(labels[k]+'原为'+fmt(v)+'，现为'+fmt(value));
    }
    return result;
  }
  function confirmed(s){
    const selected=['D','P','G','X','Y'].filter(id=>s.options[id]).map(id=>names[id]);
    return '已确认 '+countLabel(s)+'，场宽 '+meter(s.w)+' 米，进深 '+meter(s.d)+' 米，预算 ¥'+money(budgetCents(s))+'。'+
      (selected.length?'增选点位为'+selected.join('、')+'。':'不增设可选点位。');
  }
  return {styles,styledPlan,seatPositions,budgetCents,parseCents,readRates,rateHeader,quoteHeader,stageSavings,decisions,unresolved,unsupported,differences,confirmed,countLabel,displayName,pointLimits,pillars,extract,credit,names,defaults,dims,themes,by,clamp,seats,capacity,path,arrange,issues,size,meter,money,quote,proposal,rates};
})();
if(typeof module!=='undefined') module.exports=Layout;
