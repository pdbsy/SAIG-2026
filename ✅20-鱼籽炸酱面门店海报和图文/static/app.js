"use strict";
const $ = id => document.getElementById(id);
const fields = ["shop", "dish", "spec", "price", "tagline"];
const labels = {shop:"店名", dish:"菜品", spec:"单位", price:"价格", tagline:"海报标题"};
const clone = obj => JSON.parse(JSON.stringify(obj));
const storageKey = "saig20-project-v2";
const hosted=document.documentElement.dataset.hosted==="true";
function readProject(data) {
  if(!data || typeof data!=="object" || Array.isArray(data) ||
     (Object.hasOwn(data,"projectVersion")&&data.projectVersion!==1)) throw new Error("项目格式或版本有误");
  const project=Object.fromEntries([...fields,"captions"].map(k=>[k,data[k]]));
  project.menuGroups=data.menuGroups??clone(Art.defaults.menuGroups);
  project.showPrice=data.showPrice??false;
  project.hidePrices=data.hidePrices??false;
  project.featured=data.featured??false;
  project.artwork=data.artwork??"illustrated";
  if(Object.keys(Art.validate(project)).length) throw new Error("请检查项目文字、价格和六条配文");
  return project;
}
let state=clone(Art.defaults);
if(!hosted)try {
  const old=localStorage.getItem(storageKey);
  if(old) state=readProject(JSON.parse(old));
} catch {}
let goodState = clone(state);
let selected = Art.assets[0];
let toastTimer;
let busy = false;
let picturesReady=false,localSaved=true;
let cloudReady = false;
let cloudGenerating = false;
let cloudModeEpoch = 0;
const sourcePixels=new Map();
const pendingPictures=new Map(),failedPictures=new Set();
// Navigation images never enter the full-size media or print readiness maps.
const thumbnails=new Map();
// The eight bundled originals are fixed for this edition. Browser fetch verifies
// each image before the PNG is accepted as printable, even if dimensions match.
const originalDigests={
  "bowl":"EPlQbaCKpI+wtTdhH5I9GmEARz3gnzqE9ebuKz5DGtc=",
  "lift":"XXSu08RSWQY/oYy7SlZgbr84G97iXcNPBH5wu6ZxXCY=",
  "social-1":"fT0KU8PFREgqizDDO5S7Su6PwPV1iC6oFAaDhSW6yLU=",
  "social-2":"dUWeso6MARPkduuPJnJgvqvfCEEsj3fx4af0y5D5pqg=",
  "social-3":"uQOwso7A5y0UI2Vp3yH28SVoNdZb+jvh0iUKfsecCzs=",
  "social-4":"HOx5ISv7Udtv31SIq9pe1Xv1baXacjjpfvkOLl/CC8w=",
  "social-5":"4wOaipKtIgivMvZxZ+nP2G63TnQus9Wi0HI/H/jRSyY=",
  "social-6":"v1piYSbY51MF9nNTkbzUVpt9JUr6OmJQI84qVme5XN0="
};
const previousEdits=[],nextEdits=[];
let lastGroup="",lastTime=0,saved=JSON.stringify(state),activeImport=0;

// Keep the last valid preview with invalid drafts. Text input is grouped by
// field and asset, while imports and resets are independent actions.
function snapshot(){
  return {draft:clone(state),preview:clone(goodState),asset:selected};
}
function remember(field=""){
  const now=performance.now();
  const group=field?selected.id+":"+field:"";
  if(!group||group!==lastGroup||now-lastTime>800){
    previousEdits.push(snapshot());
    if(previousEdits.length>50)previousEdits.shift();
  }
  lastGroup=group;lastTime=now;
  nextEdits.length=0;
  activeImport++;
  $("project-error").hidden=true;
}
function restoreEdit(from,to){
  if(!from.length||busy)return;
  activeImport++;lastGroup="";
  to.push(snapshot());
  const step=from.pop();
  state=step.draft;goodState=step.preview;
  $("project-error").hidden=true;
  select(step.asset);syncInputs();update(true);
}
$("undo").onclick=()=>restoreEdit(previousEdits,nextEdits);
$("redo").onclick=()=>restoreEdit(nextEdits,previousEdits);
document.addEventListener("keydown",event=>{
  if(event.defaultPrevented||event.isComposing||event.altKey||!(event.metaKey||event.ctrlKey)||
     event.target.closest("input,textarea,[contenteditable]")||document.querySelector("dialog[open]"))return;
  const key=event.key.toLowerCase();
  if(key!=="z"&&key!=="y")return;
  event.preventDefault();
  $(key==="y"||event.shiftKey?"redo":"undo").click();
});
$("save-project").onclick=()=>{
  if(Object.keys(Art.validate(state)).length)return;
  const data=JSON.stringify({...state,projectVersion:1,currentAsset:selected.id},null,2);
  download(new Blob([data],{type:"application/json"}),"门店设计项目.json");
  saved=JSON.stringify(state);
  update(false);notify("已请求下载项目 JSON，请确认文件已保存。");
};
$("open-project").onclick=()=>$("import-file").click();
if(hosted){
  document.querySelector(".mode-tag").textContent="商户工作台";
  $("more").hidden=true;
  $("project-hint").textContent="作品仅在当前页面编辑，不上传、不自动保存。离开前请下载项目 JSON，下次打开文件即可继续。";
  document.querySelectorAll("input,textarea").forEach(field=>field.autocomplete="off");
  window.addEventListener("beforeunload",event=>{
    if(JSON.stringify(state)!==saved){
      event.preventDefault();
      event.returnValue=true;
    }
  });
  // Never reopen another person's canvas from the browser back-forward cache.
  window.addEventListener("pagehide",()=>{
    document.body.hidden=true;
    state=clone(Art.defaults);goodState=clone(state);
    previousEdits.length=nextEdits.length=0;
    activeImport++;
    document.body.replaceChildren();
  });
  window.addEventListener("pageshow",event=>{if(event.persisted)location.reload();});
}

async function loadThumbnail(key){
  let url;
  try{
    const response=await fetch("/thumbs/"+key+".webp",{signal:AbortSignal.timeout(10000)});
    if(!response.ok)return;
    const blob=await response.blob();
    if(blob.type!=="image/webp"||blob.size>12500)return;
    const image=new Image();
    url=URL.createObjectURL(blob);
    image.src=url;
    await image.decode();
    if(image.naturalWidth!==120||image.naturalHeight!==120)return;
    thumbnails.set(key,url);
    if($("preview")){
      for(const asset of Art.assets){
        if(pictureKey(asset,goodState)===key)drawThumb(asset);
      }
    }
  }catch{
    // Keep the text navigation usable, without fetching an extra full-size artwork.
  }finally{
    if(url&&!thumbnails.has(key))URL.revokeObjectURL(url);
  }
}
async function loadPicture(key) {
  const urlPath="/"+key+".png";
  const response=await fetch(urlPath,{signal:AbortSignal.timeout(20000),integrity:"sha256-"+originalDigests[key]});
  if(!response.ok) throw new Error("无法读取彩绘插画");
  const blob=await response.blob();
  if(blob.type!=="image/png")throw new Error("原图格式不符");
  const url=URL.createObjectURL(blob);
  const image=new Image();
  image.src=url;
  try{
    await image.decode();
    if(image.naturalWidth!==1254||image.naturalHeight!==1254)throw new Error("原图尺寸不符");
    const uri=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(new Error("彩绘插画载入失败"));
      reader.readAsDataURL(blob);
    });
    Art.setMedia(key,uri,url);
    sourcePixels.set(key,image.naturalWidth);
  }catch(error){
    URL.revokeObjectURL(url);
    throw error;
  }
}
function pictureKey(asset,project){
  if(asset.kind==="social")return asset.id;
  if(project.artwork==="vector")return "";
  return asset.id==="poster-b"?"lift":"bowl";
}
function ensurePicture(key){
  if(!key||sourcePixels.has(key))return Promise.resolve();
  if(!pendingPictures.has(key)){
    failedPictures.delete(key);
    pendingPictures.set(key,loadPicture(key).catch(()=>{
      failedPictures.add(key);
      throw new Error("部分插画载入失败，请重新载入缺失插画。");
    }).finally(()=>{
      pendingPictures.delete(key);
      if($("preview"))update(false);
    }));
  }
  return pendingPictures.get(key);
}
async function ensurePictures(keys){
  const needed=[...new Set(keys.filter(key=>key&&!sourcePixels.has(key)))];
  for(let i=0;i<needed.length;i+=2){
    const group=await Promise.allSettled(needed.slice(i,i+2).map(ensurePicture));
    const failed=group.find(r=>r.status==="rejected");
    if(failed)throw failed.reason;
  }
}
$("retry").onclick=async()=>{
  setBusy(true);
  try{await ensurePictures([...failedPictures]);notify("缺失插画已恢复。");}
  catch(error){notify(error.message);}
  finally{setBusy(false);}
};
function sourceInfo() {
  $("retry").hidden=!failedPictures.size;
  $("retry").disabled=busy;
  $("source-info").textContent=failedPictures.size?"有 "+failedPictures.size+" 幅插画未能载入。印刷可改用矢量版。":
    "已载入 "+sourcePixels.size+" / 8 幅插画。切换物料或打包时按需读取。";
}
function priceSummary(d){
  if(d.hidePrices)return "九张物料均隐藏价格。";
  const sides=d.menuGroups[1].some(name=>name.endsWith("烧梅")&&Art.referencePrice(d,name));
  if(d.showPrice)return "招牌菜为演示价，仅供校样。"+(sides?"菜单烧梅为报道参考价。":"");
  return sides||(d.dish===Art.defaults.dish&&Art.referencePrice(d,d.dish))?
    "仅菜单标注 2023–2024 年报道参考价，现价待核。":"无匹配的报道参考价，物料不标价。";
}
function syncModes(){
  $("price-row").hidden=!state.showPrice;
  $("price").disabled=!state.showPrice;
  $("reference").setAttribute("aria-pressed",String(!state.showPrice&&!state.hidePrices));
  $("priced").setAttribute("aria-pressed",String(state.showPrice));
  $("no-prices").setAttribute("aria-pressed",String(state.hidePrices));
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
  lastGroup="";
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
// Captions are exported separately. Avoid rebuilding nine SVGs while typing a note.
function renderKey(asset,project){
  const {shop,dish,price,showPrice,tagline,artwork,spec,menuGroups,featured}=project;
  const values=[asset.id,shop];
  if(asset.kind!=="social"||asset.index===0||asset.index===5)values.push(dish);
  if(asset.kind!=="social"||asset.index===5)values.push(showPrice?price:null);
  if(asset.kind!=="social")values.push(artwork);
  if(asset.kind==="menu")values.push(spec,menuGroups,featured,project.hidePrices);
  if(asset.id==="poster-b")values.push(tagline);
  return JSON.stringify(values);
}
const renderKeys=new WeakMap();
function drawThumb(asset){
  const node=document.querySelector('[data-asset="'+asset.id+'"] .thumb');
  const thumbnail=thumbnails.get(pictureKey(asset,goodState))||"";
  drawIfChanged(node,asset,"thumb-"+asset.id,thumbnail);
}
function drawIfChanged(node,asset,prefix,thumbnail=""){
  const picture=pictureKey(asset,goodState);
  const placeholder=thumbnail||!picture||sourcePixels.has(picture)?"":failedPictures.has(picture)?"请重新载入插画":
    pendingPictures.has(picture)?"正在载入…":"按需载入";
  const key=renderKey(asset,goodState)+placeholder+thumbnail;
  if(renderKeys.get(node)===key)return;
  node.innerHTML=Art.render(asset,goodState,prefix,false,placeholder,thumbnail);
  renderKeys.set(node,key);
}
function printCheck(){
  const list=$("resolution"),lines=[];
  list.replaceChildren();
  for(const asset of Art.assets.filter(a=>a.mm)){
    const picture=document.querySelector('[data-asset="'+asset.id+'"] .thumb image');
    const pixels=sourcePixels.get(asset.id==="poster-b"?"lift":"bowl");
    const mm=picture&&Number(picture.getAttribute("width"))*asset.mm[0]/asset.w;
    const ppi=mm&&pixels?Math.round(pixels*25.4/mm):0;
    const detail=goodState.artwork==="vector"?"矢量插画":ppi?"约 "+ppi+" PPI":"等待素材";
    const name=document.createElement("dt"),value=document.createElement("dd");
    name.textContent=asset.name;value.textContent=detail;list.append(name,value);
    if(ppi&&ppi<150)lines.push(asset.name+" "+ppi+" PPI");
  }
  return lines;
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
  $("undo").disabled=!previousEdits.length||busy;
  $("redo").disabled=!nextEdits.length||busy;
  $("save-project").disabled=!valid||busy;
  $("open-project").disabled=$("reset").disabled=busy;
  if(valid) {
    if(!Art.canFeature(state))state.featured=false;
    goodState=clone(state);
    if(!hosted&&refreshThumbs)try{localStorage.setItem(storageKey,JSON.stringify(goodState));localSaved=true;}
    catch{localSaved=false;}
  }
  $("save-state").textContent=!valid?"等待修正":hosted?
    (JSON.stringify(state)===saved?"仅本页":"尚未下载"):(localSaved?"本机已保存":"仅本次有效");
  const available=Art.canFeature(goodState);
  $("featured").disabled=!available||!valid;
  $("featured").setAttribute("aria-pressed",String(goodState.featured));
  $("all-menu").setAttribute("aria-pressed",String(!goodState.featured));
  updatePriceList(goodState);
  const dishCount=1+goodState.menuGroups.flat().length;
  $("price-help").textContent=priceSummary(goodState);
  $("menu-help").textContent=goodState.hidePrices?"价格已隐藏，当前使用完整菜单。":
    !available?"三款版需保留原店名、鱼籽炸酱面（一碗）和两款原名烧梅。":
    (goodState.featured?"3 道招牌":dishCount+" 道早点")+
      (goodState.showPrice?" · 面价为演示价，烧梅为报道参考价":" · 报道参考价，现价待核");
  $("brand-shop").textContent=goodState.shop;
  const current=pictureKey(selected,goodState);
  picturesReady=!current||sourcePixels.has(current);
  if(!picturesReady&&!failedPictures.has(current)&&!pendingPictures.has(current)){
    ensurePicture(current).catch(error=>notify(error.message));
  }
  sourceInfo();
  drawIfChanged($("preview"),selected,"preview");
  for(const asset of Art.assets)drawThumb(asset);
  const ready=picturesReady;
  const low=printCheck();
  $("checklist").replaceChildren(
    checkline(ready?"本张素材已就绪，含 AI 生成标识":failedPictures.has(current)?"本张插画载入失败":"正在载入本张插画",ready?"pass":"warn"),
    checkline(valid?"文字与价格格式通过":"内容有误，已暂停导出",valid?"pass":"fail"),
    checkline(state.hidePrices?"价格已隐藏，请核实供应":state.showPrice?"已标明演示价，待门店核定":"现价和供应待门店核实","warn")
  );
  if(low.length)$("checklist").append(checkline(low.join("、")+"，印前请打样","warn"));
  for(const id of ["export-svg","export-png","print"]) $(id).disabled=!valid||!ready||busy;
  $("preview").disabled=$("zoom").disabled=!ready;
  for(const id of ["package","open-posts","download-posts","copy-caption"]) $(id).disabled=!valid||busy;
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
$("open-posts").addEventListener("click",async()=>{
  if(postAssets.some(asset=>!sourcePixels.has(asset.id))){
    setBusy(true);notify("正在准备六张图文…");
    try{await ensurePictures(postAssets.map(asset=>asset.id));}
    catch(error){notify(error.message);return;}
    finally{setBusy(false);}
    if(Object.keys(Art.validate(state)).length)return;
  }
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
    await ensurePictures(postAssets.map(asset=>asset.id));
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
  await ensurePictures(Art.assets.map(asset=>pictureKey(asset,project)));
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
  add("sources.txt",source+"\n九份物料均有 AI 生成及非实拍标识。\n"+priceSummary(project)+"\n\n样例资料来源\n"+Art.menuSources);
  add("整篇笔记.txt",fullNote(project)+"\n");
  add("READ-ME.txt","包含 9 个可编辑 SVG 源文件、1 张菜单 PNG、6 张图文 PNG 和配文、项目 JSON、来源说明。\n海报 SVG 尺寸为 420×594 mm，菜单为 210×297 mm。使用网页的 打印/PDF 导出单份 PDF。\n印前请印厂确认字体、出血、色彩与纸张设置。\n将 project.json 导入工作台可以复原编辑内容。\n");
  return zip(files);
}

function switchPrice(show,hide=false) {
  if(show===state.showPrice&&hide===state.hidePrices)return;
  remember();
  if(!show && Art.validate(state).price) state.price=goodState.price;
  state.showPrice=show;
  state.hidePrices=hide;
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
  if(state.featured===(id==="featured"))return;
  remember();
  state.featured=id==="featured";
  update(true);
});
Art.menuSections.forEach((section,i)=>{
  const id="menu"+i;
  labels[id]=section;
  $(id).addEventListener("input",()=>{
    remember(id);
    state.menuGroups[i]=$(id).value.split("\n").map(item=>item.trim()).filter(Boolean);
    update(true);
  });
});
$("reference").addEventListener("click",()=>switchPrice(false));
$("priced").addEventListener("click",()=>switchPrice(true));
$("no-prices").addEventListener("click",()=>switchPrice(false,true));
for (const id of ["illustrated","vector"]) $(id).addEventListener("click",()=>{
  if(id===state.artwork)return;
  remember();
  state.artwork=id;
  syncModes();
  update(true);
});
for(const field of fields) $(field).addEventListener("input",()=>{
  remember(field);
  state[field]=$(field).value;
  update(true);
});
$("caption").addEventListener("input",()=>{
  if(selected.kind==="social"){
    remember("caption");
    state.captions[selected.index]=$("caption").value;
    update(true);
  }
});
$("reset").addEventListener("click",()=>{
  remember();
  state=clone(Art.defaults);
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
  const epoch=++activeImport;
  $("import-file").value="";
  try{
    if(file.size>32000)throw new Error("项目文件过大");
    const data=JSON.parse(await file.text());
    const project=readProject(data);
    const target=Object.hasOwn(data,"currentAsset")?Art.assets.find(a=>a.id===data.currentAsset):selected;
    if(!target)throw new Error("无效的物料编号");
    if(epoch!==activeImport)return;
    remember();
    state=project;
    select(target);syncInputs();update(true);notify("项目已载入，可撤销。");
  }catch{
    if(epoch!==activeImport)return;
    $("project-error").textContent="无法打开，原稿已保留。请检查项目版本、文字与价格，JSON 文件不得超过 32 KB。";
    $("project-error").hidden=false;
    notify("打开项目失败，原稿已保留。");
  }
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
  document.querySelector(".workbench").hidden=false;
  setupNavigation();
  syncInputs();
  select(selected);
  for(const key of Art.mediaKeys)loadThumbnail(key);
  update(true);
  $("startup").hidden=true;
  document.querySelector(".workbench").inert=false;
  document.querySelector(".header-actions").inert=false;
}
startEditor().catch(()=>{
  $("startup-text").textContent="编辑器载入失败，请重试。";
  $("startup").hidden=false;
});
