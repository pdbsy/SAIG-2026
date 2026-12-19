"""按活动内容组织人手、物料和场次，所有预算计算使用整数分。"""
import datetime as dt
from decimal import Decimal, InvalidOperation
import re
import secrets

TZ = dt.timezone(dt.timedelta(hours=8))
SAMPLE = {
    "theme": "江岸·老街明信片手绘工坊",
    "venue": "黎黄陂路社区活动室 A（模拟）",
    "start": "2026-12-20T14:00",
    "duration": 60,
    "capacity": 12,
    "budget": 60,
    "owner": "小岸",
}


class Problem(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def now_text(value):
    return value.astimezone(TZ).isoformat(timespec="minutes")[:16]


def time_value(value):
    if isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}", value):
        try:
            return dt.datetime.fromisoformat(value).replace(tzinfo=TZ)
        except ValueError:
            pass
    raise Problem("请选择有效的活动时间。")


LABELS = {"theme":"活动主题", "venue":"场地", "owner":"执行负责人", "duration":"活动时长",
          "capacity":"名额", "alias":"昵称", "contact":"虚构地址", "headline":"标题", "subtitle":"副标题",
          "craft_name":"工艺名称", "craft_steps":"实操步骤", "craft_supplies":"所需材料"}


def field(body, key, limit):
    value = body.get(key)
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > limit or not value.isprintable():
        raise Problem(f"请填写{LABELS[key]}，最多 {limit} 字。")
    return value.strip()


def integer(body, key, lo, hi):
    value = body.get(key)
    if type(value) is not int or not lo <= value <= hi:
        raise Problem(f"{LABELS[key]}需为 {lo} 至 {hi} 的整数。")
    return value


# Concrete processes take precedence over motifs, objects and settings.
CRAFTS = {
    "rubbing": "拓印与拓片制作", "stamp": "盖印与集章", "cut": "剪纸",
    "fold": "折纸", "draw": "手绘明信片", "photo": "摄影走读",
    "read": "阅读分享", "music": "音乐听赏", "taste": "风味品鉴",
    "story": "故事卡共创", "custom": "自填工艺与材料",
}
PROCESS_WORDS = {
    "rubbing": "拓印|传拓|捶拓|拓制|拓片|拓画",
    "stamp": "盖印|盖章|集章|集印|戳印|钤印|套章",
    "cut": "剪纸|剪窗花|刻纸", "fold": "折纸|纸折",
    "draw": "手绘|绘画|写生|速写|水彩|插画|彩绘",
    "photo": "摄影|拍照|街拍", "read": "导读|读书|阅读|朗诵|共读",
    "music": "演唱|合唱|演奏|合奏", "taste": "品鉴|品茶|茶会",
}
CONTEXT_WORDS = {
    "photo": "观鸟|漫步|走读|寻访|徒步|骑行", "read": "诗|文学|书友|讲座",
    "music": "戏曲|京剧|汉剧|音乐|民谣|琵琶|琴|非遗表演",
    "draw": "明信片|画展", "taste": "茶|美食|糕点|烘焙",
}


def choose_process(theme, choice):
    if choice != "auto":
        if not isinstance(choice, str) or choice not in CRAFTS:
            raise Problem("请选择列表中的工艺或自填工艺。")
        return choice, ""
    for rules in (PROCESS_WORDS, CONTEXT_WORDS):
        matches = [key for key, pattern in rules.items() if re.search(pattern, theme)]
        if not matches:
            continue
        primary = matches[0]
        if len(matches) == 1:
            return primary, ""
        note = f"主题涉及多种活动，当前按「{CRAFTS[primary]}」安排。可改选本场主工艺。"
        return primary, note
    return "story", "未识别到具体工艺，先展示故事卡共创方案。请选定活动形式或自填工艺。"


def program(theme, process, custom):
    if process == "custom":
        name = custom["craft_name"]
        return (
            name, f"在江岸，亲手体验{name}", "jade",
            f"讲解{name}的要点，展示样品和工具用法", custom["craft_steps"],
            "分组展示作品，交流步骤并清点工具", custom["craft_supplies"],
            f"跟随老师体验{name}，一起完成作品并交流心得。", f"请按现场示范体验{name}",
            f"提前试做{name}样品，逐组确认工具可用"
        )
    motif = next((word for word in ("窗花", "汉剧脸谱", "脸谱", "窗棂", "窗格", "砖雕", "老街", "梧桐")
                  if word in theme), "江岸")
    if process == "rubbing":
        return (
            "纹样拓印", f"拓印{motif}纹样，把江岸印记带回家", "indigo",
            f"观察{motif}纹样板，示范覆纸、固定和轻刷入纹",
            "用拓包薄蘸墨，逐层轻拍显纹，揭纸晾干",
            "展示干透的拓片，交流墨色深浅并清理台面",
            "浮雕纹样板、宣纸、软刷、拓包和水性墨",
            f"从覆纸到轻拍显纹，亲手拓印一张{motif}拓片，带走江岸的纹样。",
            "现场提供拓印工具，建议自备围裙",
            "使用自制纹样板试拓，铺好防污垫，留出晾片区"
        )
    if process == "stamp":
        return (
            "印章盖印", f"亲手盖印，收藏{motif}纹样", "terracotta",
            f"展示{motif}印章，示范蘸色、对位与垂直按压",
            "先在废纸试印，再在集章卡上逐枚盖印",
            "平放晾干集章卡，交流构图并清洁印章",
            f"{motif}印章、彩色印台、试印纸和集章卡",
            f"挑选{motif}印章，亲手盖印一张专属集章卡。", "现场提供印章与集章卡",
            "逐枚试印，按颜色分开放置印台并预留晾卡区"
        )
    if process == "fold":
        return (
            "江岸折纸", "一张方纸，折出老街窗景", "terracotta",
            "观察窗格对称关系，示范对角线和中心折线",
            "按折痕对齐四角，逐层翻折出窗格纹样",
            "并排展示折纸作品，交换折法心得", "双色方纸、折纸图解和压折棒",
            "用折纸重现老街窗格的对称之美。", "现场提供方纸和折纸图解",
            "按步骤准备分解样品和备用方纸"
        )
    if process == "photo":
        return (
            "散步与观察", "带上镜头，读一段江岸故事", "indigo",
            "在集合点核对路线、分组与返程安排", "沿线观察街景或鸟类，拍摄三组细节",
            "回到集合点清点人数，分享取景故事", "路线卡、观察册和标记贴",
            "跟随领队寻找江岸的细节，用三张照片讲一个故事。", "自备手机或相机，穿轻便鞋",
            "提前踏勘路线，雨天在集合点改做影像分享"
        )
    if process == "read":
        return (
            "在地阅读", "把一页文字，读给江岸听", "indigo",
            "介绍选文和江岸地名，示范朗读", "分组共读选段，写下最打动你的一句",
            "每组分享一句摘记，交换阅读书签", "共读讲义、书签和记录纸",
            "共读江岸故事，带走一张写着心爱句子的书签。", "可带一本想分享的书",
            "核对选文使用许可，按小组备好节选和书签"
        )
    if process == "music":
        return (
            "江岸听赏", "一起听见江岸的声音", "terracotta",
            "介绍曲目来历，示范节拍", "分段聆听，分组练习节奏与合奏",
            "小组接力演绎，回顾最喜欢的片段", "曲目单、节奏卡与节拍器材",
            "从一段旋律开始，跟着领队打节拍，合奏一曲。", "无需乐器，欢迎初学者",
            "确认曲目授权，试音并准备无扩音伴奏"
        )
    if process == "cut":
        return (
            "江岸剪纸", "把江岸的窗景，剪进一张纸", "terracotta",
            "观察窗棂纹样，讲解折叠和工具使用", "沿轮廓剪出窗花，展开后装裱",
            "围看作品，回收工具与纸屑", "彩纸、安全剪刀和衬卡",
            "从老街的窗棂取样，剪一张独一无二的江岸窗花。", "工具由现场提供",
            "提前裁好纸张，分区摆放并清点安全剪刀"
        )
    if process == "draw":
        if motif in ("窗花", "窗棂", "窗格"):
            return (
                "纹样手绘", f"手绘{motif}，为老街添上你的颜色", "jade",
                f"从{motif}中提取对称纹样，示范打稿", "勾线、分区铺色，在卡纸上完成一张纹样画",
                "分组展示作品，交流配色", "卡纸、彩笔、铅笔和垫纸",
                f"观察街边的{motif}，手绘一幅自己的纹样画。", "现场提供纸笔",
                "准备纹样参考图与晾画区"
            )
        return (
            "老街手绘", "把街角的故事，画进一张明信片", "jade",
            "从黎黄陂路的红砖窗拱示范起稿", "勾勒街角轮廓，铺色并写明信片寄语",
            "桌面小展，每组分享一张作品", "空白明信片、彩笔和垫纸",
            "从红砖窗拱到梧桐树影，用一张手绘明信片收藏老街。", "现场备有纸笔，零基础可参加",
            "预留晾画区，缺少彩笔时改做单色线描"
        )
    if process == "taste":
        return (
            "江岸风物", "在一席风味里，认识江岸", "jade",
            "介绍本地风味，确认品鉴意愿", "分组闻香、观察和记录风味",
            "分享风味笔记，清点器具", "体验样品、品鉴杯和记录卡",
            "围坐一起闻香、记录，交换一段与味道有关的记忆。", "可选择只观察和记录",
            "逐项确认配料信息和器具清洁情况"
        )
    return (
        "文化共创", "用一场相聚，认识江岸", "jade",
        f"围绕「{theme}」介绍江岸案例", "每组选择一项本地素材，制作主题故事卡",
        "交换故事卡，每组分享一项发现", "主题资料卡、便签和彩笔",
        "用一张故事卡记录你的江岸印象，与同桌交换新发现。", "可自带一则与主题相关的小故事",
        "核实主题素材来源，备好纸质互动卡"
    )


def plan_for(body):
    theme = field(body, "theme", 48)
    venue = field(body, "venue", 70)
    owner = field({"owner":"活动统筹", **body}, "owner", 18)
    start = time_value(body.get("start"))
    if not 1900 <= start.year <= 9998:
        raise Problem("活动年份请选择 1900 至 9998 年。")
    duration = integer(body, "duration", 30, 240)
    capacity = integer(body, "capacity", 1, 300)
    try:
        budget = Decimal(str(body.get("budget")))
        if not budget.is_finite() or not 0 <= budget <= 100000 or budget != budget.quantize(Decimal("0.01")):
            raise ValueError()
        cents = int(budget * 100)
    except (InvalidOperation, ValueError, TypeError):
        raise Problem("预算须为 0–100000 元的金额，最多两位小数。")
    choice = body.get("craft", "auto")
    process, note = choose_process(theme, choice)
    custom = {}
    if process == "custom":
        custom = {
            "craft_name": field(body, "craft_name", 10),
            "craft_steps": field(body, "craft_steps", 60),
            "craft_supplies": field(body, "craft_supplies", 42),
        }
    category, subtitle, palette, intro, core, finish, supplies, pitch, carry, prep = program(theme, process, custom)
    side = duration // 6
    agenda = []
    cursor = start
    for minutes, name, role in [(side,intro,owner), (duration-2*side,core,"分组助教"), (side,finish,"主持人")]:
        end = cursor + dt.timedelta(minutes=minutes)
        agenda.append(dict(start=now_text(cursor), end=now_text(end), name=name, owner=role, minutes=minutes))
        cursor = end
    materials = cents * 9 // 10 // capacity * capacity
    publicity = (f"「{theme}」{pitch}\n{start:%Y年%m月%d日 %H:%M} 在{venue}集合，"
                 f"全程 {duration} 分钟。免费，限 {capacity} 人，满额可候补。{carry}。")
    return dict(
        id=secrets.token_hex(8), theme=theme, venue=venue, owner=owner, start=now_text(start),
        end=now_text(cursor), duration=duration, capacity=capacity, budget=cents/100,
        material_unit=materials//capacity/100, materials=materials/100, supplies=supplies,
        reserve=(cents-materials)/100, agenda=agenda, category=category, carry=carry,
        publicity=publicity, mode="本地规则", craft=choice, process=process,
        craft_note=note, **custom,
        requirements=[
            f"前一天 · {owner}确认免费场地和志愿人手。{prep}。",
            f"开场前 30 分钟 · 助教按每 6 人一组布置 {(capacity+5)//6} 组，清点 {capacity} 份物料。"
            + ("本场物料需借用或自备。" if not materials else ""),
            "结束后 · 签到员核对到场数，主持人收集匿名反馈。"
        ],
        poster={"headline":theme, "subtitle":subtitle, "palette":palette, "image":""},
    )

