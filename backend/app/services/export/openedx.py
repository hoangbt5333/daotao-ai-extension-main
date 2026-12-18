"""
OpenEdX export service
"""
import os
import re
import uuid
import tempfile
import tarfile
import shutil
import json
import xml.etree.ElementTree as ET
from typing import Dict, Any, List, Optional, Set, Tuple
from urllib.parse import urlparse, parse_qs
from app.services.export.base import Exporter
from app.services.export.helpers import resolve_question_display_name
from app.services.export.video_quiz_helper import build_invideoquiz_unit
from app.services.export.video_quiz_helper import extract_youtube_id
from app.services.export.embed_helper import build_embed_iframe
from app.services.export.exam_olx_builder import build_exam_olx
from app.services.exam.assessment_store import (
    load_assessment_snapshot,
    snapshot_to_parsed_library,
)
from app.core.logging import get_logger


class OpenEdXExporter(Exporter):
    """OpenEdX course export service"""
    
    def __init__(self):
        super().__init__("openedx")
    
    def get_supported_formats(self) -> List[str]:
        return ["tar.gz"]
    
    def validate_data(self, data: Dict[str, Any]) -> bool:
        """Validate OpenEdX export data"""
        required_keys = ["outline", "questions"]
        if not all(key in data for key in required_keys):
            return False
        
        # Validate outline structure
        outline = data.get("outline", [])
        if not isinstance(outline, list) or len(outline) == 0:
            return False
        
        # Validate questions
        questions = data.get("questions", [])
        if not isinstance(questions, list):
            return False
        
        return True
    
    def export(self, data: Dict[str, Any], output_path: str) -> bool:
        """Export to OpenEdX format"""
        try:
            # Create temporary directory
            temp_dir = tempfile.mkdtemp()
            
            try:
                # Create directory structure
                self._create_directory_structure(temp_dir)
                
                # Export course structure
                self._export_course_structure(data, temp_dir)
                
                # Create tar.gz file
                self._create_tarfile(temp_dir, output_path)
                
                return True
                
            finally:
                # Clean up temporary directory
                shutil.rmtree(temp_dir, ignore_errors=True)
                
        except Exception as e:
            self.logger.error(f"Error exporting OpenEdX course: {e}")
            return False
    
    def _create_directory_structure(self, base_path: str):
        """Create OpenEdX directory structure"""
        # Create course directory first
        course_dir = os.path.join(base_path, "course")
        os.makedirs(course_dir, exist_ok=True)
        
        # Create subdirectories inside course
        directories = [
            "about", "chapter", "course", "sequential", "vertical", 
            "problem", "video", "static", "policies", "html", "info", "assets", "drafts"
        ]
        
        for directory in directories:
            os.makedirs(os.path.join(course_dir, directory), exist_ok=True)
    
    @staticmethod
    def _resolve_assessment_payload(
        subsection: Dict[str, Any],
        assessments_map: Dict[str, Any],
    ) -> Tuple[Dict[str, Any], Any]:
        """Load (exam_config, ParsedLibrary) for an assessment subsection."""
        aid = (subsection.get("assessment_id") or "").strip()
        snapshot = subsection.get("assessment_data")
        if not snapshot and aid:
            snapshot = assessments_map.get(aid) or load_assessment_snapshot(aid)
        if not snapshot:
            sub_title = subsection.get("title") or aid or "Bài kiểm tra"
            raise ValueError(
                f"Không tìm thấy dữ liệu lưu tạm cho '{sub_title}'. "
                "Vui lòng lưu lại bài tập hoặc tải file .json tương ứng."
            )
        return snapshot_to_parsed_library(snapshot)

    def _export_course_structure(self, data: Dict[str, Any], output_dir: str):
        """Export course structure to OpenEdX format"""
        outline = data.get("outline", [])
        questions = data.get("questions", [])
        uploaded_assets = data.get("uploaded_assets") or data.get("uploaded_pdfs", [])
        assessments_map: Dict[str, Any] = data.get("assessments") or {}

        org = (data.get("org") or "SoDiTEC").strip() or "SoDiTEC"
        course_code = (data.get("course") or "TDC01").strip() or "TDC01"
        run = (data.get("run") or "2024-May").strip() or "2024-May"
        
        # Get course directory path
        course_dir = os.path.join(output_dir, 'course')
        self.current_course_dir = course_dir  # Store for video XML creation
        
        # Process outline and create XML files
        has_video_quiz = False
        enable_timed_exams = False
        enable_subsection_gating = False
        used_advanced_modules: Set[str] = set()
        used_hex20: Set[str] = set()
        graded_format_counts: Dict[str, int] = {}
        chapter_ids = []
        sequential_ids = []
        vertical_ids = []
        
        # Create chapters
        for chapter_idx, chapter in enumerate(outline):
            chapter_id = self._generate_uuid()
            chapter_ids.append(chapter_id)
            
            chapter_sequential_ids = []
            
            # Create subsections (sequentials)
            for subsection_idx, subsection in enumerate(chapter.get('subsections', [])):
                sub_kind = (subsection.get('kind') or '').strip().lower()
                if sub_kind == 'assessment' or subsection.get('assessment_id') or subsection.get('assessment_data'):
                    exam_cfg, parsed_lib = self._resolve_assessment_payload(subsection, assessments_map)
                    merged_cfg = dict(exam_cfg)
                    merged_cfg["org"] = org
                    merged_cfg["course"] = course_code
                    merged_cfg["run"] = run
                    merged_cfg["publish_on_import"] = True
                    if (subsection.get("title") or "").strip():
                        merged_cfg["exam_name"] = subsection["title"].strip()

                    olx_meta = build_exam_olx(
                        course_dir=course_dir,
                        exam_config=merged_cfg,
                        library=parsed_lib,
                        used_hex20=used_hex20,
                    )
                    for seq_id in olx_meta["sequential_ids"]:
                        chapter_sequential_ids.append(seq_id)
                        sequential_ids.append(seq_id)

                    used_advanced_modules.update(olx_meta["used_advanced_modules"])
                    enable_timed_exams = enable_timed_exams or bool(olx_meta["enable_timed_exams"])
                    enable_subsection_gating = enable_subsection_gating or bool(olx_meta["enable_subsection_gating"])

                    if merged_cfg.get("graded", True):
                        fmt = (merged_cfg.get("format") or "Homework").strip()
                        if fmt:
                            graded_format_counts[fmt] = graded_format_counts.get(fmt, 0) + 1
                    continue

                sequential_id = self._generate_uuid()
                chapter_sequential_ids.append(sequential_id)
                sequential_ids.append(sequential_id)
                
                sequential_vertical_ids = []
                
                # Create units (verticals)
                for unit_idx, unit in enumerate(subsection.get('units', [])):
                    vertical_id = self._generate_uuid()
                    sequential_vertical_ids.append(vertical_id)
                    vertical_ids.append(vertical_id)
                    
                    # Create vertical XML
                    u_type = (unit.get('type') or '').strip().lower()
                    if u_type == 'video_quiz':
                        has_video_quiz = True
                        used_advanced_modules.add("invideoquiz_v2")
                        build_invideoquiz_unit(
                            course_dir=course_dir,
                            unit_title=unit.get('title', 'Untitled Unit'),
                            video_url=unit.get('video_url', ''),
                            questions=unit.get('questions', []),
                            vertical_id=vertical_id,
                        )
                    else:
                        vertical_xml = self._create_vertical_xml(unit.get('title', 'Untitled Unit'), unit, vertical_id)
                        with open(os.path.join(course_dir, 'vertical', f'{vertical_id}.xml'), 'w', encoding='utf-8') as f:
                            f.write(vertical_xml)
                
                # Create sequential XML with vertical references
                sequential_xml = self._create_sequential_xml_with_references(subsection.get('title', 'Untitled Subsection'), sequential_vertical_ids)
                with open(os.path.join(course_dir, 'sequential', f'{sequential_id}.xml'), 'w', encoding='utf-8') as f:
                    f.write(sequential_xml)
            
            # Create chapter XML with sequential references
            chapter_xml = self._create_chapter_xml_with_references(
                chapter.get('title', 'Untitled Chapter'),
                chapter_sequential_ids,
                visible_to_staff_only=bool(chapter.get('visible_to_staff_only', False)),
            )
            with open(os.path.join(course_dir, 'chapter', f'{chapter_id}.xml'), 'w', encoding='utf-8') as f:
                f.write(chapter_xml)
        
        # Create problems from questions
        self._create_problems_from_questions(questions, course_dir)
        
        # Copy uploaded assets (PDF, MP3, ...) to static directory
        self._copy_assets_to_static(uploaded_assets, course_dir)
        
        # Create final course.xml and course/{run}.xml
        self._create_final_course_xml(
            course_dir,
            chapter_ids,
            org=org,
            course_code=course_code,
            run=run,
            advanced_modules=sorted(used_advanced_modules),
            enable_timed_exams=enable_timed_exams,
            enable_subsection_gating=enable_subsection_gating,
        )

        # Create policies/assets.json (reads org/course/url_name from course.xml)
        self._create_assets_json(course_dir)
        assets_xml_path = os.path.join(course_dir, "assets", "assets.xml")
        if not os.path.exists(assets_xml_path):
            with open(assets_xml_path, "w", encoding="utf-8") as f:
                f.write("<assets/>")

        # Ensure policies/{run}/policy.json & grading_policy.json
        self._ensure_policy_json(
            course_dir,
            run=run,
            has_video_quiz=has_video_quiz,
            advanced_modules=sorted(used_advanced_modules),
            enable_timed_exams=enable_timed_exams,
            enable_subsection_gating=enable_subsection_gating,
        )
        self._ensure_grading_policy_json(
            course_dir,
            run=run,
            graded_format_counts=graded_format_counts,
            custom_grading_policy=data.get("grading_policy"),
        )
    
    def _generate_uuid(self) -> str:
        """Generate UUID for OpenEdX components"""
        return str(uuid.uuid4()).replace('-', '')
    
    def _create_course_xml(self) -> str:
        """Create course.xml file"""
        course_elem = ET.Element("course")
        course_elem.set("url_name", "2024-May")
        course_elem.set("org", "SoDiTEC")
        course_elem.set("course", "TDC01")
        return ET.tostring(course_elem, encoding='unicode')
    
    def _create_final_course_xml(
        self,
        course_dir: str,
        chapter_ids: List[str],
        *,
        org: str = "SoDiTEC",
        course_code: str = "TDC01",
        run: str = "2024-May",
        advanced_modules: Optional[List[str]] = None,
        enable_timed_exams: bool = False,
        enable_subsection_gating: bool = False,
    ):
        """Create course.xml and course/{run}.xml with chapter references and course flags."""
        course_elem = ET.Element("course")
        course_elem.set("url_name", run)
        course_elem.set("org", org)
        course_elem.set("course", course_code)

        course_xml = ET.tostring(course_elem, encoding='unicode')
        with open(os.path.join(course_dir, 'course.xml'), 'w', encoding='utf-8') as f:
            f.write(course_xml)

        run_dir = os.path.join(course_dir, 'course')
        os.makedirs(run_dir, exist_ok=True)
        run_elem = ET.Element("course")
        if advanced_modules:
            run_elem.set("advanced_modules", json.dumps(advanced_modules))
        if enable_subsection_gating:
            run_elem.set("enable_subsection_gating", "true")
        if enable_timed_exams:
            run_elem.set("enable_timed_exams", "true")

        for chapter_id in chapter_ids:
            chapter_elem = ET.SubElement(run_elem, "chapter")
            chapter_elem.set("url_name", chapter_id)

        wiki_elem = ET.SubElement(run_elem, "wiki")
        wiki_elem.set("slug", f"{org}.{course_code}.{run}")

        with open(os.path.join(run_dir, f'{run}.xml'), 'w', encoding='utf-8') as f:
            f.write(ET.tostring(run_elem, encoding='unicode'))
    
    def _create_chapter_xml(self, chapter_title: str, chapter_id: str) -> str:
        """Create chapter.xml file"""
        chapter_elem = ET.Element("chapter")
        chapter_elem.set("display_name", chapter_title)
        chapter_elem.set("url_name", chapter_id)
        return ET.tostring(chapter_elem, encoding='unicode')
    
    def _create_chapter_xml_with_references(
        self,
        chapter_title: str,
        sequential_ids: List[str],
        visible_to_staff_only: bool = False,
    ) -> str:
        """Create chapter.xml file with sequential references"""
        chapter_elem = ET.Element("chapter")
        chapter_elem.set("display_name", chapter_title)
        if visible_to_staff_only:
            chapter_elem.set("visible_to_staff_only", "true")
        
        for seq_id in sequential_ids:
            seq_elem = ET.SubElement(chapter_elem, "sequential")
            seq_elem.set("url_name", seq_id)
        
        return ET.tostring(chapter_elem, encoding='unicode')
    
    def _create_sequential_xml(self, sequential_title: str, sequential_id: str) -> str:
        """Create sequential.xml file"""
        sequential_elem = ET.Element("sequential")
        sequential_elem.set("display_name", sequential_title)
        sequential_elem.set("url_name", sequential_id)
        return ET.tostring(sequential_elem, encoding='unicode')
    
    def _create_sequential_xml_with_references(self, sequential_title: str, vertical_ids: List[str]) -> str:
        """Create sequential.xml file with vertical references"""
        sequential_elem = ET.Element("sequential")
        sequential_elem.set("display_name", sequential_title)
        
        for vert_id in vertical_ids:
            vert_elem = ET.SubElement(sequential_elem, "vertical")
            vert_elem.set("url_name", vert_id)
        
        return ET.tostring(sequential_elem, encoding='unicode')
    
    def _sanitize_embed(self, code_or_url: str) -> str:
        """Sanitize embed code or wrap direct URL into a safe, responsive <iframe>.
        
        Delegates to embed_helper.build_embed_iframe which supports:
        - Google Workspace: Drive, Docs, Sheets, Slides, Forms
        - Microsoft 365: SharePoint Doc.aspx, Stream
        - Video / Interactive: YouTube, Vimeo, Loom, Canva, Quizlet
        - XSS sanitization & upgrading inner iframe src from share links to embed links
        - SharePoint shortened links resolution (1drv.ms, /:p:/g/)
        """
        return build_embed_iframe(code_or_url)

    def _write_html_component(self, html_uuid: str, display_name: str, html_body: str, editor_raw: bool = False) -> None:
        """Write a pair of html/{uuid}.xml and html/{uuid}.html files.

        This matches the Open edX OLX standard where:
        - {uuid}.xml  – descriptor (metadata only, no inline content)
        - {uuid}.html – actual HTML content
        """
        html_dir = os.path.join(self.current_course_dir, 'html')
        os.makedirs(html_dir, exist_ok=True)

        # Descriptor XML
        if editor_raw:
            descriptor = f'<html filename="{html_uuid}" display_name="Raw HTML" editor="raw"/>'
        else:
            descriptor = f'<html filename="{html_uuid}"/>'
        with open(os.path.join(html_dir, f'{html_uuid}.xml'), 'w', encoding='utf-8') as f:
            f.write(descriptor)

        # Content HTML
        with open(os.path.join(html_dir, f'{html_uuid}.html'), 'w', encoding='utf-8') as f:
            f.write(html_body)

        self.logger.info(f"Created html component: {html_uuid}")

    def _format_text_content(self, raw: str) -> str:
        """Format text content into proper HTML paragraph elements.
        
        If raw string already contains HTML tags, returns as-is.
        If raw string is plain text, wraps lines/paragraphs into <p> tags.
        If a line is a bare URL, converts it to a clickable link.
        """
        if not raw or not raw.strip():
            return "<p></p>"
        s = raw.strip()
        # If already contains HTML markup
        if bool(re.search(r'<\s*[a-zA-Z][^>]*>', s)):
            return s
        # Plain text: split paragraphs by newline
        lines = [line.strip() for line in s.splitlines() if line.strip()]
        if not lines:
            return "<p></p>"
        paragraphs = []
        for line in lines:
            if line.startswith(('http://', 'https://')) and ' ' not in line:
                safe_url = line.replace('"', '&quot;')
                paragraphs.append(f'<p><a href="{safe_url}" target="_blank" rel="noopener noreferrer">{safe_url}</a></p>')
            else:
                paragraphs.append(f'<p>{line}</p>')
        return "\n".join(paragraphs)

    def _build_link_component_html(self, title: str, url: str) -> str:
        """Build HTML component body for external link unit."""
        clean_url = (url or "").strip()
        if not clean_url:
            return "<p>Liên kết không tồn tại.</p>"
        safe_url = clean_url.replace('"', '&quot;')
        return (
            f'<div class="external-link-card" style="padding: 16px 20px; border: 1px solid #e0e0e0; border-radius: 8px; background-color: #f9fbfd; margin: 12px 0;">\n'
            f'  <h4 style="margin: 0 0 8px 0; color: #1a1a1a;">🔗 Liên kết ngoài cho bài học:</h4>\n'
            f'  <p style="margin: 0 0 14px 0; color: #555;">Bấm vào nút bên dưới để mở liên kết trong tab mới:</p>\n'
            f'  <p style="margin: 0;">\n'
            f'    <a href="{safe_url}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 10px 22px; background-color: #0075b4; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 15px;">\n'
            f'      Truy cập liên kết ↗\n'
            f'    </a>\n'
            f'  </p>\n'
            f'  <p style="margin: 12px 0 0 0; font-size: 13px; color: #777;">URL: <a href="{safe_url}" target="_blank" rel="noopener noreferrer" style="color: #0075b4; word-break: break-all;">{safe_url}</a></p>\n'
            f'</div>'
        )

    def _create_vertical_xml(self, vertical_title: str, unit_data: Dict[str, Any], vertical_id: str) -> str:
        """Create vertical.xml file.

        The <vertical> tag carries only display_name (no url_name inline —
        the filename itself is the url_name, matching Studio OLX export).
        Child component tags are bare reference stubs: <html url_name="…"/>.
        All HTML content lives in separate html/{uuid}.xml + html/{uuid}.html files.
        """
        vertical_elem = ET.Element("vertical")
        vertical_elem.set("display_name", vertical_title)
        # NOTE: do NOT set url_name here — the filename is the url_name per OLX spec.

        if unit_data:
            unit_type = unit_data.get('type', 'text')

            if unit_type == 'video':
                # Reference to video XML file
                video_url_name = self._generate_uuid()
                video_elem = ET.SubElement(vertical_elem, "video")
                video_elem.set("url_name", video_url_name)
                self._create_video_xml(vertical_title, unit_data, video_url_name)

            elif unit_type == 'video_pdf':
                # Video reference
                video_url_name = self._generate_uuid()
                video_elem = ET.SubElement(vertical_elem, "video")
                video_elem.set("url_name", video_url_name)
                self._create_video_xml(vertical_title, unit_data, video_url_name)

                # HTML component for PDF (written to html/ directory)
                pdf_filename = unit_data.get('pdf_file', '')
                if pdf_filename:
                    html_uuid = self._generate_uuid()
                    html_elem = ET.SubElement(vertical_elem, "html")
                    html_elem.set("url_name", html_uuid)

                    pdf_html = (
                        '<div style="margin-top: 20px; padding: 15px; border: 1px solid #ddd; border-radius: 5px;">\n'
                        '    <h4>Tài liệu tham khảo</h4>\n'
                        f'    <p>Xem tài liệu PDF: <a href="/static/{pdf_filename}" target="_blank">{pdf_filename}</a></p>\n'
                        f'    <iframe src="/static/{pdf_filename}" width="100%" height="600px" style="border:none; margin-top: 10px;"></iframe>\n'
                        '</div>'
                    )
                    self._write_html_component(html_uuid, f"{vertical_title} - Tài liệu PDF", pdf_html)

            elif unit_type == 'pdf':
                # HTML component nhúng iframe PDF
                html_uuid = self._generate_uuid()
                html_elem = ET.SubElement(vertical_elem, "html")
                html_elem.set("url_name", html_uuid)

                pdf_filename = unit_data.get('file', '')
                if pdf_filename:
                    pdf_body = (
                        '<div style="margin-top: 20px; padding: 15px; border: 1px solid #ddd; border-radius: 5px;">\n'
                        '    <h4>Tài liệu tham khảo</h4>\n'
                        f'    <p>Xem tài liệu PDF: <a href="/static/{pdf_filename}" target="_blank">{pdf_filename}</a></p>\n'
                        f'    <iframe src="/static/{pdf_filename}" width="100%" height="600px" style="border:none; margin-top: 10px;"></iframe>\n'
                        '</div>'
                    )
                else:
                    pdf_body = '<p>PDF không tồn tại.</p>'
                self._write_html_component(html_uuid, vertical_title, pdf_body, editor_raw=True)

            elif unit_type == 'audio':
                # HTML component nhúng Audio (Raw HTML)
                html_uuid = self._generate_uuid()
                html_elem = ET.SubElement(vertical_elem, "html")
                html_elem.set("url_name", html_uuid)

                audio_filename = unit_data.get('audio_file') or unit_data.get('file', '')
                if audio_filename:
                    audio_body = (
                        f"<p>{vertical_title}</p>\n\n"
                        f"<audio controls>\n"
                        f'  <source src="/static/{audio_filename}" type="audio/mp3">\n'
                        f"</audio>"
                    )
                else:
                    audio_body = f"<p>{vertical_title}</p>\n<p>Audio không tồn tại.</p>"
                self._write_html_component(html_uuid, vertical_title, audio_body, editor_raw=True)

            elif unit_type in ['embed', 'raw_html', 'iframe']:
                # HTML component nhúng (Raw HTML: GDrive, SharePoint, Stream, etc.)
                html_uuid = self._generate_uuid()
                html_elem = ET.SubElement(vertical_elem, "html")
                html_elem.set("url_name", html_uuid)

                embed_code = unit_data.get('embed_code') or unit_data.get('content', '')
                embed_html = self._sanitize_embed(embed_code)
                self._write_html_component(html_uuid, vertical_title, embed_html, editor_raw=True)

            elif unit_type in ['link', 'url', 'external_link']:
                # Link: liên kết ngoài mở tab mới
                html_uuid = self._generate_uuid()
                html_elem = ET.SubElement(vertical_elem, "html")
                html_elem.set("url_name", html_uuid)
                link_url = unit_data.get('link_url') or unit_data.get('content', '') or ''
                link_html = self._build_link_component_html(vertical_title, link_url)
                self._write_html_component(html_uuid, vertical_title, link_html)

            elif unit_type == 'docx':
                # DOCX: phần mềm không đọc được nội dung file DOCX hiện tại;
                # tạo placeholder HTML — nội dung sẽ được điền ở task sau.
                html_uuid = self._generate_uuid()
                html_elem = ET.SubElement(vertical_elem, "html")
                html_elem.set("url_name", html_uuid)
                self._write_html_component(html_uuid, vertical_title, '<p>(Nội dung DOCX)</p>')

            else:
                # Default: text/HTML trơn (tự động bọc <p> nếu là plain text)
                html_uuid = self._generate_uuid()
                text_elem = ET.SubElement(vertical_elem, "html")
                text_elem.set("url_name", html_uuid)
                raw_body = unit_data.get('html_content', '') or unit_data.get('content', '') or '<p></p>'
                html_body = self._format_text_content(raw_body)
                self._write_html_component(html_uuid, vertical_title, html_body)

        return ET.tostring(vertical_elem, encoding='unicode')
    
    def _create_video_xml(self, video_title: str, unit_data: Dict[str, Any], video_url_name: str):
        """Create video XML file in video directory"""
        video_elem = ET.Element("video")
        video_elem.set("url_name", video_url_name)
        video_elem.set("display_name", video_title)
        # Provide a stable edx_video_id
        video_elem.set("edx_video_id", self._generate_uuid())
        video_elem.set("youtube_id_1_0", "")
        video_elem.set("transcripts", "{}")
        
        # Add video URL if provided
        video_url = unit_data.get('video_url', '')
        if video_url:
            yt_id = self._extract_youtube_id(video_url)
            if yt_id:
                # Match the known-good format
                video_elem.set("youtube", f"1.00:{yt_id}")
                video_elem.set("youtube_id_1_0", yt_id)
                video_elem.set("html5_sources", "[]")
                # Add empty video_asset like the working sample
                ET.SubElement(video_elem, "video_asset", {
                    "client_video_id": "External Video",
                    "duration": "0.0",
                    "image": ""
                })
            else:
                # Non-YouTube: keep as html5_sources with <source>
                escaped_url = video_url.replace('"', '&quot;')
                video_elem.set("html5_sources", f'["{escaped_url}"]')
                source_elem = ET.SubElement(video_elem, "source")
                source_elem.set("src", video_url)
        
        # Convert to string and save to file
        video_xml = ET.tostring(video_elem, encoding='unicode')
        
        # Save to video directory
        video_dir = os.path.join(self.current_course_dir, 'video')
        os.makedirs(video_dir, exist_ok=True)
        video_file_path = os.path.join(video_dir, f'{video_url_name}.xml')
        
        with open(video_file_path, 'w', encoding='utf-8') as f:
            f.write(video_xml)
        
        self.logger.info(f"Created video XML file: {video_file_path}")

    def _extract_youtube_id(self, url: str) -> Optional[str]:
        """Extract YouTube video ID from various URL formats."""
        return extract_youtube_id(url)
    
    def _create_html_for_pdf(self, pdf_filename: str, vertical_id: str):
        """Create HTML file for PDF content"""
        html_content = f"""
        <div>
            <h3>PDF Content</h3>
            <p>PDF file: {pdf_filename}</p>
            <embed src="/static/{pdf_filename}" type="application/pdf" width="100%" height="600px" />
        </div>
        """
        
        # This would be implemented to create actual HTML files
        # For now, just log the intention
        self.logger.info(f"Would create HTML for PDF: {pdf_filename}")
    
    def _update_sequential_with_verticals(self, course_dir: str, sequential_id: str, vertical_ids: List[str]):
        """Update sequential.xml with vertical references"""
        sequential_path = os.path.join(course_dir, 'sequential', f'{sequential_id}.xml')
        
        tree = ET.parse(sequential_path)
        root = tree.getroot()
        
        for vertical_id in vertical_ids:
            vertical_elem = ET.SubElement(root, "vertical")
            vertical_elem.set("url_name", vertical_id)
        
        tree.write(sequential_path, encoding='utf-8', xml_declaration=True)
    
    def _update_chapter_with_sequentials(self, course_dir: str, chapter_id: str, sequential_ids: List[str]):
        """Update chapter.xml with sequential references"""
        chapter_path = os.path.join(course_dir, 'chapter', f'{chapter_id}.xml')
        
        tree = ET.parse(chapter_path)
        root = tree.getroot()
        
        for sequential_id in sequential_ids:
            sequential_elem = ET.SubElement(root, "sequential")
            sequential_elem.set("url_name", sequential_id)
        
        tree.write(chapter_path, encoding='utf-8', xml_declaration=True)
    
    def _create_problems_from_questions(self, questions: List[Dict[str, Any]], course_dir: str):
        """Create problem XML files from questions"""
        if questions:
            used_names = {}
            # Group questions into problem sets (e.g., 10 questions per problem)
            questions_per_problem = 10
            for chunk_idx, i in enumerate(range(0, len(questions), questions_per_problem)):
                problem_id = self._generate_uuid()
                
                problem_questions = questions[i:i + questions_per_problem]
                problem_data = {"questions": problem_questions}
                if len(problem_questions) == 1 and problem_questions[0].get("name"):
                    problem_data["name"] = problem_questions[0].get("name")
                elif problem_questions and problem_questions[0].get("name"):
                    problem_data["name"] = problem_questions[0].get("name")

                display_name = resolve_question_display_name(problem_data, chunk_idx, used_names)
                problem_xml = self._create_problem_xml(problem_data, display_name=display_name)
                with open(os.path.join(course_dir, 'problem', f'{problem_id}.xml'), 'w', encoding='utf-8') as f:
                    f.write(problem_xml)
    
    def _create_problem_xml(self, question_data: Dict[str, Any], display_name: Optional[str] = None) -> str:
        """Create problem XML file with multiple choice questions"""
        problem_elem = ET.Element("problem")
        if display_name is None:
            display_name = resolve_question_display_name(question_data, 0, {})
        problem_elem.set("display_name", display_name)
        
        # Add HTML structure for multiple choice
        html_content = "<p/>\n"
        html_content += '<h3 class="hd hd-2 problem-header">Câu hỏi</h3>\n'
        html_content += '<label>Chọn một đáp án đúng</label>\n'
        
        for i, question in enumerate(question_data.get("questions", [])):
            html_content += f'<p>{question["question"]}</p>\n'
            html_content += '<multiplechoiceresponse>\n'
            html_content += '    <choicegroup type="MultipleChoice" shuffle="true">\n'
            
            choices = question.get('choices', [])
            correct_answers = question.get('correct_answers', [])
            
            for j, choice in enumerate(choices):
                if j in correct_answers:
                    html_content += f'        <choice correct="true">{choice}</choice>\n'
                else:
                    html_content += f'        <choice correct="false">{choice}</choice>\n'
            
            html_content += '    </choicegroup>\n'
            html_content += '</multiplechoiceresponse>\n'
            html_content += '<p/>\n'
        
        # Add HTML content as text
        problem_elem.text = html_content
        
        return ET.tostring(problem_elem, encoding='unicode')
    
    # MIME type map for assets placed in course/static/
    _MIME_BY_EXT: Dict[str, str] = {
        '.pdf':  'application/pdf',
        '.mp3':  'audio/mpeg',
        '.mp4':  'video/mp4',
        '.ogg':  'audio/ogg',
        '.webm': 'video/webm',
        '.png':  'image/png',
        '.jpg':  'image/jpeg',
        '.jpeg': 'image/jpeg',
    }

    def _copy_pdfs_to_static(self, uploaded_pdfs: List[str], course_dir: str):
        """Copy uploaded asset files (PDF, MP3, …) to static directory.

        Renamed intent: handles any asset type, not just PDF.
        The old name is preserved to avoid breaking callers; actual logic
        now delegates to _copy_assets_to_static.
        """
        self._copy_assets_to_static(uploaded_pdfs, course_dir)

    def _copy_assets_to_static(self, asset_paths: List[str], course_dir: str):
        """Copy uploaded asset files to course/static/ directory."""
        static_dir = os.path.join(course_dir, "static")
        os.makedirs(static_dir, exist_ok=True)

        for asset_path in asset_paths:
            if os.path.exists(asset_path):
                filename = os.path.basename(asset_path)
                if filename.lower().endswith('.txt'):
                    continue  # Quiz questions must never leak to course/static/
                dest_path = os.path.join(static_dir, filename)
                shutil.copy2(asset_path, dest_path)
                self.logger.info(f"Copied asset to static: {filename}")

    def _create_assets_json(self, course_dir: str):
        """Create policies/assets.json from files actually present in course/static/.

        Generates the dict-map format that Open edX Studio exports, e.g.:
        {
          "slide.pdf": {
            "contentType": "application/pdf",
            "displayname": "slide.pdf",
            "filename": "asset-v1:{org}+{course}+{run}+type@asset+block@slide.pdf",
            "locked": false
          }
        }
        """
        import json

        static_dir = os.path.join(course_dir, 'static')
        policies_dir = os.path.join(course_dir, 'policies')
        os.makedirs(policies_dir, exist_ok=True)

        # Read org/course/run from course.xml if present; fall back to defaults.
        org, course_code, run = 'SoDiTEC', 'TDC01', '2024-May'
        course_xml_path = os.path.join(course_dir, 'course.xml')
        if os.path.exists(course_xml_path):
            try:
                root = ET.parse(course_xml_path).getroot()
                org = root.get('org', org)
                course_code = root.get('course', course_code)
                run = root.get('url_name', run)
            except Exception:
                pass

        assets_data: Dict[str, Any] = {}

        if os.path.isdir(static_dir):
            for fname in sorted(os.listdir(static_dir)):
                ext = os.path.splitext(fname)[1].lower()
                content_type = self._MIME_BY_EXT.get(ext, 'application/octet-stream')
                assets_data[fname] = {
                    'contentType': content_type,
                    'displayname': fname,
                    'filename': f'asset-v1:{org}+{course_code}+{run}+type@asset+block@{fname}',
                    'locked': False,
                }

        with open(os.path.join(policies_dir, 'assets.json'), 'w', encoding='utf-8') as f:
            json.dump(assets_data, f, ensure_ascii=False, indent=2)
    
    def _create_tarfile(self, source_dir: str, output_path: str):
        """Create tar.gz file from source directory"""
        parent_dir = os.path.dirname(output_path)
        if parent_dir:
            os.makedirs(parent_dir, exist_ok=True)
        with tarfile.open(output_path, "w:gz") as tar:
            for root, dirs, files in os.walk(source_dir):
                for file in files:
                    file_path = os.path.join(root, file)
                    arcname = os.path.relpath(file_path, source_dir)
                    tar.add(file_path, arcname=arcname) 
    def _ensure_policy_json(
        self,
        course_dir: str,
        run: str,
        has_video_quiz: bool,
        advanced_modules: Optional[List[str]] = None,
        enable_timed_exams: bool = False,
        enable_subsection_gating: bool = False,
    ):
        """Ensure policies/{run}/policy.json includes advanced_modules and exam flags.
        Merges into existing policy without overwriting other keys.
        """
        merged_modules = list(advanced_modules or [])
        if has_video_quiz and "invideoquiz_v2" not in merged_modules:
            merged_modules.append("invideoquiz_v2")

        if not merged_modules and not enable_timed_exams and not enable_subsection_gating:
            return

        run_policy_dir = os.path.join(course_dir, "policies", run)
        os.makedirs(run_policy_dir, exist_ok=True)
        policy_path = os.path.join(run_policy_dir, "policy.json")

        policy_data = {}
        if os.path.exists(policy_path):
            try:
                with open(policy_path, "r", encoding="utf-8") as f:
                    policy_data = json.load(f)
            except Exception:
                policy_data = {}

        course_key = f"course/{run}"
        if course_key not in policy_data:
            policy_data[course_key] = {}

        adv = policy_data[course_key].get("advanced_modules", [])
        if not isinstance(adv, list):
            adv = []
        for mod in merged_modules:
            if mod not in adv:
                adv.append(mod)
        policy_data[course_key]["advanced_modules"] = adv

        if enable_timed_exams:
            policy_data[course_key]["enable_timed_exams"] = True
        if enable_subsection_gating:
            policy_data[course_key]["enable_subsection_gating"] = True

        with open(policy_path, "w", encoding="utf-8") as f:
            json.dump(policy_data, f, ensure_ascii=False, indent=2)

    def _ensure_grading_policy_json(
        self,
        course_dir: str,
        run: str,
        graded_format_counts: Dict[str, int],
        custom_grading_policy: Any = None,
    ) -> None:
        """Write policies/{run}/grading_policy.json matching actual graded subsections."""
        if not graded_format_counts and not custom_grading_policy:
            return

        short_labels = {
            "Homework": "HW",
            "Final Exam": "Final",
            "Midterm Exam": "Midterm",
            "Lab": "Lab",
        }

        grader_list: List[Dict[str, Any]] = []
        if isinstance(custom_grading_policy, list) and custom_grading_policy:
            for item in custom_grading_policy:
                if not isinstance(item, dict):
                    continue
                g_type = (item.get("type") or "").strip()
                if not g_type:
                    continue
                weight = float(item.get("weight", 0))
                if weight <= 0:
                    continue
                actual_count = graded_format_counts.get(g_type, 1)
                min_count = int(item.get("min_count") or actual_count or 1)
                drop_count = int(item.get("drop_count") or 0)
                grader_list.append({
                    "type": g_type,
                    "short_label": (item.get("short_label") or short_labels.get(g_type) or g_type[:10]),
                    "weight": round(weight, 4),
                    "min_count": max(1, min_count),
                    "drop_count": max(0, drop_count),
                })
        elif isinstance(custom_grading_policy, dict) and custom_grading_policy:
            for g_type, raw_weight in custom_grading_policy.items():
                weight = float(raw_weight or 0)
                if weight <= 0:
                    continue
                actual_count = graded_format_counts.get(g_type, 1)
                grader_list.append({
                    "type": g_type,
                    "short_label": short_labels.get(g_type) or g_type[:10],
                    "weight": round(weight, 4),
                    "min_count": max(1, actual_count),
                    "drop_count": 0,
                })

        if not grader_list and graded_format_counts:
            formats = list(graded_format_counts.keys())
            n = len(formats)
            running = 0.0
            for idx, g_type in enumerate(formats):
                if idx == n - 1:
                    w = round(max(0.0, 1.0 - running), 4)
                else:
                    w = round(1.0 / n, 4)
                    running += w
                grader_list.append({
                    "type": g_type,
                    "short_label": short_labels.get(g_type) or g_type[:10],
                    "weight": w,
                    "min_count": max(1, graded_format_counts[g_type]),
                    "drop_count": 0,
                })

        if not grader_list:
            return

        run_policy_dir = os.path.join(course_dir, "policies", run)
        os.makedirs(run_policy_dir, exist_ok=True)
        gp_path = os.path.join(run_policy_dir, "grading_policy.json")
        payload = {"GRADER": grader_list, "GRADE_CUTOFFS": {"Pass": 0.5}}
        with open(gp_path, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)
