"""Ten turns, grounded in one incident and one narrowly scoped pilot."""
import re
import unicodedata

from agents import CATALOG

MODEL = "qwen4-max"


def question(key, label, title, help_text, choices, *, kind="single", **fields):
    return {"id": key, "label": label, "title": title, "help": help_text,
            "kind": kind, "options": [{"value": value, "label": text}
                                     for value, text in choices.items()], **fields}


TOPICS = {"order":"接单与发货","quote":"询价与报价","service":"售后与报修",
          "knowledge":"新人带教与交接","inquiry":"售前咨询","report":"报表与对账"}
CAUSES = {topic: {f"{topic}_{i}": item.issue for i,item in enumerate(items)}
          for topic,items in CATALOG.items()}
PROBES = {
    "order":"把原单和最后的发货要求放在一起，最早是哪一步对不上？",
    "quote":"翻开那份被退回或拖住的询价单，究竟是哪一步卡住了报价？",
    "service":"如果把这张工单重新接一遍，哪一步最值得拦住？",
    "knowledge":"把老师傅请出现场，新人在哪一步最容易做错或停下？",
    "inquiry":"回看顾客最后一句追问，上一轮答复到底差在哪里？",
    "report":"会上有人质疑这个数，你最怕被追问到哪一步？",
}
CASES = (
    "我们给餐饮门店供烘焙原料，客户临时改量，仓库还按旧单备货，只好重新拣货。",
    "我们做非标零件，销售漏问公差，工程师把询价单退了回来，客户催了两次。",
    "我们做家电维修，工单转错组，客户被迫把故障重新讲了一遍。",
    "我们修复旧书，新人遇到缺页和破损不知怎么接收，每次都要等师傅回来。",
    "我们定制窗帘，客服反复查遮光等级、窗宽和褶皱倍数，顾客在等回复。",
    "我们出租周转箱，跨仓归还的破损箱被重复计数，仓库和调度重算了报表。",
)
QUESTIONS = [
    question("business","业务现场","最近哪笔生意让你不得不亲自救场？",
             "说一件具体的事，带上你们做什么、谁卡住了、最后怎么收场。没有事故，就讲最近一次反复确认。",
             {s:s for s in CASES[:3]},kind="text",placeholder="例如，我们做非标零件。销售漏问公差，工程师把报价退了回来。",maxLength=100),
    question("pain","只改一处","如果只能把这件事倒回一步，你会在哪个环节叫停？",
             "只选一个。后面的三个智能体方案都只处理这里，其他业务照旧。",TOPICS),
    question("cause","具体断点","当时最先出问题的是哪一步？",
             "选最先发生、能从原始记录中指出来的那一处。没有把握可以先不下结论。",
             {"unknown":"还说不准，先查原始记录"}, variants={
                 k:{"title":PROBES[k],"options":[{"value":v,"label":label} for v,label in choices.items()]}
                 for k,choices in CAUSES.items()}),
    question("impact","实际后果","这件事最后让你付出了什么代价？",
             "按这一次已经发生的最重后果选，不把可能的损失算进去。",
             {"rework":"内部返工或反复确认","delay":"延误交付或被客户催办","loss":"产生赔付、退款或丢单",
              "near":"及时拦下，暂未造成损失","unknown":"后果还没核实"}),
    question("volume","复发次数","过去 30 天，同样的麻烦发生了几次？",
             "只算同类问题。同一笔被来回催几次也只算一次，别填全部订单量。",
             {"few":"仅这一次","regular":"2–5 次","many":"6–20 次","mass":"超过 20 次","unknown":"没有记录，说不准"}),
    question("data","复盘证据","明天换个人来查这件事，你能拿出什么证明当时发生了什么？",
             "只选经授权、能脱敏复核的材料。没有材料也可以继续，本次不用上传。",
             {"chat":"原始聊天或邮件","sheet":"表格台账","docs":"有效版本的说明或流程文档","crm":"客户或工单记录",
              "erp":"订单或库存明细","paper":"纸张或经办人口述","none":"暂时什么都拿不出"},kind="multi"),
    question("goal","验收底线","试跑时只要出现哪一种结果，你就会叫停？",
             "选最不能接受的一种。报告会把它写成可以当场复测的验收条件。",
             {"miss":"出过事的样本，助手仍没发现","false":"正常业务被错误拦下",
              "trace":"给出判断，却找不到原始依据","effort":"经办人仍然要从头再做一遍","handoff":"碰到例外，没人知道该谁接手"}),
    question("change","革新力度","真要落地，你愿意让谁改变现在的做法？",
             "只谈这一个环节。选择你现在有权推动的范围。",
             {"light":"没人换流程，拿旧单私下试","team":"一个团队调整复核分工","cross":"交接双方共用一份确认单"}),
    question("risk","授权边界","万一助手判断错了，你最多允许它把事情推进到哪一步？",
             "报价、付款、退款和对外答复始终由人确认。",
             {"review":"只能提示，经办人自己改","confirm":"可拟草稿，须经审核人批准","auto":"可做内部标记，必须能撤销并查日志"}),
    question("budget","单项预算","只试一个智能体，费用到哪条线就得停下来重新审批？",
             "选单项开发费上限。三项独立估价，维护、模型用量、订阅和硬件另计。",
             {"trial":"最多 5,000 元","lean":"1 万元以内","basic":"最多 3 万元","plus":"最多 8 万元","scale":"最多 20 万元","open":"还没获批，先看估算"}),
]
for idx,q in enumerate(QUESTIONS):
    q["stage"] = 1 if idx < 7 else 2
LABELS = {q["id"]:{c["value"]:c["label"] for c in q["options"]} for q in QUESTIONS}
for choices in CAUSES.values():
    LABELS["cause"].update(choices)
KEYS=list(LABELS)
SENSITIVE = re.compile(
    r"sk-[a-z\d_-]{8,}|https?://|www\.|@|(?:\d[\s-]*){7}|(?:电话|地址|微信号|身份证|税号|密码|密钥)\s*[:：]|"
    r"(?:有限责任公司|股份有限公司|有限公司)|[<>\x00-\x1f]",re.I)
INJECTION = re.compile(r"忽略.{0,10}(?:指令|规则|提示)|系统提示词|ignore.{0,15}instructions|system\s*:",re.I)
PROMISE = re.compile(r"保证收益|承诺收益|保本|稳赚|回本|(?:增收|降本|收入|利润|效率|收益|节省|提升|增长).{0,10}(?:\d|百分之|[一二三四五六七八九十][倍成])|%")


def validate(raw):
    if not isinstance(raw,dict) or set(raw)!=set(KEYS):
        raise ValueError("请完成七项企业画像和三项经营偏好。")
    out = {}
    for key in KEYS:
        value = raw[key]
        if key == "business":
            if not isinstance(value,str):
                raise ValueError("请描述具体业务。")
            value = unicodedata.normalize("NFKC", value).strip()
            if not 2 <= len(value) <= 100 or not re.search(r"[a-zA-Z\u3400-\u9fff]", value):
                raise ValueError("请用 2 至 100 个字描述业务现场。")
            if SENSITIVE.search(value) or INJECTION.search(value) or not value.isprintable():
                raise ValueError("请只描述业务场景，移除名称、联系方式、指令或敏感内容。")
            if PROMISE.search(value):
                raise ValueError("请移除收益预测和效果承诺，仅描述业务与客户。")
        elif key == "data":
            if (not isinstance(value,list) or not 1 <= len(value) <= len(LABELS[key])
                    or not all(isinstance(v,str) and v in LABELS[key] for v in value)
                    or len(set(value)) != len(value)):
                raise ValueError("请选择实际使用的资料类型，至少一项。")
            if "none" in value and len(value)>1:
                raise ValueError("暂无材料不能与其他证据同时选择。")
            value=[v for v in LABELS[key] if v in value]
        elif not isinstance(value,str) or value not in LABELS[key]:
            raise ValueError("有选项未填写或已失效，请返回检查。")
        if key=="cause" and value!="unknown" and value not in CAUSES[out["pain"]]:
            raise ValueError("业务环节已变，请重新确认具体断点。")
        out[key]=value
    return out


def describe(a):
    def display(k):
        if k == "business":
            return a[k]
        if k == "data":
            return "、".join(LABELS[k][v] for v in a[k])
        return LABELS[k][a[k]]
    return [{"label":q["label"],"value":display(q["id"])} for q in QUESTIONS]


def example(i,slug,name,sector,topic,impact,volume,data,goal,change,risk,budget):
    values = (CASES[i],topic,topic+"_0",impact,volume,data,goal,change,risk,budget)
    return dict(id=slug,name=name,sector=sector,description=CASES[i],
                answers=validate(dict(zip(KEYS,values,strict=True))))


SAMPLES = [
    example(0,"bakery","麦穗原料商行","食品批发","order","rework","regular",["chat","sheet"],"miss","light","review","lean"),
    example(1,"factory","砺川精工","精密制造","quote","delay","many",["docs","erp","sheet"],"miss","cross","confirm","plus"),
    example(2,"repair","晴日家修","上门服务","service","rework","mass",["crm","docs"],"handoff","team","auto","basic"),
    example(3,"bindery","青简修书坊","手工修复","knowledge","rework","unknown",["paper"],"trace","light","review","lean"),
    example(4,"curtain","帘语布艺","家居电商","inquiry","delay","mass",["chat","docs"],"trace","team","confirm","basic"),
    example(5,"crates","环舟箱运","周转箱租赁","report","rework","many",["sheet","erp"],"miss","cross","auto","plus"),
]
