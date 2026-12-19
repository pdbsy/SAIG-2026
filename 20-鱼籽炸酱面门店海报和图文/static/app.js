"use strict";
const $ = id => document.getElementById(id);
const fields = ["shop", "dish", "spec", "price", "tagline"];
const labels = {shop:"店名", dish:"菜品", spec:"单位", price:"价格", tagline:"海报标题"};
const clone = obj => JSON.parse(JSON.stringify(obj));
const storageKey = "saig20-project-v2";
function readProject(data) {
  if(!data || typeof data!=="object") throw new Error("项目格式有误");
  const project=Object.fromEntries([...fields,"captions"].map(k=>[k,data[k]]));
  project.menuGroups=data.menuGroups??clone(Art.defaults.menuGroups);
  project.showPrice=data.showPrice??false;
  project.featured=data.featured??false;
  project.artwork=data.artwork??"illustrated";
  if(Object.keys(Art.validate(project)).length) throw new Error("请检查项目文字、价格和六条配文");
  return project;
}
let state=clone(Art.defaults);
try {
  const old=localStorage.getItem(storageKey);
  if(old) state=readProject(JSON.parse(old));
} catch {}
let goodState = clone(state);
let selected = Art.assets[0];
let toastTimer;
let busy = false;
let picturesReady=false;
let cloudReady = false;
let cloudGenerating = false;
let cloudModeEpoch = 0;

async function loadPicture(key) {
  const urlPath="/"+key+".png";
  const response=await fetch(urlPath).catch(()=>fetch(urlPath));
  if(!response.ok) throw new Error("无法读取彩绘插画");
  const blob=await response.blob();
  const url=URL.createObjectURL(blob);
  const image=new Image();
  image.src=url;
  await image.decode();
  const uri=await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(new Error("彩绘插画载入失败"));
    reader.readAsDataURL(blob);
  });
  Art.setMedia(key,uri,url);
}
function sourceInfo() {
  $("source-info").textContent=!picturesReady?"原图未就绪，印刷可用矢量版。请刷新重试图文。":
    state.artwork==="vector"?"印刷用矢量图，小红书保留六幅独立彩绘。":"印刷用两幅彩绘。小红书另有六幅独立插画，逐张生成。";
}
function syncModes(){
  $("price-row").hidden=!state.showPrice;
  $("price").disabled=!state.showPrice;
  $("reference").setAttribute("aria-pressed",String(!state.showPrice));
  $("priced").setAttribute("aria-pressed",String(state.showPrice));
  $("price-help").textContent=state.showPrice?"演示价用于海报、菜单和点单图，烧梅沿用报道价格。":"仅菜单标注 2023–2024 年报道参考价，现价待核。";
  for(const id of ["illustrated","vector"]) $(id).setAttribute("aria-pressed",String(id===state.artwork));
  sourceInfo();
}
function notify(text) {
  $("toast").textContent = text;
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("show"), 3200);
}
function setupNavigation() {
  for (const asset of Art.assets) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "nav-item";
    button.dataset.asset = asset.id;
    const thumb = document.createElement("span");
    thumb.className = "thumb";
    thumb.setAttribute("aria-hidden", "true");
    const title = document.createElement("span");
    const strong = document.createElement("strong");
    const small = document.createElement("small");
    strong.textContent = asset.name;
    small.textContent = asset.note;
    title.append(strong, small);
    button.append(thumb, title);
    button.addEventListener("click", () => select(asset));
    button.addEventListener("keydown",event=>{
      const offset={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[event.key];
      if(!offset || event.altKey || event.metaKey || event.ctrlKey)return;
      event.preventDefault();
      const index=Art.assets.indexOf(asset);
      select(Art.assets[(index+offset+Art.assets.length)%Art.assets.length]);
      document.querySelector(".nav-item[aria-current=true]").focus({preventScroll:true});
      if(!matchMedia("(max-width:960px)").matches)
        document.activeElement.scrollIntoView({block:"nearest"});
    });
    $(asset.kind === "social" ? "social-nav" : "print-nav").append(button);
  }
}
function syncInputs() {
  for (const field of fields) $(field).value = state[field];
  state.menuGroups.forEach((items,i)=>$("menu"+i).value=items.join("\n"));
  syncModes();
  if (selected.kind === "social") $("caption").value = state.captions[selected.index];
}
function select(asset) {
  selected = asset;
  $("breadcrumb").textContent = selected.kind === "social" ? "小红书图文" : "门店印刷";
  $("canvas-title").textContent = asset.name;
  $("dimensions").textContent = asset.mm ? (asset.kind==="poster"?"A2":"A4")+" · "+asset.mm.join(" × ") + " mm" : asset.pixel.join(" × ") + " px";
  $("preview-note").textContent = String(Art.assets.indexOf(asset)+1).padStart(2,"0")+" / 09";
  $("preview").setAttribute("aria-label","放大"+asset.name);
  $("canvas").dataset.kind=asset.kind;
  $("caption-panel").hidden = asset.kind !== "social";
  $("menu-panel").hidden = asset.kind !== "menu";
  $("print").hidden = asset.kind === "social";
  if (asset.kind === "social") $("caption").value = state.captions[asset.index];
  for (const button of document.querySelectorAll(".nav-item")) button.setAttribute("aria-current", String(button.dataset.asset === asset.id));
  if(matchMedia("(max-width:960px)").matches){
    const strip=document.querySelector(".library");
    const active=strip.querySelector("[aria-current=true]");
    const offset=active.getBoundingClientRect().left-strip.getBoundingClientRect().left;
    strip.scrollLeft+=offset-(strip.clientWidth-active.offsetWidth)/2;
  }
  update(false);
  if(!matchMedia("(max-width:960px)").matches && $("controls").scrollTop>0)$("controls").scrollTop=0;
}
function updatePriceList(project) {
  const list=$("price-list");
  list.replaceChildren();
  const line=(label,amount)=>{
    if(!amount)return;
    const key=document.createElement("dt"), value=document.createElement("dd");
    key.textContent=label;
    value.textContent=amount;
    list.append(key,value);
  };
  if(project.showPrice)line(project.dish+"（演示）",Art.price(project));
  else if(project.dish===Art.defaults.dish) line(project.dish,Art.referencePrice(project,project.dish));
  for (const name of project.menuGroups[1]){
    if(name.endsWith("烧梅"))line(name,Art.referencePrice(project,name));
  }
  list.hidden=!list.children.length;
}
function checkline(label, status) {
  const div = document.createElement("div");
  div.className = "checkline " + status;
  const badge = document.createElement("b");
  badge.textContent = status === "fail" ? "×" : status === "warn" ? "!" : "✓";
  const text = document.createElement("span");
  text.textContent = label;
  div.append(badge, text);
  return div;
}
function update(refreshThumbs) {
  const errors=Art.validate(state);
  const valid=Object.keys(errors).length===0;
  for(const field of fields) $(field).setAttribute("aria-invalid",String(Boolean(errors[field])));
  state.menuGroups.forEach((_,i)=>$("menu"+i).setAttribute("aria-invalid",String(Boolean(errors["menu"+i]))));
  $("caption").setAttribute("aria-invalid",String(Boolean(errors["caption"+selected.index])));
  const errorMessages=Object.entries(errors).map(([name,error])=>{
    const field=labels[name]||(name.startsWith("caption")?"图文 "+(Number(name.slice(7))+1):"项目");
    return field+" · "+error;
  });
  $("form-error").hidden=valid;
  $("form-error").textContent=errorMessages.join("。");
  $("preview-alert").hidden=valid;
  $("preview-alert").textContent=valid?"":errorMessages[0]+"。保留上次预览，点此修正。";
  $("save-state").textContent=valid?"本机已保存":"等待修正";
  if(valid) {
    if(!Art.canFeature(state))state.featured=false;
    goodState=clone(state);
    try{localStorage.setItem(storageKey,JSON.stringify(goodState));}
    catch{$("save-state").textContent="仅本次有效";}
  }
  const available=Art.canFeature(goodState);
  $("featured").disabled=!available||!valid;
  $("featured").setAttribute("aria-pressed",String(goodState.featured));
  $("all-menu").setAttribute("aria-pressed",String(!goodState.featured));
  updatePriceList(goodState);
  const dishCount=1+goodState.menuGroups.flat().length;
  $("menu-help").textContent=!available?"三款版需保留原店名、鱼籽炸酱面（一碗）和两款原名烧梅。":
    (goodState.featured?"3 道招牌":dishCount+" 道早点")+
      (goodState.showPrice?" · 面价为演示价，烧梅为报道参考价":" · 报道参考价，现价待核");
  $("brand-shop").textContent=goodState.shop;
  $("preview").innerHTML=Art.render(selected,goodState,"preview");
  if(refreshThumbs && valid){
    for(const asset of Art.assets) document.querySelector('[data-asset="'+asset.id+'"] .thumb').innerHTML=Art.render(asset,goodState,"thumb-"+asset.id);
  }
  const ready=picturesReady || (selected.kind!=="social" && state.artwork==="vector");
  $("checklist").replaceChildren(
    checkline(ready?"9 张版面均带 AI 生成标识":"请检查彩绘插画",ready?"pass":"fail"),
    checkline(valid?"文字与价格格式通过":"内容有误，已暂停导出",valid?"pass":"fail"),
    checkline(state.showPrice?"已标明演示价，待门店核定":"现价和供应待门店核实","warn")
  );
  for(const id of ["export-svg","export-png","print","copy-caption"]) $(id).disabled=!valid||!ready||busy;
  $("preview").disabled=$("zoom").disabled=!ready;
  for(const id of ["package","open-posts","download-posts"]) $(id).disabled=!valid||!picturesReady||busy;
}
function setBusy(value) {
  busy=value;
  $("package").disabled=busy;
  update(false);
}
function download(blob,name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),15000);
}
function svgString(asset,project) {
  return '<?xml version="1.0" encoding="UTF-8"?>\n'+Art.render(asset,project,"export-"+asset.id,true);
}
function svgBlob(asset,project) {
  return new Blob([svgString(asset,project)],{type:"image/svg+xml;charset=utf-8"});
}
function pngBlob(asset,project) {
  return new Promise((resolve,reject)=>{
    const source = URL.createObjectURL(svgBlob(asset,project));
    const image = new Image();
    image.onload = function () {
      try {
        const canvas = document.createElement("canvas");
        [canvas.width,canvas.height] = asset.pixel;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("浏览器画布不可用");
        ctx.drawImage(image,0,0,canvas.width,canvas.height);
        canvas.toBlob(blob=>{
          if (blob) resolve(blob);
          else reject(new Error("PNG 导出失败，请尝试 SVG 文件"));
          canvas.width=0;canvas.height=0;
        },"image/png");
      } catch(error) {reject(error);}
      finally {URL.revokeObjectURL(source);}
    };
    image.onerror = ()=>{URL.revokeObjectURL(source);reject(new Error("图片转换失败"))};
    image.src=source;
  });
}
function captionFor(i,project) {
  const byline=project.shop.includes(project.dish)?project.shop:project.shop+" · "+project.dish;
  const lines=[project.captions[i].trim(),byline];
  if(i===5 && project.showPrice) lines.push("演示价 "+Art.price(project)+"，仅供校样。");
  return lines.concat(Art.disclosure).join("\n");
}
function fullNote(project) {
  const title="武汉过早｜"+project.dish+"怎么拌？";
  const paragraphs=project.captions.map(text=>text.trim());
  if(project.showPrice)paragraphs.push("演示价 "+Art.price(project)+"，仅供校样。");
  return [title,...paragraphs,project.shop+"\n#武汉过早 #武汉美食 #"+project.dish+"\n"+Art.disclosure].join("\n\n");
}
const postAssets=Art.assets.filter(asset=>asset.kind==="social");
function postStem(asset){
  return String(asset.index+1).padStart(2,"0")+"-"+asset.name;
}
$("open-posts").addEventListener("click",()=>{
  $("post-grid").replaceChildren();
  for(const asset of postAssets){
    const button=document.createElement("button");
    button.setAttribute("aria-label","编辑"+asset.name);
    button.innerHTML=Art.render(asset,state,"album-"+asset.id);
    button.addEventListener("click",()=>{
      $("posts-dialog").close();
      select(asset);
      $("caption").focus();
    });
    $("post-grid").append(button);
  }
  $("full-note").textContent=fullNote(state);
  $("note-status").textContent="";
  $("posts-dialog").showModal();
  $("posts-dialog").scrollTop=0;
});
$("close-posts").addEventListener("click",()=>$("posts-dialog").close());
$("copy-note").addEventListener("click",async()=>{
  try{
    await navigator.clipboard.writeText(fullNote(state));
    $("note-status").textContent="笔记已复制，含 AI 标识。";
  }catch{
    const range=document.createRange();
    range.selectNodeContents($("full-note"));
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    $("note-status").textContent="已选中笔记，请使用系统复制功能。";
  }
});
$("download-posts").addEventListener("click",async()=>{
  const project=clone(state);
  const files=[];
  const encoder=new TextEncoder();
  setBusy(true);
  try{
    for(const asset of postAssets){
      $("note-status").textContent="正在导出第 "+(asset.index+1)+" 张，共 6 张…";
      const picture=await pngBlob(asset,project);
      files.push({name:postStem(asset)+".png",bytes:new Uint8Array(await picture.arrayBuffer())});
      files.push({name:postStem(asset)+".txt",bytes:encoder.encode(captionFor(asset.index,project)+"\n")});
    }
    files.push({name:"整篇笔记.txt",bytes:encoder.encode(fullNote(project)+"\n")});
    download(zip(files),"小红书图文.zip");
    $("note-status").textContent="已打包 6 张原图、逐图配文和整篇笔记。";
  }catch{
    $("note-status").textContent="图片导出失败，请检查主视觉后重试。";
  }finally{setBusy(false);}
});
const crcTable = Uint32Array.from({length:256},(_,index)=>{
  let value=index;for(let i=0;i<8;i++)value=(value&1)?(0xedb88320^(value>>>1)):(value>>>1);
  return value>>>0;
});
function crc32(bytes) {
  let crc=0xffffffff;
  for(const byte of bytes)crc=crcTable[(crc^byte)&0xff]^(crc>>>8);
  return (crc^0xffffffff)>>>0;
}
function zip(files) {
  const encoder = new TextEncoder(), localParts = [], centralParts = [];
  let offset=0, centralSize=0;
  for(const file of files) {
    const name=encoder.encode(file.name), bytes=file.bytes, crc=crc32(bytes);
    const local=new Uint8Array(30+name.length), l=new DataView(local.buffer);
    l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);
    l.setUint16(12,33,true);l.setUint32(14,crc,true);l.setUint32(18,bytes.length,true);
    l.setUint32(22,bytes.length,true);l.setUint16(26,name.length,true);local.set(name,30);
    const central=new Uint8Array(46+name.length), c=new DataView(central.buffer);
    c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);
    c.setUint16(8,0x800,true);c.setUint16(14,33,true);c.setUint32(16,crc,true);
    c.setUint32(20,bytes.length,true);c.setUint32(24,bytes.length,true);c.setUint16(28,name.length,true);
    c.setUint32(42,offset,true);central.set(name,46);
    localParts.push(local,bytes);centralParts.push(central);
    offset+=local.length+bytes.length;centralSize+=central.length;
  }
  const end=new Uint8Array(22), e=new DataView(end.buffer);
  e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);
  e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
  return new Blob([...localParts,...centralParts,end],{type:"application/zip"});
}
async function makePackage(project) {
  const encoder = new TextEncoder(), files = [];
  const add = (name,value)=>files.push({name,bytes:encoder.encode(value)});
  for (const asset of Art.assets) {
    add("source/"+asset.id+".svg",svgString(asset,project));
    if(asset.kind!=="poster"){
      const blob=await pngBlob(asset,project);
      files.push({name:"images/"+asset.id+".png",bytes:new Uint8Array(await blob.arrayBuffer())});
    }
  }
  for(let i=0;i<6;i++)add("captions/social-"+(i+1)+".txt",captionFor(i,project));
  add("project.json",JSON.stringify(project,null,2));
  const source=(project.artwork==="vector"?"海报和菜单使用 AI 辅助原创矢量图。":"海报和菜单使用原创 AI 整碗与挑面插画。")+"小红书另用六幅独立生成的 AI 彩绘，逐张完整嵌入 SVG。";
  add("sources.txt",source+"\n九份物料均有 AI 生成及非实拍标识。\n"+(project.showPrice?"招牌面金额为演示价，烧梅金额为历史参考价。":"菜单只展示公开报道能核对的参考价。")+"\n\n"+Art.menuSources);
  add("整篇笔记.txt",fullNote(project)+"\n");
  add("READ-ME.txt","包含 9 个可编辑 SVG 源文件、1 张菜单 PNG、6 张图文 PNG 和配文、项目 JSON、来源说明。\n海报 SVG 尺寸为 420×594 mm，菜单为 210×297 mm。使用网页的 打印/PDF 导出单份 PDF。\n印前请印厂确认字体、出血、色彩与纸张设置。\n将 project.json 导入工作台可以复原编辑内容。\n");
  return zip(files);
}

function switchPrice(show) {
  if(!show && Art.validate(state).price) state.price=goodState.price;
  state.showPrice=show;
  syncInputs();
  update(true);
}
function move(step) {
  select(Art.assets[(Art.assets.indexOf(selected)+step+Art.assets.length)%Art.assets.length]);
}
$("prev").addEventListener("click",()=>move(-1));
$("next").addEventListener("click",()=>move(1));
$("stage").addEventListener("keydown",event=>{
  if(!["ArrowLeft","ArrowRight"].includes(event.key) || event.altKey || event.metaKey || event.ctrlKey)return;
  event.preventDefault();
  move(event.key==="ArrowLeft"?-1:1);
});
function zoomDetail(enabled){
  $("zoom-size").setAttribute("aria-pressed",String(enabled));
  $("zoom-size").textContent=enabled?"看整张":"看细节";
  $("zoom-scroll").classList.toggle("detail",enabled);
  $("zoom-scroll").scrollTop=0;
  $("zoom-scroll").scrollLeft=($("zoom-scroll").scrollWidth-$("zoom-scroll").clientWidth)/2;
}
function openZoom(){
  $("zoom-title").textContent=selected.name;
  $("zoom-art").innerHTML=Art.render(selected,goodState,"zoom");
  $("zoom-dialog").showModal();
  zoomDetail(matchMedia("(max-width:590px)").matches);
}
$("preview").addEventListener("click",openZoom);
$("zoom").addEventListener("click",openZoom);
$("zoom-size").addEventListener("click",()=>zoomDetail($("zoom-size").getAttribute("aria-pressed")!=="true"));
$("zoom-close").addEventListener("click",()=>$("zoom-dialog").close());
$("zoom-dialog").addEventListener("close",()=>$("zoom-art").replaceChildren());
$("preview-alert").addEventListener("click",()=>{
  const key=Object.keys(Art.validate(state))[0];
  if(!key)return;
  if(key.startsWith("menu")){
    select(Art.assets.find(a=>a.kind==="menu"));
    $("edit-menu").open=true;
  }
  if(key.startsWith("caption")) select(postAssets[Number(key.slice(7))]);
  const field=$(key.startsWith("caption")?"caption":key);
  field?.focus();
  field?.scrollIntoView({block:"center"});
});
$("edit-form").addEventListener("submit",event=>event.preventDefault());
$("menu-info").textContent=Art.menuSources;
for(const id of ["all-menu","featured"]) $(id).addEventListener("click",()=>{
  state.featured=id==="featured";
  update(true);
});
Art.menuSections.forEach((section,i)=>{
  const id="menu"+i;
  labels[id]=section;
  $(id).addEventListener("input",()=>{
    state.menuGroups[i]=$(id).value.split("\n").map(item=>item.trim()).filter(Boolean);
    update(true);
  });
});
$("reference").addEventListener("click",()=>switchPrice(false));
$("priced").addEventListener("click",()=>switchPrice(true));
for (const id of ["illustrated","vector"]) $(id).addEventListener("click",()=>{
  state.artwork=id;
  syncModes();
  update(true);
});
for(const field of fields) $(field).addEventListener("input",()=>{
  state[field]=$(field).value;
  update(true);
});
$("caption").addEventListener("input",()=>{
  if(selected.kind==="social"){
    state.captions[selected.index]=$("caption").value;
    update(true);
  }
});
$("reset").addEventListener("click",()=>{
  state=clone(Art.defaults);
  if(!picturesReady)state.artwork="vector";
  $("local-mode").click();
  $("cloud-preview").hidden=true;
  $("cloud-status").textContent="";
  $("more").open=false;
  select(Art.assets[0]);
  syncInputs();
  update(true);
  notify("已恢复报道参考价样例");
});
$("import-file").addEventListener("change",async ()=>{
  const file=$("import-file").files[0];
  if(!file)return;
  try{
    if(file.size>32000)throw new Error("项目文件过大");
    state=readProject(JSON.parse(await file.text()));
    if(!picturesReady)state.artwork="vector";
    syncInputs();update(true);notify("项目已载入");
  }catch{notify("导入失败，请检查 JSON、价格和配文");}
  finally{$("import-file").value="";}
});
$("local-mode").addEventListener("click",()=>{
  cloudModeEpoch++;
  $("local-mode").setAttribute("aria-pressed","true");$("cloud-mode").setAttribute("aria-pressed","false");
  $("mode-info").textContent="当前版面使用本地素材。";
  $("cloud-controls").hidden=true;
});
$("cloud-mode").addEventListener("click",async ()=>{
  const epoch=++cloudModeEpoch;
  $("local-mode").setAttribute("aria-pressed","false");$("cloud-mode").setAttribute("aria-pressed","true");
  $("cloud-controls").hidden=false;
  cloudReady=false;
  $("cloud-generate").disabled=true;
  $("mode-info").textContent="正在读取本机接口状态…";
  try{
    const response=await fetch("/api/capabilities");
    if(!response.ok)throw new Error();
    const info=await response.json();
    if(epoch!==cloudModeEpoch)return;
    cloudReady=info.cloud.enabled===true;
    const status=cloudReady?"已启用，点击按钮才会出图。":
      info.cloud.status==="missing_key"?"缺少服务端专用图片密钥。":"服务端默认关闭。";
    $("mode-info").textContent=info.cloud.model+" · "+status;
    $("cloud-generate").disabled=!cloudReady||cloudGenerating;
  }catch{
    if(epoch===cloudModeEpoch)$("mode-info").textContent="本机接口不可用，可继续编辑已有插画。";
  }
});
function drawCloudPreview(result){
  return new Promise((resolve,reject)=>{
    if(!["image/png","image/jpeg"].includes(result.mime)||typeof result.base64!=="string"||
      result.base64.length>11200000||!Number.isInteger(result.width)||!Number.isInteger(result.height)||
      result.width<64||result.height<64||result.width>2048||result.height>2048){
      reject(new Error("云端图片格式或尺寸异常。"));return;
    }
    const image=new Image();
    image.onload=()=>{
      try{
        if(image.naturalWidth!==result.width||image.naturalHeight!==result.height){
          throw new Error("图片实际尺寸与响应不一致。");
        }
        const canvas=$("cloud-canvas"), labelHeight=Math.max(32,Math.round(result.width*.046));
        canvas.width=result.width;canvas.height=result.height+labelHeight;
        const context=canvas.getContext("2d");
        if(!context)throw new Error("浏览器预览画布不可用。");
        context.drawImage(image,0,0);
        context.fillStyle="#254c3c";context.fillRect(0,result.height,result.width,labelHeight);
        const label=Art.disclosure;
        context.font="600 "+Math.max(8,Math.round(result.width*.021))+"px PingFang SC, sans-serif";
        context.fillStyle="#fff";context.textAlign="right";context.textBaseline="middle";
        context.fillText(label,result.width-Math.max(4,result.width*.018),result.height+labelHeight/2,result.width-8);
        $("cloud-preview").hidden=false;resolve();
      }catch(error){
        reject(error);
      }
    };
    image.onerror=()=>reject(new Error("云端图片无法解码。"));
    image.src="data:"+result.mime+";base64,"+result.base64;
  });
}
$("cloud-generate").addEventListener("click",async ()=>{
  if(!cloudReady||cloudGenerating||$("cloud-mode").getAttribute("aria-pressed")!=="true")return;
  cloudGenerating=true;$("cloud-generate").disabled=true;
  $("cloud-preview").hidden=true;
  const canvas=$("cloud-canvas");canvas.width=0;canvas.height=0;
  $("cloud-status").textContent="正在请求一张虚构菜品底图…";
  try{
    const response=await fetch("/api/images/generate",{
      method:"POST",
      headers:{"Content-Type":"application/json","X-SAIG-Action":"generate-fictional-image"},
      body:JSON.stringify({preset:"fictional-noodle"})
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||"云端出图失败。");
    await drawCloudPreview(result);
    $("cloud-status").textContent="已获得云端底图 · "+result.width+" × "+result.height+" px";
  }catch(error){
    $("cloud-preview").hidden=true;
    $("cloud-status").textContent=error.message||"云端出图失败，可手动重试。";
  }finally{
    cloudGenerating=false;$("cloud-generate").disabled=!cloudReady;
  }
});
$("export-svg").addEventListener("click",()=>{download(svgBlob(selected,state),selected.id+".svg");notify("已准备 SVG 源文件");});
$("export-png").addEventListener("click",async ()=>{
  const asset=selected,project=clone(state);
  setBusy(true);notify("正在生成 PNG…");
  try{download(await pngBlob(asset,project),asset.id+".png");notify("PNG 已准备");}
  catch(error){notify(error.message||"PNG 导出失败");}
  finally{setBusy(false);}
});
async function preparePrint(asset,project) {
  const [w,h]=asset.mm;
  $("print-page-style").textContent="@page { size: "+w+"mm "+h+"mm; margin: 0; } #print-area { width:"+w+"mm; height:"+h+"mm; }";
  $("print-area").innerHTML=Art.render(asset,project,"print",true);
  const picture=$("print-area").querySelector("image");
  if(picture) await picture.decode();
  await document.fonts.ready;
}
$("print").addEventListener("click",async()=>{
  if(!selected.mm)return;
  setBusy(true);
  try{
    await preparePrint(selected,clone(state));
    window.print();
  } catch{notify("印刷页准备失败，请检查素材并重试");}
  finally{setBusy(false);}
});
$("copy-caption").addEventListener("click",async ()=>{
  const copy=captionFor(selected.index,state);
  try{await navigator.clipboard.writeText(copy);notify("已复制配文与标识");}
  catch{
    const text=$("caption");
    const original=text.value;
    text.value=copy;
    text.focus();text.select();
    const copied=document.execCommand("copy");
    text.value=original;
    if(copied)notify("已复制配文与标识");
    else download(new Blob([copy],{type:"text/plain;charset=utf-8"}),selected.id+".txt");
  }
});
$("package").addEventListener("click",async ()=>{
  const project=clone(state);
  const buttonText=$("package").lastChild;
  buttonText.nodeValue="正在打包…";
  setBusy(true);
  try{download(await makePackage(project),"门店物料.zip");notify("已准备 9 份物料与 6 条配文");}
  catch(error){notify(error.message||"物料包导出失败");}
  finally{buttonText.nodeValue="导出物料包";setBusy(false);}
});
async function startEditor(){
  $("startup-text").textContent="正在载入本地插画…";
  for(const id of ["export-svg","export-png","print","package","copy-caption","illustrated","open-posts"])$(id).disabled=true;
  try{
    for(let i=0;i<Art.mediaKeys.length;i+=4)
      await Promise.all(Art.mediaKeys.slice(i,i+4).map(loadPicture));
    picturesReady=true;
    $("illustrated").disabled=false;
  }catch{
    state.artwork="vector";
    notify("彩绘原图载入失败，已切换全矢量插画");
  }
  document.querySelector(".workbench").hidden=false;
  setupNavigation();
  syncInputs();
  select(selected);
  update(true);
  $("startup").hidden=true;
  document.querySelector(".workbench").inert=false;
  document.querySelector(".header-actions").inert=false;
}
startEditor().catch(()=>{
  $("startup-text").textContent="编辑器载入失败，请重试。";
  $("startup").hidden=false;
});
