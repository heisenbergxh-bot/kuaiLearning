"""Parse the existing eight-column spreadsheet without using a language model."""

import re
from io import BytesIO
from pathlib import Path
from typing import Any
from zipfile import BadZipFile, ZipFile

MAX_ROWS = 10_000
MAX_BYTES = 10 * 1024 * 1024


def text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def parse_row(values: list[str]) -> dict[str, Any]:
    kind_text, content, raw_options, raw_answer, explanation = (values + [""] * 5)[:5]
    if kind_text not in {"0", "1", "2", "3"}:
        raise ValueError("题型必须是 0 判断、1 单选、2 多选或 3 问答")
    kind = int(kind_text)
    if not content or not raw_answer:
        raise ValueError("题目内容和题目答案不能为空")
    if any(len(value) > 30_000 for value in values[:5]):
        raise ValueError("单元格超过 30000 字符限制")
    options: list[dict[str, str]] = []
    answer: list[str] | str = raw_answer
    if kind != 3:
        for part in raw_options.split("|"):
            match = re.fullmatch(r"([A-Z])\s*[.．、]\s*(.+)", part.strip(), re.DOTALL)
            if not match:
                raise ValueError("选项格式应为 A.内容|B.内容")
            if not match[2].strip():
                raise ValueError("选项内容不能为空")
            options.append({"id": match[1], "text": match[2].strip()})
        ids = [item["id"] for item in options]
        if len(ids) < 2 or len(ids) != len(set(ids)):
            raise ValueError("至少需要两个选项，且选项标识不能重复")
        if kind == 0 and len(ids) != 2:
            raise ValueError("判断题必须有两个选项")
        answer = [part.strip() for part in raw_answer.split("|")]
        if len(set(answer)) != len(answer) or not set(answer).issubset(ids):
            raise ValueError("答案含重复或不存在的选项")
        if kind in {0, 1} and len(answer) != 1:
            raise ValueError("判断题和单选题只能有一个答案")
        if kind == 2 and len(answer) < 2:
            raise ValueError("多选题至少需要两个答案")
    elif raw_options:
        raise ValueError("问答题的选项列应留空")
    return {
        "kind": kind,
        "content": content,
        "options": options,
        "answer": answer,
        "explanation": explanation,
    }


def parse_workbook(data: bytes, filename: str) -> dict[str, Any]:
    if len(data) > MAX_BYTES:
        raise ValueError("文件不能超过 10MB")
    suffix = Path(filename).suffix.lower()
    sheets: list[tuple[str, Any]] = []
    workbook: Any = None
    try:
        if suffix == ".xlsx":
            from openpyxl import load_workbook

            with ZipFile(BytesIO(data)) as archive:
                if sum(item.file_size for item in archive.infolist()) > 50 * 1024 * 1024:
                    raise ValueError("工作簿解压后超过 50MB 限制")
            workbook = load_workbook(BytesIO(data), read_only=True, data_only=False)
            sheets = [
                (sheet.title, sheet.iter_rows(max_col=8, values_only=True))
                for sheet in workbook
                if sheet.sheet_state == "visible"
            ]
        elif suffix == ".xls":
            import xlrd

            workbook = xlrd.open_workbook(file_contents=data, on_demand=True)
            sheets = [
                (sheet.name, (sheet.row_values(i)[:8] for i in range(sheet.nrows)))
                for sheet in workbook.sheets()
                if sheet.visibility == 0
            ]
        else:
            raise ValueError("请上传 .xlsx 或 .xls 文件")
        questions: list[dict[str, Any]] = []
        errors: list[dict[str, Any]] = []
        seen: set[tuple[int, str]] = set()
        scanned = 0
        for name, rows in sheets:
            first = True
            for number, row in enumerate(rows, 1):
                scanned += 1
                if scanned > MAX_ROWS:
                    raise ValueError("工作簿最多支持 10000 行，请拆分上传")
                values = [text(value) for value in row[:5]]
                if not any(values):
                    continue
                if first and values[0].startswith("题目类型"):
                    first = False
                    continue
                first = False
                try:
                    if any(value.startswith("=") for value in values):
                        raise ValueError("请将公式转换为实际文本后上传")
                    question = parse_row(values)
                    fingerprint = (question["kind"], question["content"])
                    if fingerprint in seen:
                        raise ValueError("存在相同题型和题干的重复题目，请核对")
                    seen.add(fingerprint)
                    questions.append(question | {"source": name[:255], "source_row": number})
                except ValueError as error:
                    errors.append({"sheet": name, "row": number, "message": str(error)})
        if not questions and not errors:
            raise ValueError("没有找到题目，请检查工作表内容")
        return {"questions": questions, "errors": errors}
    except (BadZipFile, KeyError, OSError) as error:
        raise ValueError("无法读取工作簿，请重新另存为 Excel 后上传") from error
    finally:
        if workbook is not None:
            if suffix == ".xlsx":
                workbook.close()
            else:
                workbook.release_resources()
