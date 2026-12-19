"""Optional SAIG image generation for one fixed fictional preset.

The transport is injected in tests. No user input or project data enters the
upstream request and no remote image URL is followed.
"""
import base64
import binascii
from http.client import HTTPException
import json
import os
import socket
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

ENDPOINT = "https://llm.markyin.com/v1/images/generations"
MODEL = "qwen-image-3.0-pro"
PRESET = "fictional-noodle"
PROMPT = (
    "原创餐饮海报示意底图，完全虚构的鱼籽炸酱面。俯视一只无品牌陶瓷碗，"
    "碗内有浅黄色面条、橙色鱼籽和深色炸酱，暖米色背景，自然柔光，"
    "构图清晰，画面仅为菜品示意。无文字、无人物、无商标、无真实门店。"
)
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


class CloudImageAdapter:
    def __init__(self, enabled=False, api_key=None, transport=upstream_transport):
        self.enabled = enabled
        self.api_key = api_key
        self.transport = transport

    @classmethod
    def from_env(cls):
        enabled = os.environ.get("SAIG_ENABLE_CLOUD") == "1"
        # Read the dedicated key only when the operator explicitly enables cloud.
        key = os.environ.get("SAIG_IMAGE_API_KEY", "").strip() if enabled else None
        return cls(enabled, key)

    @property
    def available(self):
        return self.enabled and bool(self.api_key)

    def status(self):
        state = "ready" if self.available else "missing_key" if self.enabled else "disabled"
        return {"enabled": bool(self.available), "status": state, "model": MODEL}

    def generate(self):
        if not self.available:
            raise CloudError(403, "CLOUD_DISABLED", "云端模式未启用或缺少专用图片密钥。")
        payload = {
            "model": MODEL,
            "prompt": PROMPT,
            "n": 1,
            "size": "1024x1024",
            "response_format": "b64_json",
        }
        request = Request(
            ENDPOINT, method="POST",
            data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            headers={"Authorization": "Bearer " + self.api_key,
                     "Content-Type": "application/json", "Accept": "application/json"},
        )
        try:
            raw = self.transport(request, TIMEOUT)
        except HTTPError as exc:
            status = exc.code
            exc.close()
            if status == 429:
                raise CloudError(429, "CLOUD_RATE_LIMIT", "云端限流或额度不足，请稍后手动重试。") from None
            if status in (401, 403):
                raise CloudError(502, "CLOUD_AUTH", "云端图片模型授权校验失败。") from None
            raise CloudError(502, "CLOUD_UPSTREAM", "云端出图接口返回异常。") from None
        except (TimeoutError, socket.timeout):
            raise CloudError(504, "CLOUD_TIMEOUT", "云端出图超时，请稍后手动重试。") from None
        except URLError as exc:
            if isinstance(exc.reason, (TimeoutError, socket.timeout)):
                raise CloudError(504, "CLOUD_TIMEOUT", "云端出图超时，请稍后手动重试。") from None
            raise CloudError(502, "CLOUD_NETWORK", "云端连接失败，请检查服务端网络。") from None
        except (OSError, HTTPException, ValueError):
            raise CloudError(502, "CLOUD_NETWORK", "云端连接失败，请检查服务端网络。") from None

        if not isinstance(raw, bytes) or len(raw) > MAX_RESPONSE:
            raise CloudError(502, "RESPONSE_LIMIT", "云端响应过大或格式异常。")
        try:
            data = json.loads(raw)
            images = data["data"]
            if not isinstance(images, list) or len(images) != 1:
                raise ValueError("unexpected image count")
            encoded = images[0]["b64_json"]
            if not isinstance(encoded, str) or len(encoded) > MAX_RESPONSE:
                raise ValueError("invalid base64 field")
            image = base64.b64decode(encoded, validate=True)
        except (KeyError, TypeError, IndexError, ValueError, binascii.Error):
            raise CloudError(502, "BAD_RESPONSE", "云端须返回单张内嵌 Base64 图片，暂不支持图片链接响应。") from None
        mime, width, height = inspect_image(image)
        return {
            "mime": mime, "base64": base64.b64encode(image).decode("ascii"),
            "width": width, "height": height,
            "source": "SAIG 云端出图 · 虚构菜品", "model": MODEL,
            "disclosure": "AI 生成 · 虚构菜品示意 · 非实拍",
        }
