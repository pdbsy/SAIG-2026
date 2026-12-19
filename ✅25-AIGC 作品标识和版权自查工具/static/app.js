"use strict";
const $ = id => document.getElementById(id);
const statuses = {yes:"有标识", no:"未检出", review:"待复核", pending:"检测中", error:"失败"};
const html = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const badge = status => '<span class="badge '+status+'">'+statuses[status]+'</span>';
const verdict = (item,kind) => item.result?.[kind]?.status || (item.error?"error":"pending");
const registered = item => item.sources.every(s=>s.source.trim() && s.author.trim() && s.license.trim());
const needsReview = item => Boolean(item.error || verdict(item,"implicit")==="review" ||
  item.review==="review" || (!item.review && verdict(item,"explicit")==="review"));
const blankSource = () => ({source:"", author:"", license:""});
const mobile = matchMedia("(max-width: 890px)");
let items=[], selected=null, generation=0, visible=[], running=false;
let config={}, noticeTimer, lastScroll=0, magnification=1;
let activeBatch = new AbortController();

function tell(message, error=false){
  const notice=$("notification");
  clearTimeout(noticeTimer);
  notice.hidden=false;
  notice.textContent=message;
  notice.classList.toggle("error",error);
  noticeTimer=setTimeout(()=>notice.hidden=true,error?6500:3200);
}

function risk(item){
  const risks=[];
  if(item.error) risks.push(item.retryable?"处理失败，请重试本件。":"文件检查失败，请核对格式和完整性。");
  else if(!item.result) risks.push("检测尚未完成。");
  else {
    const exp=item.review || verdict(item,"explicit");
    const imp=verdict(item,"implicit");
    if(exp==="review") risks.push("画面文字仍待人工核实。");
    if(imp==="review") risks.push("文件声明有疑问，保留原件并核对来源。");
    if(exp==="no") risks.push("未见明确画面标识，请结合创作情况核对。");
    if(imp==="no") risks.push(item.patch?"原件未检出隐式标识，补标声明在新副本中。":"原件未检出隐式标识，请核对是否需要补写。");
    if(item.review && item.review!==verdict(item,"explicit")) risks.push("人工复核和自动判定不同，请在备注中说明依据。");
  }
  if(!registered(item)) risks.push("请为每份素材补齐来源、作者、授权依据。");
  else if(!item.sample) risks.push("请核对所填授权依据的有效期、用途和范围。");
  if(item.copyCheck&&!item.copyCheck.matches)risks.push("最近一次文件核对未通过，请检查下载的补标副本。");
  return risks;
}

function updateExport(){
  const busy=running||!items.length||items.some(x=>x.patching||x.rereading||x.verifying||x.clouding);
  $("print-batch").disabled=$("csv").disabled=$("source-csv").disabled=busy;
}
function renderList(){
  const focusedRow=document.activeElement.closest("#rows tr")?.dataset.id;
  const done=items.filter(x=>x.result||x.error);
  $("workspace").hidden=!items.length;
  $("welcome").hidden=!!items.length;
  $("stat-total").textContent=items.length;
  $("stat-progress").textContent="已处理 "+done.length+" / "+items.length;
  $("progress").hidden=done.length===items.length;
  $("progress").firstElementChild.style.width=(100*done.length/(items.length||1))+"%";
  const countFor=kind=>done.some(x=>x.result)?done.filter(x=>verdict(x,kind)==="yes").length:"—";
  $("stat-exp").textContent=countFor("explicit");
  $("stat-imp").textContent=countFor("implicit");
  $("stat-risk").textContent=done.length?done.filter(needsReview).length:"—";
  updateExport();
  const filter=$("filter").value;
  visible=items.filter(x=>filter==="all" || (filter==="risk"&&risk(x).length)
    || (filter==="review"&&needsReview(x)) || (filter==="missing"&&verdict(x,"implicit")==="no")
    || (filter==="complete"&&verdict(x,"explicit")==="yes"&&verdict(x,"implicit")==="yes")
    || (filter==="patched"&&x.patch));
  const rows=visible.map(x=>{
    const state=registered(x)?"已登记":"待补充";
    const extra=x.patch?" · 已补标":x.review?" · 已复核":"";
    const label=x.trial?"AI 生成试用图":x.sample?"样例 "+x.sample.id:"本机导入";
    return '<tr tabindex="0" role="button" aria-pressed="'+(x===selected)+'" data-id="'+x.id+'" class="'+(x===selected?"selected":"")+'" aria-label="查看 '+html(x.name)+'">'+
      '<td><div class="work-title">'+(x.result?'<img class="thumb" src="'+x.url+'" alt="">':'<i class="thumb"></i>')+
      '<div><strong>'+html(x.name)+'</strong><small>'+label+extra+'</small></div></div></td>'+
      '<td>'+badge(verdict(x,"explicit"))+'</td><td>'+badge(verdict(x,"implicit"))+'</td>'+
      '<td class="'+(registered(x)?"ok":"warn")+'">'+state+'</td></tr>';
  });
  $("rows").innerHTML=rows.join("");
  if(focusedRow){
    const replacement=$("rows").querySelector('[data-id="'+focusedRow+'"]');
    (replacement||$("filter")).focus({preventScroll:true});
  }
  $("empty-list").hidden=!!visible.length;
  if(visible.length)$("inspector").hidden=false;
  const fixtures=done.filter(x=>x.sample&&visible.includes(x));
  const exp=fixtures.filter(x=>verdict(x,"explicit")===x.sample.expected_explicit).length;
  const imp=fixtures.filter(x=>verdict(x,"implicit")===x.sample.expected_implicit).length;
  $("truth-summary").textContent=fixtures.length?
    "与样例预期一致（含待复核） · 显式 "+exp+"/"+fixtures.length+" · 隐式 "+imp+"/"+fixtures.length:
    "当前显示 "+visible.length+" 件 · 表中为原件自动判定";
}

// Each suggestion keeps the file-level findings separate from a human decision.
function conclusion(item){
  if(item.error)return ["检查失败",item.error,item.retryable?"重试本件":"重新导入",item.retryable?"retry":"upload"];
  if(!item.result)return ["正在检查","正在读取画面文字和文件字段。"];
  const exp=item.review||verdict(item,"explicit"),imp=verdict(item,"implicit");
  if(exp==="review")return ["画面文字待复核","放大原图后，在下方记录你的判断。","放大核对","preview"];
  if(imp==="review")return ["文件声明待复核","现有字段需要核实，已锁定补写。","查看字段","evidence"];
  if(exp==="no")return ["未见明确的画面标识","请核对创作记录。补写文件声明不会改变画面。","放大核对","preview"];
  if(item.patch)return ["副本已补标","新副本已回读，清单仍显示原件的判定。","查看副本","mark"];
  if(imp==="no")return ["原件未检出隐式标识","确认有权处理且确为 AI 生成后，可给副本补标。","查看补标","mark"];
  const title=item.review?"已记录画面复核意见":"显式与隐式标识均已检出";
  if(!registered(item))return [title,"请补齐来源、作者和授权依据。","补充来源","register"];
  return [title,"素材信息已填齐，请另行核实授权范围。","核对来源","register"];
}
function renderFinding(item){
  const [title,note,action,target]=conclusion(item);
  const complete=registered(item);
  $("finding-title").textContent=title;
  $("finding-note").textContent=note;
  $("finding-action").hidden=!action;
  $("finding-action").disabled=running&&["retry","upload"].includes(target);
  $("finding-action").textContent=action||"";
  $("finding-action").dataset.target=target||"";
  const missing=[["source","来源"],["author","作者"],["license","授权依据"]]
    .filter(([key])=>item.sources.some(s=>!s[key].trim())).map(([,label])=>label);
  $("source-basis").textContent=complete?item.sources.length+" 份素材，已填写来源、作者和授权依据":"缺少"+missing.join("、");
  $("source-result").textContent=complete?"已登记":"待补充";
}
function updateSourceState(){
  renderFinding(selected);
  $("source-state").textContent=selected.sources.length+" 份素材 · "+(registered(selected)?"已登记":"待补充");
  $("risk-list").innerHTML=risk(selected).map(x=>"<li>"+html(x)+"</li>").join("")||'<li class="ok">来源已填齐，请留存授权凭证。</li>';
  const remaining=visible.filter(x=>x!==selected&&x.result&&!registered(x)).length;
  $("next-source").hidden=!remaining;
  $("next-source").textContent="下一件待登记（"+remaining+"）";
  const previous=sourceTemplate();
  $("reuse").hidden=!previous;
  $("reuse-hint").textContent=previous?"仅在来源、作者和许可与《"+previous.name+"》相同时沿用。备注与补标授权不会复制。":"";
}
function sourceTemplate(){
  if(!selected.result||selected.trial||selected.sample||selected.sources.length!==1||
     Object.values(selected.sources[0]).some(Boolean))return;
  const last=items.find(x=>x.id===selected.previousSourceId);
  if(last?.result&&!last.trial&&!last.sample&&last.sources.length===1&&registered(last))return last;
}
function renderSources(){
  $("fields").innerHTML=selected.sources.map((s,i)=>{
    const inputs=[["source","素材来源","原始链接或素材说明"],["author","作者 / 提供者","姓名或团队"],["license","授权依据","授权文件、许可或自有说明"]];
    return '<div class="source-card"><div class="row"><b>素材 '+(i+1)+'</b>'+
      (i?'<button class="plain" data-remove="'+i+'">移除此条登记</button>':'')+'</div>'+
      inputs.map(([key,title,placeholder])=>'<label>'+title+'<input id="'+key+(i||"")+'" data-index="'+i+'" data-key="'+key+
        '" maxlength="350" value="'+html(s[key])+'" placeholder="'+placeholder+'"></label>').join("")+'</div>';
  }).join("");
  $("note").value=selected.note;
  updateSourceState();
}
function fieldText(fields){
  return fields.map(x=>x.key+"  ·  "+x.value).join("\n")||"未读到支持的文字字段。";
}
function renderPatch(item){
  const r=item.result, allowed=r?.implicit.status==="no"&&!item.patch;
  const format=r?.format;
  $("original-status").innerHTML=badge(verdict(item,"implicit"));
  $("mark-hint").textContent=item.error||(!r?"正在检查原件。":
    r.implicit.status==="yes"?"已有生成声明，保留原件。":
    r.implicit.status==="review"?"元数据有疑问，已锁定补写。请先核对原始文件。":
    "原件未检出支持的生成声明。仅向新副本追加字段。");
  $("write-form").hidden=!allowed;
  $("declaration").textContent=(format==="JPEG"?"JPEG · XMP":"PNG · iTXt")+" · 按演示约定写入生成声明、提供方和作品编号，保留画面及已有字段。补写不代表平台已认可或合规认证。";
  $("confirm-text").textContent=item.sample?"我确认使用自制样例做补标测试。":"我拥有补标权，并确认该作品由 AI 生成。";
  $("confirm").checked=Boolean(item.confirm);
  $("patch").disabled=!allowed||!item.confirm||Boolean(item.patching);
  $("patch").textContent=item.patching?"正在验证副本…":"补标并回读";
  $("patch-detail").hidden=!item.patch;
  $("before-fields").textContent=r?fieldText(r.implicit.fields):"等待解析";
  $("fingerprints").textContent=r?"原件 SHA-256\n"+r.sha256:"";
  if(!item.patch)return;
  const copy=item.patch;
  const fields=copy.implicit.fields.filter(f=>f.key.includes("AIGC"));
  $("patch-result").textContent="新副本已回读 · "+statuses[copy.implicit.status];
  $("integrity").textContent="新增 1 个声明字段，原件的全部字节均已保留。";
  $("new-fields").textContent=fields.map(f=>{
    const data=JSON.parse(f.value);
    return f.key+"   Label = "+data.Label+"\n提供方  "+data.ContentProducer+"\n作品编号  "+data.ProduceID+"\n"+data.ReservedCode1;
  }).join("\n");
  $("fingerprints").textContent+="\n副本 SHA-256\n"+copy.sha256;
  $("download").querySelector("span").textContent="下载补标 "+format;
  $("reread").disabled=Boolean(item.rereading);
  $("verify-copy").disabled=Boolean(item.verifying);
  $("reread-result").textContent=item.rereading?"正在重新解析副本…":item.readback?
    "再次回读 "+statuses[item.readback.implicit.status]+" · 文件指纹、声明字段与首次回读一致。":
    "再次回读检查本页副本。下载后可另选文件核对，不加入原件清单。";
  $("copy-result").textContent=item.verifying?"正在核对文件…":item.copyCheck?.message||"";
}
function cloudReference(item){
  // A local import can only select the immutable server trial if byte-identical.
  // Never send the imported blob, its name, its hash or its metadata.
  if(config.trial_hash && item?.result?.sha256===config.trial_hash)return "ferry";
  return item?.sample?.id||"";
}
function updateCloud(){
  const item=selected;
  if(!item)return;
  const ref=cloudReference(item);
  $("optional").hidden=config.hosted||(!config.samples.length&&!config.trial_hash);
  const liveAllowed=config.cloud_live && config.cloud_samples.includes(ref);
  const model=config.cloud_model||"qwen4-max";
  $("cloud-mode").value="live";
  $("cloud-mode").hidden=true;
  $("cloud-title").textContent="可选云端读标 · "+model;
  $("cloud").disabled=!liveAllowed||Boolean(item.clouding)||!config.ocr_ready;
  $("cloud").textContent=item.clouding?"正在读取…":"调用一次视觉复核";
  $("cloud-message").textContent=!ref?"个人导入的作品不发送云端。":liveAllowed?
    "仅发送服务端内置公开样例的画面，调用将消耗额度。":"未启用。请使用 launcher.py --cloud 启动，仅支持公开样例。";
  $("cloud-result").textContent=item.clouding?"读标中，请稍候…":item.cloudResult||"";
}
function renderDetail(fill=false){
  const item=selected;
  if(!item)return;
  const r=item.result;
  const index=visible.indexOf(item);
  $("detail-name").textContent=item.name;
  $("detail-kind").textContent=(item.trial?"AI 生成试用图":item.sample?"自制样例 "+item.sample.id:"本机导入")+(r?" · "+r.format+" · "+r.width+" × "+r.height:"");
  $("position").textContent=index<0?"已筛出":(index+1)+" / "+visible.length;
  $("previous").disabled=index<=0;
  $("next").disabled=index<0||index>=visible.length-1;
  $("preview").hidden=$("zoom").hidden=!r;
  const stage=document.querySelector(".stage");
  stage.querySelector("p")?.remove();
  if(!r){
    $("preview-image").removeAttribute("src");
    document.querySelector(".mini").removeAttribute("src");
    const hint=document.createElement("p");
    hint.textContent=item.error||"正在识别图片…";
    stage.append(hint);
  }else{
    $("preview-image").src=item.url;
    document.querySelector(".mini").src=item.url;
  }
  document.querySelector(".mini").hidden=!r;
  $("boxes").innerHTML=(r?.explicit?.matches||[]).filter(x=>x.box).map(({box:[x,y,w,h]})=>
    '<span class="box" style="left:'+x*100+'%;top:'+y*100+'%;width:'+w*100+'%;height:'+h*100+'%"></span>').join("");
  $("exp-result").innerHTML=badge(verdict(item,"explicit"));
  $("imp-result").innerHTML=badge(verdict(item,"implicit"));
  $("exp-basis").textContent=r?.explicit.basis||item.error||"等待读取";
  $("imp-basis").textContent=r?.implicit.basis||item.error||"等待解析";
  $("ocr-lines").textContent=r?(r.explicit.lines.map(line=>(line.method||"OCR")+"  "+line.text+"  · "+Math.round(line.confidence*100)+"%").join("\n")||"没有可用文字"):"等待检测";
  $("metadata").textContent=r?fieldText(r.implicit.fields):"等待检测";
  $("hash").textContent=r?"SHA-256  "+r.sha256:"";
  $("sample-truth").textContent=item.sample?"自制样例预期 · 显式"+statuses[item.sample.expected_explicit]+"，隐式"+statuses[item.sample.expected_implicit]+"。仅用于检验结果。":"";
  $("review-status").value=item.review;
  $("review-status").disabled=!r;
  $("review-help").textContent=item.review?"已记录复核意见，自动判定保留。可在素材来源中填写复核备注。":"复核意见随 CSV 单列导出，原件自动判定始终保留。";
  if(fill){
    $("cloud-mode").value="live";
    renderSources();
  }
  if(fill || item.lastResult!==r){
    const canRequest=!!(r && config.cloud_live && config.cloud_samples.includes(cloudReference(item)));
    $("optional").open=canRequest;
    // Put a live model next to the evidence. Keep local evidence independent of cloud review.
    $("inspect-panel").insertBefore($("optional"),canRequest?document.querySelector(".row.review"):null);
    item.lastResult=r;
  }
  updateSourceState();
  renderPatch(item);
  updateCloud();
}
function tab(name){
  document.querySelectorAll("[data-tab]").forEach(button=>{
    const on=button.dataset.tab===name;
    button.setAttribute("aria-pressed",String(on));
    $(button.dataset.tab+"-panel").hidden=!on;
  });
}
function select(item,open=false){
  selected=item;
  renderList();renderDetail(true);
  if(!item)return;
  tab("inspect");
  if(open&&mobile.matches){
    if(!document.body.classList.contains("show-detail"))lastScroll=scrollY;
    document.body.classList.add("show-detail");
    scrollTo(0,0);
  }else if(open){
    const list=document.querySelector(".table-scroll");
    const row=list.querySelector(".selected");
    if(row){
      const box=row.getBoundingClientRect(),area=list.getBoundingClientRect();
      const offset=list.querySelector("thead").offsetHeight;
      if(box.top<area.top+offset)list.scrollTop+=box.top-area.top-offset;
      else if(box.bottom>area.bottom)list.scrollTop+=box.bottom-area.bottom;
    }
    if($("inspector").getBoundingClientRect().top<0)$("inspector").scrollIntoView();
  }
}
function refresh(){renderList();renderDetail();}
function setRunning(flag){
  running=flag;
  for(const id of ["sample-load","start-upload","upload-btn","trial-load"])$(id).disabled=flag||!config.ocr_ready;
  $("filter").disabled=flag;
}
async function api(path,blob,signal){
  const controller=new AbortController();
  const abort=()=>controller.abort();
  signal?.addEventListener("abort",abort,{once:true});
  const timer=setTimeout(abort,65000);
  try{
    if(signal?.aborted)abort();
    const response=await fetch(path,{method:"POST",body:blob,signal:controller.signal,redirect:"error"});
    if([401,403].includes(response.status)&&config.hosted)throw Error("访问受限，请核对登录状态并先导出已有登记。");
    if(response.status===413)throw Error("文件超过服务上限，请改用较小的图片。");
    const data=await response.json();
    if(!response.ok)throw Object.assign(Error(data.error||"请求失败"),{retryable:response.status>=500});
    return data;
  }catch(error){
    if(error.name==="AbortError"||error instanceof TypeError||error instanceof SyntaxError){
      const message=path.startsWith("/api/cloud-read")?"云端响应中断，可能已扣费，请核对调用记录。":"处理服务未响应，请检查连接或登录状态后重试。";
      throw Object.assign(Error(message),{retryable:true});
    }
    throw error;
  }finally{
    clearTimeout(timer);signal?.removeEventListener("abort",abort);
  }
}
async function inspectItem(item){
  item.error="";item.retryable=false;
  try{
    const result=await api("/api/inspect",item.blob,activeBatch.signal);
    if(!["yes","no","review"].includes(result?.explicit?.status)||
       !["yes","no","review"].includes(result?.implicit?.status)||
       !Array.isArray(result.explicit.lines)||!Array.isArray(result.explicit.matches)||
       !Array.isArray(result.implicit.fields)||!/^[a-f0-9]{64}$/.test(result.sha256))
      throw Object.assign(Error("识别结果不完整，请重试本件。"),{retryable:true});
    item.result=result;
  }catch(error){item.error=error.message;item.retryable=Boolean(error.retryable);}
}
function entry(name,blob,sample){
  const source=sample?{source:sample.source,author:sample.author,license:sample.license}:blankSource();
  return {id:crypto.randomUUID(),name,blob,url:URL.createObjectURL(blob),sample,
    sources:[source],review:"",note:sample?"自制构造测试":""};
}
async function batch(newItems,token){
  if(generation!==token)return;
  $("filter").value="all";
  const wasEmpty=!items.length;
  items.push(...newItems);
  select(newItems[0]);
  if(wasEmpty)$("work-title").focus({preventScroll:true});
  let index=0;
  async function worker(){
    while(generation===token&&index<newItems.length){
      const item=newItems[index++];
      await inspectItem(item);
      if(generation===token)refresh();
    }
  }
  await Promise.all([worker(),worker(),worker()]);
  if(generation!==token)return;
  setRunning(false);refresh();
  const failed=newItems.filter(i=>i.error);
  if(failed.length)tell(failed.length+" 张检查失败。"+failed[0].error,true);
}
async function loadSamples(){
  if(running||!config.ocr_ready||!config.samples.length)return;
  setRunning(true);
  const token=generation;
  try{
    const samples=await Promise.all(config.samples.map(async sample=>{
      const res=await fetch("/samples/"+sample.id+".png",{signal:activeBatch.signal});
      if(!res.ok)throw Error("样例读取失败，请刷新后重试");
      return [sample.title+".png",await res.blob(),sample];
    }));
    if(token===generation)await batch(samples.map(args=>entry(...args)),token);
  }catch(error){if(token===generation){setRunning(false);tell(error.message,true);}}
}
async function loadTrial(){
  if(running||!config.ocr_ready||!config.trial_hash)return;
  setRunning(true);
  const token=generation;
  try{
    const response=await fetch("/trial.png",{signal:activeBatch.signal});
    if(!response.ok)throw Error("轮渡试用图不可用，未调用云端");
    const trial=entry("江上轮渡.png",await response.blob(),null);
    trial.trial=true;
    trial.sources[0].source="本项目试用图《江上轮渡》";
    trial.sources[0].author="ChatGPT 图像生成";
    trial.note="AI 生成试用图，单独演示，不计入验收成绩。";
    await batch([trial],token);
    if(token===generation&&selected===trial&&mobile.matches)select(trial,true);
  }catch(error){if(token===generation){setRunning(false);tell(error.message,true);}}
}
function allowTransfer(count){
  return !config.hosted||window.confirm("将 "+count+" 个文件（含图片和元数据）上传至本商户的识别服务。\n请确认有权上传，且不含个人隐私、受限考题或其他受限数据。");
}
async function loadFiles(files){
  if(running||!config.ocr_ready)return;
  const accepted=[],errors=[];
  for(const file of files){
    if(!file.size||file.size>16*1024*1024)errors.push(file.name+" 为空或超过 16 MB");
    else if(!/\.(png|jpe?g)$/i.test(file.name))errors.push(file.name+" 格式不支持，请选 PNG 或 JPEG");
    else if(!config.jpeg&&/\.jpe?g$/i.test(file.name))errors.push(file.name+" 缺少 JPEG 组件，请使用 PNG");
    else accepted.push(file);
  }
  if(!accepted.length){if(errors.length)tell(errors.join("；"),true);return;}
  if(!allowTransfer(accepted.length))return;
  setRunning(true);const token=generation;
  await batch(accepted.map(file=>entry(file.name,file,null)),token);
  if(errors.length&&token===generation)tell(errors.join("；"),true);
}
function reset(){
  generation++;
  activeBatch.abort();
  activeBatch=new AbortController();
  items.forEach(x=>URL.revokeObjectURL(x.url));
  items=[];selected=null;setRunning(false);
  $("filter").value="all";$("cloud-mode").value="live";
  document.body.classList.remove("show-detail");
  document.querySelectorAll("details").forEach(d=>d.open=false);
  $("notification").hidden=true;
  for(const id of ["view-image","preview-image"])$(id).removeAttribute("src");
  document.querySelector(".mini").removeAttribute("src");
  $("fields").replaceChildren();
  $("report").replaceChildren();
  $("copy-file").value="";
  $("note").value="";
  $("confirm").checked=false;
  $("review-status").value="";
  for(const id of ["detail-name","detail-kind","ocr-lines","metadata","hash","sample-truth","new-fields",
                   "before-fields","fingerprints","risk-list","cloud-result","exp-basis","imp-basis","view-title",
                   "reuse-hint","copy-result","reread-result"])$(id).replaceChildren();
  renderList();scrollTo(0,0);
  $("start-upload").focus({preventScroll:true});
}
function download(blob,name){
  const url=URL.createObjectURL(blob),a=document.createElement("a");
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
}
async function mark(){
  const item=selected,token=generation;
  if(!item?.confirm||item.patching||item.patch)return;
  item.patching=true;renderPatch(item);updateExport();
  try{
    const result=await api("/api/mark?confirmed=yes&demo="+(item.sample?"yes":"no"),item.blob,activeBatch.signal);
    if(!result.preserved||result.original_sha256!==item.result.sha256||result.implicit.status!=="yes")throw Error("原件或声明核验失败");
    const bytes=Uint8Array.from(atob(result.png),c=>c.charCodeAt(0));
    item.patchBlob=new Blob([bytes],{type:item.result.format==="PNG"?"image/png":"image/jpeg"});
    delete result.png;
    item.patch=result;
  }catch(error){if(token===generation)tell(error.message,true);}
  finally{item.patching=false;if(token===generation)refresh();}
}
function matchesCopy(read,patch){
  return read.sha256===patch.sha256&&JSON.stringify(read.implicit)===JSON.stringify(patch.implicit);
}
async function reread(){
  const item=selected,token=generation;
  if(!item?.patchBlob||item.rereading)return;
  item.rereading=true;item.readback=null;renderPatch(item);updateExport();
  try{
    const read=await api("/api/readback",item.patchBlob,activeBatch.signal);
    if(!matchesCopy(read,item.patch))throw Error("再次回读结果不一致，请核对文件");
    item.readback=read;
  }catch(error){if(token===generation)tell(error.message,true);}
  finally{item.rereading=false;if(token===generation)refresh();}
}
async function verifyCopy(file){
  const item=selected, token=generation;
  if(!file||!item?.patch||item.verifying||!allowTransfer(1))return;
  item.verifying=true;item.copyCheck=null;renderPatch(item);updateExport();
  try{
    if(!file.size||file.size>16*1024*1024)throw Error("文件为空或超过 16 MB");
    const read=await api("/api/readback",file,activeBatch.signal);
    const message=matchesCopy(read,item.patch)?"文件指纹和声明字段均与本件副本一致。":
      read.sha256===item.result.sha256?"选中的是原件，请选择下载的补标副本。":
      "与本件副本不一致。所选文件隐式标识为「"+statuses[read.implicit.status]+"」，请核对文件。";
    item.copyCheck={message:file.name+" · "+message,sha256:read.sha256,matches:matchesCopy(read,item.patch)};
  }catch(error){
    item.copyCheck={message:file.name+" · 核对失败，"+error.message};
  }finally{
    item.verifying=false;
    if(token===generation)refresh();
  }
}
function csvCell(input){
  let value=String(input??"");
  if(/^[\s\u0000-\u001f\u200b-\u200f]*[=+\-@\t\r\n]/.test(value.normalize("NFKC")))value="'"+value;
  return '"'+value.replaceAll('"','""')+'"';
}
function exportCSV(){
  const rows=[["作品编号","作品名","素材序号","素材来源","作者或提供者","授权依据","复核备注","显式自动判定","隐式自动判定","显式人工复核","副本声明","原件 SHA-256","副本 SHA-256","风险提醒","数据类型","处理异常","云端视觉模型","云端显式判定","云端原文","云端位置"]];
  rows[0].push("最近下载文件核对","所选文件 SHA-256","显式依据","隐式依据");
  for(const x of items){
    x.sources.forEach((s,i)=>rows.push([x.sample?.id||x.id,x.name,i+1,s.source,s.author,s.license,x.note,
      statuses[verdict(x,"explicit")],statuses[verdict(x,"implicit")],statuses[x.review]||"未复核",
      x.patch?"已回读有标识":"未补写",x.result?.sha256,x.patch?.sha256,risk(x).join(" "),
      x.trial?"AI 生成试用图":x.sample?"自制构造样例":"本机导入",x.error,x.cloudEvidence?.model,
      statuses[x.cloudEvidence?.status]||"未调用",x.cloudEvidence?.text,x.cloudEvidence?.location,
      x.copyCheck?.message||"未核对",x.copyCheck?.sha256,x.result?.explicit.basis,x.result?.implicit.basis]));
  }
  download(new Blob(["\uFEFF"+rows.map(row=>row.map(csvCell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}),"印迹-作品来源登记.csv");
  tell("已导出 "+items.length+" 件作品，共 "+(rows.length-1)+" 条素材记录。");
}

// Build a text-only report at print time. No hidden previews, OCR dumps or image bytes.
function printReport(){
  const report=$("report");
  report.replaceChildren();
  if(!items.length)return;
  function line(parent,tag,text){
    const node=document.createElement(tag);
    node.textContent=text;
    parent.append(node);
    return node;
  }
  line(report,"h1","印迹 · 作品标识自查报告");
  if($("print-batch").disabled){
    line(report,"p","正在处理本批作品，请等待任务完成后再打印。");
    return;
  }
  line(report,"p",new Date().toLocaleString("zh-CN")+"　全部 "+items.length+" 件　待人工复核 "+
    items.filter(needsReview).length+" 件　来源待补充 "+items.filter(x=>!registered(x)).length+" 件");
  line(report,"p","自动判定只针对原件。未检出不能证明创作方式，补标和来源登记不能证明授权或合规。");
  items.forEach((x,index)=>{
    const item=line(report,"article","");
    line(item,"h2",(index+1)+"　"+x.name+"　·　"+(x.sample?"自制构造样例":x.trial?"AI 生成试用图":"本机导入"));
    line(item,"p","原件显式 "+statuses[verdict(x,"explicit")]+"　隐式 "+statuses[verdict(x,"implicit")]+
      "　人工复核显式 "+(statuses[x.review]||"未复核")+"　"+(x.patch?"副本已补标并回读":"未补写"));
    if(x.error)line(item,"p","检查失败　"+x.error);
    if(x.result)line(item,"p","原件 SHA-256　"+x.result.sha256);
    if(x.patch){
      line(item,"p","副本 SHA-256　"+x.patch.sha256);
      line(item,"p","下载文件　"+(x.copyCheck?.message||"未核对"));
    }
    x.sources.forEach((s,i)=>line(item,"p","素材 "+(i+1)+"　来源 "+(s.source.trim()||"待补充")+
      "　作者 "+(s.author.trim()||"待补充")+"　授权依据 "+(s.license.trim()||"待补充")));
    if(x.note)line(item,"p","复核备注　"+x.note);
  });
}
window.addEventListener("beforeprint",printReport);
window.addEventListener("afterprint",()=>$("report").replaceChildren());
$("print-batch").onclick=()=>window.print();

document.querySelectorAll("[data-tab]").forEach(button=>button.onclick=()=>tab(button.dataset.tab));
function chooseRow(event){
  const row=event.target.closest("tr[data-id]");
  if(row){
    select(items.find(x=>x.id===row.dataset.id),true);
    if(mobile.matches||event.type==="keydown")$("detail-name").focus({preventScroll:true});
  }
}
$("rows").onclick=chooseRow;
$("rows").onkeydown=event=>{if(["Enter"," "].includes(event.key)){event.preventDefault();chooseRow(event);}};
$("previous").onclick=()=>select(visible[visible.indexOf(selected)-1],true);
$("next").onclick=()=>select(visible[visible.indexOf(selected)+1],true);
$("back").onclick=()=>{
  document.body.classList.remove("show-detail");scrollTo(0,lastScroll);
  ($("rows").querySelector(".selected")||$("filter")).focus({preventScroll:true});
};
$("finding-action").onclick=async event=>{
  const target=event.currentTarget.dataset.target;
  if(target==="retry"){
    if(running||!selected?.retryable||!allowTransfer(1))return;
    const token=generation;
    setRunning(true);
    const check=inspectItem(selected);refresh();
    await check;
    if(generation===token){setRunning(false);refresh();}
    return;
  }
  if(target==="upload")return $("upload-btn").click();
  if(target==="preview")return $("preview").click();
  if(target==="evidence"){
    $("evidence").open=true;
    $("evidence").querySelector("summary").focus();
    return;
  }
  if(target==="mark"||target==="register"){
    tab(target);
    const input=target==="register"?[...$("fields").querySelectorAll("input")].find(el=>!el.value.trim()):
      selected.patch?$("download"):$("confirm");
    (input||document.querySelector('[data-tab="'+target+'"]')).focus();
  }
};
$("sample-load").onclick=loadSamples;
$("trial-load").onclick=loadTrial;
$("reset").onclick=()=>$("clear").showModal();
$("cancel-clear").onclick=()=>$("clear").close();
$("do-clear").onclick=()=>{$("clear").close();reset();};
$("upload-btn").onclick=$("start-upload").onclick=()=>$("upload").click();
$("upload").onchange=event=>{const files=[...event.target.files];event.target.value="";loadFiles(files);};
// Prevent a dropped file from replacing the review page and losing its draft.
function draggingFiles(event){return [...(event.dataTransfer?.types||[])].includes("Files");}
window.addEventListener("dragover",event=>{
  if(!draggingFiles(event))return;
  event.preventDefault();
  const ready=config.ocr_ready&&!running&&!$("viewer").open&&!$("clear").open;
  event.dataTransfer.dropEffect=ready?"copy":"none";
  document.body.classList.toggle("dragging",!!ready);
});
for(const name of ["dragleave","dragend"])window.addEventListener(name,event=>{
  if(!event.relatedTarget)document.body.classList.remove("dragging");
});
window.addEventListener("drop",event=>{
  if(!draggingFiles(event))return;
  event.preventDefault();
  document.body.classList.remove("dragging");
  if($("viewer").open||$("clear").open)return;
  if(running||!config.ocr_ready)return tell("请等待识别引擎就绪或本批检查完成。",true);
  loadFiles([...event.dataTransfer.files]);
});
$("clear-filter").onclick=()=>{
  $("filter").value="all";$("filter").onchange();$("filter").focus();
};
$("filter").onchange=()=>{
  renderList();
  $("inspector").hidden=!visible.length;
  if(visible.length&&!visible.includes(selected))select(visible[0]);
  else renderDetail();
};
$("review-status").onchange=event=>{
  const index=visible.indexOf(selected);
  selected.review=event.target.value;
  refresh();
  if(visible.includes(selected))return;
  if(visible.length){
    select(visible[Math.min(index,visible.length-1)],true);
    $("detail-name").focus({preventScroll:true});
    tell("复核已记录，已切换到清单中的下一件。");
  }else{
    document.body.classList.remove("show-detail");
    $("inspector").hidden=true;
    $("clear-filter").focus();
    tell("复核已记录，当前筛选已没有符合条件的作品。");
  }
};
$("confirm").onchange=()=>{selected.confirm=$("confirm").checked;renderPatch(selected);};
$("patch").onclick=mark;
$("reread").onclick=reread;
$("verify-copy").onclick=()=>$("copy-file").click();
$("copy-file").onchange=event=>{
  const file=event.target.files[0];
  event.target.value="";
  verifyCopy(file);
};
$("download").onclick=()=>{
  if(selected?.patchBlob)download(selected.patchBlob,selected.name.replace(/\.(png|jpe?g)$/i,"")+"-补标."+(selected.result.format==="PNG"?"png":"jpg"));
};
$("to-source").onclick=()=>tab("register");
$("fields").oninput=event=>{
  const {index,key}=event.target.dataset;
  const complete=registered(selected);
  selected.sources[index][key]=event.target.value;
  if(complete!==registered(selected))renderList();
  updateSourceState();
};
$("note").oninput=event=>selected.note=event.target.value;
$("add-source").onclick=()=>{
  selected.sources.push(blankSource());
  renderSources();updateSourceState();renderList();
  $("fields").lastElementChild.querySelector("input").focus();
};
$("fields").onclick=event=>{
  const index=event.target.dataset.remove;
  if(index){selected.sources.splice(Number(index),1);renderSources();updateSourceState();renderList();$("add-source").focus();}
};
$("save-source").onclick=()=>{refresh();tell(registered(selected)?"来源已在本页保存。":"已暂存，请补齐缺失的素材来源、作者或授权。");};
$("next-source").onclick=()=>{
  const index=visible.indexOf(selected);
  const next=[...visible.slice(index+1),...visible.slice(0,index)]
    .find(x=>x!==selected&&x.result&&!registered(x));
  if(!next)return;
  next.previousSourceId=selected.id;
  select(next,true);
  tab("register");
  const missing=[...$("fields").querySelectorAll("input")].find(el=>!el.value.trim());
  ($("reuse").hidden?missing:$("reuse-source"))?.focus();
};
$("reuse-source").onclick=()=>{
  const previous=sourceTemplate();
  if(!previous)return;
  selected.sources[0]={...previous.sources[0]};
  renderList();renderSources();
  $("source").focus();
  tell("已填入来源、作者和授权依据，请核对本件的授权范围。");
};
$("csv").onclick=$("source-csv").onclick=exportCSV;
$("cloud-mode").onchange=updateCloud;
$("cloud").onclick=async()=>{
  const item=selected,token=generation;
  const ref=cloudReference(item);
  if(!item||!ref||item.clouding)return;
  if(!config.cloud_live||!config.cloud_samples.includes(ref)||!window.confirm("将提交内置公开样例画面，调用一次比赛视觉服务，可能消耗额度。继续吗？"))return;
  item.clouding=true;updateCloud();updateExport();
  try{
    const path="/api/cloud-read?confirmed=yes&sample=";
    const value=await api(path+encodeURIComponent(ref),new Blob(),activeBatch.signal);
    item.cloudEvidence={...value.result,model:value.model};
    item.cloudResult=value.mode+" · "+value.model+" · "+statuses[value.result.status]+" · "+value.result.basis+" · 原文 "+(value.result.text||"无")+" · 位置 "+(value.result.location||"未提供");
  }catch(error){item.cloudResult=error.message;}
  finally{item.clouding=false;if(token===generation){updateCloud();updateExport();}}
};
function scale(value){
  const area=$("view-area"),image=$("view-image");
  const fit=Math.min(area.clientWidth/image.naturalWidth,area.clientHeight/image.naturalHeight);
  magnification=Math.min(6,Math.max(1,value));
  image.style.width=image.naturalWidth*fit*magnification+"px";
  image.style.height=image.naturalHeight*fit*magnification+"px";
  $("fit").textContent=magnification===1?"适应":Math.round(magnification*100)+"%";
  $("scale-down").disabled=magnification<=1;
  $("scale-up").disabled=magnification>=6;
}
$("zoom").onclick=$("preview").onclick=async()=>{
  if(!selected?.result)return;
  $("view-title").textContent=selected.name;
  const item=selected;
  $("view-image").src=item.url;
  try{await $("view-image").decode();}
  catch{if(selected===item)tell("预览读取失败，请核对原件。",true);return;}
  if(selected!==item||$("viewer").open)return;
  $("viewer").showModal();scale(1);
  $("view-area").scrollTo(0,0);
};
$("scale-up").onclick=()=>scale(magnification*1.5);
$("scale-down").onclick=()=>scale(magnification/1.5);
$("fit").onclick=()=>scale(1);
$("close").onclick=()=>$("viewer").close();
window.addEventListener("resize",()=>{if($("viewer").open)scale(magnification);});

async function initialize(){
  const tip=$("format-tip"), retry=$("retry-init"), started=Date.now();
  retry.hidden=true;
  tip.textContent="正在准备识别引擎…";
  let errors=0;
  while(Date.now()-started<100000){
    // Only the local, read-only readiness probe is retried. Never replay an upload or a cloud call.
    const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),5000);
    try{
      const response=await fetch("/api/samples",{signal:controller.signal,cache:"no-store"});
      if(!response.ok)throw Error("连接失败");
      const next=await response.json();
      if(typeof next.ocr_ready!=="boolean"||!Array.isArray(next.samples))throw Error("识别服务信息不完整");
      if(!next.hosted&&!["127.0.0.1","localhost"].includes(location.hostname)){
        tip.textContent="当前站点未启用商户模式，已停止导入。请联系管理员。";
        return;
      }
      config=next;
      $("hosted-tip").hidden=!config.hosted;
      const hasSamples=config.samples.length>0;
      document.querySelector(".sample-action").hidden=!hasSamples;
      const figure=document.querySelector(".example");
      figure.hidden=!hasSamples&&!config.trial_hash;
      $("trial-load").hidden=!config.trial_hash;
      const example=$("example-image");
      if(config.trial_hash&&!example.dataset.trial){
        example.dataset.trial="true";
        example.onload=()=>{
          $("example-source").textContent="AI 生成试用图";
          $("example-caption").textContent="右下角 · AI生成";
          example.alt="《江上轮渡》右下角标有 AI生成";
        };
        example.onerror=()=>{
          example.onload=example.onerror=null;
          if(hasSamples)example.src="/samples/21.png";
          else figure.hidden=true;
          $("trial-load").hidden=true;
        };
        example.src="/trial.png";
      }else if(hasSamples&&!example.hasAttribute("src"))example.src="/samples/21.png";
      $("mode-label").textContent=config.hosted?"商户服务":config.cloud_live?"可选 "+config.cloud_model:"本机检查";
      $("engine").textContent=(config.hosted?"商户服务 · ":"")+config.ocr+" · 原件自动判定";
      if(config.ocr_ready){
        tip.textContent=(config.jpeg?"PNG / JPEG":"仅 PNG，JPEG 组件不可用")+" · 可多选 · 单张 ≤16 MB、1600 万像素";
        if(!config.jpeg)for(const id of ["upload","copy-file"])$(id).accept="image/png,.png";
        if(!config.text_reader)tip.textContent+=config.glyph_reader?"。仅识别常见中文字形，其余请人工复核。":"。OCR 不可用，画面文字须人工复核。";
        if(config.han_limited)tip.textContent+="。中文分字库未加载，请人工复核画面文字。";
        setRunning(false);
        return;
      }
      errors=0;
      if(Date.now()-started>3500)tip.textContent="正在加载字库，首次启动可能需要约一分钟。";
    }catch(error){
      if(++errors>=3){
        tip.textContent="识别服务没有响应。请检查连接或登录状态，再重新连接。";
        retry.hidden=false;
        return;
      }
      tip.textContent="暂时连不上识别服务，正在重试（"+errors+"/2）…";
    }finally{clearTimeout(timeout);}
    await new Promise(resolve=>setTimeout(resolve,errors?950:650));
  }
  tip.textContent="识别引擎还没有就绪。请检查识别组件，稍后重新连接。";
  retry.hidden=false;
}
$("retry-init").onclick=initialize;
initialize();
