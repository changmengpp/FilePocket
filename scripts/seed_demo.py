#!/usr/bin/env python3
"""
KuraDocs 示例资料库生成器（开发/维护用，不参与运行时）。

示例文档全部由本项目原创，发布时以 CC0 提供。运行：
    python scripts/seed_demo.py

依赖：python-docx, python-pptx, openpyxl, Pillow, reportlab
应用打包本身不需要 Python，示例文件已随仓库提供。
"""
from __future__ import annotations

import csv
import json
import math
import random
from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt, RGBColor, Cm
from PIL import Image, ImageDraw, ImageFilter
from pptx import Presentation
from pptx.dml.color import RGBColor as PptxRGB
from pptx.enum.text import PP_ALIGN
from pptx.util import Inches, Pt as PptxPt
from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.styles import Alignment, Font, PatternFill, Border, Side
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

ROOT = Path(__file__).resolve().parent.parent / "resources" / "sample-library"
INK = RGBColor(0x22, 0x28, 0x22)
MUTED = RGBColor(0x6A, 0x70, 0x68)
ACCENT = RGBColor(0xD9, 0x5F, 0x3D)


def ensure(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def style_doc(doc: Document) -> None:
    normal = doc.styles["Normal"]
    normal.font.name = "Microsoft YaHei"
    normal.font.size = Pt(10.5)
    normal.font.color.rgb = INK
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.45
    for level, size in ((1, 20), (2, 14), (3, 11.5)):
        style = doc.styles[f"Heading {level}"]
        style.font.name = "Microsoft YaHei"
        style.font.size = Pt(size)
        style.font.bold = True
        style.font.color.rgb = INK
        style.paragraph_format.space_before = Pt(14 if level == 1 else 10)
        style.paragraph_format.space_after = Pt(6)


def heading(doc: Document, text: str, level: int = 1) -> None:
    doc.add_heading(text, level=level)


def para(doc: Document, text: str, bold: bool = False, color: RGBColor | None = None) -> None:
    p = doc.add_paragraph()
    run = p.add_run(text)
    run.bold = bold
    if color:
        run.font.color.rgb = color


def bullet(doc: Document, text: str) -> None:
    doc.add_paragraph(text, style="List Bullet")


def make_experiment_report() -> None:
    doc = Document()
    style_doc(doc)
    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = title.add_run("基于卷积神经网络的图像分类实验报告")
    run.bold = True
    run.font.size = Pt(24)
    run.font.color.rgb = INK

    meta = doc.add_table(rows=4, cols=2)
    meta.style = "Light List Accent 1"
    meta.autofit = True
    rows = [
        ("实验课程", "深度学习导论 / 2024 秋季"),
        ("实验者", "KuraDocs Demo"),
        ("实验日期", "2024-11-18"),
        ("实验环境", "Python 3.11 · PyTorch 2.4 · RTX 4060"),
    ]
    for row, (key, value) in zip(meta.rows, rows):
        row.cells[0].text = key
        row.cells[1].text = value
        row.cells[0].paragraphs[0].runs[0].font.bold = True
    doc.add_paragraph()

    heading(doc, "1. 实验目的")
    para(doc, "本实验使用卷积神经网络（CNN）完成 CIFAR-10 数据集的十分类任务，比较基础 CNN、ResNet-18 与数据增强策略对泛化能力的影响，并记录训练过程中的损失与准确率变化。")

    heading(doc, "2. 数据集与预处理")
    bullet(doc, "CIFAR-10：共 60,000 张 32×32 彩色图像，训练集 50,000 张，测试集 10,000 张。")
    bullet(doc, "归一化：按通道计算均值与标准差；训练集使用随机裁剪与水平翻转。")
    bullet(doc, "验证策略：从训练集分层抽取 5,000 张作为验证集，固定随机种子 42。")

    heading(doc, "3. 模型结构")
    para(doc, "基础 CNN 包含 3 个卷积块，每个卷积块由 Conv2d、BatchNorm、ReLU 与 MaxPool 组成，最后接全局平均池化与全连接层。ResNet-18 使用 ImageNet 预训练权重，并替换最后一层分类头。")

    table = doc.add_table(rows=4, cols=4)
    table.style = "Light Grid Accent 1"
    headers = ["模型", "参数量", "测试准确率", "训练耗时"]
    values = [
        ["Basic CNN", "0.42 M", "78.6%", "12 min"],
        ["Basic CNN + Aug", "0.42 M", "83.1%", "14 min"],
        ["ResNet-18 (pretrained)", "11.2 M", "94.3%", "31 min"],
    ]
    for i, text in enumerate(headers):
        table.rows[0].cells[i].text = text
        table.rows[0].cells[i].paragraphs[0].runs[0].font.bold = True
    for r, row_values in enumerate(values, start=1):
        for c, value in enumerate(row_values):
            table.rows[r].cells[c].text = value

    heading(doc, "4. 结果分析")
    para(doc, "数据增强显著降低了基础 CNN 的训练/验证准确率差距，验证集准确率提升约 4.5 个百分点。预训练 ResNet-18 在收敛速度和最终精度上均明显占优，但推理延迟约为基础模型的 3.2 倍。")
    para(doc, "混淆矩阵显示，猫与狗、鸟与飞机的混淆仍然最多。后续可以尝试 CutMix、标签平滑与余弦退火学习率。")

    heading(doc, "5. 结论")
    para(doc, "对于小规模图像分类任务，迁移学习是性价比最高的方案；如果部署在边缘设备，需要在精度与延迟之间重新权衡模型规模。实验代码与日志已归档在项目目录，可复现全部结果。")
    doc.save(ensure(ROOT / "研究" / "实验报告_深度学习图像分类.docx"))


def make_react_doc() -> None:
    doc = Document()
    style_doc(doc)
    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = title.add_run("React 组件设计规范")
    run.bold = True
    run.font.size = Pt(24)
    run.font.color.rgb = INK
    para(doc, "版本 2.3 · 前端工程组 · 适用范围：KuraDocs 桌面端与内部管理台", color=MUTED)

    heading(doc, "1. 设计原则")
    para(doc, "组件应当可预测、可组合、可访问。优先使用语义化 HTML，只有在确实需要复杂交互时才引入抽象。设计系统不是限制，而是让团队把注意力放在信息结构上。")
    for text in [
        "单一职责：一个组件只解决一个清晰的界面问题。",
        "受控优先：表单组件默认受控，减少隐藏状态。",
        "可访问性：键盘可操作、焦点可见、ARIA 属性准确。",
        "无副作用渲染：渲染阶段不发起请求，不写入 localStorage。",
    ]:
        bullet(doc, text)

    heading(doc, "2. 组件分层")
    para(doc, "把组件分为基础层（Button、Tag、Input）、组合层（Toolbar、TagBoard）和业务层（FileCard、PreviewPane）。基础层不允许依赖业务数据类型，组合层尽量只接收渲染所需的最小属性。")

    table = doc.add_table(rows=4, cols=3)
    table.style = "Light Grid Accent 1"
    table.rows[0].cells[0].text = "层级"
    table.rows[0].cells[1].text = "职责"
    table.rows[0].cells[2].text = "依赖"
    for cell in table.rows[0].cells:
        cell.paragraphs[0].runs[0].font.bold = True
    data = [
        ("基础层", "视觉原子、交互状态", "CSS tokens"),
        ("组合层", "布局与交互编排", "基础层"),
        ("业务层", "数据获取与页面状态", "组合层 + 领域模型"),
    ]
    for r, row in enumerate(data, start=1):
        for c, value in enumerate(row):
            table.rows[r].cells[c].text = value

    heading(doc, "3. 标签墙交互")
    para(doc, "标签使用横向流式布局：默认单行横向滚动，展开后自动换行。每个标签必须有可读的文字，不依赖颜色区分含义。选中态使用填充色 + 对比文字，同时保留 aria-pressed。")
    bullet(doc, "同一分类的标签按使用频率降序排列。")
    bullet(doc, "标签块点击只做筛选，不直接编辑；编辑行为放在显式的编辑按钮中。")
    bullet(doc, "标签数量超过 12 个时提供折叠与展开全部，避免挤压主要信息。")

    heading(doc, "4. 状态管理约定")
    para(doc, "页面级筛选状态提升到路由层，组件内部只保留纯 UI 状态。异步请求必须有取消标记，避免切换文件后旧请求覆盖新内容。对用户可见的错误需要提供下一步动作，而不只是报错文本。")

    heading(doc, "5. 代码审查清单")
    for text in [
        "组件是否可以在不依赖父组件内部状态的情况下独立渲染？",
        "是否存在不必要的 useEffect？",
        "交互元素是否有 hover、focus-visible 与 disabled 状态？",
        "长文本、空数据、加载失败是否有明确布局？",
    ]:
        bullet(doc, text)
    doc.save(ensure(ROOT / "技术" / "React组件设计规范.docx"))


def make_contract_pdf() -> None:
    font_path = Path("C:/Windows/Fonts/simhei.ttf")
    if font_path.exists():
        pdfmetrics.registerFont(TTFont("CN", str(font_path)))
        font_name = "CN"
    else:
        font_name = "Helvetica"
    title_style = ParagraphStyle("title", fontName=font_name, fontSize=21, leading=28, spaceAfter=10, textColor="#20251f")
    h_style = ParagraphStyle("h", fontName=font_name, fontSize=12.5, leading=20, spaceBefore=12, spaceAfter=5, textColor="#20251f")
    body_style = ParagraphStyle("body", fontName=font_name, fontSize=9.5, leading=17, spaceAfter=4, textColor="#3d433c")
    muted_style = ParagraphStyle("muted", fontName=font_name, fontSize=8.5, leading=14, textColor="#7c827a")

    path = ensure(ROOT / "合同" / "房屋租赁合同_2024.pdf")
    doc = SimpleDocTemplate(str(path), pagesize=A4, rightMargin=22 * mm, leftMargin=22 * mm, topMargin=20 * mm, bottomMargin=20 * mm)
    story = [
        Paragraph("房屋租赁合同", title_style),
        Paragraph("合同编号：KURA-LEASE-2024-0118", muted_style),
        Spacer(1, 8 * mm),
        Paragraph("甲方（出租人）：林予安", body_style),
        Paragraph("乙方（承租人）：陈知夏", body_style),
        Paragraph("丙方（居间方）：Kura 城市居住服务中心", body_style),
        Paragraph("根据《中华人民共和国民法典》及相关法律法规，三方在平等、自愿、协商一致的基础上，就房屋租赁事宜达成如下协议。", body_style),
        Paragraph("第一条 租赁房屋", h_style),
        Paragraph("1.1 房屋坐落于杭州市西湖区云栖路 88 号 3 幢 1202 室，建筑面积 89.6 平方米，用途为居住。", body_style),
        Paragraph("1.2 甲方保证对房屋拥有合法出租权，房屋不存在查封、抵押影响租赁的情形。", body_style),
        Paragraph("第二条 租赁期限", h_style),
        Paragraph("2.1 租赁期限自 2024 年 3 月 1 日起至 2025 年 2 月 28 日止。", body_style),
        Paragraph("2.2 租赁期满，乙方享有同等条件下的优先续租权，应于期满前 30 日书面提出。", body_style),
        Paragraph("第三条 租金与押金", h_style),
        Paragraph("3.1 月租金为人民币 6,800 元（大写：陆仟捌佰元整），押一付三。", body_style),
        Paragraph("3.2 押金为人民币 6,800 元，用于担保乙方履行合同义务。租赁期满且无违约、无欠费、房屋及设施无损坏的，甲方应于 7 个工作日内无息退还。", body_style),
        Paragraph("3.3 租金支付日为每季度首月 5 日前，逾期每日按应付金额的万分之五支付违约金。", body_style),
        Paragraph("第四条 房屋使用与维修", h_style),
        Paragraph("4.1 乙方应合理使用房屋及设施，不得擅自改变房屋结构或转租。", body_style),
        Paragraph("4.2 自然损耗及主体结构维修由甲方负责；因乙方使用不当造成的损坏由乙方负责修复或赔偿。", body_style),
        Paragraph("第五条 合同解除", h_style),
        Paragraph("5.1 乙方提前退租应提前 30 日书面通知，押金作为违约金不予退还，双方另有约定的除外。", body_style),
        Paragraph("5.2 甲方未按约定交付房屋或房屋存在重大安全隐患的，乙方有权解除合同并要求退还押金及未实际居住期间租金。", body_style),
        Paragraph("第六条 争议解决", h_style),
        Paragraph("因本合同发生的争议，三方应友好协商；协商不成的，提交房屋所在地人民法院诉讼解决。", body_style),
        Spacer(1, 9 * mm),
        Paragraph("甲方签字：__________________        乙方签字：__________________", body_style),
        Paragraph("签署日期：2024 年 2 月 20 日", body_style),
        PageBreak(),
        Paragraph("附件一：房屋交接清单", h_style),
        Paragraph("本附件用于记录交房时的设施状态与读数，退租时逐项核对。", body_style),
    ]
    rows = [
        ["项目", "品牌 / 型号", "数量", "交接状态"],
        ["空调", "格力 KFR-35GW", "2", "正常"],
        ["冰箱", "海尔 BCD-452", "1", "正常，门封轻微磨损"],
        ["洗衣机", "小天鹅 TG100", "1", "正常"],
        ["热水器", "林内 16L", "1", "正常"],
        ["燃气表读数", "—", "—", "1,286 m³"],
        ["电表读数", "—", "—", "4,320 kWh"],
        ["水表读数", "—", "—", "218 t"],
    ]
    table = Table(rows, colWidths=[38 * mm, 58 * mm, 22 * mm, 46 * mm])
    table.setStyle(
        TableStyle(
            [
                ("FONTNAME", (0, 0), (-1, -1), font_name),
                ("FONTSIZE", (0, 0), (-1, -1), 8.8),
                ("TEXTCOLOR", (0, 0), (-1, -1), "#3d433c"),
                ("BACKGROUND", (0, 0), (-1, 0), "#f0eadf"),
                ("GRID", (0, 0), (-1, -1), 0.5, "#ddd3c4"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    story.append(Spacer(1, 5 * mm))
    story.append(table)
    story.append(Spacer(1, 8 * mm))
    story.append(Paragraph("风险提示：押金退还应以书面交接单为准；建议双方在交房与退租时共同拍照留档，并核对水电燃气欠费。", muted_style))
    doc.build(story)


def make_finance_xlsx() -> None:
    wb = Workbook()
    ws = wb.active
    ws.title = "季度汇总"
    ws.sheet_view.showGridLines = False
    ws.merge_cells("A1:F1")
    ws["A1"] = "KuraDocs 2024 季度财务分析"
    ws["A1"].font = Font(name="Microsoft YaHei", size=16, bold=True, color="20251F")
    ws["A1"].alignment = Alignment(vertical="center")
    ws.row_dimensions[1].height = 34
    ws["A2"] = "单位：万元 · 数据为示例，仅用于产品演示"
    ws["A2"].font = Font(name="Microsoft YaHei", size=9, color="8A8F85")

    headers = ["季度", "营业收入", "营业成本", "毛利润", "毛利率", "运营费用"]
    values = [
        ["Q1", 128.4, 72.6, 55.8, 0.4346, 31.2],
        ["Q2", 156.8, 84.1, 72.7, 0.4636, 35.8],
        ["Q3", 181.2, 93.5, 87.7, 0.4840, 39.6],
        ["Q4", 214.6, 106.8, 107.8, 0.5023, 44.1],
    ]
    for c, header in enumerate(headers, start=1):
        cell = ws.cell(row=4, column=c, value=header)
        cell.font = Font(name="Microsoft YaHei", size=10, bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="2F6F4F")
        cell.alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[4].height = 26
    for r, row in enumerate(values, start=5):
        for c, value in enumerate(row, start=1):
            cell = ws.cell(row=r, column=c, value=value)
            cell.font = Font(name="Microsoft YaHei", size=10)
            if c == 5:
                cell.number_format = "0.0%"
            elif c > 1:
                cell.number_format = "#,##0.0"
            cell.fill = PatternFill("solid", fgColor="FBF7EF" if r % 2 == 0 else "FFFFFF")
            cell.border = Border(bottom=Side(style="hair", color="E2DACB"))
    for c in range(1, 7):
        ws.column_dimensions[chr(64 + c)].width = 14 if c > 1 else 10

    chart = BarChart()
    chart.type = "col"
    chart.style = 10
    chart.title = "季度收入与毛利润"
    chart.y_axis.title = "万元"
    chart.x_axis.title = "季度"
    data = Reference(ws, min_col=2, max_col=4, min_row=4, max_row=8)
    cats = Reference(ws, min_col=1, min_row=5, max_row=8)
    chart.add_data(data, titles_from_data=True)
    chart.set_categories(cats)
    chart.height = 8
    chart.width = 17
    ws.add_chart(chart, "A11")

    ws2 = wb.create_sheet("费用明细")
    ws2.sheet_view.showGridLines = False
    detail_headers = ["科目", "Q1", "Q2", "Q3", "Q4", "年度合计"]
    detail = [
        ["人力成本", 18.6, 20.1, 22.4, 24.8, 85.9],
        ["市场推广", 5.2, 6.8, 7.1, 8.4, 27.5],
        ["云服务", 3.1, 3.4, 3.8, 4.2, 14.5],
        ["办公与差旅", 2.4, 2.7, 3.0, 3.2, 11.3],
        ["专业服务", 1.9, 2.8, 3.3, 3.5, 11.5],
    ]
    for c, header in enumerate(detail_headers, start=1):
        cell = ws2.cell(row=1, column=c, value=header)
        cell.font = Font(name="Microsoft YaHei", size=10, bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="D97706")
    for r, row in enumerate(detail, start=2):
        for c, value in enumerate(row, start=1):
            cell = ws2.cell(row=r, column=c, value=value)
            cell.font = Font(name="Microsoft YaHei", size=9.5)
            if c > 1:
                cell.number_format = "#,##0.0"
    ws2.column_dimensions["A"].width = 16
    for col in "BCDEF":
        ws2.column_dimensions[col].width = 12
    wb.save(ensure(ROOT / "财务" / "季度财务分析.xlsx"))


def make_pptx() -> None:
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank = prs.slide_layouts[6]
    bg = PptxRGB(0x14, 0x22, 0x1A)
    cream = PptxRGB(0xF7, 0xF1, 0xE4)
    coral = PptxRGB(0xE9, 0x78, 0x55)
    mint = PptxRGB(0x8F, 0xC4, 0xA8)
    muted = PptxRGB(0xA8, 0xB6, 0xAA)

    def add_bg(slide):
        fill = slide.background.fill
        fill.solid()
        fill.fore_color.rgb = bg
        shape = slide.shapes.add_shape(1, Inches(9.8), Inches(-0.8), Inches(4.2), Inches(4.2))
        shape.fill.solid()
        shape.fill.fore_color.rgb = PptxRGB(0x1E, 0x30, 0x25)
        shape.line.fill.background()

    # cover
    s = prs.slides.add_slide(blank)
    add_bg(s)
    box = s.shapes.add_textbox(Inches(0.9), Inches(1.35), Inches(8.6), Inches(1.2))
    tf = box.text_frame
    tf.text = "KuraDocs"
    tf.paragraphs[0].font.size = PptxPt(46)
    tf.paragraphs[0].font.bold = True
    tf.paragraphs[0].font.color.rgb = cream
    sub = s.shapes.add_textbox(Inches(0.95), Inches(2.45), Inches(7.4), Inches(1.2))
    sub.text_frame.text = "把散落的文件，变成一座可检索的库。"
    sub.text_frame.paragraphs[0].font.size = PptxPt(24)
    sub.text_frame.paragraphs[0].font.color.rgb = coral
    kicker = s.shapes.add_textbox(Inches(0.95), Inches(0.85), Inches(5), Inches(0.4))
    kicker.text_frame.text = "LOCAL-FIRST DOCUMENT LIBRARY · 2024"
    kicker.text_frame.paragraphs[0].font.size = PptxPt(11)
    kicker.text_frame.paragraphs[0].font.color.rgb = mint
    note = s.shapes.add_textbox(Inches(0.95), Inches(6.3), Inches(8), Inches(0.5))
    note.text_frame.text = "产品发布会 · 内部预览版 · 数据仅用于演示"
    note.text_frame.paragraphs[0].font.size = PptxPt(10)
    note.text_frame.paragraphs[0].font.color.rgb = muted

    # problem
    s = prs.slides.add_slide(blank)
    add_bg(s)
    head = s.shapes.add_textbox(Inches(0.9), Inches(0.8), Inches(9), Inches(0.7))
    head.text_frame.text = "文件越来越多，工作却越来越难找。"
    head.text_frame.paragraphs[0].font.size = PptxPt(28)
    head.text_frame.paragraphs[0].font.bold = True
    head.text_frame.paragraphs[0].font.color.rgb = cream
    body = s.shapes.add_textbox(Inches(1.0), Inches(2.0), Inches(10.6), Inches(3.5))
    tf = body.text_frame
    tf.word_wrap = True
    lines = [
        ("下载目录是一座黑箱", "文件名、版本号、日期混在一起。"),
        ("标签散落在不同工具", "文件夹结构无法表达“合同 + 2024 + 风险审查”。"),
        ("云端工具要求上传", "敏感合同和实验数据不应该离开设备。"),
    ]
    for i, (title, desc) in enumerate(lines):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        run = p.add_run()
        run.text = title
        run.font.size = PptxPt(20)
        run.font.bold = True
        run.font.color.rgb = coral if i == 1 else cream
        p2 = tf.add_paragraph()
        run2 = p2.add_run()
        run2.text = desc
        run2.font.size = PptxPt(14)
        run2.font.color.rgb = muted
        p2.space_after = PptxPt(18)

    # solution
    s = prs.slides.add_slide(blank)
    add_bg(s)
    head = s.shapes.add_textbox(Inches(0.9), Inches(0.8), Inches(9), Inches(0.7))
    head.text_frame.text = "本地优先，标签驱动。"
    head.text_frame.paragraphs[0].font.size = PptxPt(30)
    head.text_frame.paragraphs[0].font.bold = True
    head.text_frame.paragraphs[0].font.color.rgb = cream
    cards = [
        ("01", "文件不锁库", "原文件留在磁盘，索引可丢弃。", mint),
        ("02", "标签墙", "多维标签横向流式排布，一点即筛。", coral),
        ("03", "智能预览", "PDF / Office / 代码 / 图片本地解析。", PptxRGB(0xC9, 0xB8, 0xFF)),
    ]
    for i, (num, title, desc, color) in enumerate(cards):
        left = Inches(0.9 + i * 4.05)
        card = s.shapes.add_shape(5, left, Inches(2.2), Inches(3.65), Inches(3.3))
        card.fill.solid()
        card.fill.fore_color.rgb = PptxRGB(0x1C, 0x2A, 0x21)
        card.line.color.rgb = PptxRGB(0x2E, 0x40, 0x33)
        card.text_frame.text = num
        card.text_frame.paragraphs[0].font.size = PptxPt(15)
        card.text_frame.paragraphs[0].font.color.rgb = color
        t = s.shapes.add_textbox(left + Inches(0.3), Inches(2.65), Inches(3.05), Inches(0.5))
        t.text_frame.text = title
        t.text_frame.paragraphs[0].font.size = PptxPt(21)
        t.text_frame.paragraphs[0].font.bold = True
        t.text_frame.paragraphs[0].font.color.rgb = cream
        d = s.shapes.add_textbox(left + Inches(0.3), Inches(3.3), Inches(3.0), Inches(1.2))
        d.text_frame.word_wrap = True
        d.text_frame.text = desc
        d.text_frame.paragraphs[0].font.size = PptxPt(13)
        d.text_frame.paragraphs[0].font.color.rgb = muted

    # roadmap
    s = prs.slides.add_slide(blank)
    add_bg(s)
    head = s.shapes.add_textbox(Inches(0.9), Inches(0.8), Inches(10), Inches(0.7))
    head.text_frame.text = "路线图：从可检索，到可自动整理。"
    head.text_frame.paragraphs[0].font.size = PptxPt(28)
    head.text_frame.paragraphs[0].font.bold = True
    head.text_frame.paragraphs[0].font.color.rgb = cream
    roadmap = [
        ("v0.1", "本地索引 + 标签墙 + 预览", "现在", coral),
        ("v0.2", "文件夹监控 + 批量 AI 标签", "下一版本", mint),
        ("v0.3", "语义搜索 + 本地 Ollama", "探索中", PptxRGB(0xC9, 0xB8, 0xFF)),
    ]
    for i, (version, desc, status, color) in enumerate(roadmap):
        top = Inches(1.9 + i * 1.45)
        label = s.shapes.add_textbox(Inches(0.95), top, Inches(1.2), Inches(0.4))
        label.text_frame.text = version
        label.text_frame.paragraphs[0].font.size = PptxPt(16)
        label.text_frame.paragraphs[0].font.bold = True
        label.text_frame.paragraphs[0].font.color.rgb = color
        d = s.shapes.add_textbox(Inches(2.2), top - Inches(0.02), Inches(7.2), Inches(0.5))
        d.text_frame.text = desc
        d.text_frame.paragraphs[0].font.size = PptxPt(15)
        d.text_frame.paragraphs[0].font.color.rgb = cream
        st = s.shapes.add_textbox(Inches(9.6), top, Inches(2.5), Inches(0.4))
        st.text_frame.text = status
        st.text_frame.paragraphs[0].font.size = PptxPt(11)
        st.text_frame.paragraphs[0].font.color.rgb = muted
        line = s.shapes.add_shape(1, Inches(2.15), top + Inches(0.5), Inches(10.2), Inches(0.012))
        line.fill.solid()
        line.fill.fore_color.rgb = PptxRGB(0x35, 0x49, 0x3B)
        line.line.fill.background()
    prs.save(ensure(ROOT / "产品" / "产品发布会_Kura.pptx"))


def make_csv() -> None:
    rows = [
        ["发票代码", "发票号码", "开票日期", "供应商", "项目", "数量", "单价", "金额", "税额", "价税合计", "报销状态"],
        ["033002400111", "88412001", "2024-03-06", "杭州晨光办公用品有限公司", "A4 复印纸 80g", "12", "28.50", "342.00", "44.46", "386.46", "已报销"],
        ["033002400111", "88412002", "2024-03-06", "杭州晨光办公用品有限公司", "中性笔 0.5mm", "40", "3.20", "128.00", "16.64", "144.64", "已报销"],
        ["033002400112", "88412031", "2024-03-08", "浙江声学科技有限公司", "降噪耳机", "2", "899.00", "1798.00", "233.74", "2031.74", "待审批"],
        ["033002400112", "88412032", "2024-03-08", "浙江声学科技有限公司", "USB-C 扩展坞", "3", "329.00", "987.00", "128.31", "1115.31", "待审批"],
        ["033002400113", "88412110", "2024-03-11", "杭州云栖差旅服务有限公司", "高铁票（杭州-上海）", "2", "73.00", "146.00", "0.00", "146.00", "已报销"],
        ["033002400113", "88412111", "2024-03-11", "杭州云栖差旅服务有限公司", "住宿费（1 晚）", "1", "480.00", "480.00", "28.80", "508.80", "已报销"],
        ["033002400114", "88412155", "2024-03-15", "杭州墨白设计有限公司", "发布会视觉物料", "1", "12000.00", "12000.00", "720.00", "12720.00", "待审批"],
    ]
    path = ensure(ROOT / "财务" / "采购发票_办公设备.csv")
    with path.open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.writer(handle)
        writer.writerows(rows)


def make_learning_markdown() -> None:
    content = """# 英语六级备考笔记

> 目标：2024 年 12 月六级 550+。每天 90 分钟，分为词汇、听力、阅读、翻译四块。

## 一、词汇计划

- **核心词频 1800**：每天 60 个新词 + 前一天复习，使用间隔重复卡片。
- **熟词僻义**：重点整理 `address`、`bear`、`capital`、`subject` 等高频多义词。
- **写作替换**：把 `important` 换成 `crucial / pivotal / indispensable`，但要保证搭配自然。

| 周次 | 新词 | 复习 | 重点 |
| --- | --- | --- | --- |
| 第 1-2 周 | 840 | 每日 120 | 动词与介词搭配 |
| 第 3-4 周 | 960 | 每日 150 | 学术阅读词汇 |
| 第 5 周 | 0 | 全量 | 错题与写作模板 |

## 二、听力

1. 每天精听一篇真题讲座，先做题，再逐句听写。
2. 关注信号词：`however`、`therefore`、`in contrast`、`the key point is`。
3. 错题标注错误类型：没听到、同义替换、干扰项、走神。

## 三、阅读

- 选词填空先判断词性，再看上下文搭配。
- 长篇阅读先读题干，圈人名、数字、专有名词。
- 仔细阅读控制时间：每篇 9 分钟，先题干后原文。

## 四、翻译与写作

翻译常见结构：`not only ... but also`、`it is widely acknowledged that`、`play an increasingly important role in`。
写作准备三段式：现象引入、原因分析、建议总结。每周至少手写两篇并批改。

## 五、复盘

每周日记录：正确率、耗时、最薄弱的题型。不要只刷题，要把错误转化为下一次的训练目标。
"""
    (ensure(ROOT / "学习" / "英语六级备考笔记.md")).write_text(content, encoding="utf-8")


def make_math_markdown() -> None:
    content = r"""# 数学分析：极限与连续

## 1. 数列极限的 ε-N 定义

设 $\{a_n\}$ 为实数列。若存在实数 $A$，使得对任意 $\varepsilon > 0$，都存在正整数 $N$，当 $n > N$ 时恒有

$$|a_n - A| < \varepsilon,$$

则称数列 $\{a_n\}$ 收敛于 $A$，记作 $\lim_{n \\to \\infty} a_n = A$。

> 证明极限的关键不是“解出 N”，而是说明 N 的存在性。通常可以从不等式反向放缩。

## 2. 函数极限与连续性

函数 $f$ 在点 $x_0$ 连续，当且仅当

$$\lim_{x \\to x_0} f(x) = f(x_0).$$

等价地，对任意 $\varepsilon > 0$，存在 $\delta > 0$，当 $|x - x_0| < \delta$ 时，$|f(x) - f(x_0)| < \varepsilon$。

### 常见误区

- 连续并不推出可导；例如 $f(x)=|x|$ 在 0 处连续但不可导。
- 极限存在不要求函数在该点有定义。
- 左右极限都存在且相等，才是双侧极限存在的充要条件。

## 3. 典型证明

**命题**：若 $f$ 在闭区间 $[a,b]$ 上连续，则 $f$ 在 $[a,b]$ 上有界。

证明思路：反设 $f$ 无界，则存在点列 $x_n$ 使 $|f(x_n)| \\to \\infty$。由 Bolzano-Weierstrass 定理，存在收敛子列 $x_{n_k} \\to x_0 \\in [a,b]$。由连续性，$f(x_{n_k}) \\to f(x_0)$，与无界矛盾。

## 4. 复习清单

1. 用定义证明 $\lim (1 + 1/n)^n = e$ 的辅助不等式。
2. 连续函数的局部保号性与介值定理。
3. 一致连续与普通连续的区别。
4. 闭区间连续函数的最值定理。
"""
    (ensure(ROOT / "学习" / "数学分析_极限与连续.md")).write_text(content, encoding="utf-8")


def make_api_markdown() -> None:
    content = """# KuraDocs API 接口文档（内部同步服务）

Base URL: `http://127.0.0.1:8787/api/v1`

所有接口返回 JSON。除 `/health` 外，需要携带 `Authorization: Bearer <token>`。

## 鉴权

| Header | 说明 |
| --- | --- |
| Authorization | Bearer token，有效期 24 小时 |
| X-Client-Version | 客户端版本，便于兼容处理 |

## 文档列表

`GET /documents?limit=50&cursor=`

响应示例：

```json
{
  "items": [
    {"id": "doc_01", "name": "合同.pdf", "tags": ["合同", "2024"], "updated_at": 1710000000}
  ],
  "next_cursor": "eyJpZCI6ImRvY18wMSJ9"
}
```

## 更新标签

`PATCH /documents/{id}/tags`

```json
{"tags": ["合同", "风险审查"]}
```

服务端会做去重和长度校验；标签不会写回原始文件，只更新数据库关联。

## 全文搜索

`GET /search?q=押金`

搜索范围包括文件名、标签和正文摘要。结果按相关度与最近打开时间加权。

### 错误码

- `401` token 无效或过期
- `404` 文档不存在
- `409` 标签名冲突
- `429` 请求频率过高，响应头包含 `Retry-After`

> 数据库使用 WAL 模式，写操作串行化。索引服务不可用时应降级为文件名搜索，而不是阻塞上传。
"""
    (ensure(ROOT / "技术" / "API接口文档.md")).write_text(content, encoding="utf-8")


def make_meeting_txt() -> None:
    content = """会议纪要 · 项目 Kickoff
时间：2024-03-18 10:00-11:20
地点：云栖会议室 / 线上同步
参与：林予安（产品）、陈知夏（设计）、周叙（前端）、许承（后端）、沈栀（测试）

一、目标
Q2 发布 KuraDocs 0.2，完成本地索引、标签体系和 PDF/Office 预览，支持 Windows 便携版单文件运行。

二、里程碑
- 3/22：交互稿与标签墙视觉定稿（陈知夏）
- 3/29：索引服务 + 文件夹监控联调（许承）
- 4/12：预览模块完成 PDF / DOCX / XLSX / PPTX（周叙）
- 4/19：回收站与批量打包验收（沈栀）
- 4/26：打包 portable.exe，完成一次干净机器测试（林予安）

三、关键决策
1. 数据库只存索引和标签，绝不写入原文件目录。
2. 默认删除为软删除，只有用户显式选择才调用系统回收站。
3. AI 标签使用用户自己的 OpenAI 兼容 API，首版不内置本地模型。
4. 标签墙默认折叠为横向滚动，展开后自动换行。

四、风险与待办
- PPTX 预览对复杂动画支持有限，需要在界面明确提示“本地解析预览”。
- 文件夹监控在 OneDrive 占位文件上可能触发延迟，增加轮询开关。
- API Key 保存在 config.json，文档中必须提醒用户不要提交到 Git。
- 下次评审：3 月 25 日 15:00，带上可点击的标签墙 Demo。
"""
    (ensure(ROOT / "会议" / "会议纪要_项目Kickoff.txt")).write_text(content, encoding="utf-8")


def make_algorithm_py() -> None:
    content = '''"""
算法竞赛训练：动态规划专题
题目：0/1 背包、最长递增子序列、编辑距离
"""

from __future__ import annotations

from functools import lru_cache


def knapsack(weights: list[int], values: list[int], capacity: int) -> int:
    """0/1 背包：返回容量内可获得的最大价值。

    状态 dp[j] 表示容量 j 下的最大价值；倒序遍历避免同一物品被重复选取。
    时间复杂度 O(n * capacity)，空间复杂度 O(capacity)。
    """
    dp = [0] * (capacity + 1)
    for weight, value in zip(weights, values):
        for j in range(capacity, weight - 1, -1):
            dp[j] = max(dp[j], dp[j - weight] + value)
    return dp[capacity]


def longest_increasing_subsequence(nums: list[int]) -> int:
    """O(n log n) 的 LIS，tails[i] 表示长度为 i+1 的上升子序列的最小结尾。"""
    import bisect

    tails: list[int] = []
    for num in nums:
        index = bisect.bisect_left(tails, num)
        if index == len(tails):
            tails.append(num)
        else:
            tails[index] = num
    return len(tails)


@lru_cache(maxsize=None)
def edit_distance(a: str, b: str) -> int:
    """编辑距离：插入、删除、替换的代价均为 1。"""
    if not a:
        return len(b)
    if not b:
        return len(a)
    if a[0] == b[0]:
        return edit_distance(a[1:], b[1:])
    return 1 + min(
        edit_distance(a[1:], b),
        edit_distance(a, b[1:]),
        edit_distance(a[1:], b[1:]),
    )


def main() -> None:
    assert knapsack([1, 3, 4, 5], [1, 4, 5, 7], 7) == 9
    assert longest_increasing_subsequence([10, 9, 2, 5, 3, 7, 101, 18]) == 4
    assert edit_distance("kitten", "sitting") == 3
    print("all dynamic programming checks passed")


if __name__ == "__main__":
    main()
'''
    (ensure(ROOT / "代码" / "算法竞赛_动态规划.py")).write_text(content, encoding="utf-8")


def make_manual_markdown() -> None:
    content = """# KuraDocs 使用手册

KuraDocs 是一个本地优先的文档库：它不移动文件，只为你指定的文件夹建立索引、标签与全文搜索。

## 第一次使用

1. 点击「选择资料库文件夹」，选择一个已经存放文档的目录。
2. 等待右下角索引完成；文件会按后缀自动归类。
3. 打开「标签库」查看规则生成的标签，也可以新建自己的标签。
4. 在卡片详情页点击标签，会回到资料库并按标签筛选。

## 标签体系

- **主题**：文档在讲什么，例如合同、实验报告、会议。
- **学科**：数学、英语、人工智能等知识领域。
- **技术**：Python、React、SQL 等工具与语言。
- **项目 / 状态**：归属项目、待归档、重要等人工标签。

标签只保存在 `KuraData/kuradocs.db`，不会写入原文件。删除 KuraData 只会丢失索引，文档仍然完好。

## AI 标签

在设置中填写 OpenAI 兼容 API 的 Base URL、Key 和模型。开启 AI 后，可以在文件详情或批量选择中生成标签。请求只发送截断后的正文，最多约 12,000 字符；不会上传整个文件。你可以随时关闭此功能。

## 回收站

默认删除是「软件回收站」：只在数据库中标记，原文件仍在原路径。只有点击「移入系统回收站」才会调用 Windows API 移动文件；只有点击「永久删除文件」并二次确认才会物理删除。保留期到后只会提示，不会自动删除。

## 打包与备份

勾选多个文件后可以一键生成 ZIP。资料库本身不需要备份——备份原始文件夹即可。若要保留标签，请额外备份 `KuraData/kuradocs.db`。
"""
    (ensure(ROOT / "指南" / "KuraDocs_使用手册.md")).write_text(content, encoding="utf-8")


def make_privacy_markdown() -> None:
    content = """# 隐私政策模板

> 本模板仅用于产品演示，不构成法律意见。正式使用前请由法务审核。

## 1. 我们收集的信息

- 账户信息：邮箱、昵称（如启用云端同步）。
- 使用信息：功能点击、错误日志、设备类型。
- 用户内容：仅在你主动上传或启用同步时处理。

## 2. 信息的使用

我们使用信息来提供服务、修复缺陷、改进体验，并履行法律义务。不会出售个人信息。

## 3. 数据存储与安全

数据存储在中华人民共和国境内。我们采用传输加密、访问控制与最小权限原则。留存期限届满后会删除或匿名化处理。

## 4. 你的权利

你有权访问、更正、删除个人信息，或撤回授权。可以通过 privacy@example.com 联系我们，我们将在 15 个工作日内答复。

## 5. 第三方服务

如接入第三方 AI API，我们会在具体功能页面说明发送的数据范围，并取得你的授权。KuraDocs 桌面版本地模式不会将文件上传到我们的服务器。

## 6. 政策更新

重大变更会通过应用内通知或邮件告知。继续使用即表示接受更新后的政策。
"""
    (ensure(ROOT / "法务" / "隐私政策_模板.md")).write_text(content, encoding="utf-8")


def make_dashboard_json() -> None:
    data = {
        "title": "KuraDocs 资料库概览",
        "period": "2024-Q4",
        "theme": {"background": "#F3EFE6", "accent": "#DF6746", "ink": "#20251F"},
        "kpis": [
            {"label": "已索引文档", "value": 1286, "delta": 0.084},
            {"label": "本月新增", "value": 143, "delta": 0.211},
            {"label": "标签总数", "value": 68, "delta": 0.034},
            {"label": "全文覆盖率", "value": 0.927, "delta": 0.052},
        ],
        "charts": {
            "weekly_imports": [12, 18, 15, 26, 22, 31, 19],
            "type_distribution": {"pdf": 38, "docx": 24, "xlsx": 15, "pptx": 9, "code": 14},
            "top_tags": ["合同", "人工智能", "实验报告", "财务", "会议"],
        },
        "notes": "演示数据。实际数值来自本地索引，不会上传。",
    }
    (ensure(ROOT / "技术" / "数据可视化_dashboard.json")).write_text(
        json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def make_visual_png() -> None:
    width, height = 1400, 933
    image = Image.new("RGB", (width, height), "#14221A")
    draw = ImageDraw.Draw(image, "RGBA")
    # deep green gradient
    for y in range(height):
        ratio = y / height
        r = int(20 + 10 * ratio)
        g = int(34 + 16 * ratio)
        b = int(26 + 10 * ratio)
        draw.line([(0, y), (width, y)], fill=(r, g, b))
    # warm orbit
    glow = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    gdraw.ellipse((780, -260, 1500, 460), fill=(223, 103, 70, 190))
    glow = glow.filter(ImageFilter.GaussianBlur(140))
    image = Image.alpha_composite(image.convert("RGBA"), glow)
    draw = ImageDraw.Draw(image, "RGBA")
    # mint disc
    glow2 = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    g2 = ImageDraw.Draw(glow2)
    g2.ellipse((-260, 500, 520, 1280), fill=(87, 145, 110, 160))
    glow2 = glow2.filter(ImageFilter.GaussianBlur(120))
    image = Image.alpha_composite(image, glow2)
    draw = ImageDraw.Draw(image, "RGBA")
    # card stack
    card = (330, 210, 900, 720)
    draw.rounded_rectangle(card, radius=30, fill=(247, 242, 231, 245))
    draw.rounded_rectangle((380, 170, 950, 680), radius=30, outline=(247, 242, 231, 80), width=2)
    draw.rounded_rectangle((286, 255, 856, 765), radius=30, outline=(247, 242, 231, 55), width=2)
    # K mark
    draw.rounded_rectangle((392, 286, 548, 442), radius=24, fill=(21, 33, 25, 255))
    draw.line((428, 316, 428, 414), fill=(247, 242, 231, 240), width=18)
    draw.line((428, 366, 508, 316), fill=(247, 242, 231, 240), width=18)
    draw.line((428, 366, 512, 416), fill=(233, 120, 85, 255), width=18)
    # type lines
    for i, w in enumerate((380, 324, 352, 224)):
        draw.rounded_rectangle((392, 490 + i * 28, 392 + w, 500 + i * 28), radius=5, fill=(32, 37, 31, 100))
    draw.ellipse((780, 470, 866, 556), fill=(233, 120, 85, 245))
    draw.ellipse((808, 498, 838, 528), fill=(247, 242, 231, 240))
    # tag pills
    tags = [("合同", 104, (224, 82, 82)), ("2024", 72, (202, 138, 4)), ("风险审查", 108, (180, 83, 9))]
    x = 392
    for text, w, color in tags:
        draw.rounded_rectangle((x, 610, x + w, 654), radius=22, fill=(*color, 50), outline=(*color, 110), width=1)
        draw.ellipse((x + 14, 628, x + 22, 636), fill=(*color, 230))
        x += w + 12
    # grain
    random.seed(42)
    noise = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    nd = ImageDraw.Draw(noise)
    for _ in range(9000):
        px, py = random.randrange(width), random.randrange(height)
        nd.point((px, py), fill=(255, 255, 255, random.randrange(6, 20)))
    image = Image.alpha_composite(image, noise)
    image.convert("RGB").save(ensure(ROOT / "设计" / "Kura_视觉概念.png"), quality=94)


def main() -> None:
    make_experiment_report()
    make_react_doc()
    make_contract_pdf()
    make_finance_xlsx()
    make_pptx()
    make_csv()
    make_learning_markdown()
    make_math_markdown()
    make_api_markdown()
    make_meeting_txt()
    make_algorithm_py()
    make_manual_markdown()
    make_privacy_markdown()
    make_dashboard_json()
    make_visual_png()
    count = sum(1 for path in ROOT.rglob("*") if path.is_file())
    print(f"Generated {count} demo files in {ROOT}")


if __name__ == "__main__":
    main()
