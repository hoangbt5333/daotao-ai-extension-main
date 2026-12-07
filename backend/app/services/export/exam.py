"""Exam export service producing Studio-importable Open edX OLX tarballs."""
from __future__ import annotations

import json
import os
import shutil
import tarfile
import tempfile
import uuid
from typing import Any, Dict, List

from lxml import etree

from app.core.exceptions import ExportError
from app.services.exam.library_reader import ParsedLibrary
from app.services.export.base import Exporter
from app.services.export.exam_olx_builder import build_exam_olx

DEFAULT_GRADER: List[Dict[str, Any]] = [
    {"drop_count": 2, "min_count": 12, "short_label": "HW", "type": "Homework", "weight": 0.15},
    {"drop_count": 2, "min_count": 12, "type": "Lab", "weight": 0.15},
    {"drop_count": 0, "min_count": 1, "short_label": "Midterm", "type": "Midterm Exam", "weight": 0.3},
    {"drop_count": 0, "min_count": 1, "short_label": "Final", "type": "Final Exam", "weight": 0.4},
]


class ExamExporter(Exporter):
    """Export an exam configuration + ParsedLibrary to an Open edX course .tar.gz."""

    def __init__(self) -> None:
        super().__init__("exam")

    def get_supported_formats(self) -> List[str]:
        return ["tar.gz"]

    def validate_data(self, data: Dict[str, Any]) -> bool:
        """Validate minimum required fields for exam export."""
        if not isinstance(data, dict):
            return False
        exam_cfg = data.get("exam_config")
        library = data.get("library")
        if not isinstance(exam_cfg, dict) or not isinstance(library, ParsedLibrary):
            return False
        if not (exam_cfg.get("exam_name") or "").strip():
            return False
        units = exam_cfg.get("units")
        return isinstance(units, list) and len(units) > 0

    def export(self, data: Dict[str, Any], output_path: str) -> bool:
        """Build OLX directory tree and package as a .tar.gz archive."""
        if not self.validate_data(data):
            raise ExportError("Dữ liệu cấu hình bài kiểm tra không hợp lệ.", "exam")

        exam_cfg: Dict[str, Any] = data["exam_config"]
        library: ParsedLibrary = data["library"]

        org = (exam_cfg.get("org") or "SoDiTEC").strip()
        course_code = (exam_cfg.get("course") or "EXAM01").strip()
        run = (exam_cfg.get("run") or "2026").strip()
        chapter_name = (exam_cfg.get("chapter_name") or "Bài kiểm tra").strip()

        temp_dir = tempfile.mkdtemp()
        try:
            course_dir = os.path.join(temp_dir, "course")
            for sub in (
                "about",
                "assets",
                "chapter",
                "course",
                "info",
                "policies",
                os.path.join("policies", run),
                "sequential",
                "vertical",
                "problem",
            ):
                os.makedirs(os.path.join(course_dir, sub), exist_ok=True)

            olx_meta = build_exam_olx(course_dir, exam_cfg, library)

            # Chapter XML
            chap_uuid = uuid.uuid4().hex
            chap_elem = etree.Element("chapter")
            chap_elem.set("display_name", chapter_name)
            if exam_cfg.get("chapter_visible_to_staff_only"):
                chap_elem.set("visible_to_staff_only", "true")
            for seq_id in olx_meta["sequential_ids"]:
                s_ref = etree.SubElement(chap_elem, "sequential")
                s_ref.set("url_name", seq_id)
            self._write_xml(os.path.join(course_dir, "chapter", f"{chap_uuid}.xml"), chap_elem)

            # course.xml
            root_course = etree.Element("course")
            root_course.set("url_name", run)
            root_course.set("org", org)
            root_course.set("course", course_code)
            self._write_xml(os.path.join(course_dir, "course.xml"), root_course)

            # course/{run}.xml
            adv_modules = olx_meta["used_advanced_modules"]
            run_course = etree.Element("course")
            run_course.set("advanced_modules", json.dumps(adv_modules))
            if olx_meta["enable_subsection_gating"]:
                run_course.set("enable_subsection_gating", "true")
            if olx_meta["enable_timed_exams"]:
                run_course.set("enable_timed_exams", "true")
            c_ref = etree.SubElement(run_course, "chapter")
            c_ref.set("url_name", chap_uuid)
            self._write_xml(os.path.join(course_dir, "course", f"{run}.xml"), run_course)

            # policies/{run}/policy.json & grading_policy.json
            policy_payload = {
                f"course/{run}": {
                    "advanced_modules": adv_modules,
                    "enable_subsection_gating": olx_meta["enable_subsection_gating"],
                    "enable_timed_exams": olx_meta["enable_timed_exams"],
                }
            }
            with open(os.path.join(course_dir, "policies", run, "policy.json"), "w", encoding="utf-8") as f:
                json.dump(policy_payload, f, ensure_ascii=False, indent=4)

            grader_list = [dict(item) for item in DEFAULT_GRADER]
            selected_format = (exam_cfg.get("format") or "").strip()
            if exam_cfg.get("graded", True) and selected_format:
                if not any(g["type"] == selected_format for g in grader_list):
                    grader_list.append(
                        {"drop_count": 0, "min_count": 1, "short_label": selected_format[:10], "type": selected_format, "weight": 1.0}
                    )

            grading_payload = {"GRADER": grader_list, "GRADE_CUTOFFS": {"Pass": 0.5}}
            with open(os.path.join(course_dir, "policies", run, "grading_policy.json"), "w", encoding="utf-8") as f:
                json.dump(grading_payload, f, ensure_ascii=False, indent=4)

            with open(os.path.join(course_dir, "policies", "assets.json"), "w", encoding="utf-8") as f:
                f.write("{}")
            with open(os.path.join(course_dir, "assets", "assets.xml"), "w", encoding="utf-8") as f:
                f.write("<assets/>")
            with open(os.path.join(course_dir, "about", "overview.html"), "w", encoding="utf-8") as f:
                f.write(f"<section class=\"about\"><h2>{exam_cfg.get('exam_name', 'Exam')}</h2></section>")
            with open(os.path.join(course_dir, "info", "updates.html"), "w", encoding="utf-8") as f:
                f.write("<ol></ol>")

            self._create_tarfile(course_dir, output_path)
            return True
        except ExportError:
            raise
        except Exception as exc:
            self.logger.error(f"Error exporting exam: {exc}")
            raise ExportError(str(exc), "exam") from exc
        finally:
            shutil.rmtree(temp_dir, ignore_errors=True)

    @staticmethod
    def _write_xml(path: str, elem: etree._Element) -> None:
        with open(path, "wb") as f:
            f.write(etree.tostring(elem, encoding="utf-8", pretty_print=True))

    @staticmethod
    def _create_tarfile(source_dir: str, output_path: str) -> None:
        parent_dir = os.path.dirname(output_path)
        if parent_dir:
            os.makedirs(parent_dir, exist_ok=True)
        with tarfile.open(output_path, "w:gz") as tar:
            tar.add(source_dir, arcname="course")
