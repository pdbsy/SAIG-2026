"use strict";

const $ = (id) => document.getElementById(id);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
const money = (cents) => (cents / 100).toFixed(2);
const channelName = { inbox: "站内提醒", sms: "短信（模拟）" };
const reminderStatus = { pending: "等待处理", previewed: "仅本地预览", cancelled: "退订已取消" };
const couponStatus = { available: "可使用", used: "已核销", expired: "已失效", void: "退款作废" };
const titles = { guest: "我的会员卡", shop: "店主收银", report: "复购看板" };
const number = location.pathname.match(/^\/([0-9]{2})\/?$/)?.[1] || "00";
const admin = number === "00";
const api = "/api/" + number + "/";
if (location.pathname !== "/" + number) history.replaceState(null, "", "/" + number);
const sync = "BroadcastChannel" in window ? new BroadcastChannel("saig21") : null;
const nav = document.querySelector("nav");
const tools = document.querySelector(".tools");
if (admin) {
  nav.hidden = false;
  nav.innerHTML = `<button type="button" data-view="shop">店主收银</button>
    <button type="button" data-view="report">复购看板</button>`;
  tools.innerHTML = `<a href="/guide" target="_blank" rel="noopener">使用说明</a>
    <button id="reset" type="button">重置样例</button>`;
} else {
  document.body.classList.add("personal");
  tools.textContent = "顾客 " + number;
}
let state;
let selected = "A";
let view = admin ? "shop" : "guest";
let busy = false;
let draftCache = {};
let carts = {};
let channels = {};
let receipts = {};
let cloudRequest = null;
let expandedLogs = false;
let lookup = "";
let filter = "";
let birthDraft = "";
let revision = "";

const member = () => state.members.find((row) => row.id === selected)
  || { id: selected, number: selected, name: "顾客" + selected, joined: false };
const mine = (rows) => rows.filter((row) => row.member === selected);
const last = (rows) => rows[rows.length - 1];
const nextOrder = () => {
  if (state.hosted) return selected+"-"+crypto.randomUUID();
  let count = 1;
  while (state.orders.some((row) => row.id === selected + "-" + String(count).padStart(3, "0"))) count++;
  return selected + "-" + String(count).padStart(3, "0");
};
const cart = () => carts[selected] ??= {
  order_id: nextOrder(), amount: member().orders ? "30" : "20", coupon: ""
};
const greeting = (offer) => draftCache[offer.id] ??= {
  drafts: state.hosted ? offer.drafts : [], source: state.hosted ? "固定券面" : "待生成", index: 0
};
function feedback(message = "", error = false) {
  const box = $("feedback");
  box.textContent = message;
  box.hidden = !message;
  box.classList.toggle("error", error);
}
function badge(text, style = "") {
  return `<span class="badge ${style}">${esc(text)}</span>`;
}
function memberList(current) {
  const people = new Map(state.members.map(m => [m.number, m]));
  people.set(current.number, current);
  const rows = [...people.values()].sort((a, b) => a.number.localeCompare(b.number));
  const options = Array.from({length: 99}, (_, i) => {
    const code = String(i + 1).padStart(2, "0");
    const m = people.get(code);
    const id = m?.id || code;
    return `<option value="${id}" ${id === selected ? "selected" : ""}>${code} · ${esc(m?.name || "顾客" + code)}</option>`;
  });
  return `<section class="directory" aria-labelledby="list-title">
    <h2 id="list-title">顾客名单</h2>
    <div class="line lookup">
      <form id="lookup"><input id="lookup-key" aria-label="顾客编号或姓名" placeholder="编号或姓名" maxlength="25" autocomplete="off" value="${esc(lookup)}">
        <button class="outline">查找</button></form>
      <select id="select-member" aria-label="按编号选择顾客，01 至 99">${options.join("")}</select>
    </div>
    <small id="lookup-error" role="alert" hidden></small>
    <div class="customer-row column-titles" aria-hidden="true">
      <span>编号 / 姓名</span><span>消费</span><span>积分</span><span>提醒授权</span><span>推荐券</span>
    </div>
    <div class="customer-list" role="group" aria-label="选择要办理的顾客">
      ${rows.map(m => {
        const channels = m.consent?.map(id => id === "sms" ? "短信" : "站内").join("、") || "未授权";
        const issued = m.joined && state.coupons.find(c => c.id === m.recommendation.id);
        const offer = issued ? (issued.status === "available" ? "已发入券包" : couponStatus[issued.status])
          : m.joined ? m.recommendation.name : "待入会";
        const status = m.joined ? channels : "未入会";
        const summary = m.joined ? `消费 ${m.orders} 笔，${m.points} 积分，${status}，${offer}` : status;
        return `<button type="button" data-person="${m.id}" class="customer-row" aria-pressed="${m.id === selected}"
          aria-label="${m.number} ${esc(m.name)}，${summary}">
          <span><small>${m.number}</small> ${esc(m.name)}</span>
          <span>${m.joined ? m.orders+" 笔" : "—"}</span>
          <span>${m.joined ? m.points+" 分" : "—"}</span>
          <span>${status}</span><span>${offer}</span>
        </button>`;
      }).join("")}
    </div>
    ${current.joined && !state.hosted ? `<a class="open-card" href="/${current.number}" target="_blank" rel="noopener">打开顾客页 · ${current.number} ${esc(current.name)} ↗</a>` : ""}
  </section>`;
}
function wallet(m) {
  return `<div class="wallet">
    <img src="/noodles.svg" alt="一碗陶仙居鱼籽炸酱面插画" width="460" height="360">
    <div class="card-brand">陶仙居 <span>街坊会员</span></div>
    ${m.joined ? `<div class="balance"><strong>${m.points}</strong> 积分</div>
      <div>${m.orders} 笔消费　·　${mine(state.coupons).filter(c => c.status === "available").length} 张可用券</div>`
      : `<h2>${esc(m.name)}，<br>来吃碗面吧</h2><div>实付每满 1 元积 1 分</div>`}
    <p>${esc(m.name)} · ${m.joined ? "会员" : "顾客"} ${m.number}　<span>${m.birthday?"生日 "+m.birthday.replace("-", "月")+"日":""}</span></p>
  </div>`;
}
function couponRow(c) {
  return `<article class="ticket ${c.status}">
    <div class="face">¥<strong>${money(c.discount)}</strong><small>满 ${money(c.minimum)} 元</small></div>
    <div class="ticket-copy"><h3>${esc(c.name)} ${badge(couponStatus[c.status], c.status === "available" ? "gold" : "")}</h3>
      <p>${esc(c.draft)}</p>
      <small>${esc(c.source)} · ${c.order ? "订单 " + esc(c.order) : c.expires ? "仅限生日当天" : c.kind === "welcome" ? "仅限首单" : "可用至核销"}</small>
    </div>
  </article>`;
}
function guest(m) {
  const reminders = mine(state.reminders);
  const previews = reminders.filter(r => r.status === "previewed");
  const canceled = reminders.filter(r => r.status === "cancelled").length;
  const subscribed = m.consent.length > 0;
  const coupons = mine(state.coupons);
  return `<div id="customer" class="columns">
    <div class="stack">
      ${wallet(m)}
      ${!m.joined ? `<section class="panel join">
        <h2>加入街坊会员</h2>
        <p>生日当天可领满 30 减 5 元的生日券。入会后提醒默认关闭。</p>
        ${state.hosted ? `<label>生日月日（选填，仅用于生日券）
          <input id="birthday" maxlength="5" placeholder="如 06-18" autocomplete="off" value="${esc(birthDraft)}"></label>` : ""}
        <button class="primary wide" data-action="join">我自愿加入会员</button>
      </section>` : `<section class="panel"><div class="line"><h2>我的券包</h2><small>实付每满 1 元积 1 分</small></div>
        ${coupons.length ? coupons.map(couponRow).join("") : `<p>暂无优惠券。可请店主办理${m.recommendation.name}。</p>`}
        </section>`}
    </div>
    <div class="stack">
      <section class="panel permissions">
        <div class="line"><h2>到店提醒</h2>${badge(subscribed ? "已授权 " + m.consent.length + " 项" : "全部关闭", subscribed ? "green" : "")}</div>
        <p>由顾客本人选择接收方式。${m.joined ? "随时可以退订，积分和券继续保留。" : "入会后再按需开启。"}</p>
        ${Object.entries(channelName).filter(([id])=>!state.hosted || id==="inbox").map(([key,label]) => {
          const ok = m.consent.includes(key);
          return `<div class="channel"><div><strong>${label}</strong><small>${ok ? "已主动同意" : "未授权"}</small></div>
            <button class="outline" data-action="consent" data-channel="${key}" ${ok || !m.joined ? "disabled" : ""}>${ok ? "已同意" : key === "inbox" ? "同意站内提醒" : "同意短信提醒"}</button>
          </div>`;
        }).join("")}
        ${subscribed ? `<button class="withdraw wide" data-action="unsubscribe">一键退订全部提醒</button>` : ""}
        ${canceled ? `<p class="mutednote">退订已取消 ${canceled} 条待处理提醒。</p>` : ""}
      </section>
      <section class="panel inbox">
        <div class="line"><h2>我的提醒</h2><small>${state.hosted?"站内信箱":"仅本地预览"}</small></div>
        ${previews.length ? previews.reverse().map(r => `<article class="notice"><small>${channelName[r.channel]} · ${r.id} · ${state.hosted?r.delivered:"模拟记录"}</small><p>${esc(r.text)}</p></article>`).join("") : `<p>还没有提醒。</p>`}
      </section>
    </div>
  </div>`;
}
function offerPanel(m) {
  const offer = m.recommendation;
  const draft = greeting(offer);
  const issued = state.coupons.find(c => c.id === offer.id);
  const loading = cloudRequest?.id === offer.id;
  const lastVisit = last(mine(state.orders).filter(o=>!o.refunded));
  const basis = offer.kind === "birthday" ? "今天是顾客生日。限当天领用，每年一张。" : lastVisit
    ? `上次消费 ${lastVisit.date.slice(5).replace("-"," 月 ")} 日，实付 ¥${money(lastVisit.paid)}。${offer.reason}`
    : "还没有消费记录，限首单使用。";
  return `<section class="panel offer" aria-label="复购建议与发券确认">
    <div class="line"><h2>${issued ? "券记录" : "复购建议"} · ${esc(m.name)}</h2>${badge(issued ? "已确认" : "规则推荐","gold")}</div>
    ${issued ? couponRow(issued) : `<article class="ticket">
      <div class="face">¥<strong>${money(offer.discount)}</strong><small>满 ${money(offer.minimum)} 元</small></div>
      <div class="ticket-copy"><h3>${offer.name}</h3><p>${basis}</p></div>
    </article>
    <div class="line draft-bar"><small id="draft-title">券面祝语 · ${esc(draft.source)}</small>
      ${!state.hosted && draft.cloud ? `<button class="link" data-draft="cloud" ${loading ? "disabled" : ""}>重新拟稿</button>` : ""}
    </div>
    <div role="radiogroup" aria-labelledby="draft-title">
      ${draft.drafts.map((d, i) => `<label class="draft"><input type="radio" name="draft" value="${i}" ${draft.index === i ? "checked" : ""}>${esc(d)}</label>`).join("")}
    </div>
    <div class="confirm-offer">
      <div><strong>${m.number} · ${esc(m.name)}　满 ${money(offer.minimum)} 减 ${money(offer.discount)} 元</strong>
        <small>仅发到本人券包，提醒需另行授权。</small></div>
      <button class="navy" data-action="issue" ${loading ? "disabled" : ""}>${loading ? "正在拟稿…" : draft.drafts.length ? "确认并发入券包" : "生成祝语并核对"}</button>
    </div>`}
    ${issued ? `<div class="history">
      <div class="line"><span>发券日期</span><strong>${issued.issued.slice(5).replace("-"," 月 ")} 日</strong></div>
      <div class="line"><span>使用条件</span><strong>${issued.expires ? "生日当天 · 每年一张" : issued.kind === "welcome" ? "仅限首单" : "本次活动限用一次"}</strong></div>
      <div class="line"><span>核销结果</span><strong>${issued.status === "void" ? "退款作废" : issued.order ? "抵扣 " + money(issued.discount) + " 元" : couponStatus[issued.status]}</strong></div>
    </div>` : ""}
  </section>`;
}
function totals(paid, discount, points) {
  return `<div class="line"><span>优惠抵扣</span><b>¥${money(discount)}</b></div>
    <div class="line"><span>本单积分</span><b>+${points} 分</b></div>
    <div class="line total"><span>实付</span> <b>¥${money(paid)}</b></div>`;
}
function checkout(m) {
  const orders = mine(state.orders);
  const available = mine(state.coupons).filter(c => c.status === "available");
  const used = mine(state.coupons).find(c => c.status === "used");
  const receipt = receipts[selected];
  const form = cart();
  return `<section class="panel checkout">
    <div class="line"><h2>${esc(m.name)}的消费</h2><small>顾客 ${m.number}</small></div>
    <p class="account-total">累计 ${m.points} 积分 · 本期 ${m.orders} 笔消费</p>
    ${receipt ? `<div class="receipt"><div class="line"><b>上一笔已入账</b><small>订单 ${esc(receipt.id)}</small></div>
      <div class="line"><span>原价</span><b>¥${money(receipt.gross)}</b></div>
      ${totals(receipt.paid, receipt.discount, receipt.points)}
      ${receipt.coupon ? `<p>${esc(state.coupons.find(c => c.id === receipt.coupon)?.name)}已核销</p>` : ""}
      </div><button class="navy wide" data-next>再记一单</button>` :
    `<form id="purchase-form" novalidate>
      <div class="fields">
        <label>订单号<input id="order-id" aria-describedby="quote" maxlength="40" autocomplete="off" required value="${esc(form.order_id)}"></label>
        <label>原价（元）<input id="amount" aria-describedby="quote" inputmode="decimal" autocomplete="off" maxlength="12" required value="${esc(form.amount)}"></label>
      </div>
      <label>本单用券<select id="coupon" aria-describedby="quote">
        <option value="">${available.length || form.coupon ? "不使用券" : "暂无可用券"}</option>
        ${form.coupon && !available.some(c=>c.id===form.coupon) ? `<option selected disabled value="${esc(form.coupon)}">原券已不可用</option>` : ""}
        ${available.map(c => `<option value="${c.id}" ${c.id === form.coupon ? "selected" : ""}>${c.name} · 满 ${money(c.minimum)} 减 ${money(c.discount)}</option>`).join("")}
      </select></label>
      <div id="quote" aria-live="polite"></div>
      <button class="primary wide" type="submit">${state.hosted?"登记已收款订单":"确认消费"}</button>
    </form>`}
    ${orders.length && !state.hosted ? `<div class="checks"><span>重复操作检查</span>
      <button class="link" data-action="replay-order">重放上笔订单</button>
      ${used ? `<button class="link" data-action="replay-coupon">测试重复核销</button>` : ""}
    </div>` : `<small class="bottom-note">${state.hosted?"请优先填写收银小票的唯一单号。":"订单号自动生成。"}每笔按实付金额计算，满 1 元积 1 分。</small>`}
  </section>`;
}
function quote() {
  if (!$("quote")) return;
  const raw = $("amount").value.trim();
  const value = Math.round(Number(raw) * 100);
  const c = state.coupons.find(row => row.id === $("coupon").value);
  const orderError = !/^[A-Za-z0-9_-]{1,40}$/.test($("order-id").value.trim());
  const amountError = !/^[0-9]{1,5}(?:\.[0-9]{1,2})?$/.test(raw) || value < 1 || value > 1000000
    ? "请输入 0.01 至 10000 元，最多两位小数。"
    : c && value < c.minimum ? `满 ${money(c.minimum)} 元可用，还差 ¥${money(c.minimum - value)}。请更改原价或取消用券。` : "";
  const staleCoupon = !!$("coupon").value && c?.status!=="available";
  const error = staleCoupon ? "原券已不可用。请重新选券或明确选择不用券，再核对实付。"
    : orderError ? "订单号请填 1 至 40 位字母、数字、下划线或连字符。" : amountError;
  $("coupon").setAttribute("aria-invalid", String(staleCoupon));
  $("order-id").setAttribute("aria-invalid", String(orderError));
  $("amount").setAttribute("aria-invalid", String(Boolean(amountError)));
  const paid = value - (c?.discount || 0);
  $("quote").classList.toggle("warning", Boolean(error));
  $("quote").innerHTML = error ? esc(error) : totals(paid, c?.discount || 0, Math.floor(paid / 100));
  $("purchase-form").querySelector("button").disabled = Boolean(error);
}
function reminderPanel(m) {
  const rows = mine(state.reminders).reverse();
  const channel = channels[selected] || m.consent[0] || "inbox";
  const allowed = m.consent.includes(channel);
  return `<section class="panel send">
    <div class="line"><h2>到店提醒 · ${esc(m.name)}</h2>${badge(state.hosted?"仅站内 · 每人每天一次":"仅本地模拟")}</div>
    <div class="send-tools">
      <select id="channel" aria-label="提醒渠道">${Object.entries(channelName).filter(([id])=>!state.hosted || id==="inbox").map(([id, name]) =>
        `<option value="${id}" ${id === channel ? "selected" : ""}>${name} · ${m.consent.includes(id) ? "已授权" : "未授权"}</option>`).join("")}</select>
      <button class="outline" data-action="queue">加入待发</button>
      <button class="navy" data-action="remind">${state.hosted?"投递站内提醒":"模拟提醒"}</button>
    </div>
    <small class="bottom-note">${allowed ? "已授权。处理待发任务时会再次检查顾客选择。" : "该渠道未授权，提醒将被拦截。"}</small>
    ${rows.map(r => `<div class="reminder-row"><div><strong>${channelName[r.channel]}</strong> <small>${r.id} · ${state.hosted && r.delivered?"已入箱 "+r.delivered:reminderStatus[r.status]}</small>
      ${r.text ? `<p>${esc(r.text)}</p>` : ""}</div>
      <button class="link" ${state.hosted && r.status!=="pending"?"hidden":""} data-action="process" data-reminder="${r.id}">${r.status === "pending" ? "处理" : "测试重放"}</button></div>`).join("")}
  </section>`;
}
function shop(m) {
  return `<div id="merchant"><div id="members" class="shop-grid">
    ${memberList(m)}
    ${m.joined ? checkout(m) + offerPanel(m) : `<section class="panel wait">
      <div class="line"><h2>${esc(m.name)} · ${m.number}</h2>${badge("未入会")}</div>
      <p>请顾客本人决定是否入会。入会后，这里会显示收银和复购建议。</p>
      <p>提醒默认关闭，由顾客另行选择。</p>
      ${state.hosted ? `<p>请顾客用个人账号登录 /${m.number}。</p>` : `<a class="primary open-card" href="/${m.number}" target="_blank" rel="noopener">打开 ${m.number} 顾客会员卡 ↗</a>`}
    </section>`}
  </div>${m.joined ? reminderPanel(m) : ""}</div>`;
}
function report() {
  const valid = state.orders.filter(o => !o.refunded);
  const names = Object.fromEntries(state.members.map(m => [m.id, m.name]));
  const rate = state.rate === null ? "暂无数据" : Number((state.rate * 100).toFixed(1)) + "%";
  return `<div class="stack">
    <div id="stats" class="report-top">
      <section class="rate"><div class="line"><h2>会员复购率</h2><span>${state.start} — ${state.date}</span></div>
        <strong>${rate}</strong>
        <div>${state.repeat} 位复购会员 ÷ ${state.buyers} 位消费会员</div>
      </section>
      <section class="panel counts"><h2>按会员人数统计</h2>
        ${state.members.map(m => `<div class="line"><strong>${esc(m.name)}</strong>
          <span>${m.orders} 笔消费</span>${m.orders >= 2 ? badge("复购 · 计 1 人","green") : m.orders ? badge("仅消费一次","gold") : badge("不计入分母")}</div>`).join("")}
      </section>
    </div>
    <section class="panel" id="ledger"><div class="line"><h2>${state.hosted?"历史订单":"消费明细"}</h2><small>有效 ${valid.length} 笔 · 已退 ${state.orders.length-valid.length} 笔</small></div>
      <p>期内至少 2 单算复购，每人只计一次。退款单保留原值，不计积分和复购。</p>
      <label class="order-filter">查订单<input type="search" id="order-filter" placeholder="订单号或顾客姓名" value="${esc(filter)}" maxlength="40"></label>
      <small id="matches" role="status"></small>
      <div class="ledger-scroll">
      <table><thead><tr><th>顾客 / 订单号</th><th>日期</th><th>原价</th><th>抵扣</th><th>实付</th><th>积分</th><th>售后</th></tr></thead>
      <tbody>${[...state.orders].reverse().map(o => `<tr data-key="${esc(names[o.member])} ${esc(o.id)}">
        <td>${esc(names[o.member])} <small>${esc(o.id)}</small></td><td>${state.hosted?o.date:o.date.slice(5)}</td>
        <td data-label="原价">¥${money(o.gross)}</td><td data-label="抵扣">¥${money(o.discount)}</td>
        <td data-label="实付"><b>¥${money(o.paid)}</b></td><td data-label="积分">${o.refunded ? "已扣回 "+o.points : "+"+o.points}</td>
        <td class="after-sale">${o.refunded ? "已全退" : `<button class="link" data-refund="${esc(o.id)}" aria-label="退款 ${esc(o.id)}">退款</button>`}</td>
      </tr>`).join("")}</tbody></table></div>
    </section>
    <section class="panel" id="activity"><div class="line"><h2>操作记录</h2><small>最新在前 · ${state.hosted?"本店记录":"模拟会话"}</small></div>
      <div class="logs">${[...state.events].reverse().map(e => `<div class="log">
        <span>${esc(names[e.member] || e.member)}</span><strong class="${e.tone}">${esc(e.title)}</strong>
        <span>${esc(e.detail)}</span><small>#${e.seq}</small>
      </div>`).join("")}</div>
      ${state.events.length > 6 ? `<button class="link" data-logs aria-expanded="false">查看全部 ${state.events.length} 条记录</button>` : ""}
    </section>
  </div>`;
}
function filterLedger() {
  const rows = document.querySelectorAll("#ledger tr[data-key]");
  let count = 0;
  for (const row of rows) {
    row.hidden = !row.dataset.key.toLowerCase().includes(filter.trim().toLowerCase());
    if (!row.hidden) count++;
  }
  $("matches").textContent = count ? "显示 "+count+" 笔 · 筛选不改变全店统计" : "没有匹配订单";
}
function confirmRefund(id) {
  const order = state.orders.find(o=>o.id === id);
  if (!order || order.refunded) return;
  const owner = state.members.find(m=>m.id === order.member);
  const dialog = $("refund-dialog");
  $("refund-title").textContent=state.hosted?"登记已完成的全额退款":"模拟全额退款";
  $("refund-order").textContent = owner.number+" "+owner.name+" · "+id;
  $("refund-money").textContent = (state.hosted?"只记账，不发起资金划转。线下已退 ¥":"退回 ¥")+money(order.paid)+"，扣回 "+order.points+" 积分。"+
    (order.coupon ? "原优惠券作废，不返券。" : "")+"该操作无法撤回。";
  dialog.returnValue = "";
  dialog.onclose = () => {
    if (dialog.returnValue === "yes") perform("refund", {member:order.member, order_id:id});
  };
  dialog.showModal();
}
function render() {
  if (admin) $("reset").hidden = !!state.hosted;
  if (state.hosted) {
    document.querySelector(".demo").textContent=state.date+" · 仅记账，资金线下结算";
    document.querySelector(".brand strong").textContent="本店会员";
    document.querySelector(".brand small").textContent="会员与复购";
    document.querySelector("footer").textContent="会员与复购 · 本店账本";
    document.querySelector(".tools a")?.setAttribute("hidden","");
  }
  document.querySelectorAll("nav button").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === view));
  $("title").textContent = admin ? "00 · " + titles[view] : titles.guest;
  document.title = admin ? "00 · 陶仙居后台 · " + titles[view] : number + " · " + member().name + "的会员卡 · 陶仙居";
  $("content").innerHTML = view === "report" ? report() : view === "shop" ? shop(member()) : guest(member());
  if(state.hosted) {
    document.title=$("title").textContent;
    const label=document.querySelector(".card-brand");
    if(label) label.textContent="街坊会员";
  }
  $("content").setAttribute("aria-busy", "false");
  if (view === "report") filterLedger();
  if (expandedLogs && document.querySelector("[data-logs]")) toggleLogs(true);
  const current = document.querySelector(".customer-list [aria-pressed=true]");
  if (current) current.parentElement.scrollTop = Math.max(0, current.offsetTop - 50);
  quote();
}
function switchTo(next, id = selected, focusSelector = null) {
  view = next;
  selected = id;
  feedback();
  render();
  if (focusSelector) document.querySelector(focusSelector)?.focus({preventScroll:true});
  window.scrollTo(0, 0);
}
function acceptState(data) {
  if (state && state.generation !== data.generation) {
    lookup = filter = "";
    cloudRequest = null;
    draftCache = {};
    carts = {};
    channels = {};
    receipts = {};
    expandedLogs = false;
    feedback("店主已重置样例。");
  }
  if (!state && admin && data.hosted) selected = data.members[0]?.id || "01";
  state = data;
  if (admin) for (const [key,receipt] of Object.entries(receipts)) {
    if (state.orders.some(o=>o.id===receipt.id && o.refunded)) delete receipts[key];
  }
  if (!admin) selected = data.members[0].id;
}
async function post(path, body) {
  const response = await fetch(path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
  });
  return response.json();
}
async function perform(action, extra = {}) {
  if (busy) return;
  busy = true;
  try {
    const result = await post(api + "action", { action, member: selected, generation: state.generation, ...extra });
    if (result.state) {
      acceptState(result.state);
      if (!result.error) {
        if (action === "reset") {
          selected = "A";
          view = "shop";
          window.scrollTo(0, 0);
        }
        if (action === "purchase") {
          receipts[selected] = last(mine(state.orders));
          delete carts[selected];
        }
        if (action === "consent") channels[selected] = extra.channel;
      }
      render();
      sync?.postMessage("changed");
    }
    feedback(result.error || result.message, Boolean(result.error));
  } catch {
    feedback("连接中断，请刷新核对上次操作结果。", true);
  } finally {
    busy = false;
  }
}
async function loadDraft(mode) {
  const offer = member().recommendation;
  if (!state.cloud) return feedback("模型未配置，请配置 SAIG API 后重试。", true);
  if (cloudRequest) return feedback("另一份祝语正在拟稿，请稍后再试。");
  const request = { id: offer.id };
  cloudRequest = request;
  render();
  try {
    const result = await post(api + "drafts", { kind: offer.kind, mode });
    if (request !== cloudRequest) return;
    if (result.error) {
      if (view === "shop") feedback(result.error, true);
      return;
    }
    draftCache[offer.id] = { ...result, index: 0, cloud: result.source.startsWith("云端") };
    if (view === "shop" && member().recommendation?.id === offer.id) feedback(result.note || "拟稿已就绪，请店主审阅。");
  } catch {
    if (request === cloudRequest && view === "shop") feedback("拟稿失败，请检查网络后重试。原祝语未更改。", true);
  } finally {
    if (request === cloudRequest) {
      cloudRequest = null;
      if (view === "shop" && member().recommendation?.id === offer.id) render();
    }
  }
}
document.addEventListener("input", ({target}) => {
  if (target.id === "birthday") birthDraft = target.value.trim();
  if (target.id === "order-filter") { filter = target.value; filterLedger(); }
  if (target.id === "lookup-key") { lookup = target.value; $("lookup-error").hidden = true; }
  if (target.closest("#purchase-form")) {
    const form = cart();
    form.order_id = $("order-id").value;
    form.amount = $("amount").value;
    form.coupon = $("coupon").value;
    quote();
  }
});
document.addEventListener("change", ({target}) => {
  if (target.id === "select-member") {
    if (!busy) switchTo("shop", target.value, "#select-member");
    else target.value = selected;
    return;
  }
  if (target.name === "draft") greeting(member().recommendation).index = Number(target.value);
  if (target.id === "channel") {
    channels[selected] = target.value;
    feedback();
    render();
    $("channel").focus({preventScroll:true});
  }
});
document.addEventListener("submit", (event) => {
  if (event.target.method === "dialog") return;
  event.preventDefault();
  if (!busy && event.target.id === "lookup") {
    const key = lookup.trim();
    const code = /^[0-9]{1,2}$/.test(key) ? key.padStart(2,"0") : "";
    const option = [...$("select-member").options].find(o =>
      code ? o.textContent.startsWith(code+" ·") : o.textContent.endsWith(" · "+key));
    if (!option) {
      $("lookup-error").textContent = "未找到顾客。请输入 01 至 99 或完整姓名。";
      $("lookup-error").hidden = false;
      $("lookup-key").select();
      return;
    }
    lookup = "";
    switchTo("shop", option.value);
    ($("amount") || document.querySelector(".wait .open-card") || $("lookup-key")).focus();
    return;
  }
  if (busy || event.target.id !== "purchase-form" || receipts[selected] || event.target.querySelector("button").disabled) return;
  perform("purchase", {order_id: $("order-id").value.trim(), amount: $("amount").value.trim(), coupon: $("coupon").value || null});
});
function toggleLogs(expanded) {
  expandedLogs = expanded;
  document.querySelector(".logs").classList.toggle("expanded", expanded);
  const button = document.querySelector("[data-logs]");
  button.setAttribute("aria-expanded", String(expanded));
  button.textContent = expanded ? "仅看最近 6 条" : "查看全部 " + state.events.length + " 条记录";
}
document.addEventListener("click", (event) => {
  const b = event.target.closest("button");
  if (!b || !state || busy || b.disabled) return;
  const data = b.dataset;
  if (data.refund) return confirmRefund(data.refund);
  if (b.id === "reset") return perform("reset");
  if (data.view) return switchTo(data.view);
  if (data.person) return switchTo("shop", data.person, ".customer-list [aria-pressed=true]");
  if (b.hasAttribute("data-logs")) return toggleLogs(!expandedLogs);
  if (data.draft) return loadDraft(data.draft);
  if (b.hasAttribute("data-next")) {
    delete receipts[selected];
    feedback();
    render();
    $("amount").focus();
    return;
  }
  const action = data.action;
  if (!action) return;
  if (action === "join") perform(action, { voluntary: true, birthday:birthDraft });
  else if (action === "consent") perform(action, { channel: data.channel, agreed: true });
  else if (action === "queue" || action === "remind") perform(action, { channel: $("channel").value });
  else if (action === "process") perform(action, { reminder: data.reminder });
  else if (action === "issue") {
    const offer = member().recommendation;
    const draft = greeting(offer);
    if (!draft.drafts.length && !state.hosted) return loadDraft("cloud");
    perform(action, { offer: offer.id, draft: draft.drafts[draft.index], draft_source: draft.cloud ? "cloud" : "template", ...(draft.cloud?{draft_ticket:draft.draft_ticket}:{}) });
  } else if (action === "replay-order") {
    const order = last(mine(state.orders));
    if (order) perform("purchase", { order_id: order.id, amount: money(order.gross), coupon: order.coupon });
  } else if (action === "replay-coupon") {
    const coupon = mine(state.coupons).find(c => c.status === "used");
    if (coupon) perform("purchase", { order_id: nextOrder(), amount: money(coupon.minimum), coupon: coupon.id });
  } else perform(action);
});
async function refresh() {
  if (busy || $("refund-dialog").open) return;
  const previous = state;
  try {
    const response = await fetch(api + "state", { cache: "no-store", headers:revision?{"If-None-Match":revision}:{} });
    if (response.status === 304) return;
    if (response.status === 403) return feedback("无权访问此编号，请登录本人账号。",true);
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (busy || $("refund-dialog").open || state !== previous) return;
    revision=response.headers.get("ETag")||"";
    if (JSON.stringify(data) === JSON.stringify(state)) return;
    const active = document.activeElement;
    const focus = active?.closest("#purchase-form, #lookup, #order-filter, #birthday") ? active.id : null;
    const caret = focus ? active.selectionStart : null;
    if (previous) feedback();
    acceptState(data);
    render();
    if (focus && $(focus)) {
      $(focus).focus({preventScroll:true});
      if (caret != null) $(focus).setSelectionRange(caret, caret);
    }
  } catch {
    if (!state) {
      $("content").textContent = "会员数据加载失败。";
      feedback("正在重新连接演示服务…", true);
    }
  }
}
if (sync) sync.onmessage = refresh;
window.addEventListener("focus", refresh);
window.addEventListener("pageshow", refresh);
setInterval(() => { if (!document.hidden) refresh(); }, 2000);
refresh();
