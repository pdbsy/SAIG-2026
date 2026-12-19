"""第 26 题可选概念图。复用第 20 题的图片格式校验与无跳转传输。"""
import threading
import base64
import binascii
from http.client import HTTPException
import json
import os
import re
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

ENDPOINT = "https://llm.markyin.com/v1/images/generations"
MODEL = "qwen-image-3.0-pro"
MAX_IMAGE = 8 * 1024 * 1024
MAX_RESPONSE = (MAX_IMAGE * 4 // 3) + 65536
MAX_DIMENSION = 2048
MIN_DIMENSION = 64
TIMEOUT = 75


class CloudError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def upstream_transport(request, timeout):
    opener = build_opener(ProxyHandler({}), NoRedirect())
    with opener.open(request, timeout=timeout) as response:
        return response.read(MAX_RESPONSE + 1)


def invalid_image():
    return CloudError(502, "BAD_IMAGE", "云端没有返回符合限制的 PNG 或 JPEG 图片。")


def png_dimensions(image):
    if len(image) < 57 or image[8:16] != b"\x00\x00\x00\x0dIHDR":
        raise invalid_image()
    cursor, image_data = 8, False
    while cursor + 12 <= len(image):
        length = int.from_bytes(image[cursor:cursor + 4], "big")
        end = cursor + 12 + length
        if end > len(image):
            raise invalid_image()
        tag = image[cursor + 4:cursor + 8]
        body = memoryview(image)[cursor + 4:end - 4]
        if binascii.crc32(body) != int.from_bytes(image[end - 4:end], "big"):
            raise invalid_image()
        if tag in (b"acTL", b"fdAT"):
            raise invalid_image()
        if tag == b"IDAT":
            image_data = True
        if tag == b"IEND":
            if length or end != len(image) or not image_data:
                raise invalid_image()
            return int.from_bytes(image[16:20], "big"), int.from_bytes(image[20:24], "big")
        cursor = end
    raise invalid_image()


def jpeg_dimensions(image):
    cursor = 2
    frame_markers = {0xC0, 0xC1, 0xC2}
    while cursor + 3 < len(image) and image[cursor] == 0xFF:
        while cursor < len(image) and image[cursor] == 0xFF:
            cursor += 1
        if cursor >= len(image):
            break
        marker = image[cursor]
        cursor += 1
        if marker in (0xD9, 0xDA):
            break
        if cursor + 2 > len(image):
            break
        length = int.from_bytes(image[cursor:cursor + 2], "big")
        if length < 2 or cursor + length > len(image):
            break
        if marker in frame_markers and length >= 8:
            height = int.from_bytes(image[cursor + 3:cursor + 5], "big")
            width = int.from_bytes(image[cursor + 5:cursor + 7], "big")
            return width, height
        cursor += length
    raise invalid_image()


def inspect_image(image):
    if not image or len(image) > MAX_IMAGE:
        raise invalid_image()
    if image.startswith(b"\x89PNG\r\n\x1a\n"):
        width, height = png_dimensions(image)
        mime = "image/png"
    elif image.startswith(b"\xff\xd8") and image.endswith(b"\xff\xd9"):
        width, height = jpeg_dimensions(image)
        mime = "image/jpeg"
    else:
        raise invalid_image()
    if not all(MIN_DIMENSION <= n <= MAX_DIMENSION for n in (width, height)):
        raise CloudError(502, "IMAGE_DIMENSIONS", "云端图片尺寸超出 64–2048 像素限制。")
    return mime, width, height



STYLES = {
    "sea": "滨江科技发布会，靛青色山水和流动的细金丝，舞台烫金收口",
    "bloom": "花园市集开幕，米白色背景，纸雕橘粉花卉环抱两侧",
    "fern": "国风文旅节，翡翠绿叠山与雾气、远月",
    "iris": "庆典开幕，紫丁香丝绸花瓣与星光",
    "summit": "商务会议，炭黑色背景和香槟金细线拱廊",
    "pop": "时尚品牌快闪，大胆橘红折纸几何与洋红色",
}
SIDES = {"left": "左侧", "right": "右侧", "none": "不设"}
FIELDS = {
    "scene": {"a": "温暖木饰面室内会议厅", "b": "日光下公园广场，远景江水和绿树"},
    "theme": STYLES,
    "arrangement": {"seated": "两组对称软椅朝向主舞台", "standing": "站立观礼区，绝无椅子"},
    "scale": {"small": "小型", "medium": "中型", "large": "大型"},
    "aisle": {"wide": "宽中央通道", "normal": "中央通道"},
    "backdrop": {"wide": "超宽全景背板", "regular": "横向矩形背板"},
    "desk": SIDES, "wall": SIDES, "sign": SIDES,
}
gate = threading.BoundedSemaphore(1)


def api_key():
    key = (os.getenv("SAIG26_IMAGE_API_KEY", "").strip() or os.getenv("SAIG_IMAGE_API_KEY", "").strip()
            or os.getenv("SAIG26_API_KEY", "").strip() or os.getenv("SAIG_API_KEY", "").strip())

    return key if re.fullmatch(r"[!-~]{1,512}",key) and not key.lower().startswith(("sk-proj-","sk-svcacct-","sk-admin-")) else ""


def enabled():
    return bool(api_key())


def prompt(body):
    if not isinstance(body, dict) or body.keys() != FIELDS.keys():
        raise ValueError
    if any(not isinstance(v, str) or v not in FIELDS[k] for k, v in body.items()):
        raise ValueError
    p = {k: values[body[k]] for k, values in FIELDS.items()}
    return ("原创虚构活动会场，横向构图，写实建筑摄影。"
            f"{p['scene']}，{p['scale']}，{p['theme']}，中央低地台和{p['backdrop']}，"
            f"{p['arrangement']}，{p['aisle']}留空，入口端的签到台{p['desk']}，"
            f"合影墙{p['wall']}，导视牌{p['sign']}。从入口沿中轴看向舞台。"
            "注重自然光影和材质，背板中央留白，无文字、品牌、人物。")


def render(body):
    description = prompt(body)
    if not enabled():
        raise CloudError(403, "CLOUD_OFF", "未启用云端")
    if not gate.acquire(blocking=False):
        raise CloudError(429, "BUSY", "正在生成概念图")
    try:
        data = json.dumps({"model": MODEL, "n": 1, "size": "1536x1024",
                           "response_format": "b64_json", "prompt": description}).encode()
        key = api_key()
        req = Request(ENDPOINT, data, {"Content-Type": "application/json",
                                        "Authorization": "Bearer " + key})
        raw = upstream_transport(req, TIMEOUT)
        if len(raw) > MAX_RESPONSE:
            raise ValueError
        results = json.loads(raw)["data"]
        if not isinstance(results, list) or len(results) != 1:
            raise ValueError
        image = base64.b64decode(results[0]["b64_json"], validate=True)
        mime, _, _ = inspect_image(image)
        return {"image": "data:" + mime + ";base64," + base64.b64encode(image).decode(),
                "model": MODEL}
    except CloudError:
        raise
    except (ValueError, KeyError, TypeError, IndexError, OSError, HTTPException):
        raise CloudError(502, "FAILED", "云端暂未出图") from None
    finally:
        gate.release()
