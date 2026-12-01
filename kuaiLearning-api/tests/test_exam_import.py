from io import BytesIO

import pytest
from openpyxl import Workbook

from app.services.exam_import import MAX_BYTES, parse_row, parse_workbook


def workbook_bytes(rows: list[list[object]], *, header: bool = True) -> bytes:
    workbook = Workbook()
    sheet = workbook.active
    assert sheet is not None
    sheet.title = "制度基础"
    if header:
        sheet.append(
            [
                "题目类型",
                "题目内容",
                "题目选项",
                "题目答案",
                "题目解析",
                "维护人工号",
                "维护人姓名",
                "维护人OA",
            ]
        )
    for row in rows:
        sheet.append(row)
    output = BytesIO()
    workbook.save(output)
    workbook.close()
    return output.getvalue()


ROWS = [
    [0, "判断题", "A.正确|B.错误", "A", "解释一"],
    [1, "单选题", "A.选项一|B.选项二|C.选项三", "B", "解释二"],
    [2, "多选题", "A.选项一|B.选项二|C.选项三", " C | A ", "解释三"],
    [3, "请阐述理由", None, "参考答案中含 A|B，不应拆分", "对照思路"],
]


def test_parse_existing_excel_and_written_answers() -> None:
    parsed = parse_workbook(workbook_bytes(ROWS), "题库.xlsx")
    assert parsed["errors"] == []
    assert [q["kind"] for q in parsed["questions"]] == [0, 1, 2, 3]
    assert parsed["questions"][2]["answer"] == ["C", "A"]
    assert parsed["questions"][3]["answer"] == "参考答案中含 A|B，不应拆分"
    assert parsed["questions"][0]["source_row"] == 2
    # No header and a numeric answer cell for written questions are both accepted.
    assert (
        parse_workbook(workbook_bytes([[3, "答案是数值", "", 123]], header=False), "q.xlsx")[
            "questions"
        ][0]["answer"]
        == "123"
    )


@pytest.mark.parametrize(
    "row",
    [
        ["4", "题干", "A.一|B.二", "A"],
        ["1", "", "A.一|B.二", "A"],
        ["1", "题干", "A.一|A.二", "A"],
        ["1", "题干", "A.一|B.二", "C"],
        ["1", "题干", "A.一|B.二", "A|B"],
        ["2", "题干", "A.一|B.二", "A|A"],
        ["2", "题干", "A.一|B.二", "A"],
        ["0", "题干", "A.正确|B.错误|C.未知", "A"],
        ["1", "题干", "A. |B.二", "A"],
        ["3", "题干", "A.不应有选项", "正文"],
    ],
)
def test_reject_invalid_question(row: list[str]) -> None:
    with pytest.raises(ValueError):
        parse_row(row)


def test_errors_retain_source_rows_and_block_duplicates() -> None:
    parsed = parse_workbook(workbook_bytes([ROWS[0], ROWS[0], [1, "缺失答案"]]), "q.xlsx")
    assert len(parsed["questions"]) == 1
    assert [error["row"] for error in parsed["errors"]] == [3, 4]
    assert parsed["errors"][0]["sheet"] == "制度基础"


def test_reject_formulas_bad_files_and_size() -> None:
    parsed = parse_workbook(workbook_bytes([[1, "=SUM(1,2)", "A.一|B.二", "A"]]), "q.xlsx")
    assert "公式" in parsed["errors"][0]["message"]
    with pytest.raises(ValueError):
        parse_workbook(b"not excel", "q.xlsx")
    with pytest.raises(ValueError):
        parse_workbook(b"a" * (MAX_BYTES + 1), "q.xlsx")
