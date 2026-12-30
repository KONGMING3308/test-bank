#!/usr/bin/env python3
"""生成公开仓库的合成演示数据、Excel 测试夹具与 Excel 导入模板。

所有题目/答案/关键词均为程序生成的占位示例，不取自任何真实题库。
生成文件：
  seed/bank.json                                合成演示题库（62 道占位题）
  tests/fixtures/question-bank.xlsx             62 题合成 Excel 测试夹具
  templates/test-bank-import-template.xlsx      面向用户的 Excel 导入模板（含示例与说明）

依赖：Python 3.10+ 与 openpyxl（仅在重新生成这些文件时需要，不是应用运行依赖）。
"""
from __future__ import annotations

import json
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parent.parent
SEED_DIR = ROOT / "seed"
FIXTURE_DIR = ROOT / "tests" / "fixtures"
TEMPLATE_DIR = ROOT / "templates"

TITLE = "示例题库（通用演示数据）"
SUBTITLE = "内置合成示例，仅用于功能演示与测试，不代表任何真实考试内容"
CODE = "DEMO"
REVISION = "1.0"
ISSUER = "Test Bank Demo"
SOURCE = "程序合成的占位数据，不取自任何真实题库"
RUBRIC_NOTE = "按关键要点命中情况参考评分，仅用于学习反馈，不替代人工阅卷。"
GRADING_NOTE = "按知识要点参考评分，仅用于学习反馈，不替代人工阅卷。"

SINGLE_COUNT = 50
SHORT_COUNT = 12
SINGLE_SCORE = 2
SHORT_SCORE = 10
LETTERS = ["A", "B", "C", "D", "C", "D", "A", "B"]
SECTIONS = [
    ("基础示例", 1, 13, "一"),
    ("进阶示例", 14, 26, "二"),
    ("应用示例", 27, 38, "三"),
    ("综合示例", 39, 50, "四"),
]

# 12 道简答题的合成关键词组；每个示例的参考答案均包含这两组关键词。
SHORT_KEYWORDS = [
    ("示例要点甲", "示例要点乙"),
    ("示例概念一", "示例概念二"),
    ("示例原则一", "示例原则二"),
    ("示例步骤一", "示例步骤二"),
    ("示例主体甲", "示例对象乙"),
    ("示例条件一", "示例结果二"),
    ("示例原因甲", "示例影响乙"),
    ("示例输入甲", "示例输出乙"),
    ("示例角色甲", "示例职责乙"),
    ("示例阶段甲", "示例目标乙"),
    ("示例指标甲", "示例阈值乙"),
    ("示例问题甲", "示例改进乙"),
]


def single_question(n: int):
    section = next(name for name, start, end, _ in SECTIONS if start <= n <= end)
    answer = LETTERS[(n - 1) % len(LETTERS)]
    options = [
        {"key": letter, "text": f"示例选项 {letter}（第 {n} 题的合成占位文本）"}
        for letter in "ABCD"
    ]
    return {
        "id": f"mc-{n:02d}",
        "sourceNumber": n,
        "type": "single",
        "section": section,
        "stem": f"示例单选题 {n:02d}：以下四个选项中，哪一项被标记为本题的示例正确答案？",
        "options": options,
        "answer": answer,
        "score": SINGLE_SCORE,
        "explanation": f"示例解析 {n:02d}：本题为合成占位题，标记的示例正确答案为 {answer}。",
        "sourcePage": f"第{1 + (n - 1) // 10}页（示例）",
    }


def short_question(n: int):
    a, b = SHORT_KEYWORDS[n - 1]
    return {
        "id": f"sa-{n:02d}",
        "sourceNumber": n,
        "type": "short",
        "section": "简答题",
        "stem": f"示例简答题 {n:02d}：请简要说明「{a}」与「{b}」之间的关系。",
        "referenceAnswer": [
            f"示例参考答案：应同时写到「{a}」和「{b}」。",
            "本题为合成占位题，仅用于演示参考评分流程。",
        ],
        "score": SHORT_SCORE,
        "sourcePage": f"第{10 + n // 3}页（示例）",
        "gradingNote": GRADING_NOTE,
        "rubric": {
            "note": RUBRIC_NOTE,
            "groups": [
                {"label": f"写出「{a}」", "points": 5, "any": [a]},
                {"label": f"写出「{b}」", "points": 5, "any": [b]},
            ],
        },
    }


def build_bank():
    questions = [single_question(n) for n in range(1, SINGLE_COUNT + 1)]
    questions += [short_question(n) for n in range(1, SHORT_COUNT + 1)]
    sections = []
    for name, start, end, _ in SECTIONS:
        sections.append({
            "title": name,
            "questionIds": [f"mc-{n:02d}" for n in range(start, end + 1)],
        })
    meta = {
        "title": TITLE,
        "subtitle": SUBTITLE,
        "code": CODE,
        "revision": REVISION,
        "firstPublished": "2026-12-30",
        "issuer": ISSUER,
        "source": SOURCE,
        "sourceQuestionBank": "程序合成演示题库",
        "rubricVersion": 1,
        "totalScore": SINGLE_COUNT * SINGLE_SCORE + SHORT_COUNT * SHORT_SCORE,
        "questionCount": SINGLE_COUNT + SHORT_COUNT,
        "singleCount": SINGLE_COUNT,
        "shortCount": SHORT_COUNT,
        "sections": sections,
    }
    return {"schemaVersion": 1, "meta": meta, "questions": questions}


# ---------------------------------------------------------------------------
# Excel 模板与测试夹具
# ---------------------------------------------------------------------------

INK = "14221B"
GOLD = "D7B15D"
PALE = "FBF7EC"
PALE_GOLD = "F7EFD9"
GRID = "D9D2BF"
TEXT = "1F2933"
MUTED = "5B665F"

THIN = Side(style="thin", color=GRID)
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)


def style_header(ws, row: int, col_count: int):
    for c in range(1, col_count + 1):
        cell = ws.cell(row=row, column=c)
        cell.font = Font(name="Microsoft YaHei", bold=True, color="1A1408", size=10)
        cell.fill = PatternFill("solid", fgColor=GOLD)
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = BORDER
    ws.row_dimensions[row].height = 30


def style_data_rows(ws, first_row: int, last_row: int, col_count: int, example: bool = True):
    for r in range(first_row, last_row + 1):
        for c in range(1, col_count + 1):
            cell = ws.cell(row=r, column=c)
            cell.font = Font(name="Microsoft YaHei", color=TEXT, size=10)
            cell.alignment = Alignment(vertical="top", wrap_text=True)
            cell.border = BORDER
            if example and (r - first_row) % 2 == 0:
                cell.fill = PatternFill("solid", fgColor=PALE)
        # 题号、分值、答案居中
        for c in (1,):
            ws.cell(row=r, column=c).alignment = Alignment(horizontal="center", vertical="top", wrap_text=True)


def write_info_sheet(ws, meta: dict):
    ws.append(["项目", "内容", "说明"])
    style_header(ws, 1, 3)
    rows = [
        ("题库标题", meta.get("title", ""), "必填建议；最多 120 字；留空则为“未命名题库”"),
        ("副标题", meta.get("subtitle", ""), "显示在首页/邀请页；可留空"),
        ("题库编码", meta.get("code", ""), "可选，例如 MY-001"),
        ("版本", meta.get("revision", ""), "可选，例如 1.0 / 2026.1"),
        ("出题单位", meta.get("issuer", ""), "可选"),
        ("来源说明", meta.get("source", ""), "可选"),
        ("首次发布日期", meta.get("firstPublished", ""), "可选，例如 2026-12-30"),
        ("来源题库", meta.get("sourceQuestionBank", ""), "可选；不填则写入“管理台上传的 Excel 题库”"),
    ]
    for item in rows:
        ws.append(list(item))
    style_data_rows(ws, 2, 1 + len(rows), 3, example=False)
    ws.column_dimensions["A"].width = 18
    ws.column_dimensions["B"].width = 46
    ws.column_dimensions["C"].width = 52
    ws.freeze_panes = "A2"


def write_single_sheet(ws, singles: list[dict]):
    headers = ["题号", "章节", "题干", "选项A", "选项B", "选项C", "选项D", "选项E", "选项F", "选项G", "选项H", "正确答案", "分值", "解析", "原文依据"]
    ws.append(headers)
    style_header(ws, 1, len(headers))
    for q in singles:
        opts = {o["key"]: o["text"] for o in q.get("options", [])}
        row = [
            q.get("sourceNumber"),
            q.get("section", ""),
            q.get("stem", ""),
            opts.get("A", ""), opts.get("B", ""), opts.get("C", ""), opts.get("D", ""),
            opts.get("E", ""), opts.get("F", ""), opts.get("G", ""), opts.get("H", ""),
            q.get("answer", ""),
            q.get("score"),
            q.get("explanation", ""),
            q.get("sourcePage", ""),
        ]
        ws.append(row)
    last = ws.max_row
    if last >= 2:
        style_data_rows(ws, 2, last, len(headers), example=True)
        for r in range(2, last + 1):
            ws.cell(row=r, column=12).alignment = Alignment(horizontal="center", vertical="top", wrap_text=True)
            ws.cell(row=r, column=13).alignment = Alignment(horizontal="center", vertical="top", wrap_text=True)
    widths = [8, 16, 44, 26, 26, 26, 26, 20, 20, 20, 20, 11, 9, 38, 18]
    for i, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = "D2"
    if last >= 1:
        ws.auto_filter.ref = f"A1:O{max(last, 1)}"


def write_short_sheet(ws, shorts: list[dict]):
    headers = ["题号", "题干", "分值", "参考答案", "评分说明", "原文依据"]
    ws.append(headers)
    style_header(ws, 1, len(headers))
    for q in shorts:
        ws.append([
            q.get("sourceNumber"),
            q.get("stem", ""),
            q.get("score"),
            "\n".join(q.get("referenceAnswer", [])),
            q.get("gradingNote", ""),
            q.get("sourcePage", ""),
        ])
    last = ws.max_row
    if last >= 2:
        style_data_rows(ws, 2, last, len(headers), example=True)
        for r in range(2, last + 1):
            ws.cell(row=r, column=1).alignment = Alignment(horizontal="center", vertical="top", wrap_text=True)
            ws.cell(row=r, column=3).alignment = Alignment(horizontal="center", vertical="top", wrap_text=True)
        for r in range(2, last + 1):
            ws.row_dimensions[r].height = max(38, 15 * (ws.cell(row=r, column=4).value or "").count("\n") + 30)
    for i, w in enumerate([8, 46, 9, 62, 34, 18], start=1):
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = "C2"
    if last >= 1:
        ws.auto_filter.ref = f"A1:F{max(last, 1)}"


def write_rubric_sheet(ws, shorts: list[dict]):
    headers = ["简答题题号", "要点名称", "分值", "匹配方式", "关键词/概念组", "最少命中组数"]
    ws.append(headers)
    style_header(ws, 1, len(headers))
    for q in shorts:
        for group in q.get("rubric", {}).get("groups", []):
            if "any" in group:
                mode, content, need = "any", "|".join(group["any"]), ""
            else:
                mode = "concepts"
                content = "；".join("|".join(alt) for alt in group["concepts"])
                need = group.get("min", len(group["concepts"]))
            ws.append([q.get("sourceNumber"), group.get("label", ""), group.get("points"), mode, content, need])
    last = ws.max_row
    if last >= 2:
        style_data_rows(ws, 2, last, len(headers), example=True)
        for r in range(2, last + 1):
            for c in (1, 3, 4, 6):
                ws.cell(row=r, column=c).alignment = Alignment(horizontal="center", vertical="top", wrap_text=True)
    for i, w in enumerate([12, 32, 9, 12, 62, 14], start=1):
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = "C2"
    dv = DataValidation(type="list", formula1='"any,concepts"', allow_blank=False)
    dv.error = "匹配方式只能是 any 或 concepts"
    dv.errorTitle = "匹配方式"
    if last >= 2:
        ws.add_data_validation(dv)
        dv.add(f"D2:D{max(last + 100, 202)}")
        ws.auto_filter.ref = f"A1:F{max(last, 1)}"


def write_instructions_sheet(ws):
    ws.sheet_view.showGridLines = False
    ws.column_dimensions["A"].width = 24
    ws.column_dimensions["B"].width = 112
    ws.merge_cells("A1:B1")
    ws["A1"] = "测试题库 · Excel 导入模板（含示例）"
    ws["A1"].font = Font(name="Microsoft YaHei", bold=True, size=18, color="FFFFFF")
    ws["A1"].fill = PatternFill("solid", fgColor=INK)
    ws["A1"].alignment = Alignment(vertical="center", horizontal="left", indent=1)
    ws.row_dimensions[1].height = 40

    lines = [
        ("如何使用", "1. 在「题库信息」填写标题等基础信息（可留空使用默认值）。"),
        ("", "2. 在「单选题」「简答题」中填写题目；把示例行直接改成你的内容，或删除示例行后新增行。"),
        ("", "3. 每道简答题都必须在「评分要点」中有至少一条要点；点评分要点按「简答题题号」对应。"),
        ("", "4. 保存为 .xlsx（Excel 2007 及以上）；管理台 → 题库管理 → 导入新题库 → 上传。"),
        ("", "5. 上传文件最大 2 MB，题目总数最多 500；导入成功会替换当前活动题库，旧链接仍保留快照。"),
        ("", ""),
        ("工作表说明", "题库信息：title/subtitle/code/revision/issuer/source/firstPublished/sourceQuestionBank。"),
        ("", "单选题：题号、章节、题干、选项A~H、正确答案、分值、解析、原文依据。"),
        ("", "简答题：题号、题干、分值、参考答案、评分说明、原文依据。"),
        ("", "评分要点：简答题题号、要点名称、分值、匹配方式、关键词/概念组、最少命中组数。"),
        ("", "「使用说明」工作表不会被导入，可保留或删除。"),
        ("", ""),
        ("填写规则 · 通用", "题号：正整数，同一工作表内不可重复；导入后自动生成 mc-01 / sa-01 等题号。"),
        ("", "分值：大于 0 的数字；单选题通常 2 分，简答题通常 10 分；满分由系统自动计算。"),
        ("", "题干/解析/要点名称均不能为空；建议单题不要过长。"),
        ("", ""),
        ("填写规则 · 单选题", "至少填写选项 A、B 两个；可填到选项 H（最多 8 个）。"),
        ("", "正确答案：填 A–H 中的一个字母，必须对应已填的选项。"),
        ("", "章节：可选；连续同一章节的单选题会自动归为一节；不填默认「未分类」。"),
        ("", ""),
        ("填写规则 · 简答题", "参考答案：一个单元格内可写多行（Excel 中按 Alt+Enter 换行），每行算一条要点。"),
        ("", "必须有参考答案；评分要点按「评分要点」工作表的配置为准。"),
        ("", ""),
        ("填写规则 · 评分要点", "匹配方式 any：作答包含「关键词/概念组」中任意一个关键词即命中；多个关键词用竖线 | 分隔。"),
        ("", "匹配方式 concepts：作答命中至少「最少命中组数」组概念；用分号 ; 分隔概念组，同组同义说法用 | 分隔。"),
        ("", "分值合计必须 ≥ 该简答题的分值；实际得分不超过题目满分。"),
        ("", "参考评分是关键词规则评分，仅用于学习反馈，不替代人工阅卷。"),
        ("", ""),
        ("示例提示", "本模板中的题目/答案/关键词全部是合成示例，展示各类填写方式；正式使用前请改成自己的内容。"),
        ("", "导入后可在管理台在线预览/核对题目；也支持将现有题库导出为 JSON 再转换。"),
    ]
    r = 3
    for label, text in lines:
        if label:
            ws.cell(row=r, column=1, value=label).font = Font(name="Microsoft YaHei", bold=True, size=10, color=INK)
            ws.cell(row=r, column=1).fill = PatternFill("solid", fgColor=PALE_GOLD)
            ws.cell(row=r, column=1).alignment = Alignment(vertical="top", wrap_text=True)
        ws.cell(row=r, column=2, value=text).font = Font(name="Microsoft YaHei", size=10, color=TEXT)
        ws.cell(row=r, column=2).alignment = Alignment(vertical="top", wrap_text=True)
        r += 1
    ws.freeze_panes = "A3"


def write_workbook(bank: dict, out_path: Path, include_instructions: bool = False, example_note: str | None = None):
    wb = Workbook()
    wb.remove(wb.active)
    single = [q for q in bank["questions"] if q["type"] == "single"]
    short = [q for q in bank["questions"] if q["type"] == "short"]
    if include_instructions:
        ws = wb.create_sheet("使用说明")
        write_instructions_sheet(ws)
    write_info_sheet(wb.create_sheet("题库信息"), bank.get("meta", {}))
    write_single_sheet(wb.create_sheet("单选题"), single)
    write_short_sheet(wb.create_sheet("简答题"), short)
    write_rubric_sheet(wb.create_sheet("评分要点"), short)
    wb.properties.title = bank.get("meta", {}).get("title", "测试题库 Excel 导入模板")
    wb.properties.creator = "Test Bank"
    wb.properties.description = example_note or "合成示例模板；不含真实题库内容"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out_path)


def build_template_bank():
    """面向用户的模板示例：5 道单选 + 3 道简答（展示 any / concepts 两类规则）。"""
    singles = [
        {
            "sourceNumber": 1, "section": "示例基础题",
            "stem": "示例单选题 01：以下四个选项中，哪一项被标记为本题的示例正确答案？",
            "options": [{"key": k, "text": f"示例选项 {k}（占位文本）"} for k in "ABCD"],
            "answer": "B", "score": 2,
            "explanation": "示例解析：正确答案为 B；正式使用时请改成你自己的题目与解析。",
            "sourcePage": "第1页（示例）",
        },
        {
            "sourceNumber": 2, "section": "示例基础题",
            "stem": "示例单选题 02：若选项 A 是正确答案，应在「正确答案」列填入什么？",
            "options": [{"key": k, "text": f"示例选项 {k}（占位文本）"} for k in "ABCD"],
            "answer": "A", "score": 2,
            "explanation": "示例解析：正确答案列填写 A；选项必须与题干对应。",
            "sourcePage": "第1页（示例）",
        },
        {
            "sourceNumber": 3, "section": "示例基础题",
            "stem": "示例单选题 03：本模板的单选题至少需要填写几个选项？",
            "options": [
                {"key": "A", "text": "1 个"},
                {"key": "B", "text": "2 个"},
                {"key": "C", "text": "4 个"},
                {"key": "D", "text": "必须填满 8 个"},
            ],
            "answer": "B", "score": 2,
            "explanation": "系统要求每道单选题至少 2 个选项、最多 8 个选项（A–H）。",
            "sourcePage": "使用说明（示例）",
        },
        {
            "sourceNumber": 4, "section": "模板说明题",
            "stem": "示例单选题 04：简答题的评分要点应填写在哪张工作表？",
            "options": [
                {"key": "A", "text": "使用说明"},
                {"key": "B", "text": "单选题"},
                {"key": "C", "text": "评分要点"},
                {"key": "D", "text": "题库信息"},
            ],
            "answer": "C", "score": 2,
            "explanation": "在「评分要点」工作表中按简答题题号配置要点名称、分值、匹配方式与关键词/概念组。",
            "sourcePage": "使用说明（示例）",
        },
        {
            "sourceNumber": 5, "section": "模板说明题",
            "stem": "示例单选题 05：导入的 Excel 文件应保存为什么格式？",
            "options": [
                {"key": "A", "text": ".xlsx"},
                {"key": "B", "text": ".xls（旧版二进制格式）"},
                {"key": "C", "text": ".docx"},
                {"key": "D", "text": ".txt"},
            ],
            "answer": "A", "score": 2,
            "explanation": "请保存为 Excel 2007 及以上格式 .xlsx；旧版 .xls 请先另存为 .xlsx。",
            "sourcePage": "使用说明（示例）",
        },
    ]
    shorts = [
        {
            "sourceNumber": 1,
            "stem": "示例简答题 01：请简要说明「示例要点甲」与「示例要点乙」之间的关系。",
            "score": 10,
            "referenceAnswer": [
                "示例参考答案：先说明「示例要点甲」的含义。",
                "再说明「示例要点乙」的作用，以及两者之间的联系。",
            ],
            "gradingNote": GRADING_NOTE, "sourcePage": "第10页（示例）",
            "rubric": {"groups": [
                {"label": "写出「示例要点甲」", "points": 5, "any": ["示例要点甲"]},
                {"label": "写出「示例要点乙」", "points": 5, "any": ["示例要点乙"]},
            ]},
        },
        {
            "sourceNumber": 2,
            "stem": "示例简答题 02：请列出至少三个示例概念，并说明它们如何共同支持示例目标。",
            "score": 10,
            "referenceAnswer": [
                "示例概念甲、示例概念乙与示例概念丙是三个示例概念。",
                "它们相互配合，共同支持示例目标。",
            ],
            "gradingNote": GRADING_NOTE, "sourcePage": "第11页（示例）",
            "rubric": {"groups": [
                {"label": "至少命中三个示例概念", "points": 6, "concepts": [["概念甲", "概念一"], ["概念乙", "概念二"], ["概念丙", "概念三"], ["概念丁", "概念四"]], "min": 3},
                {"label": "说明示例目标", "points": 4, "any": ["示例目标", "共同目标"]},
            ]},
        },
        {
            "sourceNumber": 3,
            "stem": "示例简答题 03：请按顺序写出示例流程的三个步骤。",
            "score": 10,
            "referenceAnswer": [
                "示例流程：步骤一（准备）、步骤二（实施）、步骤三（检查）。",
            ],
            "gradingNote": GRADING_NOTE, "sourcePage": "第12页（示例）",
            "rubric": {"groups": [
                {"label": "写出步骤一", "points": 4, "any": ["步骤一", "准备"]},
                {"label": "写出步骤二", "points": 3, "any": ["步骤二", "实施"]},
                {"label": "写出步骤三", "points": 3, "any": ["步骤三", "检查"]},
            ]},
        },
    ]
    meta = {
        "title": "示例题库（Excel 导入演示）",
        "subtitle": "用 Excel 维护题库；导入后可在管理台查看并发布答题链接",
        "code": "XLSX-DEMO",
        "revision": "1.0",
        "firstPublished": "2026-12-30",
        "issuer": "示例组织",
        "source": "Excel 模板示例数据，仅用于演示导入格式",
        "sourceQuestionBank": "Excel 导入示例",
    }
    return {"schemaVersion": 1, "meta": meta, "questions": [
        *[{**q, "type": "single", "id": f"mc-{q['sourceNumber']:02d}"} for q in singles],
        *[{**q, "type": "short", "id": f"sa-{q['sourceNumber']:02d}"} for q in shorts],
    ]}


def main():
    SEED_DIR.mkdir(parents=True, exist_ok=True)
    FIXTURE_DIR.mkdir(parents=True, exist_ok=True)
    TEMPLATE_DIR.mkdir(parents=True, exist_ok=True)
    bank = build_bank()
    (SEED_DIR / "bank.json").write_text(json.dumps(bank, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    write_workbook(bank, FIXTURE_DIR / "question-bank.xlsx", include_instructions=False, example_note="合成测试夹具；不含真实题库内容")
    write_workbook(build_template_bank(), TEMPLATE_DIR / "test-bank-import-template.xlsx", include_instructions=True, example_note="含合成示例的题库导入模板；不含真实题库内容")
    print(f"generated: {len(bank['questions'])} synthetic questions / {bank['meta']['totalScore']} points; fixture xlsx; import template xlsx")


if __name__ == "__main__":
    main()
