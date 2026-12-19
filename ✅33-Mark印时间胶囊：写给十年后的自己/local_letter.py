"""Local Qwen letter editing. The worker receives no cloud credentials."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading

from cloud_guide import QUESTIONS, FOLLOW_UPS, MAX_ANSWER

ROOT = Path(__file__).resolve().parent
MODEL = "Qwen2.5 Coder 7B Instruct"
SLOT = threading.BoundedSemaphore(1)
SYSTEM_PROMPT = (
    "任务：把给未来自己的一组回答润色为简体中文信件正文。输入是只含实际回答的JSON字符串数组。"
    "以回答为唯一素材，使用第一人称，保留每条回答的事实、愿望、否定及语气，只调整语序、连接、措辞与段落。"
    "禁止添加经历、推断事实、捏造称谓、补答问题或反问读者。不要写采访问题、标题、称呼、签名或分析。"
    "只有一条回答时也必须根据该回答写成完整的一段正文，尽量保留原词。"
    '仅返回JSON对象 {"letter":"信件正文"}。'
    '例如：输入 ["我最近在学陶艺。","希望十年后还会做陶杯，也不想参加比赛。"]，'
    '输出 {"letter":"我最近在学陶艺。希望十年后我还会做陶杯，也依然不用勉强自己参加比赛。"}。'
)
GRAMMAR = r'''root ::= "{" ws "\"letter\"" ws ":" ws string ws "}"
string ::= "\"" char+ "\""
char ::= [^"\\\x00-\x1f] | "\\" ["\\/bfnrt] | "\\u" [0-9a-fA-F]{4}
ws ::= [ \t\n\r]*'''



class LocalLetterError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def resources():
    repo = ROOT.parents[1] if ROOT.parent.name == "SAIG-60" else ROOT.parent
    candidates = [ROOT / ".local-llm", repo / "model/qwen-coder/files"]
    if ROOT.parent.name == "SAIG-60":
        candidates.append(ROOT.parent / "29/.local-llm")
    for runtime in candidates:
        binary = runtime / "llama-completion"
        names = ("coder7.gguf", "qwen.gguf", "qwen2.5-coder-7b-instruct-q4_k_m.gguf")
        checkpoint = next((runtime / name for name in names if (runtime / name).is_file()), None)
        executable = str(binary) if binary.is_file() and os.access(binary, os.X_OK) else shutil.which("llama-completion")
        if checkpoint and executable:
            try:
                with checkpoint.open("rb") as stream:
                    header = stream.read(4096)
                if header.startswith(b"GGUF") and b"Qwen2.5 Coder 7B Instruct" in header:
                    return executable, checkpoint
            except OSError:
                continue
    return None


def status():
    return {"available": resources() is not None, "model": MODEL, "mode": "local"}


def compact(text):
    return "".join(character.lower() for character in text if character.isalnum())


def validate_letter(raw, answers):
    decoded = json.loads(raw)
    if not isinstance(decoded, dict) or set(decoded) != {"letter"} or not isinstance(decoded["letter"], str):
        raise ValueError("信稿格式无效")
    letter = decoded["letter"].strip()
    letter.encode("utf-8")
    original = compact("".join(answers))
    candidate = compact(letter)
    if (not candidate or len(letter) > 8000 or "<|" in letter
            or len(candidate) < max(1, len(original) * 0.55)
            or len(candidate) > max(140, len(original) * 2)):
        raise ValueError("信稿长度与回答不符")
    for question in (*QUESTIONS, *FOLLOW_UPS):
        if compact(question) in candidate and compact(question) not in original:
            raise ValueError("模型复述了未回答的问题")
    for answer in answers:
        words = compact(answer)
        if len(words) < 5:
            if words and words not in candidate:
                raise ValueError("信稿遗漏简短回答")
            continue
        phrases = {words[i:i + 2] for i in range(len(words) - 1)}
        if sum(phrase in candidate for phrase in phrases) / len(phrases) < 0.4:
            raise ValueError("信稿与回答缺少对应")
    return letter


def generate(answers):
    if (not isinstance(answers, list) or not len(QUESTIONS) <= len(answers) <= len(QUESTIONS) + len(FOLLOW_UPS)
            or any(not isinstance(answer, str) or len(answer) > MAX_ANSWER for answer in answers)
            or not any(answer.strip() for answer in answers)):
        raise ValueError("请提供完整问答列表，至少回答一题，每题最多 1000 字。")
    runtime = resources()
    if runtime is None:
        raise LocalLetterError(503, "本机 Qwen 文字模型未就绪，请恢复权重及 llama.cpp 后重试。原始问答已保留。")
    if not SLOT.acquire(blocking=False):
        raise LocalLetterError(429, "本机模型正在整理另一封信，请稍后重试。")
    binary, checkpoint = runtime
    responses = [answer.strip() for answer in answers if answer.strip()]
    # JSON escapes prevent the draft from creating model message delimiters.
    data = json.dumps(responses, ensure_ascii=False).replace("<", "\\u003c")
    prompt = ("<|im_start|>system\n" + SYSTEM_PROMPT + "<|im_end|>\n<|im_start|>user\n"
              + data + "<|im_end|>\n<|im_start|>assistant\n")
    try:
        with tempfile.TemporaryDirectory(prefix="saig33-letter-") as tmp:
            source = Path(tmp) / "prompt.txt"
            source.write_text(prompt, encoding="utf-8")
            result = subprocess.run(
                [binary, "--offline", "--no-warmup", "--no-conversation", "--no-display-prompt",
                 "--no-escape", "--color", "off", "-m", str(checkpoint), "-f", str(source),
                 "-c", "16384", "-n", str(min(7500, max(512, len(data) * 2))),
                 "--temp", "0", "-t", "6", "--grammar", GRAMMAR],
                cwd=str(Path(binary).resolve().parent), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                timeout=180, check=False,
                env={"PATH": os.defpath, "HOME": tmp, "LANG": "en_US.UTF-8"},
            )
        if result.returncode:
            raise ValueError
        raw = result.stdout.decode("utf-8").strip().removesuffix("[end of text]").strip()
        content = validate_letter(raw, responses)
    except (OSError, subprocess.TimeoutExpired, ValueError, UnicodeError) as exc:
        raise LocalLetterError(502, "本机信稿整理未完成，请重试。原始问答已保留。") from exc
    finally:
        SLOT.release()
    return {"mode": "local", "model": MODEL, "letter": content}
