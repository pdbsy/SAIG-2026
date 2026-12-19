"use strict";
const $ = id => document.getElementById(id);
const labels = ["好评", "中评", "差评"];
const mobile = window.matchMedia("(max-width: 700px)");
const viewing = location.pathname === "/viewer";
const hosted = document.documentElement.hasAttribute("data-hosted");
const storageKey = viewing ? "echo-viewer" : "echo-owner";
let token = hosted ? null : sessionStorage.getItem(storageKey);
let state, selected, noticeTimer, dirty = false, pending = false;
let scope = hosted ? "tenant" : "demo", page = "work", filter = "全部", lastScroll = 0, conflict;
const cloudJobs = new Set();

const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, ch =>
  ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"})[ch]);
const icon = name => `<svg aria-hidden="true"><use href="#${name}"/></svg>`;
const pill = label => `<span class="pill ${({"好评":"good","中评":"mid","差评":"bad"})[label]}">${label}</span>`;
const current = () => state.rows.find(r => r.id === selected);
const confirmed = r => r.confirmed_version === r.version;
const complete = r => Boolean(r.sent || r.handled);
const risk = r => r.risk && !r.verified;
const negative = r => r.category === "差评" && !complete(r);
const draftVersion = r => r.draft_version || r.version;
const statusOf = r => r.handled ? "已登记" : r.sent ? "已模拟发送" : risk(r) ? "风险待核实" : confirmed(r) ? "已确认" : r.quality === "需改进" ? "需改进" : "待审核";
const ref = r => ({id:r.id, version:r.version, epoch:state.epoch});
const byArea = area => ({"Content-Type":"application/json", ...hosted ? {} : {"X-Session":token, "X-Area":area}});

function notice(message, error = false) {
  clearTimeout(noticeTimer);
  $("message").textContent = message;
  $("message").className = error ? "error" : "";
  $("message").hidden = false;
  noticeTimer = setTimeout(() => $("message").hidden = true, error ? 5500 : 2700);
}
function announce(message) {
  $("announce").textContent = message;
  notice(message);
}
function ask(question, description, action="确认", review=null) {
  const dialog = $("ask");
  $("check-copy").hidden = !review;
  if (review) {
    $("check-id").textContent = review.id + " · " + review.category;
    $("check-source").textContent = review.text;
    $("check-version").textContent = "草稿 V" + draftVersion(review);
    $("check-reply").textContent = review.draft;
  }
  $("question").textContent = question;
  $("description").textContent = description;
  $("accept").textContent = action;
  dialog.returnValue = "cancel";
  return new Promise(resolve => {
    dialog.onclose = () => {
      if (review) {
        $("check-source").textContent = $("check-reply").textContent = "";
        $("check-copy").hidden = true;
      }
      resolve(dialog.returnValue === "yes");
    };
    dialog.showModal();
    if (review) $("check-copy").scrollTop = 0;
  });
}
const discard = () => !dirty || ask("放弃未保存的修改？", "当前草稿将恢复到上次保存的版本。", "放弃修改");

async function request(path, body, area = scope) {
  let response, result;
  try {
    response = await fetch("/api/" + path, {
      method:body ? "POST" : "GET", headers:byArea(area), body:body && JSON.stringify(body),
      signal:AbortSignal.timeout(90000)
    });
    result = await response.json();
  } catch {
    throw new Error("连接中断或响应异常，请刷新队列核对结果。");
  }
  if (!response.ok) throw Object.assign(new Error(result.error || "未完成操作，请刷新核对。"), {status:response.status});
  return result;
}
// Only the read-only demonstration capability crosses a tab boundary.
let pair = null;
async function pairTabs() {
  const name = location.hash.match(/^#pair-([a-f0-9]{32})$/);
  if (!name || hosted) return;
  history.replaceState(null, "", location.pathname);
  if (!("BroadcastChannel" in window)) return;
  pair = new BroadcastChannel("review-" + name[1]);
  if (!viewing) {
    pair.onmessage = e => {
      if (e.data === "ready" && state?.viewer) pair.postMessage({viewer:state.viewer});
    };
    return;
  }
  await new Promise(resolve => {
    const timer = setTimeout(resolve, 5000);
    pair.onmessage = e => {
      if (typeof e.data?.viewer !== "string") return;
      clearTimeout(timer);
      token = e.data.viewer;
      sessionStorage.setItem(storageKey, token);
      resolve();
    };
    pair.postMessage("ready");
  });
  pair.onmessage = async e => {
    if (!state || typeof e.data?.viewer !== "string") return;
    if (e.data.viewer !== token) return;
    try { state = await request("state"); render(); }
    catch { notice("请从店主页面重新打开访客预览。",true); }
  };
}
async function start() {
  try {
    if (hosted) {
      $("steps").innerHTML = "<span>导入脱敏评价</span><span>人工核实并确认</span><span>登记处理结果</span>";
      $("practice").hidden = true;
      $("import-note").textContent = "本商户员工共享并持久保存。请只提交有权处理的匿名内容。";
      $("footer-copy").textContent = "只做人工复核与登记，不会向顾客发送消息";
      state = await request("state");
      return render();
    }
    $("footer-copy").textContent = "仅供本地演练，模拟回执不会触达顾客";
    await pairTabs();
    if (viewing && location.hash) {
      token = location.hash.slice(1);
      sessionStorage.setItem(storageKey, token);
      history.replaceState(null, "", "/viewer");
    }
    if (token) {
      try { state = await request("state"); }
      catch (error) { if (error.status !== 401 || viewing) throw error; }
    }
    if (!state && !viewing) {
      token = (await request("start", {})).session;
      sessionStorage.setItem(storageKey, token);
      state = await request("state");
    }
    if (!state) throw new Error("请从店主工作台打开访客预览。");
    if (!viewing && location.hash === "#reviews" && !state.rows.length) {
      state = await request("load", {});
    }
    render();
  } catch (error) {
    $("scope-note").textContent = error.message;
    notice(error.message, true);
  }
}
window.addEventListener("hashchange", async () => {
  if (hosted || location.hash !== "#reviews" || !state || viewing || pending || !await discard()) return;
  if (await update("state", undefined, "", "demo")) {
    if (!state.rows.length) await update("load", {});
    else {
      setAreaView("demo");
      render();
      scrollTo(0, 0);
    }
  }
});
function setAreaView(area) {
  scope = area;
  page = "work";
  filter = "全部";
  selected = null;
  $("search").value = "";
  $("queue").value = "all";
  $("main").classList.remove("focused");
}
async function update(action, data, message, area = scope) {
  if (pending) return false;
  pending = true;
  const lastCount = state.scope === area ? state.stats.total : 0;
  const source = document.activeElement;
  const editor = $("draft");
  if (editor) editor.readOnly = true;
  $("search").disabled = true;
  $("queue").disabled = true;
  try {
    const next = await request(action, data, area);
    const newRows = next.rows.slice(action==="import" ? next.rows.length - next.imported : lastCount);
    const alerts = newRows.filter(negative);
    if (area !== scope || (action==="import" && (next.imported || next.upgraded.length)) || ["reset","load"].includes(action)) setAreaView(area);
    if (location.hash === "#reviews" && (area !== "demo" || action === "reset")) {
      history.replaceState(null, "", "/");
    }
    state = next;
    if (action === "import" && next.upgraded.length) selected = next.upgraded[0];
    else if ((action === "import" && next.imported) || action === "load") selected = (newRows.find(risk) || alerts[0] || newRows[0])?.id;
    if (!hosted && ["send","correct","confirm","edit","adopt"].includes(action) && current() && !matches(current())) {
      filter = "全部";
      $("search").value = "";
      $("queue").value = "all";
    }
    if (hosted && action === "resolve") selected = nextReview()?.id || selected;
    render();
    if (hosted && !current()) {
      $("main").classList.remove("focused");
      $("inbox-title").focus();
    }
    // 重绘会替换原来的控件，让键盘焦点留在本条评价。
    if (source !== document.body && !source.isConnected && document.activeElement === document.body) {
      const focusId = {read:"correct", correct:"draft", edit:"draft", confirm:hosted?"copy-draft":"send-draft",
        verify:"draft", resolve:"review-title", send:"receipt", restore:"draft", adopt:"draft"}[action];
      if (action === "quality") document.querySelector('[data-action="'+source.dataset.action+'"]')?.focus();
      else if (focusId) $(focusId)?.focus();
    }
    if (action === "load") $("inbox-title").focus({preventScroll:true});
    if (action === "reset") $("load").focus();
    if (action === "import") announce(`新增 ${next.imported} 条，跳过重复 ${next.skipped} 条。差评 ${alerts.length} 条，风险待核实 ${next.stats.unverified} 条。`+
      (next.upgraded.length ? `另有 ${next.upgraded.length} 条旧记录发现风险，须重新核实。` : ""));
    else if (alerts.length) announce(`已读入 ${newRows.length} 条，收到 ${alerts.length} 条差评提醒。`);
    else if (message) notice(message);
    if (action === "import" || action === "load") scrollTo(0,0);
    if (action === "load" && state.cloud_enabled && current() && !viewing) setTimeout(()=>{
      const row=current(); if(row && state.scope==="demo"&&!row.model_generated) fetchSuggestion(row);
    },0);
    return true;
  } catch (error) {
    if (action === "import") {
      $("import-error").textContent = error.message;
      $("import-error").hidden = false;
    } else if (action === "edit" && $("editor-error")) {
      $("editor-error").textContent = error.message;
      $("editor-error").hidden = false;
      $("draft").setAttribute("aria-invalid", "true");
      $("draft").focus();
    } else notice(error.message, true);
    if (error.status === 401 && !viewing && !hosted) {
      sessionStorage.removeItem(storageKey);
      notice("本次演练已过期，请刷新页面重新进入。", true);
    }
    if (error.status === 409) {
      try {
        const latest = await request("state");
        if (dirty && action === "edit") showConflict(latest);
        else if (!dirty) {
          state = latest;
          render();
          if (!current()) $("main").classList.remove("focused");
        }
      } catch (refreshError) { notice(refreshError.message,true); }
    }
    return false;
  } finally {
    pending = false;
    if (editor?.isConnected) editor.readOnly = viewing || !current() || complete(current());
    $("search").disabled = dirty;
    $("queue").disabled = dirty;
  }
}

function showConflict(latest) {
  const row = latest.rows.find(r=>r.id===selected);
  if (!row || latest.epoch !== state.epoch) return;
  conflict = latest;
  $("conflict").hidden = false;
  $("latest-draft").textContent = "最新草稿 V" + draftVersion(row) + " · " + statusOf(row) + " · " + row.draft;
  $("rebase").hidden = complete(row);
  $("save-draft").disabled = true;
  $("conflict").focus();
}

function render() {
  if (pair && !viewing && scope==="demo" && state?.viewer) pair.postMessage({viewer:state.viewer});
  const demo = scope === "demo";
  const empty = !state.rows.length;
  const report = page === "stats";
  $("role").textContent = hosted ? "员工" : viewing ? "访客" : "店主";
  $("mode").textContent = hosted ? "商户工作台" : viewing ? "只读预览" : state.cloud_enabled ? "模型演练" : "模型未配置";
  $("switch").hidden = viewing || hosted;
  $("refresh").hidden = !hosted;
  $("scope-note").textContent = hosted ? state.actor+" · 本店共享 "+state.stats.total+"/500 · 回复由员工手工填写并复核" : viewing ? "只读 · 仅展示内置评价及已生成的模型初稿" :
    demo ? (state.stats.batch_count?"50 条模拟评价 · 模型初筛已完成":"50 条模拟评价 · 待模型初筛") : "文本仅保存在本机，回复由店主手工填写";
  document.querySelectorAll("[data-scope]").forEach(b=>{
    b.classList.toggle("on", b.dataset.scope === scope);
    b.setAttribute("aria-pressed", String(b.dataset.scope === scope));
  });
  $("add-open").hidden = viewing || (!demo && empty);
  $("reset").hidden = hosted || viewing || empty;
  $("preview").hidden = viewing || !demo || empty;
  if (!viewing && !hosted) $("preview").href = "/viewer#" + state.viewer;
  $("nav-work").classList.toggle("on", !report);
  $("nav-stats").classList.toggle("on", report);
  $("nav-work").setAttribute("aria-current", report ? "false" : "page");
  $("nav-stats").setAttribute("aria-current", report ? "page" : "false");
  $("welcome").hidden = !empty || report;
  $("work").hidden = empty || report;
  $("stats").hidden = !report;
  $("hero-copy").textContent = hosted ? "导入匿名评价，优先核实餐品风险，再确认回复并登记处理结果。" : viewing ? "等待店主载入样例，刷新即可查看。" : demo ?
    "一次导入 50 条模拟评价，查看分类提醒，逐条审核回复。" : "粘贴或导入匿名短评，再试试分类校正与草稿审核。";
  $("load").hidden = viewing;
  $("load").innerHTML = (demo ? "导入 50 条样例 " : "导入匿名文本 ") + icon("arrow");
  if (report) { dirty = false; return renderStats(); }
  if (empty) {
    dirty = false;
    $("detail").replaceChildren();
    $("review-list").replaceChildren();
    $("stats").replaceChildren();
    return;
  }
  renderMetrics();
  renderList();
  renderDetail();
}

const metricFilters = {
  "全部": () => true, "待处理差评": negative,
  "风险待核实": risk, "已登记": r => r.handled,
  "待店主确认": r => !r.sent && !confirmed(r), "已模拟发送": r => Boolean(r.sent)
};
const queueFilters = {
  all: () => true, risk, fail: r => r.quality === "需改进",
  pending: r => !complete(r) && !confirmed(r), confirmed: r => !complete(r) && confirmed(r)
};
function renderMetrics() {
  const tiles = [["总评价","全部","bubble",""],["待处理差评","待处理差评","bell","danger"],
    ...hosted ? [["风险待核实","风险待核实","pen","wait"],["已登记","已登记","tick","done"]]
              : [["待店主确认","待店主确认","pen","wait"],["已模拟发送","已模拟发送","tick","done"]]];
  $("metrics").innerHTML = tiles.map(([label,f,symbol,kind]) =>
    `<button class="metric ${kind} ${filter === f ? "chosen":""}" data-metric="${f}" aria-pressed="${filter === f}">
       <span class="tile-icon">${icon(symbol)}</span><span>${label}</span><strong>${state.rows.filter(metricFilters[f]).length}</strong>
     </button>`).join("");
}
function matches(row) {
  const q = $("search").value.trim().toLowerCase();
  const includes = metricFilters[filter] || (r => r.category === filter);
  return includes(row) && queueFilters[$("queue").value](row) &&
    (!q || [row.text,row.topic,row.id,row.draft].some(v=>v.toLowerCase().includes(q)));
}
function nextReview() {
  const at = state.rows.findIndex(r=>r.id===selected);
  const rest = [...state.rows.slice(at+1), ...state.rows.slice(0,Math.max(0,at))]
    .filter(r=>!complete(r) && matches(r));
  return rest.find(risk) || rest.find(r=>negative(r) && !r.alert_read) || rest[0];
}
const createdAt = row => hosted ? new Date(row.created).toLocaleString("zh-CN", {
  month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false
}) : row.created;
let pageSize = 50;
function renderList() {
  const rows = state.rows.filter(matches);
  if (!rows.some(r=>r.id === selected)) selected = (rows.find(risk) || rows.find(r=>negative(r) && !r.alert_read) || rows[0])?.id;
  pageSize = Math.max(pageSize,rows.findIndex(r=>r.id===selected)+1);
  $("list-count").textContent = rows.length + " 条" + (state.stats.unread ? " · " + state.stats.unread + " 条未读提醒" : "");
  const tabs = ["全部", "差评", "中评", "好评"];
  $("filters").innerHTML = tabs.map(f=>{
    const count = f === "全部" ? state.stats.total : state.stats.counts[f];
    return `<button data-filter="${f}" aria-pressed="${filter === f}" class="${filter === f?"on":""}">${f}<span>${count}</span></button>`;
  }).join("");
  $("review-list").innerHTML = rows.slice(0,pageSize).map(r=>`
    <button class="review ${r.id === selected?"selected":""}" data-review="${r.id}" aria-pressed="${r.id===selected}">
      <div class="review-top">${state.scope==="demo"&&!r.model_generated&&!r.batch_class?'<span class="pill">待模型初筛</span>':pill(r.batch_class&&!r.model_generated?r.batch_class:r.category)} ${r.id}
        ${negative(r) && !r.alert_read ? '<span class="unread">未读</span>':""}
        <time>${createdAt(r)}</time>
      </div>
      <p>${escapeHTML(r.text)}</p>
      <div class="review-meta"><span class="issue">${escapeHTML(r.topic)}</span><span>${statusOf(r)}</span></div>
    </button>`).join("") || '<div class="empty">没有匹配的评价<button class="btn" data-clear>清除筛选</button></div>';
  if (rows.length > pageSize) $("review-list").insertAdjacentHTML("beforeend",
    `<button class="btn full" data-more>再看 ${Math.min(50,rows.length-pageSize)} 条</button>`);
  if (!mobile.matches) {
    const list = $("review-list"), chosen = list.querySelector(".selected");
    if (chosen) {
      const box = list.getBoundingClientRect(), pos = chosen.getBoundingClientRect();
      if (pos.top < box.top || pos.bottom > box.bottom) list.scrollTop += pos.top - box.top;
    }
  }
}
function renderDetail() {
  const r = current();
  dirty = false;
  conflict = null;
  $("queue").disabled = $("search").disabled = false;
  if (!r) {
    $("main").classList.remove("focused");
    $("detail").innerHTML = '<p class="empty">选择收件箱里的评价，开始审核或查看模型草稿。</p>';
    return;
  }
  const locked = viewing || complete(r);
  const awaitingModel = state.scope === "demo" && !viewing && !r.model_generated;
  const signal = negative(r) ? `<div class="alert">
    <strong>${icon("bell")}${awaitingModel?"预筛差评提醒":"差评提醒"}</strong><span>${escapeHTML(r.topic)}</span>
    ${viewing ? "" : r.alert_read ? '<small>已读</small>' : '<button data-action="read">标记已读</button>'}
    </div>` : `<div class="row context">${pill(r.category)}<small>${escapeHTML(r.topic)}</small></div>`;
  const quality = locked || awaitingModel ? "" : `<div class="audit"><span>草稿质量</span>
    <button class="btn tiny" aria-pressed="${r.quality === "合格"}" data-action="pass">合格</button>
    <button class="btn tiny" aria-pressed="${r.quality === "需改进"}" data-action="fail">需改进</button>
    <button class="plain" data-action="restore">${state.scope === "demo"?"还原模型初稿":"清空草稿"}</button>
  </div>`;
  const controls = locked || awaitingModel ? "" : `<div class="actions">
    <button class="btn" id="save-draft" data-action="edit" disabled>保存修改</button>
    <button class="btn" id="confirm-draft" data-action="confirm">${hosted?"确认草稿":"店主确认"}</button>
    ${hosted ? '<button class="btn" id="copy-draft" data-action="copy">复制回复</button>' :
      '<button class="btn" id="send-draft" data-action="send">模拟发送 '+icon("arrow")+'</button>'}
  </div>`;
  $("detail").innerHTML = `
    <div class="line detail-title"><div class="row"><h2 id="review-title" tabindex="-1">评价原文</h2><span class="code">${r.id}</span></div>
      <time class="code">${createdAt(r)}</time></div>
    ${signal}
    <p class="source">${escapeHTML(r.text)}</p>
    ${r.risk ? `<div class="risk-note"><b>${risk(r)?"餐品风险待核实":"已人工核实"}</b>
      <p>原文可能涉及卫生、异物或过敏等问题。请先查明情况，评分和分类不能代替核实。</p>
      ${risk(r) && !locked ? '<button class="btn" data-action="verify">登记核实</button>' : ""}</div>` : ""}
    <div class="flags"><span>规则基准 <b>${r.initial}</b></span>
      <span>当前来源 <b>${awaitingModel?"待模型审核":r.mode}</b></span>
      ${locked||awaitingModel?"":`<label>人工校正<select id="correct" aria-label="人工校正分类">
        ${labels.map(l=>`<option ${l===r.category?"selected":""}>${l}</option>`).join("")}
      </select></label>`}
    </div>
    <div id="cloud-slot"></div>
    <div class="editor">
      <div class="line"><h2>${viewing?"模型初稿":r.sent?"回执内容":awaitingModel?"等待模型回复":"回复草稿"}</h2>
        <small class="draft-title">V${viewing?1:draftVersion(r)} · ${viewing?"只读":statusOf(r)}</small></div>
      <textarea id="draft" rows="3" maxlength="500" autocomplete="off" spellcheck="false" aria-label="回复草稿" aria-describedby="editor-hint editor-error" ${locked||awaitingModel?"readonly":""}>${escapeHTML(awaitingModel?"":r.draft)}</textarea>
      <div class="line"><small id="editor-hint">${viewing?(r.initial_draft?"访客仅可查看模型初稿":"此评价尚未生成模型初稿"):r.sent?"此版本已锁定":"请核对具体事由、措辞和隐私。"}</small>
      <small id="draft-length"></small></div>
      <p id="editor-error" role="alert" hidden></p>
      <div id="conflict" tabindex="-1" hidden>
        <b>记录已变更，你的修改仍在编辑框中</b>
        <p id="latest-draft"></p>
        <button class="btn" data-action="latest">采用最新</button>
        <button class="btn" id="rebase" data-action="rebase">保留我的修改继续核对</button>
      </div>
    </div>
    ${quality}${controls}
    ${r.sent ? `<div class="status-info" id="receipt" tabindex="-1">${icon("tick")}<b>模拟回执</b> <span class="code">${r.sent.number}</span>
      <span>店主已确认 V${r.sent.version} · ${r.sent.time}</span></div>` :
      r.handled ? '<div class="status-info">已登记处理，未向平台发送。<button class="plain" data-action="archive">移出工作台</button></div>' :
      confirmed(r) ? `<div class="status-info">${icon("tick")}已确认 V${draftVersion(r)}，修改后须重新确认。
        ${hosted ? '<button class="btn" data-action="resolve">登记已处理</button>' : ""}</div>` : ""}
    ${viewing ? "" : '<button class="plain next" data-action="next" '+(nextReview()?"":"disabled")+'>下一条待处理 '+icon("arrow")+'</button>'}
    `;
  draftChanged();
  renderCloud();
}
function draftChanged() {
  const r = current();
  const draft = $("draft").value;
  dirty = draft.trim() !== (state.scope==="demo"&&!viewing&&!r.model_generated?"":r.draft);
  $("queue").disabled = $("search").disabled = dirty;
  $("draft-length").textContent = draft.length + "/500";
  $("editor-error").hidden = true;
  $("draft").removeAttribute("aria-invalid");
  if (!$("save-draft")) return;
  $("save-draft").disabled = !dirty || Boolean(conflict);
  $("confirm-draft").disabled = (state.scope === "demo" && !r.model_generated) || dirty || confirmed(r) || risk(r) || r.quality === "需改进" || Boolean(conflict);
  $(hosted ? "copy-draft" : "send-draft").disabled = dirty || !confirmed(r) || Boolean(conflict);
  for (const b of document.querySelectorAll(".actions .btn")) b.classList.toggle("dark", !b.disabled);
  for (const b of document.querySelectorAll(".audit .btn")) b.disabled = dirty;
  document.querySelector('[data-action="restore"]').textContent = dirty ? "撤销修改" : state.scope === "demo"?"还原模型初稿":"清空草稿";
  document.querySelector(".draft-title").textContent = "V" + draftVersion(r) + " · " + (dirty ? "未保存" : statusOf(r));
  const previous = document.querySelector("#detail .status-info");
  if (previous) previous.hidden = dirty;
  $("editor-hint").textContent = dirty ? "修改尚未保存，保存后需重新确认。" :
      risk(r) ? "请先登记人工核实结果。" : r.quality === "需改进" ? "请完善草稿或重新标记质量。" : state.scope!=="demo"?"真实或匿名评价不发送云端，回复由店主手工填写。":"请核对具体事由、措辞和隐私。";
}
function renderCloud() {
  const r = current();
  if (!$("cloud-slot") || !r || state.scope !== "demo" || viewing || r.sent || confirmed(r) || r.model_generated) return;
  if (!state.cloud_enabled) { $("cloud-slot").textContent = "模型未配置，请配置 SAIG API 后重试。"; return; }
  const suggestion = r.suggestion;
  const working = cloudJobs.has(state.epoch+r.id);
  $("cloud-slot").innerHTML = `<div class="cloud">
    <div class="line"><small>选中本条评价即进入模型审核 · 仅提交内置样例</small>
      ${suggestion?.draft?"":`<button class="btn tiny" data-action="cloud" ${working?"disabled":""}>${working?"等待响应…":"开始审核 / 重试"}</button>`}</div>
    ${suggestion ? `<p>云端建议 ${pill(suggestion.category)} ${suggestion.category==="差评"?"差评提醒":""}</p>` : ""}
    ${suggestion?.draft ? `<p>${escapeHTML(suggestion.draft)}</p><button class="btn tiny" data-action="adopt">采纳为新草稿</button>` : ""}</div>`;
}
function batchReport(s) {
  if (viewing || !state.cloud_enabled || state.scope !== "demo" || s.labeled !== 50) return "";
  const waiting = cloudJobs.has(state.epoch);
  const disputed = state.rows.filter(r => r.batch_class && r.batch_class !== r.initial);
  return `<section class="panel discrepancies">
    <h2>批量云端复核</h2>
    ${s.batch_count ? `<p>qwen3.8-flash 命中 <b>${s.batch_correct} / ${s.batch_count}</b>。与本地首判不同的有 ${disputed.length} 条。原始分类、草稿和确认均保留。</p>
    ${disputed.map(r=>`<button class="line jump" data-jump="${r.id}"><span class="code">${r.id}</span><span class="copy">${escapeHTML(r.text)}</span>首判 ${pill(r.initial)} 云端 ${pill(r.batch_class)} ${icon("arrow")}</button>`).join("")}` :
    `<p>仅将内置的 50 条虚构评价正文交给 qwen3.8-flash。一次请求可能消耗比赛额度。可继续审核其他评价。</p>
    <button id="batch" class="btn dark" ${waiting?"disabled":""}>${waiting?"等待云端结果…":"复核 50 条样例"}</button>`}
  </section>`;
}

async function batchReview() {
  if (viewing || !state.cloud_enabled || scope!=="demo" || state.stats.batch_count || cloudJobs.has(state.epoch)) return;
  const epoch = state.epoch;
  if (!await ask("发起一次云端复核？","只提交内置 50 条模拟正文，不附答案、草稿或匿名输入。将消耗比赛额度。","确认复核")) return;
  if (state.epoch!==epoch || scope!=="demo") return;
  cloudJobs.add(epoch);
  renderStats();
  try {
    const next = await request("cloud/batch",{epoch,consent:true},"demo");
    if (state.epoch!==epoch || scope!=="demo") return;
    // Only merge immutable predictions. A concurrent edit belongs to the owner.
    const found = new Map(next.rows.map(r=>[r.id,r.batch_class]));
    for(const row of state.rows) row.batch_class=found.get(row.id);
    state.stats.batch_count=next.stats.batch_count;
    state.stats.batch_correct=next.stats.batch_correct;
    const flagged=state.rows.filter(r=>r.batch_class==="差评" && r.category!=="差评" && !r.sent);
    announce(flagged.length ? "云端另提示 "+flagged.length+" 条潜在差评，请到质量报告复核。" : "云端复核完成，可在质量报告查看。");
  } catch (error) {
    if (state.epoch===epoch) notice(error.message,true);
  } finally {
    cloudJobs.delete(epoch);
    if (page==="stats" && state.epoch===epoch) renderStats();
  }
}

function renderStats() {
  const s = state.stats, demo = state.scope === "demo";
  const matrix = !demo ? "" : labels.map(a=>`<tr><th>${a}</th>${labels.map(p=>`<td class="${a===p?"diag":s.matrix[a][p]?"miss":""}">${s.matrix[a][p]}</td>`).join("")}</tr>`).join("");
  const rows = state.rows.filter(r=>r.corrections || (r.expected && r.expected!==r.initial));
  const lines = [
    ["有人工校正的评价",s.adjusted+" 条"],
    ...demo ? [["已生成的模型初稿",s.model_draft_count+" / "+s.total],["不同的模型初稿",s.unique+" / "+s.model_draft_count]] : [],
    ["草稿合格 / 需改进 / 未标记", [s.quality_pass,s.quality_fail,s.total-s.quality_pass-s.quality_fail].join(" / ")],
    ["风险待核实",s.unverified+" 条"],
    ...hosted ? [["已确认待登记",(s.confirmed-s.handled)+" 条"],["已登记处理",s.handled+" 条"]] :
      [["已确认待发送",s.confirmed+" 条"],["已生成模拟回执",s.sent+" 条"]],
    ["首次差评提醒最长耗时",s.alert_max_ms===null?"—":s.alert_max_ms+" ms"]
  ];
  if (demo) lines.push(["逐条云端复核",s.cloud_count ? s.cloud_correct+" / "+s.cloud_count : "未运行"]);
  $("stats").innerHTML = `<div class="line report-head"><h1><span>${hosted?"商户工作台":demo?"内置样例":"匿名演练"}</span> 质量报告</h1>
    ${viewing || !s.total ? "" : `<div class="end">
      ${demo?'<button class="btn" id="csv">导出模型初稿 CSV</button>':""}
      <button class="btn dark" id="report">${icon("down")}导出报告 JSON</button></div>`}</div>
    <div class="report-grid">
    <section class="panel"><h2>${demo?"首次分类准确率":"当前分类分布"}</h2>
    ${s.labeled ? `<div class="big-result"><strong>${(100*s.correct/s.labeled).toFixed(1)}%</strong>
      <p>首次命中 ${s.correct} / ${s.labeled}<br>当前命中 ${s.current_correct} / ${s.labeled}</p></div>
      <table><thead><tr><th>预标 ＼ 首判</th>${labels.map(l=>`<th>${l}</th>`).join("")}</tr></thead>
      <tbody>${matrix}</tbody></table>
      <div class="line"><b>差评漏报 ${s.negative_missed} 条</b><b>差评误报 ${s.false_alerts} 条</b></div>
      <p class="muted">仅统计内置合成样例。首次结果固定，人工校正和采纳的云端建议只改变当前分类。</p>` :
      `${labels.map(l=>`<div class="line stat">${pill(l)}<b>${s.counts[l]} 条</b></div>`).join("")}
      <p class="muted">${demo?"请先导入 50 条样例。":"匿名评价无预标答案，仅展示当前分类。导出时省略评价正文和编辑内容。"}</p>`}
    </section>
    <section class="panel"><h2>审核与处理</h2>
      ${lines.map(([label,n])=>`<div class="line stat"><span>${label}</span><b>${n}</b></div>`).join("")}
      <p class="muted">质量标记由${hosted?"员工":"店主"}逐条填写。提醒耗时仅计本地服务端首次判定。</p></section>
    ${batchReport(s)}
    <section class="panel discrepancies"><h2>${demo?"首次错分与":""}人工校正</h2>
      ${rows.map(r=>`<button class="line jump" data-jump="${r.id}"><span class="code">${r.id}</span><span class="copy">${escapeHTML(r.text)}</span>
        ${r.expected?"预标 "+r.expected:""}　首次 ${pill(r.initial)} 当前 ${pill(r.category)} ${icon("arrow")}</button>`).join("") ||
        '<p class="muted">当前没有错分或校正记录。</p>'}</section></div>`;
}

async function switchArea(area) {
  if (pending || !await discard()) return;
  await update("state", undefined, "", area);
}
async function navigate(target) {
  if (!state || pending || !await discard()) return;
  page = target;
  $("main").classList.remove("focused");
  render();
  scrollTo(0,0);
}
async function chooseFilter(next,clear=false) {
  const group = document.activeElement.closest("[data-metric]") ? "metric" : "filter";
  if (pending || !await discard()) return;
  filter = next;
  selected = null;
  if (clear) {
    $("search").value = "";
    $("queue").value = "all";
  }
  pageSize = 50;
  $("main").classList.remove("focused");
  $("review-list").scrollTop = 0;
  render();
  document.querySelector('[data-'+group+'="'+next+'"]')?.focus({preventScroll:true});
}
async function openReview(id, resetFilters=false) {
  if (pending || !await discard()) return;
  if (resetFilters) {
    page = "work";
    filter = "全部";
    $("search").value = "";
    $("queue").value = "all";
  }
  lastScroll = resetFilters ? 0 : scrollY;
  selected = id;
  render();
  if (mobile.matches) {
    $("main").classList.add("focused");
    scrollTo(0,0);
  } else if (resetFilters) scrollTo(0,0);
  $("review-title")?.focus({preventScroll:true});
  $("review-title")?.scrollIntoView({block:"nearest"});
  const row=current();
  if (state.scope==="demo" && state.cloud_enabled && row && !viewing && !row.sent && !confirmed(row) && !row.model_generated) await fetchSuggestion(row);
}
async function fetchSuggestion(row) {
  const key = state.epoch + row.id;
  if (cloudJobs.has(key) || cloudJobs.has(state.epoch) || $("ask").open || state.scope!=="demo" || !state.cloud_enabled || row.model_generated) return;
  const screen = !state.stats.batch_count;
  cloudJobs.add(key);
  try {
    const title=screen?"开始模型初筛与回复？":"审核该条评价？";
    const description=screen?"一次提交固定的 50 条虚构评价进行模型分类，同时生成当前选中评价的待审回复。可能计费。":"仅提交当前一条虚构评价，模型一次生成待审分类和回复，可能计费。";
    if (!await ask(title, description, "开始审核")) return;
    if (state.scope!=="demo" || !state.epoch || state.epoch+row.id!==key || current()?.id!==row.id) return;
    const target = ref(row);
    renderCloud();
    if(screen)cloudJobs.add(state.epoch);
    const next = await request(screen?"cloud/screen":"cloud/generate",screen?{...target,consent:true}:target,"demo");
    if (state.epoch !== next.epoch || state.scope !== "demo") return;
    const updated = next.rows.find(r=>r.id===row.id);
    const local = state.rows.find(r=>r.id===row.id);
    if (!local || !updated || local.version !== target.version || confirmed(local)) return;
    if(screen)state.rows=next.rows;
    else Object.assign(local,updated);
    state.stats=next.stats;
    if (updated.category === "差评") announce(row.id + " 模型判为差评，请复核。");
    if (selected === row.id) render();
  } catch (error) {
    notice(error.message, true);
  } finally {
    cloudJobs.delete(key);
    if(screen)cloudJobs.delete(state.epoch);
    if (selected === row.id) renderCloud();
  }
}
async function act(action) {
  const r = current();
  if (!r || pending || viewing) return;
  if (action === "next") {
    const row = nextReview();
    if (row) await openReview(row.id);
    return;
  }
  if (conflict && ["latest","rebase"].includes(action)) {
    const draft = $("draft").value;
    if (action === "latest" && !await discard()) return;
    state = conflict;
    if (!matches(current())) {
      filter = "全部";
      $("search").value = "";
      $("queue").value = "all";
    }
    render();
    if (action === "rebase" && !complete(current())) {
      $("draft").value = draft;
      draftChanged();
      notice("尚未保存。核对两个版本后，再决定是否保存。");
    }
    $("draft").focus();
    return;
  }
  if (conflict) return $("conflict").focus();
  const data = ref(r);
  if (hosted && action === "archive" && r.handled &&
      await ask("移除 "+r.id+" 这条已登记评价？","本条正文、草稿和统计将从当前工作台移除，保留审计记录。无法在此恢复，请先导出所需报告。","确认移除",r))
    return update("archive",data,"本条已移出工作台，其他记录保持不变。");
  if (action === "edit") return update("edit", {...data,draft:$("draft").value}, "修改已保存，请重新确认。");
  if (action === "restore" && dirty) {
    if (await discard()) {
      $("draft").value = r.draft;
      draftChanged();
      $("draft").focus();
    }
    return;
  }
  if (dirty) return notice("请先保存或撤销草稿修改。", true);
  if (action === "verify" && await ask("已人工核实这条评价？", "请核对原文与店内记录。改稿或改分类后需再次核实。","已核实",r))
    return update("verify",data,"已登记人工核实，仍需逐条确认回复。");
  if (action === "read") return update("read",data,"提醒已读，仍可继续处理。");
  if (action === "pass" || action === "fail") {
    const value = action === "pass" ? "合格" : "需改进";
    return update("quality",{...data,value:r.quality===value?null:value}, "质量标记已更新。");
  }
  if (action === "confirm" && await ask("确认当前回复 V"+draftVersion(r)+"？", hosted ? "请核对事由与隐私。确认后可复制此版本，不会联系顾客。" : "请核对事由与隐私。确认后可生成一次模拟回执，不会联系顾客。", "确认此版本", r))
    return update("confirm",data,"已确认当前版本。");
  if (hosted && action === "resolve" && await ask("登记已处理？","请确认已完成线下或平台处理。登记后锁定本条记录，不会向平台发消息。","登记并锁定",r))
    return update("resolve",data,"已登记处理。");
  if (hosted && action === "copy" && confirmed(r)) {
    pending = true;
    $("draft").readOnly = true;
    try {
      const result = await request("copy",data);
      if (selected !== r.id || result.draft !== $("draft").value) throw new Error("版本变化，请刷新队列。");
      try {
        await navigator.clipboard.writeText(result.draft);
        notice("已复制确认稿。请在平台核对并完成处理。");
      } catch { notice("浏览器未允许复制，请检查剪贴板权限。",true); }
    } catch (error) { notice(error.message+" 请刷新队列。",true); }
    finally {
      pending = false;
      if ($("draft") && current() === r) $("draft").readOnly = false;
    }
    return;
  }
  if (action === "send")
    return update("send",{...data,ticket:state.tickets[r.id]},"已生成本地模拟回执。");
  if (action === "restore") {
    const demo = state.scope === "demo";
    if (await ask(demo?"还原首份模型回复？":"清空人工草稿？","将清除当前修改、质量标记及确认。",demo?"还原模型初稿":"清空草稿"))
      return update("restore",data,demo?"已还原模型初稿。":"已清空人工草稿。");
  }
  if (action === "cloud") return fetchSuggestion(r);
  if (action === "adopt" && await ask("采纳云端建议？", "将以云端分类与草稿替换当前版本，需重新审核。","采纳建议"))
    return update("adopt",{...data,suggestion:r.suggestion.id},"已采纳为新版本，请审核。");
}
async function download(csv) {
  try {
  const response = await fetch(csv?"/api/samples.csv":"/api/report",{headers:byArea(scope)});
  if (!response.ok || !response.headers.get("Content-Type")?.startsWith(csv?"text/csv":"application/json"))
    throw new Error();
  const report = csv ? null : await response.json();
  if (!csv && (!Array.isArray(report["明细"]) || report["明细"].length !== report["统计"]?.total))
    throw new Error();
  const blob = csv ? await response.blob() :
    new Blob([JSON.stringify(report,null,2)],{type:"application/json"});
  if (!blob.size) throw new Error();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = csv?"模拟评价分类与草稿.csv":(hosted?"商户工作台":scope==="demo"?"内置样例":"匿名演练")+"质量报告.json";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),2000);
  } catch { notice("导出失败，请刷新队列后重试。",true); }
}

$("nav-work").onclick = () => navigate("work");
$("nav-stats").onclick = () => navigate("stats");
$("refresh").onclick = async () => {
  if (pending || !await discard()) return;
  await update("state",undefined,"已刷新队列。");
};
$("switch").onclick = e => {
  const area = e.target.closest("[data-scope]")?.dataset.scope;
  if (area && area !== scope) switchArea(area);
};
$("metrics").onclick = e => {
  const f = e.target.closest("[data-metric]")?.dataset.metric;
  if (f) chooseFilter(f);
};
$("work").onclick = e => {
  const button = e.target.closest("button");
  if (!button) return;
  if (button.hasAttribute("data-clear")) return chooseFilter("全部",true);
  if (button.hasAttribute("data-more")) {
    const nextIndex = pageSize;
    pageSize += 50;
    renderList();
    $("review-list").children[nextIndex]?.focus();
    return;
  }
  if (button.dataset.filter) chooseFilter(button.dataset.filter);
  if (button.dataset.review) openReview(button.dataset.review);
  if (button.dataset.action) act(button.dataset.action);
};
$("stats").onclick = e => {
  const button = e.target.closest("button");
  if (!button) return;
  if (button.id === "batch") return batchReview();
  if (button.dataset.jump) openReview(button.dataset.jump,true);
  if (["csv","report"].includes(button.id)) download(button.id==="csv");
};
$("back").onclick = async () => {
  if (pending || !await discard()) return;
  $("main").classList.remove("focused");
  renderDetail();
  scrollTo(0,lastScroll);
  const selectedRow = document.querySelector(".review.selected");
  selectedRow?.focus({preventScroll:true});
  selectedRow?.scrollIntoView({block:"nearest"});
};
$("queue").onchange = $("search").oninput = () => {
  if (dirty || pending) return;
  pageSize = 50;
  renderList();
  renderDetail();
};
$("detail").oninput = e => {
  if (e.target.id==="draft") draftChanged();
};
$("detail").onchange = async e => {
  if (e.target.id!=="correct" || pending) return;
  const r = current(), next = e.target.value;
  e.target.value = r.category;
  if (!await discard()) return;
  if (await ask("将当前评价改为"+next+"？","保留首次预测，撤销先前确认，请重新审核回复草稿。","校正并审核"))
    await update("correct",{...ref(r),category:next},next==="差评"?"已校正为差评，请立即处理。":"已校正分类，初始预测已保留。");
};
$("reset").onclick = async () => {
  const title = scope==="demo" ? "重置内置样例？" : "清空匿名演练？";
  if (await ask(title,"清除本区的评价、修改及模拟回执。另一区的数据将保留。","重置本区"))
    update("reset",{},"本区已重置。");
};

const lines = () => $("new-text").value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
function lineCount() {
  $("line-count").textContent = "有效行数 "+lines().length+" / 100";
  $("import-error").hidden = true;
}
async function openImport() {
  if (pending || !await discard()) return;
  lineCount();
  $("importer").showModal();
}
$("load").onclick = () => scope === "demo" ? update("load",{}) : openImport();
$("add-open").onclick = openImport;
$("importer").querySelector("[data-close]").onclick = ()=>$("importer").close();
$("new-text").oninput = lineCount;
$("practice").onclick = () => {
  $("new-text").value = "袋子封得很严实，到手还冒着热气。\n饭量还行，酱汁有点偏甜。\n味道不错，可是漏送了饮料。";
  lineCount();
};
$("file").onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    if (file.size > 256000) throw new Error();
    const text = new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
    if (text.includes("\0")) throw new Error();
    $("new-text").value = text;
    lineCount();
  } catch {
    $("import-error").hidden = false;
    $("import-error").textContent = "请选择 250 KB 以内的 UTF-8 纯文本。";
  } finally { e.target.value = ""; }
};
$("add-form").onsubmit = async e => {
  e.preventDefault();
  const values = lines();
  if (await update("import",{lines:values,anonymous:$("sim-check").checked},"",hosted?"tenant":"local")) {
    $("add-form").reset();
    $("importer").close();
    $("inbox-title").focus({preventScroll:true});
  }
};
$("importer").onclose = ()=>$("add-form").reset();
window.addEventListener("beforeunload", e=>{ if (dirty) {e.preventDefault(); e.returnValue = true;} });
window.addEventListener("keydown", e=>{
  if (e.key !== "j" || e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.isComposing ||
      e.target.closest("input, textarea, select, dialog, saig-appearance") ||
      page !== "work" || !state || dirty || pending || document.querySelector("dialog[open]")) return;
  act("next");
});
if (hosted) {
  window.addEventListener("pagehide",()=>{
    $("add-form").reset();
    $("search").value = "";
    for (const id of ["detail","review-list","stats","check-source","check-reply"]) $(id).replaceChildren();
    state = conflict = null;
  });
  window.addEventListener("pageshow",event=>{ if (event.persisted) location.reload(); });
}
start();
