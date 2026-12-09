"""Shared OLX builder for Open edX exams (used by ExamExporter and future OpenEdXExporter integration)."""
from __future__ import annotations

import json
import os
import random
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set

from lxml import etree

from app.services.exam.library_reader import (
    ParsedLibrary,
    ParsedLibraryQuestion,
    filter_questions_and,
)

VN_TZ = timezone(timedelta(hours=7))


def _gen_uuid32() -> str:
    return uuid.uuid4().hex


def _gen_hex20(used_ids: Set[str]) -> str:
    """Generate a unique 20-char hex ID matching Open edX Studio block copies."""
    while True:
        candidate = uuid.uuid4().hex[:20]
        if candidate not in used_ids:
            used_ids.add(candidate)
            return candidate


def vn_to_utc_iso(dt_str: str) -> str:
    """Convert a Vietnam local time (UTC+7) or aware ISO datetime string to UTC ISO-8601."""
    raw = (dt_str or "").strip()
    if not raw:
        raise ValueError("Thời gian không được để trống.")
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    dt = datetime.fromisoformat(raw)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=VN_TZ)
    utc_dt = dt.astimezone(timezone.utc)
    return utc_dt.strftime("%Y-%m-%dT%H:%M:%S+00:00")


def clone_problem_xml(
    raw_xml: str,
    *,
    hide_display_name: bool = True,
    markdown_mode: str = "remove",
    max_attempts: Optional[int] = None,
    weight: Optional[float] = None,
) -> bytes:
    """Clone a library <problem> XML for inclusion in a course.

    Args:
        raw_xml: Original XML string from library/problem/{id}.xml.
        hide_display_name: Strip display_name attribute when True.
        markdown_mode: 'null' sets markdown="null" (manual_select_question);
                       'remove' deletes markdown attribute (random_xblock_v2).
        max_attempts: Optional max_attempts override.
        weight: Optional weight override.
    """
    root = etree.fromstring(raw_xml.encode("utf-8"))
    root.attrib.pop("tags", None)
    if hide_display_name:
        root.attrib.pop("display_name", None)

    if markdown_mode == "null":
        root.set("markdown", "null")
    elif markdown_mode == "remove":
        root.attrib.pop("markdown", None)

    if max_attempts is not None:
        root.set("max_attempts", str(int(max_attempts)))
    if weight is not None:
        root.set("weight", str(float(weight)))

    return etree.tostring(root, encoding="utf-8", pretty_print=True)


def _write_xml(path: str, elem: etree._Element) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = etree.tostring(elem, encoding="utf-8", pretty_print=True)
    with open(path, "wb") as f:
        f.write(data)


def _build_sequential_element(
    display_name: str,
    *,
    graded: bool = False,
    exam_format: str = "",
    start_utc: Optional[str] = None,
    due_utc: Optional[str] = None,
    hide_after_due: bool = False,
    show_correctness: str = "never",
    is_time_limited: bool = False,
    time_limit_minutes: int = 0,
    is_locked_session: bool = False,
    locked_delay_time: int = 0,
    vertical_ids: Optional[List[str]] = None,
) -> etree._Element:
    seq = etree.Element("sequential")
    seq.set("display_name", display_name)
    seq.set("default_time_limit_minutes", str(time_limit_minutes if is_time_limited else 0))
    if due_utc:
        seq.set("due", json.dumps(due_utc))
    seq.set("exam_review_rules", "")
    if graded and exam_format:
        seq.set("format", exam_format)
    if graded:
        seq.set("graded", "true")
    if hide_after_due:
        seq.set("hide_after_due", "true")
    seq.set("is_locked_session", "true" if is_locked_session else "false")
    seq.set("is_onboarding_exam", "false")
    seq.set("is_practice_exam", "false")
    seq.set("is_proctored_enabled", "false")
    seq.set("is_random_publish_time", "true")
    seq.set("is_time_limited", "true" if is_time_limited else "false")
    seq.set("locked_delay_time", str(locked_delay_time if is_locked_session else 0))
    seq.set("random_duration", "2")
    if graded:
        seq.set("show_correctness", show_correctness)
    if start_utc:
        seq.set("start", json.dumps(start_utc))

    for vid in vertical_ids or []:
        v_ref = etree.SubElement(seq, "vertical")
        v_ref.set("url_name", vid)
    return seq


def _build_manual_select_block(
    content_dir: str,
    block_cfg: Dict[str, Any],
    library: ParsedLibrary,
    q_by_id: Dict[str, ParsedLibraryQuestion],
    used_hex20: Set[str],
    library_version: str,
) -> str:
    """Create manual_select_question/{uuid}.xml and its cloned problem/{hex20}.xml files."""
    block_uuid = _gen_uuid32()
    selected_items: List[Dict[str, Any]] = list(block_cfg.get("questions", []))
    if block_cfg.get("shuffle_questions"):
        random.shuffle(selected_items)

    hide_display_name = bool(block_cfg.get("hide_display_name", True))
    questions_selected_meta: List[Dict[str, str]] = []
    child_hex20_ids: List[str] = []

    for item in selected_items:
        bid = item["block_id"]
        q = q_by_id.get(bid)
        if not q:
            raise ValueError(f"Không tìm thấy câu hỏi '{bid}' trong thư viện '{library.library_id}'.")

        hex20 = _gen_hex20(used_hex20)
        child_hex20_ids.append(hex20)

        prob_bytes = clone_problem_xml(
            q.raw_xml,
            hide_display_name=hide_display_name,
            markdown_mode="null",
            max_attempts=item.get("max_attempts"),
            weight=item.get("weight"),
        )
        prob_path = os.path.join(content_dir, "problem", f"{hex20}.xml")
        os.makedirs(os.path.dirname(prob_path), exist_ok=True)
        with open(prob_path, "wb") as f:
            f.write(prob_bytes)

        questions_selected_meta.append(
            {
                "display_name": q.display_name,
                "id": (
                    f"lib-block-v1:{library.org}+{library.library}+branch@library"
                    f"+version@{library_version}+type@problem+block@{q.block_id}"
                ),
                "library_key": library.library_id,
                "library_version": library_version,
                "block_id": q.block_id,
                "tags": ", ".join(q.tags),
            }
        )

    elem = etree.Element("manual_select_question")
    elem.set("library_infor", json.dumps([[library.library_id, library_version]]))
    elem.set("questions_selected", json.dumps(questions_selected_meta))
    for hex20 in child_hex20_ids:
        p_ref = etree.SubElement(elem, "problem")
        p_ref.set("url_name", hex20)

    _write_xml(os.path.join(content_dir, "manual_select_question", f"{block_uuid}.xml"), elem)
    return block_uuid


def _build_random_xblock_v2(
    content_dir: str,
    block_cfg: Dict[str, Any],
    library: ParsedLibrary,
    used_hex20: Set[str],
    library_version: str,
) -> str:
    """Create random_xblock_v2/{uuid}.xml and clone matching (or all) problem XMLs."""
    block_uuid = _gen_uuid32()
    rules: List[Dict[str, Any]] = block_cfg.get("rules") or []

    if rules:
        # Mode 1: Copy ONLY problems matching at least one (AND-tag) rule.
        matched_per_rule: List[tuple[List[str], int, List[ParsedLibraryQuestion]]] = []
        union_questions: List[ParsedLibraryQuestion] = []
        seen_bids: Set[str] = set()

        for rule in rules:
            rule_tags = [t.strip() for t in (rule.get("tags") or []) if t and t.strip()]
            count = int(rule.get("count", 0))
            matched = filter_questions_and(library.questions, rule_tags)
            if count < 1 or count > len(matched):
                raise ValueError(
                    f"Rule tag {rule_tags} yêu cầu {count} câu nhưng thư viện chỉ có {len(matched)} câu khớp."
                )
            matched_per_rule.append((rule_tags, count, matched))
            for q in matched:
                if q.block_id not in seen_bids:
                    seen_bids.add(q.block_id)
                    union_questions.append(q)

        questions_to_clone = union_questions
    else:
        # Mode 2: No tag selected -> copy ALL questions in the library.
        total_count = int(block_cfg.get("max_count", 0))
        if total_count < 1 or total_count > len(library.questions):
            raise ValueError(
                f"Số câu ngẫu nhiên ({total_count}) vượt quá tổng số câu trong thư viện ({len(library.questions)})."
            )
        matched_per_rule = [([], total_count, list(library.questions))]
        questions_to_clone = list(library.questions)

    bid_to_hex20: Dict[str, str] = {}
    cloned_hex20_order: List[str] = []
    for q in questions_to_clone:
        hex20 = _gen_hex20(used_hex20)
        bid_to_hex20[q.block_id] = hex20
        cloned_hex20_order.append(hex20)
        prob_bytes = clone_problem_xml(
            q.raw_xml,
            hide_display_name=True,
            markdown_mode="remove",
        )
        prob_path = os.path.join(content_dir, "problem", f"{hex20}.xml")
        os.makedirs(os.path.dirname(prob_path), exist_ok=True)
        with open(prob_path, "wb") as f:
            f.write(prob_bytes)

    tags_attr = [r_tags for r_tags, _, _ in matched_per_rule]
    list_quantity_attr = [r_count for _, r_count, _ in matched_per_rule]
    max_count_val = sum(list_quantity_attr)
    set_of_tags_attr = [[r_tags, r_count] for r_tags, r_count, _ in matched_per_rule]
    candidates_pool_attr = [
        {
            "tag": r_tags,
            "candidate": [["problem", bid_to_hex20[q.block_id]] for q in r_matched],
        }
        for r_tags, _, r_matched in matched_per_rule
    ]

    elem = etree.Element("random_xblock_v2")
    elem.set("candidates_pool", json.dumps(candidates_pool_attr))
    elem.set("list_quantity", json.dumps(list_quantity_attr))
    elem.set("max_count", str(max_count_val))
    elem.set("set_of_tags", json.dumps(set_of_tags_attr))
    elem.set("source_library_id", library.library_id)
    elem.set("source_library_version", library_version)
    elem.set("tags", json.dumps(tags_attr))

    for hex20 in cloned_hex20_order:
        p_ref = etree.SubElement(elem, "problem")
        p_ref.set("url_name", hex20)

    _write_xml(os.path.join(content_dir, "random_xblock_v2", f"{block_uuid}.xml"), elem)
    return block_uuid


def build_exam_olx(
    course_dir: str,
    exam_config: Dict[str, Any],
    library: ParsedLibrary,
    used_hex20: Optional[Set[str]] = None,
) -> Dict[str, Any]:
    """Build OLX XML files for an exam subsection (and optional exam_result subsection).

    Args:
        course_dir: Path to the `course/` directory inside the OLX tree.
        exam_config: Normalized exam configuration dictionary.
        library: ParsedLibrary selected as the single question bank for this exam.
        used_hex20: Optional shared set of 20-char hex IDs to avoid collisions.

    Returns:
        Dict with `sequential_ids`, `used_advanced_modules`,
        `enable_timed_exams`, and `enable_subsection_gating`.
    """
    if used_hex20 is None:
        used_hex20 = set()

    q_by_id = {q.block_id: q for q in library.questions}
    library_version = str(exam_config.get("library_version") or "")
    used_modules: Set[str] = set()

    units = exam_config.get("units") or []
    if not units:
        raise ValueError("Đề thi phải có ít nhất 1 phần (Unit).")

    publish_on_import = bool(exam_config.get("publish_on_import", False))
    content_dir = course_dir if publish_on_import else os.path.join(course_dir, "drafts")
    org = (exam_config.get("org") or "SoDiTEC").strip()
    course_code = (exam_config.get("course") or "EXAM01").strip()
    run = (exam_config.get("run") or "2026").strip()

    enable_quiz_nav = bool(exam_config.get("enable_quiz_navigation", True))
    enable_exam_result = bool(exam_config.get("enable_exam_result", False))

    exam_seq_uuid = _gen_uuid32()
    exam_seq_parent_url = f"block-v1:{org}+{course_code}+{run}+type@sequential+block@{exam_seq_uuid}"

    vertical_ids: List[str] = []
    for unit_idx, unit in enumerate(units):
        vert_uuid = _gen_uuid32()
        vertical_ids.append(vert_uuid)

        vert_elem = etree.Element("vertical")
        vert_elem.set("display_name", unit.get("title") or f"Phần {unit_idx + 1}")
        if not publish_on_import:
            vert_elem.set("parent_url", exam_seq_parent_url)
            vert_elem.set("index_in_children_list", str(unit_idx))
        if unit.get("visible_to_staff_only"):
            vert_elem.set("visible_to_staff_only", "true")

        if enable_quiz_nav and unit_idx == 0:
            used_modules.add("quiz_navigation")
            qn = etree.SubElement(vert_elem, "quiz_navigation")
            qn.set("url_name", _gen_uuid32())
            qn.set("xblock-family", "xblock.v1")

        for block in unit.get("blocks") or []:
            btype = block.get("type")
            if btype == "manual_select_question":
                used_modules.add("manual_select_question")
                b_uuid = _build_manual_select_block(
                    content_dir, block, library, q_by_id, used_hex20, library_version
                )
                ref = etree.SubElement(vert_elem, "manual_select_question")
                ref.set("url_name", b_uuid)
            elif btype == "random_xblock_v2":
                used_modules.add("random_xblock_v2")
                b_uuid = _build_random_xblock_v2(
                    content_dir, block, library, used_hex20, library_version
                )
                ref = etree.SubElement(vert_elem, "random_xblock_v2")
                ref.set("url_name", b_uuid)
            else:
                raise ValueError(f"Loại block không được hỗ trợ: {btype}")

        _write_xml(os.path.join(content_dir, "vertical", f"{vert_uuid}.xml"), vert_elem)

    start_utc = vn_to_utc_iso(exam_config["start"]) if exam_config.get("start") else None
    due_utc = vn_to_utc_iso(exam_config["due"]) if exam_config.get("due") else None
    is_timed = bool(exam_config.get("is_time_limited", True))
    is_locked = bool(exam_config.get("is_locked_session", False))

    exam_seq_elem = _build_sequential_element(
        display_name=exam_config.get("exam_name") or "Đề thi chính thức",
        graded=bool(exam_config.get("graded", True)),
        exam_format=exam_config.get("format") or "Midterm Exam",
        start_utc=start_utc,
        due_utc=due_utc,
        hide_after_due=bool(exam_config.get("hide_after_due", True)),
        show_correctness=exam_config.get("show_correctness") or "never",
        is_time_limited=is_timed,
        time_limit_minutes=int(exam_config.get("default_time_limit_minutes") or 0),
        is_locked_session=is_locked,
        locked_delay_time=int(exam_config.get("locked_delay_time") or 0),
        vertical_ids=vertical_ids if publish_on_import else None,
    )
    _write_xml(os.path.join(course_dir, "sequential", f"{exam_seq_uuid}.xml"), exam_seq_elem)

    sequential_ids = [exam_seq_uuid]

    if enable_exam_result:
        used_modules.add("exam_result")
        res_seq_uuid = _gen_uuid32()
        res_vert_uuid = _gen_uuid32()
        res_vert_elem = etree.Element("vertical")
        res_vert_elem.set("display_name", "Kết quả")
        if not publish_on_import:
            res_vert_elem.set(
                "parent_url",
                f"block-v1:{org}+{course_code}+{run}+type@sequential+block@{res_seq_uuid}",
            )
            res_vert_elem.set("index_in_children_list", "0")
        er = etree.SubElement(res_vert_elem, "exam_result")
        er.set("url_name", _gen_uuid32())
        er.set("xblock-family", "xblock.v1")
        _write_xml(os.path.join(content_dir, "vertical", f"{res_vert_uuid}.xml"), res_vert_elem)

        res_seq_elem = _build_sequential_element(
            display_name="Thống kê bài làm",
            graded=False,
            vertical_ids=[res_vert_uuid] if publish_on_import else None,
        )
        _write_xml(os.path.join(course_dir, "sequential", f"{res_seq_uuid}.xml"), res_seq_elem)
        sequential_ids.append(res_seq_uuid)

    return {
        "sequential_ids": sequential_ids,
        "used_advanced_modules": sorted(used_modules),
        "enable_timed_exams": is_timed,
        "enable_subsection_gating": enable_exam_result,
    }
