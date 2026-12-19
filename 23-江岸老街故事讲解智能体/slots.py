"""Local evidence schema for longer Chinese visitor questions.

Extract object/attribute tokens without assuming their order. Never fill a
missing value, infer a duration, or match on overlap alone. An alternative
reading is accepted only if a single fact can cover the entire question.
"""
import re
from functools import lru_cache
from catalog import BUILDINGS

# Literal words for semantic attributes. Numeric precision, ordinal positions,
# people, industries and events never enter the list of discourse markers.
TERMS = {
    "year":"年份 年份里 哪年 哪一年 何年 哪个年份 什么年份 什么年代 年代 年头 几几年 何时 什么时候 什么时间 什么时期 时间 何时 时候 日期年份 哪一年度 哪个年代 哪段时期 哪个时期",
    "interval":"哪两个年份 两个年份 两个年代 哪两年 哪两段 哪几年 上下限 年代范围 年份范围 哪一段时间 哪段时间 哪两个年头 哪一段时期 起止年份",
    "month":"年月 哪个月 几月份 哪年几月 哪一年几月 哪一月 哪月 几月 月份 哪年哪个月 哪一年哪个月",
    "day":"哪个日期 哪个日子 哪一天 哪一日 什么日子 什么日期 日期 哪天 几月几日 几月几号 具体日子 几日 日子 开会日期 那天 何日 哪日 年月日 具体日期 哪年哪月哪日 几号那天 哪年哪月哪天",
    "made":"建好 建起来 落成 竣工 盖成 修完 修建 修成 兴建 建设 造好 建成 建造 建立 盖好 盖起来 修起来 建起 建完 建的 建 盖 完工 盖完 建造完成 建成时 建造时",
    "start":"动工 动土 破土 开工 开始建设 开始修建 开始建造 开始盖 开建 始建 开始建 破土动工 启建 开始 启动",
    "protect":"省级保护 省级保护单位 保护单位 保护身份 文保身份 文保 保护级别 文物保护单位 文物保护 文物 保护 受保护 受省级保护 省保 国保 市保 文保单位 文化遗产",
    "rank":"级别 等级 哪级 哪一级 什么级 哪个级别 哪种级别 几级 国家级 全国重点 全国 市级 省级 省里 湖北省 省 市 全国重点文物保护单位 级",
    "batch":"批次 哪一批 哪批 第几批 第九批 第八批 名单 排在 排 列在 第几项 第几号 编号 序号 顺序 位次",
    "upgrade":"晋升 升格 升到 升为 升 成为省保前 升上去 提升",
    "address":"地址 坐落 地点 位置 方位 地理位置 落在 坐标位置 坐落于 位于 地处 登记地址 住址 所在地 街址 在哪儿 在哪里 在什么地方 哪个地方 哪个位置 哪条街道 哪条街 哪条路 什么路 什么街 街道 大街 街上 街 路上 道路 哪一条街 哪一条路 路",
    "number":"门牌 门牌号 门牌号码 街号 号码 号数 几号 多少号 街道号码 楼号 哪个号",
    "address_span":"哪几个号 哪些号 哪几个门牌 哪几个门牌号 哪两个门牌 哪两个号 起止门牌号 门牌范围 地址范围",
    "old_address":"老地址 旧地址 原地址 老门牌 旧门牌 原门牌 改门牌前 换门牌前 原门牌号 新旧 过去用 以前用 原先用 俄租界 鄂哈街 三教街",
    "triangle":"围合 围出 围成 包围 围绕 围 三条路 三条街 三条道路 哪几条路 哪几条街 哪几条 哪三条 哪几条道路 哪三条路 哪三条街 三角地带 三角地块 交汇 相交 交会 交界 围起来 夹在 夹着 环抱",
    "corner":"交叉口 路口 交会处 十字路口 街口 拐角 交界处",
    "shape":"造型 形态 形状 外形 轮廓 外观 什么形 平面形状 看上去 看起来 呈现 外轮廓 几何形状 形 三角形",
    "style":"风格 建筑风格 样式 式样 建筑特色 风貌 砖木结构 建筑结构 结构 立面 西式 西式风格 特点 特色 特征",
    "floors":"总层数 层数 层高几层 有几层 几层 几层楼 几层高 多少层 多少层楼 多少层高 几层的楼 一共几层 多少层的楼 多少层的建筑 总共几层 楼有几层",
    "ground":"一楼 一层 底楼 底层 最底层 首层 第一层 地面层 最下面这一层 最下面一层 最底下 最下层 下层 楼下",
    "top":"顶楼 顶层 最高层 最上层 最高一层 最上面 最上方 上面 顶上 楼顶层 上层",
    "colour":"颜色 色彩 砖色 分布 什么色 啥色 哪种颜色 哪些颜色 变化 区别 不同 差别 过渡",
    "brick":"砖 红砖 清水红砖 砖头 清水墙 墙砖 砖块 砖墙 砌墙 砖材 外墙 墙体 青砖 墙面 墙 砌 砌成 砖石",
    "count_brick":"几块 多少块 砖数 块数 几万块 多少万块 有多少砖 数量",
    "door":"门 木门 旧门 门扇 旧木门 大厅木门 木头门 大堂 大厅 门厅 一扇 扇 门框",
    "combine":"拼 拼成 拼起来 拼出 拼装 拼接 合成 组装 零件 构件 旧材料 部件 材料 修门 取下 拼凑 修复木门 重新拼 接起来 做成 修好",
    "door_count":"几扇 多少扇 几扇门 多少扇门 几扇旧门 几扇木门",
    "wings":"大巴公 小巴公 大小巴公 大和小巴公 大、小巴公 两部分 两座公寓 两栋公寓 两座连体公寓 连体公寓 两边 大巴公房子 小巴公房子",
    "orientation":"一侧 哪侧 哪一侧 靠哪边 这侧 那侧 这边 那边 哪边 靠近 面向 朝向 靠着 靠 连接 互通 连通 隔断 隔开 打通 通道 相连 分开 相通 一边",
    "builder":"建造者 盖楼 修房子 谁建 出钱 出资 投资 出资人 建造人 投资人 修建者 建楼",
    "merchant":"兄弟 商人 俄商 俄国人 俄罗斯人 茶商 俄罗斯商人 巴诺夫兄弟 巴诺夫 经营者 茶叶商人 俄国商人 茶叶商 外商",
    "country":"哪国 哪国人 国家 哪一个国家 哪个国家 什么国家的人 哪个国家的人 哪国的商人 法国商人 法国 国别 俄国 俄罗斯 英国 英国人 法商",
    "business":"买卖 卖茶 茶叶生意 茶叶买卖 做生意 商品 经营 生意 茶叶 贸易 经商 行当 哪一行 什么行业 茶叶贸易 茶叶生意 生意人 茶 经营茶叶 营生 卖完茶",
    "use":"用途 功用 作用 功能 用处 用场 做什么 干什么 干嘛 干啥 做啥 干啥用 用来干嘛 用来做什么 派什么用场 管什么用 用作 充当 使用 做过 改作 改成 当过 作为 改做 用来",
    "flat":"公寓 公寓楼 住宅 住宅楼 住人 供人居住 给人住 出租公寓 住的地方",
    "police":"巡捕房 警局 警署 警察局",
    "basement":"地下室 地下空间 地底下 地下楼层 地下层 地下那层 地下部分 地窖 地库 地下 金库 防潮 排水 泄水 防潮排水 防潮泄水层 财物 贵重物品 存放 储存",
    "association":"建筑群 保护利用 利用设想 建筑组 组 归入 同属 归到 归在 归类 划入 属于哪一类建筑 放在一起 一组 同一组 一起列出 同组 俄商茶业建筑群",
    "sector":"行业遗存 留下的建筑 产业 工业 行业 产业有关 产业相关 制茶业 行业有关 茶业 茶叶产业 茶产业 产业关系 行业相关 产业联系 工业部门",
    "factory":"茶厂 工厂 厂家 厂子 制茶厂 新泰茶厂 经营的厂 附属设施 设施 哪家厂",
    "railway":"铁路 修路 铁路线 铁路项目 铁路工程 工程项目 工程 项目 铁路建设 汉粤川铁路 修铁路 修筑 修建铁路 主持 负责 主持修建 主持建设 主持修筑 建设工作",
    "residence":"住 居住 住过 住下 住在 住所 生活 住了 住这里 居住期间 期间 住多久 多长时间 哪段日子 这段日子 住的日子",
    "person":"詹天佑先生 他 先生 铁路工程师 工程师 他的 这位工程师 这位 这位铁路工程师 这位先生",
    "museum":"博物馆 陈列馆 纪念馆 馆内 馆里 这个馆 展馆 展厅 馆方 馆",
    "honour":"纪念 纪念谁 纪念对象 缅怀 而建",
    "open":"对外开放 正式开放 开馆 开放 开门迎客 开门迎宾 对公众开放 向公众开放 开门 对外正式开放 开馆开放 首次开放 正式开馆",
    "exhibit":"展陈 采取 采用 展览 展示 讲述 呈现 展现 介绍 讲 解说 生平 一生 事迹 故事 资料 陈列 展品 实物 场景复原 图片 图表 复原 方式 形式 展示方式 展陈方式 手段 讲解 一生经历",
    "event":"会议 开会 举行 举行会议 召开 开的会 紧急会议 大会 这场会 那场会 开了会 这次会议 这场会议 那场会议 那次会议 这次会 事件 发生 开 召集",
    "old_name":"老名字 名称 名字 名字叫 原名 曾用名 旧名 原先叫 叫 叫什么 旧称 叫什么名字 称为 名叫 取名 前身",
    "goods":"货 货物 货品 商品 产品 物资 东西 棉花 药材 大宗货物 货品 打包 包装 打包好 打包后 打包基地 压缩 压紧 打好包 包好 装运",
    "shipping":"运到 运去 运往 运输 运出 转运 送往 发往 发到 送去 送到 销往 出口 哪一洲 哪个洲 哪一大洲 哪个大洲 去向 目的地 远销 经由 货运 送出 运向 通过 海外 欧洲 运 经长江",
    "waterway":"长江 江边 长江边 码头 水运 江运 水路 水陆联运 联运 江边码头 长江码头 长江航道 航道 水上 长江沿岸 江岸码头 江畔码头",
    "flood":"洪水 洪灾 水灾 最高水位 最高水位线 水位线 水位 洪水印 大水 洪峰 水痕 洪水水位线",
    "pillar":"石柱 柱子 印子 痕迹 记号 印记 标识 标记 刻痕 线 刻 留 留下 留着 留存 保存 保留 见证",
    "renovate":"修缮 翻修 修复 保护性修缮 保护性修缮工程 保护修缮 文物保护性修缮 改造 翻新 维修",
    "park":"文创园 创意园 园区 产业园 变成 创意产业园 转为",
    "service":"投入使用 投用 启用 通车 运营 营运 使用 启动运营 开始使用 投入运营 投入营运 运行 开通 营运 提供服务 载客",
    "closed":"停运 停用 关闭 停止服务 停止运营 停止使用 停止营运 停止运行 停办 关停 退役 关掉 关站 停止客运",
    "road_link":"连接 相连 连通 通往 沟通 接上 联通 直达 车站路 火车 旅客 乘客 铁路交通 走 延伸 联结 接通 交通 通达 到达",
    "eatery":"餐厅 苏眉餐厅 店 饭店 餐馆 苏眉 餐饮店 店铺 哪家店 那家店 餐厅名字",
    "move":"入驻 进驻 迁入 搬进 搬来 入住 搬入 入驻时间 进驻时间 搬到",
    "experience":"用餐 吃饭 就餐 食客 乐器 小提琴 听到 听见 听 欣赏 江景 看到 看见 景色 风景 音乐",
    "office":"办公 办公室 办事处 单位 哪个单位 机构 部门 储蓄会 万国储蓄会 万国储蓄会汉口办事处 设有 设置 设立 开设 设 办公地点 办公的地方",
    "photo":"老照片 照片 照片上 图片说明 照片说明 老照片里 老相片 图注 历史照片 说明 所示",
    "register":"记载 记录 记录在册 有记录 有记载 史料记载 资料记载 文献记载 书面记载 记载中 记录中 文保名录 名录 区文保名录 文物名录 保护名录 文物保护名录 文保单位名录 保护单位名录 文物保护单位名册 登记册 标注 标作 标明 登记表 档案 登记 名单里 记 载明 记为 记作 写 记录为 登记为 登记的 记在 写着 查阅 名录中 区里的文保名录 文物保护单位名录 文保资料 表中",
    "list":"公布 获列 获评 获得 认定 获 列进 列为 成了 列入 评定 评为 受到 被列为 被列入 纳入 被公布 确定 受",
    "link":"关系 联系 关联 相关 有关 关系密切 有关系 有关联 关联性 渊源 相干 归属 属于 所属 隶属 归 归于 服务于 隶属于 隶属于谁 经营的 服务",
    "past":"历史上 历史上的 旧时 过去的年代里 从前的岁月里 早些年 早时候 原来 当初 当年 曾经 最先 最早 之前 原有 过去 初期 原先 以前 最初 起初 从前 先前 原 古早 原本 原本是 后来 昔日 曾 早先 当时 那时候 旧时 那时 旧日 旧 早年",
    "present":"现在 目前 当下 现 今 如今 当前 现时 现用",
    "who":"哪位 谁 什么人 哪几个人 人名 哪些人",
    "place":"哪里 哪儿 哪个地方 什么地方 哪 什么位置 何处 地方 位置 哪边",
    "amount":"多少 几 多少个 几个 哪些数字",
}

# Scope words can be ignored only when the current site is of that kind.
SUBJECT = {
    "bagong":"巴公房子 房子 楼房 房屋 公寓大楼",
    "yuantai":"洋行 旧洋行 老洋行",
    "shunfeng":"茶栈 老茶栈",
    "water":"塔 水塔 老水塔",
    "zhan":"故居 旧居 住宅 故居博物馆 汉口",
    "baqi":"会址 旧址 会议会址",
    "pinghe":"厂 厂房 老厂房 厂址 旧厂房 车间 工厂",
    "dazhi":"车站 站 火车站 候车厅 站房 老车站 老站 老火车站",
    "nisshin":"老洋行 洋行 洋行大楼",
    "orient":"银行 老银行大楼 支行 分行 银行大楼 支行大楼 银行旧址",
}
COMMON = """
请问 该 该处 本 本处 请 问 想 些 一些 这些 那些 有些 你 您 你们 能否知道 想请问 能告诉我 能跟我说一下 麻烦讲讲 给我说说 请教下 讲一讲 说一说 帮我查一下 想打听一下 打听下 记不清了 请问一下 请问下 请问个事儿 脚边 身后 眼前的 我面前的 初次 时 那会儿 知道吗 这类 能告诉我 了么 呗 去 够 做 们 来着 放在 市里 区里 区 脚底下 当 一直 成为 事 街道上 之后 想请教一下 说一下
的 是 有 和 与 以及 又 为 吗 呢 呀 啊 啦 嘛 么 这 那 那个 这个 它 这里 这儿 那里 这边 那儿 此处 在此 这儿的
就 了 都 到 在 于 把 将 被 由 用 会 说 来 给 跟 对 以 叫作 作为 对于 原先的 当时的 按 按照 根据 依照 从 看 看来
什么 哪些 怎么 怎么样 如何 怎样 为啥样 哪一种 哪种 哪个 哪一个 哪一家 哪一条 哪条 哪座 哪一座 哪栋 哪幢 哪家 哪项 哪次 哪场 哪一场 哪样 什么样 哪一类 哪类
算 算是 以外 外 除了 之外 除 除此之外 也 还 再 别的 其它 其他 另外 主要 相关的 短暂 短暂地 一度 已经 从前的
我 我们 游客 脚下 眼前 面前 跟前 旁边 眼下 头顶上 看到的 站在 前面 这处 这个 这座 这家 这所 这一栋 这栋 这幢 这间 这场 那场 这次 那次 这位 那位
一座 一处 一家 一间 一幢 一栋 一所 这一层 那一层 那座 这层 两个 这一带 座 家 所 栋 幢 个 间 一根 根 那根 这种 那种 这块 那块
公示 报道中说 据报道 据说 听说 里面 内 里 上 中 之间 中间 之间的 里边 上面 在内 上头 里头 外面 外侧 这一带 起 一带 靠 仅
清楚 说法 说的 法 介绍的 说说 告诉我 想问问 想知道 想了解 想问下 问个问题 问一问 知道 知不知道 查得到 查到 查出来
能 能否 可以 能不能 可不可以 麻烦 一下 能说下 能讲下 问一下 给我 说下 说一下 讲一下 讲下 方便 请教 顺便 问下 到底 究竟 具体 具体的 具体是 大致 约 大约 大概 真正 正式
老楼 老建筑 这座老楼 楼 楼房 楼体 这栋楼 这幢楼 这所房子 旧址 建筑物 建筑 房子 大楼
分别 各自 各 一共 一共是 总共 总计 合计 相互 分别是 分 是不是 是否 哪来 还有 正好 头一次 第一次 首次 一开始 才 最后 直到 其
标明 的话 查 看的 看上去 写的 据 称 按说 得 到底是 比如 之前的 一点 只 附近 说起 对比一下 是个 能够 形式的 具体来说 还要 后 好 的时候
"""
# Slot names in the first column are selected from the fact type. Each row
# requires an anchor and constrains every further content-bearing token.
DEFAULT = {
    "year":("year made", "register past"),
    "start":("start", "made year past"),
    "address":("address place number", "register amount present"),
    "protection":("protect rank", "year list register past present"),
}
OVERRIDES = {
    "BG01":("year made","register past flat"),
    "BG02":("door combine door_count","renovate past"),
    "BG03":("start","made flat year past"),
    "BG04":("builder merchant","country who made business flat wings past"),
    "BG05":("floors shape style","flat past present"),
    "BG06":("flat use","made past"),
    "BG07":("address triangle place","register present old_name"),
    "BG09":("brick count_brick","colour renovate amount past floors"),
    "BG10":("wings","orientation address place past renovate link"),
    "YT02":("merchant business police use","country who past"),
    "YT03":("basement","use past"),
    "YT05":("protect rank upgrade","list register year past present"),
    "SF01":("year made interval","past register"),
    "SF02":("address place number address_span","register amount present"),
    "SF04":("association link","merchant country business past"),
    "WT02":("sector factory","link country merchant business use past"),
    "ZT01":("residence railway","person interval year past made"),
    "ZT02":("address place number old_address","register amount past present person"),
    "ZT03":("open honour","year day month museum person who past"),
    "ZT05":("exhibit","person museum past"),
    "BQ01":("year made","register flat style past"),
    "BQ02":("event","day month year past who"),
    "BQ03":("old_name flat floors style","museum made past country who"),
    "BQ04":("address place number old_address","register amount past present museum"),
    "BQ06":("open","year day month museum past"),
    "PH02":("goods shipping","past waterway place business country"),
    "PH03":("flood pillar","year past place register"),
    "PH04":("renovate park","start month year past"),
    "PH05":("address place corner number address_span","amount register present"),
    "PH06":("brick","ground top colour past"),
    "DZ01":("service year made","past register"),
    "DZ03":("closed","year month day past"),
    "DZ04":("address place","register present"),
    "DZ06":("road_link waterway","railway address place orientation past"),
    "NS04":("eatery move experience","year month past old_name"),
    "OD03":("ground office bank","photo past country"),
    "OD04":("protect rank batch","list register present"),
}
for _key in ("BG08","YT05","SF03","WT04"):
    a,b=OVERRIDES.get(_key,DEFAULT["protection"])
    OVERRIDES[_key]=(a,b+" batch")

def _build_schema():
    schema={}
    for b in BUILDINGS:
        rows=[]
        for f in b.facts:
            anchors,other=OVERRIDES[f.id] if f.id in OVERRIDES else DEFAULT[f.topic]
            triggers=set(anchors.split())
            rows.append((f,triggers,triggers|set(other.split())))
        schema[b.id]=rows
    return schema

SCHEMA=_build_schema()

@lru_cache(maxsize=len(BUILDINGS))
def _lexicon(site):
    words={token:None for token in (COMMON+" "+SUBJECT[site]).split()}
    for tag,terms in TERMS.items():
        for token in terms.split():
            if words.get(token) is None:
                words[token]=tag
    allowed_names=set()
    for f,_,_ in SCHEMA[site]:
        if f.topic in {"address","wings","transport"}:
            for name in ("车站路","鄱阳街","洞庭街","兰陵路","黎黄陂路","沿江大道","青岛路","京汉街"):
                if name in f.zh:
                    allowed_names.add(name)
    for name in allowed_names:
        words[name]="road_link" if name=="车站路" else "address"
    # Distinguish common actions with the same verb but different objects.
    if site=="yuantai":
        words["下面"]=None
        words["底下"]=None
    if site=="water":
        words["什么行业"]="sector"
    if site=="zhan":
        words["通过"]=None
        words["修"]="railway"
    if site=="pinghe":
        words["工程"]="renovate"
    if site=="dazhi":
        words["靠"]="road_link"
        words["使用"]="service"
        words["连通"]="road_link"
        words["连接"]="road_link"
    if site=="baqi":
        words["开始"]=None
    if site=="bagong":
        words["属于"]=None
    if site=="orient":
        words["银行"]="bank"
        words["银行旧址"]=None
    pattern=re.compile("|".join(re.escape(t) for t in sorted(words,key=lambda t:(-len(t),t))))
    return pattern,words

def extract(site,text):
    # Keep numbers, units, unrecognized content and negation out of the
    # fallback. They require specific evidence or a more precise interpretation.
    if not text or not re.fullmatch(r"[\u3400-\u9fff ，、,。？！!？?]+",text):
        return None
    text=re.sub(r"[ ，、,。？！!？?]","",text)
    text=re.sub(r"(?:我|我们)?(?:脚下|面前|眼前|身旁|旁边|跟前)(?:这|那)(?:一)?(?:处|栋|幢|座|个|家|所)?","",text)
    text=re.sub(r"(?:像|从)?(?:外面|外边)(?:看|望)(?:上去|起来|过去)?","",text)
    text=re.sub(r"据(?:修缮人员|修缮团队|工作人员)(?:的)?(?:估计|估算)","",text)
    text=re.sub(r"按(?:照)?(?:区里|市里)?(?:的)?(?:名录|资料|报道)(?:上|中|里)?(?:的)?(?:记载|说法|介绍)","",text)
    text=re.sub(r"那一?(?=座|栋|幢|所|家|场|扇|根|个)","这",text)
    text=re.sub(r"资料里(?:说|讲|显示)|资料上(?:说|讲|显示)|根据资料|据报道|据记载|据介绍|据资料|根据报道","",text)
    text=text.replace("有关系","有关联").replace("有联系","联系").replace("有关联","关联")
    text=text.replace("哪一年哪个月","年月")
    text=text.replace("是不是","是").replace("干嘛","干什么").replace("啥","什么")
    pattern,lexicon=_lexicon(site)
    fields=set()
    i=0
    while i<len(text):
        match=pattern.match(text,i)
        if not match:
            return None
        tag=lexicon[match.group()]
        if tag:
            fields.add(tag)
        i=match.end()
    return fields

def lookup(site,text,previous=None):
    fields=extract(site,text)
    if not fields:
        return None
    # An explicit precision cannot be supplied by a weaker field (e.g.
    # a year for a day). Numbers for one purpose never license another.
    if fields & {"who","country"} and not fields & {"merchant","builder","event","honour","flat","factory","goods","bank"}:
        return None
    if "bank" in fields and "country" not in fields:
        fields.discard("bank")
    if "year" in fields and re.search(r"(?:年份|年代|时间)(?:是|为)?多少",text):
        fields.discard("amount")
    if "amount" in fields and not fields & {"number","brick","count_brick"}:
        return None
    if "number" in fields and "past" in fields and site not in {"zhan","baqi"}:
        return None
    if site=="bagong" and "flat" in fields and "made" in fields and "year" not in fields:
        if re.search("给人住|住人|主要|用途",text):
            fields.add("use")
    if site=="pinghe" and fields & {"ground","top"} and "colour" in fields:
        fields.add("brick")
    if "year" in fields and previous and fields <= {"year","past"}:
        return None
    if site=="pinghe" and "shipping" in fields and "country" in fields:
        return None
    if site=="bagong" and "old_name" in fields and "triangle" not in fields:
        return None
    if site=="bagong" and "door_count" in fields and "combine" not in fields:
        return None
    if site=="orient" and re.search("人|商家|老板|国籍",text):
        return None
    candidates=[]
    for f,triggers,allowed in SCHEMA[site]:
        if fields & triggers and fields<=allowed:
            candidates.append(f.topic)
    return candidates[0] if len(candidates)==1 else None
