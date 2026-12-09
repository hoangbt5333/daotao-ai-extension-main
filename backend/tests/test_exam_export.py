"""Tests for Library parsing, AND-tag filtering, Exam OLX builder, and /api/v1/exam endpoints."""
import io
import json
import os
import sys
import tarfile
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

import pytest
from fastapi.testclient import TestClient
from lxml import etree

from app.main import app
from app.services.exam.library_reader import filter_questions_and, parse_library_tarball
from app.services.export.exam import ExamExporter
from app.services.export.exam_olx_builder import vn_to_utc_iso

REF_DIR = Path(__file__).parent / "fixtures" / "reference"
LIB_TAR = REF_DIR / "library_kiem_tra.tar.gz"


def test_parse_library_tarball_and_filter_and():
    raw = LIB_TAR.read_bytes()
    parsed = parse_library_tarball(raw, filename="library_kiem_tra.tar.gz")

    assert parsed.org == "SoDiTEC"
    assert parsed.library == "2025"
    assert parsed.library_id == "library-v1:SoDiTEC+2025"
    assert len(parsed.questions) == 67

    # Single tag filter
    test_qs = filter_questions_and(parsed.questions, ["test"])
    assert len(test_qs) == 5

    # Multi-tag AND filter: must contain ALL selected tags
    both_qs = filter_questions_and(parsed.questions, ["Mạng máy tính", "Bảo mật"])
    assert len(both_qs) >= 1
    for q in both_qs:
        assert {"Mạng máy tính", "Bảo mật"}.issubset(set(q.tags))

    # Disjoint tags -> 0 matches
    none_qs = filter_questions_and(parsed.questions, ["Mạng máy tính", "Apple"])
    assert none_qs == []


def test_parse_library_rejects_path_traversal_and_invalid_tar():
    with pytest.raises(ValueError):
        parse_library_tarball(b"not a tar gz", filename="bad.tar.gz")

    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tf:
        ti = tarfile.TarInfo(name="../evil.xml")
        data = b"<library/>"
        ti.size = len(data)
        tf.addfile(ti, io.BytesIO(data))
    with pytest.raises(ValueError, match="không an toàn"):
        parse_library_tarball(buf.getvalue(), filename="evil.tar.gz")


def test_vn_to_utc_iso():
    assert vn_to_utc_iso("2026-01-01T08:00") == "2026-01-01T01:00:00+00:00"
    assert vn_to_utc_iso("2026-12-07T18:30:00") == "2026-12-07T11:30:00+00:00"


def test_exam_exporter_full_olx_integrity(tmp_path):
    parsed = parse_library_tarball(LIB_TAR.read_bytes(), filename="library_kiem_tra.tar.gz")
    test_qs = filter_questions_and(parsed.questions, ["test"])
    assert len(test_qs) >= 2

    exam_config = {
        "exam_name": "Đề thi giữa kỳ",
        "chapter_name": "Thi giữa kỳ",
        "org": "SoDiTEC",
        "course": "Test01",
        "run": "2026",
        "graded": True,
        "format": "Midterm Exam",
        "start": "2026-01-01T15:00",  # 08:00 UTC
        "due": "2026-12-07T18:30",    # 11:30 UTC
        "hide_after_due": True,
        "show_correctness": "never",
        "is_time_limited": True,
        "default_time_limit_minutes": 90,
        "is_locked_session": True,
        "locked_delay_time": 5,
        "enable_quiz_navigation": True,
        "enable_exam_result": True,
        "publish_on_import": True,
        "units": [
            {
                "title": "Unit1",
                "visible_to_staff_only": False,
                "blocks": [
                    {
                        "type": "manual_select_question",
                        "hide_display_name": True,
                        "shuffle_questions": False,
                        "questions": [
                            {"block_id": test_qs[0].block_id, "max_attempts": 6, "weight": 4.0},
                            {"block_id": test_qs[1].block_id, "max_attempts": 5, "weight": 3.0},
                        ],
                    }
                ],
            },
            {
                "title": "Unit2 - Random by Tag",
                "visible_to_staff_only": False,
                "blocks": [
                    {
                        "type": "random_xblock_v2",
                        "rules": [
                            {"tags": ["Kiểm thử chung 1"], "count": 1},
                            {"tags": ["test"], "count": 1},
                        ],
                    }
                ],
            },
            {
                "title": "Unit3 - Random All",
                "visible_to_staff_only": True,
                "blocks": [
                    {
                        "type": "random_xblock_v2",
                        "rules": [],
                        "max_count": 3,
                    }
                ],
            },
        ],
    }

    out_tar = tmp_path / "exam_out.tar.gz"
    exporter = ExamExporter()
    assert exporter.export({"exam_config": exam_config, "library": parsed}, str(out_tar))
    assert out_tar.exists()

    with tarfile.open(out_tar, "r:gz") as tf:
        names = set(tf.getnames())
        assert "course/course.xml" in names
        assert "course/course/2026.xml" in names
        assert "course/policies/2026/policy.json" in names
        assert "course/policies/2026/grading_policy.json" in names

        course_2026 = etree.fromstring(tf.extractfile("course/course/2026.xml").read())
        assert course_2026.get("enable_timed_exams") == "true"
        assert course_2026.get("enable_subsection_gating") == "true"
        adv = json.loads(course_2026.get("advanced_modules"))
        assert set(adv) == {"quiz_navigation", "manual_select_question", "random_xblock_v2", "exam_result"}

        policy = json.loads(tf.extractfile("course/policies/2026/policy.json").read())
        assert policy["course/2026"]["enable_timed_exams"] is True
        assert policy["course/2026"]["enable_subsection_gating"] is True

        chap_id = course_2026.find("chapter").get("url_name")
        chap_xml = etree.fromstring(tf.extractfile(f"course/chapter/{chap_id}.xml").read())
        seq_ids = [s.get("url_name") for s in chap_xml.findall("sequential")]
        assert len(seq_ids) == 2  # Exam + Thống kê bài làm

        exam_seq = etree.fromstring(tf.extractfile(f"course/sequential/{seq_ids[0]}.xml").read())
        assert exam_seq.get("display_name") == "Đề thi giữa kỳ"
        assert exam_seq.get("graded") == "true"
        assert exam_seq.get("format") == "Midterm Exam"
        assert exam_seq.get("hide_after_due") == "true"
        assert exam_seq.get("show_correctness") == "never"
        assert exam_seq.get("is_time_limited") == "true"
        assert exam_seq.get("default_time_limit_minutes") == "90"
        assert exam_seq.get("is_locked_session") == "true"
        assert exam_seq.get("locked_delay_time") == "5"
        assert json.loads(exam_seq.get("start")) == "2026-01-01T08:00:00+00:00"
        assert json.loads(exam_seq.get("due")) == "2026-12-07T11:30:00+00:00"

        vert_ids = [v.get("url_name") for v in exam_seq.findall("vertical")]
        assert len(vert_ids) == 3

        # Unit 1: quiz_navigation first + manual_select_question
        v1 = etree.fromstring(tf.extractfile(f"course/vertical/{vert_ids[0]}.xml").read())
        assert v1[0].tag == "quiz_navigation"
        assert v1[0].get("xblock-family") == "xblock.v1"
        msq_id = v1.find("manual_select_question").get("url_name")
        msq = etree.fromstring(tf.extractfile(f"course/manual_select_question/{msq_id}.xml").read())
        msq_prob_ids = [p.get("url_name") for p in msq.findall("problem")]
        assert len(msq_prob_ids) == 2
        p0 = etree.fromstring(tf.extractfile(f"course/problem/{msq_prob_ids[0]}.xml").read())
        assert p0.get("display_name") is None
        assert p0.get("tags") is None
        assert p0.get("markdown") == "null"
        assert p0.get("max_attempts") == "6"
        assert p0.get("weight") == "4.0"

        # Unit 2: random_xblock_v2 with tag rules -> ONLY matching 6 problems copied
        v2 = etree.fromstring(tf.extractfile(f"course/vertical/{vert_ids[1]}.xml").read())
        r1_id = v2.find("random_xblock_v2").get("url_name")
        r1 = etree.fromstring(tf.extractfile(f"course/random_xblock_v2/{r1_id}.xml").read())
        r1_prob_ids = [p.get("url_name") for p in r1.findall("problem")]
        assert len(r1_prob_ids) == 6  # 1 + 5 matching problems, NOT all 67
        assert r1.get("source_library_id") == "library-v1:SoDiTEC+2025"
        assert r1.get("source_library_version") == ""
        pool1 = json.loads(r1.get("candidates_pool"))
        assert len(pool1[0]["candidate"]) == 1
        assert len(pool1[1]["candidate"]) == 5

        # Unit 3: visible_to_staff_only + random_xblock_v2 without tags -> ALL 67 problems copied
        v3 = etree.fromstring(tf.extractfile(f"course/vertical/{vert_ids[2]}.xml").read())
        assert v3.get("visible_to_staff_only") == "true"
        r2_id = v3.find("random_xblock_v2").get("url_name")
        r2 = etree.fromstring(tf.extractfile(f"course/random_xblock_v2/{r2_id}.xml").read())
        r2_prob_ids = [p.get("url_name") for p in r2.findall("problem")]
        assert len(r2_prob_ids) == 67
        assert set(r1_prob_ids).isdisjoint(set(r2_prob_ids))
        assert set(msq_prob_ids).isdisjoint(set(r1_prob_ids))

        # Result subsection
        res_seq = etree.fromstring(tf.extractfile(f"course/sequential/{seq_ids[1]}.xml").read())
        assert res_seq.get("display_name") == "Thống kê bài làm"
        res_vert_id = res_seq.find("vertical").get("url_name")
        res_vert = etree.fromstring(tf.extractfile(f"course/vertical/{res_vert_id}.xml").read())
        assert res_vert.find("exam_result") is not None


def test_exam_exporter_draft_mode(tmp_path):
    """Default publish_on_import=False must export units/blocks/problems under course/drafts/."""
    parsed = parse_library_tarball(LIB_TAR.read_bytes(), filename="library_kiem_tra.tar.gz")
    test_qs = filter_questions_and(parsed.questions, ["test"])

    exam_config = {
        "exam_name": "Đề thi Draft",
        "chapter_name": "Thi thử",
        "org": "SoDiTEC",
        "course": "Test01",
        "run": "2025",
        "enable_quiz_navigation": True,
        "enable_exam_result": True,
        "units": [
            {
                "title": "Unit 1",
                "blocks": [
                    {
                        "type": "manual_select_question",
                        "questions": [{"block_id": test_qs[0].block_id}],
                    }
                ],
            },
            {
                "title": "Unit 2",
                "blocks": [
                    {
                        "type": "random_xblock_v2",
                        "rules": [{"tags": ["test"], "count": 2}],
                    }
                ],
            },
        ],
    }

    out_tar = tmp_path / "exam_draft.tar.gz"
    exporter = ExamExporter()
    assert exporter.export({"exam_config": exam_config, "library": parsed}, str(out_tar))

    with tarfile.open(out_tar, "r:gz") as tf:
        names = set(tf.getnames())
        # Nothing in published vertical/problem/manual_select_question/random_xblock_v2
        assert not any(n.startswith("course/vertical/") for n in names)
        assert not any(n.startswith("course/problem/") for n in names)
        assert not any(n.startswith("course/manual_select_question/") for n in names)
        assert not any(n.startswith("course/random_xblock_v2/") for n in names)

        course_2025 = etree.fromstring(tf.extractfile("course/course/2025.xml").read())
        chap_id = course_2025.find("chapter").get("url_name")
        chap_xml = etree.fromstring(tf.extractfile(f"course/chapter/{chap_id}.xml").read())
        seq_ids = [s.get("url_name") for s in chap_xml.findall("sequential")]
        assert len(seq_ids) == 2

        # Sequentials must have NO <vertical> children in draft mode
        exam_seq = etree.fromstring(tf.extractfile(f"course/sequential/{seq_ids[0]}.xml").read())
        assert exam_seq.findall("vertical") == []

        draft_verts = sorted(n for n in names if n.startswith("course/drafts/vertical/") and n.endswith(".xml"))
        assert len(draft_verts) == 3  # Unit 1, Unit 2, Kết quả

        by_title = {}
        for dv in draft_verts:
            v_elem = etree.fromstring(tf.extractfile(dv).read())
            by_title[v_elem.get("display_name")] = v_elem

        assert by_title["Unit 1"].get("parent_url") == f"block-v1:SoDiTEC+Test01+2025+type@sequential+block@{seq_ids[0]}"
        assert by_title["Unit 1"].get("index_in_children_list") == "0"
        assert by_title["Unit 1"][0].tag == "quiz_navigation"

        assert by_title["Unit 2"].get("parent_url") == f"block-v1:SoDiTEC+Test01+2025+type@sequential+block@{seq_ids[0]}"
        assert by_title["Unit 2"].get("index_in_children_list") == "1"

        assert by_title["Kết quả"].get("parent_url") == f"block-v1:SoDiTEC+Test01+2025+type@sequential+block@{seq_ids[1]}"
        assert by_title["Kết quả"].get("index_in_children_list") == "0"
        assert by_title["Kết quả"].find("exam_result") is not None

        draft_probs = [n for n in names if n.startswith("course/drafts/problem/") and n.endswith(".xml")]
        assert len(draft_probs) == 1 + 5  # 1 manual + 5 matching tag "test"


def test_exam_api_parse_and_export_with_validation():
    client = TestClient(app)

    # 1. Parse library
    with open(LIB_TAR, "rb") as f:
        resp = client.post(
            "/api/v1/exam/parse-libraries",
            files={"files": ("library_kiem_tra.tar.gz", f, "application/gzip")},
        )
    assert resp.status_code == 200
    body = resp.json()
    assert body["success"] is True
    lib_info = body["libraries"][0]
    session_id = lib_info["library_session_id"]
    assert lib_info["total_questions"] == 67

    # 2. Tier-2 validation: start >= due should fail
    bad_payload = {
        "library_session_id": session_id,
        "exam_name": "TestInvalidDate",
        "start": "2026-12-10T10:00",
        "due": "2026-12-01T10:00",
        "units": [
            {
                "title": "U1",
                "blocks": [{"type": "random_xblock_v2", "rules": [], "max_count": 2}],
            }
        ],
    }
    res_bad = client.post("/api/v1/exam/export", json=bad_payload)
    assert res_bad.status_code == 200
    assert res_bad.json()["success"] is False
    assert "start" in res_bad.json()["message"].lower()

    # 3. Tier-2 validation: count > available AND-tag count should fail
    bad_count_payload = {
        "library_session_id": session_id,
        "exam_name": "TestInvalidCount",
        "units": [
            {
                "title": "U1",
                "blocks": [
                    {
                        "type": "random_xblock_v2",
                        "rules": [{"tags": ["Kiểm thử chung 1"], "count": 5}],
                    }
                ],
            }
        ],
    }
    res_bad_count = client.post("/api/v1/exam/export", json=bad_count_payload)
    assert res_bad_count.status_code == 200
    assert res_bad_count.json()["success"] is False

    # 4. Valid export
    good_payload = {
        "library_session_id": session_id,
        "exam_name": "TestExamAPI",
        "units": [
            {
                "title": "U1",
                "blocks": [
                    {
                        "type": "random_xblock_v2",
                        "rules": [{"tags": ["test"], "count": 2}],
                    }
                ],
            }
        ],
    }
    res_ok = client.post("/api/v1/exam/export", json=good_payload)
    assert res_ok.status_code == 200
    ok_json = res_ok.json()
    assert ok_json["success"] is True
    assert ok_json["tar_file"].endswith(".tar.gz")
    exported_path = Path("exports") / os.path.basename(ok_json["tar_file"])
    if exported_path.exists():
        exported_path.unlink()
