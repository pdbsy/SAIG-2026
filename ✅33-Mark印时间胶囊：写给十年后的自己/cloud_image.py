"""SAIG Qwen illustration adapter. Only an explicit, non-sensitive visual prompt is sent."""
import base64
import binascii
import http.client
import json
import os
from cloud_guide import CloudError, HOST

MODEL = "qwen-image-3.0-pro"
PATH = "/v1/images/generations"
MAX_IMAGE = 8 * 1024 * 1024
MAX_RESPONSE = MAX_IMAGE * 4 // 3 + 65536
STYLE = ("为一封写给十年后自己的时间胶囊生成温暖、安静、有电影感的原创插画。"
         "自然光，细腻纹理，构图主体位于画面中部，适合横向裁切成信笺封面。"
         "画面无文字、无姓名、无标志、无清晰可辨识的真实人物。主题：")


def transport(api_key, payload):
    conn = http.client.HTTPSConnection(HOST, timeout=100)
    try:
        conn.request("POST", PATH, body=json.dumps(payload, ensure_ascii=False).encode(),
                     headers={"Authorization": "Bearer " + api_key,
                              "Content-Type": "application/json", "Accept": "application/json"})
        response = conn.getresponse()
        if response.status in (401, 403):
            raise CloudError(502, "Qwen 图片模型授权失败。")
        if response.status == 429:
            raise CloudError(503, "图片模型请求受限或额度不足，请稍后重试。")
        if response.status != 200:
            raise CloudError(502, "Qwen 图片服务未返回成功结果。")
        raw = response.read(MAX_RESPONSE + 1)
        if len(raw) > MAX_RESPONSE:
            raise CloudError(502, "图片响应尺寸过大。")
        return json.loads(raw)
    except (OSError, http.client.HTTPException):
        raise CloudError(502, "连接图片模型失败或超时，可手动重试。") from None
    except (ValueError, UnicodeError):
        raise CloudError(502, "图片模型响应格式有误。") from None
    finally:
        conn.close()


def inspect_image(raw):
    if not raw or len(raw) > MAX_IMAGE:
        raise ValueError("invalid image size")
    if raw.startswith(b"\x89PNG\r\n\x1a\n") and len(raw) >= 33 and raw[12:16] == b"IHDR":
        width = int.from_bytes(raw[16:20], "big")
        height = int.from_bytes(raw[20:24], "big")
        mime = "image/png"
    elif raw.startswith(b"\xff\xd8") and raw.endswith(b"\xff\xd9"):
        offset = 2
        width = height = 0
        while offset + 3 < len(raw) and raw[offset] == 0xff:
            while offset < len(raw) and raw[offset] == 0xff:
                offset += 1
            if offset >= len(raw):
                break
            marker = raw[offset]
            offset += 1
            if marker in (0xd9, 0xda) or offset + 2 > len(raw):
                break
            length = int.from_bytes(raw[offset:offset+2], "big")
            if length < 2 or offset + length > len(raw):
                break
            if marker in (0xc0, 0xc1, 0xc2) and length >= 8:
                height = int.from_bytes(raw[offset+3:offset+5], "big")
                width = int.from_bytes(raw[offset+5:offset+7], "big")
                break
            offset += length
        mime = "image/jpeg"
    else:
        raise ValueError("unsupported raster")
    if not (64 <= width <= 2048 and 64 <= height <= 2048):
        raise ValueError("image dimensions invalid")
    return mime, width, height


class CloudImage:
    def __init__(self, enabled=False, key="", send=transport):
        self.enabled = enabled
        self.key = key
        self.send = send

    @classmethod
    def from_environment(cls):
        if os.environ.get("SAIG_ENABLE_CLOUD", "1") != "1":
            return cls()
        # The shared competition authorization is valid for image generation.
        return cls(True, os.environ.get("SAIG_IMAGE_API_KEY", "").strip() or
                   os.environ.get("SAIG_API_KEY", "").strip())

    def status(self):
        return {"available": bool(self.enabled and self.key), "model": MODEL}

    def generate(self, description):
        if not self.enabled or not self.key:
            raise CloudError(503, "请在服务端配置图片模型授权后重试。")
        if not isinstance(description, str) or not 1 <= len(description.strip()) <= 180:
            raise ValueError("请输入 1–180 字的非敏感画面描述。")
        data = self.send(self.key, {
            "model": MODEL, "prompt": STYLE + description.strip(), "n": 1,
            "size": "1024x1024", "response_format": "b64_json",
        })
        try:
            images = data["data"]
            if not isinstance(images, list) or len(images) != 1:
                raise ValueError
            encoded = images[0]["b64_json"]
            if not isinstance(encoded, str) or len(encoded) > MAX_RESPONSE:
                raise ValueError
            raw = base64.b64decode(encoded, validate=True)
            mime, width, height = inspect_image(raw)
        except (KeyError, TypeError, IndexError, ValueError, binascii.Error):
            raise CloudError(502, "图片模型未返回可用的单张 PNG/JPEG 内嵌图片。") from None
        return {"model": MODEL, "mime": mime, "base64": base64.b64encode(raw).decode("ascii"),
                "width": width, "height": height, "source": "AI 生成"}
