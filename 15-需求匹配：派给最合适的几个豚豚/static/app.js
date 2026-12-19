"use strict";
const $ = id => document.getElementById(id);
const html = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));
const labels = {pending:"待回复", accept:"已接单", reject:"已拒绝", timeout:"已超时", cancelled:"已撤回"};
const states = {pending:"邀请中", accepted:"已接单", failed:"无人接单", cancelled:"已撤销", invalid:"条件不全"};
const fields = ["category","zone","start","end","radius","budget","deadline"];
const log = new Map();
const phone = matchMedia("(max-width: 840px)");
let data, active, draft, busy = false, previewVersion = 0;
let previewTimer, focusAfterRun;

async function api(path, body) {
  const response = await fetch("/api/" + path, body === undefined ? {} : {
    method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(body)
  });
  const obj = await response.json();
  if (!response.ok) throw new Error(obj.error || "服务暂不可用");
  return obj;
}

function showError(message = "") {
  $("alert").textContent = message;
  $("alert").classList.toggle("hidden", !message);
}

async function run(job) {
  if (busy) return;
  showError();
  const initiator = document.activeElement;
  busy = true;
  document.querySelector("main").inert = true;
  try {
    await job();
  } catch (err) {
    showError(err.message);
  } finally {
    busy = false;
    document.querySelector("main").inert = false;
    const target = focusAfterRun || initiator;
    if (target && (document.activeElement === document.body || document.activeElement === initiator)) {
      target.focus({preventScroll: !focusAfterRun});
    }
    focusAfterRun = null;
  }
}

function switchView(view) {
  document.querySelectorAll(".view").forEach(item => item.classList.toggle("hidden", item.id !== view+"-view"));
  document.querySelectorAll(".nav").forEach(item => {
    item.classList.toggle("active", item.dataset.view === view);
    item.setAttribute("aria-pressed", String(item.dataset.view === view));
  });
  if (view === "history") renderLog();
  showError();
  window.scrollTo(0,0);
}

function readForm() {
  return { ...Object.fromEntries(fields.map(key => [key,$(key).value])),
    priority:$("priority").value === "high", text:$("text").value };
}

function feedback(text, warning = false, invalid = []) {
  for (const id of ["text", ...fields, "priority"]) {
    $(id).setAttribute("aria-invalid", String(invalid.includes(id)));
  }
  $("parse-feedback").textContent = text;
  $("parse-feedback").classList.toggle("warning", warning);
}

function head(request) {
  return `${data.places[request.zone] || "待确认"} · ${request.category} · ${request.start}–${request.end}`;
}

function limits(request) {
  return [request.radius != null ? `${request.radius} 米内` : "距离不限",
    request.budget != null ? `最多 ${request.budget.toFixed(2)} 积分` : "积分不限",
    request.deadline ? `最晚 ${request.deadline}` : "",
    request.priority ? "仅高意愿" : ""].filter(Boolean).join(" · ");
}

function orderNumber(index) {
  return String(index + 1).padStart(2,"0");
}

function willingness(person) {
  return person.willingness === "优先" ? "高" : "一般";
}

function comparison(ranked) {
  const last = ranked[2], next = ranked[3];
  if (!next) return "只有名单中的人能全程参加、愿意接单，且满足距离和积分要求。";
  const left = last.name, right = next.name;
  if (last.score === next.score) {
    return left + " 与 " + right + " 同分，" +
      (last.distance === next.distance ? "距离相同，按编号排序。" : "前者距离更近，优先邀请。");
  }
  const factors = {distance:"距离",time:"时间",willingness:"意愿",credit:"信用"};
  const gains = Object.keys(factors).map(key => ({
    name:factors[key], delta:last.parts[key]-next.parts[key]
  })).sort((a,b)=>b.delta-a.delta);
  const best = gains[0];
  return `三人都能全程参加，匹配分排在前三。${left} 的${best.name}项比 ${right} 高 ${best.delta.toFixed(2)} 分，综合领先 ${(last.score-next.score).toFixed(2)} 分，排在第 3 位。`;
}

function fact(label, content, points) {
  const score = points === undefined ? "" : `<small>${points.toFixed(2)} 分</small>`;
  return `<div class="fact"><dt>${label}</dt><dd>${content}${score}</dd></div>`;
}

function candidateList(people, preview = false) {
  const headers = ["候选人","距离","空闲至","意愿","信用","期望积分","匹配分"];
  const rows = people.map((person,index)=>{
    const parts = preview ? {} : person.parts;
    return `<li class="${preview ? "suggestion" : "rank"}">
      <div class="person"><span class="number" aria-label="第 ${index+1} 名">${orderNumber(index)}</span>
        <div><strong>${person.name}</strong><small>${data.places[person.zone]}</small></div>
      </div>
      <dl class="facts">
        ${fact("距离", person.distance+" 米", parts.distance)}
        ${fact("空闲至", person.end, parts.time)}
        ${fact("意愿", willingness(person), parts.willingness)}
        ${fact("信用", person.credit ?? "暂无记录", parts.credit)}
        ${fact("期望积分", person.ask.toFixed(2)+" 积分")}
      </dl>
      <b class="score">${person.score.toFixed(2)}<small> 分</small></b>
    </li>`;
  }).join("");
  return `<div class="people-head" aria-hidden="true">${headers.map(label=>`<span>${label}</span>`).join("")}</div>
    <ol class="people" aria-label="${preview ? "首轮拟邀请人选" : "全部合格人选"}">${rows}</ol>`;
}

function renderRanking({ranked,excluded}) {
  $("ranking-panel").classList.remove("hidden");
  $("rank-count").textContent = `${ranked.length} 人合格 / ${excluded.length} 人排除`;
  $("ranking").innerHTML = ranked.length ? candidateList(ranked) :
    "<p>没有同时满足所有条件的候选人。</p>";
  $("exclude-title").textContent = `查看 ${excluded.length} 人未入选原因`;
  $("excluded").innerHTML = excluded.map(c => `<p><b>${c.name}</b><span>${html(c.reason)}</span></p>`).join("");
}

function showPreview(result) {
  const {ranked, request} = result;
  const count = Math.min(ranked.length,3);
  $("board-title").textContent = count ? `首轮拟邀请 ${count} 人` : "暂无合适人选";
  $("status").textContent = `${ranked.length} / ${data.candidates.length} 人符合条件`;
  $("preview").innerHTML = `<p class="task-line">${head(request)}</p>` +
    (count ? candidateList(ranked.slice(0,3),true) +
      `<div class="rationale"><b>${count===3 && ranked.length>3 ? "为什么先问这三位？" : "入选理由"}</b>
      <p>${comparison(ranked)}</p></div>` :
      "<p>可检查排除原因，或修改时间与范围。记录未接单时，邀请人数为 0。</p>") +
    `<a class="rank-jump" href="#ranking-title">${count ? "核对全部排名与分项" : "查看排除原因"} ↓</a>`;
  renderRanking(result);
  $("publish").innerHTML = count ? "确认并派单 <span>→</span>" : "记录未接单 · 0 人受邀";
  $("to-preview").textContent = count ? `查看首轮 ${count} 人及理由 ↓` : "查看未匹配原因 ↓";
  $("to-preview").classList.remove("hidden");
  $("publish").disabled = false;
}

function clearPreview() {
  ++previewVersion;
  $("board-title").textContent = "匹配预览";
  $("status").textContent = "尚未邀请";
  clearTimeout(previewTimer);
  $("ranking-panel").classList.add("hidden");
  $("to-preview").classList.add("hidden");
  $("publish").disabled = true;
  $("publish").innerHTML = "确认并派单 <span>→</span>";
  $("preview").innerHTML = '<p class="lead">先提取并核对条件，系统会在这里展示首轮名单和入选理由。</p>';
}

async function preview() {
  clearPreview();
  const version = previewVersion;
  campusMap($("zone").value,phone.matches);
  if (!draft || draft.blocked) return;
  if (!$("request-form").checkValidity()) {
    const missing = fields.filter(key=>!$(key).validity.valid);
    feedback("请核对" + missing.map(key=>$(key).parentElement.firstChild.textContent).join("、"),true,missing);
    return;
  }
  try {
    const result = await api("preview",readForm());
    if (version !== previewVersion) return;
    showPreview(result);
    if (!result.ranked.length) {
      feedback("无人满足全部条件，已停止派单。可调整条件或记录本次结果。",true);
    } else {
      feedback(draft.mode === "cloud" ? "云端已返回，结合本地约束生成预览，请核对。" :
        "本地规则已计算，请核对条件后派单。");
    }
  } catch (err) {
    if (version === previewVersion) {
      const form = readForm();
      const invalid = ["budget","radius","deadline"].filter(key=>
        draft[key] != null && draft[key] !== "" && (!form[key] ||
          (key === "deadline" ? form[key] > draft[key] : Number(form[key]) > draft[key])));
      if (form.start >= form.end || (form.deadline && form.end > form.deadline)) invalid.push("end");
      if (draft.priority && !form.priority) invalid.push("priority");
      feedback(err.message,true,invalid);
    }
  }
}

function invalidate() {
  draft = null;
  clearPreview();
  $("cloud-confirm").checked = false;
  $("request-form").reset();
  campusMap("",phone.matches);
  feedback("请点击「提取求助条件」更新匹配预览。");
}

async function extract() {
  clearPreview();
  $("request-form").reset();
  draft = null;
  feedback("正在解析求助…");
  try {
    draft = await api("parse",{text:$("text").value, mode:$("mode").value,
      synthetic_confirmed:$("cloud-confirm").checked});
  } catch (error) {
    feedback(error.message,true);
    return;
  }
  fields.forEach(key=>$(key).value = draft[key] ?? "");
  $("priority").value = draft.priority ? "high" : "any";
  campusMap(draft.zone,phone.matches);
  if (draft.blocked) {
    feedback(draft.issues.join("。"),true,["text"]);
    return;
  }
  if (draft.missing.length) {
    const missing = fields.filter(key=>$(key).required && !$(key).value);
    feedback("请补齐" + draft.missing.join("、") + "，再确认派单。",true,missing);
    focusAfterRun = $(missing[0]);
    return;
  }
  await preview();
}

async function sample(text) {
  $("text").value = text;
  $("mode").value = "local";
  $("cloud-confirm-wrap").classList.add("hidden");
  invalidate();
  await extract();
}

function roundHTML(state, round, interactive) {
  const pending = interactive && state.status === "pending" && round.number === state.rounds.length;
  const rows = round.invitees.map(invite=>{
    const c = state.ranked.find(item=>item.id === invite.id);
    const controls = pending && invite.response === "pending";
    return `<div class="candidate">
      <div class="line">
        <span class="number">${orderNumber(state.ranked.indexOf(c))}</span>
        <strong>${c.name}</strong><span class="tag ${invite.response}">${labels[invite.response]}</span>
        <b class="score">${c.score.toFixed(2)} 分</b>
      </div>
      <div class="detail-line"><span>距任务 ${c.distance} 米 · 空闲至 ${c.end}</span>
        <span>${willingness(c)}意愿 · 信用 ${c.credit ?? "暂无记录"}</span>
        <span>${c.ask.toFixed(2)} 积分</span></div>
      ${invite.reason ? `<p class="decision">模拟理由 · ${html(invite.reason)}</p>` : ""}
      ${controls ? `<div class="reply" role="group" aria-label="模拟 ${c.name} 应答">
        <button data-response="timeout" data-candidate="${c.id}" data-round="${round.number}">超时</button>
        <button data-response="reject" data-candidate="${c.id}" data-round="${round.number}">拒绝</button>
        <button data-response="accept" data-candidate="${c.id}" data-round="${round.number}">接单</button></div>` : ""}
    </div>`;
  }).join("");
  return `<article class="round ${pending?"current":""}"><h3>第 ${round.number} 轮 <span>邀请 ${round.invitees.length} 人</span></h3>${rows}</article>`;
}

function renderDispatch(state) {
  const previousRounds = active?.rounds.length;
  const map = $("campus");
  active = state;
  log.set(state.session, state);
  $("count").textContent = log.size;
  $("before").classList.add("hidden");
  $("after").classList.remove("hidden");
  $("draft").disabled = true;
  $("draft").classList.add("hidden");
  $("locked-note").classList.remove("hidden");
  $("locked-note").innerHTML = `<p class="request-copy">${html($("text").value)}</p>
    <dl class="confirmed">
      ${fact("地点",data.places[state.request.zone])}
      ${fact("时段",state.request.start+"–"+state.request.end)}
      ${fact("最晚完成",state.request.deadline || "未指定")}
      ${fact("距离上限",state.request.radius == null ? "不限" : state.request.radius+" 米")}
      ${fact("预算上限",state.request.budget == null ? "不限" : state.request.budget.toFixed(2)+" 积分")}
      ${fact("意愿",state.request.priority ? "只找高意愿" : "一般或高意愿")}
    </dl><p class="footnote">${draft?.mode === "cloud" ? "云端解析" : "本地规则解析"} · 本机排序 · 模拟应答</p>`;
  $("locked-note").append(map);
  feedback((draft?.mode === "cloud" ? "云端解析" : "本地规则") + " · 本单条件已确认，排序由本机计算。");
  $("publish").textContent = state.rounds.length ? "本单已发布" : "已记录 · 0 人受邀";
  $("compose-title").textContent = "已确认的求助";
  $("back-to-board").href = "#board-title";
  $("back-to-board").textContent = "回到派单进度 ↑";
  $("board-title").textContent = "派单进度";
  $("status").textContent = states[state.status];
  const pending = state.status === "pending";
  $("reset").textContent = pending ? "撤销本单" : "重置";
  $("active-actions").classList.toggle("hidden", !pending);
  $("next").classList.toggle("hidden",pending);
  const invited = state.rounds.flatMap(r=>r.invitees).length;
  const note = {accepted: `${state.ranked.find(c=>c.id === state.accepted)?.name} 已接单，其他待回复邀请已撤回。`,
    pending: "可代每位同学应答，或按个人条件自动模拟剩余回复。",
    failed: invited ? "符合条件的人都未接单，已停止派单。" : "无人符合条件，未发出邀请。请核对下方的排除原因。",
    cancelled: "本单已撤销，待回复邀请已撤回。"}[state.status];
  $("summary").innerHTML = `<div class="summary ${state.status}"><b>${note}</b><p>${head(state.request)} · 已邀请 ${invited} 人 · 共 ${state.rounds.length} 轮</p></div>`;
  const latest = state.rounds.at(-1);
  $("rounds").innerHTML = latest ? roundHTML(state, latest, true) +
    (state.rounds.length > 1 ? `<details><summary>查看之前 ${state.rounds.length-1} 轮的应答</summary>${state.rounds.slice(0,-1).map(r=>roundHTML(state,r,false)).join("")}</details>` : "") : "";
  renderRanking(state);
  focusAfterRun = previousRounds !== state.rounds.length || !pending ? $("board-title") :
    $("rounds").querySelector(".current .reply button");
  if (phone.matches && (previousRounds !== state.rounds.length || !pending)) {
    $("board").scrollIntoView({block:"start"});
  }
}

async function reset() {
  if (active?.status === "pending") {
    if (!confirm("撤销当前邀请？这次派单将保留在本场记录中。")) return;
    renderDispatch(await api("cancel",{session:active.session}));
  }
  active = null;
  $("compose-title").textContent = "发布求助";
  $("back-to-board").href = "#publish";
  $("back-to-board").textContent = "回到派单确认 ↑";
  $("board-title").textContent = "匹配预览";
  $("before").classList.remove("hidden");
  $("after").classList.add("hidden");
  $("rounds").replaceChildren();
  $("map-slot").append($("campus"));
  $("locked-note").replaceChildren();
  $("locked-note").classList.add("hidden");
  $("draft").classList.remove("hidden");
  focusAfterRun = $("text");
  $("draft").disabled = false;
  $("publish").innerHTML = "确认并派单 <span>→</span>";
  $("status").textContent = "尚未邀请";
  $("reset").textContent = "重置";
  $("text").value = "";
  $("mode").value = "local";
  $("cloud-confirm-wrap").classList.add("hidden");
  invalidate();
  window.scrollTo(0,0);
}

function metric(value,label) {
  return `<div><strong>${value}</strong><span>${label}</span></div>`;
}

function metrics(records) {
  const done = records.filter(r=>r.status !== "pending");
  const wins = done.filter(r=>r.status === "accepted").length;
  const weighted = done.reduce((n,r)=>n+(r.status==="accepted"?r.rounds.length:8),0);
  const average = (sum)=> done.length ? (sum/done.length).toFixed(1) : "—";
  const max = Math.max(0,...done.flatMap(r=>r.rounds.map(rd=>rd.invitees.length)));
  return `<div class="metrics">${metric(wins+"/"+done.length,"接单 / 已结束")}
    ${metric(average(weighted),"自测平均轮次") }${metric(max,"单轮最多邀请")}
    ${metric(done.length-wins,"未接单（含撤销）")}</div>
    <p class="footnote">实际平均 ${average(done.reduce((n,r)=>n+r.rounds.length,0))} 轮。自测平均按已结束订单计算，未接单计 8 轮；待回复 ${records.length-done.length} 单。</p>`;
}

function row(state,i) {
  const winner = state.ranked.find(c=>c.id===state.accepted);
  return `<details class="replay-row">
    <summary><b>${String(i+1).padStart(2,"0")}</b>
      <span>${html(state.text || head(state.request))}</span>
      <small>${state.rounds.length} 轮</small>
      <strong class="tag ${winner ? "accept" : ""}">${winner ? winner.name+" 接单" : states[state.status]}</strong>
    </summary><p class="lead">${head(state.request)} · ${limits(state.request)}</p>
    ${state.rounds.map(r=>roundHTML(state,r,false)).join("") || "无邀请记录"}
  </details>`;
}

function renderLog() {
  const records = [...log.values()];
  $("history").innerHTML = records.length ? metrics(records) + records.map(row).join("") :
    '<p class="empty">尚未派单。回到派单台，发布第一条求助。</p>';
}

function renderPool() {
  $("pool").innerHTML = data.candidates.map(c => `<article class="panel pool-card">
    <div class="line"><h3>${c.name}</h3><small>${data.places[c.zone]}</small></div>
    <dl class="profile">
      ${fact("空闲",c.start+"–"+c.end)}
      ${fact("信用",c.credit ?? "暂无记录")}
      ${fact("步行上限",c.walk_limit+" 米")}
      ${fact("需预留",c.reserve+" 分钟")}
      ${fact("期望积分",c.ask.toFixed(2)+" 积分")}
    </dl>
    <div class="wishes">${Object.entries(c.willingness).map(([kind,w])=>`<span>${kind} · ${["不愿","一般","高"][w]}</span>`).join("")}</div>
  </article>`).join("");
}

async function boot() {
  data = await api("bootstrap");
  $("category").replaceChildren(new Option("选择类别",""),...data.categories.map(c=>new Option(c,c)));
  $("zone").replaceChildren(new Option("选择地点",""),...data.zones.map(z=>new Option(data.places[z]+" · "+z,z)));
  $("draft").disabled = false;
  for (const id of [...fields,"priority"]) $(id).setAttribute("aria-describedby","parse-feedback");
  $("request-form").addEventListener("input",()=>{
    clearPreview();
    previewTimer = setTimeout(preview,160);
  });
  $("text").addEventListener("input", invalidate);
  $("mode").addEventListener("change",()=>{
    $("cloud-confirm-wrap").classList.toggle("hidden",$("mode").value!=="cloud");
    invalidate();
  });
  $("parse").onclick = ()=>run(extract);
  $("reset").onclick = $("next").onclick = ()=>run(()=>reset());
  for (const [id,text] of Object.entries({sample:data.examples[0], move:data.examples[8],
    incomplete:"下午帮我取书", empty:"晚上九点在食堂取餐，约十五分钟"})) {
    $(id).onclick = ()=>run(()=>sample(text));
  }
  $("request-form").onsubmit = event=>{
    event.preventDefault();
    if (active || !draft || draft.blocked || $("publish").disabled) return;
    run(async()=>renderDispatch(await api("start",readForm())));
  };
  const reply = (round,candidate,action)=>run(async()=>{
    renderDispatch(await api("respond",{session:active.session,round,candidate,action}));
  });
  $("rounds").onclick = event=>{
    const btn = event.target.closest("[data-response]");
    if (btn) reply(Number(btn.dataset.round),btn.dataset.candidate,btn.dataset.response);
  };
  $("reject-all").onclick = ()=>reply(active.rounds.length,"all","reject");
  $("timeout-all").onclick = ()=>reply(active.rounds.length,"all","timeout");
  $("simulate").onclick = ()=>run(async()=>renderDispatch(await api("simulate",{session:active.session})));
  $("review").onclick = ()=>switchView("history");
  $("clear").onclick = ()=>{
    if (!log.size || !confirm("清空所有已结束订单的本场记录？")) return;
    for (const [id,r] of log) if (r.status!=="pending") log.delete(id);
    $("count").textContent = log.size;
    renderLog();
  };
  $("run-replay").onclick = ()=>run(async()=>{
    const report = await api("replay",{});
    $("replay-empty").classList.add("hidden");
    $("replay-content").classList.remove("hidden");
    $("replay-metrics").innerHTML = metrics(report.results) +
      `<p class="lead">${report.parse_correct} / 10 单的类别、地点与时段符合预期。展开任意一行查看明细。</p>`;
    $("replay-list").innerHTML = report.results.map(row).join("");
  });
  document.querySelectorAll(".nav").forEach(button=>button.onclick = ()=>switchView(button.dataset.view));
  phone.addEventListener("change",()=>campusMap($("zone").value,phone.matches));
  renderPool();
  await sample(data.examples[0]);
}
run(boot);
