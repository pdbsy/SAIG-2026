"""Shared preset review prompts, output checks and optional offline inference."""
import os
from pathlib import Path
import re
import subprocess
from threading import Lock

DIR = Path(__file__).resolve().parent / ".local-llm"
ENGINE = DIR / "llama-completion"
WEIGHTS = DIR / "coder7.gguf"
MODEL = "Qwen2.5-Coder 7B Instruct"
BUSY = Lock()

COLORS = dict(zip("red orange yellow green cyan blue purple pink black white gray".split(), "红橙黄绿青蓝紫粉黑白灰"))
ISSUES = {
    "missing": "疑似缺项，先排查遮挡，若确实缺失则按效果图补齐",
    "mismatch": "外观明显不符，按效果图核对配色与布置并纠正",
    "review": "画面或比对结果存疑，检查光线、焦点和角度后重拍",
    "empty": "尚未打卡，安排对齐效果图拍摄并在本机完成打卡",
}
QUALITY = {
    "blur": "打卡图模糊，重新对焦并稳住相机拍摄",
    "framing": "画幅差异太大，按效果图方向和构图重拍",
    "blank": "画面近乎空白，检查遮挡和曝光后重拍",
    "reference": "效果图缺少细节，须先换用清晰的效果图",
    "unknown": "没有可靠的对齐标识，须核实点位、构图和遮挡情况",
    "empty": ISSUES["empty"],
    "review": ISSUES["review"],
    "done": "检查区域均相符，只需人工复查文字与细节后留档",
}


def available():
    try:
        if not ENGINE.is_file() or not os.access(ENGINE, os.X_OK):
            return False
        with WEIGHTS.open("rb") as file:
            head = file.read(4096)
        return head.startswith(b"GGUF") and b"Qwen2.5 Coder 7B Instruct" in head
    except OSError:
        return False


def instructions(topic):
    kind, _, codes = topic.partition(":")
    parts = codes.split(",")
    if kind == "brief":
        if codes == "done":
            facts = QUALITY["done"]
        elif codes == "none":
            facts = "清单里还没有点位，请先建立点位清单、添加效果图和检查区域"
        elif len(set(parts)) == len(parts) and set(parts) <= ISSUES.keys():
            facts = "。".join(ISSUES[code] for code in ISSUES if code in parts)
        else:
            raise ValueError("Unknown report topic")
        return "给施工负责人写简短的现场工作安排，逐项覆盖以下事项，避免泛泛而谈。事实与要求：" + facts
    if kind != "point":
        raise ValueError("Unknown request")
    if codes in QUALITY:
        facts = QUALITY[codes]
    elif len(parts) == 2:
        items = []
        for index, part in enumerate(parts):
            area = ("甲区", "乙区")[index]
            if part == "done":
                continue
            if part in {"missing", "mismatch", "review"}:
                items.append(area + ISSUES[part])
                continue
            fields = part.split("-")
            if (len(fields) != 3 or fields[0] != "color" or fields[1] not in COLORS
                    or fields[2] not in COLORS or fields[1] == fields[2]):
                raise ValueError("Unknown region topic")
            expected, observed = (COLORS[c] for c in fields[1:])
            items.append(f"{area}应为{expected}色，现场为{observed}色，核对后恢复为{expected}色")
        facts = "。".join(items) if items else QUALITY["done"]
    else:
        raise ValueError("Unknown point topic")
    return "给安装师傅写可直接照做的复核指引。如需整改，请说明整改后如何复拍。工作事项：" + facts


def infer(directions):
    prompt = (
        "<|im_start|>system\n你是展会布置复核员。直接写一段简体中文操作建议，80 字以内。"
        "只覆盖给定事项，保持原文中的区域名称和色彩。先整改再复拍，照片只保存在本机。"
        "禁止添加传送图片的建议、地点、数字、时间、人员和验收结论。"
        "省略寒暄、称呼、标题、编号和 Markdown。<|im_end|>\n"
        f"<|im_start|>user\n{directions}<|im_end|>\n<|im_start|>assistant\n"
    )
    result = subprocess.run(
        [str(ENGINE.resolve()), "--offline", "--model", str(WEIGHTS.resolve()),
         "--no-conversation", "--no-display-prompt", "--no-warmup", "--color", "off",
         "--ctx-size", "1536", "--predict", "192", "--temp", "0", "-f", "/dev/stdin"],
        input=prompt.encode(), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        env={"PATH": os.defpath}, timeout=45, check=True,
    )
    text = result.stdout.decode().strip().removesuffix("[end of text]").strip()
    return checked_advice(text, directions)


def checked_advice(text, directions):
    # Strip list markers but still reject invented quantities and percentages.
    text = re.sub(r"(?:^|(?<=[。！：；;:\n]))\s*[1-5][.、](?!\d)\s*", "", text)
    text = text.replace("；", "。").replace(";", "。")
    safety_text = re.sub(r"(请勿|勿|不要|禁止|无需|不得)(上传|发送|外传|转发|公开|分享)(照片|图片)?(?=[。！])", "", text)
    if (not 6 <= len(text) <= 240 or not re.search(r"[\u4e00-\u9fff]", text)
            or not text.endswith(("。", "！", "？"))
            or any(area in text and area not in directions for area in ("甲区", "乙区"))
            or re.search(r"邮箱|邮件|发送|转发|发给|分享|传给|上传|外传|群聊|微信|网盘|云端|公开|复拍后恢复", safety_text)
            or re.search(r"[<>\d%％]|https?://|www\.|验收通过|通过验收", text, re.I)):
        raise ValueError("Incomplete or invalid output")
    return text
