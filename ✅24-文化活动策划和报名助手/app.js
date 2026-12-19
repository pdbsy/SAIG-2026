"use strict";
const $ = id => document.getElementById(id);
const text = (id, value) => {
  const node=$(id);
  if(node.textContent!==String(value))node.textContent=value;
};
const route = location.pathname.replace(/\/$/,"");
const userCode = /^\/0[1-3]$/.test(route) ? route.slice(1) : null;
const publicEvent = route ? null : new URLSearchParams(location.search).get("event");
const organizer = document.querySelector('meta[name="organizer"]').content;
const hosted=document.documentElement.hasAttribute("data-hosted");
const labels = {draft:"样例草稿 · 未开放报名",open:"报名开放", active:"活动进行中", ended:"活动已结束"};
const statusLabels = {confirmed:"已确认", waiting:"候补中", canceled:"已取消"};
const sample = {theme:"江岸·老街明信片手绘工坊", venue:"黎黄陂路社区活动室 A（模拟）",
  start:"2026-12-20T14:00", duration:60, capacity:12, budget:60, owner:"小岸", craft:"auto", mode:"local"};
const money = value => "¥"+value.toFixed(2);
const dateText = time => time.replace("T","  ");
const times = e => dateText(e.start)+" – "+(e.end.slice(0,10)===e.start.slice(0,10)?"":"次日 ")+e.end.slice(11);
const formData = form => Object.fromEntries(new FormData(form));
let state, toastTimer, receiptToken, busy=false, rejoinNumber=null;
let activePanel="plan";
const receiptKey="jiang-an-receipt:"+publicEvent;
if(hosted){
  document.querySelector(".clock").firstChild.nodeValue="北京时间";
  document.querySelector("#review .heading .pill").textContent="北京时间";
  document.querySelector("footer span").textContent="受邀报名　/　仅限本商户";
  for(const node of document.querySelectorAll('a[href="/guide"],.art-editor,#sampleFields,#remind,#start,#finish,#autoParticipant,#reset'))node.hidden=true;
  const contact=$("publicForm").elements.contact;
  contact.disabled=true;
  contact.closest("label").hidden=true;
  text("aliasLabel","报名昵称");
  text("participantTag","受邀参与者");
  text("participantNotice","使用原账号重新打开本场链接可查看回执。站内提醒不会外发。");
  $("publicForm").elements.consent.nextSibling.nodeValue="同意使用昵称和账号办理本场报名、签到和站内提醒。开场前可取消并退订，活动结束后主办方可查阅归档名单。";
  $("shareLink").previousElementSibling.textContent="查看受邀报名链接";
  $("shareLink").setAttribute("aria-label","受邀报名链接");
  document.querySelector("#reminders").previousElementSibling.textContent="开场前 24 小时起向已确认者生成站内提醒。晚报名和递补即时补发，不对外发送。";
  window.addEventListener("pagehide",e=>{if(e.persisted)document.body.hidden=true;});
  window.addEventListener("pageshow",e=>{if(e.persisted)location.reload();});
}

function el(tag, value, className) {
  const node=document.createElement(tag);
  if(value!==undefined) node.textContent=value;
  if(className) node.className=className;
  return node;
}

function fillForm(form,values) {
  for(const [key,value] of Object.entries(values)){
    const input=form.elements.namedItem(key);
    if(input)input.value=value;
  }
}

async function api(path,payload) {
  const headers={};
  if(organizer) headers["X-Organizer"]=organizer;
  const options={headers,cache:"no-store"};
  if(payload!==undefined) {
    headers["Content-Type"]="application/json";
    options.method="POST";
    options.body=JSON.stringify(payload);
  }
  let response;
  try {
    response=await fetch("/api/"+path,options);
  } catch {
    throw Error(hosted?"服务连接中断，请刷新页面并核对登录状态。":"本机服务连接中断，请检查服务后再试。");
  }
  const result=await response.json();
  if(!response.ok) throw Error(result.error || "操作失败，请刷新重试。");
  const image=result.event?.poster?.image;
  if(image && !artCache.has(image)) {
    try {await loadArt(image);}
    catch {notify("配图暂不可用，正显示本地插画。请刷新后重试。",true);}
  }
  return result;
}

function notify(message,error=false) {
  clearTimeout(toastTimer);
  text("toast",message);
  $("toast").className=error?"error":"";
  $("toast").hidden=false;
  toastTimer=setTimeout(()=>{$("toast").hidden=true;},error?4500:2100);
}

async function action(fn) {
  if(busy) return;
  busy=true;
  try {await fn();}
  catch(err) {notify(err.message,true);}
  finally {busy=false;}
}

function confirmAction(question,detail,button) {
  const dialog=$("confirmBox");
  text("question",question);
  text("detail",detail);
  text("confirmAction",button);
  dialog.returnValue="";
  dialog.showModal();
  return new Promise(resolve=>dialog.onclose=()=>resolve(dialog.returnValue==="yes"));
}

function showPanel(name) {
  activePanel=name;
  document.querySelectorAll(".panel").forEach(panel=>panel.hidden=panel.id!==name);
  document.querySelectorAll(".step").forEach(button=>{
    if(button.dataset.panel===name) button.setAttribute("aria-current","page");
    else button.removeAttribute("aria-current");
  });
  if(name==="review")document.body.classList.add("print-summary");
  else document.body.classList.remove("print-summary");
  if(document.activeElement===document.body || document.activeElement.closest(".panel[hidden]")) {
    document.querySelector(".step[aria-current]").focus({preventScroll:true});
  }
  window.scrollTo(0,0);
}

function metric(container, pairs) {
  container.replaceChildren();
  for(const [label,value] of pairs) {
    const node=el("div");
    node.append(el("span",label),el("strong",value));
    container.append(node);
  }
}

const fieldNames={theme:"主题",venue:"地点",start:"时间",duration:"时长",capacity:"名额",budget:"预算",owner:"负责人"};
let beforeBrief=null, generatingArt=false;

function report(id,message,error=false) {
  text(id,message);
  $(id).classList.toggle("error",error);
}

function briefMode() {
  const cloud=$("briefMode").value==="cloud";
  text("briefHint",cloud
    ? state.text_model+" · 仅发送这段文字，按次消耗额度。只填公开活动和代称，勿填报名资料。"
    : "本地规则 · 用《》标出主题，支持日期、时长、名额、预算和负责人。"+(state.cloud_enabled?"":" 云端 AI 未启用。"));
  text("parseBrief",cloud?"AI 整理到表单 ↓":"整理到表单 ↓");
}

function clearBrief() {
  beforeBrief=null;
  $("briefResult").hidden=$("undoBrief").hidden=true;
  $("briefResult").open=false;
  text("briefJson","");
  report("briefStatus","");
  for(const field of $("planForm").elements)field.classList.remove("inferred","unresolved");
}

function configureDraft() {
  clearBrief();
  const legacy=!Object.hasOwn(state,"image_model");
  $("briefForm").hidden=legacy;
  $("artPrompt").closest(".art-editor").hidden=legacy;
  $("brief").value="";
  $("briefCloud").disabled=!state.cloud_enabled;
  text("briefCloud",state.cloud_enabled?"云端 AI":"云端 AI（未启用）");
  $("briefMode").value=state.cloud_enabled?"cloud":"local";
  briefMode();
  const poster=state.event.poster;
  $("artPrompt").value="武汉江岸，「"+state.event.theme+"」，以活动主题为主体，复古丝网印刷风格，横向构图，画面中心突出主体，不含文字、标志和水印。";
  $("makeArt").disabled=generatingArt || !state.image_model;
  text("artHint",state.image_model ? state.image_model+" · 仅发送画面描述。每次生成 1 张，消耗额度。请勿填写个人资料。"
    : "当前使用本地插画。通过统一入口启用云端后可用 qwen-image-3.0-pro 生成配图。");
  report("artStatus",poster.image?"已使用 AI 生成配图。":"");
}

async function parseBrief() {
  const form=$("planForm"), mode=$("briefMode").value;
  const description=$("brief").value.trim();
  if(!description)return report("briefStatus","请先填写活动描述。",true);
  const event=state.event.id;
  const saved=formData(form);
  $("parseBrief").disabled=$("brief").readOnly=$("briefMode").disabled=$("briefExample").disabled=true;
  text("parseBrief","正在整理…");
  report("briefStatus",mode==="cloud"?"等待文字模型返回标准字段…":"正在提取活动字段…");
  try {
    const result=await api("parse",{event,description,mode});
    if(event!==state.event.id)return;
    if(JSON.stringify(saved)!==JSON.stringify(formData(form)))throw Error("表单刚刚已被修改，未覆盖内容，请重新整理。");
    const {fields,invalid,source}=result;
    if(!Object.keys(fields).length)throw Error("没有可用字段，请检查"+invalid.map(k=>fieldNames[k]).join("、")+"的格式或范围。");
    clearBrief();
    beforeBrief=saved;
    fillForm(form,fields);
    updateMode();
    const missing=[];
    for(const key of Object.keys(fieldNames)) {
      const found=Object.hasOwn(fields,key);
      form.elements[key].classList.add(found?"inferred":"unresolved");
      if(!found && !invalid.includes(key))missing.push(fieldNames[key]);
    }
    const resultText=[source+" 已整理 "+(Object.keys(fieldNames).length-missing.length-invalid.length)+" 项，核对后再生成方案。"];
    if(invalid.length)resultText.push("格式或范围错误，保留原值："+invalid.map(k=>fieldNames[k]).join("、")+"。");
    if(missing.length)resultText.push("未提取，沿用表单："+missing.join("、")+"。");
    report("briefStatus",resultText.join(" "),!!invalid.length);
    text("briefJson",JSON.stringify(fields,null,2));
    $("briefResult").hidden=$("undoBrief").hidden=false;
  } catch(error) {
    report("briefStatus",error.message,true);
  } finally {
    $("parseBrief").disabled=$("brief").readOnly=$("briefMode").disabled=$("briefExample").disabled=false;
    briefMode();
  }
}

async function makeArt() {
  if(generatingArt || !state.image_model)return;
  const prompt=$("artPrompt").value.trim();
  if(!prompt)return report("artStatus","请先描述想要的画面。",true);
  const event=state.event.id;
  generatingArt=true;
  $("makeArt").disabled=$("artPrompt").readOnly=$("artExample").disabled=$("localArt").disabled=true;
  $("savePoster").disabled=$("download").disabled=true;
  text("makeArt","正在生成…");
  report("artStatus","正在绘制 1 张配图，可能需要几分钟。请勿重复提交。");
  try {
    const result=await api("poster-image",{event,prompt});
    if(event!==state.event.id)return;
    await loadArt(result.image);
    if(event!==state.event.id)return;
    $("posterForm").elements.image.value=result.image;
    drawDraft();
    report("artStatus","新配图已预览。保存海报后，报名页才会更新。");
    if(innerWidth<=740)$("posterCanvas").scrollIntoView({block:"center"});
  } catch(error) {
    if(event===state.event.id)report("artStatus",error.message,true);
  } finally {
    generatingArt=false;
    $("makeArt").disabled=!state.image_model;
    $("artPrompt").readOnly=$("artExample").disabled=$("localArt").disabled=false;
    $("savePoster").disabled=$("download").disabled=false;
    text("makeArt","AI 生成配图");
  }
}

function initAssistant() {
  $("briefMode").onchange=briefMode;
  $("briefExample").onclick=()=>{
    $("brief").value="明天下午2点在汉口江滩举办《江滩摄影漫步》，90分钟，限20人，预算240元，由小林负责。";
    $("brief").focus();
  };
  $("briefForm").onsubmit=event=>{
    event.preventDefault();
    action(parseBrief);
  };
  $("undoBrief").onclick=()=>{
    if(!beforeBrief)return;
    fillForm($("planForm"),beforeBrief);
    clearBrief();
    updateMode();
    report("briefStatus","已恢复整理前的表单。");
  };
  $("artExample").onclick=()=>{
    $("artPrompt").value="武汉江滩，江风拂过芦苇，蓝色丝网印刷海报。";
    $("artPrompt").focus();
  };
  $("makeArt").onclick=makeArt;
  $("localArt").onclick=()=>{
    $("posterForm").elements.image.value="";
    drawDraft();
    report("artStatus",state.event.poster.image?"已预览本地插画，保存后生效。":"已恢复本地插画。");
  };
}

function planInfo(e) {
  text("planTitle",e.theme);
  text("eventMeta",times(e)+"　｜　"+e.venue+"　｜　免费 · "+e.capacity+" 人");
  text("team","统筹 · "+e.owner);
  $("craftNotice").hidden=!e.craft_note;
  text("craftNote",e.craft_note);
  $("agenda").replaceChildren();
  for(const item of e.agenda) {
    const row=el("div",undefined,"slot");
    const description=el("div",item.name);
    description.append(el("small",item.owner+" · "+item.minutes+" 分钟"));
    row.append(el("time",item.start.slice(11)+" – "+item.end.slice(11)),description);
    $("agenda").append(row);
  }
  text("total",money(e.budget));
  $("budgetLines").replaceChildren();
  for(const [label,value] of [[e.supplies+" · "+e.capacity+" 份 × "+money(e.material_unit),e.materials],["机动预留",e.reserve]]){
    const row=el("div");
    row.append(el("span",label),el("b",money(value)));
    $("budgetLines").append(row);
  }
  $("requirements").replaceChildren(...e.requirements.map(item=>el("li",item)));
  text("publicity",e.publicity);
  $("cloudOption").disabled=!state.cloud_enabled || $("planForm").elements.craft.value==="custom";
  text("cloudOption",state.cloud_enabled?"SAIG 云端 AI · 仅文案":"SAIG 云端 AI（未启用）");
  const link=location.origin+"/?event="+encodeURIComponent(e.id);
  const draft=state.phase==="draft";
  $("shareLink").value=draft?"":link;
  $("publicLink").href=link;
  $("posterJoin").href=link;
  if(hosted){
    $("shareLink").parentElement.hidden=$("copyLink").parentElement.hidden=$("publicLink").hidden=draft;
    text("linkHint",draft?"此页是样例草稿，请在活动策划中发布后再分享。":"仅受邀参与者账号可报名。换场后请重新复制链接。");
  }
  compose($("thumbnail"),e,e.poster);
}

function drawDraft() {
  const draft=formData($("posterForm"));
  const changed=Object.keys(draft).some(k=>draft[k]!== (state.event.poster[k]??""));
  $("localArt").hidden=!draft.image;
  text("artCaption",draft.image ? (artCache.has(draft.image)?"AI 生成配图 · Qwen Image　/　本地文字排版":"AI 配图无法加载，显示本地插画。请刷新或恢复插画。"):"原创程序插画　/　本地文字排版");
  text("posterState",changed?"编辑预览 · 待保存":"已保存");
  compose($("posterCanvas"),state.event,draft);
}

function updateMode() {
  const form=$("planForm");
  const custom=form.elements.craft.value==="custom";
  $("customCraft").disabled=$("customCraft").hidden=!custom;
  if(custom)form.elements.mode.value="local";
  $("cloudOption").disabled=custom || !state.cloud_enabled;
  const current=form.elements.theme.value.trim()===state.event.theme && state.event.craft==="auto";
  form.elements.craft.options[0].textContent=current?"自动识别 · "+state.craft_options[state.event.process]:"按主题自动识别";
  const cloud=form.elements.mode.value==="cloud";
  const dirty=Object.entries(formData(form)).some(([k,v])=>k!=="mode" && String(state.event[k])!==v);
  form.classList.toggle("changed",dirty);
  let help="使用虚构样例，报名和提醒仅在本机演示。";
  if(custom)help="自填工艺仅在本机生成。请填写可公开的步骤和物料。";
  if(cloud)help="将向比赛服务提交主题、活动形式、时间、地点和名额。仅填写公开信息，生成会消耗额度。";
  text("modeHelp",(dirty?"有待生成的修改。":"")+help);
  text("generate",cloud?"生成方案并调用云端文案":"生成活动方案");
  if(hosted) {
    const locked=state.records.length>0 && state.phase!=="ended";
    $("generate").disabled=locked;
    text("generate",locked?"已有报名，场次已锁定":state.phase==="ended"?"归档并发布下一场":"发布活动并开放报名");
    text("modeHelp",locked?"本场已有报名，结束后可归档并发布下一场。":
      state.phase==="draft"?"当前为样例草稿。请填写实际主题、地点和负责人，确认未来的开场时间后发布。":
      "发布时间以北京时间为准。重新发布会更换报名链接。");
  }
}

function populateForms() {
  const form=$("planForm");
  const choices=Object.entries(state.craft_options).map(([key,label])=>new Option(label,key));
  form.elements.craft.replaceChildren(new Option("自动识别","auto"),...choices);
  form.reset();
  fillForm(form,{...state.event,mode:"local"});
  if(hosted&&state.phase==="draft")fillForm(form,{theme:"",venue:"",owner:""});
  fillForm($("posterForm"),{image:"",...state.event.poster});
  configureDraft();
  updateMode();
  $("signupForm").reset();
  $("findGuest").value=$("filterGuests").value=$("entry").value="";
  $("admitResult").hidden=true;
  $("reset").hidden=!!state.hosted;
  $("fillCapacity").parentElement.hidden=!!state.hosted;
  $("signup").classList.toggle("hosted",!!state.hosted);
  $("adminReceipt").hidden=true;
  delete $("adminReceipt").dataset.number;
  $("reviewForm").elements.feedback.value=state.feedback;
}

function redraw(next,force=false) {
  const old=state;
  state=next;
  const isNew=force || !old || old.event.id!==next.event.id;
  if(isNew) populateForms();
  else {
    const field=$("reviewForm").elements.feedback;
    if(field.value===old.feedback)field.value=next.feedback;
    const draft=formData($("posterForm"));
    if(Object.keys(draft).every(k=>draft[k]===(old.event.poster[k]??"")))fillForm($("posterForm"),{image:"",...next.event.poster});
  }
  text("clock",dateText(state.clock));
  $("workspace").dataset.phase=state.phase;
  text("phase",labels[state.phase]);
  text("publicLink",state.phase==="open"?"参与者报名 ↗":"参与者页面 ↗");
  text("modeBadge",state.event.mode+" · 虚构活动演示");
  if(hosted) {
    text("modeBadge",state.event.mode+" · 受邀报名");
    updateMode();
    if(isNew){
      $("archive").hidden=!state.history.length;
      $("pastEvent").replaceChildren(new Option("选择已结束的活动",""),
        ...state.history.map(e=>new Option(dateText(e.start)+" · "+e.theme,e.id)));
      $("pastSummary").replaceChildren();
    }
  }
  if(isNew || JSON.stringify(old.event)!==JSON.stringify(next.event)) {
    planInfo(state.event);
    drawDraft();
  }
  renderRoster();
  renderReview();
  if(state.phase!=="open") $("adminReceipt").hidden=true;
}

async function mutate(path,values={},resetForms=false) {
  const next=await api(path,{event:state.event.id,...values});
  redraw(next,resetForms);
}

async function refreshAdmin() {
  const before=state;
  const next=await api("state");
  if(before===state && JSON.stringify(next)!==JSON.stringify(state))redraw(next);
}

function backgroundRefresh(task) {
  if(busy || document.hidden || $("confirmBox").open)return;
  task().catch(err=>notify(err.message,true));
}

function registration(form) {
  return {...formData(form),consent:form.elements.consent.checked};
}

function registrationButton(form,phase,remaining) {
  const button=form.querySelector('button[type="submit"]');
  button.disabled=phase!=="open";
  button.textContent=button.disabled?"报名已结束":remaining?"确认报名":"加入候补";
}

function populateGuest(form) {
  const n=publicEvent===null ? state.records.length+1 : Math.floor(10000+Math.random()*90000);
  fillForm(form,{alias:"体验者 "+n,contact:"u"+n+"@example.invalid"});
  form.elements.consent.checked=false;
}

async function cancelRow(row) {
  if(!await confirmAction("取消这份报名？",row.alias+" 的本场报名将取消。确认名额会按候补顺序递补。","确认取消"))return;
  const prior=state.records.find(r=>r.status==="waiting");
  await mutate("cancel",{number:row.number});
  $("adminReceipt").hidden=true;
  notify(row.status==="confirmed"&&prior?"已取消，"+prior.alias+" 已递补。":"已取消报名。");
}

function renderRoster() {
  const s=state.stats;
  text("planAttendance","确认 "+s.confirmed+" / "+state.event.capacity+" 人 · 候补 "+s.waiting+" 人");
  if($("adminReceipt").dataset.number) {
    const last=state.records[Number($("adminReceipt").dataset.number)-1];
    if(last)text("adminReceipt","最近提交 #"+last.number+" · "+last.alias+" · "+statusLabels[last.status]);
  }
  metric($("signupStats"),[["已确认",s.confirmed],["剩余名额",s.remaining],["候补",s.waiting],["已取消",s.canceled]]);
  $("admit").hidden=state.phase!=="active";
  if($("admit").hidden) $("admitResult").hidden=true;
  const query=$("findGuest").value.trim().toLowerCase(), filter=$("filterGuests").value;
  const table=$("roster");
  const rows=document.createDocumentFragment();
  let queue=0;
  for(const row of state.records) {
    const tr=el("tr");
    const status=el("td");
    const options=el("td");
    let label=statusLabels[row.status];
    if(row.checked) label="已签到";
    else if(row.status==="confirmed" && row.promoted)label="递补确认";
    else if(row.status==="waiting")label="候补第 "+(++queue)+" 位";
    const group=row.checked?"checked":row.status==="confirmed"?"pending":row.status;
    if(filter && group!==filter)continue;
    const match=/^#?\d+$/.test(query)?row.number===Number(query.replace("#","")):row.alias.toLowerCase().includes(query);
    if(!match)continue;
    status.append(el("span",label,"pill "+row.status));
    if(row.status!=="canceled" && state.phase==="open") {
      const button=el("button","取消","danger");
      button.onclick=()=>action(()=>cancelRow(row));
      options.append(button);
    } else if(row.status==="confirmed" && !row.checked && state.phase==="active") {
      const button=el("button","签到");
      button.onclick=()=>action(async()=>{
        await mutate("checkin",{number:row.number});
        notify(row.alias+" 已签到。");
      });
      options.append(button);
    } else options.textContent="—";
    tr.append(el("td","#"+String(row.number).padStart(3,"0")),el("td",row.alias),status,options);
    rows.append(tr);
  }
  const count=rows.childElementCount;
  table.replaceChildren(rows);
  text("rosterCount",count+" / "+state.records.length+" 条");
  $("emptyRoster").hidden=!!count;
  text("emptyRoster",state.records.length?"没有匹配的报名，请调整筛选。":"暂无报名。可打开参与者报名页。");
  registrationButton($("signupForm"),state.phase,s.remaining);
  $("fillDemo").disabled=$("fillCapacity").disabled=state.phase!=="open";
  text("rosterHint",state.phase==="active"?"已到场 "+s.checked+" 人，待签到 "+(s.confirmed-s.checked)+" 人。":
    state.phase==="ended"?"活动已结束，名单和签到已锁定。":"当前按报名顺序排列。开场后可在名单签到。");
}

function renderReview() {
  const s=state.stats,e=state.event,ended=state.phase==="ended";
  metric($("reviewStats"),[["有效报名",s.confirmed],["已签到",s.checked],["到场率",s.confirmed?s.attendance_rate+"%":"—"],["提醒记录",state.reminders.length]]);
  const due=new Date(e.start+"Z").getTime()-86400000;
  const trigger=new Date(due).toISOString().slice(0,16);
  text("reviewClock",(hosted?"北京时间 ":"模拟时间 ")+dateText(state.clock)+" · "+labels[state.phase]);
  $("remind").disabled=state.clock>=trigger;
  text("remind",state.clock>=trigger?"提醒时间已到 · "+trigger.slice(5).replace("T"," "):"推进至开场前 24 小时 · "+trigger.slice(5).replace("T"," "));
  $("start").disabled=state.phase!=="open";
  $("finish").disabled=state.phase!=="active";
  $("toCheckin").hidden=state.phase!=="active";
  text("reminderCount",state.reminders.length+" 条 · 外发 0 条");
  $("reminders").replaceChildren();
  for(const item of state.reminders) {
    const row=el("article");
    const canceled=state.records[item.number-1].status==="canceled";
    row.append(el("b",item.alias+" · "+dateText(item.time)+(canceled?"（已退订）":"")),el("p",item.message));
    $("reminders").append(row);
  }
  if(!state.reminders.length)$("reminders").append(el("p",s.confirmed?(hosted?"提醒时间为 "+dateText(trigger)+"。":"等待模拟时钟到达提醒时间。"):"还没有确认报名。","empty"));
  text("reviewPhase",ended?(hosted?"活动已结束":"模拟活动已结束"):"实时预览");
  const doc=$("summaryDocument");
  doc.classList.toggle("compact",state.feedback.length>220 || e.theme.length>32 || e.venue.length>42);
  const numbers=el("div");
  numbers.id="summaryNumbers";
  metric(numbers,[["确认报名",s.confirmed],["到场",s.checked],["到场率",s.confirmed?s.attendance_rate+"%":"—"],["候补",s.waiting]]);
  const promoted=state.records.filter(r=>r.promoted).length;
  const suggestion=!s.confirmed?"尚无确认报名，建议提前安排招募和候补转正时点。":
    s.waiting?"仍有候补需求，下次可评估增开同主题场次。":
    s.checked<s.confirmed?"可提前征集到场意向，让候补者有更充足的准备时间。":"可保留本场规模并收集匿名作品反馈。";
  doc.replaceChildren(el("small","江岸有约　/　"+(ended?(hosted?"活动小结":"活动小结 · 模拟数据"):"活动预览 · 尚未结束")),
    el("h3",e.theme),el("p",times(e)+"　｜　"+e.venue),numbers,
    el("h4","计划与经费"),el("p",e.agenda.map(item=>item.name+"（"+item.minutes+" 分钟）").join(" → ")),
    el("p","计划预算 "+money(e.budget)+"，其中物料 "+money(e.materials)+"，机动 "+money(e.reserve)+"。"),
    el("h4","报名与提醒"),el("p","累计报名 "+state.records.length+" 次，取消 "+s.canceled+" 次，候补递补 "+promoted+" 次。"+(hosted?"站内提醒 ":"站内模拟提醒 ")+state.reminders.length+" 条，外发 0 条。"),
    el("h4","组织者回顾"),el("p",state.feedback || (ended?"本场未填写回顾。":"结束后可补充作品成果和现场观察。")),
    el("h4","下次安排"),el("p",ended?suggestion:"活动结束后将依据报名和签到数据生成建议。"));
  if(!doc.classList.contains("compact")) {
    const art=artwork(e.poster);
    if(artCache.has(e.poster.image))doc.querySelector("small").textContent+=" · AI 生成配图";
    art.id="printArt";
    doc.prepend(art);
  }
  $("reviewForm").elements.feedback.disabled=!ended;
  $("reviewForm").querySelector("button").disabled=$("printReview").disabled=$("saveReview").disabled=!ended;
}

function download(blob,filename) {
  const link=el("a");
  link.href=URL.createObjectURL(blob);
  link.download=filename;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}

// Calendar exports use UTC instants for a Wuhan event. Fold lines by UTF-8 octets.
function calendarFile(e) {
  const utc=date=>date.toISOString().replace(/[-:]/g,"").slice(0,15)+"Z";
  const local=value=>utc(new Date(value+":00+08:00"));
  const escape=value=>value.replace(/\\/g,"\\\\").replace(/\r\n?|\n/g,"\\n").replace(/[,;]/g,"\\$&");
  const encoder=new TextEncoder();
  const fold=line=>{
    let result="",length=0;
    for(const ch of line) {
      const size=encoder.encode(ch).length;
      if(length+size>75){result+="\r\n ";length=1;}
      result+=ch;
      length+=size;
    }
    return result;
  };
  const lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//JiangAn//Event 24//ZH","BEGIN:VEVENT",
    "UID:"+e.id+"@jiang-an.invalid","DTSTAMP:"+utc(new Date()),"DTSTART:"+local(e.start),
    "DTEND:"+local(e.end),"SUMMARY:"+escape(e.theme),"LOCATION:"+escape(e.venue),
    "END:VEVENT","END:VCALENDAR",""];
  download(new Blob([lines.map(fold).join("\r\n")],{type:"text/calendar;charset=utf-8"}),"江岸有约.ics");
}

function exportDocument(isPlan) {
  const body=el("main");
  let title="活动小结";
  if(isPlan) {
    title="活动执行方案";
    body.append(el("small","江岸有约 · "+(hosted?labels[state.phase]:"虚构活动样例")+"　/　"+state.event.mode),
      el("h1",state.event.theme),el("p",$("eventMeta").textContent));
    const plan=$("planResult").cloneNode(true);
    plan.querySelectorAll("button,.heading,#craftNotice").forEach(n=>n.remove());
    body.append(plan);
  } else {
    const summary=$("summaryDocument").cloneNode(true);
    summary.querySelector("canvas")?.remove();
    body.append(summary);
  }
  const css="body{max-width:720px;margin:36px auto;padding:0 20px;color:#153f3d;font:15px/1.65 sans-serif;overflow-wrap:anywhere}main{border-top:4px solid;padding-top:22px}h1,h3,h4{margin:16px 0 6px}#summaryDocument h3{font-size:25px}.title-line,.slot,#summaryNumbers,#budgetLines div{display:flex;justify-content:space-between;align-items:baseline;gap:14px}.slot{justify-content:flex-start;margin-bottom:7px}.slot small{display:block;color:#48635d}.slot time{min-width:100px}#summaryNumbers{border-block:1px solid #acc2b8;padding:16px 0}#summaryNumbers strong{font-size:23px;display:block}.copy{white-space:pre-line}p{margin:5px 0 12px}@media screen and (max-width:500px){#summaryNumbers{display:grid;grid-template-columns:1fr 1fr}.slot time{min-width:82px;font-size:13px}}@page{size:A4;margin:17mm}@media print{body{margin:0;padding:0;font-size:13px}}";
  const html='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title><style>'+css+'</style><body>'+body.outerHTML+'</body></html>';
  download(new Blob([html],{type:"text/html;charset=utf-8"}),title+".html");
}

async function copyText(value) {
  try {
    await navigator.clipboard.writeText(value);
    notify("已复制。");
  } catch {
    const field=el("textarea");
    field.value=value;
    document.body.append(field);
    field.select();
    const ok=document.execCommand("copy");
    field.remove();
    notify(ok?"已复制。":"请选中文字后手动复制。",!ok);
  }
}

async function saveDraft() {
  const form=$("posterForm");
  if(!form.reportValidity())return false;
  if(generatingArt)return false;
  if(form.elements.image.value)await loadArt(form.elements.image.value);
  await mutate("poster",formData(form));
  report("artStatus",state.event.poster.image?"AI 配图已保存并同步到报名页。":"");
  fillForm(form,state.event.poster);
  drawDraft();
  return true;
}

async function saveReview() {
  const input=$("reviewForm").elements.feedback;
  if(input.value!==state.feedback)await mutate("review",{feedback:input.value});
  input.value=state.feedback;
}

async function initAdmin() {
  redraw(await api("state"));
  if(hosted)$("pastEvent").onchange=()=>action(async()=>{
    const id=$("pastEvent").value;
    $("pastSummary").replaceChildren();
    if(!id)return;
    const past=await api("history?event="+encodeURIComponent(id));
    if(id!==$("pastEvent").value)return;
    $("pastSummary").append(el("p",past.event.venue+" · 确认 "+past.stats.confirmed+" 人，签到 "+past.stats.checked+" 人。"),
      el("p",past.feedback||"未填写复盘。"),
      ...past.records.map(row=>el("p","#"+row.number+" · "+row.alias+" · "+(row.checked?"已签到":statusLabels[row.status]))));
  });
  $("workspace").hidden=false;
  initAssistant();
  document.querySelectorAll("[data-panel]").forEach(button=>button.onclick=()=>{
    showPanel(button.dataset.panel);
    backgroundRefresh(refreshAdmin);
  });
  $("sampleFields").onclick=()=>{
    clearBrief();
    fillForm($("planForm"),sample);
    updateMode();
    notify("已填入样例，点击生成后生效。");
  };
  $("reset").onclick=()=>action(async()=>{
    if(!await confirmAction("恢复初始样例？","当前活动、报名、站内提醒和复盘会一起清空。","重置样例"))return;
    await mutate("reset",{},true);
    showPanel("plan");
    notify("已重置为初始样例。");
  });
  $("changeCraft").onclick=()=>{
    const select=$("planForm").elements.craft;
    select.scrollIntoView({block:"center"});
    select.focus({preventScroll:true});
  };
  $("planForm").oninput=event=>{
    const form=event.currentTarget;
    if(beforeBrief) {
      beforeBrief=null;
      $("undoBrief").hidden=true;
      report("briefStatus","表单已手动修改，生成时以表单为准。");
    }
    event.target.classList.remove("inferred","unresolved");
    if(event.target===form.elements.theme && state.event.craft!=="auto" &&
       form.elements.craft.value===state.event.craft && form.elements.theme.value!==state.event.theme) {
      form.elements.craft.value="auto";
    }
    updateMode();
  };
  $("planForm").onsubmit=event=>{
    event.preventDefault();
    action(async()=>{
      const payload=formData($("planForm"));
      for(const key of ["duration","capacity","budget"])payload[key]=Number(payload[key]);
      if(hosted){
        const archive=state.phase==="ended" && (state.records.length || state.feedback);
        if(!await confirmAction(archive?"归档并发布下一场？":"确认发布活动？",
          (archive?"历史名单和复盘可在提醒与复盘中查阅。":"")+payload.theme+" · "+dateText(payload.start)+" · "+payload.venue+"。发布后受邀账号可以报名，旧链接将失效。","确认发布"))return;
        payload.archive=!!archive;
      }else if(state.records.length || state.phase!=="open" || state.feedback) {
        if(!await confirmAction("开始新活动？","这会清空当前活动的报名、提醒和复盘，并更换报名链接。","生成新活动"))return;
        payload.replace=true;
      }
      $("generate").disabled=true;
      text("generate","正在生成…");
      try {
        await mutate("generate",payload,true);
        notify(state.event.craft_note || "已更新方案、文案、海报与报名页。");
        if(innerWidth<741)$("planResult").scrollIntoView();
      } finally {
        $("generate").disabled=false;
        updateMode();
      }
    });
  };
  $("savePlan").onclick=()=>exportDocument(true);
  $("posterForm").oninput=drawDraft;
  $("posterForm").onsubmit=event=>{
    event.preventDefault();
    action(async()=>{if(await saveDraft())notify("海报已保存。");});
  };
  $("download").onclick=()=>action(async()=>{
    if(!await saveDraft())return;
    $("posterCanvas").toBlob(blob=>download(blob,"江岸有约-活动海报.png"),"image/png");
  });
  $("copyLink").onclick=()=>copyText($("shareLink").value);
  $("copyText").onclick=()=>copyText(state.event.publicity);
  $("fillDemo").onclick=()=>populateGuest($("signupForm"));
  $("signupForm").onsubmit=event=>{
    event.preventDefault();
    action(async()=>{
      const form=$("signupForm");
      const result=await api("register",{event:state.event.id,...registration(form)});
      await refreshAdmin();
      $("adminReceipt").dataset.number=String(result.receipt.number);
      text("adminReceipt","刚提交 #"+result.receipt.number+" · "+result.receipt.alias+" · "+statusLabels[result.receipt.status]);
      $("adminReceipt").hidden=false;
      form.reset();
    });
  };
  $("fillCapacity").onclick=()=>action(async()=>{
    await mutate("fill");
    notify("已补齐名额并新增 1 位候补。");
  });
  $("refreshRoster").onclick=()=>action(refreshAdmin);
  $("findGuest").oninput=$("filterGuests").onchange=renderRoster;
  $("entry").oninput=()=>{$("admitResult").hidden=true;};
  $("admit").onsubmit=event=>{
    event.preventDefault();
    action(async()=>{
      const input=$("entry");
      try {
        const result=await api("checkin",{event:state.event.id,entry_code:input.value});
        redraw(result);
        const row=state.records.find(r=>r.number===result.checked_number);
        text("admitResult","#"+row.number+" · "+row.alias+" 已签到。已到场 "+state.stats.checked+" 人。");
        input.value="";
      } catch(err) {
        text("admitResult",err.message+" 如结果不明，请刷新名单核对。");
      }
      $("admitResult").hidden=false;
      input.select();
    });
  };
  for(const [id,target] of [["remind","reminder"],["start","start"],["finish","end"]]) {
    $(id).onclick=()=>action(async()=>{
      const s=state.stats;
      if(target==="end" && !await confirmAction("结束并锁定签到？","已签到 "+s.checked+" / "+s.confirmed+" 人，结束后只能编辑复盘意见。","结束活动"))return;
      await mutate("advance",{target});
      notify(target==="start"?"已开场，请前往名单签到。":"已更新模拟时钟。");
    });
  }
  $("reviewForm").onsubmit=event=>{
    event.preventDefault();
    action(async()=>{await saveReview();notify("复盘已保存。");});
  };
  $("saveReview").onclick=()=>action(async()=>{await saveReview();exportDocument(false);});
  $("printReview").onclick=()=>action(async()=>{await saveReview();window.print();});
  window.addEventListener("focus",()=>backgroundRefresh(refreshAdmin));
  setInterval(()=>{
    if(!document.hidden && ["plan","signup","review"].includes(activePanel))backgroundRefresh(refreshAdmin);
  },3000);
}

function drawPublicPoster(e) {
  compose($("publicPoster"),e,e.poster);
  $("mobileArt").replaceChildren(artwork(e.poster));
  $("publicArtLabel").hidden=!artCache.has(e.poster.image);
  if($("posterDialog").open)$("largePoster").src=$("publicPoster").toDataURL();
}

function renderPublic(result) {
  const e=state.event;
  const {phase,remaining}=result||state;
  text("publicTitle",e.theme);
  text("publicTime",times(e));
  text("publicVenue",e.venue);
  text("publicTerms","限 "+e.capacity+" 人 · 免费参加，满额候补");
  const pitch=e.publicity.split("\n")[0];
  const title="「"+e.theme+"」";
  text("publicCopy",e.mode.includes("AI")?"AI 招募文案 · "+e.publicity:
    pitch.startsWith(title)?pitch.slice(title.length):pitch);
  let badge=remaining?"还剩 "+remaining+" 个名额":"已满员 · 可候补";
  if(result?.status==="confirmed")badge=remaining?"已留位 · 还剩 "+remaining+" 个名额":"已为你保留名额";
  if(result?.status==="waiting")badge="已进入候补队列";
  if(result?.status==="canceled")badge="已取消 · 已退订";
  text("publicAvailability",phase==="open"?badge:labels[phase]);
  $("publicForm").hidden=!!result || phase!=="open" || (hosted&&!state.guest);
  if(hosted&&!state.guest){
    text("participantTag","工作人员预览");
    text("participantNotice","仅受邀参与者可报名，请将本场链接分享给参与者。");
  }
  $("publicReceipt").hidden=!result;
  $("admission").hidden=!result?.entry_code;
  text("entryCode",result?.entry_code||"");
  $("calendar").hidden=result?.status!=="confirmed" || phase==="ended";
  registrationButton($("publicForm"),phase,remaining);
  if(!result)return;
  const canceled=result.status==="canceled";
  const status=result.position?"候补第 "+result.position+" 位":statusLabels[result.status];
  text("receiptDetails","报名序号 #"+String(result.number).padStart(3,"0")+" · "+status+(result.checked?" · 已签到":"")+"\n"+result.alias);
  const messages=$("receiptMessages");
  messages.replaceChildren();
  for(const item of result.messages) messages.append(el("p",(hosted?"站内提醒 · ":"站内模拟提醒 · ")+dateText(item.time)+"\n"+item.message,"copy"));
  if(!result.messages.length) {
    text("receiptMessages",canceled?"已经退订本场提醒。":phase!=="open"?"报名已关闭。":result.position?
      "有空位时会按顺序递补，确认后将收到本场站内提醒。":"开场前 24 小时将在这里显示本场提醒。");
  }
  $("withdraw").hidden=canceled || phase!=="open";
  $("refreshReceipt").hidden=canceled;
  $("rejoin").hidden=!canceled || phase!=="open";
}

function expire(message) {
  if(!hosted)sessionStorage.removeItem(receiptKey);
  $("publicForm").hidden=$("publicReceipt").hidden=true;
  text("publicAvailability","链接已失效");
  text("publicTitle","本场报名已关闭");
  $("publicMeta").hidden=$("viewPoster").hidden=$("publicArtLabel").hidden=true;
  if($("posterDialog").open)$("posterDialog").close();
  text("publicCopy",message);
  $("publicPoster").hidden=$("mobileArt").hidden=true;
}

async function refreshPublic() {
  try {
    const token=receiptToken,previous=state;
    const next=await api("public?event="+encodeURIComponent(publicEvent));
    const result=hosted?next.receipt:token ? await api("receipt",{event:publicEvent,token}) : null;
    if(token!==receiptToken||previous!==state)return;
    if(JSON.stringify(state.event.poster)!==JSON.stringify(next.event.poster))drawPublicPoster(next.event);
    state=next;
    renderPublic(hosted&&result?.status==="canceled"&&result.number===rejoinNumber?null:result);
  } catch(err) {
    if(err.message.includes("活动已更新")||err.message.includes("回执无效"))expire(err.message);
    else throw err;
  }
}

function participantLayout() {
  $("calendar").onclick=()=>calendarFile(state.event);
  $("nav").hidden=$("tools").hidden=$("footerGuide").hidden=true;
  $("publicPage").hidden=$("participantTag").hidden=false;
  $("viewPoster").onclick=()=>{
    $("largePoster").src=$("publicPoster").toDataURL();
    $("posterDialog").showModal();
  };
  $("closePoster").onclick=()=>$("posterDialog").close();
  $("posterDialog").onclose=()=>$("largePoster").removeAttribute("src");
  $("publicForm").oninput=()=>{$("signupError").hidden=true;};
  $("publicForm").onreset=()=>{$("signupError").hidden=true;};
}

function joinFromForm(register) {
  action(async()=>{
    const submit=$("publicForm").querySelector('button[type="submit"]');
    $("signupError").hidden=true;
    submit.disabled=true;
    try {
      await register();
      $("receiptHeading").focus();
    } catch(error) {
      text("signupError",error.message);
      $("signupError").hidden=false;
      throw error;
    } finally {
      if(!$("publicForm").hidden)submit.disabled=false;
    }
  });
}

async function initUser() {
  participantLayout();
  const form=$("publicForm");
  $("guestFields").hidden=$("guestFields").disabled=true;
  $("userHeading").hidden=false;
  const path="users/"+userCode;
  let rejoining=false;
  function updateUser(next) {
    const changedEvent=state?.event.id!==next.event.id;
    const changedReceipt=state?.receipt?.number!==next.receipt?.number;
    if(changedEvent || changedReceipt) {
      rejoining=false;
      form.reset();
      if($("confirmBox").open)$("confirmBox").close("cancel");
    }
    if(changedEvent || JSON.stringify(state.event.poster)!==JSON.stringify(next.event.poster)){
      drawPublicPoster(next.event);
    }
    state=next;
    text("participantTag","用户 "+userCode+" · "+state.alias);
    text("userHeading","以 "+userCode+" · "+state.alias+" 报名");
    text("participantNotice","同一编号共享本场回执。虚构用户仅用于本机演示，站内提醒不外发。");
    renderPublic(rejoining && state.receipt?.status==="canceled"?null:state.receipt);
  }
  async function refreshUser() {
    const previous=state;
    const next=await api(path);
    if(previous===state)updateUser(next);
  }
  async function change(actionName) {
    const payload={event:state.event.id,number:state.receipt?.number||0,action:actionName,
      consent:form.elements.consent.checked};
    try {
      updateUser(await api(path,payload));
    } catch(error) {
      await refreshUser();
      throw error;
    }
  }
  await refreshUser();
  form.onsubmit=event=>{
    event.preventDefault();
    joinFromForm(()=>change("join"));
  };
  $("refreshReceipt").onclick=()=>action(refreshUser);
  $("withdraw").onclick=()=>action(async()=>{
    if(await confirmAction("取消报名并退订？","释放本场名额或候补顺序，再次报名会重新排队。","确认取消"))await change("withdraw");
  });
  $("rejoin").onclick=()=>{
    rejoining=true;
    form.reset();
    renderPublic(null);
    form.elements.consent.focus();
  };
  window.addEventListener("focus",()=>backgroundRefresh(refreshUser));
  setInterval(()=>backgroundRefresh(refreshUser),1500);
}

async function initPublic() {
  participantLayout();
  if(!hosted)receiptToken=sessionStorage.getItem(receiptKey);
  try {
    state=await api("public?event="+encodeURIComponent(publicEvent));
  } catch(err) {expire(err.message);return;}
  drawPublicPoster(state.event);
  if(hosted)renderPublic(state.receipt);
  else await refreshPublic();
  $("autoParticipant").onclick=()=>{
    populateGuest($("publicForm"));
    $("signupError").hidden=true;
    $("publicForm").elements.consent.focus();
  };
  $("publicForm").onsubmit=event=>{
    event.preventDefault();
    joinFromForm(async()=>{
      const result=await api("register",{event:publicEvent,...registration($("publicForm"))});
      if(hosted){
        rejoinNumber=null;
        state={...state,receipt:result.receipt};
      }else{
        receiptToken=result.token;
        sessionStorage.setItem(receiptKey,receiptToken);
      }
      $("publicForm").reset();
      renderPublic(result.receipt);
    });
  };
  $("withdraw").onclick=()=>action(async()=>{
    if(!await confirmAction("取消报名并退订？","本次名额或候补顺序会释放。重新报名将按新的时间排队。","确认取消"))return;
    const result=await api("withdraw",{event:publicEvent,...(hosted?{number:state.receipt.number}:{token:receiptToken})});
    if(hosted)state={...state,receipt:result};
    renderPublic(result);
  });
  $("rejoin").onclick=()=>action(async()=>{
    if(hosted){
      rejoinNumber=state.receipt.number;
      $("publicForm").reset();
    }else{
      receiptToken=null;
      sessionStorage.removeItem(receiptKey);
    }
    await refreshPublic();
    $("publicForm").elements.alias.focus();
  });
  $("refreshReceipt").onclick=()=>action(refreshPublic);
  window.addEventListener("focus",()=>backgroundRefresh(refreshPublic));
  setInterval(()=>{
    if(!$("publicPoster").hidden)backgroundRefresh(refreshPublic);
  },2500);
}

if(publicEvent===null)document.title=(userCode?userCode+" 用户":"00 后台")+" · 江岸有约";
action(userCode?initUser:publicEvent===null?initAdmin:initPublic);

