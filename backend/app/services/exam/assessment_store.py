"""Self-contained JSON storage for temporarily saved Homework / Exam assessments."""
from __future__ import annotations

import json
import os
import re
import uuid
from dataclasses import asdict
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from app.config.settings import get_settings
from app.services.exam.library_reader import (
    ParsedLibrary,
    ParsedLibraryQuestion,
    filter_questions_and,
)

_SAFE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{4,64}$")


def get_assessment_dir(base_dir: Optional[str] = None) -> str:
    """Resolve and ensure the directory used to persist assessment JSON files."""
    target = base_dir or get_settings().file.assessment_dir
    os.makedirs(target, exist_ok=True)
    return target


def _validate_assessment_id(assessment_id: str) -> str:
    clean = (assessment_id or "").strip()
    if not _SAFE_ID_RE.match(clean):
        raise ValueError("Mã bài tập/đề thi không hợp lệ.")
    return clean


def extract_needed_questions(
    exam_config: Dict[str, Any], library: ParsedLibrary
) -> List[ParsedLibraryQuestion]:
    """Extract only the questions required by manual/random blocks in exam_config."""
    needed_ids: Set[str] = set()
    need_all = False

    for unit in exam_config.get("units") or []:
        for block in unit.get("blocks") or []:
            btype = block.get("type")
            if btype == "manual_select_question":
                for item in block.get("questions") or []:
                    bid = (item.get("block_id") or "").strip()
                    if bid:
                        needed_ids.add(bid)
            elif btype == "random_xblock_v2":
                rules = block.get("rules") or []
                if rules:
                    for rule in rules:
                        matched = filter_questions_and(library.questions, rule.get("tags") or [])
                        for q in matched:
                            needed_ids.add(q.block_id)
                else:
                    need_all = True

    if need_all:
        return list(library.questions)

    return [q for q in library.questions if q.block_id in needed_ids]


def build_assessment_snapshot(
    exam_config: Dict[str, Any],
    library: ParsedLibrary,
    assessment_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Build a self-contained JSON snapshot containing exam_config and required XML questions."""
    aid = _validate_assessment_id(assessment_id) if assessment_id else uuid.uuid4().hex
    units = exam_config.get("units") or []
    total_blocks = sum(len(u.get("blocks") or []) for u in units)
    needed_questions = extract_needed_questions(exam_config, library)

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {
        "schema_version": 1,
        "assessment_id": aid,
        "title": (exam_config.get("exam_name") or "Bài kiểm tra").strip(),
        "format": (exam_config.get("format") or "Homework").strip(),
        "graded": bool(exam_config.get("graded", True)),
        "is_time_limited": bool(exam_config.get("is_time_limited", False)),
        "default_time_limit_minutes": int(exam_config.get("default_time_limit_minutes") or 0),
        "total_units": len(units),
        "total_blocks": total_blocks,
        "total_questions_snapshot": len(needed_questions),
        "created_at": now_iso,
        "exam_config": dict(exam_config),
        "library_snapshot": {
            "filename": library.filename,
            "org": library.org,
            "library": library.library,
            "library_id": library.library_id,
            "display_name": library.display_name,
            "questions": [asdict(q) for q in needed_questions],
        },
    }


def to_summary_dict(snapshot: Dict[str, Any]) -> Dict[str, Any]:
    """Return lightweight metadata for listing saved assessments without heavy XML payloads."""
    lib_meta = snapshot.get("library_snapshot") or {}
    return {
        "assessment_id": snapshot.get("assessment_id", ""),
        "title": snapshot.get("title", ""),
        "format": snapshot.get("format", "Homework"),
        "graded": bool(snapshot.get("graded", True)),
        "is_time_limited": bool(snapshot.get("is_time_limited", False)),
        "default_time_limit_minutes": int(snapshot.get("default_time_limit_minutes") or 0),
        "total_units": int(snapshot.get("total_units") or 0),
        "total_blocks": int(snapshot.get("total_blocks") or 0),
        "total_questions_snapshot": int(
            snapshot.get("total_questions_snapshot") or len(lib_meta.get("questions") or [])
        ),
        "library_display_name": lib_meta.get("display_name", ""),
        "library_id": lib_meta.get("library_id", ""),
        "created_at": snapshot.get("created_at", ""),
    }


def snapshot_to_parsed_library(snapshot: Dict[str, Any]) -> Tuple[Dict[str, Any], ParsedLibrary]:
    """Rehydrate (exam_config, ParsedLibrary) from a saved assessment JSON snapshot."""
    if not isinstance(snapshot, dict):
        raise ValueError("Dữ liệu snapshot bài tập/đề thi không hợp lệ.")

    exam_config = snapshot.get("exam_config")
    lib_snap = snapshot.get("library_snapshot")
    if not isinstance(exam_config, dict) or not (exam_config.get("units") or []):
        raise ValueError("Snapshot thiếu cấu hình 'exam_config' hoặc danh sách 'units'.")
    if not isinstance(lib_snap, dict):
        raise ValueError("Snapshot thiếu dữ liệu câu hỏi 'library_snapshot'.")

    org = (lib_snap.get("org") or "").strip()
    lib_code = (lib_snap.get("library") or "").strip()
    if not org or not lib_code:
        raise ValueError("Snapshot thiếu thông tin 'org' hoặc 'library'.")

    raw_questions = lib_snap.get("questions") or []
    questions = [
        ParsedLibraryQuestion(
            block_id=q["block_id"],
            display_name=q.get("display_name") or q["block_id"],
            tags=list(q.get("tags") or []),
            question_type=q.get("question_type") or "unknown",
            question_text=q.get("question_text") or "",
            raw_xml=q["raw_xml"],
        )
        for q in raw_questions
        if isinstance(q, dict) and q.get("block_id") and q.get("raw_xml")
    ]
    if not questions:
        raise ValueError("Snapshot không chứa câu hỏi hợp lệ nào.")

    parsed = ParsedLibrary(
        library_session_id=snapshot.get("assessment_id") or "snapshot",
        filename=lib_snap.get("filename") or "snapshot.json",
        org=org,
        library=lib_code,
        library_id=lib_snap.get("library_id") or f"library-v1:{org}+{lib_code}",
        display_name=lib_snap.get("display_name") or f"{org}/{lib_code}",
        questions=questions,
    )
    return dict(exam_config), parsed


def save_assessment_snapshot(
    snapshot: Dict[str, Any], base_dir: Optional[str] = None
) -> Dict[str, Any]:
    """Persist an assessment snapshot JSON to disk."""
    aid = _validate_assessment_id(snapshot.get("assessment_id", ""))
    directory = get_assessment_dir(base_dir)
    path = os.path.join(directory, f"{aid}.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(snapshot, f, ensure_ascii=False, indent=2)
    return snapshot


def load_assessment_snapshot(
    assessment_id: str, base_dir: Optional[str] = None
) -> Optional[Dict[str, Any]]:
    """Load an assessment snapshot JSON from disk, returning None if not found."""
    aid = _validate_assessment_id(assessment_id)
    directory = get_assessment_dir(base_dir)
    path = os.path.join(directory, f"{aid}.json")
    if not os.path.exists(path):
        return None
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def list_assessments(base_dir: Optional[str] = None) -> List[Dict[str, Any]]:
    """List summaries of all saved assessments sorted newest first."""
    directory = get_assessment_dir(base_dir)
    items: List[Dict[str, Any]] = []
    for fname in os.listdir(directory):
        if not fname.endswith(".json"):
            continue
        path = os.path.join(directory, fname)
        if not os.path.isfile(path):
            continue
        try:
            with open(path, "r", encoding="utf-8") as f:
                snap = json.load(f)
            items.append(to_summary_dict(snap))
        except Exception:
            continue
    items.sort(key=lambda x: x.get("created_at") or "", reverse=True)
    return items


def delete_assessment(assessment_id: str, base_dir: Optional[str] = None) -> bool:
    """Delete a saved assessment JSON file; returns True if deleted."""
    aid = _validate_assessment_id(assessment_id)
    directory = get_assessment_dir(base_dir)
    path = os.path.join(directory, f"{aid}.json")
    if not os.path.exists(path):
        return False
    os.remove(path)
    return True
