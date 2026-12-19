"""Render a validated diagnosis as a self-contained, printable document."""

from html import escape


_STYLE = """
* { box-sizing:border-box }
body {
  margin:0; padding:24px 0; background:#e9eef6; color:#23314b;
  font:15px/1.68 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;
  overflow-wrap:anywhere; font-variant-numeric:tabular-nums;
}
section {
  max-width:210mm; margin:auto; padding:12mm; background:white;
  box-shadow:0 6px 30px #162f5812;
}
section + section { margin-top:24px }
header, .agent-title {
  display:flex; justify-content:space-between; gap:.5em 1em; align-items:baseline;
}
header {
  border-top:4px solid #284adc; padding-top:12px; color:#495f7d;
  font-size:.86em;
}
header b { color:#284adc; flex:none; letter-spacing:.09em }
header b::before {
  content:""; display:inline-block; width:1.2em; height:1.1em; margin-right:.5em;
  vertical-align:-.12em; clip-path:polygon(50% 0,100% 100%,0 100%);
  background:linear-gradient(110deg,#284fff 43%,#83eeff 44% 60%,#2042ce 61%);
}
header span { text-align:right }
h1, h2, h3, p, dl, ol, dd, ul { margin:0 }
h1, h2, h3 { color:#102652; line-height:1.35 }
h1, .plan-title {
  font:700 2.15em/1.35 "Songti SC","STSong","SimSun",serif;
  margin:.5em 0 .15em;
}
.company { color:#455e83; font-weight:600; font-size:1.13em }
.priority {
  margin:1.25em 0 .75em; padding:.75em 1em;
  border-left:3px solid #284fff; background:#f0f5ff;
}
.priority b { margin-right:1em; color:#2444c8 }
h2 { margin:1.45em 0 .55em; font-size:1.2em }
table { border-collapse:collapse; width:100%; table-layout:fixed; font-size:.94em }
.deliverable {display:block;font-size:.85em;color:#53678b;font-weight:400}
th, td { text-align:left; padding:.55em .45em; border-bottom:1px solid #ced8e8 }
thead th { color:#234283; background:#eaf1ff; font-weight:600 }
thead th:first-child { width:36% }
thead th:last-child { width:24% }
td:last-child, thead th:last-child { text-align:right }
td:last-child { color:#193baf; font-weight:650 }
.number { color:#284adc; margin-right:.65em; font-family:Georgia,serif }
.budget { margin-top:.65em; font-size:.93em }
.inputs { display:grid; grid-template-columns:1fr 1fr; column-gap:1.7em }
dl { font-size:.94em }
dl div { display:grid; grid-template-columns:6em 1fr; gap:.5em; padding:.26em 0 }
.inputs div { border-bottom:1px solid #e1e7f1 }
dt { color:#475d82 }
ul { padding-left:1.25em; font-size:.94em }
li::marker { color:#284adc }
footer {
  padding-top:.75em; margin-top:1.35em; border-top:1px solid #97add4;
  font-size:.85em; color:#43587b;
}
article { border-top:1px solid #97add4; margin-top:1.25em; padding-top:1em }
h3 { font-size:1.25em }
h3 .number { font-size:1.23em }
.agent-title p { color:#2346a5; font-size:.9em; text-align:right }
.reason { margin:.45em 0 .65em }
ol {
  list-style:none; padding:0; display:grid; grid-template-columns:repeat(3,1fr);
  gap:1em; margin-bottom:.5em; font-size:.9em;
}
ol li {
  position:relative; padding:.65em .75em; background:#eff5ff;
  border-top:1px solid #b4cdfd; color:#193777;
}
ol li + li::before {
  content:"›"; position:absolute; right:100%; top:50%; transform:translateY(-50%);
  width:.71em; text-align:center; font-size:1.4em; color:#4071d3;
}
article dl div { grid-template-columns:5em 1fr; padding:.14em 0 }
article dt { font-weight:600 }
@media screen and (max-width:720px) {
  body { padding:0; background:white; font-size:14px }
  section { padding:22px 5vw; box-shadow:none }
  section + section { margin:0 }
  h1, .plan-title { font-size:clamp(21px,5.7vw,28px) }
  .inputs, ol { grid-template-columns:1fr }
  ol { list-style:decimal inside; gap:.3em }
  ol li + li::before { content:none }
  .agent-title { display:block }
  .agent-title p { text-align:left; margin-top:.2em }
  table, tbody { display:block }
  table { border-top:1px solid #ced8e8 }
  thead { position:absolute; clip-path:inset(50%); width:1px; height:1px; overflow:hidden }
  tr {
    display:grid; grid-template-columns:1fr 1fr; gap:.15em .6em;
    padding:.6em 0; border-bottom:1px solid #ced8e8;
  }
  th, td { padding:0; border:0 }
  td:nth-child(2) { text-align:right; color:#475d82 }
}
@page { size:A4; margin:12mm 14mm }
@media print {
  body {
    background:white; padding:0; font-size:10.6pt; line-height:1.55;
    font-family:Arial,"STHeiti","Microsoft YaHei",sans-serif;
    print-color-adjust:exact; -webkit-print-color-adjust:exact;
  }
  section { margin:0; padding:0; box-shadow:none }
  section + section { break-before:page; margin-top:0 }
  article, tr, dl div, li, footer, .priority { break-inside:avoid }
  header, h1, h2, h3, .agent-title { break-after:avoid }
}
.signals,.score-grid,.road,.compare {display:grid;gap:9px;margin:.7em 0}
.signals,.score-grid {grid-template-columns:repeat(4,minmax(0,1fr))}
.signals {font-size:.85em;margin:1.3em 0}
.signal {padding:.75em;background:#f3f6fd;border-radius:6px}
.signal strong,.metric b,.road b,.compare b {display:block;color:#1d3faf}
.track {display:flex;gap:3px;margin:6px 0}
.track i {height:5px;flex:1;background:#d6e1f6;border-radius:2px}
.track i.on {background:#3056de}
.compare,.road {grid-template-columns:repeat(3,minmax(0,1fr));font-size:.91em}
.road>div,.compare>div {padding:.85em;background:#eef3ff;border-top:2px solid #4065ee}
.road span,.compare small {display:block;margin:.26em 0;color:#485c7e}
.score {padding:.68em 0;border-bottom:1px solid #d7e1f3;break-inside:avoid}
.score strong {display:flex;justify-content:space-between;gap:1em}
.score strong span {color:#2346b3}
.score-grid {font-size:.85em;margin-bottom:0}
.metric b {padding:.2em .4em;margin-bottom:.25em;background:#eef2fe}
.metric b.p4,.metric b.p5 {background:#d6f3ef;color:#10665f}
.metric b.p1,.metric b.p2 {background:#fff1d9;color:#865212}
.caption,.before,.condition {color:#4e6383;font-size:.9em}
.before {background:#f5f7fa;padding:.4em .65em;margin-bottom:.45em}
.condition {margin-top:.3em;color:#26449e}
ol li:nth-child(2) {background:#e6f7f4;color:#0a5e58;border-color:#60b9ac}
.alert {color:#a03a17}
@media screen and (max-width:720px) {
  .signals,.score-grid {grid-template-columns:repeat(2,minmax(0,1fr))}
  .road,.compare {grid-template-columns:1fr}
}
@media print {
  body {font-size:10pt;line-height:1.43}
  th,td {padding:.33em .42em}
  .signals {margin:.8em 0}
  .priority {margin-block:.9em .55em}
  .inputs div {padding:.17em 0}
  h2 {margin-top:1.1em}
  article {margin-top:.82em;padding-top:.65em}
  article dl {font-size:.90em}
  .agent-title h3 {font-size:1.15em}
  .reason {margin:.35em 0}
  ol li {padding:.45em .55em}
  .signals,.score-grid,.road,.compare {break-inside:avoid}
  .compare .offer {padding:.7em;font-size:.94em}
  .compare .charge {font-size:.93em}
}
.offer {display:flex;flex-direction:column}
.offer p {margin:.5em 0;color:#475d82}
.charge {display:flex;justify-content:space-between;gap:.3em;border-top:1px solid #d4dfef;padding:.45em 0;font-size:.93em}
.charge :last-child {text-align:right}
.charge.sum {margin-top:auto;border-top:1px solid #7290c5}
.charge strong {color:#183f92}
.evidence {border-top:1px solid #ced8e8;padding:.8em 0;font-size:.95em;break-inside:avoid}
.evidence h3 {font-size:1.06em;margin-bottom:.35em}
.evidence a {display:inline-block;font-size:.94em;color:#2149ae;margin:.4em 0;text-underline-offset:3px}
"""


def _fields(items):
    return "".join(
        f'<div><dt>{escape(item["label"])}</dt><dd>{escape(item["value"])}</dd></div>'
        for item in items
    )


def _title(agent):
    title=escape(agent["name"])
    return f'{escape(agent["direction"])} · {title}' if agent.get("direction") else title


def _estimate(index, agent):
    detail = ""
    if agent.get("metric"):
        detail = f'<small class="deliverable">对照指标　{escape(agent["metric"])}</small>'
    elif "output" in agent:
        detail = f'<small class="deliverable">{escape(agent["output"])} · {escape(agent["owner"])}复核</small>'
    return f"""<tr>
<th scope="row"><span class="number">{index:02d}</span>{_title(agent)}{detail}</th>
<td>{escape(agent["phase"])}</td><td>{escape(agent["duration"])}</td>
<td>{escape(agent["price"])}</td>
</tr>"""


def _plan(index, agent):
    comparison = ""
    condition = ""
    fallback = ""
    if "before" in agent:
        comparison = f'<p class="before">原流程推定　{" → ".join(map(escape,agent["before"]))}</p>'
        condition = f'<p class="condition">{escape(agent["condition"])}</p>'
        fallback = f'<div><dt>异常接管</dt><dd>{escape(agent["fallback"])}</dd></div>'
    if "output" in agent:
        condition = f'<p class="condition">交付{escape(agent["output"])} · {escape(agent["owner"])}复核。{escape(agent["condition"])}</p>'
    steps = "".join(f"<li>{escape(step)}</li>" for step in agent["workflow"])
    return f"""<article>
<div class="agent-title">
<h3><span class="number">{index:02d}</span>{_title(agent)}</h3>
<p>{escape(agent["duration"])} · {escape(agent["price"])}</p>
</div>
<p class="reason">{escape(agent["reason"])}</p>
{comparison}<ol aria-label="试点流程">{steps}</ol>
<dl>
{fallback}<div><dt>风险控制</dt><dd>{escape(agent["guardrail"])}</dd></div>
<div><dt>验收方法</dt><dd>{escape(agent["acceptance"])}</dd></div>
<div><dt>估算依据</dt><dd>{escape(agent["basis"])}</dd></div>
</dl>{condition}
</article>"""


def _signals(report):
    if not report.get("signals"):
        return ""
    out=[]
    for item in report["signals"]:
        ticks="".join('<i class="on"></i>' if i<item["level"] else "<i></i>" for i in range(item["count"]))
        out.append(f'<div class="signal"><strong>{escape(item["label"])}</strong>'
                   f'<div class="track" aria-hidden="true">{ticks}</div>{escape(item["value"])}</div>')
    return '<div class="signals">'+"".join(out)+'</div>'


def _comparison(report):
    if not report.get("dimensions"):
        return ""
    scores=[]
    for agent in report["agents"]:
        cells="".join(f'<div class="metric"><b class="p{int(m["point"])}">{escape(label)}　{int(m["point"])}</b>'
                      f'{escape(m["why"])}</div>'
                      for label,m in zip(report["dimensions"],agent["scores"],strict=True))
        measure = f'<p class="caption">交付{escape(agent["output"])} · {escape(agent["owner"])}复核</p>' if agent.get("output") else ""
        scores.append(f'<div class="score"><strong>{_title(agent)}'
                      f'<span>{int(agent["total"])} / 20</span></strong>{measure}<div class="score-grid">{cells}</div></div>')
    road="".join(f'<div><b>{i:02d}　{escape(s["label"])}</b><span>{escape(s["owner"])}</span>'
                 f'{escape(s["action"])}</div>' for i,s in enumerate(report["roadmap"],1))
    origin="评分为模型初评，报价按本地规则估算。" if report.get("adaptive") else "评分与报价来自本地规则。"
    if report.get("replay"):
        origin="访谈来自实测回放，方案和评分为本地示例。"
    return f"""<section>
<header><b>棱镜　/　02 选择依据</b><span>{escape(report["company"])}</span></header>
<h2 class="plan-title">三个方案，如何选一个</h2>
<p class="caption">{escape(report["scoring"])}</p>
{"".join(scores)}
<h2>单项试跑计划</h2>
<div class="road">{road}</div>
<p class="caption">{escape(report["hold"])}</p>
<footer>{origin}样本质量、接口授权和责任分工需在启动前复核。维护和模型费用见后文。</footer>
</section>"""


def _pricing(report):
    pricing = report.get("pricing")
    if not pricing:
        return ""
    # Only reviewed public references can become links. Model/user text is always inert.
    from decision import SOURCES

    def references(*indices):
        links = []
        for i in indices:
            source = pricing["sources"][i]
            title,url = SOURCES[i]
            if source["url"] == url:
                links.append(f'<a href="{escape(url)}" target="_blank" rel="noopener noreferrer">'
                             f'{escape(title)} ↗</a>')
        return '　'.join(links)

    estimates=[]
    for agent in report["agents"]:
        rows="".join(f'<div class="charge"><span>{escape(c["label"])}</span>'
                     f'<span>{escape(c["days"])} 人日</span><span>{escape(c["price"])}</span></div>'
                     for c in agent["costs"])
        estimates.append(f"""<div class="offer">
<b>{_title(agent)}</b>
<p>{escape(agent["basis"])}</p>
{rows}
<div class="charge sum"><strong>一次性开发费</strong><strong>{escape(agent["price"])}</strong></div>
<div class="charge"><strong>维护上限</strong><strong>{escape(agent["maintenance"])}</strong></div>
<div class="charge"><strong>模型示例</strong><strong>{escape(agent["modelCost"])}</strong></div>
<p>{escape(agent["usage"])}。</p></div>""")
    return f"""<section>
<header><b>棱镜　/　04 费用依据</b><span>{escape(report["company"])}</span></header>
<h2 class="plan-title">单项实施明细</h2>
<p>三选一。每项开发周期为 5–7 个工作日，维护按质保期满后首年预留，模型按每月 1,000 次调用举例。</p>
<div class="compare">{"".join(estimates)}</div>
<h2>报价依据与来源</h2>
<div class="evidence"><h3>开发费 · 一次性</h3><p>{escape(pricing["development"])}</p>{references(0,1)}</div>
<div class="evidence"><h3>维护费 · 按年</h3><p>{escape(pricing["maintenance"])}</p>{references(2)}</div>
<div class="evidence"><h3>模型费 · 按量</h3><p>{escape(pricing["model"])}</p>{references(3)}</div>
<footer>工资及运维资料核对于 {escape(pricing["sources"][0]["checked"])}。点击来源可查看原文。实际采购前请核对范围、质保和网关费率。</footer>
</section>"""


def render_report(report: dict) -> str:
    """Return a standalone HTML file. All supplied text is inert, including model output."""
    company = escape(report["company"])
    source = (
        f'云端 AI 生成 · {escape(report["model"])}'
        if report["source"] == "cloud"
        else "本地模拟 · 未调用云端模型"
    )
    if report.get("replay"):
        source="Qwen 访谈实测回放 · 方案为本地改编"
    topic = escape(report.get("topic",""))
    if topic:
        company += " · " + topic
    estimates = "".join(_estimate(i, agent) for i, agent in enumerate(report["agents"], 1))
    plans = "".join(_plan(i, agent) for i, agent in enumerate(report["agents"], 1))
    notes = "".join(f"<li>{escape(note)}</li>" for note in report["notes"])
    reminders = f"<h2>实施提醒</h2><ul>{notes}</ul>" if notes else ""
    return f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>{company} · 企业 AI 转型快速诊断</title>
<style>{_STYLE}</style>
</head>
<body>
<main>
<section>
<header><b>棱镜　/　01 决策摘要</b><span>{source}</span></header>
<h1>企业 AI 转型快速诊断</h1>
<p class="company">{company}</p>
<p class="priority"><b>优先方向</b>{escape(report["priority"])}</p>
<p>{escape(report["summary"])}</p>
<h2>三个独立 Agent 方案 · 任选其一</h2>
<table aria-label="各智能体试点周期及费用">
<thead><tr><th scope="col">智能体</th><th scope="col">建议</th>
<th scope="col">预计周期</th><th scope="col">一次性开发费</th></tr></thead>
<tbody>{estimates}</tbody>
</table>
<p class="budget">{escape(report["budgetNote"])}</p>
<h2>企业画像与实施偏好</h2>
{_signals(report)}
<dl class="inputs">{_fields(report["profile"])}{_fields(report["preferences"])}</dl>
{reminders}
<footer>周期和开发费按项目设定计算，模型用量为演示假设。实际报价需核实数据质量、系统接口和交付范围。本报告不承诺收益。</footer>
</section>
{_comparison(report)}
<section>
<header><b>棱镜　/　03 实施建议</b><span>{company}</span></header>
<h2 class="plan-title">三个独立方案的实施说明</h2>
<p class="caption">每个方案单独交付。原流程待核实，试点由人准备，助手处理，最终由人确认。</p>
{plans}
<footer>{source}　·　开发费、维护费和模型费分开估算。请由业务负责人复核方案和验收条件。</footer>
</section>
{_pricing(report)}
</main>
</body>
</html>"""
