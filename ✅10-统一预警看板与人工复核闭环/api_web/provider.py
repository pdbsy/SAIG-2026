"""OpenAI Responses transport for the standalone Web server. No command-line entry."""

import base64
import http.client
import json
import ssl
import time
from grading import EFFORT, MODEL, model_matches, score, details
from demo_inputs import checked

HOST = "api.openai.com"
SCHEMA = {
    "type": "object",
    "properties": {"values": {"type": "array", "items": {"type": "integer"}}},
    "required": ["values"],
    "additionalProperties": False,
}


def fields_for(task):
    # Only encode the legal response shape. Never derive constraints from ground truth.
    if task == "05":
        return {f"frame_{i:02d}": [0, 1] for i in range(1, 13)}
    if task == "07":
        return {f"group_{i + 1}": list(range(i * 4 + 1, i * 4 + 5)) for i in range(4)}
    return {}


def payload(case, task=None):
    fields = fields_for(task)
    schema = SCHEMA
    instruction = "请按给定顺序输出整数数组。"
    if fields:
        instruction = "按输出结构逐项填入整数，字段按题干顺序排列。"
        schema = dict(
            type="object",
            additionalProperties=False,
            required=list(fields),
            properties={key: dict(type="integer", enum=choices) for key, choices in fields.items()},
        )
    parts = [
        {
            "type": "input_text",
            "text": "这是原创程序绘制的静态模拟样例。仅分析可见外观。" + instruction + case["prompt"],
        }
    ]
    for blob in case["images"]:
        parts.append(
            {
                "type": "input_image",
                "image_url": "data:image/jpeg;base64," + base64.b64encode(blob).decode("ascii"),
                "detail": "high",
            }
        )
    return dict(
        model=MODEL,
        store=False,
        max_output_tokens=6144,
        reasoning={"effort": EFFORT},
        input=[dict(role="user", content=parts)],
        text={
            "format": {"type": "json_schema", "name": "visual_check", "strict": True, "schema": schema}
        },
    )


def unpack(data, task=None):
    if data.get("status") != "completed":
        raise ValueError("未完成")
    messages = [
        c["text"]
        for r in data.get("output", [])
        if r.get("type") == "message"
        for c in r.get("content", [])
        if c.get("type") == "output_text"
    ]
    if len(messages) != 1:
        raise ValueError("无有效结果")
    parsed = json.loads(messages[0])
    fields = fields_for(task)
    if fields:
        if not isinstance(parsed, dict) or set(parsed) != set(fields):
            raise ValueError("字段错误")
        if any(type(parsed[k]) is not int or parsed[k] not in values for k, values in fields.items()):
            raise ValueError("编号越界")
        return [parsed[k] for k in fields]
    if set(parsed) != {"values"}:
        raise ValueError("格式错误")
    return parsed["values"]


def _open_tls():
    """Only retry connection setup. No headers or content have been sent at this point."""
    ctx = ssl.create_default_context()
    for attempt in range(4):
        conn = http.client.HTTPSConnection(HOST, timeout=10, context=ctx)
        try:
            conn.connect()
            conn.sock.settimeout(150)
            return conn, attempt + 1
        except ssl.SSLCertVerificationError:
            conn.close()
            raise
        except OSError:
            conn.close()
            if attempt == 3:
                raise
            time.sleep(0.5 * 2**attempt)


def request(task, secret):
    # Re-create the allowlisted inputs here so the network boundary takes no files,
    # upload paths, prompts, images, endpoint overrides, or operator text.
    case = checked()[task]
    body = json.dumps(payload(case, task)).encode()
    try:
        conn, connects = _open_tls()
    except OSError as error:
        return dict(
            state="建立安全连接失败，未发送题目",
            phase="connect",
            exception=type(error).__name__,
            post_started=False,
        )
    phase = "send"
    try:
        conn.request(
            "POST",
            "/v1/responses",
            body=body,
            headers={"Authorization": "Bearer " + secret, "Content-Type": "application/json"},
        )
        phase = "receive"
        resp = conn.getresponse()
        if resp.status != 200:
            failure = dict(
                http_status=int(resp.status), state=f"HTTP {resp.status} 请求失败", connects=connects
            )
            if 400 <= resp.status < 500:
                try:
                    error = json.loads(resp.read(32768))["error"]
                    for field, allowed in (
                        (
                            "code",
                            (
                                "model_not_found",
                                "insufficient_quota",
                                "rate_limit_exceeded",
                                "unsupported_parameter",
                                "unsupported_value",
                                "invalid_api_key",
                                "invalid_json_schema",
                                "invalid_value",
                                "access_denied",
                            ),
                        ),
                        (
                            "param",
                            ("model", "reasoning.effort", "max_output_tokens", "text.format", "input"),
                        ),
                    ):
                        if error.get(field) in allowed:
                            failure[field] = error[field]
                except (ValueError, TypeError, KeyError, AttributeError):
                    pass
            return failure
        data = json.loads(resp.read(2_000_000))
        usage = {
            k: v
            for k, v in data.get("usage", {}).items()
            if k in ("input_tokens", "output_tokens", "total_tokens") and type(v) is int
        }
        if not model_matches(data.get("model")):
            return dict(state="响应模型未通过核验", usage=usage, connects=connects)
        mode = "indexed-v2" if fields_for(task) else "array-v1"
        meta = dict(
            response_model=data["model"],
            effort=EFFORT,
            usage=usage,
            output_format=mode,
            connects=connects,
        )
        if data.get("status") == "incomplete":
            return dict(state="模型输出未完成", **meta)
        try:
            values = unpack(data, task)
            result = score(task, case, values)
        except (ValueError, TypeError, KeyError):
            return dict(state="模型返回未通过格式校验", **meta)
        return dict(
            state="已实测",
            **meta,
            prediction=values,
            score=result,
            detail=details(task, case, values),
        )
    except (OSError, http.client.HTTPException) as error:
        return dict(
            state="连接中断，计费状态未知",
            phase=phase,
            exception=type(error).__name__,
            connects=connects,
            post_started=True,
        )
    finally:
        conn.close()
