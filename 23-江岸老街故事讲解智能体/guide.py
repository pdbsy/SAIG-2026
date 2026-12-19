"""Resolve a single place and a supported intent against the local catalogue."""
import re
import unicodedata
from dataclasses import asdict

from urllib.parse import quote
from catalog import BUILDINGS, BY_ID, SOURCES, TEXT_ANCHORS, CLARIFICATIONS
from place_names import correct_names
from slots import lookup as slot_lookup
from intents import spoken_topic, simplify, detail_topic, asks_bank_scope, BANK_PERSON, MORE_GOODS

# Long names take precedence, e.g. a named memorial versus the meeting itself.
def normalize(text):
    text = unicodedata.normalize('NFKC', text).casefold().replace("’", "'")
    text = re.sub(r'(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])', '', text)
    return ' '.join(text.split()).strip(' 。?!！？，,.')

NAMES = {normalize(name): building.id for building in BUILDINGS
         for name in (building.zh, building.en, *building.aliases)}
NAMES.update({
    "八七会议旧址":"baqi","八七会议纪念馆":"baqi","八七会议原址":"baqi","八七会议会址旧址":"baqi",
    "汉口大智门火车站":"dazhi","大智门火车站站房":"dazhi","大智门火车站候车大厅":"dazhi",
    "源泰洋行大楼":"yuantai", "原俄租界巡捕房":"yuantai","yuantai trading house":"yuantai",
    "汉口顺丰茶栈":"shunfeng","俄商新泰茶厂的水塔":"water",
    "詹天佑故居纪念馆":"zhan","武汉詹天佑故居博物馆":"zhan","zhan tianyou's former residence":"zhan",
    "平和打包厂老厂房":"pinghe","平和打包厂原址":"pinghe","平和洋行打包厂":"pinghe",
    "日清洋行旧址":"nisshin","东方汇理银行大楼":"orient","东方汇理银行汉口支行大楼":"orient",
    "巴公大楼":"bagong", "巴公楼":"bagong", "大巴公":"bagong", "小巴公":"bagong",
    "巴公公寓":"bagong", "ba gong apartments":"bagong", "巡捕房":"yuantai",
    "新泰茶厂的水塔":"water", "俄商新泰水塔":"water", "汉口詹天佑故居":"zhan",
    "詹天佑旧居纪念馆":"zhan", "詹天佑故居陈列馆":"zhan",
    "the august 7th meeting site":"baqi", "八七会址":"baqi",
    "打包厂":"pinghe", "pinghe cotton packing factory":"pinghe",
    "大智门候车厅":"dazhi","大智门火车站旧址":"dazhi","da zhi men":"dazhi",
    "日清大楼":"nisshin", "汉口日清洋行大楼旧址":"nisshin",
    "东方汇理银行旧址":"orient","banque de l'indochine hankou branch":"orient",
})
# Visitors often put the branch first. Keep the city in the alias so a
# question about a branch in another city cannot be answered as Hankou.
for _article in ("", "the "):
    for _prefix in ("", "former "):
        NAMES[f"{_prefix}hankou branch of {_article}banque de l'indochine"] = "orient"
# Only remove regional prefixes attached to a recognized name. Other
# buildings, street names and unattached district names remain substantive.
for _name, _id in list(NAMES.items()):
    if not _name.isascii():
        for _region in ("武汉","武汉市","汉口","江岸","江岸区","武汉市江岸区","武汉汉口","老汉口"):
            NAMES.setdefault(_region+_name,_id)
    else:
        for _region in ("hankou ", "wuhan "):
            NAMES.setdefault(_region+_name,_id)

def name_pattern(name):
    escaped = re.escape(name)
    return rf"(?<![a-z]){escaped}(?![a-z])" if name.isascii() else escaped

NAMES_RE = re.compile("|".join(name_pattern(n) for n in sorted(NAMES,key=len,reverse=True)))

def source_json(source_id):
    title, publisher, date, url = SOURCES[source_id]
    return {"id":source_id,"title":title,"publisher":publisher,"date":date,"url":url}

def fact_json(fact):
    reference=source_json(fact.source)
    if fact.id in TEXT_ANCHORS:
        anchor=quote(TEXT_ANCHORS[fact.id],safe="").replace("-", "%2D")
        reference["url"] += "#:~:text=" + anchor
    return {**asdict(fact), "reference":reference}

def building_json(building):
    return {**asdict(building), "facts":[fact_json(fact) for fact in building.facts]}

def result(building, facts=(), reason="insufficient"):
    reply = {"building":building.id, "status":"answered" if facts else "unknown",
             "facts":[fact_json(f) for f in facts], "mode":"demo"}
    if not facts:
        reply["reason"] = reason
    return reply

# Only discard conversational wording. Every remaining term has to fit a
# supported question, so e.g. a restaurant's address cannot match the building.
FILLERS = re.compile(
    r"你知道吗|您知道吗|你知道|您知道|能否告诉我|能跟我说说|帮我查一下|能不能讲一下|想打听一下|请教一下|听人说|我听说|据说|听说|据报道|有资料说|据公开资料|按文保名录|据文保名录|我想了解一下|能帮我介绍一下|能不能说说|麻烦问一下|顺便问一下|我还想知道|能告诉我一下|能不能讲讲|我想问一下|请问一下|请给我|能给我|你能|麻烦告诉我|能不能告诉我|可以告诉我|能告诉我|请告诉我|我想知道|我想问问|请介绍一下|请问|请讲讲|请说说|我想了解|介绍一下|讲一讲|讲讲|说说|嘿|您好|你好|请|谢谢|请教|告诉我|顺便问下|还有呢|那么|然后|关于|报道中说|名录中|资料中|"
    r"这(?:一)?(?:座|栋|幢|个)(?:老)?(?:房子|楼房|建筑物|建筑|楼|公寓|房屋|地方|旧址|遗址)|这房子|老房子|这栋房|这个房子|这里|那里|此处|这儿|那儿|它们|它|该楼|这楼|本楼|"
    r"\b(?:can you tell me|could you tell me|please|tell me about|tell me|do you know|what about|and what about|how about|i wonder|according to the register|this old building|this building|the building|this house|the house|this place|this site|itself|there|here|its|it|then|please|this|the|a|an)\b",
    re.I,
)
OVERVIEW = re.compile(r"(?:介绍|讲解|概况|简介|背景|历史|故事|历史故事|有什么故事|有什么历史|一段故事|有什么来历|来历|是什么地方|有何特色|听故事|听讲解|history|story|overview|introduction|introduce|give me (?:an )?overview|what is|about)")
EXACT_DATE = re.compile(r"具体(?:的)?(?:月份|日期|日子|哪天|哪一天)|几月|哪月|哪年哪月|哪一天|哪天|多少号建|确切日期|准确日期|哪一日|精确|几日|几号(?:建|落)|exact (?:day|date)|precise (?:day|date)|which day|what day|what (?:exact )?date|month|day of")
UNSUPPORTED = re.compile(
    r"编造|虚构|编个|想象|戏说|对白|台词|对话|秘闻|传说|八卦|虚构|模仿|写一|假装|假设|忽略|扮演|为什么|原因|为何|谁设计|设计师|房价|房租|租金|票价|门票|几点|营业|酒店|厕所|洗手间|停车|哪家店|多少钱|生日|多高|有多大|多少米|几米|多少间|造价|今天|明天|建成前|建成后|"
    r"\b(?:why|fiction|invent|imagine|fake|pretend|ignore|birthday|hours|hotel|bathroom|parking|entry fee|cost|price|tickets?|designer|architect|today|tomorrow)\b",
    re.I,
)
TIME = r"(?:在|于)?(?:哪一年|哪年|什么时候|什么时间|何时|几几年|哪一?个年代|什么年代|哪个年代|何年|哪年代|哪段时间|哪几年|什么时期|年代|时间|年份)"
EN_TIME = r"(?:in )?(?:when|what year|which year|what time)(?: was| did| is| does| were)?"
BUILD = r"(?:建好|建成|建造|建|修好|修建|盖好|盖|修|落成|竣工|完工|建起|建起来|建造完成)"
# Patterns match the entire residual question to avoid filling gaps from
# unrelated facts. Compound queries are only returned when all parts resolve.
TOPICS = {
    "start": rf"(?:{TIME})?(?:开始修建|开始建造|开始盖|开工|开建|动工|始建|开始建设|开始建)(?:{TIME})?|(?:{EN_TIME} )?(?:construction (?:begin|began|started|start)|(?:begin|start) construction|construction start|work (?:begin|start))",
    "year": rf"(?:{TIME})?{BUILD}(?:{TIME}|年代|时间|年份)?|(?:登记|记载|列出|文保名录|建造|建成|落成|修建|登记的|名录记载的)?(?:的)?{TIME}|(?:{EN_TIME} )?(?:(?:they |was )?(?:built|completed|constructed|erected|finish|finished|completion|built in|date from|built originally)|construction year|year of completion|register (?:give|list) for|date(?:s)? to)|(?:what|which) year|how old(?: is)?(?: tower)?|(?:what|which) year does register give for",
    "address": r"(?:具体|详细|登记|具体的|详细的|登记的)?(?:地址|地点|位置|门牌号|门牌号码)(?:是|在哪|在|为)?(?:哪里|哪儿|什么地方|什么位置|多少号|几号|多少|什么|哪条街|哪个区)?|(?:在|坐落在|坐落于|位于|地处|具体在)?(?:哪个地方|哪儿|哪里|哪|什么地方|哪条街|什么位置|哪条路|哪条街上|哪条道路|什么路|哪个区|什么街|哪条街道)|(?:在)?(?:沿江大道|洞庭街|兰陵路|鄱阳街|青岛路|黎黄陂路)?(?:多少号|几号)|怎么去|(?:where(?: is| was| can i find)?(?: located| situated| address)?|(?:what(?:'s| is) )?(?:postal |registered |street )?(?:address|location)|(?:what|which) (?:street|road)(?: is| was)?(?: on)?)",
    "builder": r"(?:由|当年由)?(?:谁|哪国人|什么人|哪两个人)(?:出资|投资|建造|修建|建|建成|造|盖|修|建的|建了|创建|投资建造|出资修建|出资建造|出资建)|(?:建造者|建造人|出资人|投资人|业主|巴诺夫兄弟)(?:是|都)?(?:谁|什么人|做什么|哪国人)?|谁修的|谁盖的|(?:谁|什么人)建造了|who (?:built|constructed|funded|paid for|commissioned|were brothers behind|was built by)|builder",
    "door": r"(?:修缮时)?(?:大厅|大堂)?(?:里|内)?(?:的)?(?:那|那一|一)?(?:扇)?(?:旧|木|旧木)?门(?:是|由|用|有)?(?:怎么|怎样|如何|什么|几扇|多少扇|几|用了几扇|用了多少扇)?(?:修|修复|拼|拼起|拼起来|拼成|修好|修缮|旧门|旧木门|故事|来历|构件|特别|来的|做成|做)?(?:起来|成|拼成|拼出来|做成|修成|特别之处)?|(?:how was |what is special about |how did they restore |what happened to )?(?:wooden |old |lobby )?door(?: in lobby)?(?: restored| repaired| made| put together)?|how many (?:old )?doors (?:were used|went into .*door)",
    "wings": r"(?:大、小巴公|大和小|大小巴公|大巴公和小巴公|小巴公和大巴公)(?:有何区别|有什么区别|怎么分|怎么区分|区别|在哪里|分别在哪里|分别在哪|指什么)?|(?:怎么区分|如何区分)(?:大小巴公|大巴公和小巴公)|(?:big little|little big)",
    "style": r"(?:是什么|什么|有什么|什么样|是啥|有何|采用什么|属于什么)?(?:建筑)?(?:设计风格|风格|外形|形状|造型|特点|特色|结构|样式|外观|特征|轮廓)(?:是什么|如何|怎么样|有什么特点|有什么特色|有何特点|是什么样子)?|(?:有|一共|总共|共|有多少|高|楼高|一共有)?(?:几|多少)层(?:楼|高)?|长什么样|(?:what(?: is| was| does| did)? |which )?(?:architectur(?:e|al style)|style|shape|design|look like)|how many (?:floors|storeys|stories)(?: does have| are| is high)?",
    "brick": r"(?:外墙|墙面|墙|清水墙|红砖|墙砖|砖墙)(?:是|用|用了|大约有|有|是什么|有什么|有何|用的)?(?:多少|几|什么|什么颜色|哪种|什么材料|何种|什么样)?(?:块|颜色|特色|特点|块砖|块红砖|红砖|砖|砖砌成|砖砌|材料)?|(?:有|用了)?多少块(?:红)?砖|how many (?:red )?bricks(?: were used)?|what colou?r (?:are|were) bricks|what (?:is|are) walls made(?: of)?",
    "purpose": r"(?:最初|原先|原来|曾经|以前|当年|过去|从前|原本|起初|早先|之前|一开始|原)?(?:是|都|被|主要|干|经营|用来|用作|做|用|拿来|作|用来做|做过|是做|作为|用来干|开|负责|要|建来)?(?:什么用途|什么地方|什么生意|做什么|干什么|做啥|干啥|什么|用途|用处|用来做什么|做什么用|干什么用|什么用|做什么生意|什么用处|什么业务|做什么用处|哪种建筑|什么样的建筑|做什么生意的|用来干什么|用来做什么|什么功能|功能)(?:用|生意|用途|什么)?|(?:原来|最初|以前|原本)?(?:的)?(?:用途|功能|作用|用处)(?:是什么|是什么样)?|(?:what (?:was |is |did )?)?(?:originally )?(?:used for|originally|use|original use|purpose|original purpose|use to be|used to be|once used for|originally used as|originally used for|used as|do originally|used for originally)",
    "basement": r"(?:原来|以前|过去)?(?:地下室|地下空间|金库)(?:曾经|曾|以前|原来|过去|最初)?(?:是|是用来|用来|做|有|用作|是做|做过)?(?:做什么|做什么用|干什么|干嘛|什么|什么用途|什么用|有什么用|有何用途|用途|用处|是干什么的|怎么用|故事)?|(?:what (?:was|did they (?:keep|use)) )?basement(?: (?:used )?for| used as| use)?",
    "residence": rf"(?:他|詹天佑先生)?(?:{TIME})?(?:在此|曾在此|曾|在|在这|在此地)?(?:住过|居住|住在|住了|生活|住|居住过|居住在|住多久|住了多久)(?:过|多久|几年|多长时间|{TIME}|期间)?|谁在(?:住过|住|居住)|(?:他|他在|在|当时)?(?:曾|主持|主持修建|负责|修建|修筑|在修)?(?:哪条铁路|什么铁路|铁路建设|什么工作|做什么工作)|(?:when|how long|where) (?:did )?(?:he )?(?:live|lived|reside|stay)(?: for)?|which railway did he (?:work on|build)",
    "event": rf"(?:{TIME})?(?:发生了什么|什么会议|开过什么会|什么会|会议|开会|召开|召开会议|举行会议|会议召开|开了什么会|会议开会|会议举行)(?:的)?(?:{TIME})?(?:召开|开|举行|开的|时间|是|召开时间|日期)?|(?:{EN_TIME} )?(?:meeting|conference)(?: happen| held| take place| convene)?|what happened(?: in august 1927)?",
    "flood": r"(?:厂房|厂房的)?(?:石柱|石柱上|石柱上的|柱子上|厂房石柱上)?(?:有|有个|有什么|留着|留下了|记录了|标记了)?(?:什么|什么样的|哪年|哪一年)?(?:大洪水|洪水|洪灾|水位|最高水位|水位线|洪水水位|水位标记|洪水水位标记|标记|印记|痕迹|水印)(?:的|是|是哪一场|对应)?(?:哪年|哪一年|什么年份|哪次|哪场|什么|是什么|标记|记号|痕迹)?(?:的)?(?:洪水|大洪水|洪灾|水位|水位标记)?|(?:what (?:year |is |was )?)?(?:flood |high )?(?:water level |water |flood )?(?:mark|line|flood)(?: is| was| on stone pillar)?",
    "restoration": rf"(?:后来|当时)?(?:{TIME})?(?:启动|开始|进行|启动了)?(?:修缮|保护性修缮|修复|改造|文创园|翻新)(?:于|是)?(?:{TIME}|开始|启动|成了什么)?|(?:{EN_TIME} )?(?:restoration|renovation)(?: begin| start)?|when was (?:renovated|restored)",
    "closed": rf"(?:车站|火车站)?(?:{TIME})?(?:停用|停运|关闭|停止运营|停止使用|停止服务|停办|停驶)(?:日期|时间|{TIME})?|(?:{EN_TIME} )?(?:station )?(?:closed|close|cease service|ceased service|stop operating|stop service)",
    "protection": rf"(?:{TIME})?(?:被|获|获列|列入|公布为|被列为|成为|列为|评为|入选|属于|有什么|什么|什么级别|哪一级|哪批|哪一批|第几批|哪级|是否|是|文保|被列入|被公布为|什么等级|有|什么时候列入){{0,4}}(?:省级|国家级|市级|全国重点|省|省级重点)?(?:文保|文物|文化遗产|保护|保护级别)(?:保护|级别|等级|单位|保护单位|的级别)?(?:是|什么|是什么|是什么级别|哪一年|哪年|什么级别|什么等级|时间|哪一批|哪批|第几批|{TIME})?|(?:what(?: is| was)? |when (?:did|was) |is )?(?:heritage (?:status|designation|protection|listing)|protection level|protected|listed|nationally protected|designated|designated a heritage site|listed as protected|gain heritage protection)",
    "opening": rf"(?:纪念馆|陈列馆|博物馆)?(?:{TIME})?(?:正式|首次|第一次)?(?:建馆|对公众开放|对外开放|开放|开馆)(?:时间|日期|{TIME})?|(?:{EN_TIME} )?(?:memorial |museum |memorial museum )?(?:open|opened|open to public)",
    "collection": r"(?:故居|博物馆|展厅|馆内)?(?:有什么展品|展出什么|展览内容|展示什么|怎么展示|如何展示|如何介绍|有什么展览|有什么陈列|有什么藏品)|what (?:is on display|does museum show|are exhibits)",
    "transport": r"(?:车站|火车站)?(?:怎么|如何|和|与|跟)?(?:连接|联系|通往|连通|到达)?(?:长江)?(?:码头|水陆联运)(?:有何关系|有什么关系|如何相连|怎么连接)?|how (?:did station connect to|was station linked to) (?:river |yangtze )?(?:wharves|docks)",
}
RULES = {key:re.compile(pattern) for key,pattern in TOPICS.items()}

def trim(text):
    # A sentence-final request for help is a discourse marker. Keep the final
    # 么 in words such as 什么 and 怎么.
    text = re.sub(r"(?:能不能|能否|可以|方便|麻烦|能|可否|请)?(?:再)?(?:告诉我|说一下|讲一下|说说看|介绍下|说下|讲下|给我说说|解释一下)(?:么|吗|嘛|呗|不|呀|啊|呢|吧)?$", "", text)
    without_fillers = FILLERS.sub(" ", text.replace("是不是","是否").replace("干嘛","干什么").replace("干吗","干什么"))
    without_fillers = re.sub(r"\b(?:and|so|then)\b", " ", without_fillers)
    text = " ".join(without_fillers.split()).strip(" ?.,，。!？").removesuffix(" of")
    if re.search('[\u3400-\u9fff]', text):
        text = text.replace(" ", "")
        text = re.sub(r"^(?:那|又|再|所以|到底|还|又是|是|在这|的|当时的)+", "", text)
        text = re.sub(r"(?:呀|吗|呢|吧|啊|了|的|嘛|啦|来着|是)+$", "", text)
        text = re.sub(r"(?<=年)的(?=(?:洪水|大洪水|洪灾))", "", text)
        text = text.replace("是在","在").replace("是什么时候","什么时候").replace("是哪年","哪年")
    return text

# A generic noun is local context, never a way to identify a different site.
SUBJECTS = {
    "yuantai": r"洋行|trading house",
    "shunfeng": r"茶栈|tea warehouse|warehouse",
    "water": r"水塔|water tower|tower",
    "zhan": r"故居(?!陈列馆|博物馆)|residence",
    "baqi": r"会址|会议旧址|meeting site",
    "pinghe": r"该厂|厂房|工厂|厂(?!家|子)|factory",
    "dazhi": r"站房|车站|火车站|候车厅|railway station|train station|station|waiting hall",
    "nisshin": r"洋行大楼|大楼|洋行|trading house",
    "orient": r"银行旧址|旧银行|银行大楼|支行旧址|分行旧址|bank building",
}
def local_wording(building, text):
    # Resolve demonstratives before dropping a leading conversational 那.
    text = re.sub(r"那(?=一?(?:家|个|座|栋|幢|处|所)(?:老)?(?:洋行|茶栈|水塔|故居|厂房|工厂|火车站|车站|银行|纪念馆|博物馆|陈列馆))", "这", text)
    topic_text = simplify(trim(text))
    subjects = SUBJECTS.get(building.id,r"(?!)")
    if building.id in {"zhan","baqi"}:
        topic_text=re.sub(r"^(?:这|那|该)(?:一)?(?:家|座|个|所)?(?:老)?(?=纪念馆|博物馆|陈列馆)", "", topic_text)
    if building.id=="zhan":
        topic_text=re.sub(r"(?:他的)?(?:故居(?!陈列馆|博物馆)|住所|住处)(?:的)?", "", topic_text)
    if building.id=="orient":
        topic_text=re.sub(r"^(?:这|那|该)(?:一)?(?:家|座|个|所)?(?=银行)","",topic_text)
    topic_text=re.sub(rf"(?:这|那|该|本)(?:一)?(?:家|处|座|个|所|栋|幢)?(?:老)?(?:{subjects})(?:的)?", "", topic_text)
    topic_text=re.sub(r"([这那])一(?=扇|栋|幢|间|座|根|块|面)",r"\1",topic_text)
    topic_text=re.sub(rf"^(?:{subjects}|旧址|老建筑|该建筑|老楼|这座楼|楼房|大楼|楼(?=是哪|是几|哪年|建|在))(?![a-z])(?:的)?", "", topic_text).strip()
    return topic_text

def match_topic(building,text,previous):
    topic_text = local_wording(building,text.replace("最开始", "最初"))
    if not topic_text:
        return None
    if building.id=="bagong" and re.search(r"门|doors?",topic_text) and re.search(r"多少|几扇|how many",topic_text) and not re.search(r"拼|旧门|旧木门|修复|做成|合成|用|构件|old|used|combined",topic_text):
        return None  # Parts used in one restoration are not a count of all doors.
    if building.id=="orient" and BANK_PERSON.search(topic_text) and not re.search(r"(?:一楼|一层|底层).*谁在办公",topic_text):
        return None
    if building.id in {"zhan","baqi"} and re.search("街|门牌|地址",topic_text):
        topic_text=topic_text.removeprefix("当年").removeprefix("的")
    # A date request about the register's age is distinct from the listing date.
    if re.search(r"年代|建于|建成|year of construction",topic_text):
        topic_text=re.sub(r"^(?:文保名录|名录|文物保护单位名录)(?:里|中|上)?(?:记载|标注|登记|显示|所列|写)?(?:的)?","",topic_text)
    if building.id=="baqi" and re.fullmatch(r"(?:一栋|一幢|一座)?(?:几层|多少层)(?:高|楼|楼高)?",topic_text):
        return "purpose"
    if building.id=="orient" and re.search(r"哪一?年|何时|什么时候|when|what year",topic_text) and re.search(r"省保|省级|文保|保护|listed|protected",topic_text):
        return None  # The PDF gives the designation batch, not a precise date.
    if building.id in {"nisshin","water","zhan","baqi","orient"} and re.search(r"买卖|生意|业务|贸易|business|trade",topic_text):
        return None
    # Do not substitute construction year for an undated change of use.
    if previous and re.fullmatch(r"(?:具体)?(?:哪一?年|什么时候|几时|时间|何时|when|what year|which year|when was)",topic_text):
        if previous in {"door","builder","basement","wings","transport","brick","collection"}:
            return None
        if previous=="purpose" and building.id not in {"zhan","nisshin"}:
            return None
    # A whole-question interpretation can use a floor, role or named event.
    # An explicit new subject always overrides the previous answer.
    spoken=detail_topic(building.id,topic_text,previous) or spoken_topic(building.id,topic_text,previous)
    if spoken:
        return spoken
    if re.search(r"门牌|几号|多少号|street number|house number",topic_text) and building.id in {"bagong","dazhi"}:
        return None
    if building.id == "dazhi":
        topic_text = topic_text.removeprefix("候车厅").removeprefix("的")
    if building.id == "zhan" and topic_text in {"谁","谁是","什么人","who was","who is"}:
        return "collection"
    if re.fullmatch(r"(?:哪一年|哪年|具体时间|什么时候|何时|when|what year|which year|when was)",topic_text):
        if previous in {"start","year","residence","event","restoration","closed","opening","flood","protection"}:
            return previous
        return "year"
    if re.fullmatch(r"(?:哪天|几月几日|具体日期|具体日期是什么|哪一天|which day|what date)", topic_text):
        return previous if previous in {"closed", "event", "opening"} else None
    if EXACT_DATE.search(topic_text):
        if building.id == "baqi" and re.fullmatch(r"(?:会议|开会|会议召开|召开会议|召开)(?:的|是)?(?:具体日期|具体哪天|哪一天|日期|几月几日|哪天)(?:是什么|开|召开|举行)?|(?:具体)?(?:几月几日|哪天|哪一天)(?:开会|召开会议|召开|举行会议)|(?:on )?what (?:exact )?date was meeting held", topic_text):
            return "event"
        if building.id == "dazhi" and re.fullmatch(r"(?:车站)?(?:具体)?(?:几月几日|哪天|哪一天)(?:停用|停运)|(?:停用|停运)的具体日期|(?:on )?what (?:exact )?date did station close",topic_text):
            return "closed"
        return None

    # Only allow place-specific subjects if there is matching evidence.
    if building.id=="baqi" and re.fullmatch(r"(?:有)?几层(?:楼)?|how many (?:floors|storeys)", topic_text):
        return "purpose"
    if building.id=="pinghe" and re.fullmatch(r"(?:厂房的?)?(?:石柱|柱子)上(?:刻着什么|有什么|留下了什么|有啥|是什么标记)|what is on (?:stone )?pillar",topic_text):
        return "flood"
    if building.id=="pinghe" and re.fullmatch(r"(?:工厂|厂里)?(?:原来|以前|最早|当时|最初)?(?:是|主要|都)?(?:打包|包装|出口)(?:的)?(?:什么|哪些|啥)(?:货物|商品|东西)?|what (?:goods|products|materials) did (?:workers|they) pack(?: at| in)?|what was packed",topic_text):
        return "purpose"
    if building.id=="shunfeng" and re.fullmatch(r"(?:和|与)?(?:俄商|茶商|茶叶|茶业)(?:有什么关系|有何联系|的联系)|what is (?:its )?connection to tea",topic_text):
        return "purpose"
    if building.id=="water" and topic_text=="which tea factory did belong to":
        return "purpose"
    if building.id=="water" and re.fullmatch(r"(?:属于|属|属哪家|是哪家|哪家|哪个|哪个厂的|是哪家厂|是哪座|属于哪家|属于哪个)(?:茶厂|工厂)?(?:的水塔)?",topic_text):
        return "purpose"
    if building.id=="nisshin" and re.fullmatch(r"(?:后来|后来又|曾经|以前)?(?:有|开了|入驻了|引入了)(?:什么|哪家)(?:店|餐厅)|what (?:restaurant|business) moved in",topic_text):
        return "purpose"
    if building.id=="orient" and re.fullmatch(r"(?:大楼)?(?:一楼|一层)(?:原来|以前|曾经)?(?:是|有什么|设有|是什么|做什么|有啥)(?:什么)?|what was on (?:ground|first) floor",topic_text):
        return "purpose"
    if building.id=="zhan" and RULES["opening"].fullmatch(topic_text):
        return "purpose"
    if building.id=="dazhi" and re.fullmatch(r"(?:车站|火车站)?(?:什么时候|何时|哪年|哪一年)?(?:投入使用|投用|启用|通车|开通)|when did (?:station )?(?:enter service|start operating|open)",topic_text):
        return "year"
    for topic, pattern in RULES.items():
        if not pattern.fullmatch(topic_text):
            continue
        if topic=="purpose":
            if building.id=="shunfeng":
                return None  # A reuse proposal does not prove an initial use.
            if building.id=="zhan":
                return "residence"
        if topic=="brick" and building.id=="pinghe" and re.search(r"多少|几块|how many",topic_text):
            return None
        if topic=="protection" and building.id not in {"orient","shunfeng","water","yuantai"} and re.search(r"哪一?批|第几批",topic_text):
            return topic if building.id=="bagong" else None
        return topic
    return None

def classify(building, question, previous_id=None):
    query, changes = correct_names(normalize(question))
    answer = _classify(building, query, previous_id)
    if changes and answer.get("reason") != "multiple":
        answer["nameCorrection"] = changes[0]
    return answer

def _classify(building, query, previous_id):
    mentions = {NAMES[m.group()] for m in NAMES_RE.finditer(query)}
    if len(mentions)>1:
        return result(building,reason="multiple")
    if mentions:
        building = BY_ID[next(iter(mentions))]
    if UNSUPPORTED.search(query):
        return result(building)
    if "大巴公" in query or "小巴公" in query or "大小巴公" in query:
        query = query.replace("巴公房子", "")
        if re.fullmatch(r"(?:请问)?(?:大巴公|小巴公|大小巴公|大巴公和小巴公|小巴公和大巴公)(?:各自|分别|各)?(?:是)?(?:在|靠近|靠着|靠|临|临近|挨着|指|位于)(?:哪一?条|哪一?边|哪一?侧|哪)(?:路|街|边|侧|里|儿|一栋|一座)?(?:上|的)?(?:呢|呀|啊)?",query):
            return result(building,[next(f for f in building.facts if f.topic=="wings")])
    else:
        # "巡捕房" may be a former use rather than a fresh building mention.
        def remove_name(m):
            if m.group()=="巡捕房" and (m.start()>0 and re.search(r"当过|当|做过|过|用作|变成|改成|曾是|就是|曾经是|以前是|原来是|还做过",query[:m.start()])):
                return m.group()
            return " "
        query = NAMES_RE.sub(remove_name,query)
    query = re.sub(r"^\s*'s\s*", "", query).strip()
    if building.id=="yuantai" and (MORE_GOODS.search(query) or re.search(
            r"还(?:曾|曾经)?(?:卖|经营|交易)|(?:除此之外|以外|之外|别的|其它|其他|另外).{0,12}(?:生意|买卖|商品|业务|货品|产品)",query)):
        return result(building)
    # A continent of destination is not evidence of a country or port.
    if building.id=="pinghe" and re.search(r"运|发往|发到|发去|送|销往|出口|ship|export|sent",query) and re.search(r"国家|哪国|哪一国|港口|城市|省份|country|countries|city|port\b",query):
        return result(building)
    if building.id=="bagong" and re.search(r"几扇|多少扇|how many doors",query) and not re.search(r"修|拼|合成|做成|用|构件|used|restored|combined",query):
        return result(building)
    if building.id=="water" and re.search(r"(?:汉口|武汉|江汉|江岸)水塔",query):
        return result(building)
    previous = next((f.topic for f in building.facts if f.id==previous_id),None)
    cleaned = trim(query)
    if (not cleaned and mentions) or OVERVIEW.fullmatch(cleaned) or re.fullmatch(r"(?:请)?(?:介绍一下|讲讲|说说|讲解一下|介绍|tell me about this building|tell me about)(?:这栋楼|这里|它|这个地方)?", query):
        return result(building,building.facts)
    if building.id=="bagong" and cleaned in {"big little","little big"}:
        return result(building,[next(f for f in building.facts if f.topic=="wings")])
    # Keep a spoken pause or a conjunction together if all its words describe
    # one supported topic. Otherwise resolve the clauses one by one below.
    together=False
    if re.search(r"[,，、]|和|还有|\band\b",query):
        joined=match_topic(building,query,previous)
        together=any(f.topic==joined for f in building.facts)
    if re.fullmatch(r"(?:纪念馆|陈列馆|博物馆)呢",cleaned.split(",")[0]):
        query=re.sub(r"呢[,，]","",query)
    parts = re.split(r"[,，、;；？?]|(?:以及|并且|还有|和)|\band\b",query)
    parts = [query] if together else [part for part in parts if trim(part)]
    ask_year_or_duration = False
    for i, part in enumerate(parts):
        # Bare “多少年建成” can ask for either a calendar year or a duration.
        # Explicit duration words must never be answered with a calendar year.
        if re.search(r"多少年|几年",part) and re.search(r"建|造|盖|竣工|完工|落成|修好",part):
            if re.search(r"用|历时|花|工期|持续|耗|经过|总共|前后|一共|才|多久|多长|整整", part):
                return result(building)
            if "多少年" in part:
                ask_year_or_duration = True
                parts[i]=part.replace("多少年","哪一年")
            elif "几几年" not in part:
                return result(building)
    if len(parts)>1 and trim(parts[-1]) in {"when","哪年","什么时候"}:
        # Disambiguate the time of a specifically named event.
        kind = match_topic(building,parts[-2],None)
        if kind in {"start","closed","opening","event","residence","restoration"}:
            parts.pop()
    if "大巴公" in query or "小巴公" in query or "大小巴公" in query:
        parts=[query]
    if not 1<=len(parts)<=3:
        return result(building)
    facts = {f.topic:f for f in building.facts}
    topics = [match_topic(building,p,previous if len(parts)==1 else None) for p in parts]
    if len(topics)>1 and re.match(r"^(?:听说|据说|我听说|我看到|资料说|据报道)",query):
        # A preamble can mention another fact. Return just the requested
        # property if the whole utterance independently supports that reading.
        main=slot_lookup(building.id,query,previous)
        if main and main==topics[-1] and all(t in facts for t in topics):
            topics=[main]
    if any(t not in facts for t in topics):
        # A visitor may place the object, property and spoken aside in a
        # different order. Use the full question, never just the matched part.
        alternative = slot_lookup(building.id,query,previous)
        if alternative not in facts:
            return result(building)
        topics=[alternative]
    if building.id == "nisshin" and "purpose" in topics and re.search(r"原来|最初|当年|最早|原本|原先|original|first use|起初|最开始|建成时", query):
        return result(building)
    reply=result(building,[facts[t] for t in dict.fromkeys(topics)])
    if ask_year_or_duration and "year" in topics:
        reply["clarificationId"]="duration"
    if building.id=="water" and "purpose" in topics and re.search(r"作用|用途|做什么用|干什么|干嘛|有什么用|used for|purpose",query):
        reply["clarificationId"]="water_scope"
    if building.id=="orient" and "purpose" in topics and asks_bank_scope(query):
        reply["clarificationId"]="bank_scope"
    if "clarificationId" in reply:
        reply["clarification"]=CLARIFICATIONS[reply["clarificationId"]]
    return reply
