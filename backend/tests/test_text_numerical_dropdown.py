"""
Tests cho 3 dạng câu hỏi mới: text_input, numerical, dropdown.
Đối chiếu cấu trúc XML & markdown với fixture reference text_numeric_dropdown.tar.gz.
"""
import os
import tarfile
from lxml import etree

from fastapi.testclient import TestClient

from app.main import app
from app.services.export.helpers import build_single_problem_xml, create_markdown_content
from app.services.export.library import LibraryExporter
from app.services.export.question_parsers import (
    parse_dropdown_questions_from_text,
    parse_numerical_questions_from_text,
    parse_text_input_questions_from_text,
)

FIXTURE_PATH = os.path.join(
    os.path.dirname(__file__),
    "fixtures",
    "reference",
    "text_numeric_dropdown.tar.gz",
)


def _read_fixture_problems():
    problems = {}
    with tarfile.open(FIXTURE_PATH, "r:gz") as tf:
        for member in tf.getmembers():
            if member.isfile() and member.name.startswith("library/problem/") and member.name.endswith(".xml"):
                xml_bytes = tf.extractfile(member).read()
                problems[os.path.basename(member.name)] = etree.fromstring(xml_bytes)
    return problems


def test_parse_text_input_questions():
    raw = """
@tag: Chuong1
Điền từ còn thiếu (không phân biệt hoa thường)
= abc

Thủ đô của Việt Nam là gì?
= Hà Nội
or= Ha Noi
[explanation]
Hà Nội là thủ đô của Việt Nam.
[explanation]
"""
    qs = parse_text_input_questions_from_text(raw, tags_list=["Extra"], parse_group_tags=True)
    assert len(qs) == 2
    assert qs[0]["type"] == "text_input"
    assert qs[0]["correct_answer"] == "abc"
    assert qs[0]["is_valid"] is True
    assert "Chuong1" in qs[0]["tags"] and "Extra" in qs[0]["tags"]

    assert qs[1]["correct_answer"] == "Hà Nội"
    assert qs[1]["additional_answers"] == ["Ha Noi"]
    assert qs[1]["explanation"] == "Hà Nội là thủ đô của Việt Nam."


def test_parse_numerical_questions():
    raw = """
Hãy tính kết quả biểu thức sau: 10/3
= 3.33 +-1%

Thời gian truyền là bao nhiêu giây?
= 80

Câu hỏi lỗi số
= khong_phai_so
"""
    qs = parse_numerical_questions_from_text(raw)
    assert len(qs) == 3
    assert qs[0]["type"] == "numerical"
    assert qs[0]["correct_answer"] == "3.33"
    assert qs[0]["tolerance"] == "1%"
    assert qs[0]["is_valid"] is True

    assert qs[1]["correct_answer"] == "80"
    assert "tolerance" not in qs[1]
    assert qs[1]["is_valid"] is True

    assert qs[2]["is_valid"] is False
    assert len(qs[2]["errors"]) >= 1


def test_parse_dropdown_questions():
    raw = """
@tag: DropTag
Câu hỏi dạng dropdown:
[[sai, (đúng), sai 2]]

Câu lỗi thiếu ngoặc
[[a, b, c]]
"""
    qs = parse_dropdown_questions_from_text(raw, parse_group_tags=True)
    assert len(qs) == 2
    assert qs[0]["type"] == "dropdown"
    assert qs[0]["choices"] == ["sai", "đúng", "sai 2"]
    assert qs[0]["correct_answers"] == [1]
    assert qs[0]["tags"] == ["DropTag"]
    assert qs[0]["is_valid"] is True

    assert qs[1]["is_valid"] is False


def test_xml_and_markdown_parity_with_reference_fixture():
    ref_problems = _read_fixture_problems()
    assert len(ref_problems) == 5

    # 1. Numerical with tolerance (782f6b69ef5446898b70c91596b05210.xml)
    q_num_tol = {
        "name": "Blank Common Problem",
        "question": "Hãy tính kết quả biểu thức sau: 10/3",
        "type": "numerical",
        "correct_answer": "3.33",
        "tolerance": "1%",
        "tags": ["Câu hỏi numeric"],
    }
    el_num_tol = build_single_problem_xml(q_num_tol, display_name="Blank Common Problem")
    assert el_num_tol.get("markdown") == "Hãy tính kết quả biểu thức sau: 10/3\n= 3.33 +-1%\n"
    nr = el_num_tol.find("numericalresponse")
    assert nr is not None and nr.get("answer") == "3.33"
    rp = nr.find("responseparam")
    assert rp is not None and rp.get("type") == "tolerance" and rp.get("default") == "1%"
    assert nr.find("formulaequationinput") is not None

    # 2. Numerical with explanation (b818141f715745869b809445ad16bc02.xml)
    q_num_exp = {
        "question": "Thời gian truyền là bao nhiêu giây?",
        "type": "numerical",
        "correct_answer": "80",
        "explanation": "Dòng 1\nDòng 2",
    }
    el_num_exp = build_single_problem_xml(q_num_exp)
    nr2 = el_num_exp.find("numericalresponse")
    assert nr2.find("solution/div[@class='detailed-solution']") is not None
    assert "[explanation]\nDòng 1\nDòng 2\n[explanation]" in el_num_exp.get("markdown")

    # 3. Text input ci (be9ac78e57d84db0be9733b30a887af9.xml)
    q_text_ci = {
        "question": "Điền từ còn thiếu (không phân biệt hoa thường)",
        "type": "text_input",
        "correct_answer": "abc",
    }
    el_text_ci = build_single_problem_xml(q_text_ci)
    assert el_text_ci.get("markdown") == "Điền từ còn thiếu (không phân biệt hoa thường)\n= abc\n"
    sr = el_text_ci.find("stringresponse")
    assert sr is not None and sr.get("answer") == "abc" and sr.get("type") == "ci"
    tl = sr.find("textline")
    assert tl is not None and tl.get("size") == "20"

    # 4. Text input cs + additional_answer (a34d2e61edee4bef9e655f527b20fa90.xml)
    q_text_cs = {
        "question": "Đất nước hình chữ S có tên là gì?",
        "type": "text_input",
        "correct_answer": "Việt Nam",
        "additional_answers": ["ViệtNam"],
        "case_sensitive": True,
    }
    el_text_cs = build_single_problem_xml(q_text_cs)
    assert el_text_cs.get("markdown") == "null"
    sr2 = el_text_cs.find("stringresponse")
    assert sr2.get("type") == "cs"
    add_ans = sr2.find("additional_answer")
    assert add_ans is not None and add_ans.get("answer") == "ViệtNam"

    # 5. Dropdown (dbb518b9cecf4084b7fe74ca2fa0aef9.xml)
    q_drop = {
        "question": "Câu hỏi dạng dropdown:",
        "type": "dropdown",
        "choices": ["sai", "đúng", "sai"],
        "correct_answers": [1],
    }
    el_drop = build_single_problem_xml(q_drop)
    assert el_drop.get("markdown") == "Câu hỏi dạng dropdown:\n[[sai, (đúng), sai]]\n"
    opr = el_drop.find("optionresponse")
    assert opr is not None
    opi = opr.find("optioninput")
    assert opi is not None
    assert opi.get("options") == "('sai','đúng','sai')"
    assert opi.get("correct") == "đúng"


def test_library_exporter_with_all_three_new_types(tmp_path):
    questions = [
        {"name": "Cau-01", "question": "Text?", "type": "text_input", "correct_answer": "abc", "tags": ["t1"]},
        {"name": "Cau-02", "question": "Num?", "type": "numerical", "correct_answer": "3.33", "tolerance": "1%", "tags": ["t2"]},
        {"name": "Cau-03", "question": "Drop?", "type": "dropdown", "choices": ["A", "B"], "correct_answers": [1], "tags": ["t3"]},
    ]
    exporter = LibraryExporter()
    payload = {"questions": questions, "library_name": "Mixed Lib"}
    assert exporter.validate_data(payload) is True

    out_tar = str(tmp_path / "mixed_lib.tar.gz")
    assert exporter.export(payload, out_tar) is True
    assert os.path.exists(out_tar)

    with tarfile.open(out_tar, "r:gz") as tf:
        problem_files = [m for m in tf.getmembers() if m.name.startswith("library/problem/") and m.name.endswith(".xml")]
        assert len(problem_files) == 3


def test_questions_process_endpoint_new_formats():
    client = TestClient(app)
    for fmt, text in [
        ("text_input", "Câu text?\n= hello"),
        ("numerical", "Câu số?\n= 42 +-0.5"),
        ("dropdown", "Câu dropdown?\n[[sai, (đúng), sai2]]"),
    ]:
        resp = client.post(
            "/api/v1/questions/process",
            data={"questions_text": text, "mode": "custom", "user_format": fmt},
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["success"] is True
        assert len(body["questions"]) == 1
        assert body["questions"][0]["type"] == fmt
        assert body["questions"][0]["is_valid"] is True
