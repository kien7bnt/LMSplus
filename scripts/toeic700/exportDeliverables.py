#!/usr/bin/env python3
"""
Export generated TOEIC 700 Question Bank + Curriculum Dataset into:
1) exports/toeic700-question-bank.xlsx (multi-sheet Excel workbook matching LMSPLUS structured fields)
"""
import argparse
import json
from pathlib import Path
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment


def style_header(ws):
    fill = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
    font = Font(color="FFFFFF", bold=True)
    for cell in ws[1]:
        cell.fill = fill
        cell.font = font
        cell.alignment = Alignment(vertical="center", wrap_text=True)


def build_workbook(payload: dict, out_xlsx: Path):
    wb = Workbook()
    ws_sum = wb.active
    ws_sum.title = "Summary"
    ws_sum.append(["Metric", "Value", "Notes"])
    for row in payload.get("summary_rows", []):
        ws_sum.append(row)
    style_header(ws_sum)
    ws_sum.column_dimensions["A"].width = 34
    ws_sum.column_dimensions["B"].width = 22
    ws_sum.column_dimensions["C"].width = 64

    ws_flat = wb.create_sheet("Single_Choice_Items")
    ws_flat.append([
        "Code", "Course", "Part", "TopicTag", "Difficulty", "OutcomeRef", "FinalExam",
        "Prompt", "Option_A", "Option_B", "Option_C", "Option_D", "CorrectLetter",
        "Explanation", "Media_Image", "Media_Audio",
    ])
    for it in payload.get("single_items", []):
        ws_flat.append([
            it.get("code"), it.get("course_code"), it.get("part"), it.get("topicTag"),
            it.get("difficulty"), it.get("outcomeRef") or "", "YES" if it.get("isFinalExam") else "NO",
            it.get("prompt"), it.get("optA", ""), it.get("optB", ""), it.get("optC", ""), it.get("optD", ""),
            it.get("correctLetter", ""), it.get("explanation", ""),
            it.get("imageUrl", ""), it.get("audioUrl", ""),
        ])
    style_header(ws_flat)

    ws_grp = wb.create_sheet("Question_Groups")
    ws_grp.append([
        "GroupCode", "ChildIndex", "Course", "Part", "TopicTag", "Difficulty", "OutcomeRef", "FinalExam",
        "GroupTitle", "PassageOrTranscript", "ChildQuestion", "Option_A", "Option_B", "Option_C", "Option_D",
        "CorrectLetter", "ChildExplanation", "Media_Image", "Media_Audio",
    ])
    for row in payload.get("group_rows", []):
        ws_grp.append(row)
    style_header(ws_grp)

    out_xlsx.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out_xlsx)
    print(f"[exportDeliverables] Saved {out_xlsx} ({out_xlsx.stat().st_size} bytes)")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--out-xlsx", required=True)
    args = parser.parse_args()

    with open(args.input, "r", encoding="utf-8") as f:
        data = json.load(f)
    build_workbook(data, Path(args.out_xlsx))


if __name__ == "__main__":
    main()
