'use strict';

// The network contains station order only. Cost is stops + a transfer penalty,
// never presented as a journey time or a real-time service recommendation.
function metroPlanner(data) {
  const aliases=new Map(), edges=new Map();
  const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[\s.-]+/g,'');
  for(const [line,stations] of Object.entries(data.lines)){
    stations.forEach((s,i)=>{
      if(!edges.has(s)) edges.set(s,[]);
      for(const d of [-1,1]) if(stations[i+d]) {
        edges.get(s).push({to:stations[i+d],line,dir:stations[d===1?stations.length-1:0]});
      }
    });
  }
  for(const s of edges.keys()){
    aliases.set(norm(s),s);
    aliases.set(s.split('(')[0],s);
    aliases.set(norm(data.names[s]),s);
  }
  const other={
    汉口火车站:['汉口站','hankou station','hankou train station','hankou railway','hankou'],
    武汉火车站:['武汉站','wuhan station','wuhan train station','wuhan railway','wuhan high speed rail'],
    武昌火车站:['武昌站','wuchang station','wuchang train station','wuchang railway','wuchang'],
    汉阳火车站:['汉阳站','hanyang station'],武汉东站:['武汉东','wuhan east station','wuhan dong'],
    天河机场:['天河国际机场','武汉机场','tianhe international airport','wuhan airport','tianhe','WUH'],
    大智路:['dazhilu','dazhi rd'],江汉路:['jianghanlu','jianghan rd'],
    司门口黄鹤楼:['黄鹤楼','yellow crane tower'],光谷广场:['guanggu square','guanggu guangchang'],
    循礼门:['xunli men'],黄浦路:['huangpulu'],汉口北:['hankoubei']
  };
  for(const [s,names] of Object.entries(other))for(const name of names)aliases.set(norm(name),s);
  const terms=[...aliases.keys()].sort((a,b)=>b.length-a.length);
  function identify(text,context=[]) {
    const q=norm(text);
    // A station in an address, hotel name or building description is not a trip.
    if(/打车|出租|网约车|司机|停车|叫车|taxi|driver|bycar|cab\b/.test(text.toLowerCase())&&!/地铁|metro|subway/.test(q)) return;
    const explicit=/地铁|轻轨|号线|转车|换乘|坐几站|metro|subway|transit/.test(q);
    const contextTrip=context.includes('T02');
    const direct=/汉口站|武昌站|武汉站|火车站|武汉东站|天河机场|天河国际机场|airport|trainstation|railway|wuhanstation|hankoustation|wuchangstation/.test(q);
    const directed=/怎么去|如何去|怎么来|怎么到|怎么走|从|出发|回酒店|到酒店|from|howdoiget|howtoget|leaving|travel/.test(q);
    if(!explicit&&!direct&&!contextTrip&&!directed&&!aliases.has(q))return;
    const matches=terms.filter(k=>k!=='wuh'&&q.includes(k));
    const key=matches.find(k=>aliases.get(k)!=='大智路') || (/\bwuh\b/i.test(text)?'wuh':matches[0]);
    if(!key&&explicit&&/机场|airport/.test(q))return {station:'天河机场',out:/去机场|到机场|totheairport|toairport/.test(q)};
    if(!key)return;
    if(!explicit&&!contextTrip&&!directed&&!aliases.has(q)&&!direct)return;
    if(!explicit&&!direct&&!contextTrip&&/附近|好吃|美食|景点|地址|历史|拍照|图片|在哪里|在哪儿|照片|nearby|food|photos?|restaurant/.test(q))return;
    const before=q.slice(0,q.indexOf(key)), after=q.slice(q.indexOf(key)+key.length);
    const out=/(从酒店|从巴公|酒店出发|离店|赶往|去|前往|到|返回|回|送到|fromthehotel|fromhotel|towards|to(?:the)?|headingfor|catchatrainat)[^，。？!?]{0,8}$/.test(before)
      && !/从$|刚到达?$|抵达$|from(?:the)?$/.test(before) && !/到酒店|去酒店|到巴公|来酒店|出发到|到大智路|tothehotel|tohotel|todazhi/.test(after);
    return {station:aliases.get(key),out};
  }
  function route(from,to) {
    if(!edges.has(from)||!edges.has(to))return null;
    const todo=[{station:from,cost:0,legs:[]}],seen=new Set();
    while(todo.length) {
      todo.sort((a,b)=>b.cost-a.cost);
      const {station,cost,legs}=todo.pop(), last=legs.at(-1);
      const key=station+'|'+last?.line;
      if(seen.has(key))continue;
      if(station===to)return legs;
      seen.add(key);
      for(const {to:stop,line,dir} of edges.get(station)){
        const next=legs.slice(),same=last?.line===line;
        if(same)next[next.length-1]={...last,to:stop,count:last.count+1};
        else next.push({from:station,to:stop,line,dir,count:1});
        todo.push({station:stop,cost:cost+1+(same||!last?0:5),legs:next});
      }
    }
    return null;
  }
  function title(s,language) {return language==='en'?data.names[s]||s:s;}
  function resolve(s) {
    const key=norm(s).replace(/地铁站$/,'');
    return aliases.get(key)||aliases.get(key.replace(/(?:站|station)$/,''));
  }
  return {identify,route,title,stations:[...edges.keys()],resolve};
}

function cityIntent(text,records,context=[],planner) {
  const s=text.toLowerCase();
  const local=records.filter(x=>x.city && x.id!=='T02' && x.id!=='N04');
  const hits=local.filter(item=>item.patterns.some(p=>new RegExp(p,'i').test(s)));
  const hit=hits.find(item=>item.id!=='STREET')||hits[0];
  if(hit && !/地铁|subway|metro/.test(s))return hit.id;
  if(planner?.identify(s,context) || (context.includes('T02') && /反过来|返程|回去|reverse|return trip/i.test(s)))return 'T02';
  if(/地铁|轨道交通|轻轨|换乘|几号线|大智路|\b(metro|subway|public transport|transit|dazhi)\b/.test(s))return 'T02';
  if(/附近|周边|周围|外面|外边|街上|nearby|near the hotel|around here/.test(s)){
    if(/咖啡|咖啡馆|cafe|coffee/.test(s))return 'STREET';
    if(/早餐|早饭|早点|过早|breakfast/.test(s))return 'NOODLES';
    if(/吃|美食|餐馆|餐厅|restaurants?|food|eat/.test(s))return 'N04';
  }
  if(context.length&&/怎么走|怎么去|怎么到|哪条路|地址|几点开|营业|带路|怎么过去|how (?:do|can) i get there|where is it|when does it open/.test(s)){
    const prev=records.find(item=>item.id===context[0]);
    if(prev?.city)return prev.id;
  }
}
if(typeof module!=='undefined')module.exports={metroPlanner,cityIntent};
