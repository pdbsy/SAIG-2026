"use strict";
const $ = id => document.getElementById(id);
const escapeHTML = value => String(value ?? "—").replace(/[&<>"']/g, c =>
  ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const fixed = v => v == null ? "—" : v.toFixed(2);
const icon = name => '<svg aria-hidden="true"><use href="#'+name+'"/></svg>';
const flag = (good,label) => '<span class="pill '+(good?"good":"bad")+'">'+(good?icon("check"):"")+label+"</span>";
const size = row => (row.width_mm || "—")+" × "+(row.height_mm || "—");
const revoke = url => {if (url?.startsWith("blob:")) URL.revokeObjectURL(url);};
const jobs = [
  ["江城漫游","开幕邀请卡",200,"周六开幕要用，邀请卡先印200张。用300克铜版纸，净尺寸9厘米×54毫米，四边各留3毫米出血。麻烦先给我一份 PDF 核对。"],
  ["晚风渡口","轮渡票",500,"轮渡票用250克哑粉纸，成品宽120毫米、高8厘米，每边出血3毫米。"],
  ["云上黄鹤","观景明信片",300,"明信片做成14.8厘米×105毫米，四周出血3毫米，用200克铜版纸。"],
  ["湖畔有风","花季贴纸",800,"花季贴纸用不干胶，成品宽100毫米，高7厘米，单边出血2毫米。"],
  ["一叶知秋","秋日书签",100,"书签用350克白卡纸，宽5厘米、高100毫米，四周各出血3毫米。"],
  ["江岸月升","夜游节目单",350,"节目单用250克哑粉纸，做成80毫米×12厘米，每边出血4毫米。"],
  ["林间来信","山径纪念贴",150,"做一款竖版不干胶，宽7厘米，高14厘米，四边各出血2毫米。"],
  ["飞鸟与帆","帆船展海报",60,"小海报想用200克铜版纸，宽4英寸、高6英寸，单边出血3毫米。"],
  ["桥上日落","城市收藏卡",120,"方卡用350克白卡纸，成品宽80毫米、高8厘米，每边出血3毫米。"],
  ["听水小集","江边市集卡",400,"市集卡请用300克铜版纸，净尺寸10×10厘米，每边留3毫米出血。"]
];
const missingBrief="开幕邀请卡用300克铜版纸，宽9厘米、高54毫米，四边留一点出血。";
const header="物料编号,部件名称,文件名,宽,高,单位,出血,出血单位,材质\r\n";
const properties={width:"width_mm",height:"height_mm",bleed:"bleed_mm",material:"material"};
const placeholder=()=>({autoQuantity:true,file:null,preview:null,px:[],sample:null,problem:"",brief:"",verifiedBrief:null,dirty:false});
let active=placeholder(), sheetMode=false, files=[], csv=null, pending=null;
let busy=false, current=0, rows=[], unmatched=[], result=null, selected=new Set();
let zoom=1, generation=0;
const validRow=r=>!!r && !r.errors.length;
const hasReview=()=>!sheetMode && validRow(rows[0]);
const isSample=()=>active.sample!==null;
const sameBrief=()=>isSample() && active.brief===$("brief").value.trim();
const jobID=i=>"M029-"+String(i+1).padStart(2,"0");

function message(text="",error=false) {
  for (const field of document.querySelectorAll('[aria-errormessage="activity"]')) {
    field.removeAttribute("aria-invalid");
    field.removeAttribute("aria-errormessage");
  }
  $("activity").textContent=text;
  $("activity").classList.toggle("error",error);
}
function writerStatus(text="",error=false) {
  $("writer-status").textContent=text;
  $("writer-status").classList.toggle("error",error);
  $("writer-status").hidden=!text;
  $("infer-tip").hidden=!!text;
}
function update() {
  const approved=rows.filter(validRow).length;
  const count=selected.size;
  const canPrint=!busy && count>0 && !unmatched.length;
  for (const el of document.querySelectorAll("input:not(#guides), textarea, button:not(.close,.zoom button,#help-button)")) {
    el.disabled=busy;
  }
  for (const el of document.querySelectorAll("[data-check]")) el.disabled=busy || !validRow(rows[+el.dataset.check]);
  $("all").disabled=busy || !approved || $("only-blocked").checked;
  $("only-blocked").disabled=busy || !rows.some(r=>!validRow(r));
  $("all").checked=!!approved && count===approved;
  $("all").indeterminate=count>0 && count<approved;
  $("chosen").textContent=count;
  $("selection").textContent=unmatched.length?"请先排除尺寸表外的设计稿。":count
    ?"将制版 "+count+" 款，每款输出一份 PDF。":"请勾选本次交印的物料。";
  $("export").disabled=$("print-selected").disabled=!canPrint;
  $("print-selected").textContent=count?"生成所选 PDF（"+count+"）":"生成所选 PDF";
  $("export").hidden=!hasReview() || !!result;
  $("writer").hidden=sheetMode || hasReview();
  $("sheet-area").hidden=!sheetMode;
  $("single-file").hidden=sheetMode;
  $("summary").hidden=!rows.length || (!sheetMode && !hasReview());
  $("back-actions").hidden=sheetMode;
  $("delivery").hidden=sheetMode || !result;
  $("manifest").hidden=!sheetMode || !rows.length;
  $("fill-brief").hidden=!sameBrief();
  $("infer-brief").hidden=sameBrief() || document.documentElement.hasAttribute("data-hosted");
  const needsSpecs=Object.keys(properties).every(id=>!$(id).value.trim());
  $("writer").classList.toggle("needs-specs",needsSpecs && !!$("brief").value.trim());
  const text=$("brief").value.trim();
  $("use-brief").firstChild.textContent=(isSample() || text) && active.verifiedBrief!==text
    ?"模型解析规格 ":"确认规格并预检 ";
  $("next").textContent=isSample()?"下一笔来单 →":"新建工单 →";
  $("title").textContent=sheetMode?(csv?.name || "按尺寸表制版"):isSample()?jobs[active.sample].slice(0,2).join(" · "):
    (active.file?.name.replace(/\.[^.]+$/,"") || "新建印刷工单");
  $("origin").textContent=sheetMode?"批量导入":isSample()?"模拟来单":"本地工单";
  $("preview-id").textContent=rows[current]?.id || (sheetMode?"物料预览":"设计原稿");
  $("preview-kind").textContent=rows.length ? (sheetMode?(current+1)+" / "+rows.length:hasReview()?"制版预览":"原稿") : "";
  $("local-tab").setAttribute("aria-pressed",String(!sheetMode));
  $("sheet-tab").setAttribute("aria-pressed",String(sheetMode));
  $("filename").textContent=active.file?.name || "拖入一张设计稿";
  $("pixels").textContent=active.file?active.px.join(" × ")+" px · "+(isSample()?"示例附件":"本地文件"):"PNG / JPEG · 裁切后的净尺寸稿";
  $("replace").textContent=active.file?"更换设计稿":"选择设计稿";
  $("remedy").hidden=sheetMode || !active.problem || hasReview() || (!sameBrief() && active.problem==="missing");
  const low=active.problem==="low";
  $("remedy-text").hidden=$("activity").classList.contains("error");
  $("remedy-text").textContent=low?"客户先发了一张聊天缩略图。请核对分辨率，再换用原图。":"留言里没有具体的出血量。请先向客户确认。";
  $("repair").textContent=low?"换用客户补发的原图":"查看客户补充要求";
  const step=result?2:rows.length?1:0;
  document.querySelectorAll(".steps li").forEach((li,i)=>{
    li.classList.toggle("done",i<step);
    if (i===step) li.setAttribute("aria-current","step");
    else li.removeAttribute("aria-current");
  });
}
async function run(fn) {
  if (busy) return;
  const origin=document.activeElement;
  let focus;
  busy=true; message(); update();
  try {focus=await fn();}
  catch(e) {
    message(e.message || "处理失败，请检查文件。",true);
    if (e.field) {
      focus=$(e.field);
      focus.setAttribute("aria-invalid","true");
      focus.setAttribute("aria-errormessage","activity");
    }
  } finally {
    busy=false;update();
    if (focus instanceof HTMLElement) focus.focus({preventScroll:!focus.hasAttribute("aria-invalid")});
    else if (document.activeElement===document.body) origin?.focus({preventScroll:true});
  }
}
function clearBatch() {
  if (result) {
    for (const r of result.records) revoke(r.pdf);
    revoke(result.zip);revoke(result.csv);
  }
  result=null;
  $("results").replaceChildren();
  $("downloads").replaceChildren();
  $("save-pdf").removeAttribute("href");
  $("completed").textContent="0";
  $("result-panel").hidden=true;
  $("delivery-note").textContent="";
  $("delivery").hidden=true;
}
function clearRows() {
  clearBatch();
  revoke($("download-sheet").getAttribute("href"));
  $("download-sheet").removeAttribute("href");
  for (const row of rows) revoke(row.preview);
  $("only-blocked").checked=false;
  rows=[];unmatched=[];current=0;selected.clear();
  $("roll").replaceChildren();$("roll").hidden=true;
  $("rows").replaceChildren();$("blockers").replaceChildren();
  $("details").replaceChildren();$("ready").textContent="0";
  $("legend").hidden=true;zoom=1;
  message();update();
}
function rawPreview() {
  renderProof(!sheetMode && active.preview?{preview:active.preview,errors:[]}:null);
}
function setFields(row={},source="手动填写") {
  for (const [id,key] of Object.entries(properties)) $(id).value=row[key]??"";
  $("spec-origin").textContent=source;
}
function setSheet(filesIn=[],csvIn=null) {
  files=filesIn;csv=csvIn;
  $("csv-caption").textContent=csv?.name||"选择尺寸表";
  $("image-caption").textContent=files.length?"设计稿 "+files.length+" 张":"选择设计稿";
  $("file-summary").textContent=files.length && csv?"已选 "+files.length+" 张设计稿与一份尺寸表":"拖入或点选 PNG / JPEG 和 CSV";
}
function replaceJob(job,initialID="",amount="") {
  revoke(active.preview);
  active=job;sheetMode=false;
  setSheet();
  $("brief").value=active.brief;
  $("quantity").value=amount;
  $("item-id").value=initialID;
  $("part").value=isSample()?jobs[active.sample][1]:"";
  $("guides").checked=true;
  setFields();writerStatus();clearRows();rawPreview();
  window.scrollTo(0,0);
}
async function readArt(file) {
  const image=await Sheet.decode(file);
  try {return {file,px:[image.width,image.height],preview:URL.createObjectURL(file)};}
  finally {image.close();}
}
async function sampleArt(index,low=false) {
  const response=await fetch("/source/"+index+(low?"-low":"")+".png");
  if (!response.ok) throw new Error("样稿读取失败，请重试。");
  return readArt(new File([await response.blob()],jobID(index)+(low?"-预览":"")+".png",{type:"image/png"}));
}
async function openJob(key) {
  const problem=["low","missing"].includes(key)?key:"";
  const i=problem?0:Number(key);
  const art=await sampleArt(i,problem==="low");
  replaceJob({...placeholder(),...art,sample:i,problem,brief:problem==="missing"?missingBrief:jobs[i][3]},jobID(i),jobs[i][2]);
}
function switchJob(fn) {
  if (busy) return;
  if (!active.dirty && !files.length && !csv && !result) return run(fn);
  pending=fn;
  $("confirm-dialog").showModal();
}
$("continue").onclick=()=>{
  const fn=pending;
  $("confirm-dialog").close();
  if (fn) run(fn);
};
$("cancel").onclick=()=>$("confirm-dialog").close();
$("confirm-dialog").onclose=()=>{pending=null;};
$("reset").onclick=()=>switchJob(()=>replaceJob(placeholder()));
$("next").onclick=()=>switchJob(()=>isSample()?openJob((active.sample+1)%jobs.length):replaceJob(placeholder()));
$("demo").onclick=()=>{
  if (!$("jobs").childElementCount) $("jobs").innerHTML=jobs.map(([title,kind,amount],i)=>
    '<button data-job="'+i+'"><img src="/source/'+i+'.png" alt=""><b>'+title+'</b><small>'+kind+' · '+amount+' 张</small></button>'
  ).join("");
  $("library").showModal();
};
$("library").onclick=e=>{
  const button=e.target.closest("[data-job]");
  if (!button) return;
  $("library").close();
  switchJob(()=>openJob(button.dataset.job));
};
$("repair").onclick=()=>run(async()=>{
  if (active.problem==="low") {
    const art=await sampleArt(active.sample);
    revoke(active.preview);
    Object.assign(active,art);
    writerStatus("已换成客户补发的高清原图，请重新预检。");
  } else {
    active.brief=missingBrief+"\n客户补充：每边出血3毫米。";
    active.verifiedBrief=null;
    $("brief").value=active.brief;
    setFields();writerStatus("客户补充了每边出血 3 毫米。请按更新后的留言重新提取或填写。");
  }
  active.problem="";
  clearRows();rawPreview();
});
function changeTab(toSheet) {
  if (busy || sheetMode===toSheet) return;
  sheetMode=toSheet;
  clearRows();rawPreview();
}
$("local-tab").onclick=()=>changeTab(false);
$("sheet-tab").onclick=()=>changeTab(true);

async function chooseArt(file) {
  const art=await readArt(file);
  if (isSample()) {
    // A personal design must never inherit example specifications or a sample ID.
    replaceJob({...placeholder(),...art,dirty:true},file.name.replace(/\.[^.]+$/,""));
    return;
  }
  const oldName=active.file?.name.replace(/\.[^.]+$/,"");
  revoke(active.preview);
  Object.assign(active,art,{dirty:true});
  if (!$("item-id").value || $("item-id").value===oldName) $("item-id").value=file.name.replace(/\.[^.]+$/,"");
  clearRows();rawPreview();
}
function receive(list,source) {
  if (busy || !list.length) return;
  if (!sheetMode) {
    if (list.length!==1 || /\.csv$/i.test(list[0].name)) return message("单件制版只接收一张图。多件请切换到「导入尺寸表」。",true);
    return run(()=>chooseArt(list[0]));
  }
  clearRows();rawPreview();
  const tables=list.filter(f=>/\.csv$/i.test(f.name)),images=list.filter(f=>!/\.csv$/i.test(f.name));
  setSheet(source==="images" || images.length?images:files,source==="csv" || tables.length?tables.length===1?tables[0]:null:csv);
  update();
  if (tables.length>1) message("一次只能选择一份 CSV，请重新选择。",true);
}
for (const id of ["art","files","images","csv"]) $(id).onchange=e=>{
  receive([...e.target.files],id);e.target.value="";
};
for (const id of ["drop","preview"]) {
  $(id).ondragover=e=>{e.preventDefault();$(id).classList.add("drag");};
  $(id).ondragleave=()=>$(id).classList.remove("drag");
  $(id).ondrop=e=>{e.preventDefault();$(id).classList.remove("drag");receive([...e.dataTransfer.files],"drop");};
}
$("brief").oninput=()=>{
  if (rows.length) {clearRows();rawPreview();}
  active.verifiedBrief=null;
  if ($("spec-origin").textContent!=="手动填写") setFields();
  if (active.autoQuantity) $("quantity").value="";
  active.dirty=true;writerStatus();message();update();
};
for (const field of document.querySelectorAll(".fields input")) field.oninput=()=>{
  active.dirty=true;
  if (field.id==="quantity") active.autoQuantity=false;
  if (field.id in properties) {
    $("spec-origin").textContent="手动填写";
    writerStatus();
  }
  if (rows.length) {clearRows();rawPreview();}
  message();update();
};
function fixedCase(){
  if(!sameBrief())return null;
  if(active.problem)return active.problem;
  return active.sample===0?"one":"item-"+(active.sample+1);
}
async function parseFixed(caseName){
  const response=await fetch("/api/parse",{
    method:"POST",redirect:"error",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({case:caseName})
  });
  const data=await response.json();
  if(!response.ok || !["local","cloud"].includes(data.mode) || !data.model || !Array.isArray(data.rows))
    throw new Error(data.error||"模型未返回可核对的固定规格。");
  return data;
}
async function extractBrief(){
  clearRows();rawPreview();
  const text=$("brief").value.trim();
  if (!text) throw new Error("请填写客户留言，或者新建仅使用结构化规格的工单。");
  const preset=fixedCase();
  writerStatus(preset?"模型正在解析固定虚构规格…":"Qwen 7B 正在本机提取客户留言…");
  try {
    let data,row;
    if(preset){
      data=await parseFixed(preset);
      if(data.rows.length!==1)throw new Error("预置样例的模型结果数量不符。");
      row=data.rows[0];
    }else{
      const response=await fetch("/api/local-spec",{
        method:"POST",redirect:"error",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({text})
      });
      data=await response.json();
      if (!response.ok || data.mode!=="local") throw new Error(data.error || "本地模型未返回有效结果");
      row=data.row;data.model=data.inference.model;
    }
    setFields(row,data.model+(data.mode==="cloud"?" · API":" · 本机"));
    active.verifiedBrief=text;
    const printRun=Sheet.printRun(text);
    if (active.autoQuantity && (printRun || !sameBrief())) $("quantity").value=printRun;
    writerStatus(data.model+(data.mode==="cloud"?" · API":" · 本机推理")+" · 规格已提取。请核对参数、补齐未知项，再确认预检。");
  } catch (err) {
    writerStatus(err.message+" 留言已保留，请检查模型后重试。",true);
    throw err;
  }
  return $("width");
}
$("fill-brief").onclick=$("infer-brief").onclick=()=>run(extractBrief);
function invalid(field,text) {
  throw Object.assign(new Error(text),{field});
}
function draftSheet() {
  if (!active.file) invalid("art","请先选择一张 PNG / JPEG 设计稿。");
  const filename=active.file.name;
  if (/^[=+\-@\s]|[\r\n]/.test(filename)) throw new Error("请将文件名改为汉字、数字或字母开头。");
  if ($("quantity").value.trim() && !/^[1-9]\d{0,7}$/.test($("quantity").value.trim())) invalid("quantity","印量请填写正整数，或留空。");
  for (const [key,label] of Object.entries({"item-id":"物料编号",width:"成品宽",height:"成品高",bleed:"单边出血",material:"材质"})) {
    if (!$(key).value.trim()) invalid(key,label+"待确认，请核对客户要求。");
  }
  const cells=[$("item-id").value,$("part").value,filename,$("width").value,$("height").value,"mm",$("bleed").value,"mm",$("material").value];
  const text=header+cells.map(v=>'"'+v.trim().replaceAll('"','""')+'"').join(",")+"\r\n";
  const [r]=Sheet.parse(text);
  if (r.errors.length) throw new Error(r.errors.join("，"));
  return new File(["\uFEFF",text],"print-sizes.csv",{type:"text/csv;charset=utf-8"});
}
$("try-batch").onclick=()=>switchJob(async()=>{
  const fetchFile=async(path,name)=>{
    const response=await fetch(path);
    if(!response.ok)throw new Error("无法读取样件，请重试。");
    return new File([await response.blob()],name,{type:response.headers.get("Content-Type")});
  };
  message("模型正在解析十款固定虚构规格…");
  const parsedModel=await parseFixed("ten");
  const table=await fetchFile("/samples.csv","十款虚构物料.csv"), images=[];
  const canonical=Sheet.parse(await table.text());
  if(parsedModel.rows.length!==canonical.length || canonical.some((row,i)=>
    ["id","width_mm","height_mm","bleed_mm","material"].some(k=>row[k]!==parsedModel.rows[i][k])))
    throw new Error("模型规格与随单结构化表格不一致，请重新解析。");
  for(let i=0;i<10;i++){
    message("读取虚构样稿 "+(i+1)+" / 10");
    images.push(await fetchFile("/source/"+i+".png",jobID(i)+".png"));
  }
  clearRows();
  setSheet(images,table);
  const focus=await preflight();
  if(!rows.some(r=>r.errors.length)&&!unmatched.length)message(parsedModel.model+" · 已核对十款固定规格并完成预检。");
  return focus;
});

function filterRows() {
  const blocked=$("only-blocked").checked;
  for (const tr of $("rows").rows) tr.hidden=blocked && validRow(rows[+tr.dataset.index]);
  $("only-blocked").disabled=!rows.some(r=>!validRow(r));
  $("all").disabled=blocked || busy || !rows.some(validRow);
}
$("only-blocked").onchange=()=>{
  filterRows();
  if ($("only-blocked").checked && validRow(rows[current])) show(rows.findIndex(r=>!validRow(r)));
};
$("replace-one").onchange=async e=>{
  const file=e.target.files[0];
  e.target.value="";
  if (!file || busy || !sheetMode || !rows.length) return;
  const index=current, row=rows[index];
  const key=s=>s.normalize("NFC").toLowerCase();
  const matches=f=>row.filename ? key(f.name)===key(row.filename) :
    key(f.name.replace(/\.[^.]+$/,""))===key(row.id);
  if (!matches(file)) return message("请选用与尺寸表一致的文件名："+(row.filename || row.id+"（同名图片）"),true);
  const remaining=files.filter(f=>!matches(f));
  const keep=new Set(selected);
  keep.delete(index);
  return run(async()=>{
    const report=await Sheet.preflight(csv,[...remaining,file],()=>{});
    // Reject changed CSV files before reusing any confirmations.
    if (report.rows.length!==rows.length || report.rows.some((r,i)=>
      ["id","part","material","width_mm","height_mm","bleed_mm"].some(k=>r[k]!==rows[i][k]) ||
      (i!==index && rows[i].file!==r.file))) {
      report.rows.forEach(r=>revoke(r.preview));
      throw new Error("尺寸表或匹配关系已变化，请重新整批预检。");
    }
    clearRows();
    setSheet([...remaining,file],csv);
    applyReport(report);
    current=index;
    selected=new Set([...keep].filter(i=>validRow(rows[i])));
    paint();
    const ok=validRow(rows[index]);
    message(ok?"已复检 "+row.id+"，请重新勾选该稿。其余勾选保留。":rows[index].errors.join("，"),!ok);
    return $("rows").querySelector('[data-row="'+index+'"]');
  });
};
$("list-report").onclick=()=>{
  const csvCell=v=>{
    let s=String(v??"");
    if (/^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(s)) s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  };
  const data=[["行号","物料编号","文件名","部件","成品宽mm","成品高mm","单边出血mm","材质","有效PPI","预检","勾选","待办"],
    ...rows.map((r,i)=>[r.line,r.id,r.filename,r.part,r.width_mm,r.height_mm,r.bleed_mm,r.material,r.ppi,
      validRow(r)?"通过":"拦截",selected.has(i)?"是":"否",r.errors.join("，")]),
    ...unmatched.map(name=>["","",name,"","","","","","","表外","否","请核对表外文件"])];
  const text=data.map(row=>row.map(csvCell).join(",")).join("\r\n");
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob(["\uFEFF",text],{type:"text/csv;charset=utf-8"}));
  a.download="全批预检清单.csv";
  a.click();
  setTimeout(()=>revoke(a.href),2000);
};

function applyReport(report) {
  rows=report.rows;
  unmatched=report.unmatched;
  for (const row of rows) {
    if (!row.errors.length) {
      try {Press.checkLabel(row);} catch(e) {row.errors.push(e.message);}
    }
  }
}
async function preflight() {
  clearRows();rawPreview();
  const source=sheetMode?csv:draftSheet();
  const report=await Sheet.preflight(source,sheetMode?files:[active.file],(i,n)=>message("正在检查图片 "+i+" / "+n));
  applyReport(report);
  if (!sheetMode && validRow(rows[0])) {
    selected.add(0);
    $("download-sheet").href=URL.createObjectURL(source);
    $("download-sheet").download=rows[0].id+"-尺寸表.csv";
  }
  current=Math.max(0,rows.findIndex(r=>r.errors.length));
  paint();
  if (unmatched.length) message("有尺寸表外的文件，请核对下方清单。",true);
  else if (!validRow(rows[current])) {
    const r=rows[current];
    const min=r.ppi<300 && r.width_mm && r.height_mm?"。请提供至少 "+[r.width_mm,r.height_mm].map(v=>Math.ceil(v*300/25.4)).join(" × ")+" px 的原稿。":"";
    message(r.errors.join("，")+min,true);
  } else message();
  if (sheetMode) {
    $("manifest").scrollIntoView({block:"start"});
    return $("manifest").querySelector(".scroll");
  }
  if (hasReview()) {
    window.scrollTo(0,0);
    return $("review-title");
  }
}
$("check-files").onclick=()=>run(preflight);
$("use-brief").onclick=()=>run(async()=>{
  const text=$("brief").value.trim();
  if((isSample() || text) && active.verifiedBrief!==text) return extractBrief();
  return preflight();
});
$("edit").onclick=()=>{clearRows();rawPreview();$("item-id").focus();};
// On narrow screens each row keeps the same column names as the desktop table.
function labelCells(body) {
  const labels=[...body.closest("table").tHead.rows[0].cells].map(cell=>cell.dataset.short||cell.textContent.trim());
  for (const row of body.rows) for (const cell of row.cells) cell.dataset.label=labels[cell.cellIndex];
}
function paint() {
  const bad=rows.filter(r=>r.errors.length);
  $("count").textContent=rows.length;
  $("ready").textContent=rows.length-bad.length;
  $("blocked").textContent=bad.length+unmatched.length;
  $("rows").innerHTML=rows.map((r,i)=>'<tr data-index="'+i+'"><td><input type="checkbox" data-check="'+i+'" aria-label="交印 '+
    escapeHTML(r.id || r.line)+'"></td><td><div><button class="row-button" data-row="'+i+'">'+
    escapeHTML(r.id||"第 "+r.line+" 行")+'</button><small>'+escapeHTML([r.part,r.filename].filter(Boolean).join(" · "))+'</small></div></td><td>'+size(r)+
    '</td><td>'+(r.bleed_mm ? r.bleed_mm+" mm" : "待确认")+'</td><td>'+escapeHTML(r.material||"待确认")+
    '</td><td>'+fixed(r.ppi)+'</td><td>'+(r.errors.length?flag(false,"拦截"):flag(true,"通过"))+'</td></tr>').join("");
  labelCells($("rows"));
  for (const el of $("rows").querySelectorAll("[data-check]")) el.checked=selected.has(+el.dataset.check);
  filterRows();
  $("blockers").innerHTML=[...bad.map(r=>"第 "+r.line+" 行 · "+r.id+" · "+r.errors.join("，")),
    ...unmatched.map(name=>"尺寸表中未匹配到 "+name)].map(s=>"<p>"+escapeHTML(s)+"</p>").join("");
  $("roll").hidden=!sheetMode || rows.length<2;
  $("roll").innerHTML=sheetMode?rows.map((row,i)=>'<button class="thumb '+(row.errors.length?"fail":"")+
    '" title="'+escapeHTML(row.id)+'" aria-label="预览 '+escapeHTML(row.id)+'" data-row="'+i+'">'+
    (row.preview?'<img alt="" src="'+escapeHTML(row.preview)+'">':"缺图")+'</button>').join(""):"";
  show(current);
}
function show(i) {
  current=i;
  const row=rows[i];
  $("replace-caption").textContent=(row.file?"替换 ":"补入 ")+(row.id||"第 "+row.line+" 行");
  $("replace-note").textContent="当前稿件 "+(row.filename||row.id)+" · 选择同名图自动复检，需重新勾选该件。筛选不改变交印范围。";
  if ($("only-blocked").checked && validRow(row)) {
    $("only-blocked").checked=false;
    filterRows();
  }
  for (const thumb of $("roll").children) thumb.setAttribute("aria-pressed",String(+thumb.dataset.row===i));
  for (const tr of $("rows").children) tr.classList.toggle("selected",+tr.dataset.index===i);
  $("state").innerHTML=row.errors.length?flag(false,"拦截"):flag(true,"通过");
  const values=[["成品尺寸",size(row)+" mm"],["单边出血",row.bleed_mm?row.bleed_mm+" mm":"待确认"]];
  if (validRow(row)) values.push(["含出血尺寸",[row.width_mm,row.height_mm].map(n=>+(n+2*row.bleed_mm).toFixed(5)).join(" × ")+" mm"],
    ["裁切线","四角共 8 条"]);
  values.push(["有效分辨率",fixed(row.ppi)+" PPI"],[row.part?row.part+" · 材质":"整件材质",row.material||"待确认"]);
  $("details").innerHTML=values.map(([key,val])=>"<div><dt>"+escapeHTML(key)+"</dt><dd>"+escapeHTML(val)+"</dd></div>").join("");
  $("material-warning").hidden=row.material!=="不干胶";
  $("material-warning").textContent="仅注明了不干胶。交印前请确认面材、胶型和表面处理。";
  $("preview-note").textContent=row.errors.length?row.errors.join("，"):
    row.px.join(" × ")+" px · "+(row.background?"同色边缘延展":"镜像出血，请复核边缘");
  const count=$("quantity").value.trim();
  $("instruction").textContent=sheetMode?"点物料编号查看预览，勾选清单决定交印范围。":
    (count?"印量 "+count+" 张，交印文件 1 份。":"交印文件 1 份。")+"请复核文字、裁切位置和外延背景。";
  $("legend").hidden=!validRow(row);
  zoom=1;
  renderProof(row);
  update();
}
function changedSelection() {
  clearBatch();message();
  selected=new Set([...document.querySelectorAll("[data-check]:checked")].map(el=>+el.dataset.check).filter(i=>validRow(rows[i])));
  update();
}
$("all").onchange=()=>{
  for (const el of document.querySelectorAll("[data-check]")) el.checked=$("all").checked && !el.disabled;
  changedSelection();
};
$("rows").onchange=e=>{if(e.target.matches("[data-check]")) changedSelection();};
for (const id of ["rows","roll"]) $(id).onclick=e=>{
  const button=e.target.closest("[data-row]");
  if (!button || busy) return;
  show(+button.dataset.row);
  if (id==="rows") $("preview").scrollIntoView({block:"center"});
};

async function generate() {
  const ready=rows.filter((r,i)=>selected.has(i));
  if (!ready.length || unmatched.length || ready.some(r=>!validRow(r) || !(r.file instanceof File))) throw new Error("请核对所选物料与预检结果。");
  const batch=await Press.batch(ready,(i,n)=>message("正在制版和回读 "+i+" / "+n+" …"),sheetMode);
  clearBatch();
  result=batch;
  $("completed").textContent=batch.records.length;
  $("results").innerHTML=batch.records.map(r=>
    '<tr><td><a target="_blank" rel="noopener" href="'+r.pdf+'">'+escapeHTML(r.id)+'.pdf</a> '+
    '<a href="'+r.pdf+'" download="'+escapeHTML(r.id)+'.pdf" aria-label="下载 '+escapeHTML(r.id)+'">'+icon("download")+
    '</a></td><td>'+r.trim.join(" × ")+'</td><td><span>'+r.bleed.map(v=>v.toFixed(2)).join(" / ")+'</span></td><td>'+
    fixed(r.ppi)+'</td><td>'+r.marks+' 条 · '+escapeHTML([r.part,r.material].filter(Boolean).join(" · "))+'</td><td>'+flag(true,"回读通过")+'</td></tr>'
  ).join("");
  labelCells($("results"));
  batch.records.forEach((record,i)=>{
    const edges=record.bleed.map(n=>n.toFixed(2));
    if (edges.length===4 && edges.every(n=>n===edges[0])) {
      const cell=$("results").rows[i].cells[2];
      cell.dataset.label="四边出血";
      cell.dataset.uniform="每边 "+edges[0]+" mm";
    }
  });
  const r=batch.records[0];
  $("receipt").textContent=(sheetMode?"尺寸表导入":isSample()?"模拟来单":"本地工单")+" · "+batch.records.length+" 份 PDF 已核验";
  $("downloads").innerHTML='<a class="soft" download="preflight.csv" href="'+batch.csv+'">核验表 CSV</a>'+
    (sheetMode?'<a class="primary" download="交印文件.zip" href="'+batch.zip+'">'+icon("download")+'下载所选 ZIP</a>':"");
  $("result-panel").hidden=false;
  if (!sheetMode) {
    const quantity=$("quantity").value.trim();
    $("delivery-note").textContent=[r.id+".pdf",r.part,r.trim.join(" × ")+" mm","每边出血 "+r.bleed[0]+" mm",r.material,
      quantity?"印量 "+quantity+" 张":"印量待确认"].filter(Boolean).join(" · ");
    $("save-pdf").href=r.pdf;
    $("save-pdf").download=r.id+".pdf";
    $("save-pdf").querySelector("span").textContent="下载 "+r.id+".pdf";
    $("instruction").textContent="请按原比例印刷，并与印厂确认色彩要求。";
    message();
  } else message(batch.records.length+" 份 PDF 已通过回读。");
  update();
  $(sheetMode?"result-panel":"delivery").scrollIntoView({block:"nearest"});
  return sheetMode?$("downloads").querySelector(".primary"):$("save-pdf");
}
$("export").onclick=$("print-selected").onclick=()=>run(generate);
$("copy").onclick=async()=>{
  const before=result;
  try {
    await navigator.clipboard.writeText($("delivery-note").textContent);
    if (before===result) message("已复制交印说明。");
  } catch {
    if (before===result) message("无法自动复制，请选中下方交印说明复制。",true);
  }
};
function resizeProof() {
  const stage=$("preview"), paper=$("paper");
  $("zoom-reset").textContent=Math.round(zoom*100)+"%";
  $("zoom-in").disabled=zoom>=2;
  $("zoom-out").disabled=zoom<=.75;
  if (paper.hidden) return;
  const ratio=$("proof").width/$("proof").height;
  const width=Math.min(stage.clientWidth-68,(stage.clientHeight-(innerWidth<790?53:76))*ratio)*zoom;
  paper.style.width=width+"px"; paper.style.height=(width/ratio)+"px";
  const pad=$("guide").hidden?15:29;
  paper.style.top=Math.max(pad,(stage.clientHeight-width/ratio)/2)+"px";
  paper.style.left=Math.max(33,(stage.clientWidth-width)/2)+"px";
  stage.scrollLeft=Math.max(0,(width-stage.clientWidth)/2+33);
  stage.scrollTop=width/ratio>stage.clientHeight?(width/ratio-stage.clientHeight)/2+pad:0;
  if (!$("guide").hidden) {
    for (const [id,span] of [["measure-x",$("guide").clientWidth],["measure-y",$("guide").clientHeight]]) {
      const axis=$(id), label=axis.firstElementChild;
      axis.classList.remove("compact");
      label.hidden=false;
      if (span < label.offsetWidth+16) axis.classList.add("compact");
      label.hidden=span < label.offsetWidth+4;
    }
  }
}

async function renderProof(row) {
  const turn=++generation;
  $("paper").hidden=true;
  $("empty-preview").hidden=false;
  $("empty-preview").textContent=row ? (row.preview ? "正在排版…" : "请核对清单中的文件名。") :
    (sheetMode?"导入图片和尺寸表，预检后在这里查看排版。":"将设计稿拖到这里，或点击下方「选择设计稿」");
  if (!row?.preview) return;
  const image=new Image();
  image.src=row.preview;
  try { await image.decode(); }
  catch { if (generation===turn) $("empty-preview").textContent="无法预览该设计稿。"; return; }
  if (generation!==turn) return;
  const valid=row.width_mm && row.height_mm && row.bleed_mm && !row.errors.length;
  if (!valid) {
    const canvas=$("proof"),ratio=Math.min(1,2000/Math.max(image.naturalWidth,image.naturalHeight));
    canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));
    const ctx=canvas.getContext("2d");
    ctx.fillStyle="white";ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    $("guide").hidden=true;
    $("empty-preview").hidden=true;$("paper").hidden=false;resizeProof();
    return;
  }
  const w=row.width_mm, h=row.height_mm;
  const b=row.bleed_mm;
  // The browser uses a top-left origin, PDF uses a bottom-left origin.
  const {media,trim,bleed,marks}=Press.layout(row);
  const W=media[2], H=media[3], x=trim[0], y=H-trim[3];
  const bleedRect=[bleed[0],H-bleed[3],bleed[2]-bleed[0],bleed[3]-bleed[1]];
  const canvas=$("proof"), scale=1800/Math.max(W,H);
  canvas.width=Math.round(W*scale); canvas.height=Math.round(H*scale);
  const ctx=canvas.getContext("2d");
  ctx.scale(canvas.width/W,canvas.height/H);
  ctx.fillStyle="white";ctx.fillRect(0,0,W,H);
  ctx.save();
  ctx.beginPath();ctx.rect(...bleedRect);ctx.clip();
  if (row.background) {
    ctx.fillStyle=row.background;
    ctx.fillRect(...bleedRect);
  }
  const repeats=row.background?[0]:[-1,0,1];
  for (const dx of repeats) for (const dy of repeats) {
    ctx.save();
    ctx.translate(x+(dx>0?2*w:0),y+(dy>0?2*h:0));
    ctx.scale(dx?-1:1,dy?-1:1);
    ctx.drawImage(image,0,0,w,h);
    ctx.restore();
  }
  ctx.restore();
  ctx.strokeStyle="#222";ctx.lineWidth=Math.max(.35*25.4/72,1.5/scale);
  ctx.beginPath();
  for (const [x0,y0,x1,y1] of marks) {
    ctx.moveTo(x0,H-y0);ctx.lineTo(x1,H-y1);
  }
  ctx.stroke();
  const annotation=Press.label(row,W).canvas;
  ctx.drawImage(annotation,3,H-11.6,W-6,10);
  annotation.width=annotation.height=1;
  $("measure-x").firstElementChild.textContent=w+" mm";
  $("measure-y").firstElementChild.textContent=h+" mm";
  $("guide").style.cssText="left:"+100*x/W+"%;top:"+100*y/H+"%;width:"+100*w/W+"%;height:"+100*h/H+
    "%;--pull-x:"+(-100*x/w)+"%;--pull-y:"+(-100*y/h)+"%;--horizontal:"+(-100*b/w)+"%;--vertical:"+(-100*b/h)+"%";
  $("guide").hidden=!$("guides").checked;
  $("empty-preview").hidden=true;
  $("paper").hidden=false;
  resizeProof();
}

$("zoom-in").onclick=()=>{zoom=Math.min(2,zoom+.25);resizeProof();};
$("zoom-out").onclick=()=>{zoom=Math.max(.75,zoom-.25);resizeProof();};
$("zoom-reset").onclick=()=>{zoom=1;resizeProof();};
$("guides").onchange=()=>{
  $("guide").hidden=!$("guides").checked || !validRow(rows[current]);
  if (!$("guide").hidden) resizeProof();
};
$("help-button").onclick=()=>{
  if (!$("help-art").hasAttribute("src")) $("help-art").src="/source/0.png";
  $("help-dialog").showModal();
};
$("print-guide").onclick=()=>window.print();
for (const button of document.querySelectorAll(".close")) button.onclick=()=>button.closest("dialog").close();
// An isolated comparison on one server-defined example. This branch has no access to form values.
$("parse").onclick=()=>run(async()=>{
  $("cloud-status").textContent="正在解析固定示例…";
  try {
    const response=await fetch("/api/parse",{method:"POST",redirect:"error",
      headers:{"Content-Type":"application/json"},body:JSON.stringify({case:"one",mode:"cloud"})});
    const data=await response.json();
    if (!response.ok || data.mode!=="cloud") throw new Error(data.error || "云端未返回有效结果。");
    const [r]=data.rows;
    $("cloud-status").textContent="云端校验通过 · "+size(r)+" mm · 每边出血 "+r.bleed_mm+" mm · "+r.material;
  } catch (e) {$("cloud-status").textContent=e.message;}
});
$("template").href=URL.createObjectURL(new Blob(["\uFEFF",header,"INV-01,内卡,邀请卡.png,90,54,mm,3,mm,300克铜版纸\r\nINV-02,封套,封套展开.png,210,75,mm,3,mm,250克白卡纸\r\n"],{type:"text/csv;charset=utf-8"}));
$("cloud-quote").textContent="横卡，宽9厘米、高54毫米，四边各出血3毫米，300 g/m² 铜版纸";
new ResizeObserver(resizeProof).observe($("preview"));
if(document.documentElement.hasAttribute("data-hosted")) {
  $("guide-input").textContent="模拟来单先通过模型解析服务器内置的虚构规格，再核对制版参数。自备材料可录入结构化规格；真实客户留言须在本机模型中处理。";
  $("infer-tip").textContent="托管版固定样例可使用模型。自填客户留言仅可在本机 Qwen 中提取。";
  $("cloud-test").hidden=true;
  document.querySelector(".guide-end").textContent="模型仅解析服务器固定虚构规格。设计稿和尺寸表留在浏览器，交付为 RGB 单页 PDF。";
}
run(()=>openJob(0));
