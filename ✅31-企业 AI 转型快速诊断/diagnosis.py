"""Choose three standalone agents for one issue. The company keeps its existing process."""
from agents import CATALOG, COST, SPEED, ORG, unconfirmed
from interview import MODEL, SAMPLES, TOPICS, describe, validate
from decision import CAP, HIGH_RATE, LOW_RATE, PILOT_NOTE, assess, attach_pricing, baseline, enrich, evidence

BEFORE = {
    "order":["接收订单","人工整理变更","核对交付单"],
    "quote":["接收询价","人工核查条件","报价员核价"],
    "service":["受理故障","人工查工单","值班人员分流"],
    "knowledge":["新人遇到问题","查找或请教","带教人确认"],
    "inquiry":["收到咨询","人工核对依据","客服答复"],
    "report":["汇集业务记录","人工核对","负责人签认"],
}
SCOPE = {"light":"只用旧单做旁路验证","team":"只在一个团队试跑","cross":"只在交接双方之间试用"}
CONTROL = {"review":"只给建议，由经办人手动操作。","confirm":"草稿经人工批准后才能使用。",
           "auto":"只允许可撤回的内部标记，须记录日志并测试撤销。"}
VERIFY = {
    "miss":"经办人混入已知异常和正常样本。重现了问题却没有提示，就停止试用。",
    "false":"用合格件和相似异常件盲测。无依据地拦截正常业务，就停止试用。",
    "trace":"抽查每项判断能否回到有效原始记录。无据作答或引用失效材料，就停止试用。",
    "effort":"同一批样本分别走原流程和试点，核对经办人重复操作。仍需从头重做，就停止试用。",
    "handoff":"混入信息不全和职责不明的例外。没有明确转交到指定岗位，就停止试用。",
}


def select(a, incident):
    if a["goal"]=="handoff":
        return ORG, "你最担心例外无人接手"
    if a["impact"]=="loss":
        return COST, "已发生赔付、退款或丢单"
    if a["impact"]=="delay":
        return SPEED, "客户已经催办或交付延误"
    if a["goal"]=="effort":
        return SPEED, "你最不希望经办人从头再做"
    if a["cause"]=="unknown":
        return COST, "先确认重复操作中哪些可以避免"
    return incident.default, {COST:"先核查可避免的返工", SPEED:"先查明时间花在哪一步",
                              ORG:"先核实交接中谁有权作决定"}[incident.default]


def plan(raw):
    a=validate(raw)
    fields=describe(a)
    values={key:item["value"] for key,item in zip(a,fields,strict=True)}
    company=next((s["name"]+" · 虚构样例" for s in SAMPLES if s["answers"]==a),"本次受访企业")
    topic=a["pain"]
    unknown=a["cause"]=="unknown"
    incident=unconfirmed(TOPICS[topic]) if unknown else CATALOG[topic][int(a["cause"].split("_")[-1])]
    preferred,reason=select(a,incident)
    agents=[]
    choices=incident.options()
    for position,direction in enumerate(sorted(choices,key=lambda key:key!=preferred)):
        spec=choices[direction]
        costs,limited,_=baseline(a,spec.days)
        available=evidence(a,incident)[0]>=3
        materials=incident.source+("及现有岗位分工" if direction==ORG else "")
        condition=f"请{spec.owner}"+("核实" if available else "先补齐并签认")+materials+"。"
        control="仅在脱敏样本上演示，不接入生产系统。" if limited else CONTROL[a["risk"]]
        action=f"{spec.owner}复核{spec.output}"
        if direction==ORG:
            control=("只用旧单模拟分工。" if limited or a["change"]=="light" else "由负责人批准试行分工。")+"不自动指派或改权。"
        if spec.name=="售后分诊":
            action="值班人员复核分类，判断紧急程度并决定分派"
        why={
            COST:f"检查{spec.output}能否在返工或损耗发生前指出问题。必要的人工复核单独计，不算浪费。",
            SPEED:f"用{spec.output}替代手工查找和整理。计时要包含{spec.owner}检查、补正的时间。",
            ORG:f"用{spec.output}明确发起、接手和裁定岗位。对照旧单确认是否仍有事情无人处理。",
        }[direction]
        agent=dict(name=spec.name+"助手",owner=spec.owner,output=spec.output,issue=incident.issue,
                   direction=direction,metric=spec.metric,reason=why,
                   workflow=[("准备" if available else "先补齐并核准")+materials,spec.job,action],
                   role=spec.job,acceptance=spec.test,guardrail=control+"金额与对外承诺须人工确认。",
                   before=BEFORE[topic],fallback=spec.exception,condition=condition,
                   phase=(("先核实" if unknown else "首选") if position==0 else "独立备选")+(" · 小样" if limited else ""),
                   **costs,**assess(a,spec,costs,incident,direction==preferred))
        agents.append(agent)
    first=agents[0]
    sample=first["scope"]=="sample"
    limited=sample or first["scores"][2]["point"]<3
    preparation=[]
    if unknown:
        preparation.append("先回查最近一笔记录，确认断点")
    if a["volume"]=="unknown":
        preparation.append("先连续记录一周的同类问题，准备时间另计")
    if first["scores"][2]["point"]<3:
        preparation.append(first["condition"].rstrip("。"))
    if a["budget"]=="open":
        preparation.append("先确认能批准的单项预算")
    if a["volume"]=="few" and a["impact"] in ("near","unknown"):
        preparation.append("单次事件先人工复核，暂缓采购")
    scope="仅试单步原型，不接生产系统" if sample else SCOPE[a["change"]]
    priority=reason+"。"+("待核实候选" if unknown else "建议先试")+f"「{preferred} · {first['name']}」，{scope}。"
    if preparation:
        priority+="。".join(preparation)+"。"
    budget=f"只选一个方案，费用不相加。「{first['name']}」开发费 {first['price']}。"
    if sample:
        budget+="原范围超预算，已缩为单步原型。"
    elif CAP[a["budget"]] is None:
        budget+="预算尚未核准。"
    else:
        budget+=f"低于或等于预算上限 ¥{CAP[a['budget']]:,}。"
    summary=(f"本次只看{TOPICS[topic]}。{a['business'].rstrip('。')}。"
             f"企业自述的后果为“{values['impact']}”，近 30 天同类问题为“{values['volume']}”。"
             +("最早断点尚未确认，先取样核实。" if unknown else f"受访者指出的断点是“{values['cause']}”。"))
    report=dict(company=company,source="demo",model=MODEL,summary=summary,topic=TOPICS[topic],
                profile=fields[:7],preferences=fields[7:],priority=priority,agents=agents,budgetNote=budget,
                notes=[VERIFY[a["goal"]], "只保留样本验证权限，操作由人完成。" if limited else CONTROL[a["risk"]],
                       "各方案都可单独试用，先查资料来源和授权。原始记录与其他环节保持不变。",
                       PILOT_NOTE])
    return attach_pricing(enrich(report,a))
