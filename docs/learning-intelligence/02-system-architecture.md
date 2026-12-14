# 02. Kiến trúc Tổng thể Phân hệ Learning Intelligence

> [!NOTE]
> **Trạng thái tài liệu:** **PHASE 1 – PHASE 5 ĐÃ TRIỂN KHAI & KIỂM CHỨNG** (Data Foundation, Config Resolver 5 cấp, Knowledge Mapping, Universal Interaction Collector, SQL Outbox, Baseline Mastery Engine `BktProvider`/`EvidenceProvider`/`ModelRouter`/`AggregationService`, Python AI Service `ai-service/` + PyTorch DKT + Shadow Evaluation, Dashboard Giảng viên/Học viên Phase 4 và **Recommendation Engine + Kiểm tra đầu vào `DIAGNOSTIC` + Adaptive Practice Phase 5** trên SQLite + PostgreSQL 18). Chỉ còn **Phase 6 (Extensibility Validation / Tài liệu mở rộng đa lĩnh vực)** thuộc lộ trình tiếp theo. Giới hạn đa trung tâm hiện hành là **single deployment/database per center** với `deployment_key` & `tenant_key` phân giải phía server.

---

## 1. Nguyên tắc Cốt lõi: Generic Core + Domain Profiles + Pluggable Model Providers

Toàn bộ phân hệ được thiết kế tách biệt hoàn toàn giữa **lõi nghiệp vụ dùng chung (Generic Core)**, **hồ sơ đánh giá theo lĩnh vực (Domain Profiles)** và **mô hình dự đoán có thể thay thế (Pluggable Model Providers)**:

1. **Không hard-code đặc thù lĩnh vực:** Mọi thông số về kỹ năng, cấp độ kiến thức, Part 1–7, ngưỡng thành thạo hay kiến trúc model LSTM đều nằm trong dữ liệu cấu hình (`mastery_profiles`, `knowledge_components`, `mastery_model_versions`) hoặc manifest của mô hình.
2. **Không can thiệp luồng LMS lõi khi chưa bật hoặc khi AI lỗi:** Môn học chưa bật Learning Intelligence bỏ qua hoàn toàn Config Resolver ở đường nóng nộp bài. Khi `ai-service` gặp sự cố, bài làm và điểm số vẫn được lưu bình thường, sự kiện lưu vào `mastery_processing_jobs`, và Engine tự fallback sang BKT/Evidence nội bộ Node.js.
3. **Phân tách rạch ròi 6 loại chỉ số:**
   - **Tiến độ học tập (`lesson_progress`):** Tỷ lệ hoàn thành bài học / thời lượng xem video — không dùng trực tiếp làm xác suất thành thạo.
   - **Điểm số thực tế (`OBSERVED_SCORE`):** Điểm thu được từ bài tập/kiểm tra/sổ điểm.
   - **Mức độ thành thạo (`MASTERY_PROBABILITY`):** Xác suất tiềm ẩn $P(L_t)$ do BKT hoặc tổng hợp minh chứng có kiểm soát suy luận.
   - **Xác suất trả lời đúng kế tiếp (`PREDICTED_CORRECTNESS`):** Đầu ra $P(\text{correct}_{t+1})$ đặc trưng của DKT; không đồng nhất máy móc với kết luận "đạt hoàn toàn" nếu thiếu quy tắc diễn giải theo phiên bản mô hình.
   - **Khả năng đạt Chuẩn đầu ra (`student_course_outcome_results`):** Thuộc module Chuẩn đầu ra (Migration `030`), độc lập tuyệt đối với DKT/BKT; liên kết `KC <-> CĐR` chỉ mang tính tư vấn bổ trợ.
   - **Khả năng đạt mục tiêu chứng chỉ:** Chỉ báo tổng hợp cấp Profile dựa trên độ bao phủ kiến thức và trọng số mục tiêu (không thay thế thi thử chuẩn hóa).

---

## 2. Kiến trúc 5 Tầng & Tích hợp Hạ tầng Vercel / Docker

```mermaid
flowchart LR
  UI["Frontend React (Course, Bank, Studio, Class, Student, Admin)"] --> NodeAPI["Backend Node.js ESM (/api/v1/teaching/*)"]
  NodeAPI --> PG["PostgreSQL 18 / SQLite Fallback"]
  NodeAPI --> Engine["Intelligence Engine (Node.js ESM)"]
  Engine --> NodeProviders["Node Providers (EVIDENCE + BKT)"]
  Engine --> Outbox["SQL Outbox (mastery_processing_jobs)"]
  Engine -->|"HTTP + Internal Token (Timeout <= 1.5s)"| AISvc["Python AI Service (FastAPI + PyTorch)"]
  AISvc -->|"Offline Training / Eval / EdNet / Synthetic"| Artifacts["Model Registry & Versioned Artifacts"]
```

### Lý do tách `ai-service/` (Python FastAPI + PyTorch) khỏi Node.js Serverless (`vercel.json`)
- LMS+ hiện chạy trên `backend/server_fallback.mjs` (Node.js 24, đóng gói 1 Serverless Function `api/index.mjs` trên Vercel) và **chưa sử dụng Redis/worker nền**.
- Do Vercel Serverless Function của Node.js không thể gộp PyTorch runtime, việc chạy **Evidence-based + BKT thuần bằng Node.js ESM** bảo đảm hệ thống chạy mượt từ ngày đầu trên cả Vercel lẫn SQLite test suite.
- **DKT (`PyTorch` + `FastAPI`)** nằm độc lập trong `ai-service/` (cổng mặc định `8010`, chạy qua Docker hoặc service Python riêng, cấu hình qua `LMSPLUS_AI_SERVICE_URL` và khóa `X-LMS-Internal-Token`). `backend/main.py` legacy được giữ nguyên không đụng tới.

---

## 3. Chi tiết 5 Tầng Thành phần

### 3.1. Configuration Layer
- **Tách riêng Knowledge Taxonomy vs Mastery Profile:**
  - `knowledge_taxonomies` + `knowledge_components` (`stable_key`, có phiên bản theo lĩnh vực, VD `ENG_CORE` v1.0 gồm Grammar, Vocabulary, Listening, Reading và 2 nhóm mở rộng Speaking/Writing).
  - `mastery_profiles` (`SYSTEM` hoặc `CUSTOM`) + `mastery_profile_versions` (`DRAFT`, `RESEARCH`, `PUBLISHED`, `DEPRECATED`, `ARCHIVED`) tham chiếu `taxonomy_id` + `included_kc_stable_keys_json` và định nghĩa `dimensions_schema_json` (VD: TOEIC `exam_part` Part 1–7), 6 JSON policy (`evidence`, `mastery`, `aggregation`, `recommendation`, `display`, `compatible_providers`).
  - Dùng chung một Knowledge Component giữa nhiều Profile **tuyệt đối không** tự động gộp trạng thái dự đoán của học viên giữa các Profile.
- **5-Level Context-Aware Config Resolver & Class Snapshot:** Giải quyết cấu hình hiệu lực theo ngữ cảnh lớp môn học thực tế (`SYSTEM` → `TENANT` → `CURRICULUM` → `COURSE` → `CLASS`, hỗ trợ môn học thuộc nhiều khung chương trình).
  - Lưu bản chụp bất biến **`class_li_config_snapshots`** theo `subject_class_id` (tự động cô lập lớp đang học khi Profile/Khung CT/Môn học sửa sau đó, có API nâng cấp phiên bản có kiểm soát).
  - **Cưỡng chế cấp trên (`emergency_disabled = 1` hoặc `entitlement_status IN ('REVOKED','SUSPENDED')`):** có hiệu lực **ngay lập tức** kể cả đối với lớp đã có `class_li_config_snapshots`.

### 3.2. Data Foundation & Luồng Sự kiện An toàn
```mermaid
sequenceDiagram
  participant S as "Hoc vien nop bai"
  participant G as "Grader (quizEngine / Exam / Assignment)"
  participant DB as "SQL Transaction (Diem + Outbox)"
  participant EP as "Evidence Processor"
  participant MR as "Model Router (DKT / BKT / EVIDENCE)"

  S->>G: "Nop bai lam / tra loi"
  G->>DB: "Cham diem va luu bai (KHONG tin dung/sai tu client)"
  G->>EP: "Kiem tra Config Resolver da bat LI?"
  EP->>DB: "Chuan hoa minh chung (tach QUESTION_GROUP, loc SKIPPED/PENDING) + Idempotency"
  EP->>DB: "Ghi learning_interactions + mastery_processing_jobs"
  EP->>MR: "Cap nhat dong bo BKT/EVIDENCE (hoac goi AI Service neu bat DKT)"
  MR-->>DB: "Luu student_mastery_states (+ rollback an toan sang BKT neu AI Service loi)"
```

- **Quy tắc chống nhiễu minh chứng (Evidence Policy):**
  1. Chỉ `grading_status = 'GRADED'` mới đưa vào mô hình dự đoán; `PENDING_REVIEW` ghi là `UNGRADED` (`is_correct = NULL`) bất chấp quirk của `quizEngine.mjs`.
  2. Trả lời rỗng ghi là `SKIPPED` (`is_correct = NULL`), không mặc định `0` trừ khi Policy cho phép (`treat_exam_omitted_as_incorrect = 1` ở kỳ thi tính giờ).
  3. Câu hỏi chùm (`QUESTION_GROUP`) bắt buộc rã thành $N$ dòng `learning_interactions` tương ứng từng câu con (`bundle_id` = ID câu cha, `child_question_id` = ID câu con), kế thừa `assessment_dimensions` của câu cha nếu câu con chưa ghi đè; không bao giờ ghi thêm dòng tổng câu cha gây trùng.
  4. Lưu vết nguồn thứ tự `sequence_source` (`ITEM_TIMESTAMP`, `SUBMISSION_ORDER`, `EXAM_QUESTION_ORDER`), đánh dấu `is_after_answer_revealed`, `used_hint`, và `grading_revision` khi giảng viên chấm lại hoặc duyệt phúc khảo.

### 3.3. Serverless-Ready SQL Outbox & Intelligence Engine
- **SQL Outbox (`mastery_processing_jobs`) phù hợp Vercel Serverless:** Hỗ trợ khóa thuê có thời hạn (`lease_owner`, `leased_until`), bảo đảm thứ tự tuần tự FIFO theo `sequence_key`, thử lại với exponential backoff (`RETRY_WAIT`), chuyển hàng đợi lỗi (`DEAD_LETTER`) khi vượt `max_attempts`, idempotency key và replay thủ công. Tuyệt đối **không gọi DKT đồng bộ** trong luồng nộp bài.
- *(Phase 2 & 3)* **Provider Interface & Model Router:** `EVIDENCE` & `BKT` chạy thuần Node.js; `DKT` chạy ở `ai-service/` Python với timeout `1500ms` và fallback sang BKT. `RESEARCH_NON_COMMERCIAL` (như EdNet) bị khóa kích hoạt Production.

### 3.4. AI Service Độc lập (`ai-service/`)
- Chỉ giao tiếp với Node.js qua API nội bộ có xác thực token; học viên không bao giờ gọi trực tiếp `ai-service`.
- Chứa 3 pipeline tách rời:
  1. **Offline Preprocessing & Research (`ednet/`, `synthetic/`):** Khảo sát EdNet-KT1/Contents, kiểm tra giấy phép CC BY-NC 4.0, ánh xạ vocabulary theo phiên bản, sinh dữ liệu giả lập kiểm thử.
  2. **Training & Evaluation:** Huấn luyện PyTorch DKT (Embedding + LSTM + Linear + Sigmoid, BCE Loss, Early Stopping), chia tập theo học viên & kiểm soát rò rỉ thời gian/câu chùm, đánh giá `AUC`, `Accuracy`, `Log Loss`, `Brier Score`, `Calibration`, so sánh trực diện với Majority Baseline và BKT.
  3. **Inference Stateless/Micro-batch:** Cung cấp `/internal/v1/state/update`, `/predict/batch`, `/state/replay` từ manifest & checkpoint đã duyệt.

### 3.5. Recommendation & Application Layer
- *(Phase 5 — Đã triển khai trong [recommendationEngine.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/recommendationEngine.mjs) & [AdaptivePracticePage.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/pages/student/AdaptivePracticePage.tsx))* **MVP Rule-based Recommendation & Adaptive Practice:** Kết hợp *kiến thức chưa thành thạo*, *kiến thức thiếu minh chứng*, *kiến thức tiên quyết (`PREREQUISITE`)*, *bài học chưa hoàn thành* và *độ khó `TARGET_ZONE`*; đồng thời bảo đảm câu hỏi có đáp án đã tiết lộ ở lần luyện tập trước mang cờ `prior_answer_revealed = 1` → `EXCLUDED_REVEALED`.
- **Bảo mật đề thi tuyệt đối:** Khi gợi ý câu hỏi luyện tập, bắt buộc chỉ lấy từ `TEACHING_BANK` ở trạng thái `OFFICIAL`, loại trừ câu nằm trong `EXAM_BANK` hoặc đề thi đang mở của lớp (`class_exams`), luôn đi qua `stripQuestionForStudent(..., { revealAnswer: false })` + `hydrateQuestionMedia()`.
- **UI Driven by Config:** Dashboard học viên/giảng viên đọc cấu hình hiển thị (`display_config_json`) từ Profile để tự dựng nhóm kỹ năng, Part hoặc chiều phân loại động — không gắn cứng giao diện TOEIC vào component lõi.
