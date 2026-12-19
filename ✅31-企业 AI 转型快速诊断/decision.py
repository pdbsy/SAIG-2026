"""Deterministic, independently selectable agent pilots and their cost evidence."""
from datetime import date
from decimal import Decimal

from interview import LABELS, MODEL

LOW_RATE, HIGH_RATE = 200, 700
CAP = {"trial":5000, "lean":10000, "basic":30000, "plus":80000, "scale":200000, "open":None}
SCALE = {"sample":("单步小样", 0), "light":("保留流程", 0),
         "team":("单团队", 1), "cross":("跨部门", 2)}

# Fixed historical benchmarks and a separately expiring public tariff. No business data.
CHECKED = date(2026, 12, 19)
SOURCES = (
    ("国家统计局 · 2025 年工资表 5", "https://www.stats.gov.cn/sj/zxfb/202605/t20260515_1963707.html"),
    ("人社部 · 计薪天数", "https://app.www.gov.cn/govdata/gov/202501/02/523227/article.html"),
    ("湖南省财政厅 · 运维表 9、10", "https://czt.hunan.gov.cn/xxgk/zcfg/zcwj/202404/33289657/files/2cf2f790dc97450b8fb256e785e0412f.pdf"),
    ("阿里云 · Qwen4-Max 价格", "https://help.aliyun.com/zh/model-studio/qwen4-max"),
)
ANNUAL_WAGE, MONTHLY_DAYS = 128166, Decimal("21.75")
MAINTENANCE_RATE = Decimal("0.08") * Decimal("0.8")
# RMB per million uncached tokens, standard synchronous inference, Beijing.
MODEL_PRICES = {"qwen4-max": (CHECKED, Decimal("10"), Decimal("30"))}
USAGE = {3: (1000,300), 4: (2000,500), 5: (4000,1000)}
PILOT_NOTE = "只比较一次性开发费。维护和模型用量另列，订阅、硬件、生产系统对接及等待授权另计。"


def workload(a, base):
    return dict(base=base, prep=2 if set(a["data"]) & {"paper","none"} or len(a["data"])>=3 else 1,
                control={"review":0, "confirm":1, "auto":2}[a["risk"]],
                testing=1+(a["volume"] in ("many","mass"))+(a["impact"] in ("delay","loss")))


def price_line(parts, scale):
    """One lead throughout. A second person can work in parallel for up to seven days."""
    base = parts["base"]
    parallel = [("资料", parts["prep"]-1), ("规则", base-3), ("交接", SCALE[scale][1]),
                ("权限", int(parts["control"]>0)), ("例外测试", int(parts["testing"]>1))]
    support = 0 if scale=="sample" else min(7, sum(n for _,n in parallel))
    rows = [("样本整理",1,1), ("流程与样表",2,3), ("测试交付",2,3)]
    if support:
        rows.append(("并行协作",0,support))
    costs = [dict(label=label, days=str(lo) if lo==hi else f"{lo}–{hi}",
                  price=f"¥{lo*LOW_RATE:,}–{hi*HIGH_RATE:,}") for label,lo,hi in rows]
    maximum = (7+support)*HIGH_RATE
    basis = "1 人负责 5–7 天。"
    if support:
        tasks = "、".join(label+str(n)+"天" for label,n in parallel if n)
        basis += f"第 2 人按需并行最多 {support} 天（{tasks}）。"
    else:
        basis += "无需第二人。"
    basis += f"共 5–{7+support} 人日，每人每天 ¥{LOW_RATE}–{HIGH_RATE}。"
    return dict(duration="5–7 个工作日",price=f"¥{5*LOW_RATE:,}–{maximum:,}",
                basis=basis,costs=costs,maximum=maximum,personDays=[5,7+support],
                maintenance=f"≤ ¥{maximum*MAINTENANCE_RATE:,.2f} / 年",
                tokens=list(USAGE[base]))


def model_tariff(allow_search):
    """Only a confirmed cloud report can refresh an expired or missing entry."""
    rates = MODEL_PRICES.get(MODEL)
    today = date.today()
    if rates and 0 <= (today-rates[0]).days <= 90:
        return rates, "本地价格库"
    if not allow_search:
        return None, "本地价格缺失或已过期，未联网"
    import cloud
    fresh = cloud.lookup_tariff()
    if fresh is None:
        return None, "联网未取得可核实的官方价格"
    MODEL_PRICES[MODEL] = (today, *fresh)
    return MODEL_PRICES[MODEL], "联网核对"


def attach_pricing(report, *, allow_search=False):
    rates, status = model_tariff(allow_search)
    model_note = f"{status}，模型费待核实，不能按零元计。"
    if rates:
        checked, unit_in, unit_out = rates
        model_note = (f"{status} · {checked}。Qwen4-Max 北京区标准价，每百万 Token 输入 ¥{unit_in}、"
                      f"输出 ¥{unit_out}（含思考）。月费示例按 1,000 次 ×（单次输入量 × 输入价"
                      " + 单次输出量 × 输出价）÷ 100 万。实际用量及网关账单为准。")
    for agent in report["agents"]:
        incoming, outgoing = agent["tokens"]
        agent["usage"] = f"每次假设输入 {incoming:,}、输出 {outgoing:,} Token"
        agent["modelCost"] = "待核实"
        if rates:
            fee = (incoming*unit_in + outgoing*unit_out) / 1000
            agent["modelCost"] = f"¥{fee:,.2f} / 月"
    daily = Decimal(ANNUAL_WAGE)/12/MONTHLY_DAYS
    report["pricing"] = dict(
        development=(f"项目设定为 1–2 人、5–7 个工作日，每人每天 ¥{LOW_RATE}–{HIGH_RATE}。"
                     f"按实际参与人日计费，单项边界 ¥{5*LOW_RATE:,}–{14*HIGH_RATE:,}。"
                     f"工资参照为 2025 年城镇私营单位信息传输、软件和信息技术服务业年均 ¥{ANNUAL_WAGE:,}，"
                     f"÷ 12 ÷ {MONTHLY_DAYS} ≈ ¥{daily:.0f}/天，仅供对照。"),
        maintenance=("参照湖南省政府投资项目预算指南，假设采用一级维护，每季度巡检、处理故障。"
                     "质保期满后首年按开发费上限 × 8% × 0.8 预留。质保、最低服务费及新增功能另议。"),
        model=model_note,
        sources=[dict(title=title,url=url,checked=str(rates[0] if i==3 and rates else CHECKED))
                 for i,(title,url) in enumerate(SOURCES)])
    return report


def budget_notice(maximum, cap):
    if cap is None:
        return "首期开发预算待确认。"
    if maximum>cap:
        return f"首选小样开发费上限仍超出预算 ¥{maximum-cap:,}，暂缓采购。"
    return f"首选开发费上限 ¥{maximum:,}，在首期预算 ¥{cap:,} 以内。"


def baseline(a, base):
    parts = workload(a,base)
    line = price_line(parts,a["change"])
    cap = CAP[a["budget"]]
    limited = cap is not None and line["maximum"] > cap
    if limited:
        line = price_line(parts,"sample")
    maximum = line.pop("maximum")
    return dict(**line, scope="sample" if limited else a["change"]), limited, maximum


def signals(a):
    def field(k,label,options):
        v=a[k]
        return dict(label=label,value=LABELS[k][v],level=options.index(v)+1 if v in options else 0,count=len(options))
    n = len(set(a["data"])-{"none"})
    return [field("volume","近 30 天复发",["few","regular","many","mass"]),
            dict(label="证据来源", value=f"可复核 {n} 类" if n else "尚无可用材料",level=n,count=6),
            field("change","试点协作",["light","team","cross"]),
            field("risk","执行权限",["review","confirm","auto"])]


def evidence(a, incident):
    hits = [key for key in incident.needs.split() if key in a["data"]]
    if not hits:
        return (2,"先整理口述或纸质记录") if "paper" in a["data"] else (1,"需补可复核的样本")
    if a["pain"] in ("knowledge","inquiry") and "docs" not in hits:
        return 2, "需确认现行依据"
    if a["cause"]=="report_1" and len(hits)<2:
        return 2, "需核实第二份明细"
    names={"docs":"文档","erp":"订单或库存","crm":"工单","chat":"沟通记录","sheet":"台账"}
    return (4 if len(hits)>1 else 3),"可查"+"、".join(names[k] for k in hits)


def assess(a, spec, costs, incident, preferred):
    if a["cause"]=="unknown":
        value,why=3,"断点尚待回查"
    elif preferred:
        value={"few":3,"regular":4,"many":5,"mass":5,"unknown":3}[a["volume"]]
        value=max(value,{"delay":4,"loss":5}.get(a["impact"],0))
        why="优先核查"+spec.metric
    else:
        value,why=3,"需核实"+spec.metric
    data,proof=evidence(a,incident)
    ease={"light":5,"team":4,"cross":3}[a["change"]]-(a["risk"]=="auto")
    effort={"light":"保持原流程","team":"团队确认分工","cross":"确认双方交接"}[a["change"]]
    if a["risk"]=="auto":
        effort+="，须测撤销"
    if costs["scope"]=="sample":
        ease,effort=2,"仅验证单步原型"
    if data<3:
        ease,effort=2,"先验证输入条件"
    fit={2:"规则计算，AI 解释",3:"规则核对，AI 整理",4:"提取、分类与比对",5:"检索、拟稿与追问"}[spec.fit]
    scores=[dict(point=p,why=w) for p,w in [(value,why),(spec.fit,fit),(data,proof),(ease,effort)]]
    return dict(scores=scores,total=sum(s["point"] for s in scores))


def enrich(report,a):
    first=report["agents"][0]
    report.update(cap=CAP[a["budget"]],signals=signals(a),dimensions=["业务价值","AI 适配度","数据可用性","实施可行性"],
        scoring="四项各 1–5 分，等权合计。首选按实际后果和验收底线决定。总分不代表收益。",
        hold="只选一项试跑。用同一批正常件和异常件对照原流程，记录所选指标。分工变化先用旧单模拟，再由负责人决定。",
        roadmap=[
            dict(label="核实",owner=first["owner"],action=first["condition"]),
            dict(label="回放",owner="经办人与复核人",action=report["notes"][0]),
            dict(label="去留",owner="企业主",action="用未参与调试的记录复验。触碰验收底线或越权就停用，保留原流程。")])
    return report
