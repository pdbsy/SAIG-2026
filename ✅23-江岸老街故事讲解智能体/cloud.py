"""Optional SAIG adapter. Only approved catalogue facts and fixed prompts leave the server."""
import json
import os
from urllib import request
from urllib.error import URLError

from catalog import BUILDINGS
from place_names import READINGS

ENDPOINT = "https://llm.markyin.com/v1/chat/completions"
MODEL = os.environ.get("SAIG_TEXT_MODEL","qwen3.8-flash")
if MODEL not in ("qwen3.8-flash","qwen4-max"):
    raise ValueError("请选择支持的模型")

class CloudError(Exception):
    """A generic, safe error for browser display."""

class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def enabled():
    return os.environ.get("SAIG_ENABLE_CLOUD") == "1"

def transport(payload, key):
    req = request.Request(ENDPOINT, data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                          headers={"Content-Type":"application/json", "Authorization":f"Bearer {key}"},
                          method="POST")
    opener = request.build_opener(NoRedirect(), request.ProxyHandler({}))
    with opener.open(req, timeout=18) as response:
        raw = response.read(65537)
        if len(raw) > 65536:
            raise CloudError("云端返回过长")
        return json.loads(raw)

def compose(facts, language, overview=False, send=None, *, check_name=None):
    if not enabled():
        raise CloudError("云端服务尚未启用。")
    key = os.environ.get("SAIG_API_KEY")
    if not key:
        raise CloudError("服务端尚未配置云端凭据。")
    # Input is derived entirely from the local knowledge base, never visitor text.
    question = "请将这些史实编排成简短的建筑导览。" if overview else "请将回答当前史料主题所需的事实按讲解顺序排列。"
    rows = [{"id":f["id"],"topic":f["topic"],"sentence":f[language]} for f in facts]
    task = {"question":question, "language":language, "facts":rows}
    instruction = '只输出 JSON 对象 {"fact_ids":["编号"]}。'
    if check_name:
        # Both the hint and the choices come from fixed public-name dictionaries.
        # The misspelled substring and question are not copied into the request.
        alias, expected_site = check_name
        task["pronunciation"] = READINGS[alias]
        task["buildings"] = {b.id:b.zh for b in BUILDINGS}
        instruction = (
            '先根据 pronunciation 给出的楼名读音，从 buildings 中找出唯一对应的建筑并核对史料归属。'
            '只输出 JSON 对象 {"building":"建筑键名","fact_ids":["事实编号"]}。'
            '若不一致或不明确，building 填空字符串且 fact_ids 返回空列表。')
    payload = {
        "model":MODEL,
        "messages":[
            {"role":"system","content":(
                '你负责从已经审定的史实中编排简短讲解。' + instruction +
                '禁止增加、改写事实或输出其他字段。' +
                ('概览选择最多3条，每条编号只能出现一次。' if overview else '请保留全部候选编号并调整顺序。')
            )},
            {"role":"user","content":json.dumps(task, ensure_ascii=False)}
        ],
        "temperature":0.1,
        "max_tokens":1024,
    }
    try:
        result = (send or transport)(payload, key)
        content = result["choices"][0]["message"]["content"]
        selection = json.loads(content)
        required = {"fact_ids", "building"} if check_name else {"fact_ids"}
        if not isinstance(selection, dict) or set(selection) != required:
            raise ValueError()
        if check_name and selection["building"] != expected_site:
            raise ValueError()
        ids = selection["fact_ids"]
        by_id = {fact["id"]:fact for fact in facts}
        if not isinstance(ids, list) or not ids or any(not isinstance(item,str) or item not in by_id for item in ids):
            raise ValueError()
        if len(ids) != len(set(ids)) or (overview and len(ids)>3) or (not overview and set(ids)!=set(by_id)):
            raise ValueError()
        return [by_id[item] for item in ids]
    except (ValueError, TypeError, KeyError, IndexError, OSError, URLError, CloudError) as error:
        # Never reflect provider errors, raw response, or credentials to visitors.
        raise CloudError("云端讲解暂不可用，已保留本地核验答案。") from error
