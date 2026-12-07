"""Parse and cache Open edX Library (.tar.gz) packages for exam generation."""
from __future__ import annotations

import io
import json
import os
import posixpath
import tarfile
import tempfile
import time
import uuid
from dataclasses import asdict, dataclass, field
from typing import Dict, List, Optional

from lxml import etree

_CACHE_DIR = os.path.join(tempfile.gettempdir(), "daotao_exam_libs")
_CACHE_TTL_SECONDS = 6 * 3600


@dataclass
class ParsedLibraryQuestion:
    """Single problem parsed from an Open edX Library tarball."""

    block_id: str
    display_name: str
    tags: List[str]
    question_type: str
    question_text: str
    raw_xml: str


@dataclass
class ParsedLibrary:
    """Parsed Open edX Library metadata and questions."""

    library_session_id: str
    filename: str
    org: str
    library: str
    library_id: str
    display_name: str
    questions: List[ParsedLibraryQuestion] = field(default_factory=list)

    @property
    def tag_counts(self) -> Dict[str, int]:
        counts: Dict[str, int] = {}
        for q in self.questions:
            for t in q.tags:
                counts[t] = counts.get(t, 0) + 1
        return dict(sorted(counts.items(), key=lambda kv: kv[0].lower()))

    def to_summary_dict(self) -> Dict:
        """Serialize metadata and lightweight question list for API responses."""
        return {
            "library_session_id": self.library_session_id,
            "filename": self.filename,
            "org": self.org,
            "library": self.library,
            "library_id": self.library_id,
            "display_name": self.display_name,
            "total_questions": len(self.questions),
            "tag_counts": self.tag_counts,
            "questions": [
                {
                    "block_id": q.block_id,
                    "display_name": q.display_name,
                    "tags": q.tags,
                    "question_type": q.question_type,
                    "question_text": q.question_text,
                }
                for q in self.questions
            ],
        }


def _is_safe_tar_member(name: str) -> bool:
    """Reject absolute paths or path-traversal members inside tar archives."""
    normalized = posixpath.normpath(name)
    if normalized.startswith("/") or normalized.startswith(".."):
        return False
    return ".." not in normalized.split("/")


def _detect_question_type(root: etree._Element) -> str:
    """Detect Open edX CAPA response type from problem XML."""
    tag_map = (
        ("multiplechoiceresponse", "multiple_choice"),
        ("choiceresponse", "multiple_select"),
        ("stringresponse", "text_input"),
        ("numericalresponse", "numerical"),
        ("optionresponse", "dropdown"),
    )
    for xml_tag, label in tag_map:
        if root.find(f".//{xml_tag}") is not None:
            return label
    return "unknown"


def _extract_question_preview(root: etree._Element) -> str:
    """Extract concise human-readable question text for UI preview."""
    parts: List[str] = []
    for elem in root.iter("p", "label"):
        text = "".join(elem.itertext()).strip()
        if text:
            parts.append(text)
        if len(" ".join(parts)) >= 180:
            break
    preview = " ".join(parts).strip()
    if len(preview) > 200:
        return preview[:197] + "..."
    return preview or (root.get("display_name") or "").strip()


def _parse_tags_attr(raw_tags: Optional[str]) -> List[str]:
    """Parse JSON-encoded tags attribute on a library <problem>."""
    if not raw_tags:
        return []
    try:
        parsed = json.loads(raw_tags)
    except json.JSONDecodeError:
        return []
    if not isinstance(parsed, list):
        return []
    return [str(t).strip() for t in parsed if str(t).strip()]


def parse_library_tarball(file_bytes: bytes, filename: str = "library.tar.gz") -> ParsedLibrary:
    """Parse an Open edX Library .tar.gz into a ParsedLibrary object.

    Raises ValueError with a clear Vietnamese message on invalid archives.
    """
    if not file_bytes:
        raise ValueError(f"File '{filename}' rỗng.")

    try:
        tf = tarfile.open(fileobj=io.BytesIO(file_bytes), mode="r:gz")
    except (tarfile.TarError, EOFError) as exc:
        raise ValueError(f"File '{filename}' không phải định dạng .tar.gz hợp lệ: {exc}") from exc

    with tf:
        members = {}
        for member in tf.getmembers():
            if not _is_safe_tar_member(member.name):
                raise ValueError(f"Đường dẫn không an toàn trong '{filename}': {member.name}")
            if member.isfile():
                members[posixpath.normpath(member.name)] = member

        lib_xml_key = next(
            (k for k in members if k == "library/library.xml" or k.endswith("/library/library.xml")),
            None,
        )
        if not lib_xml_key:
            raise ValueError(f"Không tìm thấy 'library/library.xml' trong '{filename}'.")

        prefix = lib_xml_key[: -len("library/library.xml")]

        try:
            lib_root = etree.fromstring(tf.extractfile(members[lib_xml_key]).read())
        except etree.XMLSyntaxError as exc:
            raise ValueError(f"Lỗi cú pháp XML trong '{lib_xml_key}': {exc}") from exc

        org = (lib_root.get("org") or "").strip()
        library_code = (lib_root.get("library") or "").strip()
        if not org or not library_code:
            raise ValueError(f"Thiếu thuộc tính 'org' hoặc 'library' trong '{lib_xml_key}'.")

        display_name = (lib_root.get("display_name") or f"{org}/{library_code}").strip()
        library_id = f"library-v1:{org}+{library_code}"

        # Preserve order listed in library.xml; fall back to any problem files present.
        ordered_ids: List[str] = [
            el.get("url_name", "").strip()
            for el in lib_root.findall("problem")
            if el.get("url_name", "").strip()
        ]
        problem_prefix = f"{prefix}library/problem/"
        all_problem_files = {
            posixpath.basename(k)[:-4]: k
            for k in members
            if k.startswith(problem_prefix) and k.endswith(".xml")
        }
        for bid in sorted(all_problem_files):
            if bid not in ordered_ids:
                ordered_ids.append(bid)

        questions: List[ParsedLibraryQuestion] = []
        for bid in ordered_ids:
            prob_path = all_problem_files.get(bid)
            if not prob_path:
                continue
            raw_bytes = tf.extractfile(members[prob_path]).read()
            raw_xml = raw_bytes.decode("utf-8", errors="replace")
            try:
                prob_root = etree.fromstring(raw_bytes)
            except etree.XMLSyntaxError as exc:
                raise ValueError(f"Lỗi cú pháp XML ở câu hỏi '{prob_path}': {exc}") from exc

            questions.append(
                ParsedLibraryQuestion(
                    block_id=bid,
                    display_name=(prob_root.get("display_name") or bid).strip(),
                    tags=_parse_tags_attr(prob_root.get("tags")),
                    question_type=_detect_question_type(prob_root),
                    question_text=_extract_question_preview(prob_root),
                    raw_xml=raw_xml,
                )
            )

        if not questions:
            raise ValueError(f"Thư viện '{filename}' không chứa câu hỏi nào trong 'library/problem/'.")

    return ParsedLibrary(
        library_session_id=uuid.uuid4().hex,
        filename=filename,
        org=org,
        library=library_code,
        library_id=library_id,
        display_name=display_name,
        questions=questions,
    )


def filter_questions_and(
    questions: List[ParsedLibraryQuestion], required_tags: List[str]
) -> List[ParsedLibraryQuestion]:
    """Filter questions using AND logic: question must contain ALL required_tags."""
    clean_tags = [t.strip() for t in required_tags if t and t.strip()]
    if not clean_tags:
        return list(questions)
    req_set = set(clean_tags)
    return [q for q in questions if req_set.issubset(set(q.tags))]


def save_parsed_library(parsed: ParsedLibrary) -> None:
    """Persist parsed library to temporary disk cache for subsequent export requests."""
    os.makedirs(_CACHE_DIR, exist_ok=True)
    _cleanup_expired_cache()
    payload = {
        "created_at": time.time(),
        "library_session_id": parsed.library_session_id,
        "filename": parsed.filename,
        "org": parsed.org,
        "library": parsed.library,
        "library_id": parsed.library_id,
        "display_name": parsed.display_name,
        "questions": [asdict(q) for q in parsed.questions],
    }
    cache_path = os.path.join(_CACHE_DIR, f"{parsed.library_session_id}.json")
    with open(cache_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False)


def load_parsed_library(library_session_id: str) -> Optional[ParsedLibrary]:
    """Load a previously cached ParsedLibrary by session ID."""
    safe_id = "".join(c for c in library_session_id if c.isalnum())
    if not safe_id:
        return None
    cache_path = os.path.join(_CACHE_DIR, f"{safe_id}.json")
    if not os.path.exists(cache_path):
        return None
    with open(cache_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    return ParsedLibrary(
        library_session_id=data["library_session_id"],
        filename=data.get("filename", ""),
        org=data["org"],
        library=data["library"],
        library_id=data["library_id"],
        display_name=data["display_name"],
        questions=[ParsedLibraryQuestion(**q) for q in data.get("questions", [])],
    )


def _cleanup_expired_cache() -> None:
    """Remove cached library JSON files older than _CACHE_TTL_SECONDS."""
    now = time.time()
    if not os.path.isdir(_CACHE_DIR):
        return
    for name in os.listdir(_CACHE_DIR):
        if not name.endswith(".json"):
            continue
        path = os.path.join(_CACHE_DIR, name)
        try:
            if now - os.path.getmtime(path) > _CACHE_TTL_SECONDS:
                os.remove(path)
        except OSError:
            pass
