"""Exam generation API endpoints (parse Library tar.gz & export Open edX exam)."""
from __future__ import annotations

import os
from typing import Any, Dict, List, Literal, Optional, Union

from fastapi import APIRouter, File, UploadFile
from pydantic import BaseModel, Field

from app.config.settings import get_settings
from app.models.schemas.responses import ExportResponse
from app.services.exam.assessment_store import (
    build_assessment_snapshot,
    delete_assessment,
    list_assessments,
    load_assessment_snapshot,
    save_assessment_snapshot,
    to_summary_dict,
)
from app.services.exam.library_reader import (
    filter_questions_and,
    load_parsed_library,
    parse_library_tarball,
    save_parsed_library,
)
from app.services.export.base import export_service
from app.services.export.exam_olx_builder import vn_to_utc_iso

router = APIRouter()


class ManualQuestionItem(BaseModel):
    block_id: str = Field(..., min_length=1)
    max_attempts: Optional[int] = Field(default=None, ge=1)
    weight: Optional[float] = Field(default=None, gt=0)


class ManualSelectBlockSchema(BaseModel):
    type: Literal["manual_select_question"]
    hide_display_name: bool = True
    shuffle_questions: bool = False
    questions: List[ManualQuestionItem] = Field(..., min_length=1)


class RandomTagRuleSchema(BaseModel):
    tags: List[str] = Field(..., min_length=1)
    count: int = Field(..., ge=1)


class RandomBlockSchema(BaseModel):
    type: Literal["random_xblock_v2"]
    rules: List[RandomTagRuleSchema] = Field(default_factory=list)
    max_count: Optional[int] = Field(default=None, ge=1)


class ExamUnitSchema(BaseModel):
    title: str = Field(..., min_length=1)
    visible_to_staff_only: bool = False
    blocks: List[Union[ManualSelectBlockSchema, RandomBlockSchema]] = Field(..., min_length=1)


class ExamExportRequest(BaseModel):
    library_session_id: str = Field(..., min_length=1)
    library_version: str = ""
    exam_name: str = Field(..., min_length=1)
    chapter_name: str = "Bài kiểm tra"
    chapter_visible_to_staff_only: bool = False
    org: str = "SoDiTEC"
    course: str = "EXAM01"
    run: str = "2026"
    graded: bool = True
    format: str = "Midterm Exam"
    start: Optional[str] = None
    due: Optional[str] = None
    hide_after_due: bool = True
    show_correctness: str = "never"
    is_time_limited: bool = True
    default_time_limit_minutes: int = 90
    is_locked_session: bool = False
    locked_delay_time: int = 0
    enable_quiz_navigation: bool = True
    enable_exam_result: bool = False
    publish_on_import: bool = False
    units: List[ExamUnitSchema] = Field(..., min_length=1)


@router.post("/parse-libraries")
async def parse_libraries(files: List[UploadFile] = File(...)) -> Dict[str, Any]:
    """Parse one or more uploaded Open edX Library .tar.gz archives."""
    libraries: List[Dict[str, Any]] = []
    errors: List[str] = []

    for upload in files:
        fname = upload.filename or "library.tar.gz"
        try:
            raw = await upload.read()
            parsed = parse_library_tarball(raw, filename=fname)
            save_parsed_library(parsed)
            libraries.append(parsed.to_summary_dict())
        except ValueError as exc:
            errors.append(str(exc))
        except Exception as exc:
            errors.append(f"Lỗi đọc '{fname}': {exc}")

    if not libraries:
        return {
            "success": False,
            "libraries": [],
            "errors": errors,
            "message": errors[0] if errors else "Không có file Library hợp lệ.",
        }

    return {
        "success": True,
        "libraries": libraries,
        "errors": errors,
        "message": f"Đã đọc thành công {len(libraries)} thư viện.",
    }


def _validate_exam_business_rules(req: ExamExportRequest, library: Any) -> Optional[str]:
    """Run Tier-2 business validation before building OLX."""
    if req.is_time_limited and req.default_time_limit_minutes < 1:
        return "Thời gian làm bài (Timed Exam) phải lớn hơn 0 phút."
    if req.is_locked_session and req.locked_delay_time < 0:
        return "Thời gian trễ khóa phiên làm việc không được âm."

    if req.start and req.due:
        try:
            start_utc = vn_to_utc_iso(req.start)
            due_utc = vn_to_utc_iso(req.due)
        except ValueError as exc:
            return f"Định dạng thời gian không hợp lệ: {exc}"
        if start_utc >= due_utc:
            return "Thời điểm mở đề (start) phải nhỏ hơn thời điểm đóng đề (due)."
    else:
        for field_name, val in (("start", req.start), ("due", req.due)):
            if val:
                try:
                    vn_to_utc_iso(val)
                except ValueError as exc:
                    return f"Định dạng {field_name} không hợp lệ: {exc}"

    valid_ids = {q.block_id for q in library.questions}
    for u_idx, unit in enumerate(req.units, start=1):
        for b_idx, block in enumerate(unit.blocks, start=1):
            if block.type == "manual_select_question":
                for q_item in block.questions:
                    if q_item.block_id not in valid_ids:
                        return f"Phần {u_idx}, block {b_idx}: câu hỏi '{q_item.block_id}' không thuộc thư viện đã chọn."
            elif block.type == "random_xblock_v2":
                if block.rules:
                    for rule in block.rules:
                        matched = filter_questions_and(library.questions, rule.tags)
                        if rule.count > len(matched):
                            tag_label = " AND ".join(rule.tags)
                            return (
                                f"Phần {u_idx}, block {b_idx}: bộ tag [{tag_label}] chỉ có "
                                f"{len(matched)} câu khả dụng, không đủ {rule.count} câu."
                            )
                else:
                    if not block.max_count or block.max_count < 1:
                        return f"Phần {u_idx}, block {b_idx}: cần nhập tổng số câu cần bốc ngẫu nhiên."
                    if block.max_count > len(library.questions):
                        return (
                            f"Phần {u_idx}, block {b_idx}: yêu cầu {block.max_count} câu nhưng thư viện "
                            f"chỉ có {len(library.questions)} câu."
                        )
    return None


@router.post("/export", response_model=ExportResponse)
async def export_exam_package(req: ExamExportRequest) -> ExportResponse:
    """Validate exam configuration and export an Open edX .tar.gz package."""
    library = load_parsed_library(req.library_session_id)
    if not library:
        return ExportResponse(
            success=False,
            tar_file="",
            export_type="exam",
            message="Không tìm thấy dữ liệu Library trong phiên làm việc. Vui lòng upload lại file Library .tar.gz.",
        )

    err = _validate_exam_business_rules(req, library)
    if err:
        return ExportResponse(success=False, tar_file="", export_type="exam", message=err)

    settings = get_settings()
    safe_name = "".join(c for c in req.exam_name if c.isalnum() or c in ("-", "_", ".")) or "exam_export"
    tar_name = f"{safe_name}.tar.gz"
    tar_path = os.path.join(settings.file.export_dir, tar_name)

    try:
        success = export_service.export(
            "exam",
            {"exam_config": req.model_dump(), "library": library},
            tar_path,
        )
        if success and os.path.exists(tar_path):
            return ExportResponse(
                success=True,
                tar_file=f"/exports/{tar_name}",
                file_size=os.path.getsize(tar_path),
                export_type="exam",
                message="Xuất gói đề thi thành công.",
            )
        return ExportResponse(
            success=False,
            tar_file="",
            export_type="exam",
            message="Không thể tạo file .tar.gz đề thi.",
        )
    except Exception as exc:
        return ExportResponse(
            success=False,
            tar_file="",
            export_type="exam",
            message=f"Lỗi xuất đề thi: {exc}",
        )


class SaveAssessmentRequest(ExamExportRequest):
    assessment_id: Optional[str] = None


@router.get("/assessments")
async def get_saved_assessments() -> Dict[str, Any]:
    """List temporarily saved Homework / Exam assessments."""
    items = list_assessments()
    return {
        "success": True,
        "assessments": items,
    }


@router.post("/assessments")
async def save_assessment_endpoint(req: SaveAssessmentRequest) -> Dict[str, Any]:
    """Validate and save a self-contained Homework / Exam snapshot for course integration."""
    library = load_parsed_library(req.library_session_id)
    if not library:
        return {
            "success": False,
            "message": "Không tìm thấy dữ liệu Library trong phiên làm việc. Vui lòng upload lại file Library .tar.gz.",
        }

    err = _validate_exam_business_rules(req, library)
    if err:
        return {
            "success": False,
            "message": err,
        }

    try:
        exam_cfg = req.model_dump(exclude={"assessment_id"})
        snapshot = build_assessment_snapshot(
            exam_cfg, library, assessment_id=req.assessment_id
        )
        save_assessment_snapshot(snapshot)
        return {
            "success": True,
            "assessment": to_summary_dict(snapshot),
            "snapshot": snapshot,
            "message": f"Đã lưu tạm '{snapshot['title']}' thành công.",
        }
    except ValueError as exc:
        return {"success": False, "message": str(exc)}
    except Exception as exc:
        return {"success": False, "message": f"Lỗi lưu bài tập/đề thi: {exc}"}


@router.get("/assessments/{assessment_id}")
async def get_saved_assessment_detail(assessment_id: str) -> Dict[str, Any]:
    """Retrieve a full self-contained assessment JSON snapshot."""
    try:
        snapshot = load_assessment_snapshot(assessment_id)
    except ValueError as exc:
        return {"success": False, "message": str(exc)}

    if not snapshot:
        return {"success": False, "message": "Không tìm thấy bài tập/đề thi đã lưu."}

    return {
        "success": True,
        "assessment": to_summary_dict(snapshot),
        "snapshot": snapshot,
    }


@router.delete("/assessments/{assessment_id}")
async def delete_saved_assessment_endpoint(assessment_id: str) -> Dict[str, Any]:
    """Delete a saved assessment JSON snapshot."""
    try:
        deleted = delete_assessment(assessment_id)
    except ValueError as exc:
        return {"success": False, "message": str(exc)}

    if not deleted:
        return {"success": False, "message": "Không tìm thấy bài tập/đề thi để xóa."}

    return {"success": True, "message": "Đã xóa bài tập/đề thi khỏi danh sách lưu tạm."}
