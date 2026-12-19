"""Deterministic, closed vocabulary for spoken questions.

A question must contain a topic anchor and *all* the remaining content must
fit that topic's vocabulary. Word order and question particles are flexible.
A time, place, person or use can only resolve to an actual catalogue entry.
"""
import re
from functools import lru_cache
from catalog import BUILDINGS, TEXT_ANCHORS

# Normalize function words separately. Names, nouns, quantities and requested
# precision stay in the question so that an unknown detail cannot disappear.
CHATTY = re.compile(
    r"^(?:先问问|麻烦问一下|能否说说|想问一下|我想请教|我想了解一下|给我讲讲|请教一下|"
    r"我想问|帮我查查|我还想知道|再问一个|问一下|问下|能否|可否|能说说|可不可以|"
    r"请问下|顺便|听说|据说|我听说|到底|究竟|那再|那|那么|可|也|还|又|再|还有|嗯|对了|"
    r"还有个问题|这边|当时的|这个|这座|该处|此地|关于|的|是)+"
)
EN_CHAT = re.compile(r"^(?:(?:could you say|i would like to know|i'd like to know|can you explain|do you happen to know|could you explain|any idea|can you say|also|so|well|just|and) )+")
WHEN = r"哪一?年|几几年|哪一?个年代|什么年代|何年|什么时候|啥时候|什么时间|什么时期|何时|几时|年份|时间|年代|哪几年|何时|when|(?:what|which) year"
DAY = r"哪一?天|几月几日|哪一?日|具体日期|确切日期|什么日期|哪天|what date|which day|exact date"
PAST = r"刚开始|一开始|原先|以前|起初|最早|原来|原本|过去|之前|早先|最初|当初|当时|当年|那时|早年|从前|曾经|曾|原|before|formerly|previously|originally|initially|once|original|former|historically|in past"
PRESENT = r"现在|目前|如今|现今|现址|现|current|currently|present|now|today"
QUERY = r"什么样|什么路|什么|哪种|哪个|哪类|哪些|哪一家|哪家|哪位|哪条|哪座|哪一?个|啥|有何|怎么|如何|怎样|是什么|有啥|哪|what|which|how"
WHO = r"什么人|哪一?位|谁|哪国人|哪一?个国家|哪一?国|哪个国家|什么国家|who|whom|whose|what country|which country|what nationality"
PARTICLES = (
    r"的|是|了|在|有|曾|来|由|于|都|还|又|又是|就|才|也|到底|究竟|大概|大约|"
    r"具体|主要|分别|当时|为|所|过|被|给|和|跟|与|那|从|个|一座|一栋|一幢|一所|是吗|是不是|是否|"
    r"is|was|did|does|do|were|has|had|been|be|are|there|they|their|its|us|he|his|that|"
    r"in|of|for|to|by|at|on|from|as|about|with|can|could|would|actually|really"
)
USAGE = (
    r"用途|用处|功能|作用|做过|用过|做|干|用作|用来|用|派|作|充当|当作|当|作为|"
    r"拿来|用于|干嘛|干吗|设有|设置|设立|设|开设|开|办|经营|办公|机构|单位|地方|楼房|楼|房子|建筑物|建筑|"
    r"used|use|purpose|serve|served|house|housed|function|kind|type|building|office|occupy|occupied"
)
ADDRESS = r"门牌号码|门牌号|门牌|街道号码|几号|多少号|house number|street number|street address|address|number"
TRADE = r"生意|买卖|经营|贸易|生意人|经商|贩卖|买|卖|专营|做生意|行业|业务|主营|交易|trade|traded|trading|business|sell|sold|deal|dealt"
MERCHANT = r"俄商|老外|俄罗斯商人|俄罗斯|俄国|俄国人|俄罗斯人|外国人|商人|茶商|茶叶商人|老板|他们|兄弟|哪国|商号|商家|来自|经营者|merchants?|traders?|brothers?|russian"
OPEN = r"开馆|开放|开门|建馆|对外|对公众|正式|首次|开始|第一次|开|馆|open|opened|opening|public|first|officially"
MUSEUM = r"故居陈列馆|故居博物馆|纪念馆|博物馆|陈列馆|馆|museum|memorial|exhibition hall"
STATION = r"老火车站|火车站|车站|候车厅|老站|站|railway station|train station|station|waiting hall"
BANK_FLOOR = r"一楼|一层|底层|首层|第一层|地面一层|1楼|1层|ground floor|first floor|ground-floor|1st floor"
PROTECT = r"全国重点文物保护单位|保护单位|重点文物|文物保护|文保单位|文保|文物|国保|省保|市保|保护|heritage|protected|protection|listed|listing|designation|designated"

def simplify(text):
    text = EN_CHAT.sub("", CHATTY.sub("", text.replace("是不是","是否")))
    text = re.sub(r"\b(what|when|where|who|how)'s\b",r"\1 is", text)
    return text.removeprefix("否").replace("干啥","干什么").replace("干嘛","干什么").replace("干吗","干什么").replace("做啥","做什么").replace("哪儿","哪里").replace("啥时候","什么时候").replace("啥","什么")

@lru_cache(maxsize=96)
def vocabulary_for(groups):
    # Prefer complete words, e.g. 哪一级 over 哪, and 什么时候 over 什么.
    words = {word for g in groups for word in re.split(r"\|(?![^()]*\))",g)}
    return re.compile(r"(?:"+"|".join(sorted(words,key=lambda w:(-len(w),w)))+r")(?![a-z])")

def covers(text, *groups):
    """Eagerly consume a small finite vocabulary. No wildcards or fuzzy scores."""
    vocabulary = vocabulary_for(groups+(PARTICLES,))
    pos=0
    while pos<len(text):
        if text[pos].isspace():
            pos+=1
            continue
        match = vocabulary.match(text,pos)
        if match is None or match.end()==pos:
            return False
        pos=match.end()
    return True

def spoken_topic(site, text, previous):
    q = text
    if not q:
        return None
    def has(pattern):
        return re.search(r"(?<![a-z])(?:"+pattern+r")(?![a-z])",q)
    def fits(anchor,*others):
        return has(anchor) and covers(q,anchor,*others)

    # Ellipsis only inherits a *compatible* subject of the active site.
    if previous=="address" and re.fullmatch(PRESENT,q):
        return "address"
    if previous=="address" and site in {"baqi","zhan"} and re.fullmatch(PAST,q):
        return "address"
    if previous=="purpose" and site=="yuantai" and q in {"后来","之后","再后来","later","afterwards"}:
        return "purpose"
    if previous=="purpose" and site=="nisshin" and fits(WHEN,r"入驻|进驻|搬入|搬进去|搬来|开业|move in|moved in"):
        return "purpose"
    if previous=="purpose" and site=="zhan" and fits(DAY,OPEN):
        return "purpose"
    if previous and fits(WHEN,r"发生|那件事|事情|时候|具体|来着|happen|happened"):
        if previous in {"year","start","event","closed","residence","flood","restoration","protection","opening"}:
            return previous
        if previous=="purpose" and site=="zhan":
            return "purpose"
    if previous in {"closed","event","opening"} and fits(DAY,r"日期|开|具体|exactly"):
        return previous

    if fits(ADDRESS,QUERY,PRESENT,r"多少|什么|几|号码|有没有|具体地址|哪条路|哪条街|什么路|什么街|老楼|街道|几号|多少号|登记|详细|具体|街|位于|位置|几|几号楼|registered|address|street|postal|located|situated",
            PAST+r"|旧|老|old" if site in {"baqi","zhan"} else r"(?!)"):
        # Some registers locate a site only by intersecting streets.
        if site in {"bagong","dazhi"} and has(r"门牌|号|number"):
            return None
        return "address"
    if fits(r"坐落|位于|位置|在什么地方|在哪个地方|在哪个位置|在什么位置|在哪里|哪里|哪一?条街道|哪一?条街|哪一?条道路|哪一?条路|哪个位置|街道|地址|地点|where|location|street|road|address",
            PRESENT,QUERY,r"登记|有没有|具体|详细|地理|现在|所处|地处|路口|大街|哪条|路段|街上|街名|哪一条|街|路|附近|座落|位于|地处|什么|上|what|street|road|located|situated|found|find|i|registered"):
        return "address"
    if fits(PROTECT,WHEN,QUERY,PRESENT,STATION if site=="dazhi" else r"(?!)",
            r"开始|受|受到|受到了|获|官方|认定|确定|给|批准|评定|划定|公布|列进|纳为|纳进|列上|算是|算|成|等级|级别|哪一级|何时|多少|哪级|哪批|哪一批|第几批|几级|保护|级|单位|国家|重点|全国|湖北省|省|市|"
            r"名单|名录|列为|列入|公布|成为|纳入|获得|入选|定|获评|评|列|升|晋升|划|属于|get|gain|receive|achieve|become|building|tower|warehouse|station|hall|level|status|cultural|site|provincial|national|municipal|batch|group"):
        if has(r"哪一?批|第几批|batch|group") and site not in {"bagong","shunfeng","water","yuantai","orient"}:
            return None
        return "protection"
    if fits(r"动工|开建|开始建|开始修|开工|始建|破土|begin construction|start construction|construction begin|construction start|construction started|break ground",
            WHEN,r"修建|兴建|建设|建造|建|设|正式|开始|造|造楼|时间|first|officially|work"):
        return "start"
    if fits(WHEN,PAST,r"名录里|名录|文保名录|多少|事|登记|记载|记|写|标注|标|显示|列|大致|建造|修建|兴建|竣工|完工|落成|建成|建起|兴建完成|修好|造好|造起来|盖起来|完工|完建|盖好|盖成|造好|建|修|盖|建好|建筑|"
                       r"construction|completion|dates?|erected|finished|built|constructed|completed|register|recorded|according|original"):
        return "year"

    if site in {"bagong","baqi"}:
        if fits(r"公寓楼|住宅楼|公寓|住宅|apartments?|flats?",PAST,USAGE,QUERY,r"一幢|一栋|西式|住人|住|residential|complex|block|houses?"):
            return "purpose"
        if fits(r"出资人|建造者|建造人|投资人|出资|出钱|投资|建造|修建|建成|盖|修|建|兴建|造|paid|built|funded|financed|commissioned|constructed|builder",WHO,PAST,MERCHANT,r"人|共同|国家|国籍|国家的人|国|人建|这间|公寓|公寓楼|people|work|construction|tea") and has(WHO):
            return "builder" if site=="bagong" else "purpose"
    if site in {"yuantai","bagong"}:
        if fits(TRADE,QUERY,PAST,MERCHANT,r"除了|之外|谁|做|干|从事|主要|靠|谋生|营生|茶叶|茶|商品|货物|货|产品|哪一行|哪一类|什么样|做过|种|类型|从事过|经营过|goods|products|tea|kind|run|part|involved|engaged"):
            return "purpose" if site=="yuantai" else "builder"
        if fits(MERCHANT,WHO,PAST,r"人|国家|国家的人|国籍|哪儿|哪里|国|哪|做|经营|干|什么|职业|country|come|came|nationality|origin"):
            return "purpose" if site=="yuantai" else "builder"
    if site=="bagong":
        if fits(r"街道|街|路|道路|streets|roads",QUERY,r"哪几条|哪三条|几条|三条|围着|围绕|围|交汇|围合|交会|围成|夹|环绕|路口|包围|周边|之间|地带|surround|form|enclose|three|meet|around|which"):
            return "address"
        if fits(r"木门|门扇|扇门|旧门|doors?",QUERY,r"大厅|大堂|厅|内|里|扇|那|这|几|多少|用了|用|材料|修复|修缮|拼成|制造|拼|出来|起|拼接|拼装|取自|旧|多少扇|几扇|旧木|木|many|old|used|make|lobby|wooden|combined|single|restore|restored"):
            return "door"
        if fits(r"砖|红砖|砖块|外墙|墙面|墙体|walls?|bricks",QUERY,r"材料|材质|上|做成|砌成|砌|由|颜色|这面墙|外墙|墙|墙面|清水墙|多少|总共|一共|用|约|块|数量|清水|红色|估计|大致|用了|many|red|used|walls?|total|exposed"):
            return "brick"
        if fits(r"形状|外形|形态|形|风格|轮廓|造型|建筑特色|外观|三角形|样子|结构|shape|style|triangular",QUERY,r"外形|外观|看上去|楼体|建筑物|楼身|主体|大楼|整体|整栋|房屋|平面|俯瞰|外部|外立面|大致|什么样子|平面图|看|个|几何|特殊|特别|特色|特点|像|看起来|呈|房屋|建筑|样|属于|样子|长|looks?|like|architectural|design"):
            return "style"
    if site=="yuantai":
        if fits(r"用途|别的|其他|其它|除此之外|用途|另外|后来",QUERY,USAGE,PAST,r"用处|后来|以前|其它|别|什么|别的|还|用途|其他|经历|充当|曾经"):
            return "purpose"
        if fits(r"地下室|地下空间|地下一层|地下层|地下|地底下|地下部分|地窖|地下金库|金库|basement|cellar|vault|underground",QUERY,PAST,USAGE,
                r"可以|还曾|后来|里|内|藏|放|存放|保管|储存|之前|防潮|排水|防潮泄水层|金库|财富|财物|用途|用来干|拿来干|vault|storage|space|keep|kept|store|stored|below|level"):
            return "basement"
        if fits(r"巡捕房|警察局|警署|police station",PAST,USAGE,r"后来|变成|改成|当过|later|became|become|briefly"):
            return "purpose"
    if site=="water":
        if fits(WHO,PAST,r"水塔|茶厂|厂|归属|归|属于|旗下|隶属|所属|所有|所有者|owner|owns?|owned|water|tower"):
            return "purpose"
        if fits(r"茶厂|工厂|厂|厂家|factory|plant|company",QUERY,WHO,PAST,r"归|所属|相关|有关|归属|开|人|商人|属于|属|隶属|哪一家|所|水塔|拥有|使用|设施|建造|座|一|家|tower|water|owned|belong|belonged|tea|owner"):
            return "purpose"
    if site=="shunfeng":
        if fits(r"同属|同列|一起|并列|归类|同一组",WHO,QUERY,r"列出|哪个|哪一栋|哪一座|哪一幢|提到|哪些|资料里|房子|哪些楼|楼|栋|建筑|群|另|其他|哪座|哪栋|一个|一组|一起|哪幢|归入|共同"):
            return "purpose"
        if fits(r"俄商|老外|俄罗斯商人|俄罗斯|俄国|俄国人|俄国茶商|俄商茶业|茶商|茶叶|茶叶贸易|茶业|tea|russian|商人|有关",QUERY,WHO,PAST,r"建筑|人|哪国|ties|关联|联系|关系|渊源|历史|建筑群|有关|什么样|联系|有无|merchants?|traders?|connection|connected|relationship|trade|related|link"):
            return "purpose"
    if site in {"zhan","baqi"}:
        if fits(r"开放|开馆|开门|开(?:的)?馆|建馆|open|opened|opening",MUSEUM,OPEN,WHEN,DAY,r"时间|日期|第一次|首次|day|doors"):
            return "purpose" if site=="zhan" else "opening"
    if site=="zhan":
        if fits(r"纪念|纪念馆|缅怀|纪念对象|献给|dedicated|honou?rs?|commemorates?|commemorated|memory",WHO,MUSEUM,r"为了|而建|所建|建成|建|设立|故居|主人|主角|人|人物|工程师|哪位|person|engineer|built|memory|honou?red"):
            return "purpose"
        if fits(r"铁路|铁路线|railway|railroad",QUERY,PAST,r"他|住|居住|时|生活|时候|武汉|汉口|主持|负责|修建|修筑|建设|建|哪一条|哪条|一条|哪|在建|修|条|工程|期间|这里|work|worked|build|built|direct|directed|line"):
            return "residence"
        if fits(r"居住|住在|住过|住|生活|lived|live|reside|stay",WHEN,WHO,PAST,r"他|汉口|工作|修建|武汉|时|主要|做什么|哪段时间|到|哪一段时间|多少年|多久|多长|几年|期间|从哪年到哪年|一直|先生|这里|how long|which years|what years|years"):
            return "residence"
        if fits(r"陈列|展品|展览|生平|一生|展出|展陈|展现|展示|介绍|life|exhibits|exhibited|display|displayed",MUSEUM,QUERY,r"方式|形式|内容|通过|馆内|里|内|他|哪些|事迹|先生|presented|depicted|show|shown|tell|story|museum|work"):
            return "collection"
    if site=="baqi":
        if fits(r"发生|大事|事件|happened|event",PAST,QUERY,r"历史|重要|重大|这里|历史事件|important"):
            return "event"
        if fits(r"会议|会|召开|举行|开会|meeting|conference",WHEN,DAY,WHO,r"举行|召开|开|日期|组织|开过|发生|举行过|举办|紧急|具体|名称|什么|哪次|开了|held|hold|convene|convened|took place|take place|happen|happened|date|exactly|what"):
            return "event"
        if fits(r"名字|名称|原名|曾用名|名叫|叫什么|叫|旧名|取名|called|name|known",QUERY,PAST,r"前身|楼房|楼|公寓|本来|以前|西式|原本|什么楼|大楼|公寓楼|建筑|original|apartment|building"):
            return "purpose"
        if fits(r"楼|楼房|楼宇|建筑|层|幢|房子|building|storeys|floors",QUERY,PAST,USAGE,r"几层|几|多少|小楼|式样|西式|风格|建筑风格|三层|原来|一幢|高|层|many|type|kind|western|style"):
            return "purpose"
    if site=="pinghe":
        if fits(r"洋行|哪一?国|哪个国家|哪一?家|country|firm|company",PAST,WHO,QUERY,r"所有|属于|属|人|国家|公司|打包基地|商人|工厂|贸易|基地|哪个|哪家|owned|owner|who|belong|trading|house"):
            return "purpose"
        if fits(r"水位线|水位|洪水|洪灾|水印|水痕|洪峰|大水|水灾|flood|flooding|watermark|high[- ]water",WHEN,QUERY,r"有关|相关|最高|大|当年|石柱|柱子|上|厂里|厂房|标记|记号|印记|痕迹|标|刻|留|留着|记录|标志|留下|线|场|哪次|哪场|哪一场|显示|反映|见证|对应|哪回|刻着|一场|left|line|level|mark|marks?|water|stone|pillar|high|caused|year|record|recorded|show"):
            return "flood"
        if fits(r"运输|货物|货品|货|东西|商品|产品|打包|包装|运往|运到|运去|出口|装运|发往|打包厂|装|运|棉花|药材|goods|shipped|ship|sent|exported|packed|cargo|pack|cotton",QUERY,PAST,r"哪里|地方|哪些|欧洲|通过|长江|水路|经|往|哪去|从|哪儿|送|目的地|卖|工厂|原料|什么样|哪些|去|厂里|这家|基地|主要|压缩|一带|where|europe|workers|materials|products|factory|yangtze|via|export|river"):
            return "purpose"
        if fits(r"砖|砖头|砖块|红砖|青砖|bricks?",QUERY,r"最|变化|差异|变|样|上|底层|一层|下层|顶层|上层|外墙|墙|从|到|上面|下面|用|砌|颜色|材质|各|不同|分别|区别|有什么|颜色|种|底部|顶部|top|bottom|walls?|base|colour|color|colours|colors|used"):
            return "brick"
        if fits(r"变成|改成|改造|修复|修缮|翻新|文创园|产业园|修护|renovation|renovated|converted|restoration|restored|become",WHEN,QUERY,r"后来|保护性|改为|启动|开始|用作|成|时间|正式|园区|园|文创|什么地方|如今|现在|项目|启动|工程|进行|begin|start|began|started|into|later|since"):
            return "restoration"
    if site=="dazhi":
        if fits(r"启用|开通|投用|投入|使用|通车|营运|运营|运行|投运|开放|接客|开站|服务|载客|open|opened|operating|operate|operation|service",WHEN,STATION,r"开始|启用|正式|首次|对外|投入|使用|时间|接待旅客|投用|通车|开通|运营|运行|营运|enter|entered|go|went|into|first|begin|began|officially|start|started|public"):
            return "year"
        if fits(r"停运|停用|关闭|退役|停止|停办|歇业|停|关停|close|closed|cease|stop|ceased|stopped",WHEN,DAY,STATION,r"后来|最终|使用|运行|正式|服务|运营|营运|时间|日期|最终|彻底|service|operation|operating|officially|its doors"):
            return "closed"
        if fits(r"码头|水陆联运|车站路|水路|wharves|wharf|river|port|docks",QUERY,STATION,PAST,r"通过|连到|相连|连通|连接|延伸|直达|经|依靠|到|靠|怎么|怎样|哪条|道路|路|街|长江|水运|通往|相接|达到|路线|联系|关系|实现|相关|水陆|通向|经过|路段|哪一条|运输|沿|交通|road|street|connect|connected|linked|link|yangtze|station|rail|transport|reach|via|served"):
            return "transport"
    if site=="nisshin":
        if fits(r"餐厅|饭店|店|餐馆|餐饮|入驻|进驻|苏眉|食客|用餐|听到|看什么景|restaurant|diners|sumei",QUERY,r"入住|景|里面|几月|后来|搬进|搬去|搬来|入驻|进驻|开|开设|引入|品牌|家|名字|叫|开过|看见|看到|听到|可以|能|吃饭|江景|小提琴|听|看|享受|特色|入驻时间|何时|什么时候|哪个月|哪年|搬入|opened|moved|move|see|hear|enjoy|view|later|when|music|dine"):
            return "purpose"
    if site=="orient":
        if fits(BANK_FLOOR,PAST,USAGE,QUERY,r"谁|老照片|照片里|大楼|银行|机构|哪家|哪一层|设立|设|进驻|办事处|哪一个|办公室|场所|部门|什么样|单位|用途|万国储蓄会|汉口|used|original|business|office|occupant|located|there|institution|organization|organisation|bank|floor|branch|which"):
            return "purpose"
        if fits(r"银行|分行|支行|法商|国别|哪国|bank|branch|french",WHO,PAST,r"国家|哪|国|来自|开办|国人|商人|人|国别|country|from|nationality|belong"):
            return "purpose"
        if fits(r"省保|省级文物保护单位|编号|序号|第几号|哪一批|第几批|entry|batch",QUERY,r"里|名单|公布|文保|表|多少|几号|第几号|第几项|编号|序号|列|属于|第几批|批次|何|number|list|group|provincial"):
            return "protection"
    if site in {"bagong","baqi","yuantai","pinghe","orient"} and fits(USAGE,PAST,QUERY,r"本来|地方|主要|用场|用来|早期|initial|original|used to|back then|once") and has(QUERY+r"|用途|作用|用处|功能|purpose|use"):
        return "purpose"
    return None

# Retrieve distinctive nouns from the approved catalogue, including the short
# source locators. A match is a candidate only. Its question must still pass the
# corresponding topic's complete vocabulary check before we return a fact.

# Marker found in local evidence -> interchangeable visitor expressions.
CONCEPTS = {
    "大巴公": r"大小巴公|大巴公|小巴公|大、小巴公|连体公寓|两座公寓|两幢公寓|两栋公寓|两栋楼|两座楼|两边|两部分|公寓之间|两座连体公寓|wings?|blocks?|little bagong|big bagong",
    "木门": r"旧木门|木门|门扇|旧门|扇门|厅门|doors?",
    "建筑群": r"建筑群|建筑组团|建筑群落|建筑组|商人|同属|哪一组|哪一类建筑|古建筑群|历史建筑|group|cluster|complex",
    "石柱": r"柱子|柱上|石柱|石头柱子|pillar|column",
    "洪水": r"洪水印|水位印记|洪水|水灾|洪灾|水患|大水|汛情|水痕|水印|水位线|水位|flood|flooding|watermark|high[- ]water",
    "茶叶生意": r"茶叶买卖|茶生意|卖茶|茶叶|茶商|做茶|茶业|茶|经商|生意|贸易|买卖|trade|trading|tea",
    "巡捕房": r"巡捕房|警署|警察局|警局|police station",
    "金库": r"地下室|地下空间|地下层|地下那层|金库|防潮|泄水|排水|库房|地库|vault|basement|cellar|drainage",
    "旧门牌|原门牌": r"旧址|街名|街道|门牌号码|门牌号|门牌|街几号|地址|街址|街号|地址|几号|多少号|address|street|number",
    "法商": r"法商|法国|哪国|哪个国家|哪一个国家|什么国家|什么国别|国家|哪国人|country|nationality|french",
    "货物": r"货物|货品|物资|货|商品|产品|货品|goods|cargo|products",
    "码头": r"码头|水路|水运|水陆|江运|联运|港口|wharves|wharf|river|docks",
    "小提琴": r"音乐|小提琴|乐器|琴声|演奏|江景|景色|风景|violin|view|music|instrument",
    "汉粤川铁路": r"工程|铁路|修路|项目|工程项目|建设项目|project|railway|railroad",
    "茶厂": r"茶厂|厂家|厂子|工厂|茶叶厂|厂|factory",
}
# Bound candidates to phrases actually present in the selected building's facts.
def _term_index():
    index={}
    for site in BUILDINGS:
        entries=[]
        for fact in site.facts:
            corpus=fact.zh+" "+TEXT_ANCHORS.get(fact.id,"")
            triggers=[alias for word,alias in CONCEPTS.items() if re.search(word,corpus)]
            # A known street may distinguish a wing; a numbered old address
            # is only usable for the building whose text actually gives it.
            streets=re.findall(r"[\u4e00-\u9fff]{2,4}(?:街|路)(?=\d|的|一侧|[、，。])",corpus)
            if fact.topic=="wings":
                streets=[s.removeprefix("靠") for s in streets]
                triggers.extend(streets)
            if triggers:
                entries.append((fact.topic,"|".join(triggers)))
        index[site.id]=entries
    return index

DETAIL_INDEX=_term_index()
REGION_QUESTION = r"法国|哪一?国|哪一?个国家|什么国家|什么国别|what country|which country|which country\x27s|what country\x27s|nationality"
BUSINESS_PERSON = r"商人|商家|商户|商号|商办|商办的|外商|merchants?|traders?"
BANK_PERSON = re.compile(r"创始人|创办人|发起人|某个|个人|哪位|哪一位|名字|姓名|谁|哪个人|什么人|老板|行长|经理|法人|国籍|创立者|创办者|founder|who\b|person\b")
MORE_GOODS = re.compile(
    r"(?:除了?|还|另外|别的|其他|其它).{0,25}(?:商品|货物|货品|产品|还卖|贩卖|还买|另外做|还有什么生意|什么买卖|什么业务|什么贸易)|"
    r"(?:what other|what else).{0,22}(?:goods|products|traded|trade|sell|sold|business)"
)

def asks_bank_scope(q):
    return bool(re.search(REGION_QUESTION,q) and re.search(
        BUSINESS_PERSON+r"|国人|国家的人|开设|创办|创立|设立|开办|办的|人的|founded|established",q))

def detail_topic(site, q, previous):
    if not q:
        return None
    # Accept a single spoken clause with a pause, with no deletion of unknown
    # nouns. Distinct questions still go through the normal multi-topic path.
    q=re.sub(r"[,，、]", " " if q.isascii() else "",q).strip()
    matches=set()
    for topic,aliases in DETAIL_INDEX[site]:
        cue=re.search(r"(?<![a-z])(?:"+aliases+r")(?![a-z])",q)
        if not cue:
            # A follow-up may omit the distinctive noun. Permit only an
            # explicit property of that same single, supported subject.
            implicit = {
                "door":r"几扇|多少扇|拼成|拼接|拼装|how many doors",
                "wings":r"哪边|哪侧|相通|走通|隔开|连通|which side",
                "flood":r"水位|印记|刻痕|记号|标记|water level|mark",
                "basement":r"存放|防潮|防水|排水|vault",
                "address":r"街名|原来叫什么街|旧地址|street name",
            }.get(topic)
            if topic!=previous or not implicit or not re.search(implicit,q):
                continue
        def accepts(*words):
            return covers(q,aliases,*words)
        if topic=="wings":
            valid=accepts(QUERY,PAST,
                r"靠近|靠着|靠|临近|临|毗邻|临街|面向|朝向|朝|沿|挨着|紧邻|边上|边|那边|这边|那栋|哪个|哪一栋|哪栋|哪个楼|哪座|哪边|哪一边|哪一侧|哪侧|哪条|哪一个|"
                r"路|街|哪里|哪儿|方|什么位置|哪条街|哪条路|分别|各自|各|分|划分|区分|分辨|区别|不同|方位|位置|相对|位置上|指|叫|名字|一边|一侧|侧|栋|靠哪|哪个部分|坐落|位于|靠路|"
                r"修缮前|修缮后|打通前|有没有|之间|中间|走通|相通|相连|打通|连通|能|可以|不能|隔开|隔断|隔着|原本|互通|以前|互相|后来|修缮时|通道|"
                r"which|side|where|near|faces|facing|road|street|separate|connected|joined|lanling|lihuangpi|little|big|and|closer|next")
        elif topic=="door":
            valid=accepts(QUERY,PAST,
                r"走进|走到|看到|看见|门|那扇|那一扇|一扇|进门|进|大厅|大堂|门厅|厅里|厅|里面|里|内|那一扇|这一扇|一扇|这|扇|几扇|多少扇|几|多少|"
                r"修缮时|修缮|修复|拼接|拼装|拼成|拼出|拼|合成|组合|起来|制成|做成|做|弄|凑成|过来|来的|做法|工人|师傅|旧|木|取下|用|利用|取|旧材料|"
                r"构件|部件|材料|原料|来历|由来|来源|来头|故事|特别|特别之处|特殊|背后|"
                r"lobby|wooden|story|behind|old|restore|restored|made|make|many|used|come|where|parts|combined|assembled")
        elif topic=="address":
            # This lookup is intentionally restricted to entries with *both*
            # old and current numbers, irrespective of the current site.
            valid=accepts(PAST,PRESENT,QUERY,
                r"使用|写|用|叫|老|早先|旧|前|各|哪里|更改|改|之前|登记|街|路|号|几号|多少|几|地名|旧称|原先|改名|什么路|哪条街|哪条路|"
                r"old|before|former|present|go by|used|use|have|residence|site|called|change|original|registered|what|which|name",
                r"原俄租界|俄租界|鄂哈街|洞庭街" if site=="zhan" else r"三教街|鄱阳街")
        elif topic=="flood":
            valid=accepts(QUERY,WHEN,PAST,
                r"里面|里|内|发生|当时|厂房|厂里|根|哪一次|哪次|哪场|哪一场|哪回|最高|大|上|处|留下来|留下|留存|留有|留着|留|保存|保留|记录|记载|标记|标|显示|"
                r"刻|印记|记号|印|痕迹|什么地方|哪里|哪儿|当时|反映|线|那年|指|有关|对应|哪场|场|次|见证|水位|哪根|着|所留|年份|"
                r"mark|marks|shown|left|level|line|where|stone|year|that|record|recorded|visible|highest|water|seen")
        elif topic=="basement":
            valid=accepts(PAST,USAGE,QUERY,r"做|用|存放|存|保存|放|除了|还|也|拿来|曾经|有|藏|作|起|东西|价值|贵重物品|财物|里面|里|用来|防|排|有什么|功能|作用|keep|used|stored|storage|underground|keep|else")
        elif topic=="transport":
            valid=accepts(QUERY,PAST,
                r"铁路|长江|联运|方便|通过|实现|之间|连接|连到|通往|通向|靠|依靠|哪条|什么路|相连|通道|哪一条|哪条路|路|道路|交通|码头|车站|路上|经|沿|"
                r"links?|linked|reach|rail|train|wharves|dock|street|road|yangtze|station|connect|connected")
        elif topic=="residence":
            valid=accepts(QUERY,PAST,r"他|主持|生活|当时|哪条|居住|主导|负责|武汉|住|期间|时候|修建|忙|修|什么|建设|哪项|哪一项|主持建设|承担|工作|working|work|during|direct|lead|living|stay|construction")
        elif topic=="purpose" and site=="orient":
            valid=not BANK_PERSON.search(q) and accepts(
                REGION_QUESTION,BUSINESS_PERSON,PAST,r"老照片|资料|中|里|称作|称|照片|老相片|记载|写|注明|说明|描述|开设|创办|设立|创立|开创|开办|开|办|经营|银行|分行|支行|外资|背景|商办|来自|属|归属|国别|人|银行业|"
                r"bank|branch|described|as|affiliated|opened|founded|established|operated|which|what|based|associated|photo|caption")
        elif topic=="purpose" and site=="shunfeng":
            valid=accepts(QUERY,PAST,WHO,r"包含|包括|归入|归到|归属|归|划入|划归|列进|列入|属于|属|同属|同列|同组|一组|归类|纳入|哪个|哪一组|什么|哪一类|哪类|"
                r"哪座|哪些|哪栋|哪些楼|一个|建筑|老建筑|历史|房子|楼房|茶商|俄商|一类|一部分|方案|提到|材料里|资料里|使用|设想|认为|关联|商人|"
                r"buildings?|other|that|same|part|belong|belongs|tea|merchants|traders|russian|associated|warehouse|included|listed|proposal|historic")
        elif topic=="purpose" and site=="yuantai":
            valid=not MORE_GOODS.search(q) and accepts(
                QUERY,PAST,USAGE,TRADE,r"除了|除|以外|外|之外|以后|后来|其他|别|别的|另外|其它|再|扮演|角色|用途|一度|短暂|改成|改作|变成|什么地方|改|当过|还有|"
                r"besides|apart|else|other|later|used|building|purpose|serve|served|after|another|converted|into")
        elif topic=="purpose" and site=="pinghe":
            valid=accepts(QUERY,PAST,r"最后|这些|那些|打包后|出货|货物|走|送到|送去|运到|运输|运往|运|去|运出|运走|运去|装运|哪里|地方|最终|经|出口|销往|沿着|通过|长江|水路|路线|大宗|这些东西|"
                          r"these|where|shipped|sent|exported|go|packed|going|transported")
        elif topic=="purpose" and site=="nisshin":
            valid=accepts(QUERY,PAST,r"里|里面|用餐|吃饭|吃东西|饭时|食客|听见|听到|听|看到|看见|看|欣赏|能|可以|能够|景观|现场|弹奏|拉|演奏|餐厅|餐馆|边|"
                          r"guests|diners|visitors|see|enjoy|hear|restaurant|dinner|play|played")
        elif topic=="purpose" and site=="water":
            valid=accepts(WHO,QUERY,PAST,r"用|使用|供|经营|归|归属|隶属于|隶属|属于|属|商人|哪一国|人|办|经营者|附属|旗下|所有|owned|operated|belong|run|serve|water|tower|which|tea|company")
        else:
            valid=False
        if valid:
            matches.add(topic)
    return next(iter(matches)) if len(matches)==1 else None
