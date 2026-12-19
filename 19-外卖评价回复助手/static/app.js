"use strict";
const $ = id => document.getElementById(id);
const labels = ["好评", "中评", "差评"];
const mobile = window.matchMedia("(max-width: 700px)");
const viewing = location.pathname === "/viewer";
const storageKey = viewing ? "echo-viewer" : "echo-owner";
let token = sessionStorage.getItem(storageKey);
let state, selected, noticeTimer, dirty = false, pending = false;
let scope = "demo", page = "work", filter = "全部", lastScroll = 0;
const cloudJobs = new Set();

const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, ch =>
  ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"})[ch]);
const icon = name => `<svg aria-hidden="true"><use href="#${name}"/></svg>`;
const pill = label => `<span class="pill ${({"好评":"good","中评":"mid","差评":"bad"})[label]}">${label}</span>`;
const current = () => state.rows.find(r => r.id === selected);
const confirmed = r => r.confirmed_version === r.version;
const negative = r => r.category === "差评" && !r.sent;
const statusOf = r => r.sent ? "已模拟发送" : confirmed(r) ? "已确认" : r.quality === "需改进" ? "需改进" : "待审核";
const ref = r => ({id:r.id, version:r.version, epoch:state.epoch});
const byArea = area => ({"X-Session":token, "X-Area":area, "Content-Type":"application/json"});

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
    $("check-version").textContent = "草稿 V" + review.version;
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
  const response = await fetch("/api/" + path, {
    method:body ? "POST" : "GET", headers:byArea(area), body:body && JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), {status:response.status});
  return result;
}
async function start() {
  try {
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
  if (location.hash !== "#reviews" || !state || viewing || pending || !await discard()) return;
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
  $("main").classList.remove("focused");
}
async function update(action, data, message, area = scope) {
  if (pending) return false;
  pending = true;
  const lastCount = state.scope === area ? state.stats.total : 0;
  const source = document.activeElement;
  try {
    const next = await request(action, data, area);
    const newRows = next.rows.slice(lastCount);
    const alerts = newRows.filter(negative);
    if (area !== scope || ["import","reset","load"].includes(action)) setAreaView(area);
    if (location.hash === "#reviews" && (area !== "demo" || action === "reset")) {
      history.replaceState(null, "", "/");
    }
    state = next;
    if (action === "import" || action === "load") selected = (alerts[0] || newRows[0])?.id;
    if (["send","correct","confirm","edit","adopt"].includes(action) && current() && !matches(current())) {
      filter = "全部";
      $("search").value = "";
    }
    render();
    // 重绘会替换原来的控件，让键盘焦点留在本条评价。
    if (source !== document.body && !source.isConnected && document.activeElement === document.body) {
      const focusId = {read:"correct", correct:"draft", edit:"confirm-draft", confirm:"send-draft",
        send:"receipt", restore:"draft", adopt:"draft"}[action];
      if (action === "quality") document.querySelector('[data-action="'+source.dataset.action+'"]')?.focus();
      else if (focusId) $(focusId)?.focus();
    }
    if (action === "load") $("inbox-title").focus({preventScroll:true});
    if (action === "reset") $("load").focus();
    if (alerts.length) announce(`已读入 ${newRows.length} 条，收到 ${alerts.length} 条差评提醒。`);
    else if (message) notice(message);
    if (action === "import" || action === "load") scrollTo(0,0);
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
    if (error.status === 401 && !viewing) {
      sessionStorage.removeItem(storageKey);
      notice("本次演练已过期，请刷新页面重新进入。", true);
    }
    if (error.status === 409 && !dirty) {
      state = await request("state");
      render();
    }
    return false;
  } finally { pending = false; }
}

function render() {
  const demo = scope === "demo";
  const empty = !state.rows.length;
  const report = page === "stats";
  $("role").textContent = viewing ? "访客" : "店主";
  $("mode").textContent = viewing ? "只读预览" : state.cloud_enabled ? "云端可选" : "本地模拟";
  $("switch").hidden = viewing;
  $("scope-note").textContent = viewing ? "只读 · 仅展示内置评价和初始草稿" :
    demo ? "50 条模拟评价 · 本地规则" : "文本仅保存在本机本次演练中";
  document.querySelectorAll("[data-scope]").forEach(b=>{
    b.classList.toggle("on", b.dataset.scope === scope);
    b.setAttribute("aria-pressed", String(b.dataset.scope === scope));
  });
  $("add-open").hidden = viewing || (!demo && empty);
  $("reset").hidden = viewing || empty;
  $("preview").hidden = viewing || !demo || empty;
  if (!viewing) $("preview").href = "/viewer#" + state.viewer;
  $("nav-work").classList.toggle("on", !report);
  $("nav-stats").classList.toggle("on", report);
  $("nav-work").setAttribute("aria-current", report ? "false" : "page");
  $("nav-stats").setAttribute("aria-current", report ? "page" : "false");
  $("welcome").hidden = !empty || report;
  $("work").hidden = empty || report;
  $("stats").hidden = !report;
  $("hero-copy").textContent = viewing ? "等待店主载入样例，刷新即可查看。" : demo ?
    "一次导入 50 条模拟评价，查看分类提醒，逐条审核回复。" : "粘贴或导入匿名短评，再试试分类校正与草稿审核。";
  $("load").hidden = viewing;
  $("load").innerHTML = (demo ? "导入 50 条样例 " : "导入匿名文本 ") + icon("arrow");
  if (report) { dirty = false; return renderStats(); }
  if (empty) { dirty = false; return; }
  renderMetrics();
  renderList();
  renderDetail();
}

const metricFilters = {
  "全部": () => true, "待处理差评": negative,
  "待店主确认": r => !r.sent && !confirmed(r), "已模拟发送": r => Boolean(r.sent)
};
function renderMetrics() {
  const tiles = [["总评价","全部","bubble",""],["待处理差评","待处理差评","bell","danger"],
    ["待店主确认","待店主确认","pen","wait"],["已模拟发送","已模拟发送","tick","done"]];
  $("metrics").innerHTML = tiles.map(([label,f,symbol,kind]) =>
    `<button class="metric ${kind} ${filter === f ? "chosen":""}" data-metric="${f}" aria-pressed="${filter === f}">
       <span class="tile-icon">${icon(symbol)}</span><span>${label}</span><strong>${state.rows.filter(metricFilters[f]).length}</strong>
     </button>`).join("");
}
function matches(row) {
  const q = $("search").value.trim().toLowerCase();
  const includes = metricFilters[filter] || (r => r.category === filter);
  return includes(row) && (!q || (row.text + row.topic + row.id).toLowerCase().includes(q));
}
function renderList() {
  const rows = state.rows.filter(matches);
  if (!rows.some(r=>r.id === selected)) selected = (rows.find(r=>negative(r) && !r.alert_read) || rows[0])?.id;
  $("list-count").textContent = rows.length + " 条" + (state.stats.unread ? " · " + state.stats.unread + " 条未读提醒" : "");
  const tabs = ["全部", "差评", "中评", "好评"];
  $("filters").innerHTML = tabs.map(f=>{
    const count = f === "全部" ? state.stats.total : state.stats.counts[f];
    return `<button data-filter="${f}" aria-pressed="${filter === f}" class="${filter === f?"on":""}">${f}<span>${count}</span></button>`;
  }).join("");
  $("review-list").innerHTML = rows.map(r=>`
    <button class="review ${r.id === selected?"selected":""}" data-review="${r.id}" aria-pressed="${r.id===selected}">
      <div class="review-top">${pill(r.category)} ${r.id}
        ${negative(r) && !r.alert_read ? '<span class="unread">未读</span>':""}
        <time>${r.created}</time>
      </div>
      <p>${escapeHTML(r.text)}</p>
      <div class="review-meta"><span class="issue">${escapeHTML(r.topic)}</span><span>${statusOf(r)}</span></div>
    </button>`).join("") || '<div class="empty">没有匹配的评价<button class="btn" data-filter="全部">清除筛选</button></div>';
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
  $("search").disabled = false;
  if (!r) {
    $("main").classList.remove("focused");
    $("detail").innerHTML = '<p class="empty">选择收件箱里的评价，查看草稿。</p>';
    return;
  }
  const locked = viewing || Boolean(r.sent);
  const signal = negative(r) ? `<div class="alert">
    <strong>${icon("bell")}差评提醒</strong><span>${escapeHTML(r.topic)}</span>
    ${viewing ? "" : r.alert_read ? '<small>已读</small>' : '<button data-action="read">标记已读</button>'}
    </div>` : `<div class="row context">${pill(r.category)}<small>${escapeHTML(r.topic)}</small></div>`;
  const quality = locked ? "" : `<div class="audit"><span>草稿质量</span>
    <button class="btn tiny" aria-pressed="${r.quality === "合格"}" data-action="pass">合格</button>
    <button class="btn tiny" aria-pressed="${r.quality === "需改进"}" data-action="fail">需改进</button>
    <button class="plain" data-action="restore">还原初稿</button>
  </div>`;
  const controls = locked ? "" : `<div class="actions">
    <button class="btn" id="save-draft" data-action="edit" disabled>保存修改</button>
    <button class="btn" id="confirm-draft" data-action="confirm">店主确认</button>
    <button class="btn" id="send-draft" data-action="send">模拟发送 ${icon("arrow")}</button>
  </div>`;
  $("detail").innerHTML = `
    <div class="line detail-title"><div class="row"><h2 id="review-title" tabindex="-1">评价原文</h2><span class="code">${r.id}</span></div>
      <time class="code">${r.created}</time></div>
    ${signal}
    <p class="source">${escapeHTML(r.text)}</p>
    <div class="flags"><span>首次预测 <b>${r.initial}</b></span>
      <span>当前来源 <b>${r.mode}</b></span>
      ${locked?"":`<label>人工校正<select id="correct" aria-label="人工校正分类">
        ${labels.map(l=>`<option ${l===r.category?"selected":""}>${l}</option>`).join("")}
      </select></label>`}
    </div>
    <div class="editor">
      <div class="line"><h2>${viewing?"规则初稿":r.sent?"回执内容":"回复草稿"}</h2>
        <small class="draft-title">V${viewing?1:r.version} · ${viewing?"只读":statusOf(r)}</small></div>
      <textarea id="draft" rows="3" maxlength="500" aria-label="回复草稿" aria-describedby="editor-hint editor-error" ${locked?"readonly":""}>${escapeHTML(r.draft)}</textarea>
      <div class="line"><small id="editor-hint">${viewing?"访客仅可查看初稿":r.sent?"此版本已锁定":"请核对具体事由、措辞和隐私。"}</small>
      <small id="draft-length"></small></div>
      <p id="editor-error" role="alert" hidden></p>
    </div>
    ${quality}${controls}
    ${r.sent ? `<div class="status-info" id="receipt" tabindex="-1">${icon("tick")}<b>模拟回执</b> <span class="code">${r.sent.number}</span>
      <span>店主已确认 V${r.sent.version} · ${r.sent.time}</span></div>` :
      confirmed(r) ? `<div class="status-info">${icon("tick")}店主已确认 V${r.version}，修改后须重新确认。</div>` : ""}
    <div id="cloud-slot"></div>`;
  draftChanged();
  renderCloud();
}
function draftChanged() {
  const r = current();
  const draft = $("draft").value;
  dirty = draft.trim() !== r.draft;
  $("search").disabled = dirty;
  $("draft-length").textContent = draft.length + "/500";
  $("editor-error").hidden = true;
  $("draft").removeAttribute("aria-invalid");
  if (!$("save-draft")) return;
  $("save-draft").disabled = !dirty;
  $("confirm-draft").disabled = dirty || confirmed(r) || r.quality === "需改进";
  $("send-draft").disabled = dirty || !confirmed(r);
  for (const b of document.querySelectorAll(".actions .btn")) b.classList.toggle("dark", !b.disabled);
  for (const b of document.querySelectorAll(".audit .btn")) b.disabled = dirty;
  document.querySelector('[data-action="restore"]').textContent = dirty ? "撤销修改" : "还原初稿";
  document.querySelector(".draft-title").textContent = "V" + r.version + " · " + (dirty ? "未保存" : statusOf(r));
  const previous = document.querySelector("#detail .status-info");
  if (previous) previous.hidden = dirty;
  $("editor-hint").textContent = dirty ? "修改尚未保存，保存后需重新确认。" :
      r.quality === "需改进" ? "请完善草稿或重新标记质量。" : "请核对具体事由、措辞和隐私。";
}
function renderCloud() {
  const r = current();
  if (!$("cloud-slot") || !r || !state.cloud_enabled || r.sent || confirmed(r)) return;
  const suggestion = r.suggestion;
  const working = cloudJobs.has(state.epoch+r.id);
  $("cloud-slot").innerHTML = `<div class="cloud">
    <div class="line"><small>可选云端复核 · 仅提交内置样例</small>
      <button class="btn tiny" data-action="cloud" ${working?"disabled":""}>${working?"等待响应…":"获取建议"}</button></div>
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
  const matrix = labels.map(a=>`<tr><th>${a}</th>${labels.map(p=>`<td class="${a===p?"diag":s.matrix[a][p]?"miss":""}">${s.matrix[a][p]}</td>`).join("")}</tr>`).join("");
  const rows = state.rows.filter(r=>r.corrections || (r.expected && r.expected!==r.initial));
  const lines = [
    ["有人工校正的评价",s.adjusted+" 条"],["不同的规则初稿",s.unique+" / "+s.total],
    ["草稿合格 / 需改进 / 未标记", [s.quality_pass,s.quality_fail,s.total-s.quality_pass-s.quality_fail].join(" / ")],
    ["已确认待发送",s.confirmed+" 条"],["已生成模拟回执",s.sent+" 条"],
    ["首次差评提醒最长耗时",s.alert_max_ms===null?"—":s.alert_max_ms+" ms"]
  ];
  if (demo) lines.push(["逐条云端复核",s.cloud_count ? s.cloud_correct+" / "+s.cloud_count : "未运行"]);
  $("stats").innerHTML = `<div class="line report-head"><h1><span>${demo?"内置样例":"匿名演练"}</span> 质量报告</h1>
    ${viewing || !s.total ? "" : `<div class="end">
      ${demo?'<button class="btn" id="csv">导出初稿 CSV</button>':""}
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
      <p class="muted">质量标记由店主逐条填写。提醒耗时仅计本地服务端首次判定。</p></section>
    ${batchReport(s)}
    <section class="panel discrepancies"><h2>首次错分与人工校正</h2>
      ${rows.map(r=>`<button class="line jump" data-jump="${r.id}"><span class="code">${r.id}</span><span class="copy">${escapeHTML(r.text)}</span>
        ${r.expected?"预标 "+r.expected:""}　首次 ${pill(r.initial)} 当前 ${pill(r.category)} ${icon("arrow")}</button>`).join("") ||
        '<p class="muted">当前没有错分或校正记录。</p>'}</section></div>`;
}

async function switchArea(area) {
  if (pending || !await discard()) return;
  await update("state", undefined, "", area);
}
async function navigate(target) {
  if (pending || !await discard()) return;
  page = target;
  $("main").classList.remove("focused");
  render();
  scrollTo(0,0);
}
async function chooseFilter(next) {
  const group = document.activeElement.closest("[data-metric]") ? "metric" : "filter";
  if (pending || !await discard()) return;
  filter = next;
  selected = null;
  $("search").value = "";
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
}
async function fetchSuggestion(row) {
  const key = state.epoch + row.id;
  if (cloudJobs.has(key)) return;
  if (!await ask("获取云端建议？", "将仅提交这一条内置合成评价，分类和拟稿各调用一次比赛接口，可能消耗额度。只有采纳才会替换当前草稿。", "获取建议")) return;
  const target = ref(row);
  cloudJobs.add(key);
  renderCloud();
  try {
    for (const phase of ["classify","draft"]) {
      const next = await request("cloud/"+phase, target, "demo");
      if (state.epoch !== next.epoch) return;
      const updated = next.rows.find(r=>r.id===row.id);
      const local = state.rows.find(r=>r.id===row.id);
      if (!local || local.version !== updated.version || confirmed(local)) return;
      local.suggestion = updated.suggestion;
      if (phase === "classify" && updated.suggestion?.category === "差评") announce(row.id + " 云端建议判为差评，请复核。");
      if (selected === row.id) renderCloud();
    }
  } catch (error) {
    notice(error.message, true);
  } finally {
    cloudJobs.delete(key);
    if (selected === row.id) renderCloud();
  }
}
async function act(action) {
  const r = current();
  if (!r || pending || viewing) return;
  const data = ref(r);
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
  if (action === "read") return update("read",data,"提醒已读，仍可继续处理。");
  if (action === "pass" || action === "fail") {
    const value = action === "pass" ? "合格" : "需改进";
    return update("quality",{...data,value:r.quality===value?null:value}, "质量标记已更新。");
  }
  if (action === "confirm" && await ask("确认当前回复 V"+r.version+"？", "请核对事由与隐私。确认后可生成一次模拟回执，不会联系顾客。", "确认此版本", r))
    return update("confirm",data,"店主已确认当前版本。");
  if (action === "send")
    return update("send",{...data,ticket:state.tickets[r.id]},"已生成本地模拟回执。");
  if (action === "restore" && await ask("还原为初始分类和草稿？","将清除当前修改、质量标记及确认。","还原初稿"))
    return update("restore",data,"已恢复首次规则结果。");
  if (action === "cloud") return fetchSuggestion(r);
  if (action === "adopt" && await ask("采纳云端建议？", "将以云端分类与草稿替换当前版本，需重新审核。","采纳建议"))
    return update("adopt",{...data,suggestion:r.suggestion.id},"已采纳为新版本，请审核。");
}
async function download(csv) {
  const response = await fetch(csv?"/api/samples.csv":"/api/report",{headers:byArea(scope)});
  if (!response.ok) return notice("导出失败，请刷新当前演练区。",true);
  const blob = csv ? await response.blob() :
    new Blob([JSON.stringify(await response.json(),null,2)],{type:"application/json"});
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = csv?"模拟评价分类与草稿.csv":(scope==="demo"?"内置样例":"匿名演练")+"质量报告.json";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),2000);
}

$("nav-work").onclick = () => navigate("work");
$("nav-stats").onclick = () => navigate("stats");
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
  if (!await discard()) return;
  $("main").classList.remove("focused");
  renderDetail();
  scrollTo(0,lastScroll);
  const selectedRow = document.querySelector(".review.selected");
  selectedRow?.focus({preventScroll:true});
  selectedRow?.scrollIntoView({block:"nearest"});
};
$("search").oninput = () => {
  if (dirty) return notice("请先保存草稿。",true);
  renderList();
  renderDetail();
};
$("detail").oninput = e => {
  if (e.target.id==="draft") draftChanged();
};
$("detail").onchange = async e => {
  if (e.target.id!=="correct") return;
  const r = current(), next = e.target.value;
  e.target.value = r.category;
  if (!await discard()) return;
  if (await ask("将当前评价改为"+next+"？","保留首次预测，重新生成草稿并撤销先前确认。","校正并重拟"))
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
  if (!await discard()) return;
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
  if (await update("import",{lines:values,anonymous:$("sim-check").checked},"已读入 "+values.length+" 条匿名评价。","local")) {
    $("add-form").reset();
    $("importer").close();
    $("inbox-title").focus({preventScroll:true});
  }
};
$("importer").onclose = ()=>$("add-form").reset();
window.addEventListener("beforeunload", e=>{ if (dirty) {e.preventDefault(); e.returnValue = true;} });
start();
