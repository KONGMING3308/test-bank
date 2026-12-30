#!/usr/bin/env python3
"""生成公开仓库自带的合成演示题库与 DOCX 测试夹具。

这里的题目全部是程序生成的占位示例，不取自任何真实题库，
也不包含任何真实考试内容。运行后写入：
  seed/bank.json
  seed/rubrics.json
  tests/fixtures/question-bank.docx

依赖：Python 3.10+、python-docx（仅重新生成 DOCX 夹具时需要）。
"""
from __future__ import annotations

import json
from pathlib import Path

from docx import Document

ROOT = Path(__file__).resolve().parent.parent
SEED_DIR = ROOT / "seed"
FIXTURE_DIR = ROOT / "tests" / "fixtures"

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


def build_rubrics(bank):
    rubrics = {}
    for q in bank["questions"]:
        if q["type"] == "short":
            rubrics[q["id"]] = {"groups": q["rubric"]["groups"]}
    return {"schemaVersion": 1, "note": RUBRIC_NOTE, "rubrics": rubrics}


def write_docx(bank, out_path: Path):
    """按平台的 50 单选 + 12 简答 DOCX 模板结构写出一个合成测试文件。"""
    doc = Document()
    doc.add_paragraph(TITLE)
    doc.add_paragraph("合成演示数据说明：本文件由脚本自动生成，仅用于测试 DOCX 导入模板，不代表任何真实题库。")

    singles = [q for q in bank["questions"] if q["type"] == "single"]
    shorts = [q for q in bank["questions"] if q["type"] == "short"]

    doc.add_paragraph("第一部分　单项选择题（共50题，每题2分，共100分）")
    for section, start, end, numeral in SECTIONS:
        doc.add_paragraph(f"{numeral}、{section}（第{start}—{end}题）")
        for q in [x for x in singles if x["section"] == section]:
            doc.add_paragraph(f"{q['sourceNumber']}．{q['stem']}")
            for opt in q["options"]:
                doc.add_paragraph(f"{opt['key']}．{opt['text']}")

    doc.add_paragraph("第二部分　简答题（共12题，每题10分，共120分）")
    for q in shorts:
        doc.add_paragraph(f"{q['sourceNumber']}．{q['stem']}")

    doc.add_paragraph("第三部分　单项选择题答案与解析")
    doc.add_paragraph("二、逐题解析")
    for header in ["题号", "答案", "原文页码", "解析"]:
        doc.add_paragraph(header)
    for q in singles:
        doc.add_paragraph(str(q["sourceNumber"]))
        doc.add_paragraph(q["answer"])
        doc.add_paragraph(q["sourcePage"])
        doc.add_paragraph(q["explanation"])

    doc.add_paragraph("第四部分　简答题参考答案")
    for q in shorts:
        doc.add_paragraph(f"简答题 {q['sourceNumber']}（10 分）{q['stem']}")
        for item in q["referenceAnswer"]:
            doc.add_paragraph(f"▪ {item}")
        doc.add_paragraph(f"原文依据：{q['sourcePage']}")

    out_path.parent.mkdir(parents=True, exist_ok=True)
    doc.save(out_path)


def main():
    SEED_DIR.mkdir(parents=True, exist_ok=True)
    FIXTURE_DIR.mkdir(parents=True, exist_ok=True)
    bank = build_bank()
    rubrics = build_rubrics(bank)

    (SEED_DIR / "bank.json").write_text(json.dumps(bank, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (SEED_DIR / "rubrics.json").write_text(json.dumps(rubrics, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    write_docx(bank, FIXTURE_DIR / "question-bank.docx")
    print(f"generated: {len(bank['questions'])} synthetic questions / {bank['meta']['totalScore']} points")


if __name__ == "__main__":
    main()
