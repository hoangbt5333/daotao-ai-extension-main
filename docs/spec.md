# Đặc tả kỹ thuật: Tool Tạo Đề Thi / Bài Kiểm Tra Open edX (OLX)

> **Cơ sở tham chiếu:**
> - Phân tích cấu trúc OLX đã kiểm chứng: [`docs/analysis.md`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/docs/analysis.md)
> - Tài liệu nghiệp vụ: [`docs/huong_dan_bai_kiem_tra.txt`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/docs/huong_dan_bai_kiem_tra.txt), [`docs/huong_dan_daotao_ai.txt`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/docs/huong_dan_daotao_ai.txt)
> - Kiến trúc hiện hành của repo: [`backend/app/`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/backend/app/main.py), [`frontend/package.json`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/frontend/package.json)

---

## 1. Luồng nghiệp vụ 3 bước

### Bước (1): Nhập Library `.tar.gz`
- Người dùng tải lên file Library `.tar.gz` (có thể tải lên nhiều file để chọn, nhưng **mỗi đề thi / môn học chỉ sử dụng duy nhất 1 Library**).
- Backend giải nén an toàn vào vùng tạm, đọc:
  - `library/library.xml`: lấy `org`, `library`, `display_name` → tạo `library_id = "library-v1:{org}+{library}"`.
  - `library/problem/*.xml`: lấy `block_id` (tên file 32 ký tự hex), `display_name`, `tags` (mảng JSON), nội dung câu hỏi (dạng text xem trước + loại câu hỏi), và **giữ nguyên phần XML nội dung câu hỏi** để tái sử dụng khi đóng gói.
- Trả về thông tin Library + thống kê tag (tên tag, số lượng câu hỏi theo từng tag) để Frontend hiển thị cho bước 2.

### Bước (2): Giao diện trực quan cấu hình bài kiểm tra
Tại route `/exam-generator` ([`frontend/components/ExamGeneratorTool.tsx`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/frontend/components/ExamGeneratorTool.tsx)):

1. **Thông tin & Thiết lập bài kiểm tra (cấp Course & `<sequential>`):**
   - Tên bài kiểm tra (`display_name` của `<sequential>`), chọn **1 Library** áp dụng cho toàn bộ bài kiểm tra, mã khóa học tùy chọn (`org`, `course`, `run` — có giá trị mặc định hợp lệ).
   - **Timed Exam:** bật/tắt (`is_time_limited`) + số phút làm bài (`default_time_limit_minutes`).
   - **Thời gian mở/đóng (`start` / `due`):** người dùng nhập theo **giờ Việt Nam (UTC+7)** kèm **chú thích rõ trên UI** (*"Nhập theo giờ Việt Nam (GMT+7); khi xuất OLX hệ thống tự quy đổi sang UTC (+00:00)"*), chuyển đổi sang chuỗi ISO-8601 UTC `"YYYY-MM-DDTHH:mm:ss+00:00"`.
   - **Tính điểm (`graded` + `format`):** bật `graded="true"` và chọn `format` (ví dụ `Midterm Exam`, `Final Exam`, `Homework`, `Lab` — đồng bộ với `grading_policy.json`).
   - **Hiển thị & Kết quả (bản đầu dùng các giá trị đã xác minh):**
     - `hide_after_due`: bật/tắt ẩn nội dung sau hạn (`true`/`false`).
     - `show_correctness`: mặc định `never` (không hiển thị kết quả đánh giá khi làm bài).
     - `visible_to_staff_only`: ẩn với học viên (cho phép bật ở cấp Chapter hoặc Unit).
   - **Khóa phiên làm việc (Lock session):** bật/tắt (`is_locked_session`) + số phút trễ bắt đầu khóa (`locked_delay_time`).
   - **Thành phần hỗ trợ thi:**
     - Bật **Quiz Navigation** (`quiz_navigation`): tự động chèn `<quiz_navigation url_name="..." xblock-family="xblock.v1"/>` vào đầu Unit đầu tiên của đề thi.
     - Bật **Trang kết quả sơ bộ** (`exam_result`): tự động sinh thêm Subsection `Thống kê bài làm` ngay sau Subsection đề thi, chứa Unit `Kết quả` với `<exam_result url_name="..." xblock-family="xblock.v1"/>` và bật `enable_subsection_gating="true"` ở cấp course.

2. **Quản lý các Phần thi (Units / `<vertical>`) & Chọn câu hỏi từ Library đã chọn:**
   Người dùng tạo 1 hoặc nhiều Unit trong đề thi; mỗi Unit có thể thêm một hoặc nhiều block (đều lấy câu hỏi từ **1 Library duy nhất** đã chọn cho đề thi):
   - **Block chọn thủ công (`manual_select_question`):**
     - Lọc câu hỏi theo `tag` (**logic AND**: nếu chọn nhiều tag `[tag1, tag2]`, chỉ hiển thị các câu hỏi chứa **đồng thời tất cả** các tag đã chọn) / tìm kiếm theo tên hoặc nội dung, tick chọn các câu hỏi mong muốn.
     - Tùy chọn: **Ẩn tên câu hỏi** (bỏ `display_name` trên `<problem>` con), **Xáo trộn thứ tự câu hỏi**, và nhập **Maximum Attempts** (`max_attempts`) + **Problem Weight** (`weight`) cho từng câu.
   - **Block bốc ngẫu nhiên (`random_xblock_v2`):**
     - Chế độ **Có chọn tag**: thêm nhiều rule `(bộ tag, số lượng)`. Trong mỗi rule, nếu chọn nhiều tag (vd `["tag1", "tag2"]`), hệ thống lọc theo **logic AND** (câu hỏi phải chứa đồng thời tất cả tag trong rule, tương ứng 1 phần tử trong `tags`, `set_of_tags`, `candidates_pool`). Khi xuất OLX, **chỉ copy các câu hỏi khớp ít nhất 1 rule đã chọn** vào `course/problem/` và `candidates_pool`.
     - Chế độ **Không chọn tag (Toàn Library)**: nhập tổng số câu cần bốc (`max_count`) — khi xuất OLX, **copy toàn bộ câu hỏi** trong Library vào `course/problem/` và `candidates_pool`.

### Bước (3): Xuất file `.tar.gz` hợp lệ để Import vào Studio
- Backend đóng gói toàn bộ cấu trúc OLX chuẩn đã xác minh ở [`docs/analysis.md`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/docs/analysis.md):
  - `course.xml`, `course/{run}.xml` (khai báo `advanced_modules`, `enable_timed_exams="true"`, `enable_subsection_gating="true"`).
  - `chapter/*.xml`, `sequential/*.xml`, `vertical/*.xml`.
  - `manual_select_question/*.xml`, `random_xblock_v2/*.xml`.
  - `problem/*.xml` (sinh `url_name` 20 ký tự hex mới cho từng bản sao từ Library; `tags` bị loại bỏ; `max_attempts`/`weight` gắn trên `<problem>` con của `manual_select_question`).
  - `policies/{run}/policy.json`, `policies/{run}/grading_policy.json`, `policies/assets.json`, `about/overview.html`, `info/updates.html`, `assets/assets.xml`.
- Trả về link tải `.tar.gz` qua `/exports/...` kèm thông báo lưu ý sau khi import (nếu có dùng `exam_result` hoặc `library_version=""`).

---

## 2. Đề xuất Tech Stack & Kiến trúc (tách riêng trước, gộp chung sau)

Tuân thủ nguyên tắc **không thêm thư viện ngoài khi chưa cần thiết**: dùng hoàn toàn stack sẵn có của repo.

| Thành phần | Công nghệ hiện có | Vai trò trong tool |
| :--- | :--- | :--- |
| **Frontend** | Next.js 15, React 19, TypeScript, Material UI (`@mui/material`), `@mui/x-date-pickers` + `dayjs` (`frontend/package.json`) | Nâng cấp màn hình `/exam-generator` (`ExamGeneratorTool.tsx`) thành giao diện cấu hình 3 bước trực quan. Dùng `dayjs` + MUI DateTimePicker cho `start`/`due`. |
| **Backend API** | FastAPI, Pydantic, `python-multipart` (`backend/app/`) | Thêm router `/api/v1/exam` với 2 endpoint chính: `POST /api/v1/exam/parse-libraries` và `POST /api/v1/exam/export`. |
| **OLX Parser & Builder** | Python stdlib (`tarfile`, `uuid`, `json`), `lxml` / `xml.etree.ElementTree` | Đọc gói Library `.tar.gz` và sinh XML OLX chuẩn xác, không double-escape. |

### Thiết kế kiến trúc 2 giai đoạn (dễ tách – dễ gộp)

```text
Giai đoạn 1 (Làm riêng):
  ExamGeneratorTool.tsx ──► /api/v1/exam/* ──► ExamExporter ──► exam_olx_builder.py

Giai đoạn 2 (Gộp vào Tạo khóa học):
  CourseGeneratorTool.tsx (dùng chung ExamConfigForm UI)
        │
        └──► /api/v1/export/ (OpenEdXExporter) ──► gọi chung exam_olx_builder.py
```

1. **Tách lõi `exam_olx_builder.py` độc lập với `Course` wrapper:**
   - Nhận dữ liệu: cấu hình 1 bài kiểm tra (`sequential` + danh sách `vertical` + các block `manual_select_question`/`random_xblock_v2`/`quiz_navigation`/`exam_result`) và dữ liệu các Library đã parse.
   - Sinh các file XML con (`sequential/*.xml`, `vertical/*.xml`, `manual_select_question/*.xml`, `random_xblock_v2/*.xml`, `problem/*.xml`) và trả về danh sách `sequential_ids` + các `advanced_modules` cần bật.
2. **Giai đoạn 1:** `ExamExporter` (`backend/app/services/export/exam.py` — viết lại theo chuẩn OLX mới, thay thế bản placeholder cũ) bọc kết quả của `exam_olx_builder.py` vào 1 course tối giản (`course.xml`, 1 `chapter`, `policies/`) và nén `.tar.gz`.
3. **Giai đoạn 2:** Khi gộp vào luồng **Tạo khóa học** (`CourseGeneratorTool.tsx` + `OpenEdXExporter`), chỉ cần cho phép đánh dấu một Subsection trong outline là **"Bài kiểm tra"**, mở popup/drawer dùng lại component cấu hình đề thi ở Frontend, và ở Backend `OpenEdXExporter` gọi trực tiếp `exam_olx_builder.py` thay vì viết lại logic OLX.

---

## 3. Chiến lược Validate (3 tầng)

| Tầng | Thời điểm | Nội dung kiểm tra |
| :--- | :--- | :--- |
| **Tầng 1: Validate gói Library** | Khi upload `.tar.gz` | - Kiểm tra file là `tar.gz` hợp lệ, chống path traversal (`..`, đường dẫn tuyệt đối) khi đọc.<br>- Bắt buộc có `library/library.xml` với `org` và `library` không rỗng.<br>- Có ít nhất 1 file `library/problem/*.xml` parse được XML hợp lệ; đọc được `tags`. |
| **Tầng 2: Validate cấu hình đề thi** | Trên UI + Backend trước khi export | - `exam_name` không rỗng.<br>- Nếu nhập cả `start` và `due`: `start < due`.<br>- Nếu `is_time_limited = true`: `default_time_limit_minutes >= 1`.<br>- Nếu `is_locked_session = true`: `locked_delay_time >= 0`.<br>- `random_xblock_v2`: mỗi cặp `(tag, count)` phải có `count >= 1` và **`count <= số câu hiện có của tag đó trong Library`**; chế độ không tag phải có `max_count <= tổng số câu trong Library`.<br>- `manual_select_question`: có ít nhất 1 câu được chọn; `weight > 0`, `max_attempts >= 1` (nếu nhập).<br>- `format` bài thi phải khớp một `type` trong `grading_policy.json`. |
| **Tầng 3: Validate gói `.tar.gz` đầu ra** | Automated `pytest` sau khi build | - **Toàn vẹn tham chiếu:** Mọi `url_name` từ `course/{run}.xml` → `chapter` → `sequential` → `vertical` → `manual_select_question` / `random_xblock_v2` / `problem` đều tồn tại file tương ứng.<br>- **Không trùng ID:** Tập `url_name` 20 ký tự hex giữa các block và tập UUID 32 ký tự hex không trùng lặp.<br>- **Khớp `random_xblock_v2`:** Số lượng `candidates_pool` theo tag khớp với số `<problem>` con và `set_of_tags` / `list_quantity` / `max_count`.<br>- **Khớp Policy:** Các module sử dụng (`quiz_navigation`, `manual_select_question`, `random_xblock_v2`, `exam_result`) đều có trong `advanced_modules` của cả `course/{run}.xml` và `policy.json`.<br>- **Sạch XML:** Không chứa `&amp;#10;`, không rò rỉ dữ liệu thật. |

---

## 4. Rủi ro kỹ thuật & vận hành

1. **Cảnh báo `library_version` rỗng khi import vào Studio:**
   - Do gói export Library không chứa `library_version` (`6b0f7546652bf8ee4d742d47`), khi tool xuất với `library_version=""`, Studio vẫn import được và hiển thị đủ câu hỏi nhưng hiện cảnh báo *"This component is out of date"* + nút *Update now*. Rủi ro: nếu giáo viên không import sẵn Library tương ứng lên Studio trước khi import Course, nút *Update now* sẽ không tìm thấy Library nguồn.
2. **Subsection Prerequisite (`Thống kê bài làm`) không đi theo file OLX:**
   - Như đã xác minh trong `docs/analysis.md`, export OLX của Studio không xuất liên kết điều kiện tiên quyết giữa 2 `<sequential>` (chỉ xuất `enable_subsection_gating="true"` ở cấp course). Rủi ro: giáo viên import xong nếu không vào Studio gắn lại điều kiện tiên quyết cho `Thống kê bài làm` thì học viên có thể xem trang kết quả trước khi nộp bài.
3. **Phình kích thước gói `.tar.gz` với `random_xblock_v2`:**
   - Theo mẫu Studio, mỗi `random_xblock_v2` copy toàn bộ câu hỏi trong Library (vd 67 câu/block). Nếu đề thi có nhiều block `random_xblock_v2` trỏ vào Library lớn (hàng trăm câu hoặc có ảnh base64), số lượng file `<problem>` nhân lên theo cấp số nhân.
4. **Hành vi cờ xáo trộn ở `manual_select_question` & các option chưa có mẫu:**
   - Mẫu `course.kiem_tra.tar.gz` chưa có XML phân biệt khi tắt "xáo trộn" ở `manual_select_question`, cũng chưa có các giá trị khác của `show_correctness` (ngoài `never`) hay `hide_after_due="false"`.
5. **Nhầm lẫn múi giờ `start` / `due`:**
   - Studio lưu giờ chuẩn UTC (`+00:00`), trong khi giáo viên Việt Nam thường nghĩ theo UTC+7. Nếu không xử lý và ghi chú rõ trên UI, đề thi có thể mở/đóng lệch 7 tiếng.

---

## 5. Các quyết định đã chốt

1. **Giới hạn 1 Library / môn học:** Dù có thể upload để chọn, mỗi đề thi / môn học chỉ gắn với **1 Library duy nhất**.
2. **Chiến lược copy `<problem>` cho `random_xblock_v2` (2 trường hợp):**
   - **Có chọn tag:** chỉ copy các câu hỏi thuộc các tag được chọn vào `course/problem/` và `candidates_pool` *(cần test import lại trên Studio daotao.ai để xác nhận tương thích khi không copy toàn bộ Library)*.
   - **Không chọn tag:** copy toàn bộ câu hỏi trong Library vào `course/problem/` và `candidates_pool`.
3. **Múi giờ `start` / `due`:** Giao diện nhập theo **giờ Việt Nam (UTC+7)** kèm chú thích rõ tại trường nhập; hệ thống tự trừ 7 giờ để xuất ISO-8601 UTC (`+00:00`) trong XML.
4. **Tùy chọn `show_correctness` & `hide_after_due`:** Bản đầu chỉ hỗ trợ các giá trị đã xác minh (`hide_after_due: true/false`, `show_correctness: never`), chưa mở rộng các option khác.
