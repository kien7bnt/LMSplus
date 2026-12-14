# Hướng dẫn Sử dụng & Kiểm thử Chi tiết — Khóa mẫu `TOEIC550` (Learning Intelligence)

Tài liệu này mô tả đầy đủ bộ dữ liệu mẫu **TOEIC Listening & Reading 550+ (`TOEIC550`)** được khởi tạo phục vụ kiểm thử toàn bộ luồng **Learning Intelligence (Phase 1 → Phase 5)** trên **LMSPLUS**, mà vẫn giữ nguyên vẹn **100%** dữ liệu học viện hiện có (`BE202`, `ENG301`, `GENAI102`, `PY101`, `WEB201` và 24 tài khoản).

---

## 1. Tổng quan bộ dữ liệu mẫu `TOEIC550`

### 1.1. Cấu trúc đào tạo & Cấu hình

| Thành phần | Mã | Tên hiển thị | ID trên PostgreSQL 18 |
| :--- | :--- | :--- | :--- |
| **Đơn vị chủ quản** | `TT-NNSO` | Trung tâm Ngoại ngữ & Kỹ năng Nghề | `dept_skill` |
| **Môn học** | `TOEIC550` | Luyện thi TOEIC Listening & Reading 550+ | `crs_ec28cc565b` |
| **Khung chương trình** | `CT-TOEIC550` | Khung chương trình TOEIC Chuẩn Đầu Ra 550+ | `curr_d58774653a` |
| **Đợt / Khóa đào tạo** | `K26-TOEIC550` | Khóa K26 — TOEIC 550+ Tăng tốc (Thí điểm Learning Intelligence) | `coh_00e51c7c6d` |
| **Lớp môn học (ACTIVE)** | `K26-TOEIC550-TOEIC550` | Lớp học phần TOEIC 550+ | `sc_7ce70a8b1e` |
| **Hồ sơ đánh giá** | `TOEIC_LR` (`v1.0`) | TOEIC Listening & Reading | `mpr_toeic_lr` / `mpv_toeic_lr_v1` |
| **Danh mục kiến thức** | `ENG_CORE` (`v1.0`) | Danh mục kiến thức Tiếng Anh | `ktx_eng_v1` |

### 1.2. Học liệu, Chuẩn đầu ra & Nguồn dữ liệu đã nạp

- **12 Chủ điểm kiến thức (`Knowledge Components`):**
  - *Ngữ pháp (Grammar):* `ENG.GRAM.WORD_CLASS` (Từ loại), `ENG.GRAM.SENTENCE_STRUCT` (Cấu trúc câu), `ENG.GRAM.VERB_TENSE` (Thì động từ), `ENG.GRAM.SV_AGREEMENT` (Hòa hợp chủ – vị).
  - *Từ vựng (Vocabulary):* `ENG.VOCAB.CONTEXT` (Từ vựng theo ngữ cảnh), `ENG.VOCAB.COLLOCATION` (Kết hợp từ), `ENG.VOCAB.WORD_FORM` (Cấu tạo từ).
  - *Nghe (Listening):* `ENG.LIST.KEYWORD` (Bắt từ khóa), `ENG.LIST.DIRECT_RESPONSE` (Hỏi – đáp trực tiếp), `ENG.LIST.DETAIL` (Thông tin chi tiết).
  - *Đọc (Reading):* `ENG.READ.MAIN_IDEA` (Ý chính), `ENG.READ.INFERENCE` (Suy luận).
- **Đồ thị quan hệ (`Knowledge Relations`):**
  - 4 cạnh tiên quyết (`PREREQUISITE`): `WORD_CLASS → SENTENCE_STRUCT`, `WORD_CLASS → WORD_FORM`, `LIST.KEYWORD → LIST.DETAIL`, `READ.MAIN_IDEA → READ.INFERENCE`.
  - 5 liên kết hỗ trợ chuẩn đầu ra (`SUPPORTS_OUTCOME`) nối vào **4 CĐR môn học (`CĐR01`–`CĐR04`)**.
- **6 Bài học đã xuất bản (`v1`) & Đã gắn KC:**
  - Bao gồm **Video bài giảng tương tác** (`Bài 1`, `Bài 4` có mốc `PAUSE_AND_ASK`), **Quiz Block độc lập** (`Bài 1` → `Bài 6`).
- **30 Câu hỏi Ngân hàng (`question_bank_items`) bao phủ đủ 8 dạng & TOEIC Part 1–7:**
  - **25 câu Kho Giảng dạy (`TEACHING_BANK`):** `22` câu `OFFICIAL` đã gắn KC & `exam_part` (`SINGLE_CHOICE`, `MULTIPLE_CHOICE`, `TRUE_FALSE`, `FILL_BLANK`, `ORDERING`, `MATCHING`, `QUESTION_GROUP`, `SHORT_ANSWER`), **2 câu `OFFICIAL` cố tình để Chưa gắn KC** để giảng viên thực hành gán KC trong giao diện, và **1 câu `DRAFT`** kiểm chứng lọc an toàn.
  - **5 câu Kho Đề thi (`EXAM_BANK`):** đóng gói trong Bộ đề `EPS-TOEIC550-01` để kiểm chứng **không bao giờ rò rỉ vào Luyện tập thích ứng** (`21` câu an toàn đủ điều kiện luyện tập).
- **Kiểm tra & Bài tập:** 1 Đề kiểm tra giữa kỳ (`Kiểm tra giữa kỳ — Đánh giá kỹ năng Part 2, 3, 5, 6, 7`), 1 Bài tập tuần 1 tự chấm đa dạng câu hỏi (`SINGLE_CHOICE`, `ORDERING`, `MATCHING`, `MULTIPLE_CHOICE`), 1 Bài tập tuần 2 có câu tự luận `SHORT_ANSWER` (còn 1 bài nộp của `Trần Gia Bảo` đang ở trạng thái **chờ chấm**).
- **88 Lượt tương tác học tập thật (`learning_interactions`):** Trải đều qua **6 nguồn** (`LESSON_QUIZ`, `VIDEO_QUIZ`, `EXAM`, `ASSIGNMENT`, `DIAGNOSTIC`, `ADAPTIVE_PRACTICE`) trên nhiều mốc ngày (`-7d`, `-5d`, `-4d`, `-3d`, `-2d`, `-1d`, hôm nay).
- **2 Mô hình PyTorch DKT Nghiên cứu / Shadow Mode:**
  - `DKT_TOEIC_SYNTH_DEMO` (`mmv_77972e8c35`): Trạng thái `RESEARCH`, `INTERNAL_PROPRIETARY`, liên kết trực tiếp artifact thật `dkt://dkt_toeic_lr_synth_v1` trên `ai-service` (`:8010`).
  - `DKT_EDNET_PART_DEMO` (`mmv_2a577e6c71`): Trạng thái `RESEARCH`, `RESEARCH_NON_COMMERCIAL`, `allow_production: false` (`dkt://dkt_ednet_part_research_v1`) dùng để kiểm thử **Cổng kiểm soát bản quyền phi thương mại**.

### 1.3. Lệnh chạy lại script khởi tạo dữ liệu (khi muốn reset riêng `TOEIC550`)

Script [`seed-learning-intelligence-demo.mjs`](../../scripts/seed-learning-intelligence-demo.mjs) hoạt động **idempotent** và chỉ dọn sạch các bản ghi thuộc `TOEIC550` / `CT-TOEIC550` / `K26-TOEIC550` / `DKT_*_DEMO`:

```powershell
# Nạp lại trên PostgreSQL 18 (mặc định khi chạy backend chính)
$env:LMSPLUS_DB_CLIENT='postgres'
$env:LMSPLUS_AI_SERVICE_URL='http://127.0.0.1:8010'
$env:LMSPLUS_AI_INTERNAL_TOKEN='dev-ai-internal-token'
node scripts/seed-learning-intelligence-demo.mjs

# Hoặc nạp lại trên SQLite nội bộ
$env:LMSPLUS_DB_CLIENT='sqlite'
node scripts/seed-learning-intelligence-demo.mjs
```

> **Lưu ý vận hành:** Nếu backend Node.js (`server_fallback.mjs`) đang chạy sẵn trước khi bạn chạy lại script seed, hãy khởi động lại backend để làm mới `appCache` cấu hình.

---

## 2. Tài khoản Đăng nhập & Đặc điểm 6 Học viên mẫu

Mật khẩu chung cho toàn bộ tài khoản kiểm thử: **`123456`**.

### 2.1. Tài khoản Quản trị, Giáo vụ & Giảng viên

| Vai trò kiểm thử | Họ tên | Email đăng nhập | Quick-Login trên màn hình Đăng nhập | Phạm vi thao tác với `TOEIC550` |
| :--- | :--- | :--- | :--- | :--- |
| **Quản trị viên** | Quản trị Hệ thống | `admin@lmsplus.edu.vn` | **Có** | Toàn quyền cấu hình Hồ sơ, Danh mục KC, Mô hình DKT, License Gate & Audit |
| **Giáo vụ** | Cô Nguyễn Thu Trang | `giaovu@lmsplus.edu.vn` | **Có** | Quản lý khung chương trình `CT-TOEIC550`, khóa `K26-TOEIC550` & Snapshot lớp |
| **Giảng viên đồng phụ trách** | Cô Lê Thu Hà | `thuha.gv@lmsplus.edu.vn` | **Có** | Giảng dạy lớp `K26-TOEIC550-TOEIC550`, xem Heatmap, chấm bài & Shadow DKT |
| **Giảng viên chủ nhiệm môn** | Cô Trần Bảo Ngọc | `baongoc.gv@lmsplus.edu.vn` | Nhập email | Chủ quản `TOEIC550` tại `TT-NNSO`, biên soạn bài học & ngân hàng câu hỏi |
| **Trợ giảng** | Thầy Phạm Minh Quân | `minhquan.tg@lmsplus.edu.vn` | **Có** | Hỗ trợ điểm danh & theo dõi lớp `K26-TOEIC550-TOEIC550` |

### 2.2. Tài khoản 6 Học viên mẫu (trong lớp `K26-TOEIC550-TOEIC550`)

| Mã HV | Họ tên | Email (`123456`) | Quick-Login | Hồ sơ năng lực & Mục đích kiểm thử |
| :--- | :--- | :--- | :--- | :--- |
| `HV2601` | **Nguyễn Minh Anh** | `minhanh.hs@lmsplus.edu.vn` | **Có** | Vững Ngữ pháp (`WORD_CLASS`, `VERB_TENSE`, `SV_AGREEMENT`), yếu `LIST.DETAIL` & `READ.INFERENCE`, chưa học `VOCAB.COLLOCATION`; có sẵn 1 phiên `DIAGNOSTIC`, 1 phiên `PRACTICE` và biểu đồ tiến bộ 4 mốc ngày |
| `HV2615` | **Trần Thanh Lâm** | `thanhlam.hv@lmsplus.edu.vn` | Nhập email | Yếu cả kiến thức tiên quyết `ENG.GRAM.WORD_CLASS` lẫn kiến thức đích `SENTENCE_STRUCT` → kiểm chứng cảnh báo **Cần học tiên quyết trước** trong Gợi ý cá nhân |
| `HV2616` | **Phạm Yến Nhi** | `yennnhi.hv@lmsplus.edu.vn` | Nhập email | Thành thạo cao hầu hết các chủ điểm Grammar, Reading & Exam → dùng để đối chiếu nhóm dẫn đầu lớp trên Heatmap |
| `HV2602` | **Trần Gia Bảo** | `giabao.hv@lmsplus.edu.vn` | Nhập email | Ít minh chứng (`PRELIMINARY` / `INSUFFICIENT_EVIDENCE`), có câu bỏ trống (`EXCLUDED_SKIPPED`), **1 bài tập tự luận chưa chấm** (`EXCLUDED_UNGRADED` — không bị biến thành 0đ), và **lượt làm lại sau khi đã lộ đáp án** (`EXCLUDED_REVEALED`) |
| `HV2603` | **Lê Ngọc Hân** | `ngochan.hv@lmsplus.edu.vn` | Nhập email | **0 tương tác** (`NO_EVIDENCE` / Cold-start) → kiểm chứng trạng thái *Chưa có dữ liệu* và nút **Kiểm tra năng lực đầu vào (Diagnostic Entry Check)** |
| `HV2604` | **Phạm Anh Khoa** | `anhkhoa.hv@lmsplus.edu.vn` | Nhập email | Yếu đồng đều nhóm Nghe & Từ vựng → xuất hiện nổi bật trong danh sách **Học viên cần hỗ trợ** của giảng viên |

---

## 3. Đường dẫn truy cập nhanh trên `http://localhost:5173`

- **Quản trị Learning Intelligence (Hồ sơ, Danh mục, Mô hình, Outbox):** `http://localhost:5173/admin/learning-intelligence`
- **Cài đặt môn học `TOEIC550` (Tab Học tập thông minh & Chuẩn đầu ra):** `http://localhost:5173/teaching/courses/crs_ec28cc565b`
- **Ngân hàng câu hỏi Kho Giảng dạy (lọc `TOEIC550`):** `http://localhost:5173/teaching/banks`
- **Ngân hàng Đề thi (`EXAM_BANK` & `EPS-TOEIC550-01`):** `http://localhost:5173/teaching/exam-bank`
- **Lớp học — Góc nhìn Giảng viên (Tab Năng lực học tập):** `http://localhost:5173/teaching/classes/sc_7ce70a8b1e?tab=mastery`
- **Lớp học — Góc nhìn Học viên (Tab Năng lực cá nhân & Luyện tập thích ứng):** `http://localhost:5173/learn/classes/sc_7ce70a8b1e?tab=mastery`

---

## 4. 7 Kịch bản Kiểm thử Chi tiết Từng Bước

### Kịch bản 1 — Quản trị & Cổng kiểm soát bản quyền mô hình (`admin@lmsplus.edu.vn`)

1. Đăng nhập bằng **Quản trị Hệ thống** (`Quick-Login`) và mở `/admin/learning-intelligence`.
2. Vào tab **Hồ sơ đánh giá** → kiểm tra `TOEIC_LR (v1.0)` đang ở trạng thái **Đã phát hành (`PUBLISHED`)** kèm 7 chiều `PART_1` → `PART_7` và 4 nhóm tổng hợp (`LISTENING`, `READING`, `GRAMMAR`, `VOCABULARY`).
3. Vào tab **Mô hình dự đoán**:
   - Quan sát mô hình mặc định `BKT` (`mmv_toeic_lr_bkt_v1`) và `EVIDENCE` (`mmv_toeic_lr_evidence_v1`).
   - Chọn mô hình `DKT_EDNET_PART_DEMO` (`RESEARCH_NON_COMMERCIAL`), thử thao tác chuyển sang `APPROVED` + `allow_production: true` → hệ thống phải **từ chối (`422 LICENSE_BLOCKS_PRODUCTION`)**, chứng minh Cổng kiểm soát bản quyền bảo vệ môi trường đào tạo chính thức.
4. Mở `/teaching/courses/crs_ec28cc565b` → tab **Học tập thông minh** để kiểm tra cấu hình kế thừa 5 cấp đang gắn `TOEIC_LR`, bật đủ 12 KC, bật *Kiểm tra đầu vào*, *Đề xuất luyện tập* và *Hiển thị năng lực cho học viên*.

### Kịch bản 2 — Biên soạn Ngân hàng câu hỏi & Ánh xạ kiến thức (`thuha.gv@lmsplus.edu.vn` hoặc `baongoc.gv@lmsplus.edu.vn`)

1. Mở `/teaching/banks`, chọn bộ lọc môn học **TOEIC550**.
2. Kiểm tra đủ 8 dạng câu hỏi hiển thị rõ ràng (`Trắc nghiệm đơn`, `Nhiều lựa chọn`, `Đúng/Sai`, `Điền khuyết`, `Sắp xếp từ/câu`, `Ghép đôi`, `Câu hỏi chùm`, `Tự luận ngắn`).
3. Bật bộ lọc **Chưa gắn kiến thức** → hệ thống hiển thị đúng **2 câu `OFFICIAL` cố tình để trống**:
   - `[Chưa gắn KC #1 · Part 5] All reimbursement claims...`
   - `[Chưa gắn KC #2 · Part 4] The speaker advises attendees...`
4. Chọn **Ánh xạ kiến thức** (đơn lẻ hoặc tích chọn cả 2 câu để gán hàng loạt) gắn `ENG.VOCAB.COLLOCATION` (`PART_5`) và `ENG.LIST.DETAIL` (`PART_4`), lưu và quan sát tỷ lệ bao phủ tăng lên `100%` (tổng 25/25 câu kho giảng dạy).

### Kịch bản 3 — Giảng viên theo dõi Heatmap lớp, Drill-down & Shadow DKT (`thuha.gv@lmsplus.edu.vn`)

1. Đăng nhập bằng **Cô Lê Thu Hà** (`Quick-Login`) và mở `/teaching/classes/sc_7ce70a8b1e?tab=mastery`.
2. Quan sát các khối phân tích lớp học:
   - **Heatmap năng lực (6 học viên × 12 KC):** Nhận diện trực quan học viên vững (`Phạm Yến Nhi`), phân hóa rõ ở Nghe/Đọc (`Nguyễn Minh Anh`), và các ô **Chưa có dữ liệu** ở `Lê Ngọc Hân`.
   - **Phân tích theo Part 1–7 & Nhóm kiến thức:** Kiểm tra điểm yếu tập trung của lớp ở `Part 3`, `Part 7` và `VOCAB.COLLOCATION`.
   - **Danh sách Học viên cần hỗ trợ:** Thấy `Trần Thanh Lâm` và `Phạm Anh Khoa` đứng đầu danh sách ưu tiên kèm lý do cụ thể.
3. Bấm vào dòng **Nguyễn Minh Anh**:
   - Kiểm tra **Biểu đồ tiến bộ theo thời gian (SVG)** hiển thị nhiều mốc ngày (`-7d` → hôm nay).
   - Mở **Drill-down minh chứng** để đối chiếu trực tiếp các câu trả lời gốc từ Quiz bài học, Video Marker, Đề kiểm tra, Bài tập tuần 1–2, phiên Diagnostic và phiên Adaptive Practice.
4. Chọn chạy **Đối sánh Shadow Mode** với mô hình `DKT_TOEIC_SYNTH_DEMO` → xác nhận hệ thống gọi PyTorch AI Service (`:8010`) trả về bảng đối sánh song song giữa BKT baseline và DKT dự đoán mà **không ghi đè** chỉ số hiển thị cho học viên.

### Kịch bản 4 — Chấm tự luận & Kiểm chứng Revision / Replay (`thuha.gv@lmsplus.edu.vn`)

1. Tại trang chi tiết lớp `K26-TOEIC550-TOEIC550`, mở mục **Bài tập** → chọn **Bài tập tuần 2: Đọc hiểu & Tóm tắt tình huống kho lạnh (Part 7)**.
2. Mở bài nộp của **Trần Gia Bảo (`HV2602`)** đang ở trạng thái chưa chấm câu tự luận (`SUBMITTED`).
3. Trước khi chấm, kiểm tra bảng Drill-down của Gia Bảo trong tab Năng lực: câu tự luận đang ở trạng thái `EXCLUDED_UNGRADED` và **không bị tính sai (0đ)**.
4. Nhập điểm & nhận xét cho câu tự luận rồi bấm **Lưu điểm** → quay lại tab Năng lực để thấy hệ thống ghi nhận phiên bản chấm mới (`Grading Revision`) và cập nhật chỉ số thành thạo tương ứng.

### Kịch bản 5 — Học viên mới Cold-start & Kiểm tra năng lực đầu vào (`ngochan.hv@lmsplus.edu.vn`)

1. Đăng xuất và đăng nhập thủ công bằng tài khoản **`ngochan.hv@lmsplus.edu.vn`** / **`123456`**.
2. Truy cập `/learn/classes/sc_7ce70a8b1e?tab=mastery`.
3. Xác nhận màn hình hiển thị **Trạng thái Chưa có dữ liệu** thân thiện (không dùng thuật ngữ ML/DKT/BKT, không hiển thị 0% giả lập) cùng lời mời làm **Kiểm tra năng lực đầu vào (Diagnostic Entry Check)**.
4. Bấm **Bắt đầu kiểm tra năng lực đầu vào**, trả lời thử 1–2 câu, bỏ qua 1 câu, nộp toàn bộ bài → xác nhận chuyển ngay từ trạng thái trống sang hồ sơ đánh giá sơ bộ (`PRELIMINARY`) kèm lộ trình gợi ý.

### Kịch bản 6 — Học viên đang học: Gợi ý lộ trình & Luyện tập thích ứng (`minhanh.hs@lmsplus.edu.vn` & `thanhlam.hv@lmsplus.edu.vn`)

1. Đăng xuất, nhấn Quick-Login **Nguyễn Minh Anh** (`minhanh.hs@lmsplus.edu.vn`) và vào `/learn/classes/sc_7ce70a8b1e?tab=mastery`.
2. Kiểm tra đầy đủ 5 khu vực trên màn hình Học viên:
   - Biểu đồ tiến bộ theo thời gian (4 mốc ngày).
   - Các nhóm kiến thức: **Đã vững** (Từ loại, Thì động từ, Hòa hợp chủ – vị), **Cần củng cố** (Nghe chi tiết `LIST.DETAIL`, Suy luận `READ.INFERENCE`), và **Chưa đủ dữ liệu** (`VOCAB.COLLOCATION`).
   - **Bài học được đề xuất** liên kết trực tiếp về *Bài 3*, *Bài 5*, *Bài 6*.
   - Nút **Luyện tập theo chủ điểm** hoặc **Luyện tập theo Part (Part 1–7)** và **Lịch sử phiên gần đây** (đã có sẵn 1 phiên `DIAGNOSTIC` và 1 phiên `PRACTICE`).
3. Tạo một phiên **Luyện tập thích ứng** mới ở `LIST.DETAIL` hoặc `Part 3`:
   - Nộp câu đầu tiên → xác nhận phản hồi đúng/sai + giải thích chi tiết hiện ngay sau khi nộp.
   - Đóng trình duyệt hoặc quay lại tab Năng lực lớp → bấm **Tiếp tục phiên đang làm** để xác nhận trạng thái câu đã làm được khôi phục nguyên vẹn.
   - Hoàn thành phiên để xem **Tổng kết tiến bộ trước/sau phiên (Delta Mastery)**.
4. *(Tùy chọn)* Đăng nhập **`thanhlam.hv@lmsplus.edu.vn`** (`123456`) để xem mục gợi ý nhấn mạnh **"Nên củng cố chủ điểm nền tảng Từ loại trước khi học Cấu trúc câu / Cấu tạo từ"** từ cạnh `PREREQUISITE`.

### Kịch bản 7 — Kiểm chứng An toàn Kho đề thi & Chống lộ đáp án

1. Trong quá trình làm bất kỳ phiên **Kiểm tra đầu vào** hay **Luyện tập thích ứng** nào ở Kịch bản 5–6, mở Chrome DevTools (`F12`) → tab **Network**:
   - Kiểm tra response của `POST /practice-sessions` và `GET /practice-sessions/:sessionId`: xác nhận payload **không chứa** `answer_key`, `is_correct`, `correct_answers`, `li_snapshot` hay `bloom_level`.
2. Đối chiếu danh sách câu hỏi xuất hiện trong mọi phiên luyện tập: xác nhận **không bao giờ xuất hiện** 5 câu có tiền tố `[Đề thi Part ...]` (`EXAM_BANK`), câu `[Nháp giảng viên]` (`DRAFT`), hay câu `[Tự luận ngắn · Chấm tay]` (`SHORT_ANSWER`).
