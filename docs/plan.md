# Kế hoạch triển khai: Tool Tạo Đề Thi / Bài Kiểm Tra Open edX (OLX)

> **Tham chiếu:** [`docs/analysis.md`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/docs/analysis.md) | [`docs/spec.md`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/docs/spec.md)
> **Nguyên tắc:** Làm trên nhánh git riêng (`feat/exam-generator-olx`), commit nhỏ theo từng pha, không thêm thư viện ngoài, không sửa `backend/code_cu/`.

---

## Pha 1: Backend Core — Đọc Library & Sinh OLX Đề Thi

### 1.1. Parse Library `.tar.gz` (`backend/app/services/exam/library_reader.py`)
- Đọc an toàn file `.tar.gz` (chống path traversal).
- Parse `library/library.xml` → lấy `org`, `library`, `display_name`, tạo `library_id = f"library-v1:{org}+{library}"`.
- Parse từng `library/problem/{block_id}.xml`:
  - Trích `block_id` (32 hex), `display_name`, `tags` (list string), `question_type` (`multiplechoice` / `checkbox` / `string` / `numerical` / `option`), đoạn text xem trước (`question_text`), và **giữ nguyên XML gốc** (`raw_xml`) để clone sang `course/problem/` không làm sai lệch nội dung.
- Cung cấp helper lọc câu hỏi theo **logic AND** (`set(selected_tags).issubset(set(q.tags))`) và thống kê `tag_counts`.
- Lưu trữ tạm Library đã parse theo `library_session_id` (trong thư mục tạm/cache có TTL) để Frontend không phải upload lại file `.tar.gz` khi bấm Export.

### 1.2. Sinh OLX Đề Thi dùng chung (`backend/app/services/export/exam_olx_builder.py`)
Tách riêng module thuần túy để sau này [`OpenEdXExporter`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/backend/app/services/export/openedx.py) có thể gọi lại trực tiếp khi gộp vào luồng Tạo khóa học:
- Sinh `sequential/*.xml` cho đề thi với đầy đủ thuộc tính đã xác minh:
  - `display_name`, `graded`, `format`, `start`, `due` (quy đổi từ UTC+7 sang ISO-8601 UTC `"YYYY-MM-DDTHH:mm:ss+00:00"`), `hide_after_due`, `show_correctness="never"`, `is_time_limited`, `default_time_limit_minutes`, `is_locked_session`, `locked_delay_time`, và các cờ mặc định (`exam_review_rules=""`, `is_onboarding_exam="false"`, `is_practice_exam="false"`, `is_proctored_enabled="false"`, `is_random_publish_time="true"`, `random_duration="2"`).
- Sinh `vertical/*.xml` cho từng phần thi (hỗ trợ `visible_to_staff_only="true"`):
  - Nếu bật `quiz_navigation`: chèn `<quiz_navigation url_name="{uuid32}" xblock-family="xblock.v1"/>` vào đầu Unit đầu tiên.
  - **`manual_select_question`:**
    - Sinh `course/manual_select_question/{uuid32}.xml` với `library_infor`, `questions_selected` (metadata câu gốc từ Library, `library_version=""` hoặc truyền vào nếu có).
    - Copy từng câu đã chọn thành `course/problem/{hex20}.xml`: bỏ `tags`, bỏ `display_name` nếu bật "ẩn tên câu hỏi", đặt `markdown="null"`, gắn `max_attempts` và `weight`.
  - **`random_xblock_v2`:**
    - Sinh `course/random_xblock_v2/{uuid32}.xml` với `source_library_id`, `source_library_version`, `tags`, `list_quantity`, `max_count`, `set_of_tags`, `candidates_pool`.
    - **2 trường hợp copy `<problem>`:**
      - *Có chọn tag:* chỉ copy các câu hỏi khớp ít nhất 1 rule `(tag_list, count)` (mỗi rule lọc theo **logic AND**), sinh ID `hex20` mới và ánh xạ vào `candidates_pool`.
      - *Không chọn tag:* copy toàn bộ câu hỏi trong Library, sinh ID `hex20` mới và đưa vào `candidates_pool` với `"tag": []`.
- Nếu bật `exam_result`: sinh thêm Subsection `Thống kê bài làm` chứa Unit `Kết quả` (`<exam_result url_name="{uuid32}" xblock-family="xblock.v1"/>`).

### 1.3. Wrapper `ExamExporter` & API Endpoints
- Cập nhật [`backend/app/services/export/exam.py`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/backend/app/services/export/exam.py) dùng `exam_olx_builder.py` để đóng gói thành 1 course hoàn chỉnh (`course.xml`, `course/{run}.xml`, `chapter/*.xml`, `policies/{run}/policy.json`, `policies/{run}/grading_policy.json`, `policies/assets.json`, `about/`, `info/`, `assets/`), bật `enable_timed_exams="true"`, `enable_subsection_gating="true"` (khi có `exam_result`), và `advanced_modules` tương ứng.
- Tạo router [`backend/app/api/v1/endpoints/exam.py`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/backend/app/api/v1/endpoints/exam.py) (đăng ký trong [`router.py`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/backend/app/api/v1/router.py)):
  - `POST /api/v1/exam/parse-libraries`: nhận file `.tar.gz`, validate Tầng 1, trả về metadata + danh sách câu hỏi + `library_session_id`.
  - `POST /api/v1/exam/export`: validate Tầng 2 (Pydantic + logic AND tag count, `start < due`, timed/lock), gọi `ExamExporter`, trả về link tải `.tar.gz`.

---

## Pha 2: Kiểm thử tự động Backend (`pytest`)

Tạo `backend/tests/test_exam_export.py` dùng fixture [`library_kiem_tra.tar.gz`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/backend/tests/fixtures/reference/library_kiem_tra.tar.gz) và đối chiếu cấu trúc với [`course.kiem_tra.tar.gz`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/backend/tests/fixtures/reference/course.kiem_tra.tar.gz):
1. Test `library_reader`: parse đủ 67 câu, đọc đúng `org`/`library`/`tags`, lọc tag AND (`["tag1", "tag2"]`).
2. Test validate Tầng 2: từ chối khi `start >= due`, `count > số câu khớp AND`, `default_time_limit_minutes <= 0` khi bật timed exam, chọn quá 1 Library cho 1 đề thi.
3. Test `ExamExporter` (Validate Tầng 3):
   - Khớp thuộc tính `<sequential>` (`start`/`due` UTC từ input UTC+7, `graded`, `format`, `hide_after_due`, `show_correctness`, `is_time_limited`, `default_time_limit_minutes`, `is_locked_session`, `locked_delay_time`).
   - Kiểm tra toàn vẹn tham chiếu `course.xml` → `course/{run}.xml` → `chapter` → `sequential` → `vertical` → `problem` / `manual_select_question` / `random_xblock_v2`.
   - Kiểm tra `random_xblock_v2` cả 2 chế độ (có tag chỉ copy câu khớp rule AND; không tag copy cả 67 câu), không trùng ID `hex20`.
   - Kiểm tra `quiz_navigation` ở đầu Unit 1 và `exam_result` ở Subsection `Thống kê bài làm`.
4. Chạy toàn bộ test suite: `cd backend && python -m pytest tests/`.

---

## Pha 3: Frontend UI (`/exam-generator`)

Cập nhật [`frontend/components/ExamGeneratorTool.tsx`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/frontend/components/ExamGeneratorTool.tsx) (dùng MUI + `@mui/x-date-pickers` + `dayjs` có sẵn):
1. **Bước 1 — Nhập Library `.tar.gz`:** Upload 1 hoặc nhiều file `.tar.gz`, chọn **1 Library duy nhất** làm nguồn cho bài kiểm tra, hiển thị tổng số câu và danh sách tag.
2. **Bước 2 — Cấu hình bài kiểm tra & chọn câu hỏi:**
   - **Panel Thiết lập bài thi:** Tên đề, `graded` + `format`, Timed Exam (phút), DateTimePicker `start`/`due` kèm **chú thích rõ *"Giờ Việt Nam (GMT+7)"***, `hide_after_due`, `is_locked_session` + `locked_delay_time`, `visible_to_staff_only`, bật/tắt `quiz_navigation` và `exam_result`.
   - **Panel Phần thi (Units):** Thêm/xóa/sắp xếp Unit (`visible_to_staff_only` từng Unit), trong mỗi Unit thêm block:
     - *Chọn thủ công (`manual_select_question`):* Multi-select tag lọc theo **logic AND** + ô tìm kiếm, checkbox chọn câu, bật/tắt ẩn tên câu hỏi & xáo trộn, nhập `weight` & `max_attempts`.
     - *Bốc ngẫu nhiên (`random_xblock_v2`):* Thêm nhiều rule `(multi-tag AND, số lượng)` hiển thị số câu khả dụng thực tế theo AND để tránh nhập quá số câu, hoặc chuyển chế độ không tag (`max_count`).
3. **Bước 3 — Xem trước & Export:** Tóm tắt cấu hình, gọi `POST /api/v1/exam/export`, hiển thị nút tải `.tar.gz` và lưu ý thao tác trên Studio (gắn lại Prerequisite cho `Thống kê bài làm` nếu bật `exam_result`, và bấm *Update now* nếu muốn đồng bộ version Library).
4. Kiểm tra TypeScript & build: `cd frontend && npx tsc --noEmit` và `npm run build`.

---

## Tiêu chí nghiệm thu
- `cd backend && python -m pytest tests/` đạt 100% pass.
- `cd frontend && npx tsc --noEmit` và `npm run build` không lỗi.
- Xuất thử gói `.tar.gz` từ UI/API và kiểm tra import thực tế lên daotao.ai Studio (cả `manual_select_question` và `random_xblock_v2` chế độ chỉ copy câu theo tag).
