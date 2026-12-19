"use strict";
const $ = id => document.getElementById(id);
const role = location.pathname.slice(1);
const labels = {valid:"已计入", awaiting:"待互评", held:"待复核", confirmed:"确认异常",
  breach:"责任违约", cancelled:"已取消", active:"进行中"};
let timer, pending = false;
function el(tag,text,cls) {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function show(text,error = false) {
  clearTimeout(timer);
  $("notice").hidden = false;
  $("notice").classList.toggle("error",error);
  $("notice").textContent = text;
  if (!error) timer = setTimeout(() => { $("notice").hidden = true; },2800);
}
function score(p) {
  const banner = el("div",null,"score-banner");
  banner.append(el("h2","我的互助信用"));
  const values = el("div",null,"score-values");
  for (const [label,val,suffix] of [["信用分",p.score,""],["履约率",p.rate,"%"]]) {
    const div = el("div");
    div.append(el("small",label),el("strong",val === null ? "暂无记录" : val.toFixed(1)+suffix,val === null ? "missing" : ""));
    values.append(div);
  }
  banner.append(values);
  const calc = el("div",null,"calc");
  calc.append(demo.scoreSummary(p));
  if (p.C+p.B) {
    calc.append(el("div","信用分 = (70 × "+p.C+" + 6 × "+p.S+") ÷ "+(p.C+p.B)),
      el("div","履约率 = "+p.C+" ÷ "+(p.C+p.B)+" × 100%"));
  } else calc.append(el("div","尚无可计入的双评单或本人责任违约单。"));
  $("score").replaceChildren(banner,calc);
}
async function submit(item,stars) {
  if (pending) return;
  pending = true;
  try {
    const result = await demo.api("rate",{order_id:item.id,...item.turn,stars});
    render(result.state);
    document.querySelector('[data-order="'+item.id+'"]').focus({preventScroll:true});
    show("已给"+item.other+" "+stars+" 星");
    return true;
  } finally { pending = false; }
}
function render(state) {
  const p = state.profile;
  document.title = state.code+" "+p.name+" · 我的互助";
  $("identity").textContent = state.code+"　"+p.name;
  const todo = state.orders.filter(item => item.turn).length;
  $("total").textContent = "共 "+state.orders.length+" 单 · 待我评价 "+todo+" 单";
  score(p);
  const rows = [...state.orders].sort((a,b) => Number(!!b.turn)-Number(!!a.turn) || b.scheduled_at.localeCompare(a.scheduled_at));
  $("list").replaceChildren(...rows.map(item => {
    const entry = p.entries.find(e => e.id === item.id);
    const card = el("article",null,"my-order");
    card.dataset.order = item.id;
    card.tabIndex = -1;
    const head = el("div",null,"section-head");
    const status = item.turn ? "待我评价" : item.effective === "awaiting" ? "等对方回评" : labels[item.effective];
    head.append(el("h3","#"+item.id+"　"+item.activity),el("span",status,"tag "+item.effective));
    const meta = el("p",null,"small order-meta");
    meta.append(el("span","我是"+item.role+" · 对方为"+item.other),el("time",item.scheduled_at.slice(0,10)));
    card.append(head,meta);
    if (item.turn) {
      const step = item.other_submitted ? "对方已评 · 请回评" : "已完成 · 请首评";
      card.append(demo.rating(item,"给"+item.other+"评分",step,stars => submit(item,stars)));
    } else if (item.effective === "awaiting") {
      card.append(el("p","已给对方 "+item.sent+" 星，对方暂不可见。等待对方评价，暂不计分。"));
      const link = el("a","演示切换到 /"+item.other_code+" 回评 →","link");
      link.href = "/"+item.other_code;
      card.append(link);
    } else if (item.status === "completed") {
      card.append(el("p","给出 "+item.sent+" 星 · 收到 "+entry.received+" 星 · "+
        (entry.C ? "计入 "+entry.points+" 分" : "暂停计分")));
    } else {
      card.append(el("p",entry.B ? "本人违约，本单计 0 分。" : "本单不计分，无法评价。"));
    }
    return card;
  }));
}
demo.connect(role).then(state => {
  $("notice").hidden = true;
  render(state);
  demo.watch(data => { if (!pending) render(data); },message => show(message,true));
}).catch(() => show("加载失败，请刷新页面重试。",true));
