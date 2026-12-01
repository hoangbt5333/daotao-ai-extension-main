"""
Parsers cho các dạng câu hỏi: text_input, numerical, dropdown.
Hỗ trợ cú pháp chuẩn Open edX Studio Simple Editor và tài liệu daotao.ai.
"""
import re
from typing import Any, Dict, List, Optional, Tuple

from app.services.export.helpers import merge_question_tags, parse_group_tag_marker

DE_TAGS = ("de0", "de1", "de2", "de3", "de4", "de5", "de6")
DROPDOWN_PATTERN = re.compile(r"\[\[(.+?)\]\]")
NUMERICAL_TOLERANCE_PATTERN = re.compile(r"^\s*(.+?)\s*\+\-\s*(.+?)\s*$")


def _extract_tags_and_de(
    tags_list: Optional[List[str]],
) -> List[str]:
    return [tag for tag in (tags_list or []) if not tag.startswith("de")]


def _is_de_tag(line: str) -> bool:
    return line.startswith("de") and any(line.startswith(tag) for tag in DE_TAGS)


def _is_number(value: str) -> bool:
    try:
        float(value)
        return True
    except (ValueError, TypeError):
        return False


def _parse_dropdown_block(inner: str) -> Tuple[List[str], List[int], List[str]]:
    """Tách chuỗi bên trong [[...]] thành (choices, correct_answers, errors)."""
    raw_items = [item.strip() for item in inner.split(",") if item.strip()]
    choices: List[str] = []
    correct_answers: List[int] = []
    errors: List[str] = []

    for item in raw_items:
        if item.startswith("(") and item.endswith(")") and len(item) >= 2:
            clean = item[1:-1].strip()
            correct_answers.append(len(choices))
            choices.append(clean)
        else:
            choices.append(item)

    if len(choices) < 2:
        errors.append("Câu hỏi dropdown phải có ít nhất 2 lựa chọn trong [[...]].")
    if len(correct_answers) != 1:
        errors.append("Câu hỏi dropdown phải có đúng 1 đáp án đúng được bọc trong dấu ngoặc đơn (...).")

    return choices, correct_answers, errors


def _parse_numerical_answer(raw_answer: str) -> Tuple[str, str, List[str]]:
    """Tách đáp án số và sai số (nếu có) từ phần sau dấu '='."""
    text = raw_answer.strip()
    tolerance = ""
    match = NUMERICAL_TOLERANCE_PATTERN.match(text)
    if match:
        answer_part = match.group(1).strip()
        tolerance = match.group(2).strip()
    else:
        answer_part = text

    errors: List[str] = []
    if not answer_part or not _is_number(answer_part):
        errors.append(f"Đáp án số không hợp lệ: '{answer_part}'.")

    return answer_part, tolerance, errors


def _split_inline_answer(line: str) -> Optional[Tuple[str, str]]:
    """Hỗ trợ cú pháp cùng dòng: 'Câu hỏi = Đáp án' nếu có '='."""
    if "=" not in line:
        return None
    left, right = line.split("=", 1)
    if left.strip() and right.strip():
        return left.strip(), right.strip()
    return None


def parse_text_input_questions_from_text(
    questions_text: str,
    tags_list: Optional[List[str]] = None,
    parse_group_tags: bool = False,
) -> List[Dict[str, Any]]:
    """Parser cho câu hỏi nhập text (= đáp án, tùy chọn or= đáp án phụ, [explanation])."""
    return _parse_input_questions(
        questions_text=questions_text,
        question_type="text_input",
        tags_list=tags_list,
        parse_group_tags=parse_group_tags,
    )


def parse_numerical_questions_from_text(
    questions_text: str,
    tags_list: Optional[List[str]] = None,
    parse_group_tags: bool = False,
) -> List[Dict[str, Any]]:
    """Parser cho câu hỏi nhập số (= 80 hoặc = 3.33 +-1%, [explanation])."""
    return _parse_input_questions(
        questions_text=questions_text,
        question_type="numerical",
        tags_list=tags_list,
        parse_group_tags=parse_group_tags,
    )


def _parse_input_questions(
    questions_text: str,
    question_type: str,
    tags_list: Optional[List[str]] = None,
    parse_group_tags: bool = False,
) -> List[Dict[str, Any]]:
    lines = [line.strip() for line in questions_text.strip().splitlines() if line.strip()]
    questions: List[Dict[str, Any]] = []
    user_tags = _extract_tags_and_de(tags_list)

    current_question_lines: List[str] = []
    current_answer: Optional[str] = None
    current_additional: List[str] = []
    current_tolerance: str = ""
    current_case_sensitive: bool = False
    current_explanation_lines: List[str] = []
    in_explanation = False

    current_de_tag: Optional[str] = None
    current_group_tags: List[str] = []
    question_de_tag: Optional[str] = None
    question_group_tags: List[str] = []

    def _finalize() -> None:
        nonlocal current_question_lines, current_answer, current_additional
        nonlocal current_tolerance, current_case_sensitive, current_explanation_lines
        nonlocal in_explanation

        if not current_question_lines and current_answer is None:
            return

        question_text = "\n".join(current_question_lines).strip()
        errors: List[str] = []
        if not question_text:
            errors.append("Nội dung câu hỏi không được để trống.")

        answer_val = (current_answer or "").strip()
        tolerance_val = current_tolerance
        if not answer_val:
            errors.append("Câu hỏi thiếu đáp án đúng (bắt đầu bằng '=').")
        elif question_type == "numerical":
            answer_val, tolerance_val, num_errors = _parse_numerical_answer(answer_val)
            errors.extend(num_errors)

        q_tags = merge_question_tags(
            [question_de_tag] if question_de_tag else [],
            question_group_tags,
            user_tags,
        )

        q_dict: Dict[str, Any] = {
            "question": question_text,
            "type": question_type,
            "choices": [],
            "correct_answers": [answer_val] if answer_val else [],
            "correct_answer": answer_val,
            "tags": q_tags,
            "topic": "",
            "is_valid": len(errors) == 0,
            "errors": errors,
        }
        if question_type == "text_input":
            q_dict["case_sensitive"] = current_case_sensitive
            if current_additional:
                q_dict["additional_answers"] = current_additional
        elif question_type == "numerical" and tolerance_val:
            q_dict["tolerance"] = tolerance_val

        if current_explanation_lines:
            q_dict["explanation"] = "\n".join(current_explanation_lines).strip()

        questions.append(q_dict)

        current_question_lines = []
        current_answer = None
        current_additional = []
        current_tolerance = ""
        current_case_sensitive = False
        current_explanation_lines = []
        in_explanation = False

    for line in lines:
        if line == "[explanation]":
            in_explanation = not in_explanation
            continue
        if in_explanation:
            current_explanation_lines.append(line)
            continue

        group_marker = parse_group_tag_marker(line) if parse_group_tags else None
        if group_marker is not None:
            current_group_tags = group_marker
            continue

        if _is_de_tag(line):
            current_de_tag = line
            continue

        if line.startswith("or="):
            extra = line[3:].strip()
            if extra:
                current_additional.append(extra)
            continue

        if line.startswith("="):
            raw_ans = line[1:].strip()
            if question_type == "text_input" and raw_ans.endswith("[cs]"):
                current_case_sensitive = True
                raw_ans = raw_ans[:-4].strip()
            if current_answer is None:
                current_answer = raw_ans
            elif question_type == "text_input" and raw_ans:
                current_additional.append(raw_ans)
            continue

        # Nếu câu trước đã có đáp án thì dòng text mới là câu hỏi mới
        if current_answer is not None:
            _finalize()

        if not current_question_lines:
            question_de_tag = current_de_tag
            question_group_tags = current_group_tags

        inline = _split_inline_answer(line)
        if inline and not current_question_lines:
            q_part, a_part = inline
            current_question_lines.append(q_part)
            current_answer = a_part
        else:
            current_question_lines.append(line)

    _finalize()
    return questions


def parse_dropdown_questions_from_text(
    questions_text: str,
    tags_list: Optional[List[str]] = None,
    parse_group_tags: bool = False,
) -> List[Dict[str, Any]]:
    """Parser cho câu hỏi dropdown: Nội dung câu hỏi + [[sai 1, (đúng), sai 2]]."""
    lines = [line.strip() for line in questions_text.strip().splitlines() if line.strip()]
    questions: List[Dict[str, Any]] = []
    user_tags = _extract_tags_and_de(tags_list)

    current_question_lines: List[str] = []
    current_choices: List[str] = []
    current_correct: List[int] = []
    current_errors: List[str] = []
    current_explanation_lines: List[str] = []
    has_dropdown_block = False
    in_explanation = False

    current_de_tag: Optional[str] = None
    current_group_tags: List[str] = []
    question_de_tag: Optional[str] = None
    question_group_tags: List[str] = []

    def _finalize() -> None:
        nonlocal current_question_lines, current_choices, current_correct
        nonlocal current_errors, current_explanation_lines, has_dropdown_block, in_explanation

        if not current_question_lines and not has_dropdown_block:
            return

        question_text = "\n".join(current_question_lines).strip()
        errors = list(current_errors)
        if not question_text:
            errors.append("Nội dung câu hỏi không được để trống.")
        if not has_dropdown_block:
            errors.append("Câu hỏi dropdown thiếu danh sách lựa chọn [[...]].")

        q_tags = merge_question_tags(
            [question_de_tag] if question_de_tag else [],
            question_group_tags,
            user_tags,
        )

        q_dict: Dict[str, Any] = {
            "question": question_text,
            "type": "dropdown",
            "choices": current_choices,
            "correct_answers": current_correct,
            "tags": q_tags,
            "topic": "",
            "is_valid": len(errors) == 0,
            "errors": errors,
        }
        if current_explanation_lines:
            q_dict["explanation"] = "\n".join(current_explanation_lines).strip()

        questions.append(q_dict)

        current_question_lines = []
        current_choices = []
        current_correct = []
        current_errors = []
        current_explanation_lines = []
        has_dropdown_block = False
        in_explanation = False

    for line in lines:
        if line == "[explanation]":
            in_explanation = not in_explanation
            continue
        if in_explanation:
            current_explanation_lines.append(line)
            continue

        group_marker = parse_group_tag_marker(line) if parse_group_tags else None
        if group_marker is not None:
            current_group_tags = group_marker
            continue

        if _is_de_tag(line):
            current_de_tag = line
            continue

        dd_match = DROPDOWN_PATTERN.search(line)
        if dd_match:
            if has_dropdown_block:
                _finalize()
                question_de_tag = current_de_tag
                question_group_tags = current_group_tags

            before = line[:dd_match.start()].strip()
            if before:
                if not current_question_lines:
                    question_de_tag = current_de_tag
                    question_group_tags = current_group_tags
                current_question_lines.append(before)

            choices, correct, dd_errors = _parse_dropdown_block(dd_match.group(1))
            current_choices = choices
            current_correct = correct
            current_errors.extend(dd_errors)
            has_dropdown_block = True
        else:
            if has_dropdown_block:
                _finalize()
            if not current_question_lines:
                question_de_tag = current_de_tag
                question_group_tags = current_group_tags
            current_question_lines.append(line)

    _finalize()
    return questions
