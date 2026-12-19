"""仅用自拟虚构单元格生成可下载的 XLSX 演示表格。"""
from decimal import Decimal
from functools import lru_cache
from io import BytesIO
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


PROJECT = "江岸春日市集导视物料"
ALT_PROJECT = "春野展陈（虚构）"
TAX_RATE = Decimal("0.06")
POINT_HEADERS = ("点位编号", "点位名称", "物料编号", "物料名称", "宽（mm）",
                 "高（mm）", "制作数量", "计价单位")
PRICE_HEADERS = ("物料编号", "物料名称", "单位", "未税单价（元）", "计价方式", "制作规格")
MATERIALS = (
    ("M01", "户外喷绘布", "㎡", 42, "户外喷绘，四边打孔"),
    ("M02", "双面导视立牌", "套", 185, "双面画面，含金属底座"),
    ("M03", "高清写真板", "㎡", 68, "写真覆哑膜，裱轻质板"),
    ("M04", "防滑地贴", "㎡", 55, "可移背胶，覆防滑膜"),
    ("M05", "桌面台卡", "个", Decimal("18.5"), "双面插页，含透明支架"),
    ("M06", "活动手册", "本", Decimal("6.8"), "A5 彩印，骑马订"),
)
POINTS = (
    ("A01", "主入口门头", "M01", 6200, 1800, 1, "门头整幅画面"),
    ("A02", "入口分流区", "M02", None, None, 4, "每条通道一套"),
    ("B01", "市集展位", "M03", 900, 1200, 12, "每个展位一块"),
    ("B02", "主通道", "M04", 600, 400, 24, "沿通道双向引导"),
    ("C01", "文创摊位", "M05", None, None, 36, "每张展桌一个"),
    ("C02", "咨询服务台", "M06", None, None, 300, "咨询台统一发放"),
)


def template(name, title, metadata, secondary, note, headers, rows):
    """固定模板从 B 列填写，第八行是表头。"""
    return {
        2: ("B", (title,)),
        3: ("B", (name, None, None, "虚构样例，AI 辅助拟制")),
        5: ("B", metadata),
        6: ("B", secondary),
        7: ("B", (note,)),
        8: ("B", headers),
        **{i: ("B", row) for i, row in enumerate(rows, 9)},
    }


def demo_sheets(filename):
    prices = {m[0]: m for m in MATERIALS}
    point_rows = []
    for point_id, place, mid, width, height, amount, note in POINTS:
        _, name, unit, _, _ = prices[mid]
        point_rows.append((point_id, place, mid, name, width, height, amount, unit, note))
    if filename == "示例报价单.xlsx":
        quote = template(
            "报价单", "江岸春日市集物料报价单（待核算）",
            ("项目名称", PROJECT, None, None, None, "报价税点", TAX_RATE),
            ("原单大写", None, None, "税额（元）", None, "含税额（元）", None),
            "报价单价留空时，网页按物料编号从价格表取价。按件计价的物料无需填写宽高。",
            (*POINT_HEADERS, "报价单价（元）"), [r[:-1] for r in point_rows],
        )
        points = template(
            "点位清单", "江岸春日市集点位布置需求",
            ("项目名称", PROJECT), ("尺寸依据", "按物料成品的单幅净尺寸填写，数量另计。"),
            "虚构场地布置要求。用点位编号核对漏项，按宽、高和数量复核报价。",
            (*POINT_HEADERS, "布置要求"), point_rows,
        )
        return (("报价单", quote), ("点位清单", points))
    if filename == "物料价格表.xlsx":
        rows = [(mid, name, unit, price, "按面积" if unit == "㎡" else "按数量", note)
                for mid, name, unit, price, note in MATERIALS]
        price = template(
            "价格表", "江岸春日市集物料价格表",
            ("适用项目", PROJECT, "基准税点", TAX_RATE),
            ("费用范围", "单价含物料制作，运输及现场搭建另计。"),
            "虚构的人民币未税价。面积按平方米计，套、个和本按数量计。",
            PRICE_HEADERS, rows,
        )
        return (("价格表", price),)
    if filename == "春野布展申请.xlsx":
        return (("采购申报明细", {
            1: ("A", ("春野布展申请 / 待核算",)),
            2: ("A", ("虚构样例，AI 辅助拟制。尺寸为单幅净宽高，空白单价待查。",)),
            3: ("A", ("项目名称", ALT_PROJECT, None, "税点", TAX_RATE)),
            5: ("A", ("安装区域", "品名", "订购数量", "成品尺寸(cm)", "本次单价", "制作说明")),
            6: ("A", ("东门", "喷绘布", 2, "250×100", 40, "四边打孔")),
            7: ("A", ("入口", "立牌", 3, None, None, "含底座")),
        }),)
    if filename == "春野制作价目.xlsx":
        return (("供应价目", {
            1: ("A", ("春野制作价目 / 未税单价",)),
            2: ("A", ("虚构样例，AI 辅助拟制。按商品名称查价，面积按平方米计。",)),
            3: ("A", ("项目名称", ALT_PROJECT, "税率", TAX_RATE)),
            6: ("A", ("计量单位", "商品名称", "结算单价", "类别")),
            7: ("A", ("平方米", "喷绘布", 42, "画面输出")),
            8: ("A", ("套", "立牌", 120, "陈列制作")),
        }),)
    raise KeyError(filename)


SHEET_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
OFFICE_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PACKAGE_NS = "http://schemas.openxmlformats.org/package/2006/relationships"
CONTENT_NS = "http://schemas.openxmlformats.org/package/2006/content-types"
PREFIX = '<?xml version="1.0" encoding="UTF-8"?>'


def cell_xml(ref, value):
    if isinstance(value, str):
        return f'<c r="{ref}" t="inlineStr"><is><t>{escape(value)}</t></is></c>'
    style = ' s="1"' if value == TAX_RATE else ""
    return f'<c r="{ref}"{style}><v>{value}</v></c>'


def worksheet_xml(rows):
    rendered = []
    for index, (start, values) in sorted(rows.items()):
        cells = "".join(cell_xml(f"{chr(ord(start) + i)}{index}", value)
                        for i, value in enumerate(values) if value is not None)
        rendered.append(f'<row r="{index}">{cells}</row>')
    return f'<worksheet xmlns="{SHEET_NS}"><sheetData>{"".join(rendered)}</sheetData></worksheet>'


STYLES = f"""<styleSheet xmlns="{SHEET_NS}">
<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="9" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>"""


def relationship_xml(items):
    links = "".join(f'<Relationship Id="rId{i}" Type="{OFFICE_NS}/{kind}" Target="{target}"/>'
                    for i, (kind, target) in enumerate(items, 1))
    return f'<Relationships xmlns="{PACKAGE_NS}">{links}</Relationships>'


@lru_cache(maxsize=4)
def workbook(filename):
    """返回带工作表、单元格和基础税率格式的工作簿，不写入磁盘。"""
    sheets = demo_sheets(filename)
    parts = {
        "_rels/.rels": relationship_xml([("officeDocument", "xl/workbook.xml")]),
        "xl/styles.xml": STYLES,
    }
    tabs, sheet_links, types = [], [], []
    kind = "application/vnd.openxmlformats-officedocument.spreadsheetml."
    for i, (name, rows) in enumerate(sheets, 1):
        target = f"worksheets/sheet{i}.xml"
        parts["xl/" + target] = worksheet_xml(rows)
        tabs.append(f'<sheet name="{escape(name)}" sheetId="{i}" r:id="rId{i}"/>')
        sheet_links.append(("worksheet", target))
        types.append(f'<Override PartName="/xl/{target}" ContentType="{kind}worksheet+xml"/>')
    parts["xl/workbook.xml"] = (f'<workbook xmlns="{SHEET_NS}" xmlns:r="{OFFICE_NS}">'
                                f'<sheets>{"".join(tabs)}</sheets></workbook>')
    parts["xl/_rels/workbook.xml.rels"] = relationship_xml([*sheet_links, ("styles", "styles.xml")])
    parts["[Content_Types].xml"] = (
        f'<Types xmlns="{CONTENT_NS}">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        f'<Override PartName="/xl/workbook.xml" ContentType="{kind}sheet.main+xml"/>'
        f'<Override PartName="/xl/styles.xml" ContentType="{kind}styles+xml"/>'
        f'{"".join(types)}</Types>')
    buffer = BytesIO()
    with ZipFile(buffer, "w", compression=ZIP_DEFLATED) as archive:
        for name, xml in sorted(parts.items()):
            archive.writestr(ZipInfo(name), (PREFIX + xml).encode("utf-8"), compress_type=ZIP_DEFLATED)
    return buffer.getvalue()
