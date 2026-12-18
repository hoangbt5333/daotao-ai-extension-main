"""Tests for saved Homework/Exam assessment snapshots and full course export integration."""
from __future__ import annotations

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

from app.config.settings import get_settings
from app.main import app
from app.services.exam.assessment_store import (
    build_assessment_snapshot,
    delete_assessment,
    list_assessments,
    load_assessment_snapshot,
    save_assessment_snapshot,
    snapshot_to_parsed_library,
)
from app.services.exam.library_reader import filter_questions_and, parse_library_tarball
from app.services.export.openedx import OpenEdXExporter
from app.services.export.video_quiz_helper import validate_and_prepare_video_quiz_units

REF_DIR = Path(__file__).parent / "fixtures" / "reference"
LIB_TAR = REF_DIR / "library_kiem_tra.tar.gz"


def test_assessment_store_crud_and_minimal_snapshot(tmp_path):
    parsed = parse_library_tarball(LIB_TAR.read_bytes(), filename="library_kiem_tra.tar.gz")
    test_qs = filter_questions_and(parsed.questions, ["test"])
    assert len(test_qs) == 5

    hw_cfg = {
        "exam_name": "Homework Chương 1",
        "chapter_name": "Chương 1",
        "graded": True,
        "format": "Homework",
        "is_time_limited": False,
        "default_time_limit_minutes": 0,
        "enable_quiz_navigation": False,
        "enable_exam_result": False,
        "units": [
            {
                "title": "Bài tập 1",
                "visible_to_staff_only": False,
                "blocks": [
                    {
                        "type": "manual_select_question",
                        "hide_display_name": True,
                        "shuffle_questions": False,
                        "questions": [
                            {"block_id": test_qs[0].block_id},
                            {"block_id": test_qs[1].block_id},
                        ],
                    }
                ],
            }
        ],
    }

    snap = build_assessment_snapshot(hw_cfg, parsed)
    assert snap["title"] == "Homework Chương 1"
    assert snap["format"] == "Homework"
    assert snap["is_time_limited"] is False
    # Snapshot only persists the 2 selected questions, not all 67
    assert snap["total_questions_snapshot"] == 2
    assert len(snap["library_snapshot"]["questions"]) == 2

    base_dir = str(tmp_path)
    save_assessment_snapshot(snap, base_dir=base_dir)
    listed = list_assessments(base_dir=base_dir)
    assert len(listed) == 1
    assert listed[0]["assessment_id"] == snap["assessment_id"]

    loaded = load_assessment_snapshot(snap["assessment_id"], base_dir=base_dir)
    assert loaded is not None
    rehydrated_cfg, rehydrated_lib = snapshot_to_parsed_library(loaded)
    assert rehydrated_cfg["exam_name"] == "Homework Chương 1"
    assert len(rehydrated_lib.questions) == 2

    with pytest.raises(ValueError):
        load_assessment_snapshot("../escape", base_dir=base_dir)

    assert delete_assessment(snap["assessment_id"], base_dir=base_dir) is True
    assert delete_assessment(snap["assessment_id"], base_dir=base_dir) is False
    assert list_assessments(base_dir=base_dir) == []


def test_exam_assessment_api_crud(tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings().file, "assessment_dir", str(tmp_path))
    client = TestClient(app)

    res = client.post(
        "/api/v1/exam/parse-libraries",
        files={"files": ("library_kiem_tra.tar.gz", LIB_TAR.read_bytes(), "application/gzip")},
    )
    assert res.status_code == 200
    lib_data = res.json()["libraries"][0]
    session_id = lib_data["library_session_id"]

    payload = {
        "library_session_id": session_id,
        "exam_name": "HW Chương 2",
        "graded": True,
        "format": "Homework",
        "is_time_limited": False,
        "default_time_limit_minutes": 0,
        "enable_quiz_navigation": False,
        "enable_exam_result": False,
        "units": [
            {
                "title": "Phần 1",
                "visible_to_staff_only": False,
                "blocks": [
                    {
                        "type": "random_xblock_v2",
                        "rules": [{"tags": ["test"], "count": 3}],
                    }
                ],
            }
        ],
    }
    save_res = client.post("/api/v1/exam/assessments", json=payload)
    assert save_res.status_code == 200
    save_body = save_res.json()
    assert save_body["success"] is True
    aid = save_body["assessment"]["assessment_id"]
    assert save_body["assessment"]["total_questions_snapshot"] == 5

    list_res = client.get("/api/v1/exam/assessments")
    assert list_res.status_code == 200
    assert any(a["assessment_id"] == aid for a in list_res.json()["assessments"])

    detail_res = client.get(f"/api/v1/exam/assessments/{aid}")
    assert detail_res.status_code == 200
    assert detail_res.json()["snapshot"]["assessment_id"] == aid

    del_res = client.delete(f"/api/v1/exam/assessments/{aid}")
    assert del_res.status_code == 200
    assert del_res.json()["success"] is True


def test_export_full_course_with_video_quiz_homework_and_final_exam(tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings().file, "assessment_dir", str(tmp_path / "saved"))
    parsed = parse_library_tarball(LIB_TAR.read_bytes(), filename="library_kiem_tra.tar.gz")
    test_qs = filter_questions_and(parsed.questions, ["test"])

    hw1_snap = build_assessment_snapshot(
        {
            "exam_name": "Homework Chương 1",
            "graded": True,
            "format": "Homework",
            "is_time_limited": False,
            "default_time_limit_minutes": 0,
            "enable_quiz_navigation": False,
            "enable_exam_result": False,
            "units": [
                {
                    "title": "Bài tập chương 1",
                    "visible_to_staff_only": False,
                    "blocks": [
                        {
                            "type": "manual_select_question",
                            "hide_display_name": True,
                            "shuffle_questions": False,
                            "questions": [{"block_id": test_qs[0].block_id}],
                        }
                    ],
                }
            ],
        },
        parsed,
    )
    save_assessment_snapshot(hw1_snap)

    hw2_snap = build_assessment_snapshot(
        {
            "exam_name": "Homework Chương 2",
            "graded": True,
            "format": "Homework",
            "is_time_limited": False,
            "default_time_limit_minutes": 0,
            "enable_quiz_navigation": False,
            "enable_exam_result": False,
            "units": [
                {
                    "title": "Bài tập chương 2",
                    "visible_to_staff_only": False,
                    "blocks": [
                        {
                            "type": "random_xblock_v2",
                            "rules": [{"tags": ["test"], "count": 2}],
                        }
                    ],
                }
            ],
        },
        parsed,
    )
    # Test inline assessment_data path as well (hw2 not saved to disk, passed inline)

    final_snap = build_assessment_snapshot(
        {
            "exam_name": "Kiểm tra cuối khóa",
            "graded": True,
            "format": "Final Exam",
            "is_time_limited": True,
            "default_time_limit_minutes": 60,
            "is_locked_session": True,
            "locked_delay_time": 5,
            "enable_quiz_navigation": True,
            "enable_exam_result": True,
            "units": [
                {
                    "title": "Đề cuối khóa",
                    "visible_to_staff_only": False,
                    "blocks": [
                        {
                            "type": "manual_select_question",
                            "hide_display_name": True,
                            "shuffle_questions": False,
                            "questions": [
                                {"block_id": test_qs[1].block_id},
                                {"block_id": test_qs[2].block_id},
                            ],
                        }
                    ],
                }
            ],
        },
        parsed,
    )
    save_assessment_snapshot(final_snap)

    outline = [
        {
            "title": "Chương 1: Mở đầu",
            "subsections": [
                {
                    "title": "Bài 1.1: Video tương tác",
                    "units": [
                        {
                            "title": "Video Quiz 1",
                            "type": "video_quiz",
                            "video_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                            "content": "vq1.txt",
                        }
                    ],
                },
                {
                    "title": "Homework Chương 1",
                    "kind": "assessment",
                    "assessment_id": hw1_snap["assessment_id"],
                },
            ],
        },
        {
            "title": "Chương 2: Nâng cao",
            "subsections": [
                {
                    "title": "Bài 2.1: Tài liệu",
                    "units": [{"title": "Giới thiệu", "type": "text", "content": "Nội dung chương 2"}],
                },
                {
                    "title": "Homework Chương 2",
                    "kind": "assessment",
                    "assessment_data": hw2_snap,
                },
            ],
        },
        {
            "title": "Kiểm tra cuối khóa",
            "subsections": [
                {
                    "title": "Bài thi cuối khóa",
                    "kind": "assessment",
                    "assessment_id": final_snap["assessment_id"],
                }
            ],
        },
    ]

    txt_files = {
        "vq1.txt": "@time: 00:30\nCâu hỏi video?\n(x) Đúng\n( ) Sai\n".encode("utf-8")
    }
    errors = validate_and_prepare_video_quiz_units(outline, txt_files)
    assert errors == []

    tar_path = str(tmp_path / "full_course.tar.gz")
    exporter = OpenEdXExporter()
    ok = exporter.export(
        {
            "outline": outline,
            "questions": [],
            "uploaded_assets": [],
            "org": "SoDiTEC",
            "course": "COURSE101",
            "run": "2026-HK1",
            "grading_policy": {"Homework": 0.4, "Final Exam": 0.6},
        },
        tar_path,
    )
    assert ok is True

    with tarfile.open(tar_path, "r:gz") as tf:
        members = set(tf.getnames())
        assert "course/course.xml" in members
        assert "course/course/2026-HK1.xml" in members
        assert "course/policies/2026-HK1/policy.json" in members
        assert "course/policies/2026-HK1/grading_policy.json" in members

        # Check course/{run}.xml flags and advanced_modules
        run_root = etree.fromstring(tf.extractfile("course/course/2026-HK1.xml").read())
        assert run_root.get("enable_timed_exams") == "true"
        assert run_root.get("enable_subsection_gating") == "true"
        adv = set(json.loads(run_root.get("advanced_modules")))
        assert {
            "invideoquiz_v2",
            "manual_select_question",
            "random_xblock_v2",
            "quiz_navigation",
            "exam_result",
        }.issubset(adv)

        # Check policy.json
        pol = json.loads(tf.extractfile("course/policies/2026-HK1/policy.json").read().decode("utf-8"))
        assert pol["course/2026-HK1"]["enable_timed_exams"] is True
        assert pol["course/2026-HK1"]["enable_subsection_gating"] is True

        # Check grading_policy.json
        gp = json.loads(
            tf.extractfile("course/policies/2026-HK1/grading_policy.json").read().decode("utf-8")
        )
        by_type = {g["type"]: g for g in gp["GRADER"]}
        assert by_type["Homework"]["weight"] == 0.4
        assert by_type["Homework"]["min_count"] == 2
        assert by_type["Homework"]["drop_count"] == 0
        assert by_type["Final Exam"]["weight"] == 0.6
        assert by_type["Final Exam"]["min_count"] == 1

        # Check sequentials for Homework (not timed) vs Final Exam (timed 60m)
        seq_files = [m for m in members if m.startswith("course/sequential/") and m.endswith(".xml")]
        seqs = {}
        for sf in seq_files:
            sroot = etree.fromstring(tf.extractfile(sf).read())
            seqs[sroot.get("display_name")] = sroot

        assert seqs["Homework Chương 1"].get("graded") == "true"
        assert seqs["Homework Chương 1"].get("format") == "Homework"
        assert seqs["Homework Chương 1"].get("is_time_limited") == "false"

        assert seqs["Homework Chương 2"].get("graded") == "true"
        assert seqs["Homework Chương 2"].get("format") == "Homework"
        assert seqs["Homework Chương 2"].get("is_time_limited") == "false"

        assert seqs["Bài thi cuối khóa"].get("graded") == "true"
        assert seqs["Bài thi cuối khóa"].get("format") == "Final Exam"
        assert seqs["Bài thi cuối khóa"].get("is_time_limited") == "true"
        assert seqs["Bài thi cuối khóa"].get("default_time_limit_minutes") == "60"
        assert "Thống kê bài làm" in seqs

        # Verify all referenced problems in manual_select_question and random_xblock_v2 exist and have unique hex20
        all_problem_refs = []
        for m in members:
            if m.startswith("course/manual_select_question/") or m.startswith("course/random_xblock_v2/"):
                broot = etree.fromstring(tf.extractfile(m).read())
                for pref in broot.findall("problem"):
                    uid = pref.get("url_name")
                    all_problem_refs.append(uid)
                    assert f"course/problem/{uid}.xml" in members

        assert len(all_problem_refs) == len(set(all_problem_refs)), "Duplicate hex20 problem IDs found!"


def test_export_endpoint_rejects_missing_assessment(tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings().file, "assessment_dir", str(tmp_path / "empty_saved"))
    client = TestClient(app)

    outline = {
        "outline": [
            {
                "title": "Chương 1",
                "subsections": [
                    {
                        "title": "Homework bị thiếu",
                        "kind": "assessment",
                        "assessment_id": "nonexistent1234",
                    }
                ],
            }
        ]
    }
    res = client.post(
        "/api/v1/export/",
        data={
            "outline": json.dumps(outline),
            "questions": json.dumps([]),
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["success"] is False
    assert "Homework bị thiếu" in body["message"]
