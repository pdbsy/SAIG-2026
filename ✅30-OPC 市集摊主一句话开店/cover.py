"""Generate a shop banner or an individual product illustration through SAIG."""
from base64 import b64decode
import ipaddress
import json
import os
import re
import socket
import struct
import threading
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, build_opener

from cloud import BASE, PRIVATE, SLOT, NoRedirect
from shop import UNSAFE

MODEL = "qwen-image-3.0-pro"
PRODUCT_SLOT = threading.BoundedSemaphore(1)
LIMIT = 12 * 1024 * 1024
STYLES = {"print": "复古丝网印刷海报，暖色纸张质感，墨绿、橙色与奶油白",
          "blue": "蓝色丝网印刷海报，靛蓝、湖蓝与米白，细腻纸纹和大胆剪影",
          "watercolor": "透明水彩手绘，暖阳和斑驳树影，清新明亮的色彩"}


def image_key():
    return (os.getenv("SAIG_IMAGE_API_KEY") or os.getenv("SAIG_API_KEY", "")).strip()


def enabled():
    return os.getenv("SAIG_ENABLE_CLOUD", os.getenv("SAIG_CLOUD_ENABLED")) == "1" and bool(image_key())


def image_prompt(subject, style):
    if not isinstance(subject, str) or not 1 <= len(subject.strip()) <= 100 or style not in STYLES:
        raise ValueError("请写 1 至 100 字的虚构店面描述，并选择画风。")
    if (PRIVATE.search(subject) or PRIVATE.search(re.sub(r"[\s－-]", "", subject))
            or re.search(r"[\x00-\x1f<>¥￥]|\d+\s*元", subject) or UNSAFE.search(subject)):
        raise ValueError("请移除联系方式、链接、报价或宣传性文字，仅描述虚构场景。")
    return ("为市集小店设计一幅横向宽屏的店铺页封面背景插画，" + STYLES[style] + "。"
            "场景主题为“" + subject.strip() + "”。街边摊位和精致的陈列放在画面中心偏右，"
            "将视觉重点集中在画面高度中间的二分之一，左右舒展，左侧简单留白，便于网页叠加标题。"
            "纯画面，不要文字、字母、数字、商标、价格、二维码或边框。原创物件，不画品牌角色。")


class BadImageLink(ValueError):
    pass


def allowed_address(address):
    ip = ipaddress.ip_address(address)
    # A local DNS proxy can return a synthetic address for a public CDN. This
    # exception applies only after validating the HTTPS host and port below.
    return ip.is_global or ip in ipaddress.ip_network("198.18.0.0/15")


def download(url):
    # Only the provider-supplied HTTPS object may be retrieved. This request has
    # its own opener and no Authorization header. Do not follow redirects.
    if not isinstance(url, str) or len(url) > 8192 or re.search(r"[\s\\]", url):
        raise ValueError()
    parts = urlsplit(url)
    host = parts.hostname or ""
    if (parts.scheme != "https" or parts.port not in (None, 443) or parts.username is not None
            or not re.fullmatch(r"[a-z0-9][a-z0-9.-]*\.(aliyuncs|markyin)\.com", host)):
        raise BadImageLink("图片服务返回了非预期的存储域名，未下载。")
    addresses = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    if not addresses or any(not allowed_address(item[4][0]) for item in addresses):
        raise BadImageLink("图片下载地址未通过网络范围检查。")
    with build_opener(NoRedirect).open(Request(url, headers={"Accept": "image/*"}), timeout=65) as response:
        return response.read(LIMIT + 1)


def inspect(data):
    if not 24 <= len(data) <= LIMIT:
        raise ValueError()
    if (data.startswith(b"\x89PNG\r\n\x1a\n") and data[12:16] == b"IHDR"
            and data.endswith(b"IEND\xaeB`\x82")):
        width, height = struct.unpack(">II", data[16:24])
        if 1 <= min(width, height) and max(width, height) <= 8192:
            return "image/png"
    if data.startswith(b"\xff\xd8\xff") and data.endswith(b"\xff\xd9"):
        return "image/jpeg"
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return "image/webp"
    raise ValueError()


def generate(body):
    if not enabled() or body.get("fictional") is not True or body.get("count") != 1:
        raise ValueError("请先配置图片授权并确认使用虚构场景生成一张。")
    style = body.get("style")
    if not isinstance(style, str):
        raise ValueError("请选择画风。")
    response_format = body.get("format", "url")
    if response_format not in ("b64_json", "url"):
        raise ValueError("不支持的图片返回方式。")
    prompt = image_prompt(body.get("subject"), style)
    return request_image(prompt, response_format, SLOT)


def generate_product(name):
    """Only accept the exact name extracted by the shop parser, never a free-form prompt."""
    if not enabled():
        raise ValueError("本机未开启比赛图片服务。")
    if (not isinstance(name, str) or not 1 <= len(name) <= 24
            or PRIVATE.search(re.sub(r"[\s－-]", "", name)) or PRIVATE.search(name)
            or UNSAFE.search(name) or re.search(r"[\x00-\x1f<>¥￥]|\d+\s*元", name)):
        raise ValueError("请只填写虚构商品名，移除个人信息、网址和宣传语。")
    prompt = ("市集小店的一幅横向单品插画。商品名为「" + name + "」，只描绘这个商品本身。"
              "商品完整居中，略微俯视，主体放在画面中央一半的高度内，上下大幅留白，便于横向裁切。"
              "暖白纸面，复古丝网印刷，柔和暖色，深褐色手绘线条，细腻纸纹，轻柔投影。"
              "不添加其他商品、人物、文字、数字、价格、品牌、商标或水印。")
    return request_image(prompt, "b64_json", PRODUCT_SLOT)


def request_image(prompt, response_format, slot):
    if not slot.acquire(blocking=False):
        raise ValueError("上一条 API 请求还未结束，请稍后再试。")
    phase = "图片生成"
    try:
        payload = {"model": MODEL, "prompt": prompt, "n": 1, "stream": False, "response_format": response_format}
        req = Request(BASE + "/images/generations", data=json.dumps(payload).encode(),
                      headers={"Authorization": "Bearer " + image_key(), "Content-Type": "application/json"})
        with build_opener(NoRedirect).open(req, timeout=300) as response:
            rows = json.loads(response.read(2 * LIMIT))["data"]
        if not isinstance(rows, list) or len(rows) != 1:
            raise ValueError()
        row = rows[0]
        if row.get("b64_json"):
            raw = b64decode(row["b64_json"], validate=True)
        elif re.match(r"^data:image/(?:png|jpeg|webp);base64,", row.get("url", "")):
            raw = b64decode(row["url"].split(",", 1)[1], validate=True)
        else:
            phase = "图片下载"
            raw = download(row["url"])
        try:
            return inspect(raw), raw
        except ValueError:
            raise BadImageLink("图片格式或大小不符合要求，未替换原图。") from None
    except BadImageLink:
        raise
    except HTTPError as exc:
        exc.close()
        raise ValueError(f"{phase}返回 HTTP {exc.code}，未替换原图。请检查授权或额度。") from None
    except OSError:
        raise ValueError(f"{phase}连接失败或超时，原图未变。重试前请核对额度。") from None
    except (TypeError, ValueError, IndexError, KeyError, AttributeError, RecursionError):
        raise ValueError("图片响应或下载地址无法核验，原图未变。请先核对额度。") from None
    finally:
        slot.release()
