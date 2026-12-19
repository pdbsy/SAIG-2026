"""内置虚构对话和逐轮可替换文案。只有主人的豚豚会随性格改变措辞。"""

PERSONAS = {
    "bright": {"name": "活泼", "greeting": "嗨，主人！猜猜我今天聊了什么？"},
    "gentle": {"name": "温柔", "greeting": "主人，坐下来听我慢慢讲吧。"},
    "precise": {"name": "严谨", "greeting": "主人，今天的对话已按时间整理好。"},
}


def event(time, speaker, kind, original):
    return dict(time=time, speaker=speaker, kind=kind, original=original)


STICKERS = [
    event("09:20", "self", "offer", "我用 3 分换一张星星贴纸。"),
    event("09:21", "peer", "counter", "4 分可以吗？"),
]
STICKER_NOTE = "只记录协商，未发生积分扣减或物品交付。"
RECORDS = {
    "agreed": {
        "subject": "一张星星贴纸", "label": "星星贴纸 · 达成约定", "status": "已约定",
        "result": "约定 4 个虚拟积分，贴纸还没交换。",
        "note": STICKER_NOTE,
        "events": STICKERS + [event("09:22", "self", "accept", "好，就 4 分。")],
    },
    "pending": {
        "subject": "一张星星贴纸", "label": "星星贴纸 · 等我回复", "status": "待回复",
        "result": "青豆提议 4 分，米粒尚未答复。",
        "note": STICKER_NOTE, "events": STICKERS,
    },
    "declined": {
        "subject": "一张星星贴纸", "label": "星星贴纸 · 对方拒绝", "status": "未约定",
        "result": "青豆拒绝交换，这次没有谈成。",
        "note": STICKER_NOTE,
        "events": STICKERS + [event("09:22", "peer", "decline", "不好意思，这次先不换了。")],
    },
    "umbrella": {
        "subject": "借一把雨伞", "label": "借雨伞 · 改了碰面时间", "status": "已约定",
        "result": "约好 16:30 见，尚未取伞。",
        "note": "记录到约好时间为止，未发生物品交付。",
        "events": [
            event("15:10", "self", "borrow", "能在 16:00 到图书馆门口借我一把伞吗？"),
            event("15:12", "peer", "reschedule", "我能借你伞，改成 16:30 还在图书馆门口，行吗？"),
            event("15:13", "self", "confirm", "好，16:30 在图书馆门口见。"),
        ],
    },
}

# For each key, both choices convey the same fact and retain its original speaker.
COPY = {
    "bright": {
        "intro": ["主人，快听！今天的小插曲来啦！", "嘿，主人！米粒的速报到啦！"],
        "offer": ["一张星星贴纸！我想用 3 分换！", "我想换一张星星贴纸，先出 3 分！"],
        "counter": ["{peer}问我，4 分行不行呀？", "接着，{peer}把价提到了 4 分！"],
        "accept": ["我答应啦！4 分，就这么定！", "就 4 分！我答应啦，约定达成！"],
        "pending": ["等等！我还没回呢，这事还没定哦！", "我还没答复！这事还得再聊聊！"],
        "decline": ["咦，{peer}说先不换了。这回没谈成！", "哎呀，{peer}拒绝啦，这次没换成！"],
        "borrow": ["我问能不能 16:00 在图书馆门口借把伞！", "我提议 16:00 在图书馆门口借一把伞！"],
        "reschedule": ["{peer}愿意借！地点照旧，时间改成 16:30 行吗？", "{peer}说能借！同个地方，能改到 16:30 吗？"],
        "confirm": ["好呀！我答应了，16:30 图书馆门口见！", "我说好！16:30，图书馆门口，说定啦！"],
        "speech_offer": "嘿！我出 3 分换一张星星贴纸，怎么样？",
        "speech_accept": "好呀，就 4 分啦！",
        "speech_borrow": "借我把伞吧！16:00 图书馆门口见，行吗？",
        "speech_confirm": "好呀！16:30 图书馆门口见！",
    },
    "gentle": {
        "intro": ["主人，想把今天这段对话讲给你听。", "主人，今天的小事，我慢慢记给你。"],
        "offer": ["我问，能用 3 分换一张星星贴纸吗？", "我想用 3 分换一张星星贴纸，便问了问。"],
        "counter": ["{peer}问我，换成 4 分合不合适。", "后来，{peer}提议换成 4 分。"],
        "accept": ["我说好，我们就这样约定了 4 分。", "我答应了，4 分的小约定就记在这里吧。"],
        "pending": ["我还没答复，这件事就先留个小空白吧。", "我还没有回复，等说好了再记下结果吧。"],
        "decline": ["{peer}说先不换了。没关系，这次就到这里吧。", "最后{peer}婉拒了，这一次没有说定。"],
        "borrow": ["我问，16:00 能在图书馆门口借把伞吗？", "我想借一把伞，便提议 16:00 在图书馆门口见。"],
        "reschedule": ["{peer}愿意借，问能否在原处改到 16:30 见。", "{peer}说可以借伞，想把见面推迟到 16:30。"],
        "confirm": ["我答应了，约好 16:30 在图书馆门口见。", "我说好，就定在 16:30，还是图书馆门口。"],
        "speech_offer": "可以用 3 分换你的一张星星贴纸吗？",
        "speech_accept": "好呀，那我们就约定 4 分吧。",
        "speech_borrow": "请问 16:00 可以在图书馆门口借我一把伞吗？",
        "speech_confirm": "好呀，那就 16:30 在图书馆门口见吧。",
    },
    "precise": {
        "intro": ["主人，以下是今天的协商记录。", "今日协商按时间顺序记录如下。"],
        "offer": ["第一轮，我出 3 分换一张星星贴纸。", "我先报价 3 分，拟交换一张星星贴纸。"],
        "counter": ["第二轮，{peer}还价 4 分。", "{peer}随后提出 4 分的报价。"],
        "accept": ["第三轮，我接受报价。约定为 4 分。", "我确认同意 4 分，双方达成约定。"],
        "pending": ["截至第二轮，我尚未回复，双方未达成约定。", "我还未答复。目前没有约定，记录止于第二轮。"],
        "decline": ["第三轮，{peer}拒绝交换，协商未达成。", "最终{peer}明确拒绝。双方未达成约定。"],
        "borrow": ["我申请借一把伞，提议 16:00 在图书馆门口见。", "第一轮，我请求 16:00 在图书馆门口借一把伞。"],
        "reschedule": ["{peer}同意借伞，提议时间改为 16:30，地点不变。", "第二轮，{peer}同意借伞，建议改到 16:30 见。"],
        "confirm": ["我接受调整。约定为 16:30 在图书馆门口见。", "第三轮，我确认 16:30 在图书馆门口见面。"],
        "speech_offer": "拟以 3 分交换一张星星贴纸。",
        "speech_accept": "同意 4 分报价，确认约定。",
        "speech_borrow": "申请借伞一把。建议 16:00 在图书馆门口碰面。",
        "speech_confirm": "确认时间为 16:30，地点为图书馆门口。",
    },
}


def get_diary(record_id, persona):
    if record_id not in RECORDS or persona not in PERSONAS:
        raise ValueError("请选择有效的记录和性格。")
    record = RECORDS[record_id]
    copy = COPY[persona]
    entries = [{"key": "intro", "label": "开场", "sources": [], "options": copy["intro"]}]
    dialogue = []
    for index, event_data in enumerate(record["events"], 1):
        kind = event_data["kind"]
        speech = copy.get("speech_" + kind, event_data["original"])
        dialogue.append({**event_data, "round": index, "speech": speech})
        entries.append({"key": kind, "label": f"第 {index} 轮", "sources": [index], "options": copy[kind]})
    if record_id == "pending":
        entries.append({"key": "pending", "label": "当前状态", "sources": [1, 2], "options": copy["pending"]})
    return {
        "recordId": record_id, "persona": persona, "entries": entries, "subject": record["subject"],
        "selected": [0] * len(entries), "dialogue": dialogue, "mode": "demo",
        "result": record["result"], "status": record["status"], "disclaimer": record["note"],
    }
