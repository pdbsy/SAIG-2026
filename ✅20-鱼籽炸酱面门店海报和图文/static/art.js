/* Single source for the preview, editable SVG, browser print and PNG. */
(function (root) {
  "use strict";
  const FONT = "PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans CJK SC, sans-serif";
  const SERIF = "Songti SC, STSong, SimSun, Noto Serif CJK SC, serif";
  const defaults = {
    shop:"陶仙居鱼籽炸酱面", dish:"鱼籽炸酱面", spec:"一碗", price:"18.00",
    showPrice:false, hidePrices:false, featured:false, artwork:"illustrated", tagline:"挑起一筷香",
    menuGroups:[
      ["蟹黄鱼籽炸酱面","牛肉炸酱面","猪肉炸酱面","鸡肉炸酱面","香干炸酱面"],
      ["财鱼烧梅","香菇烧梅","对虾烧梅"],
      ["热干面","鱼糊粉","水饺"]
    ],
    captions:[
      "武汉的早晨，窗格的影子刚爬上桌，一碗鱼籽炸酱面就端来了。你习惯先拌匀，还是先尝一口？",
      "留一小勺给鱼籽。几根面搭在勺边，橙金色的小颗粒滚下来，正好一口接住。",
      "再看炸酱。趁酱还没散开，先从边上挑两根面尝尝，再决定这一筷子要裹多少。",
      "筷子插到碗底，顺着碗边挑起，轻轻往中间一翻。拌上几回，鱼籽就跟着面条走了。",
      "面吃得差不多了，别急着放下筷子。拿剩下几根面沿碗底绕一圈，把藏在酱汁里的鱼籽也带上。",
      "两个人来过早，还可以叫一份财鱼烧梅，趁热分着吃。你平时会给这碗面配点什么？"
    ]
  };
  const assets = [
    {id:"poster-a",name:"整碗海报",note:"A2 · 米白",kind:"poster",w:840,h:1188,mm:[420,594],pixel:[4961,7016]},
    {id:"poster-b",name:"挑面海报",note:"A2 · 朱红",kind:"poster",w:840,h:1188,mm:[420,594],pixel:[4961,7016]},
    {id:"menu",name:"门店菜单",note:"A4 · 武汉过早",kind:"menu",w:840,h:1188,mm:[210,297],pixel:[2480,3508]},
    ...["封面","鱼籽","炸酱","拌面","碗底","点单"].map((name,i)=>({
      id:"social-"+(i+1),name,note:["一碗面，怎么拌？","先尝几粒鱼籽","一勺炸酱落下","从碗底往上挑","收好这一口","面和烧梅一起点"][i],
      kind:"social",index:i,w:720,h:960,pixel:[1080,1440]
    }))
  ];
  const prohibited = /最|第[一1壹]|顶[级尖]|絕對|極品|极[致品]|独一无二|全网首|首屈一指|天花板|无敌|绝对|唯一|国家级|世界级|正宗之王|销量冠|no1|治愈|治疗|降[三血]|降脂|降糖|抗癌|减[肥脂]|祛湿|去湿|养胃|健脾|养生|护肝|补[血肾气钙脑]|美容|养颜|免疫|延年|长寿|助眠|睡眠|保健|药效|包治|疗效|功效|排毒|消炎|抗氧化|瘦身|防病|预防疾病|促进消化|缓解疲劳|增高|提神|滋补|抗衰|壮阳|抗菌|增强体质/iu;
  const fieldRules = {shop:12,dish:10,spec:12,tagline:16};
  const menuSections = ["炸酱面","烧梅","其他早点"];
  function esc(value) {
    return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
  }
  const textLength = value => Array.from(value).length;
  function validateCopy(value,max,multiline=false) {
    if (typeof value !== "string" || !value.trim() || textLength(value)>max ||
        /[\u0000-\u0009\u000b-\u001f\u202a-\u202e\u2066-\u2069\p{Cs}\ufffe\uffff]/u.test(value) ||
        (!multiline && /[\n\u2028\u2029]/u.test(value))) return "请输入 1–"+max+" 字的有效内容";
    const normalized = value.normalize("NFKC").replace(/[\p{Z}\p{P}\p{S}\p{Cf}\s]/gu,"");
    if (!normalized) return "请填写有效文字";
    const hit = prohibited.exec(normalized);
    if (hit) return "请移除极限或功效用语「"+hit[0]+"」";
    if (/[¥￥$]|[0-9一二三四五六七八九十百零两]+(?:\.\d+)?[元块]|[0-9]+rmb/i.test(value.normalize("NFKC").replace(/\s/g,"")))
      return "金额请填在演示价栏，避免与参考价冲突";
    return "";
  }
  function validate(data) {
    const errors = {};
    for (const [key,max] of Object.entries(fieldRules)) {
      const error = validateCopy(data[key],max);
      if (error) errors[key] = error;
    }
    if (typeof data.price !== "string" || !/^\d{1,3}(?:\.\d{1,2})?$/u.test(data.price) || Number(data.price)<0.01 || Number(data.price)>999.99)
      errors.price = "价格应为 0.01–999.99 元，最多两位小数";
    if (!Array.isArray(data.captions) || data.captions.length !== 6) errors.captions = "需要 6 条图文配文";
    else data.captions.forEach((c,i)=>{
      const error = validateCopy(c,100,true);
      if (error) errors["caption"+i]=error;
    });
    if (typeof data.showPrice !== "boolean" || typeof data.hidePrices!=="boolean" || (data.showPrice&&data.hidePrices) ||
        typeof data.featured!=="boolean" || !["illustrated","vector"].includes(data.artwork))
      errors.mode = "请检查版式和价格选项";
    if(!Array.isArray(data.menuGroups)||data.menuGroups.length!==3) errors.menu="菜单分组有误";
    else data.menuGroups.forEach((items,i)=>{
      const limit=defaults.menuGroups[i].length;
      if(!Array.isArray(items)||items.length>limit) errors["menu"+i]="最多 "+limit+" 道，请逐行填写";
      else for(const item of items) {
        const error=validateCopy(item,10);
        if(error){errors["menu"+i]=error;break;}
      }
    });
    return errors;
  }
  function price(data) {return "¥"+Number(data.price).toFixed(2).replace(/\.00$/,"");}
  function txt(x,y,s,size,fill,opts={}) {
    return '<text x="'+x+'" y="'+y+'" font-family="'+(opts.serif?SERIF:FONT)+'" font-size="'+size+'" font-weight="'+(opts.bold?700:400)+'" fill="'+fill+'" text-anchor="'+(opts.anchor||"start")+'"'+(opts.spacing?' letter-spacing="'+opts.spacing+'"':'')+'>'+esc(s)+'</text>';
  }
  function line(x1,y1,x2,y2,stroke,width=2) {
    return '<path d="M'+x1+' '+y1+' L'+x2+' '+y2+'" stroke="'+stroke+'" stroke-width="'+width+'" fill="none"/>';
  }
  function rect(x,y,w,h,fill,rx=0) {return '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+rx+'" fill="'+fill+'"/>';}
  function circ(x,y,r,fill,opacity=1) {return '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+fill+'" opacity="'+opacity+'"/>';}
  function ellipse(x,y,rx,ry,fill) {return '<ellipse cx="'+x+'" cy="'+y+'" rx="'+rx+'" ry="'+ry+'" fill="'+fill+'"/>';}
  function rng(seed) {return ()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};}
  function bowl(id,x,y,scale,variant="whole") {
    const rnd=rng(20);
    let s='<g transform="translate('+x+' '+y+') scale('+scale+')">';
    s+='<defs><clipPath id="'+id+'-food"><ellipse cx="330" cy="251" rx="267" ry="175"/></clipPath><radialGradient id="'+id+'-rim"><stop stop-color="#b9b49d"/><stop offset=".84" stop-color="#faecd4"/><stop offset="1" stop-color="#d9c7a8"/></radialGradient></defs>';
    s+=ellipse(330,492,282,45,"#1b211c25");
    // The ceramic bowl is drawn with a solid outer silhouette and an elliptical rim.
    s+='<path d="M30 247C35 378 92 491 330 505C568 491 625 378 630 247Z" fill="#e8d9b9" stroke="#604b38" stroke-width="5"/>';
    s+='<path d="M64 346Q330 456 596 346M83 391Q330 492 577 391" stroke="#284b3b" stroke-width="9" fill="none"/>';
    s+=ellipse(330,251,300,203,"#f8e9d1");
    s+='<ellipse cx="330" cy="251" rx="283" ry="189" fill="url(#'+id+'-rim)" stroke="#5f5140" stroke-width="4"/>';
    s+=ellipse(330,251,267,175,"#9c6836");
    s+='<g clip-path="url(#'+id+'-food)">';
    for(let i=0;i<68;i++){
      const xx=-50+rnd()*660, yy=50+rnd()*410, a=80+rnd()*100, b=20+rnd()*55;
      const path='M'+xx.toFixed(1)+' '+yy.toFixed(1)+'q'+a.toFixed(1)+' '+(-b).toFixed(1)+' '+(a*1.25).toFixed(1)+' '+(b*.7).toFixed(1)+'t'+(a).toFixed(1)+' '+(-b*.2).toFixed(1);
      s+='<path d="'+path+'" fill="none" stroke="#916138" stroke-width="15" stroke-linecap="round"/><path d="'+path+'" fill="none" stroke="'+["#e1ad58","#f6d998","#edc078","#ffe2a6"][i%4]+'" stroke-width="10" stroke-linecap="round"/>';
    }
    // Glossy, textured dark sauce and fine orange roe.
    s+='<path d="M78 222C94 165 154 128 237 137C300 116 361 143 370 195C392 249 324 292 251 283C163 311 101 294 78 222Z" fill="#623724"/>';
    for(let i=0;i<48;i++){
      const xx=120+rnd()*212, yy=156+rnd()*110;
      s+=circ(xx.toFixed(1),yy.toFixed(1),(4+rnd()*10).toFixed(1),["#8e5230","#ad6b34","#4b291c","#b77840"][i%4]);
    }
    for(let i=0;i<143;i++){
      const a=rnd()*Math.PI*2, r=Math.sqrt(rnd()), xx=445+Math.cos(a)*105*r, yy=203+Math.sin(a)*70*r, rr=4+rnd()*4;
      s+=circ(xx.toFixed(1),yy.toFixed(1),rr.toFixed(1),["#eaa331","#f8be4a","#d77b26","#f4d17b"][i%4]);
      if(i%3===0)s+=circ((xx-1.5).toFixed(1),(yy-1.8).toFixed(1),1.6,"#fff1af",.8);
    }
    for(let i=0;i<21;i++){
      let xx=380+rnd()*158,yy=279+rnd()*75;
      s+='<path d="M'+xx.toFixed(1)+' '+yy.toFixed(1)+' l'+(12+rnd()*17).toFixed(1)+' -12" stroke="'+["#527547","#76894d","#33573d"][i%3]+'" stroke-width="5" stroke-linecap="round"/>';
    }
    s+='</g>';
    if(variant==="mix"){
      s+='<g transform="translate(0 112) rotate(-22 420 125)"><path d="M112 -112 L620 -112 L620 -101 L112 -101Z" fill="#d2a15f"/><path d="M112 -81 L620 -81 L620 -70 L112 -70Z" fill="#e1b375"/>';
      for(let i=0;i<10;i++)s+='<path d="M'+(312+i*7)+' -76 Q'+(284+i*12)+' 54 '+(360+i*7)+' 161 T'+(395+i*7)+' 260" stroke="#f6d99a" stroke-width="8" stroke-linecap="round" fill="none"/>';
      s+='</g>';
    }
    return s+'</g>';
  }
  const ink = "#153f32", red = "#ab2e17", paper = "#fff1d2", gold = "#ffd179";
  const bold = {bold:true};
  const title = {serif:true,bold:true};
  const middle = {anchor:"middle"};
  const end = {anchor:"end"};
  const disclosure = "AI 生成 · 非实拍";
  const menuSources = [
    "陶仙居鄱阳街店公开报道整理，当前供应及价格以门店当日公示为准。",
    "HANS 汉声《兰陵路，你往哪儿搬》，2022-06-05，陶仙居一节列出五种炸酱面、三种烧麦及热干面、鱼糊粉、水饺。https://www.thepaper.cn/newsDetail_forward_18296690",
    "武汉市文化和旅游局《武汉这4家过早，大师坐镇，一般人找不到！》，2024-02-27，补充蟹黄鱼籽炸酱面，沿用武汉写法“烧梅”。文中鱼子酱炸酱面 18 元、财鱼烧梅 12 元为当时的报道价格，未作现价使用。https://www.sohu.com/a/760392148_121106908",
    "《这10家武汉人气烧梅店，吃过5家算你狠》，2023-01-25，鄱阳街 79 号陶仙居。香菇烧梅 8 元/4 个、财鱼烧梅 12 元/4 个。https://www.sohu.com/a/634305646_121257063",
    "样例菜单可选用 2023–2024 年公开报道中的三项参考价格。其余菜品缺少可核对的同店单价，仅保留菜名。插画为本项目自制。编辑后的菜名和金额需另行核实。"
  ].join("\n");
  const mediaKeys=["bowl","lift",...assets.filter(a=>a.kind==="social").map(a=>a.id)];
  const media = {}, previews = {};
  function referencePrice(d,name) {
    if(d.hidePrices||d.shop!==defaults.shop) return "";
    if(name===defaults.dish && d.spec===defaults.spec) return "¥18";
    if(name==="财鱼烧梅") return "¥12 / 4个";
    if(name==="香菇烧梅") return "¥8 / 4个";
    return "";
  }
  // Store only decoded local assets. Page previews share the original image URLs.
  function setMedia(key,uri,preview) {
    if (!mediaKeys.includes(key) || !uri.startsWith("data:image/png;base64,")) throw new Error("素材格式异常");
    media[key] = uri;
    previews[key] = preview;
  }
  function clearMedia(key) {
    delete media[key];
    delete previews[key];
  }
  function fit(text, max, width, spacing=0) {
    return Math.min(max, Math.floor(width/Math.max(1,textLength(text))-spacing));
  }
  function motif(x,y,color) {
    return circ(x-11,y+3,5,color)+circ(x,y-5,5,color)+circ(x+11,y+3,5,color);
  }
  function bordered(x,y,w,h,c,width=2) {
    return '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" stroke="'+c+'" stroke-width="'+width+'" fill="none"/>';
  }
  function shopline(d,x,y,color,maxWidth=495) {
    const size = fit(d.shop,26,maxWidth,1);
    return motif(x+15,y-10,color)+txt(x+45,y,d.shop,size,color,{...bold,spacing:1});
  }
  // Each social page embeds its own complete square illustration.
  function picture(d,key,id,x,y,w,h,embed,thumbnail) {
    if (d.artwork==="vector" && !key.startsWith("social-")) {
      const size = Math.min(w,h);
      return rect(x,y,w,h,key==="lift"?"#c03c25":"#f2d7a2")
        +bowl(id,x+w/2-size/2,y+h/2-size*.403,size/660,key==="lift"?"mix":"whole");
    }
    const uri=embed ? media[key] : thumbnail || previews[key] || "/"+key+".png";
    if(!uri) throw new Error("插画尚未载入，请刷新页面重试。");
    return '<image x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" preserveAspectRatio="xMidYMid meet" xlink:href="'+uri+'"/>';
  }
  function credit(w,h,color,inset=32) {
    return txt(w-inset,h-inset,disclosure,w===720?15:16,color,end);
  }
  function money(d) {
    return d.showPrice ? "演示价 "+price(d) : (d.dish===defaults.dish ? referencePrice(d,d.dish) : "");
  }
  function posterA(d,img) {
    const top = d.showPrice ? money(d) : "先尝鱼籽，再拌炸酱";
    let s = rect(0,0,840,1188,paper)+bordered(24,24,792,1140,ink,3)+bordered(32,32,776,1124,ink,1);
    s += line(74,90,234,90,red)+line(606,90,766,90,red);
    s += txt(420,102,top,31,red,{...middle,...bold,spacing:3});
    s += txt(423,248,d.dish,fit(d.dish,126,710,5),ink,{...middle,...title,spacing:5});
    s += img("bowl",78,294,684,684);
    s += bordered(71,287,698,698,ink,2);
    s += txt(420,1072,d.shop,fit(d.shop,37,660,6),ink,{...middle,...title,spacing:6});
    s += motif(420,1114,red)+credit(840,1188,ink,54);
    return s;
  }
  function posterB(d,img) {
    let s=rect(0,0,840,1188,"#921f11")+img("lift",0,0,840,840);
    s+=rect(0,840,840,348,"#941d10")+line(0,840,840,840,gold,5);
    s+=txt(45,903,d.dish,fit(d.dish,39,480,3),gold,{...bold,spacing:3});
    if(d.showPrice)s+=txt(794,903,money(d),32,paper,{...bold,...end});
    else s+=motif(775,887,gold);
    s+=txt(40,1055,d.tagline,fit(d.tagline,111,750,2),paper,{...title,spacing:2});
    s+=line(46,1106,794,1106,gold)+shopline(d,46,1155,paper)+credit(840,1188,paper,34);
    return s;
  }
  function canFeature(d) {
    return !d.hidePrices && d.shop===defaults.shop && d.dish===defaults.dish && d.spec===defaults.spec &&
      ["财鱼烧梅","香菇烧梅"].every(name=>d.menuGroups[1].includes(name));
  }
  function featuredMenu(d,img) {
    let s=rect(0,0,840,1188,paper)+rect(0,0,840,115,ink);
    s+=shopline(d,50,69,paper)+txt(790,74,"过早三味",43,paper,{...title,...end,spacing:5});
    s+=img("bowl",159,149,522,522)+bordered(152,142,536,536,ink,2);
    for(const x of [82,758]){
      s+=line(x,158,x,364,red,1.5)+motif(x,410,red)+line(x,456,x,662,red,1.5);
    }
    s+=txt(54,787,d.dish,68,ink,{...title,spacing:2});
    s+=txt(789,784,money(d),d.showPrice?40:65,red,{...title,...end});
    s+=line(52,833,788,833,ink,2.5)+line(420,875,420,1030,"#bda881",1.5);
    ["财鱼烧梅","香菇烧梅"].forEach((name,i)=>{
      const x=i?605:235;
      s+=txt(x,926,name,49,ink,{...title,...middle,spacing:2});
      s+=txt(x,1006,referencePrice(d,name),39,red,{...bold,...middle});
    });
    s+=line(52,1070,788,1070,ink,2);
    return s+txt(52,1137,"参考价据 2023–2024 年报道，现价以门店为准",22,ink)+credit(840,1188,ink,42);
  }
  function menu(d,img) {
    if(d.featured && canFeature(d))return featuredMenu(d,img);
    let s=rect(0,0,840,1188,paper)+rect(0,0,840,124,ink);
    s+=shopline(d,50,74,paper)+txt(792,78,"过早菜单",41,paper,{...title,...end,spacing:4});
    s+=img("bowl",55,170,352,352)+bordered(49,164,364,364,ink);
    s+=txt(453,238,"招牌推荐",24,red,{...bold,spacing:4})+line(593,229,787,229,red);
    s+=txt(450,333,d.dish,fit(d.dish,60,334,1),ink,{...title,spacing:1});
    s+=txt(454,394,d.spec,fit(d.spec,28,318),ink);
    const amount=money(d);
    if(amount){
      s+=txt(452,484,amount,d.showPrice?38:68,red,title);
      if(!d.showPrice) s+=txt(614,480,"参考价",24,red,bold);
    }else s+=motif(475,463,red);
    s+=line(50,564,790,564,ink,3);
    function list(index,x,y,step) {
      const items=d.menuGroups[index];
      if(!items.length) return "";
      const heading=menuSections[index];
      let group=txt(x,y,heading,36,red,title)+line(x+heading.length*36+19,y-12,x+335,y-12,red,1.5);
      items.forEach((label,i)=>{
        const baseline=y+step*(i+1);
        const amount=index===1 && label.endsWith("烧梅") ? referencePrice(d,label) : "";
        group+=circ(x+6,baseline-11,4,red)+txt(x+27,baseline,label,fit(label,30,amount?170:305),ink);
        if(amount)group+=txt(x+335,baseline,amount,26,red,{...bold,...end});
      });
      return group;
    }
    s+=list(0,54,632,82)+list(1,450,632,55)+list(2,450,876,55);
    s+=line(420,600,420,1043,"#bda881",1.5)+line(50,1085,790,1085,ink,2);
    const hasReference=(!d.showPrice&&amount)||d.menuGroups[1].some(name=>name.endsWith("烧梅")&&referencePrice(d,name));
    const footer=hasReference?"参考价据 2023–2024 年报道，现价以门店为准":
      d.showPrice?"演示价仅供校样，现价以门店为准":"菜品供应以门店当日公示为准";
    s+=txt(52,1142,footer,22,ink)+credit(840,1188,ink,42);
    return s;
  }
  function social(d,index,img) {
    const topics=[
      {bg:paper,fg:ink,accent:red,copy:"一碗面，你喜欢怎么拌？"},
      {bg:ink,fg:paper,accent:gold,headline:"先尝一勺鱼籽",copy:"几根面搭在勺边，接住滚落的鱼籽。"},
      {bg:paper,fg:ink,accent:red,headline:"一勺炸酱落下",copy:"先从边上挑两根，尝尝这一口酱香。"},
      {bg:"#941d10",fg:paper,accent:gold,headline:"从碗底往上挑",copy:"顺着碗边挑起，往中间轻轻一翻。"},
      {bg:ink,fg:paper,accent:gold,headline:"碗底还有几粒",copy:"沿着碗边绕一圈，把鱼籽也带上。"},
      {bg:paper,fg:ink,accent:red,copy:"再来一份财鱼烧梅，趁热分着吃。"}
    ];
    const t=topics[index], {bg,fg,accent}=t;
    const key="social-"+(index+1);
    const count = "0"+(index+1)+" / 06";
    let s=rect(0,0,720,960,bg);
    const heading=index===0?d.dish:index===5?"来碗"+d.dish:t.headline;
    if(index===0 || index===5) {
      s+=shopline(d,40,63,fg)+txt(679,63,count,22,fg,end);
      s+=line(40,89,680,89,fg);
      s+=txt(360,183,heading,fit(heading,86,650,1),accent,{...title,...middle,spacing:1});
      s+=img(key,62,226,596,596);
      s+=bordered(56,220,608,608,accent);
      s+=txt(360,885,d.showPrice && index===5?money(d):t.copy,31,fg,{...middle,...bold});
      s+=credit(720,960,fg,26);
    } else {
      s+=img(key,0,0,720,720);
      s+=line(0,720,720,720,accent,4);
      s+=txt(37,794,heading,54,fg,{...title,spacing:1});
      s+=txt(675,788,count,23,accent,{...bold,...end});
      s+=txt(41,851,t.copy,28,fg);
      s+=line(42,885,678,885,fg,1.5)+shopline(d,42,934,fg,396)+credit(720,960,fg,26);
    }
    return s;
  }
  function render(asset,d,prefix="art",embed=false,placeholder="",thumbnail="") {
    const {w,h}=asset;
    const insert=(key,x,y,width,height)=>placeholder&&!embed?
      rect(x,y,width,height,"#f2d7a2")+txt(x+width/2,y+height/2,placeholder,26,ink,middle):
      picture(d,key,prefix,x,y,width,height,embed,thumbnail);
    let body;
    if(asset.id==="poster-a") body=posterA(d,insert);
    else if(asset.id==="poster-b") body=posterB(d,insert);
    else if(asset.id==="menu") body=menu(d,insert);
    else body=social(d,asset.index,insert);
    const [width,height]=asset.mm?asset.mm.map(value=>value+"mm"):asset.pixel;
    const source=d.artwork==="vector" && asset.kind!=="social"?"AI 辅助原创矢量图":"AI 生成彩绘插画";
    return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="'+width+'" height="'+height+'" viewBox="0 0 '+w+' '+h+'" role="img" aria-label="'+esc(asset.name)+'"><title>'+esc(d.shop+" · "+asset.name)+'</title><desc>'+source+' · 非实拍</desc>'+body+'</svg>';
  }
  const api={defaults,assets,validate,render,price,referencePrice,canFeature,mediaKeys,setMedia,clearMedia,disclosure,menuSections,menuSources};
  if(typeof document!=="undefined") root.Art=api;
  else if(typeof module!=="undefined" && module.exports) module.exports=api;
})(globalThis);
