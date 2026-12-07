# Phân tích cấu trúc OLX cho Bài kiểm tra / Đề thi trên daotao.ai (Open edX)

> **Nguồn tài liệu và fixture tham chiếu đã kiểm tra:**
> - Tài liệu nghiệp vụ: [`docs/huong_dan_bai_kiem_tra.txt`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/docs/huong_dan_bai_kiem_tra.txt) (file thực tế là `.txt`), [`docs/huong_dan_daotao_ai.txt`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/docs/huong_dan_daotao_ai.txt) (mục 3.14).
> - Fixture khóa học thi mẫu: [`backend/tests/fixtures/reference/course.kiem_tra.tar.gz`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/backend/tests/fixtures/reference/course.kiem_tra.tar.gz)
> - Fixture thư viện câu hỏi mẫu đi kèm: [`backend/tests/fixtures/reference/library_kiem_tra.tar.gz`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/backend/tests/fixtures/reference/library_kiem_tra.tar.gz)
> - Mô tả thiết lập UI: [`backend/tests/fixtures/reference/Configuration.txt`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/backend/tests/fixtures/reference/Configuration.txt) (file thực tế là `.txt`).

---

## 1. Đề thi mẫu được biểu diễn thế nào trong OLX

### 1.1. Phân cấp cấu trúc: Course → Chapter → Sequential → Vertical → Block

Trong `course.kiem_tra.tar.gz`, toàn bộ nội dung đều đã publish (thư mục `course/drafts/` rỗng), cấu trúc phân cấp gồm:

1. **Course gốc** (`course/course.xml`):
   ```xml
   <course url_name="2025" org="SoDiTEC" course="Test01"/>
   ```
2. **Course definition** (`course/course/2025.xml`): khai báo `advanced_modules`, các cờ cấp khóa học (`enable_subsection_gating`, `enable_timed_exams`), và danh sách `<chapter>`:
   ```xml
   <course advanced_modules="[&quot;pdf&quot;, &quot;google-document&quot;, &quot;invideoquiz_v2&quot;, &quot;manual_select_question&quot;, &quot;random_xblock_v2&quot;, &quot;quiz_navigation&quot;, &quot;exam_result&quot;]" enable_subsection_gating="true" enable_timed_exams="true">
     <chapter url_name="209a23900acf4473b8ef939939d0f695"/>
     <chapter url_name="6f412967db5f4a058dab5b4a81452e41"/>
     <wiki slug="SoDiTEC.Test01.2025"/>
   </course>
   ```
   Đồng thời được phản ánh trong `course/policies/2025/policy.json` (dưới key `"course/2025"`).
3. **Chapter / Section** (`course/chapter/*.xml`):
   - `course/chapter/209a23900acf4473b8ef939939d0f695.xml`:
     ```xml
     <chapter display_name="Thi giữa kỳ">
       <sequential url_name="1aa3a6b8f09041e5a23b5a29cbb25d55"/>
       <sequential url_name="526edecee497428a8fad3f3829a62dc0"/>
     </chapter>
     ```
   - `course/chapter/6f412967db5f4a058dab5b4a81452e41.xml`:
     ```xml
     <chapter display_name="Test" visible_to_staff_only="true"/>
     ```
4. **Sequential / Subsection (Đề thi)** (`course/sequential/*.xml`):
   - `course/sequential/1aa3a6b8f09041e5a23b5a29cbb25d55.xml` (`Đề thi chính thức`) chứa 4 `<vertical>`.
   - `course/sequential/526edecee497428a8fad3f3829a62dc0.xml` (`Thống kê bài làm`) chứa 1 `<vertical>`.
5. **Vertical / Unit (Phần của đề thi)** (`course/vertical/*.xml`):
   - `course/vertical/8f00dd68fe5f4b86942435687280aa08.xml` (`Unit1`): chứa `<quiz_navigation>` (inline) và `<manual_select_question url_name="..."/>` (tham chiếu file riêng).
   - `course/vertical/4757ea74689348a193f859317cb9ac66.xml` (`Unit2`): chứa `<random_xblock_v2 url_name="..."/>`.
   - `course/vertical/d2f5f96d418246c38a05ddbaf2aa1b8b.xml` (`Unit3`): chứa `<random_xblock_v2 url_name="..."/>` và `<problem url_name="..."/>`.
   - `course/vertical/09410eb470444d8f9d015bae258d79e2.xml` (`Test`): `<vertical display_name="Test" visible_to_staff_only="true"/>`.
   - `course/vertical/d9a1f06ca0d34d00b92bf5db1a8b7ca1.xml` (`Kết quả`): chứa `<exam_result>` (inline).
6. **Blocks**:
   - **Inline trong `<vertical>`** (mang `xblock-family="xblock.v1"`, không có file riêng): `<quiz_navigation>`, `<exam_result>`.
   - **Tham chiếu bằng `url_name` tới thư mục riêng**:
     - `<manual_select_question url_name="..."/>` → `course/manual_select_question/{uuid}.xml`
     - `<random_xblock_v2 url_name="..."/>` → `course/random_xblock_v2/{uuid}.xml`
     - `<problem url_name="..."/>` → `course/problem/{id}.xml` (137 file: 1 câu trực tiếp 32 ký tự hex + 2 câu trong `manual_select_question` 20 ký tự hex + 67 câu trong `r1` 20 ký tự hex + 67 câu trong `r2` 20 ký tự hex).

---

### 1.2. Bảng đối chiếu chi tiết các thuộc tính XML theo từng thiết lập

| Thiết lập | File & Đường dẫn XML / JSON (trong `course.kiem_tra.tar.gz`) | Thuộc tính / Khóa | Ví dụ trích trực tiếp từ mẫu |
| :--- | :--- | :--- | :--- |
| **Bật Timed Exam cấp Course** | `course/course/2025.xml` (`<course>`)<br>`course/policies/2025/policy.json` (`"course/2025"`) | `enable_timed_exams` | `<course ... enable_timed_exams="true">`<br>`"enable_timed_exams": true` |
| **Bật Subsection Prerequisites cấp Course** *(UI gọi là "Enable Subsection Prerequisites")* | `course/course/2025.xml` (`<course>`)<br>`course/policies/2025/policy.json` (`"course/2025"`) | `enable_subsection_gating` | `<course ... enable_subsection_gating="true">`<br>`"enable_subsection_gating": true` |
| **Khai báo Advanced Modules** | `course/course/2025.xml` (`<course>`)<br>`course/policies/2025/policy.json` (`"course/2025"`) | `advanced_modules` | `advanced_modules="[&quot;pdf&quot;, &quot;google-document&quot;, &quot;invideoquiz_v2&quot;, &quot;manual_select_question&quot;, &quot;random_xblock_v2&quot;, &quot;quiz_navigation&quot;, &quot;exam_result&quot;]"` |
| **Timed exam & Thời gian làm bài** *(UI: `Timed Exam: 01:30`)* | `course/sequential/1aa3a6b8f09041e5a23b5a29cbb25d55.xml` (`<sequential>`) | `is_time_limited`<br>`default_time_limit_minutes` | `is_time_limited="true"`<br>`default_time_limit_minutes="90"`<br>*(Ở sequential không giới hạn thời gian `526edecee497428a8fad3f3829a62dc0.xml`: `is_time_limited="false" default_time_limit_minutes="0"`)* |
| **Start / Due** *(UI: `08:00 1/1/2026 - 11:30 7/12/2026`)* | `course/sequential/1aa3a6b8f09041e5a23b5a29cbb25d55.xml` (`<sequential>`) | `start`<br>`due` | `start="&quot;2026-01-01T08:00:00+00:00&quot;"`<br>`due="&quot;2026-12-07T11:30:00+00:00&quot;"` *(chuỗi ISO-8601 UTC được bọc trong dấu nháy kép JSON escape)* |
| **Graded + Format** *(UI: `Midterm Exam`)* | `course/sequential/1aa3a6b8f09041e5a23b5a29cbb25d55.xml` (`<sequential>`)<br>`course/policies/2025/grading_policy.json` (`GRADER[].type`) | `graded`<br>`format` | `graded="true" format="Midterm Exam"`<br>Khớp với `"type": "Midterm Exam"` trong `grading_policy.json` (`"weight": 0.3`). |
| **Hide after due** *(UI: `Hiển thị phần con: ẩn nội dung sau ngày đáo hạn`)* | `course/sequential/1aa3a6b8f09041e5a23b5a29cbb25d55.xml` (`<sequential>`) | `hide_after_due` | `hide_after_due="true"` |
| **Show correctness** *(UI: `Hiển thị kết quả đánh giá: Không bao giờ hiển thị...`)* | `course/sequential/1aa3a6b8f09041e5a23b5a29cbb25d55.xml` (`<sequential>`) | `show_correctness` | `show_correctness="never"` |
| **Lock session** *(UI: `Khóa phiên làm việc với bài thi này: 5 phút - Bắt đầu khóa, kể từ khi người học bắt đầu làm bài`)* | `course/sequential/1aa3a6b8f09041e5a23b5a29cbb25d55.xml` (`<sequential>`) | `is_locked_session`<br>`locked_delay_time` | `is_locked_session="true" locked_delay_time="5"`<br>*(Ở `526edecee497428a8fad3f3829a62dc0.xml`: `is_locked_session="false" locked_delay_time="0"`)* |
| **Các thuộc tính bài thi/lịch mặc định khác trên `<sequential>`** | `course/sequential/1aa3a6b8f09041e5a23b5a29cbb25d55.xml` & `526edecee497428a8fad3f3829a62dc0.xml` (`<sequential>`) | `exam_review_rules`, `is_onboarding_exam`, `is_practice_exam`, `is_proctored_enabled`, `is_random_publish_time`, `random_duration` | `exam_review_rules="" is_onboarding_exam="false" is_practice_exam="false" is_proctored_enabled="false" is_random_publish_time="true" random_duration="2"` |
| **Visible to staff only** *(UI: `Ẩn với học viên`)* | `course/chapter/6f412967db5f4a058dab5b4a81452e41.xml` (`<chapter>`)<br>`course/vertical/09410eb470444d8f9d015bae258d79e2.xml` (`<vertical>`) | `visible_to_staff_only` | `<chapter display_name="Test" visible_to_staff_only="true"/>`<br>`<vertical display_name="Test" visible_to_staff_only="true"/>` |
| **Quiz Navigation** | `course/vertical/8f00dd68fe5f4b86942435687280aa08.xml` (`<vertical>/<quiz_navigation>`) | `url_name`<br>`xblock-family` | `<quiz_navigation url_name="6a5ac6ef3db74d69823f72b87758e4d2" xblock-family="xblock.v1"/>` |
| **Exam Result** | `course/vertical/d9a1f06ca0d34d00b92bf5db1a8b7ca1.xml` (`<vertical>/<exam_result>`) | `url_name`<br>`xblock-family` | `<exam_result url_name="ab7fba91596242608099ff1bbe51b6bc" xblock-family="xblock.v1"/>` |
| **Manual Select Question** | `course/vertical/8f00dd68fe5f4b86942435687280aa08.xml` (`<vertical>/<manual_select_question>`)<br>→ `course/manual_select_question/3361fa1047f242efa6a19e0faa683c70.xml` (`<manual_select_question>`) | `library_infor`<br>`questions_selected`<br>Con: `<problem url_name="..."/>` | `<manual_select_question library_infor="[[&quot;library-v1:SoDiTEC+2025&quot;, &quot;6b0f7546652bf8ee4d742d47&quot;]]" questions_selected="[...]"><problem url_name="f162e0483017d8c64683"/><problem url_name="b92ec5b9cd495e09cea6"/></manual_select_question>` |
| **Maximum Attempts, Problem Weight & Ẩn tên câu hỏi** *(UI: `câu 1 (6, 4), câu 2 (5, 3)`, `ẩn tên câu hỏi`)* | `course/problem/b92ec5b9cd495e09cea6.xml` (`<problem>`)<br>`course/problem/f162e0483017d8c64683.xml` (`<problem>`) | `max_attempts`, `weight`, `markdown="null"`, bỏ `display_name` | `<problem markdown="null" max_attempts="6" weight="4.0">...</problem>`<br>`<problem markdown="null" max_attempts="5" weight="3.0">...</problem>` |
| **Random XBlock V2 (có lọc Tag)** *(UI: `tag Kiểm thử chung 1 và test, mỗi tag 1 câu`)* | `course/vertical/4757ea74689348a193f859317cb9ac66.xml` (`<vertical>/<random_xblock_v2>`)<br>→ `course/random_xblock_v2/8c8d905abeae407984548906cda61199.xml` (`<random_xblock_v2>`) | `source_library_id`, `source_library_version`, `tags`, `list_quantity`, `max_count`, `set_of_tags`, `candidates_pool`<br>Con: 67 thẻ `<problem url_name="..."/>` | `list_quantity="[1, 1]" max_count="2" set_of_tags="[[[&quot;Ki\u1ec3m th\u1eed chung 1&quot;], 1], [[&quot;test&quot;], 1]]" source_library_id="library-v1:SoDiTEC+2025" source_library_version="6b0f7546652bf8ee4d742d47" tags="[[&quot;Ki\u1ec3m th\u1eed chung 1&quot;], [&quot;test&quot;]]"` |
| **Random XBlock V2 (không set Tag)** *(UI: `ngẫu nhiên 3 câu (không set tag)`)* | `course/vertical/d2f5f96d418246c38a05ddbaf2aa1b8b.xml` (`<vertical>/<random_xblock_v2>`)<br>→ `course/random_xblock_v2/5546c213752c40e4bf3e65c51c9b89a7.xml` (`<random_xblock_v2>`) | Như trên, với `tags="[[]]"` | `list_quantity="[3]" max_count="3" set_of_tags="[[[], 3]]" source_library_id="library-v1:SoDiTEC+2025" source_library_version="6b0f7546652bf8ee4d742d47" tags="[[]]"` |
| **Problem soạn trực tiếp trong đề** | `course/vertical/d2f5f96d418246c38a05ddbaf2aa1b8b.xml` → `course/problem/239ba0d7db5b4fb6a184da8ddac65ac1.xml` | `display_name`, `markdown` | `<problem display_name="Problem" markdown="Câu hỏi thử?&#10;(!) sai&#10;( ) sai&#10;(x) đúng&#10;">` |

---

## 2. Cách các block tham chiếu tới Library và câu hỏi

### 2.1. Định danh Library, Block ID, Version, Tag và Location ID

Đối chiếu giữa `library_kiem_tra.tar.gz` và `course.kiem_tra.tar.gz`:

| Khái niệm | Giá trị trong `library_kiem_tra.tar.gz` | Cách tham chiếu trong `course.kiem_tra.tar.gz` |
| :--- | :--- | :--- |
| **Library ID** | `library/library.xml`: `org="SoDiTEC"`, `library="2025"` | `"library-v1:SoDiTEC+2025"`<br>- Trong `manual_select_question`: `library_infor[0][0]` và `questions_selected[].library_key`.<br>- Trong `random_xblock_v2`: `source_library_id`. |
| **Library Version** | **Không có trong `library_kiem_tra.tar.gz`** (chuỗi `6b0f7546652bf8ee4d742d47` không xuất hiện trong bất kỳ file nào của gói Library export). | `"6b0f7546652bf8ee4d742d47"` (24 ký tự hex)<br>- Trong `manual_select_question`: `library_infor[0][1]` và `questions_selected[].library_version`.<br>- Trong `random_xblock_v2`: `source_library_version`. |
| **Block ID (gốc trong Library)** | Tên file `library/problem/{block_id}.xml` (UUID 32 ký tự hex), vd:<br>- `a7ff749317ab4639896c5e0927af32ac` (`Cau-01`)<br>- `0db9c4e21887478c9aa7851dba678c23` (`Cau-02`) | - Trong `manual_select_question` → `questions_selected[].block_id`: `"0db9c4e21887478c9aa7851dba678c23"`, `"a7ff749317ab4639896c5e0927af32ac"`.<br>- **Không xuất hiện** trong `random_xblock_v2` (block này chỉ lưu `url_name` bản sao 20 ký tự hex trong course). |
| **Location ID** | Không ghi sẵn chuỗi đầy đủ trong `library.xml`. | Trong `manual_select_question` → `questions_selected[].id`:<br>`"lib-block-v1:SoDiTEC+2025+branch@library+version@6b0f7546652bf8ee4d742d47+type@problem+block@0db9c4e21887478c9aa7851dba678c23"` |
| **Tag** | Trên từng `library/problem/*.xml`: `tags="[&quot;test&quot;]"` (mảng JSON). | - `manual_select_question` → `questions_selected[].tags`: chuỗi `"test"`.<br>- `random_xblock_v2`: `tags` (`[["Kiểm thử chung 1"], ["test"]]` hoặc `[[]]`), `set_of_tags` (`[[["Kiểm thử chung 1"], 1], [["test"], 1]]`), và `candidates_pool[].tag`. |

### 2.2. Cách bản sao câu hỏi được lưu trong Course

1. **Với `manual_select_question` (`3361fa1047f242efa6a19e0faa683c70.xml`):**
   - `questions_selected` lưu metadata tham chiếu về 2 câu gốc trong Library (`display_name`, `id`, `library_key`, `library_version`, `block_id`, `tags`).
   - Đồng thời, 2 câu hỏi này được **copy thành 2 file trong `course/problem/`** với `url_name` **20 ký tự hex mới** (`f162e0483017d8c64683.xml` ứng với `Cau-02`, `b92ec5b9cd495e09cea6.xml` ứng với `Cau-01`), và được liệt kê làm thẻ con `<problem url_name="..."/>` bên trong `<manual_select_question>`.
   - Trên 2 `<problem>` con này: `tags` bị bỏ, `display_name` bị bỏ (do bật "ẩn tên câu hỏi"), `markdown="null"`, và có thêm `max_attempts` / `weight`.
2. **Với `random_xblock_v2` (`8c8d905abeae407984548906cda61199.xml` & `5546c213752c40e4bf3e65c51c9b89a7.xml`):**
   - Cả 2 block đều copy **toàn bộ 67 câu hỏi** từ `library_kiem_tra.tar.gz` vào `course/problem/` với **2 bộ 67 `url_name` 20 ký tự hex riêng biệt** (0 trùng lặp giữa 2 block).
   - Toàn bộ 134 file `<problem>` này đều chỉ là `<problem>` trần (không có `display_name`, `markdown`, `tags`, `max_attempts`, `weight`).
   - Thuộc tính `candidates_pool` trỏ vào các `url_name` **20 ký tự hex trong course** của những câu khớp tag:
     - Trong `8c8d905abeae407984548906cda61199.xml`: tag `["Kiểm thử chung 1"]` có 1 candidate (`["problem", "02dec7fb6d6ac675ff50"]`), tag `["test"]` có 5 candidate (khớp đúng số lượng 1 câu và 5 câu mang các tag đó trong `library_kiem_tra.tar.gz`).
     - Trong `5546c213752c40e4bf3e65c51c9b89a7.xml`: tag `[]` có 67 candidate.

### 2.3. Tổng kết: Cái nào lấy từ Library, cái nào phải sinh mới

- **Lấy từ Library / hệ thống:**
  - `org`, `library` (để lập `library-v1:{org}+{library}`).
  - `library_version` (`6b0f7546652bf8ee4d742d47` — lấy từ hệ thống/MongoDB nơi import Library).
  - `block_id` 32 ký tự hex (`library/problem/{id}.xml`), `display_name`, `tags`, và phần thân XML nội dung câu hỏi (`<multiplechoiceresponse>`, `<stringresponse>`, `<choiceresponse>`, v.v.).
- **Phải sinh mới khi tạo Course:**
  - UUID 32 ký tự hex cho `chapter`, `sequential`, `vertical`, `manual_select_question`, `random_xblock_v2`, `quiz_navigation`, `exam_result`, và `problem` soạn trực tiếp.
  - ID 20 ký tự hex cho mỗi bản sao `<problem>` nằm trong `course/problem/` dưới từng `<manual_select_question>` và `<random_xblock_v2>` (mỗi block có tập ID riêng).
  - Các trường cấu hình riêng trên đề thi (`candidates_pool` ánh xạ sang ID 20 ký tự mới, `max_attempts`, `weight`, cấu hình `sequential`...).

---

## 3. Những điểm CHƯA CHẮC CHẮN hoặc mẫu chưa đủ để suy ra (kèm câu hỏi)

1. **`library_version` khi để rỗng (`""`) — ĐÃ KIỂM CHỨNG THỰC TẾ:**
   - Trong `library_kiem_tra.tar.gz` không có chuỗi `6b0f7546652bf8ee4d742d47`.
   - Khi tạo gói test [`exports/test_empty_library_version.tar.gz`](file:///c:/Users/hoang/Desktop/daotao-ai-extension-main/exports/test_empty_library_version.tar.gz) với `library_version=""` / `source_library_version=""` và import vào Studio:
     - Khóa học **import thành công**, các unit `manual_select_question` và `random_xblock_v2` **vẫn hiển thị đầy đủ câu hỏi** (do đã có bản sao `<problem>` trong `course/problem/`).
     - Studio hiện cảnh báo kèm nút **Update now**: *"This component is out of date. The library has new content."* (vì `library_version` rỗng không khớp version hiện tại trên server; khi bấm Update hoặc đối chiếu theo ID thư viện/câu hỏi, Studio sẽ đồng bộ lại nội dung mới từ Library).
2. **`manual_select_question` với tùy chọn "có xáo trộn" và "ẩn tên câu hỏi":**
   - `Configuration.txt` ghi: `Manual Select Question Block: có xáo trộn, ẩn tên câu hỏi`.
   - Nhưng trong `course/manual_select_question/3361fa1047f242efa6a19e0faa683c70.xml`, **không có** thuộc tính nào thể hiện "có xáo trộn" (chỉ có `library_infor` và `questions_selected`; thứ tự trong `questions_selected` là `Cau-02` rồi `Cau-01`). Còn "ẩn tên câu hỏi" chỉ thấy qua việc 2 `<problem>` con không có `display_name`.
   - **Trạng thái:** Chưa rõ cơ chế lưu cờ xáo trộn/ẩn tên khi tắt option này (cần giữ cấu trúc đã quan sát từ mẫu).
3. **Subsection Prerequisite cho `Thống kê bài làm`:**
   - Trong `course.kiem_tra.tar.gz`, chỉ có `enable_subsection_gating="true"` ở cấp course; trong `course/sequential/526edecee497428a8fad3f3829a62dc0.xml` (`Thống kê bài làm`) và `1aa3a6b8f09041e5a23b5a29cbb25d55.xml` (`Đề thi chính thức`) **không có** thuộc tính `prereq`/`prerequisite`/`min_score`/`min_completion` nào trong OLX export.
   - Người dùng xác nhận trên Studio vẫn thấy cài đặt phụ thuộc điều kiện ở `Thống kê bài làm` (nhiều khả năng dữ liệu liên kết prerequisite được lưu phía hệ thống/DB chứ không export ra OLX của bản daotao.ai này). Khi tool tự xuất `.tar.gz` để import mới hoàn toàn, giáo viên có thể cần gắn lại điều kiện prerequisite trên Studio nếu hệ thống không tự nhận.
4. **Cơ chế copy toàn bộ 67 `<problem>` trong `random_xblock_v2` khi import:**
   - Trong mẫu export từ Studio, cả 2 `random_xblock_v2` đều chứa bản sao của cả 67 `<problem>` trong `course/problem/` và `candidates_pool` trỏ vào các ID 20 ký tự mới đó.
   - **Câu hỏi:** Nếu sinh gói `course.tar.gz` để import lên Studio, hệ thống có bắt buộc phải copy sẵn các `<problem>` vào `course/problem/` + điền `candidates_pool` không, hay chỉ cần khai báo `source_library_id`, `set_of_tags`, `max_count`... rồi Studio tự đồng bộ từ Library? (Ngoài ra `random_xblock_v2` có cấu hình được `max_attempts`/`weight` và "ẩn tên câu hỏi" giống `manual_select_question` không?)
5. **Các giá trị khác của `show_correctness` và `hide_after_due`:**
   - Mẫu hiện tại chỉ chứa 1 cặp giá trị (`hide_after_due="true"`, `show_correctness="never"`). Các giá trị tương ứng khi chọn các option còn lại trên UI (hiển thị kết quả khi hết hạn / luôn hiển thị; hiện tất cả / ẩn tất cả phần con) hiện chưa có trong mẫu để xác nhận chuỗi chính xác.
6. **Ý nghĩa các thuộc tính mặc định trên `<sequential>` và `Whitelist IP`:**
   - Các thuộc tính `is_random_publish_time="true"`, `random_duration="2"`, `exam_review_rules=""` xuất hiện trên cả `Đề thi chính thức` lẫn `Thống kê bài làm` — đây có phải thiết lập mặc định của hệ thống daotao.ai không?
   - `Whitelist IP addresses` chưa có trong `policy.json` của mẫu (có thể do chưa nhập giá trị). Hệ thống có cần hỗ trợ sinh `Whitelist IP` không?
