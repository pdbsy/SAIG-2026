"use strict";
const $ = id => document.getElementById(id);
const statuses = {valid:"已计入", awaiting:"待互评", held:"待复核", confirmed:"确认异常", breach:"责任违约",
  cancelled:"已取消", active:"进行中", cleared:"已排除误报", pending:"待复核", ready:"待触发", safe:"未触发"};
const stagedOrders = {history:"164", pair:"192", burst:"197", cycle:"200"};
const recommended = {"164":4, "192":4, "197":4, "200":4};
const pageSize = 8;
const publicPage = location.pathname === "/rule";
const api = demo.api;
const paths = {
  book:"M3 4h5q4 0 4 3v14q0-3-4-3H3z M21 4h-5q-4 0-4 3v14q0-3 4-3h5z",
  reset:"M3 11a9 9 0 1 1 2 7M3 5v6h6",
  swap:"M3 7h17l-4-4M21 17H4l4 4",
  play:"M7 4l12 8-12 8z",
  search:"M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M15.5 15.5L22 22",
  order:"M5 3h14v18l-3-2-4 2-4-2-3 2zM9 8h6M9 12h4",
  check:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 12l3 3 5-6",
  clock:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2",
  alert:"M12 2 3 6v6q0 6 9 10 9-4 9-10V6zM12 8v4M12 16h.01",
  other:"M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4",
  lock:"M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3M12 14v3",
  burst:"M13 2 4 14h7l-1 8 10-13h-8z",
  cycle:"M12 6a2.5 2.5 0 1 1 .1 0M4 21a2.5 2.5 0 1 1 .1 0M20 21a2.5 2.5 0 1 1 .1 0M16 6l4 7M4 13l4-7M9 19h6",
  people:"M14 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M8 10a3.5 3.5 0 1 1 .1 0M16 4a3.5 3.5 0 0 1 0 6.5M17 14q5 0 5 6",
  bag:"M3 7h18v14H3zM8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12q9 4 18 0M12 12v4",
  map:"M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15",
  files:"M6 4h10l4 4v13H6zM16 4v5h4M10 13h6M10 17h4",
  flask:"M9 3h6M10 3v7l-6 9q-1 2 1 2h14q2 0 1-2l-6-9V3M8 14h8"
};
const activityIcons = ["files","people","book","bag","map","flask"];
let state, selected = "184", profileUser = "u-甲", page = 1, busy = false;
let currentTab = "ledger", queue = "all", noticeTimer;
let change = null, category = "example", filter = "all", query = "";
function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text !== undefined && text !== null) el.textContent = text;
  if (className) el.className = className;
  return el;
}
function button(text, fn, cls = "outline") {
  const el = node("button", text, cls);
  el.type = "button";
  el.addEventListener("click", fn);
  return el;
}
function icon(type) {
  const uri = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(uri,"svg"), path = document.createElementNS(uri,"path");
  svg.setAttribute("viewBox","0 0 24 24");
  svg.setAttribute("aria-hidden","true");
  svg.classList.add("icon");
  path.setAttribute("d", paths[type]);
  svg.append(path);
  return svg;
}
document.querySelectorAll("[data-icon]").forEach(el => el.prepend(icon(el.dataset.icon)));
const tag = status => node("span",statuses[status],"tag "+status);
const name = user => state.profiles[user].name;
const order = id => state.orders.find(o => o.id === id);
const number = (value, suffix = "") => value === null ? "暂无记录" : value.toFixed(1) + suffix;
const time = stamp => stamp.slice(5,16).replace("T"," ");
function notice(text, error = false) {
  clearTimeout(noticeTimer);
  $("notice").hidden = !text;
  $("notice").textContent = text;
  $("notice").classList.toggle("error",error);
  if (!error) noticeTimer = setTimeout(() => { $("notice").hidden = true; },2900);
}
async function mutate(path, data, done) {
  if (busy || !state) return;
  busy = true;
  try {
    const result = await api(path,data);
    const old = state;
    state = result.state;
    change = null;
    if (done) done(old);
    render();
    notice(result.message);
    return true;
  } catch (error) {
    if (path === "rate") throw error;
    notice(error.message,true);
  }
  finally { busy = false; }
}
function switchTab(tab) {
  if (publicPage && tab !== "rules") return;
  if (!publicPage) history.replaceState(null,"","/00"+(tab === "risks" ? "#risks" : ""));
  currentTab = tab;
  for (const id of ["ledger","risks","rules"]) $(id).hidden = id !== tab;
  $("shortcuts").hidden = tab !== "ledger";
  $("rules-link").hidden = tab !== "rules";
  $("metrics").hidden = tab === "rules";
  $("heading").textContent = {ledger:"互助信用台账", risks:"异常复核", rules:"公开信用规则"}[tab];
  for (const el of document.querySelectorAll("[data-tab]")) {
    const active = tab === el.dataset.tab;
    el.classList.toggle("active",active);
    if (active) el.setAttribute("aria-current","page");
    else el.removeAttribute("aria-current");
  }
  window.scrollTo(0,0);
}
function setFilters(group = "all", status = "all", text = "") {
  category = $("group-filter").value = group;
  filter = $("status-filter").value = status;
  query = $("search").value = text;
  page = 1;
}
function showOrder(item,user) {
  selected = item?.id;
  if (!item) return;
  const users = [item.requester,item.helper];
  profileUser = users.includes(user) ? user : (users.includes("u-甲") ? "u-甲" : item.requester);
}
function goTo(id,user) {
  const item = order(id);
  setFilters(item.group);
  page = Math.floor(state.orders.filter(o => o.group === item.group).findIndex(o => o.id === id)/pageSize)+1;
  showOrder(item,user);
  switchTab("ledger");
  render();
}
function replay(id) {
  mutate("replay",{order_id:id}, () => {
    const item = order(id);
    setFilters(item.group);
    showOrder(item);
    switchTab("ledger");
  });
}
function reset(mode) {
  const route = mode === "staged" ? "stage" : "reset";
  mutate(route,route === "stage" ? {} : {mode}, () => {
    queue = "all";
    setFilters("example");
    showOrder(order("184"));
    switchTab(mode === "staged" ? "risks" : "ledger");
  });
}
function isStatus(item, key) {
  if (key === "other") return ["breach","active","cancelled"].includes(item.effective);
  if (key === "paused") return ["held","confirmed"].includes(item.effective);
  return key === "all" || key === item.effective;
}
function renderMetrics() {
  const cards = [["all","模拟订单","order"], ["valid","有效双评","check"], ["awaiting","待互评","clock"],
    ["paused","暂停计分","alert"], ["other","其他状态","other"]];
  const buttons = cards.map(([key,label,symbol]) => {
    const count = state.orders.filter(o => isStatus(o,key)).length;
    const el = button("", () => {
      setFilters("all",key);
      switchTab("ledger");
      render();
      if (innerWidth <= 860) $("orders").scrollIntoView();
    }, "metric "+key);
    el.title = key === "other" ? "查看责任违约、进行中和取消的订单" : "筛选"+label;
    el.setAttribute("aria-pressed",String(currentTab === "ledger" && category === "all" && key === filter && !query));
    el.append(icon(symbol),node("span",label),node("strong",count));
    return el;
  });
  $("metrics").replaceChildren(...buttons);
  $("risk-badge").textContent = state.findings.filter(f => f.decision === "pending").length;
}
function matching() {
  const q = query.trim().toLowerCase().replace(/^#/,"");
  return state.orders.filter(item => (category === "all" || item.group === category) && isStatus(item,filter)
    && [item.id,name(item.requester),name(item.helper),item.activity].some(v => v.toLowerCase().includes(q)));
}
function renderLedger() {
  const filtered = matching();
  const pages = Math.max(1,Math.ceil(filtered.length/pageSize));
  page = Math.min(pages,Math.max(page,1));
  const rows = filtered.slice((page-1)*pageSize,page*pageSize);
  if (!rows.some(o => o.id === selected)) showOrder(rows[0]);
  $("result-count").textContent = filtered.length+" 单";
  $("page-label").textContent = filtered.length ? "第 "+page+" / "+pages+" 页" : "暂无结果";
  $("prev").disabled = page <= 1;
  $("next").disabled = page >= pages;
  $("all").textContent = category === "all" && filter === "all" && !query ? "回到同学甲" : "查看全部订单";
  const list = $("order-rows");
  list.replaceChildren();
  for (const item of rows) {
    const active = item.id === selected;
    const row = button("", () => {
      showOrder(item);
      renderLedger();
      $("detail").focus({preventScroll:true});
      if (innerWidth <= 860) $("detail").scrollIntoView();
    }, "row record" + (active ? " selected" : ""));
    row.dataset.order = item.id;
    row.setAttribute("aria-pressed",String(active));
    const activity = node("span",null,"activity");
    const text = node("span",item.activity);
    text.append(node("small","#"+item.id));
    activity.append(icon(activityIcons[(Number(item.id)-1)%6]),text);
    const people = node("span",name(item.requester),"people");
    people.append(node("small",name(item.helper)));
    const progress = item.status === "completed" ? Object.keys(item.ratings).length+" / 2" : "—";
    row.append(activity,people,node("span",progress,"progress"),tag(item.effective));
    list.append(row);
  }
  if (!rows.length) list.append(node("p","没有匹配的订单，请换个条件或查看全部订单。","empty"));
  renderDetail();
}
async function submitRating(item,stars) {
  const turn = item.turn;
  const saved = await mutate("rate",{order_id:item.id,...turn,stars},old => {
    const updated = order(item.id);
    if (selected !== item.id) return;
    if (!isStatus(updated,filter)) setFilters(updated.group);
    showOrder(updated,profileUser);
    const before = old.profiles[profileUser], after = state.profiles[profileUser];
    if (after.score !== before.score || after.rate !== before.rate)
      change = {id:item.id, user:profileUser, before};
  });
  if (saved && selected === item.id && currentTab === "ledger") {
    ($("detail").querySelector(".star[aria-pressed=true]") || $("detail")).focus({preventScroll:true});
  }
  return saved;
}
function renderDetail() {
  const box = $("detail"), item = order(selected);
  box.replaceChildren();
  if (!item) {
    box.append(node("div","选中订单后可查看评价和明细。","panel empty"));
    return;
  }
  const panel = node("section",null,"panel detail-card");
  const head = node("div",null,"section-head");
  const title = node("h2",item.activity);
  title.prepend(node("span","#"+item.id,"order-id"));
  head.append(title,tag(item.effective));
  panel.append(head);
  const pair = node("div",null,"participants");
  const users = [item.requester,item.helper];
  users.forEach((user,i) => {
    const r = item.ratings[user];
    const side = node("div",null,"side");
    const person = node("div",null,"person");
    const link = node("a",name(user),"user-link");
    link.href = "/"+state.routes[user];
    link.target = "_blank";
    link.rel = "noopener";
    link.title = "打开用户页 /"+state.routes[user];
    person.append(node("span",name(user).replace("同学",""),"avatar"),link,node("small",i ? "帮助者":"发起人"));
    side.append(person);
    const line = node("div",null,"rating");
    if (r && item.turn) {
      line.append(node("span","已提交 · 暂不显示"));
    } else if (r) {
      line.append(node("span","给对方"),node("b","★".repeat(r.stars)+"☆".repeat(5-r.stars)),node("span",r.stars+" 星"));
      line.title = "提交时间 "+time(r.at);
    } else line.append(node("span",item.status === "completed" ? "等待评价" : "不可评价"));
    side.append(line);
    pair.append(side);
  });
  pair.insertBefore(icon("swap"),pair.lastChild);
  panel.append(pair);
  let form;
  if (item.turn) {
    const t = item.turn;
    const initial = recommended[item.id] || (item.id === "184" && t.reviewer === item.requester ? 4 : 3);
    form = demo.rating(item,name(t.reviewer)+" 给 "+name(t.target)+" 评分",
      item.ratings[t.target] ? "第 2 步 · 回评" : "第 1 步 · 首评",stars => submitRating(item,stars),initial);
    if (recommended[item.id]) form.append(node("small",["164","192"].includes(item.id) ? "选 4–5 星触发复核，选 1–3 星试正常对照。" :
      "完成回评后，按双评完成时间检查异常。"));
  } else {
    form = node("div",null,"rating-form");
    const message = {active:"订单还在进行中，完成后才能互评。",cancelled:"订单已取消，双方均不可评价。",
      breach:name(item.fault || item.requester)+" 承担违约责任，计入该同学的违约单。",
      held:"命中异常规则，本单已暂停计分。",confirmed:"复核确认异常，继续排除本单。",
      valid:"双方已互评，每人限评一次。"}[item.effective];
    const line = node("div",null,"completion");
    line.append(node("span",message));
    if (item.id === "184") line.append(button("从头互评",() => replay("184"),"link"));
    form.append(line);
  }
  panel.append(form);
  const stamp = node("div",null,"detail-end");
  stamp.append(node("small",(item.status === "completed" ? "已完成 · " : "")+time(item.scheduled_at)+" 模拟时间"));
  if (item.group in stagedOrders) stamp.append(button("查看异常复核 →",() => {
    const selector = '[data-rule="'+item.group+'"]';
    if (!document.querySelector(selector)) queue = "all";
    switchTab("risks");
    renderRisks();
    document.querySelector(selector).focus();
  },"link"));
  else stamp.append(button("查看订单列表 ↓",() => $("orders").scrollIntoView(),"link mobile"));
  panel.append(stamp);
  box.append(panel,scoreCard(users,item));
}
function scoreCard(users,item) {
  const p = state.profiles[profileUser], denominator = p.C+p.B;
  const score = node("article",null,"panel score-card");
  const banner = node("div",null,"score-banner"), sh = node("div",null,"section-head");
  sh.append(node("h2",p.name+"的互助信用"),button("切换到"+name(users.find(u => u !== profileUser))+" ⇄",() => {
    profileUser = users.find(u => u !== profileUser); renderDetail();
  },"switch"));
  const values = node("div",null,"score-values");
  const recent = change && change.id === item.id && change.user === profileUser ? change.before : null;
  for (const [label,key,suffix] of [["信用分","score",""],["履约率","rate","%"]]) {
    const block = node("div"), value = node("strong",number(p[key],suffix),p[key] === null ? "missing":"");
    block.append(node("small",label));
    if (recent) block.append(node("span",number(recent[key],suffix)+" → ","before"));
    block.append(value);
    values.append(block);
  }
  banner.append(sh,values);
  const calc = node("div",null,"calc");
  calc.append(demo.scoreSummary(p));
  if (denominator) {
    calc.append(node("div","信用分 = (70 × "+p.C+" + 6 × "+p.S+") ÷ "+denominator+" = "+number(p.score)),
      node("div","履约率 = "+p.C+" ÷ "+denominator+" × 100% = "+number(p.rate,"%")));
  } else calc.append(node("div","计入订单为零，暂不计算信用分或履约率。"));
  score.append(banner,calc);
  const entries = node("details",null,"entries");
  entries.open = item.effective === "valid" && item.id === "184";
  entries.append(node("summary","逐单计分明细 · "+p.entries.length+" 单"));
  for (const entry of p.entries) {
    const row = button("",() => goTo(entry.id,profileUser),"entry-row");
    const explanation = entry.C ? "收到 "+entry.S+" 星 · 70 + 6 × "+entry.S : entry.B ? "本人违约" :
      entry.effective === "breach" ? "对方违约" : statuses[entry.effective];
    row.append(node("b","#"+entry.id),node("span",explanation),
      node("strong",entry.C || entry.B ? entry.points+" 分" : "不计入"));
    entries.append(row);
  }
  score.append(entries);
  return score;
}
function riskIcon(key) {
  const marker = node("span",null,"risk-icon "+key);
  marker.append(icon(key === "pair" ? "swap" : key === "history" ? "clock" : key));
  return marker;
}
function renderRisks() {
  const grid = $("risk-grid");
  grid.replaceChildren();
  const pending = state.findings.filter(f => f.decision === "pending").length;
  const totals = {all:Object.keys(state.rules).length,pending,done:state.findings.length-pending};
  $("risk-desc").textContent = "待复核 "+pending+" 组（"+(state.counts.held || 0)+" 单） · 已确认异常 "+
    (state.counts.confirmed || 0)+" 单。点订单号核对双方评价，按组模拟复核。";
  for (const btn of document.querySelectorAll("[data-queue]")) {
    const key = btn.dataset.queue;
    btn.setAttribute("aria-pressed",String(key === queue));
    btn.textContent = {all:"全部",pending:"待复核",done:"已处理"}[key]+" "+totals[key];
  }
  const groups = Object.entries(state.rules).map(([rule,details]) => {
    const finding = state.findings.find(f => f.rule === rule);
    const kind = !finding ? "other" : finding.decision === "pending" ? "pending" : "done";
    return {rule,details,finding,kind};
  });
  const rank = {pending:0,other:1,done:2};
  for (const {rule,details,finding,kind} of groups.sort((a,b) => rank[a.kind]-rank[b.kind])) {
    if (queue !== "all" && queue !== kind) continue;
    const card = node("article",null,"panel risk-card");
    card.dataset.rule = rule;
    card.tabIndex = -1;
    card.setAttribute("aria-label",details.name);
    const id = stagedOrders[rule], last = order(id);
    const reason = node("div",null,"risk-reason"), facts = node("div",null,"risk-facts");
    const head = node("div",null,"risk-head");
    head.append(riskIcon(rule),node("h3",details.name),tag(finding?.decision || (last.turn ? "ready" : "safe")));
    reason.append(head,node("p",details.threshold,"threshold"));
    card.append(reason,facts);
    const examples = finding ? finding.orders.map(order) : state.orders.filter(o => o.group === rule);
    const evidence = node("div",null,"evidence");
    const span = (new Date(examples.at(-1).scheduled_at)-new Date(examples[0].scheduled_at))/60000;
    const duration = span >= 2880 ? span/1440+" 天" : span >= 60 ? span/60+" 小时" : span+" 分钟";
    evidence.append(node("strong",duration+"内 · "+examples.length+" 笔订单"),node("small","双方给星 / 双评时间"));
    facts.append(evidence);
    const rows = node("div",null,"evidence-rows");
    for (const item of examples) {
      const row = button("",() => goTo(item.id),"evidence-row");
      const from = item.requester, to = item.helper;
      const direction = name(from).slice(2)+" "+(item.turn ? "已评 ⇄ 待评" :
        item.ratings[from].stars+"★ ⇄ "+item.ratings[to].stars+"★")+" "+name(to).slice(2);
      row.append(node("b","#"+item.id),node("span",direction),node("small",item.turn ? "待回评" : time(item.scheduled_at)));
      rows.append(row);
    }
    facts.append(rows);
    if (rule === "history") {
      const info = node("div",null,"history-evidence");
      const matched = examples.filter(o => Object.keys(o.ratings).length === 2 &&
        Object.values(o.ratings).every(r => r.stars >= 4)).length;
      const ratios = [last.requester,last.helper].sort().map(user => {
        const total = state.profiles[user].entries.filter(e => ["valid","held","confirmed"].includes(e.effective)).length;
        return name(user).slice(2)+" "+matched+"/"+total+" ("+Math.round(100*matched/total)+"%)";
      });
      info.append(node("strong",ratios.join(" · ")),
        node("p","同样每隔 45 天互给四星，对照组各有 6 单其他互助，双方都只占 4/10（40%）。"),
        button("查看未触发的对照组 →",() => goTo("165"),"link"));
      reason.append(info);
    }
    const bottom = node("div",null,"risk-bottom");
    if (finding) {
      const desc = {pending:"这 "+examples.length+" 单暂不计分。排除误报后可恢复计分。",cleared:"已排除误报，整组恢复计分。",confirmed:"已确认异常，整组继续排除。"};
      bottom.append(node("p",desc[finding.decision]));
      const actions = node("div",null,"review-actions");
      for (const [decision,label,cls] of [["cleared","排除误报","outline"],["confirmed","确认异常","danger"]]) {
        const btn = button(label,async () => {
          if (await mutate("review",{finding_id:finding.id,decision})) {
            const target = grid.querySelector('[data-rule="'+rule+'"]') || grid.querySelector("article")
              || document.querySelector("[data-queue][aria-pressed=true]");
            target.focus();
          }
        },cls);
        btn.disabled = finding.decision === decision;
        actions.append(btn);
      }
      bottom.append(actions,button("单独重演这组 →",() => replay(id),"link"));
    } else if (last.turn) {
      bottom.append(node("p",rule === "pair" ? "已有两单互给四星。再回评四星试试。" : "还差最后一单回评，完成后重新判断。"),
        button("去 #"+id+" 回评 →",() => goTo(id),"primary"));
    } else {
      bottom.append(node("p","最后一单有一方低于四星，未达到门槛。"),
        button("重演 #"+id+"，改选四星",() => replay(id),"primary"));
    }
    card.append(bottom);
    grid.append(card);
  }
  if (!grid.childElementCount) {
    const empty = node("div",null,"empty");
    empty.append(node("p",queue === "pending" ? "目前没有待复核的线索。" : "还没有已处理的线索。"),
      button("查看全部线索",() => document.querySelector('[data-queue="all"]').click(),"link"));
    grid.append(empty);
  }
  $("audit").replaceChildren(...(state.audit.length ? [...state.audit].reverse().map(event => {
    const row = node("div",null,"audit-row");
    row.append(node("strong",event.action),node("span",event.detail));
    return row;
  }) : [node("div","评价或复核后，可在这里查看处理过程。","empty")]));
}
function renderRules() {
  for (const [key,row] of Object.entries(state.rules)) {
    const entry = node("div",null,"rule-row");
    const text = node("div");
    text.append(node("strong",row.name),node("p",row.threshold));
    entry.append(riskIcon(key),text);
    $("rule-list").append(entry);
  }
  for (const [id,[question,answer]] of Object.entries(state.faq)) {
    const el = node("details",null,"faq");
    el.append(node("summary",question),node("p",answer));
    $("faq-list").append(el);
    const option = node("option",question);
    option.value = id;
    $("cloud-question").append(option);
  }
  $("cloud-opt").disabled = !state.cloud_enabled;
  $("cloud-status").textContent = state.cloud_enabled ? "仅在主动确认后请求云端。" : "模型授权未配置。请在服务端设置 SAIG14_API_KEY 或 SAIG_API_KEY 后重启。公开规则可直接阅读。";
}
function render() {
  renderMetrics();
  renderLedger();
  renderRisks();
}
document.querySelectorAll("[data-tab]").forEach(el => el.addEventListener("click",() => {
  switchTab(el.dataset.tab);
  if (state && !publicPage) renderMetrics();
}));
for (const btn of document.querySelectorAll("[data-queue]")) btn.onclick = () => {
  if (!state) return;
  queue = btn.dataset.queue;
  renderRisks();
  document.querySelector("[data-queue][aria-pressed=true]").focus({preventScroll:true});
};
$("reset").onclick = () => reset("start");
$("dual").onclick = () => replay("184");
$("staged").onclick = $("staged-risk").onclick = () => reset("staged");
$("example").onclick = () => { if (!publicPage) goTo("184"); };
$("all").onclick = () => {
  if (category === "all" && filter === "all" && !query) return goTo("184");
  setFilters();
  render();
};
$("search").oninput = () => {
  setFilters("all","all",$("search").value);
  render();
};
for (const id of ["group-filter","status-filter"]) $(id).onchange = () => {
  setFilters($("group-filter").value,$("status-filter").value,query);
  render();
};
function flip(direction) {
  page += direction;
  renderLedger();
  $("orders").scrollIntoView({block:"nearest"});
}
$("prev").onclick = () => flip(-1);
$("next").onclick = () => flip(1);
$("cloud-opt").onchange = () => { $("cloud-request").disabled = !$("cloud-opt").checked || !state.cloud_enabled; };
$("cloud-question").onchange = () => { $("cloud-answer").hidden = true; };
$("cloud-request").onclick = async () => {
  if (!state.cloud_enabled || !$("cloud-opt").checked) return;
  const output = $("cloud-answer");
  output.hidden = true;
  $("cloud-request").disabled = $("cloud-opt").disabled = $("cloud-question").disabled = true;
  $("cloud-status").textContent = "正在请求公开规则解释…";
  try {
    if (publicPage) await demo.connect("rule");
    const result = await api("cloud",{question_id:$("cloud-question").value});
    output.textContent = result.label+"\n"+result.answer;
    output.hidden = false;
    $("cloud-status").textContent = "已收到云端响应";
  } catch (error) { $("cloud-status").textContent = error.message; }
  finally {
    $("cloud-opt").checked = $("cloud-opt").disabled = $("cloud-question").disabled = false;
  }
};
async function start(code) {
  if (publicPage) {
    $("reset").hidden = true;
    $("review-logout").hidden = true;
    $("example").hidden = true;
    document.querySelector('a[href="/guide"]').hidden = true;
    document.querySelectorAll('[data-tab="ledger"],[data-tab="risks"]').forEach(button => button.hidden = true);
    $("view-label").textContent = "公开规则";
    $("risk-badge").hidden = true;
    document.title = "公开规则 · 同行";
    switchTab("rules");
    state = await api("rules");
    renderRules();
  } else {
    switchTab(location.hash === "#risks" ? "risks" : "ledger");
    state = await demo.connect("00",code);
    for (const [id,code] of Object.entries(state.routes)) {
      const option = node("option","/"+code+"　"+name(id));
      option.value = code;
      $("user-select").append(option);
    }
    $("user-select").onchange = () => { $("open-user").href = "/"+$("user-select").value; };
    showOrder(order("184"));
    renderRules();
    render();
    demo.watch(updated => {
      if (busy) return;
      const oldTurn = order(selected)?.turn?.permit;
      state = updated;
      if (oldTurn !== order(selected)?.turn?.permit) showOrder(order(selected),profileUser);
      change = null;
      render();
    },message => notice(message,true));
  }
  $("workspace-header").hidden = $("workspace-main").hidden = false;
  $("review-login").hidden = true;
  notice("");
}
$("review-logout").onclick = async () => {
  try { await api("logout",{}); location.replace("/"); }
  catch (error) { notice(error.message,true); }
};
if (publicPage) {
  start().catch(() => notice("台账加载失败，请检查本机服务并刷新页面。",true));
} else {
  $("review-login").hidden = false;
  const form = $("review-form");
  form.onsubmit = async event => {
    event.preventDefault();
    const input = $("review-code");
    const code = input.value.trim();
    input.value = "";
    form.querySelector("button").disabled = true;
    try { await start(code); }
    catch (error) { $("review-error").textContent = error.message; input.focus(); }
    finally { form.querySelector("button").disabled = false; }
  };
}
