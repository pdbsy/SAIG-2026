import {drawCard, downloadFile, canShare} from "./share.js";

const $ = id => document.getElementById(id);
const state = {
  config: null, persona: "bright", record: "agreed", diary: null,
  editing: false, raw: false, mobileReplay: false, request: 0, render: 0, file: null,
  drafts: new Map(),
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) writeText(node, text);
  return node;
}

// Avoid splitting "4 分" or "16:30" between lines on narrow screens.
function writeText(node, text) {
  const parts = text.split(/(\d{1,2}:\d{2}|\d+ *(?:个虚拟积分|分))/u);
  node.replaceChildren(...parts.map((part, index) => {
    if (index % 2 === 0) return part;
    const value = document.createElement("span");
    value.className = "amount";
    value.textContent = part;
    return value;
  }));
}

async function json(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "服务暂不可用。");
  return data;
}

async function fetchDiary(recordId, persona) {
  const diary = await json("/api/diary", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({recordId, persona}),
  });
  if(diary.mode!=="cloud"||!Array.isArray(diary.entries)||!Array.isArray(diary.selected))throw new Error("比赛模型未返回合规日记。");
  return diary;
}

function message(error) {
  $("error").querySelector("span").textContent = error || "";
  $("error").hidden = !error;
  if (error) $("error").scrollIntoView({block: "nearest"});
}

function avatar(id) {
  const image = element("img");
  image.src = "/avatar.svg#" + id;
  image.alt = "";
  return image;
}

function currentKey(persona = state.persona) {
  return state.record + "/" + persona;
}

function sentences(diary) {
  return diary.entries.map((entry, i) => entry.options[diary.selected[i]].replaceAll("{peer}", "青豆"));
}

function origin(diary) {
  if (diary.edited) return "比赛模型文案 · 已换句";
  return "AI 生成文案 · 云端编排";
}

function selectPersona(id) {
  state.persona = id;
  try { localStorage.setItem("saig16-persona", id); } catch {}
  updateSelection();
  load();
}

function updateSelection() {
  $("greeting").textContent = state.config.personas[state.persona].greeting;
  for (const button of $("personas").children) {
    button.setAttribute("aria-pressed", String(button.dataset.persona === state.persona));
  }
}

function setupSelectors() {
  $("personas").replaceChildren();
  for (const [id, persona] of Object.entries(state.config.personas)) {
    const button = element("button", "persona-btn");
    button.dataset.persona = id;
    button.append(avatar(id), persona.name);
    button.onclick = () => { if (id !== state.persona) selectPersona(id); };
    $("personas").append(button);
  }
  $("personas").onkeydown = event => {
    const step = {ArrowLeft: -1, ArrowRight: 1}[event.key];
    if (!step || event.altKey || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    const choices = Array.from($("personas").children);
    const index = choices.indexOf(event.target.closest("button"));
    const next = choices[(index + step + choices.length) % choices.length];
    next.focus();
    next.click();
  };
  $("record-select").replaceChildren();
  for (const [id, record] of Object.entries(state.config.records)) {
    $("record-select").add(new Option(record.label, id));
  }
  $("record-select").value = state.record;
  $("record-select").onchange = event => {
    state.record = event.target.value;
    load();
  };
  updateSelection();
}

function renderDialogue() {
  const diary = state.diary;
  const compact = matchMedia("(max-width:860px)").matches;
  const expanded = $("history").classList.contains("open");
  $("source").textContent = compact ? (expanded ? "收起对话" : "查看原话") :
    (state.raw ? "查看性格回放" : "查看原话");
  if (compact) $("source").setAttribute("aria-expanded", String(expanded));
  else $("source").removeAttribute("aria-expanded");
  const showRaw = compact ? !state.mobileReplay : state.raw;
  $("mobile-play").textContent = showRaw ? "按性格回放" : "查看原话";
  $("units").hidden = diary?.recordId === "umbrella";
  $("speaker-label").textContent = showRaw ? "原始对话" : "按性格回放";
  $("dialogue").replaceChildren();
  if (!diary) return;
  for (const event of diary.dialogue) {
    const row = element("article", "event " + event.speaker);
    const meta = element("div", "event-meta");
    const self = event.speaker === "self";
    const text = element("div", "event-content");
    meta.append(element("strong", "", self ? "米粒 · 我" : "青豆"),
      element("span", "", "第 " + event.round + " 轮"), element("time", "", event.time));
    text.append(meta, element("p", "bubble", showRaw ? event.original : event.speech));
    row.append(avatar(self ? diary.persona : "peer"), text);
    $("dialogue").append(row);
  }
  $("facts").textContent = diary.disclaimer;
}

function setActions(ready) {
  for (const id of ["download", "preview", "save-card", "native-share"]) $(id).disabled = !ready;
}

function clearImage() {
  ++state.render;
  state.file = null;
  setActions(false);
  $("share-note").textContent = "";
  $("image-note").textContent = "";
  $("card").width = 0;
  $("card").removeAttribute("aria-label");
}

async function refreshImage() {
  clearImage();
  const revision = state.render;
  if (!state.diary) return;
  const diary = state.diary;
  const hidden = $("privacy").checked;
  if (!hidden) $("share-note").textContent = "分享图将保留虚构昵称、日期和碰面细节。";
  try {
    const art = $("meadow");
    await art.decode();
    if (state.render !== revision) return;
    const file = await drawCard($("card"), art, diary, state.config.personas[diary.persona].name,
      sentences(diary), hidden, origin(diary));
    if (state.render !== revision) return;
    state.file = file;
    $("native-share").hidden = !canShare(file);
    setActions(true);
  } catch {
    if (state.render === revision) message("分享图暂时无法生成，请刷新页面或重试。");
  }
}

function appendOriginals(row, entry, diary) {
  if (!entry.sources.length) return;
  const label = "第 " + entry.sources.join("、") + " 轮";
  const trigger = element("button", "round-link", label);
  const quotes = element("div", "originals");
  quotes.id = "original-" + entry.key;
  quotes.hidden = true;
  for (const round of entry.sources) {
    const event = diary.dialogue.find(item => item.round === round);
    const quote = element("p");
    quote.append(element("b", "", event.speaker === "self" ? "米粒" : "青豆"),
      element("time", "", event.time), element("span", "", "“" + event.original + "”"));
    quotes.append(quote);
  }
  trigger.setAttribute("aria-label", "核对" + label + "原话");
  trigger.setAttribute("aria-controls", quotes.id);
  trigger.setAttribute("aria-expanded", "false");
  trigger.onclick = () => {
    quotes.hidden = !quotes.hidden;
    trigger.setAttribute("aria-expanded", String(!quotes.hidden));
  };
  row.append(trigger, quotes);
}

function renderEntries() {
  const diary = state.diary;
  $("edit").setAttribute("aria-pressed", String(state.editing));
  $("edit").querySelector("span").textContent = state.editing ? "完成编辑" : "编辑日记";
  $("edit-help").hidden = !state.editing;
  $("entries").replaceChildren();
  sentences(diary).forEach((sentence, index) => {
    const entry = diary.entries[index];
    const row = element("div", "entry");
    const text = element("p", "entry-text", sentence);
    row.append(text);
    if (state.editing) {
      const button = element("button", "change-btn", "换一句");
      button.setAttribute("aria-label", entry.label + "，换一句");
      button.onclick = () => {
        diary.selected[index] = 1 - diary.selected[index];
        diary.edited = true;
        writeText(text, sentences(diary)[index]);
        $("diary-origin").textContent = origin(diary);
        refreshImage();
      };
      row.append(button);
    } else {
      appendOriginals(row, entry, diary);
    }
    $("entries").append(row);
  });
  $("diary-origin").textContent = origin(diary);
}

function render(diary) {
  state.diary = diary;
  state.editing = false;
  const art = diary.persona === "bright" ? "/meadow.svg" : "/meadow.svg#" + diary.persona;
  if ($("meadow").getAttribute("src") !== art) $("meadow").src = art;
  $("subject").textContent = diary.subject;
  $("signature").textContent = "米粒的日记 · " + state.config.personas[diary.persona].name;
  $("rounds").textContent = "共 " + diary.dialogue.length + " 轮对话";
  $("result-status").textContent = diary.status;
  $("result-status").className = diary.recordId;
  $("result").className = diary.recordId;
  $("result").replaceChildren(element("b", "", "协商结果"), element("span", "", diary.result));
  renderDialogue();
  renderEntries();
  refreshImage();
}

function prepare() {
  ++state.request;
  $("cloud-panel").hidden = true;
  $("error").hidden = true;
  $("privacy").checked = true;
  const previous = state.drafts.get(currentKey());
  if (previous) render(previous);
  else {
    state.diary = null;
    clearImage();
    for (const id of ["entries", "dialogue", "result", "facts", "result-status", "signature", "rounds", "diary-origin"]) $(id).replaceChildren();
    $("subject").textContent = "待生成日记";
    $("entries").textContent = "选择虚构场景和性格，点击生成日记。";
    $("edit-help").hidden = true;
  }
  document.querySelector(".paper").setAttribute("aria-busy", "false");
  $("generate").disabled = false;
  $("generate").textContent = previous ? "重新生成" : "生成日记";
  $("compare").disabled = $("edit").disabled = !previous;
  $("privacy").disabled = false;
}

async function load(force = false) {
  const key = currentKey();
  const previous = state.drafts.get(key);
  if (previous && !force) { prepare(); return; }
  prepare();
  const request = ++state.request;
  $("generate").disabled = $("compare").disabled = $("edit").disabled = true;
  $("generate").textContent = "比赛模型编排中…";
  $("privacy").disabled = true;
  const paper = document.querySelector(".paper");
  paper.setAttribute("aria-busy", "true");
  try {
    const diary = await fetchDiary(state.record, state.persona);
    if (state.request !== request) return;
    state.drafts.set(key, diary);
    render(diary);
  } catch (error) {
    if (state.request !== request) return;
    message(error.message + (previous ? " 已保留当前日记。" : " 请重试。"));
  } finally {
    if (state.request === request) {
      paper.setAttribute("aria-busy", "false");
      $("generate").textContent = state.diary ? "重新生成" : "生成日记";
      $("generate").disabled = false;
      $("privacy").disabled = false;
      $("compare").disabled = $("edit").disabled = !state.diary;
    }
  }
}

async function compare() {
  const request = state.request;
  const record = state.record;
  $("compare").disabled = true;
  try {
    const diaries = await Promise.all(Object.keys(state.config.personas).map(id =>
      state.drafts.get(currentKey(id)) || fetchDiary(record, id)));
    if (state.request !== request) return;
    $("versions").replaceChildren();
    $("compare-caption").textContent = state.diary.subject + " · " + state.diary.status + " · " + state.diary.result;
    for (const diary of diaries) {
      state.drafts.set(currentKey(diary.persona), diary);
      const article = element("article", "version");
      const title = element("h3");
      title.append(avatar(diary.persona), state.config.personas[diary.persona].name);
      article.append(title);
      for (const text of sentences(diary)) article.append(element("p", "", text));
      article.append(element("strong", "", origin(diary)));
      $("versions").append(article);
    }
    $("compare").disabled = false;
    $("compare").focus({preventScroll: true});
    $("compare-dialog").showModal();
  } catch {
    if (state.request === request) message("三篇对比暂时无法打开，请重试。");
  } finally {
    if (state.request === request) $("compare").disabled = false;
  }
}

function save() {
  if (!state.file) return;
  downloadFile(state.file);
  const note = $("privacy").checked ? "已请求下载 PNG，已脱敏。" : "已请求下载 PNG，保留原始细节。";
  $("share-note").textContent = $("image-note").textContent = note;
}

async function share() {
  if (!state.file) return;
  const file = state.file;
  try {
    await navigator.share({files: [file], title: "豚豚日记"});
  } catch (error) {
    if (state.file !== file) return;
    $("image-note").textContent = error.name === "AbortError" ?
      "已取消分享，可继续保存图片。" : "这里无法打开系统分享，请保存图片。";
  }
}

async function init() {
  try {
    state.config = await json("/api/bootstrap");
    try {
      const id = localStorage.getItem("saig16-persona");
      if (Object.hasOwn(state.config.personas, id)) state.persona = id;
    } catch {}
    setupSelectors();
    $("generate").hidden = false;
    $("reset").disabled = false;
    $("source").disabled = false;
    prepare();
  } catch {
    message("无法载入示例。请检查本地服务，再重试。");
  }
}

$("source").disabled = $("reset").disabled = true;
$("reset").onclick = () => {
  state.drafts.clear();
  state.record = "agreed";
  state.raw = false;
  state.mobileReplay = false;
  $("history").classList.remove("open");
  $("privacy").checked = true;
  $("record-select").value = "agreed";
  state.persona = "bright";
  updateSelection();
  prepare();
};
$("retry").onclick = () => state.config ? load(true) : init();
$("source").onclick = () => {
  if (matchMedia("(max-width:860px)").matches) {
    state.mobileReplay = false;
    $("history").classList.toggle("open");
  } else state.raw = !state.raw;
  renderDialogue();
};
$("mobile-play").onclick = () => {
  state.mobileReplay = !state.mobileReplay;
  renderDialogue();
};
matchMedia("(max-width:860px)").addEventListener("change", renderDialogue);
$("edit").onclick = () => { state.editing = !state.editing; renderEntries(); };
$("compare").onclick = compare;
$("privacy").onchange = refreshImage;
$("preview").onclick = () => {
  $("image-note").textContent = $("privacy").checked ? "已隐藏昵称、日期和碰面细节" : "图片保留虚构昵称、日期和碰面细节";
  $("image-dialog").showModal();
};
$("download").onclick = $("save-card").onclick = save;
$("native-share").onclick = share;
for (const button of document.querySelectorAll(".close")) button.onclick = () => button.closest("dialog").close();
$("generate").onclick = () => {
  $("cloud-panel").hidden = false;
  $("confirm-cloud").focus();
};
$("confirm-cloud").onclick = () => load(true);
$("cancel-cloud").onclick = () => { $("cloud-panel").hidden = true; $("generate").focus(); };
init();
