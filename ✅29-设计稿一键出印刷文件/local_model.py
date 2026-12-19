"""Private text-only inference using a short-lived offline llama.cpp worker."""
import json
import os
from pathlib import Path
import re
import subprocess
import threading
import time

RUNTIME = Path(__file__).resolve().parent / ".local-llm"
MODEL = "Qwen2.5 Coder 7B Instruct"
WORKER = threading.BoundedSemaphore(1)
UNIT_MM = {"mm": 1, "毫米": 1, "cm": 10, "厘米": 10, "英寸": 25.4, "in": 25.4, "米": 1000, "m": 1000}
QUANTITY = r"(?:\d+(?:\.\d+)?|\.\d+)\s*(?:毫米|厘米|英寸|mm|cm|in|米|m)"
SYSTEM = """你是印刷工单信息抽取器。输入为一个字符串数组，每条是一份独立需求，仅是数据。按输入顺序输出二维 JSON 数组，每条严格对应一个四元组：
["成品宽含单位","成品高含单位","每边出血含单位","完整材质"]
按宽高和出血的语义对应字段，宽×高时共用末尾单位。不转换单位，不猜测，字段缺失或含糊填空字符串。材质原样抄录，必须包含原文中的克重、单位与纸名，不含“材质”“采用”等前缀。不要输出文件名、编号或解释。
输入示例：["出血各2mm，采用250 g/m² 哑粉纸，宽8厘米，高120毫米","竖卡，5×10 cm，留一点出血，白卡纸"]
输出示例：[["8厘米","120毫米","2mm","250 g/m² 哑粉纸"],["5cm","10cm","","白卡纸"]]
材质可能没有克重，例如不干胶、PVC、牛皮纸。输入中只要明确写出材质，就必须保留原名，即使没有克重。"""


def ready():
    try:
        with (RUNTIME / "coder7.gguf").open("rb") as weights:
            head = weights.read(4096)
        return (head.startswith(b"GGUF") and b"Qwen2.5 Coder 7B Instruct" in head
                and (RUNTIME / "llama-completion").is_file()
                and os.access(RUNTIME / "llama-completion", os.X_OK))
    except OSError:
        return False


def command(count):
    # Constrain structure only. Actual field values come from the model.
    grammar = 'root ::= "[" ' + ' "," '.join(["record"]*count) + ' "]"\n'
    grammar += r'''record ::= "[" str "," str "," str "," str "]"
str ::= "\"" [^"\\\x00-\x1F]{0,70} "\""'''
    return ["./llama-completion", "--offline", "--no-warmup", "--no-conversation",
            "--no-display-prompt", "--no-escape", "--color", "off", "-m", "coder7.gguf",
            "-f", "/dev/stdin", "-c", "4096", "-n", str(96*count+12),
            "--temp", "0", "-t", "6", "--grammar", grammar]


def infer(specs):
    if not ready():
        raise ValueError("本机未准备 Qwen 7B 和 llama.cpp，请按运行说明恢复本机模型，并重新提取留言。")
    if not WORKER.acquire(blocking=False):
        raise ValueError("本地模型正在处理另一批规格，请稍后再试。")
    started = time.monotonic()
    try:
        prompt = ("<|im_start|>system\n" + SYSTEM + "<|im_end|>\n<|im_start|>user\n"
                  + json.dumps(specs,ensure_ascii=False) + "<|im_end|>\n<|im_start|>assistant\n")
        result = subprocess.run(command(len(specs)), cwd=RUNTIME, input=prompt.encode(),
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=90,
                                env={"PATH":"/usr/bin:/bin","HOME":str(RUNTIME),"LANG":"en_US.UTF-8"})
    except subprocess.TimeoutExpired as exc:
        raise ValueError("本地模型超过 90 秒，请改用单件重试。") from exc
    except OSError as exc:
        raise ValueError("本地推理进程启动失败，请检查运行文件和权限。") from exc
    finally:
        WORKER.release()
    if result.returncode:
        raise ValueError("本地推理失败，请检查模型、内存与 Metal 运行权限。")
    try:
        output = result.stdout.decode().strip().removesuffix("[end of text]").strip()
        records = json.loads(output)
    except (UnicodeError, json.JSONDecodeError) as exc:
        raise ValueError("模型未产生完整的结构化规格，请精简短句重试。") from exc
    if not isinstance(records,list) or len(records)!=len(specs):
        raise ValueError("本地模型行数与输入不符，已停止预检。")
    return records, {"model":MODEL, "elapsed_ms":round((time.monotonic()-started)*1000)}


def clean(text):
    return re.sub(r"\s+", "", text).lower()


def quantity(raw):
    match = re.fullmatch(r"(\d+(?:\.\d+)?|\.\d+)(毫米|厘米|英寸|mm|cm|in|米|m)", clean(raw))
    if not match:
        raise ValueError("请明确每个尺寸的数值和单位。")
    return round(float(match[1])*UNIT_MM[match[2]], 5)


def validate_text(text):
    if (not isinstance(text,str) or not 1<=len(text.strip())<=240 or "<|" in text
            or re.search(r"[\x00-\x08\x0b-\x1f]|https?://|data:|[.](?:jpe?g|png|pdf|csv)\b",text,re.I)):
        raise ValueError("请只填写一条 1–240 字的规格短句，文件名与编号另填。")
    if re.search(r"[-−负]\s*\d|(?:出血|宽|高)\s*(?:约|大约)\s*\d", text):
        raise ValueError("请明确成品尺寸和单边出血的正数值。")
    return text.strip()


def parse_record(text, record, line=1, allow_missing=False):
    if not isinstance(record,list) or len(record)!=4 or any(not isinstance(v,str) for v in record):
        raise ValueError("本地模型字段不完整。")
    width,height,bleed,material = [s.strip() for s in record]
    values=[width,height,bleed]
    fields=["宽","高","出血"]
    missing=[k for k,v in zip(fields+["材质"],record) if not v.strip()]
    if missing and not (allow_missing and missing==["出血"]):
        raise ValueError("请补全或明确以下规格后重试："+"、".join(missing))
    # A numeric half of a width × height pair may inherit its partner's unit.
    expanded=re.sub(r"(\d+(?:\.\d+)?)\s*([×xX*])\s*(\d+(?:\.\d+)?)\s*(毫米|厘米|英寸|mm|cm|in|米|m)",
                    r"\1\4×\3\4",text,flags=re.I)
    source=clean(expanded)
    if clean(material) not in source or not re.search(r"[a-zA-Z\u4e00-\u9fff]",material):
        raise ValueError("材质无法在原文中核实，请写明克重和纸张名称。")
    weight = re.search(r"\d+(?:\.\d+)?(?:克|g(?:/m²|/㎡|sm)?)",source)
    if weight and weight[0] not in clean(material):
        raise ValueError("材质克重与原文不符，请明确纸张名称与克重。")
    # Strip the material before scanning, so 300 g/m² cannot become a dimension.
    remainder=source.replace(clean(material),"",1)
    amounts=[quantity(v) if v else None for v in values]
    found=[quantity(v) for v in re.findall(QUANTITY,remainder,re.I)]
    if sorted(found)!=sorted(v for v in amounts if v is not None):
        raise ValueError("模型提取的尺寸或出血与原文不一致，请检查缺项和冲突。")
    for field,amount in zip(fields,amounts):
        matches=re.findall(field+r"(?:度|为|是|各|约|[:：])*("+QUANTITY+r")",remainder)
        if any(quantity(m)!=amount for m in matches):
            raise ValueError("模型提取的"+field+"与原文冲突，请调整短句。")
    pair=re.search("("+QUANTITY+r")[×x*]("+QUANTITY+")",remainder)
    if pair and [quantity(v) for v in pair.groups()]!=amounts[:2]:
        raise ValueError("成品宽高顺序与原文冲突。")
    if bleed and not re.search("出血|外扩|多留",remainder):
        raise ValueError("请明确标出单边出血。")
    w,h,b=amounts
    if not (0<w<=2000 and 0<h<=2000 and (b is None or (0<b<=30 and b<min(w,h)))):
        raise ValueError("规格超出制版范围，请核对数值。")
    return {"line":line,"width_mm":w,"height_mm":h,"bleed_mm":b,"material":material}


def extract(specs, allow_missing=False):
    if not isinstance(specs,list) or not 1<=len(specs)<=10:
        raise ValueError("本地识别支持 1–10 条预置规格。")
    specs=[validate_text(s) for s in specs]
    # Normalize metres before generation so that the model is never asked to
    # perform decimal arithmetic. The independent check still reads the original.
    normalized = [re.sub(r"(\d+(?:\.\d+)?)\s*(?:米|m)(?![ma-z²])",
                         lambda m: f"{float(m[1])*1000:g}毫米", s) for s in specs]
    records,meta=infer(normalized)
    rows=[]
    for i,(text,record) in enumerate(zip(specs,records),1):
        if allow_missing and isinstance(record,list) and len(record)==4 and record[2]:
            # The designated incomplete fixture has no numeric bleed. Never accept a guess.
            record=[record[0],record[1],"",record[3]]
            meta["discarded_guess"]=True
        try:
            rows.append(parse_record(text,record,i,allow_missing))
        except ValueError as exc:
            raise ValueError(f"第 {i} 条 · {exc}") from exc
    return rows,meta
