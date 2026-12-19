"""Non-destructive JPEG segment inspection and additive XMP declaration."""
import json
import struct
from xml.etree import ElementTree as ET

APP1 = b"http://ns.adobe.com/xap/1.0/\x00"
SOF = {0xC0, 0xC1, 0xC2}


def segments(data, max_pixels):
    """Walk the JPEG marker stream including later scans of progressive images."""
    if not data.startswith(b"\xff\xd8"):
        raise ValueError("请选择 PNG 或 JPEG")
    pos = 2
    size = None
    scan = False
    count = 0
    while pos < len(data):
        if data[pos] != 255:
            raise ValueError("JPEG 段标记无效")
        while pos < len(data) and data[pos] == 255:
            pos += 1
        if pos >= len(data):
            break
        marker = data[pos]
        pos += 1
        if marker == 0xD9 and size and scan and pos == len(data):
            yield "size", size
            return
        if marker in (0, 1, 0xD8, 0xD9) or pos+2 > len(data):
            raise ValueError("JPEG 文件结构异常")
        length = int.from_bytes(data[pos:pos+2], "big")
        count += 1
        if count > 4096 or length < 2 or pos+length > len(data):
            raise ValueError("JPEG 段长度或数量异常")
        block = data[pos+2:pos+length]
        pos += length
        if marker in SOF:
            if size or len(block) < 6:
                raise ValueError("JPEG 尺寸声明异常")
            height, width = struct.unpack_from(">HH", block, 1)
            if not width or not height or width*height > max_pixels:
                raise ValueError("JPEG 尺寸异常或超过 1600 万像素")
            size = width, height
        elif marker == 0xDA:
            scan = True
            while pos < len(data):
                pos = data.find(b"\xff", pos)
                if pos < 0 or pos+1 >= len(data):
                    raise ValueError("JPEG 扫描数据损坏")
                code = data[pos+1]
                if not (code == 0 or 0xD0 <= code <= 0xD7):
                    break
                pos += 2
        elif marker in (0xE1, 0xEB, 0xED, 0xFE):
            yield marker, block
    raise ValueError("JPEG 缺少有效的文件尾")


def xmp_value(raw):
    """Read an AIGC property from either an RDF element or attribute."""
    if b"<!DOCTYPE" in raw.upper() or b"<!ENTITY" in raw.upper() or b"\0" in raw:
        return None
    try:
        xml = ET.fromstring(raw)
    except (ET.ParseError, ValueError, LookupError):
        return None
    values = []
    for element in xml.iter():
        for name, value in [(element.tag, element.text), *element.attrib.items()]:
            if name.split("}")[-1].upper() == "AIGC" and value:
                values.append(value.strip())
    return values[0] if len(values)==1 else None


def jpeg_info(data, max_pixels):
    fields = []
    for marker, raw in segments(data, max_pixels):
        if marker == "size":
            return fields, *raw
        if marker == 0xE1 and raw.startswith(APP1):
            fields.append((b"XMP ",raw[len(APP1):],None))
        elif marker == 0xE1 and raw.startswith(b"Exif\0\0"):
            fields.append((b"eXIf",raw[6:],None))
        elif marker == 0xFE:
            fields.append((b"JPEG",raw,None))
        else:
            fields.append((b"APP?",b"",None))
    raise ValueError("JPEG 解析失败")


def jpeg_append(data, declaration):
    xml = ET.Element("x:xmpmeta", {"xmlns:x":"adobe:ns:meta/"})
    rdf = ET.SubElement(xml,"rdf:RDF",{"xmlns:rdf":"http://www.w3.org/1999/02/22-rdf-syntax-ns#"})
    desc = ET.SubElement(rdf,"rdf:Description",{"rdf:about":"","xmlns:saig":"urn:saig:25:demo/"})
    ET.SubElement(desc,"saig:AIGC").text = json.dumps(declaration,ensure_ascii=False)
    body = APP1 + ET.tostring(xml, encoding="utf-8")
    segment = b"\xff\xe1" + struct.pack(">H", len(body)+2) + body
    # Keep a leading JFIF APP0 immediately after SOI.
    pos = 4+int.from_bytes(data[4:6],"big") if data[2:4]==b"\xff\xe0" else 2
    return data[:pos]+segment+data[pos:], pos, len(segment)
