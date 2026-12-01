# BÁO CÁO KIỂM TOÁN HỆ THỐNG & KẾ HOẠCH TRIỂN KHAI PHASE 1 + EDUDIGITAL UI

**Dự án:** LMSPLUS (`D:\LMS elearning` · `https://github.com/kien7bnt/LMSplus`)  
**Nhánh làm việc:** `feat/phase1-versioning-and-edudigital-ui` (tách từ `main` tại commit `59d85d7` — `refactor: harden LMSPLUS training lifecycle baseline`)  
**Phạm vi tài liệu:** Bước 1 (Kiểm toán toàn diện trước chỉnh sửa) & Bước 2 (Kế hoạch Triển khai Phase 1 + Quy hoạch UI/UX `edudigital-fe`).

---

## 1. Kết quả kiểm thử nền trước chỉnh sửa (Commit `59d85d7`)

Kiểm tra thực tế toàn bộ 11 bộ kiểm thử trong `package.json` và bộ kiểm định giao diện `impeccable_audit.mjs` tại `main@59d85d7`:

| Bộ kiểm thử / Công cụ | Kết quả tại `59d85d7` | Chi tiết thực tế quan sát được |
|---|---|---|
| `node tests/postgres_adapter_test.mjs` | **FAIL (EXIT 1)** | 3 assertions PASS; lỗi tại `tests/postgres_adapter_test.mjs:111:12` (`AssertionError: Missing expected exception`). Nguyên nhân: `.env` nạp sẵn `PGDATABASE`, `PGUSER`, `PGPASSWORD`, test chỉ `delete` `PGHOST`/`DATABASE_URL`/`POSTGRES_URL` nên khi gán `PGHOST = 'db.example'` vẫn kích hoạt nhánh cấu hình explicit host (`backend/db/client.mjs:179-181`). |
| `node tests/security_audit_test_suite.mjs` | **PASS** | `TOTAL: 12 \| PASSED: 12 \| FAILED: 0` |
| `node tests/phase2_architecture_test_suite.mjs` | **PASS** | `TOTAL: 4 \| PASSED: 4 \| FAILED: 0` |
| `node tests/phase4_business_test_suite.mjs` | **PASS** | `TOTAL: 6 \| PASSED: 6 \| FAILED: 0` |
| `node tests/phase5_performance_test_suite.mjs` | **PASS** | `TOTAL: 5 \| PASSED: 5 \| FAILED: 0` |
| `node tests/elearning_full_test_suite.mjs` | **PASS** | `TOTAL: 30 \| PASSED: 30 \| FAILED: 0` |
| `node tests/teaching_test_suite.mjs` | **PASS** | `TOTAL: 48 \| PASSED: 48 \| FAILED: 0` |
| `node tests/lesson_studio_test_suite.mjs` | **PASS** | `TOTAL: 12 \| PASSED: 12 \| FAILED: 0` |
| `node tests/master_lms_test_suite.mjs` | **PASS** | `TOTAL: 11 \| PASSED: 11 \| FAILED: 0` |
| `node tests/training_lifecycle_test_suite.mjs` | **PASS** | `TOTAL: 7 \| PASSED: 7 \| FAILED: 0` |
| `node tests/virtual_classroom_test_suite.mjs` | **PASS** | `TOTAL: 19 \| PASSED: 19 \| FAILED: 0` |
| `npm run audit:ui` | **PASS** | Scanned 59 files \| Total Issues: 0 (P0: 0, P1: 0) |

---

## 2. Kiến trúc thực tế & Sơ đồ quan hệ dữ liệu

### 2.1. Stack runtime thực tế đang phục vụ
- **Runtime API chính:** Node.js 24 ESM (`api/index.mjs` → `backend/server_fallback.mjs`), mount router `/api/v1/teaching/*` (`backend/teaching/routes.mjs`) cùng auth/bootstrap legacy `/api/v1/elearning/*`.
- **Cơ sở dữ liệu kép:** PostgreSQL 18 (`pg`) trong production và SQLite (`node:sqlite` + WAL) trong dev/test qua adapter `backend/db/client.mjs`. Schema PG18 thực tế chuẩn hóa tại `database/migrations/010_postgres18_live_schema.sql` cùng các migration bổ sung `011`–`014`.
- **Thành phần legacy song song (không dùng trong production chính):** `backend/main.py` (`elearning_router.py`) ghi deprecation warning và đọc schema SQLite riêng 11 bảng (`backend/app/db/sql_repository.py`); frontend `frontend/src/api/elearningClient.ts` có 29 hàm `/api/v1/elearning/*` với 0 caller ngoài auth.
- **Frontend:** React + TypeScript + Vite (`frontend/src`), design token 3 theme tại `theme/tokens.css` (`airbnb-light`, `cinema-dark`, `babu-academy`) + stylesheet `frontend/src/index.css` + hệ thống trang đào tạo tại `frontend/src/teaching/`.

### 2.2. Sơ đồ quan hệ dữ liệu cốt lõi & điểm đứt gãy hiện tại

```mermaid
erDiagram
  departments ||--o{ users : "department_id (thieu FK & M:N)"
  departments ||--o{ curricula : "department_id (thieu FK)"
  departments ||--o{ courses : "department_id (thieu FK)"

  curricula ||--o{ curriculum_stages : "curriculum_id (FK)"
  curricula ||--o{ curriculum_service_fees : "curriculum_id (FK)"
  curricula ||--o{ curriculum_subjects : "curriculum_id (FK)"
  curricula ||--o{ curriculum_versions : "curriculum_id (FK)"
  curricula ||--o{ program_cohorts : "curriculum_id (FK)"

  curriculum_versions |o--o{ program_cohorts : "curriculum_version_id (NULLABLE, KHONG EP BUOC)"
  courses ||--o{ curriculum_subjects : "course_id (FK)"
  courses ||--o{ course_topics : "course_id (FK)"
  courses ||--o{ course_versions : "course_id (FK)"
  courses ||--o{ course_assessment_components : "course_id (FK)"
  courses ||--o{ course_prerequisites : "course_id / prerequisite_course_id (FK)"
  courses ||--o{ session_plan_items : "course_id (FK)"

  program_cohorts ||--o{ cohort_enrollments : "cohort_id (FK)"
  program_cohorts |o--o{ subject_classes : "cohort_id (THIEU FK CUNG)"
  course_versions |o--o{ subject_classes : "course_version_id (THIEU FK, BO TRONG O SEED 5A1)"
  subject_classes ||--o{ class_enrollments : "subject_class_id (FK)"
  subject_classes ||--o{ sessions : "subject_class_id (THIEU FK)"
  subject_classes ||--o{ class_assignments : "subject_class_id (FK)"
  subject_classes ||--o{ class_exams : "subject_class_id (FK)"
  sessions ||--o{ attendance_records : "class_session_id"
  sessions ||--o{ teaching_timesheet_items : "session_id"
```

---

## 3. Đối chiếu mức độ hoàn thiện chức năng theo Source thực tế

| Phân hệ | Tình trạng thực tế | Khoảng trống / Bất nhất quan trọng |
|---|---|---|
| **A. Tổ chức đào tạo** | Đã có `departments`, `users`, RBAC cơ bản, JWT + `token_version` + `auth_refresh_tokens`. | Thiếu bảng kiêm nhiệm nhiều khoa/bộ môn (`department_memberships`), lịch sử công tác, chức danh/chức vụ; `GET /users` ở `classes.mjs:320` bị che bởi `usersService.mjs:65`. |
| **B. Quản lý môn học** | Đã có `courses`, `course_topics`, `chapters`, `lessons`, `lesson_blocks`, `lesson_versions`, `course_versions`, `course_assessment_components`, `course_prerequisites`, `session_plan_items`, CLO dạng JSON (`outcomes_json`). | `courses` còn trộn trường tiến độ/policy học viên cũ; `POST /courses/:id/versions` (`contentTreeAndSnapshots.mjs:362`) bỏ qua quy trình phê duyệt; nhiều API sửa profile/đầu điểm/tiên quyết/chia buổi không khóa theo `lifecycle_status`; chưa có bảng `clos` chuẩn hóa. |
| **C. Chương trình đào tạo** | Đã có `curricula`, `curriculum_stages`, `curriculum_subjects`, `curriculum_service_fees`, `curriculum_versions`, `session_plan_items` (theo khung), `curriculum_audit_logs`. | **Lỗi P0 cốt lõi:** `PATCH /curricula/:id`, `POST/PATCH/DELETE /curricula/:id/subjects*`, `PUT /stages`, `PUT /structure`, `PUT /service-fees`, `POST/PUT /session-plans*`, `PUT /blueprint` đều cho sửa hoặc kích hoạt trực tiếp khi đang `PUBLISHED` hoặc `PENDING_APPROVAL`; `curriculum_versions.snapshot_json` thiếu `course_version_id` ghim theo từng môn, đầu điểm, điều kiện tiên quyết, chia buổi, CLO. |
| **D. Khóa học, Lớp & TKB** | Đã có `program_cohorts`, `cohort_enrollments`, `subject_classes`, `class_enrollments` (LINKED), `sessions`, `timetableEngine.mjs` 6 ràng buộc cứng, `teaching_staff_assignments`. | Có 2 luồng mở khóa (`POST /cohorts` vs `POST /training/cohorts/initialize`) & 3 luồng mở lớp; `POST /cohorts` không gán `curriculum_version_id`; `POST /cohorts/:id/generate-classes` đọc `curriculum_subjects` sống + bản `course_versions` mới nhất; `initialize` tự tạo `'PUBLISHED'` `course_versions` âm thầm khi môn chưa ban hành; `GET` đồng bộ roster làm biến đổi DB. |
| **E. E-learning** | Đã có trình học + video chống tua (Interval Union, chặn tốc độ `> 2.0x`), PDF, bài tập trực tiếp `ONLINE_DIRECT`, thi trực tuyến, diễn đàn, lớp học trực tuyến (Zoom/Meet/Teams). | `quizEngine.mjs:398-407` chấm đúng `SHORT_ANSWER` trong Lesson Studio video markers & quiz block; nộp bài `FILE` thiếu kiểm tra file đính kèm; nâng cấp phiên bản lớp (`cv:`) reset tiến độ toàn bộ bài học không đổi. |
| **F. Đánh giá & Khảo thí** | Đã có `question_bank_items`, `assignment_bank_items`, `learning_resources`, `class_exams`, `class_assignments`, rubric, phúc khảo, sổ điểm. | Chưa có bảng `exam_matrices` / `exam_blueprints` (dù `source_type` cho phép `'EXAM_MATRIX'`); `POST /learn/exams/:id/start` chưa thực thi `courses.exam_conditions_json`; sổ điểm chưa tự áp dụng trọng số `course_assessment_components`; ngân hàng khóa cứng vào nút lá (`LEAF_LESSON_REQUIRED`) trong khi `courses.mjs`/`studio.mjs` cho phép tạo ngoài nút lá. |
| **G. Giờ giảng & Tài chính** | Đã có `instructor_quotas`, `teaching_timesheets`, `teaching_timesheet_items`, quy trình chốt công 4 bước & khóa sổ. | `PATCH /teaching-hours/sessions/:id/record` (`teachingHours.mjs:117`) hở kiểm tra phạm vi khi dept rỗng; `GET /teaching-hours/analytics` tự cập nhật DB (`syncAutoOpenedSessions`); còn hardcode `45` phút ở `trainingPrep.mjs:1114` và `teachingHours.mjs:252,752`. |

---

## 4. Danh sách lỗi ưu tiên (P0 / P1 / P2) đã xác minh từ Source

### Mức độ P0 — Lỗi nghiêm trọng phá vỡ dữ liệu, vòng đời hoặc kiểm soát quyền
1. **[P0-LIFE-01] Bỏ qua vòng đời Khung chương trình & Sửa trực tiếp bản đã ban hành / đang chờ duyệt**
   - `backend/teaching/curriculaAndCohorts.mjs:326-345` (`PATCH /curricula/:id`): cho phép truyền `status: 'ACTIVE'` không qua quy trình duyệt, cho phép sửa tên/mô tả/phiên bản khi đang `PUBLISHED` hoặc `PENDING_APPROVAL`.
   - `backend/teaching/curriculaAndCohorts.mjs:359-431` (`POST/PATCH/DELETE /curricula/:id/subjects*`): thêm/sửa/gỡ môn học trực tiếp ngay cả khi Khung `PUBLISHED` hoặc `PENDING_APPROVAL`.
   - `backend/teaching/trainingPrep.mjs:988-1219`: `PUT /curricula/:id/stages`, `PUT /structure`, `PUT /service-fees`, `POST/PUT /session-plans/:courseId` không có bất kỳ guard `lifecycle_status` nào; `PUT /blueprint` cho phép truyền `fork_new_version: false` để ghi đè `PUBLISHED` và không chặn `PENDING_APPROVAL`.
   - `backend/teaching/trainingPrep.mjs:1222-1302`: `APPROVE_PUBLISH` không bắt buộc trạng thái `PENDING_APPROVAL`; `START_NEW_VERSION` đổi `lifecycle_status = 'DRAFT'` nhưng giữ nguyên `status = 'ACTIVE'`, khiến các truy vấn kiểm tra `status = 'ACTIVE'` hiểu nhầm bản nháp đang biên soạn là đã phát hành.
   - `frontend/src/teaching/pages/CurriculumPages.tsx:294-304,375,508-550` & `CurriculumBlueprintPanels.tsx:896`: cho phép chọn trực tiếp `status = ACTIVE`, không khóa nút sửa khi `PUBLISHED`/`PENDING_APPROVAL`, và hiển thị nút `Ban hành chính thức` ngay từ `DRAFT`.
2. **[P0-SNAP-01] `curriculum_versions.snapshot_json` không đầy đủ & Lớp khóa học / Lớp môn không ghim snapshot bất biến**
   - `backend/teaching/trainingPrep.mjs:1266-1287`: Snapshot khung chương trình chỉ lưu danh sách môn tối giản (`course_id`, `course_code`, `planned_periods`...), thiếu thông tin chương trình (`code`, `title`, `description`, `effective_date`), thiếu `course_version_id` / `course_version_number` / `course_version_label` đã chốt cho từng môn, thiếu `prerequisite_course_ids`, `assessment_components`, `session_plans`, `outcomes`, `minutes_per_period`, `stages`, `service_fees`.
   - `backend/teaching/curriculaAndCohorts.mjs:483-529` (`POST /cohorts`): tạo `program_cohorts` với **`curriculum_version_id = NULL`** và `tuition_fee_snapshot = 0`.
   - `backend/teaching/curriculaAndCohorts.mjs:577-583` (`GET /cohorts/:id`) & `967-1040` (`POST /cohorts/:id/generate-classes`): đọc trực tiếp từ bảng động `curriculum_subjects` và lấy `course_versions` mới nhất theo `ORDER BY version_number DESC` thay vì đọc từ `curriculum_versions.snapshot_json` đã ghim trên cohort.
   - `backend/teaching/trainingPrep.mjs:1383-1479` (`POST /training/cohorts/initialize`): dùng luồng riêng biệt, gọi `computeCurriculumStructureAndTotals` tính lại trên bảng động, lấy `latestCourseVer` mới nhất hoặc **tự ý INSERT bản `course_versions` trạng thái `'PUBLISHED'` (`lines 1466-1474`)** nếu môn học chưa từng ban hành phiên bản.
   - `backend/teaching/masterSchema.mjs:1091-1118` & `trainingLifecycleSchema.mjs:514`: dữ liệu mẫu `coh_k5_5a1` có `curriculum_version_id = NULL`, và chưa có cơ chế audit/backfill an toàn phân biệt lớp cũ với lớp mới.
3. **[P0-COURSE-01] Bỏ qua vòng đời phê duyệt Môn học & Tự cấp `'PUBLISHED'` không qua duyệt**
   - `backend/teaching/contentTreeAndSnapshots.mjs:362-393` (`POST /courses/:id/versions`): cho giảng viên tạo thẳng `course_versions` (`status = 'PUBLISHED'`) không qua `SUBMIT_REVIEW -> APPROVE_PUBLISH`.
   - `backend/teaching/trainingPrep.mjs:428-479,553-773` & `courses.mjs`: `PUT /prerequisites`, `PUT /assessment-components`, `PUT /session-plan`, `PATCH /resources/:id/usage`, `PATCH /banks/assignments/:id/meta`, `PATCH /courses/:id` không khóa khi môn học đang `PENDING_APPROVAL` hoặc `PUBLISHED`.
4. **[P0-RBAC-01] Lỗ hổng phạm vi đơn vị ở Thời khóa biểu & Giờ giảng**
   - `backend/teaching/timetableEngine.mjs:33-44,626,674,748`: `POST /timetable/slot-hints`, `POST /sessions/:id/move`, `POST /generate-recurrence` gọi `requireSchedulerAccess(user)` không truyền `cls.department_id`.
   - `backend/teaching/teachingHours.mjs:117`: `PATCH /teaching-hours/sessions/:id/record` bỏ qua kiểm tra khi `department_id` rỗng thay vì dùng `assertDepartmentScope`.
5. **[P0-EXAM-01] Chấm nhầm điểm tối đa cho câu Tự luận trong Lesson Studio & Thiếu khóa điều kiện dự thi**
   - `backend/teaching/quizEngine.mjs:398-407` vs `studio.mjs:2223,2260,2335`: `gradeQuestionResponse` trả `is_correct: true, earned_points: maxPoints` cho `SHORT_ANSWER`, được lưu thẳng thành điểm thật trong Video Quiz Marker & Quiz Block.
   - `backend/teaching/assessmentsAndAssignments.mjs:1179`: `POST /learn/exams/:examId/start` chưa kiểm tra `courses.exam_conditions_json` và `course_prerequisites`.

### Mức độ P1 — Lỗi logic nghiệp vụ, giao dịch DB & đồng bộ UI-Backend
1. **[P1-TX-01] Thao tác nhiều bước thiếu transaction `tx(...)` và `GET` tự ghi DB:** `trainingPrep.mjs:1066,1101,1232-1257`; `curriculaAndCohorts.mjs:134-149,355,549`; `classes.mjs:450,560`; `teachingHours.mjs:273`; `assessmentsAndAssignments.mjs:1219-1238,1826-1895`; `timetableEngine.mjs:711-738,1338-1383`.
2. **[P1-API-01] Bất nhất hợp đồng API Frontend ↔ Backend:**
   - `CohortPages.tsx:76,829-834` dùng status `'PLANNING'` không tồn tại ở backend (`422` khi lưu).
   - `CohortPages.tsx:716,754` gửi `{ reason }` khi rút/chuyển lớp, backend `curriculaAndCohorts.mjs:900,923` đọc `note`.
   - `CourseDetailPage.tsx:376` gọi `PATCH /chapters/:id` kèm `topic_id`, backend `courses.mjs:563-576` bỏ qua `topic_id`.
   - `CourseDetailPage.tsx:1070` điều hướng `?new=1&course=...`, `ClassListPage.tsx:227` đọc `course_id`.
3. **[P1-PERIOD-01] Hardcode 45 phút/tiết ở một số luồng:** `trainingPrep.mjs:1114`, `teachingHours.mjs:252,752`, `CurriculumBlueprintPanels.tsx:820`.
4. **[P1-AUDIT-01] Drift giữa migration `010` và `011`–`014` + glob migration bug:** `server_fallback.mjs:147-154` bỏ sót `020`–`090` và chưa đối chiếu bảng `schema_migrations` trước khi chạy `*_up.sql`.
5. **[P1-EXAM-02] Lỗ hổng chấm điểm & phúc khảo:** `assessmentsAndAssignments.mjs:1064-1077,1706-1724,2281-2364` (tạo/chấm lại phúc khảo đã đóng, submit `FILE` không kiểm tra tệp, `upgrade-version` làm reset tiến độ học tập toàn môn).

### Mức độ P2 — Cải thiện cấu trúc, UX và chuẩn UI `edudigital-fe`
1. **[P2-UI-01] Bất nhất bảng màu & độ tương phản WCAG AA (`theme/tokens.css`, `index.css`):**
   - `cinema-dark` `--text-muted: #71717A` trên nền `#1A1A1E`/`#222228` chỉ đạt ~3.1–3.5:1 (< 4.5:1 AA).
   - `.t-badge--warning` (#E07912 trên #FFF4EF ~2.9:1), `.t-btn--primary` (#FFFFFF trên #FF385C ~3.7:1 cho chữ 14px), `.bento-live-pill` (~2.9:1).
   - `.bento-card` có `box-shadow` ở trạng thái nghỉ và hover shadow trên card tĩnh; `.bento-card--dark` đặt khối nền tối `#1A1A1E` giữa Light Mode; `.t-modal` chưa có liquid-glass / backdrop blur tinh gọn và radius `16px`.
2. **[P2-UI-02] Nhầm lẫn khái niệm Badge Trạng thái vs Mã đối tượng / Tag & Class CSS rỗng:**
   - Lạm dụng `.t-badge` bo tròn cho mã phiên bản (`CohortPages.tsx:522`), tag phân loại (`BanksPage.tsx:545,550`), số lượng (`TeachingDashboard.tsx:151`) thay vì `.edu-code` cho mã định danh và chỉ giữ pill cho trạng thái nghiệp vụ.
   - Các class không có định nghĩa CSS (`t-muted`, `t-small`, `t-select`, `t-title-inline`, `m-semantic-notice[data-tone="warning"]` dùng selector `.m-semantic-notice--warning` thay vì `[data-tone]`).
3. **[P2-UI-03] Chưa chuẩn hóa pattern `edudigital-fe`:** `EmptyState` thiếu icon minh họa, trang chi tiết/tạo dài thiếu `.edu-sticky-aside`, dashboard KPI chưa đồng bộ ô symbol nền màu ngữ nghĩa nhẹ (`bg-light-*`) + nhãn gọn, form còn nhiều `.t-field__hint` dài thay cho tooltip.

---

## 5. Kế hoạch Triển khai (Bước 2 — Ưu tiên Phase 1 + Quy hoạch UI `edudigital-fe`)

### 5.1. Migration bổ sung `015_curriculum_snapshot_and_version_pinning` (Tương thích ngược)
Tạo `database/migrations/015_curriculum_snapshot_and_version_pinning_up.sql` & `_down.sql` + cập nhật `ensureTrainingLifecycleSchema()` trong `backend/teaching/trainingLifecycleSchema.mjs` (tuyệt đối **không sửa** assertion bảng/index của `010_postgres18_live_schema.sql`):
- Bổ sung trên `curricula`:
  - `published_version_id TEXT NULL` (lưu bản `curriculum_versions` đang phát hành gần nhất).
  - `draft_source_version_id TEXT NULL` (lưu bản gốc được tách ra khi tạo draft mới).
- Bổ sung trên `curriculum_versions`:
  - `status TEXT NOT NULL DEFAULT 'PUBLISHED'` (`PUBLISHED | DEPRECATED | SUPERSEDED`).
- Bổ sung trên `program_cohorts`:
  - `curriculum_version_number INTEGER NULL`
  - `curriculum_version_label TEXT NULL`
  - `version_pin_status TEXT NOT NULL DEFAULT 'PINNED'` (`PINNED | BACKFILLED | LEGACY_NEEDS_REVIEW`).
- Bổ sung trên `subject_classes`:
  - `curriculum_version_id TEXT NULL`
  - `version_pin_status TEXT NOT NULL DEFAULT 'PINNED'` (`PINNED | BACKFILLED | LEGACY_LIVE_STUDIO | LEGACY_NEEDS_REVIEW`).
- Đảm bảo backfill an toàn, có log `cohort_audit_logs` / `curriculum_audit_logs` nếu có bằng chứng rõ ràng (`coh_k5_5a1` có duy nhất bản phát hành `cver_k5_v1` trước thời điểm tạo / cấu hình `curr_tieuhoc_k5`, giữ `sc_toan5_5a1` ở trạng thái `LEGACY_LIVE_STUDIO` để không phá vỡ bài test thừa kế live Studio, và đánh dấu `LEGACY_NEEDS_REVIEW` cho các bản ghi không đủ bằng chứng).

### 5.2. Chuẩn hóa Phase 1 Backend (`curriculaAndCohorts.mjs`, `trainingPrep.mjs`, `contentTreeAndSnapshots.mjs`, `courses.mjs`, `classes.mjs`)
1. **Shared Curriculum Domain Helpers:**
   - `getEffectiveCurriculumLifecycle(curr)`
   - `assertCurriculumEditable(curr, actionLabel)`: chỉ cho sửa khi `lifecycle_status === 'DRAFT'`; chặn `PENDING_APPROVAL` (`409 CURRICULUM_PENDING_APPROVAL`), `PUBLISHED` (`409 CURRICULUM_PUBLISHED_READONLY`), `DEPRECATED` (`409 CURRICULUM_DEPRECATED`).
   - `createCurriculumDraftFromPublished(db, curr, actor, opts)` (dùng chung trong `START_NEW_VERSION` và atomic inside `tx`): đặt `lifecycle_status = 'DRAFT'`, `status = 'DRAFT'`, nâng số phiên bản nháp (VD: `v2026.2`), giữ nguyên các row `curriculum_versions` đã ban hành ở trạng thái bất biến.
   - `buildCurriculumSnapshotPayload(db, curr, options)`: đóng gói **snapshot đầy đủ bất biến** gồm: thông tin khung (`id`, `code`, `title`, `description`, `effective_date`, `department_id`, `program_type`, `delivery_mode`, `standard_duration_*`, `target_audience`, `entry_requirements`, `graduation_criteria`), `stages`, `service_fees`, `totals`, và từng `subject` kèm **exact `course_version_id`, `course_version_number`, `course_version_label`**, `stage_id`, `semester_order`, `sort_order`, `planned_periods`, `planned_hours`, `minutes_per_period`, `is_mandatory`, `prerequisite_course_ids`, `outcomes`, `assessment_components`, `session_plans`, `exam_conditions`.
   - `publishCurriculumVersion(db, curr, actor, body)`: bắt buộc `lifecycle_status === 'PENDING_APPROVAL'` (`SUBMIT_REVIEW` bắt buộc từ `DRAFT`); kiểm tra ít nhất 1 môn học; kiểm tra mỗi môn học trong khung **phải có phiên bản môn học đã ban hành (`course_versions` hợp lệ)** — trả lỗi rõ ràng `422 SUBJECT_VERSION_NOT_PUBLISHED` nếu thiếu (không tự ý phát hành hộ); tạo `curriculum_versions` bất biến, cập nhật `curricula.lifecycle_status = 'PUBLISHED'`, `status = 'ACTIVE'`, `published_version_id`.
2. **Bảo vệ toàn bộ endpoint sửa Khung chương trình & Môn học:**
   - Áp `assertCurriculumEditable` vào: `PATCH /curricula/:id` (đồng thời chặn tự ý đổi `status` thành `'ACTIVE'`/`'ARCHIVED'` ngoài lifecycle), `POST/PATCH/DELETE /curricula/:id/subjects*`, `PUT /curricula/:id/stages`, `PUT /curricula/:id/structure` (cũng sửa công thức giờ dùng đúng `course.minutes_per_period` thay vì `45`), `PUT /curricula/:id/service-fees`, `PUT /curricula/:id/blueprint`, `POST/PUT /curricula/:id/session-plans/:courseId`.
   - Sửa `computeCurriculumStructureAndTotals` thành chế độ `persist: false` khi gọi ở endpoint `GET` hoặc khi không trong `tx`.
   - Khóa `POST /courses/:id/versions` nếu course chưa qua quy trình duyệt hoặc yêu cầu quyền `requireApprovePermission` khi ban hành snapshot khóa học (`PUBLISHED`), giữ `course_versions` bất biến và chặn sửa trực tiếp các bảng thành phần của `courses` khi đang `PENDING_APPROVAL` (trừ bản `DRAFT`).
3. **Dịch vụ thống nhất khởi tạo Lớp khóa học & Lớp môn học (`initializeOrGenerateCohortClasses`):**
   - Dùng chung cho cả 3 điểm vào: `POST /cohorts`, `POST /cohorts/:id/generate-classes`, và `POST /training/cohorts/initialize`.
   - Bắt buộc Khung chương trình đang `'PUBLISHED'` khi mở khóa học mới (hoặc khóa học hiện có đang ghim một `curriculum_version_id` đã ban hành hợp lệ khi sinh lớp môn tiếp từ cohort đã mở).
   - Chọn đúng `curriculum_version_id` (mặc định là bản `PUBLISHED` hiện tại hoặc phiên bản do người dùng chỉ định đã `PUBLISHED`) → đọc **duy nhất** từ `curriculum_versions.snapshot_json` (tuyệt đối không đọc từ `curriculum_subjects` động sau đó).
   - Khi sinh `subject_classes`: dùng đúng `course_version_id` / `course_version_number` đã ghim trong `curriculum_versions.snapshot_json` (hoặc reject `422` nếu chưa có phiên bản môn đã ban hành — **xóa hoàn toàn đoạn tự INSERT `'PUBLISHED'` `course_versions` ở `trainingPrep.mjs:1466-1474`**), copy `assessment_components_json`, `planned_periods`, `session_plan`, `assignments`, và chạy trọn vẹn trong `tx(...)` (lỗi giữa chừng tự rollback sạch sẽ).
   - `GET /cohorts/:id` hiển thị `pinned_curriculum_version` và `curriculum_subjects` lấy từ snapshot đã ghim của cohort (không lấy dữ liệu sửa nháp mới trên khung), đồng thời bỏ tự mutate DB trong `GET`.
4. **Xử lý Lớp học cũ & Kiểm tra dữ liệu (`GET /curricula/legacy-audit` & `POST /curricula/legacy-backfill`):**
   - Báo cáo chi tiết cohort thiếu `curriculum_version_id` và `subject_classes` thiếu `course_version_id` / `curriculum_version_id`, phân loại `PINNED`, `BACKFILLED`, `LEGACY_LIVE_STUDIO`, `LEGACY_NEEDS_REVIEW`.
   - Cho phép backfill tự động chỉ khi có bằng chứng xác định duy nhất an toàn (kèm log kiểm toán), không bao giờ gán bừa phiên bản mới nhất.

### 5.3. Áp dụng chuẩn giao diện `edudigital-fe` (Sau khi khóa chặt Phase 1 Logic)
1. **Tokens & Styles (`theme/tokens.css`, `frontend/src/index.css`):**
   - Tinh chỉnh màu nền canvas `--bg-shell-canvas: #F7F7F8`, text/border tương phản chuẩn WCAG AA across `airbnb-light`, `cinema-dark` (`--text-muted` >= 5:1), `babu-academy`.
   - Loại bỏ bóng nghỉ ở `.bento-card` (1px hairline border), giữ bóng nổi duy nhất cho `.edu-card-hover` & overlay/dropdown/modal (`border-radius: 16px`, backdrop-blur liquid glass sáng/tối), thay `.bento-card--dark` bằng surface nhẹ trung tính hài hòa.
   - Bổ sung `.edu-code` (hiển thị mã khóa/mã lớp/mã môn monospace gọn, không nhầm với status pill), `.edu-symbol` (ô icon KPI/nguồn có màu ngữ nghĩa dịu `bg-light-*`), `.edu-sticky-aside` (panel tóm tắt dính phải), `.edu-option` (hàng checkbox/radio có nền chọn), `[data-tone="warning"|"info"|"danger"|"success"]` cho `.m-semantic-notice`, cùng định nghĩa đầy đủ cho `.t-muted`, `.t-small`, `.t-select`, `.t-title-inline`.
   - Khắc phục cảnh báo warning badge dùng chữ mực đậm `--text-primary` + icon cảnh báo thay vì chữ cam mờ độ tương phản thấp.
2. **Components & Pages (`frontend/src/teaching/ui.tsx`, `TeachingDashboard.tsx`, `CurriculumPages.tsx`, `CurriculumBlueprintPanels.tsx`, `CohortPages.tsx`, `CourseDetailPage.tsx`, `ClassDetailPage.tsx`, `BanksPage.tsx`):**
   - `EmptyState` hỗ trợ icon lớn dịu mắt + 1 tiêu đề/1 câu mô tả + 1 nút CTA chính.
   - `StatCard` hỗ trợ `icon` & `tone` kiểu `edu-symbol` (ô icon nền màu ngữ nghĩa nhẹ + số đậm `tabular-nums` + nhãn gọn 1 dòng).
   - Đồng bộ toàn bộ khóa giao diện UI cho Khung chương trình: ẩn/vô hiệu hóa sửa khi `PENDING_APPROVAL`/`PUBLISHED` với banner thông báo rõ ràng + nút **"+ Tạo phiên bản nháp mới"**, gỡ bỏ `<select status>` tự do trong `EditCurriculumModal`, chỉ cho phép mở Khóa học từ Khung `PUBLISHED` (kèm chọn/hiển thị phiên bản đóng gói), sửa contract mismatch (`PLANNING`, `reason` vs `note`), và giữ `npm run audit:ui` = **0 lỗi**.


---

## 6. Kết quả Thực thi Phase 1 & Tinh chỉnh Giao diện `edudigital-fe`

### 6.1. Các thay đổi đã triển khai & xác minh trên nhánh `feat/phase1-versioning-and-edudigital-ui`
- **Commit `91d5fb7`** (`feat(phase1): harden curriculum lifecycle, immutable snapshot and unified cohort init`):
  - Migration `015_curriculum_snapshot_and_version_pinning_up.sql` & `_down.sql` + đồng bộ schema SQLite (`trainingLifecycleSchema.mjs`, `masterSchema.mjs`), giữ nguyên 80 bảng / 43 index của migration `010`.
  - Domain service tập trung `backend/teaching/curriculumLifecycleService.mjs`: khóa vòng đời `DRAFT -> PENDING_APPROVAL -> PUBLISHED -> DEPRECATED` (`assertCurriculumEditable`), đóng gói `curriculum_versions.snapshot_json` bất biến kèm `course_version_id` / `course_version_number` / `course_version_label` / học liệu / đầu điểm / điều kiện tiên quyết / chia buổi / tiêu chí tốt nghiệp, hàm khởi tạo thống nhất `initializeOrGenerateCohortClasses` dùng chung cho 3 luồng tạo khóa/lớp trong `tx(...)` (xóa hoàn toàn việc tự INSERT `'PUBLISHED'` `course_versions`), và `GET /curricula/legacy-audit` + `POST /curricula/legacy-backfill`.
  - Sửa bug `tests/postgres_adapter_test.mjs:99-115`, sửa regex migration `backend/server_fallback.mjs:147-155`, chuẩn hóa khóa UI vòng đời ở `CurriculumPages.tsx` / `CurriculumBlueprintPanels.tsx`, đồng bộ contract ở `CohortPages.tsx`.
  - Bổ sung bộ test chuyên biệt `tests/phase1_version_snapshot_test_suite.mjs` (`6/6 PASS`).
- **Tinh chỉnh UI `edudigital-fe` & sửa ổn định React (`tokens.css`, `index.css`, `ui.tsx`, pages):**
  - Chuẩn hóa tương phản WCAG AA trên cả 3 theme (`airbnb-light`, `cinema-dark`, `babu-academy`), bỏ bóng nghỉ trên `.t-card`/`.t-stat`/`.bento-card`, áp dụng liquid-glass cho `.t-modal`, sửa `--app-header-h: 64px` & `.m-notif-popover` shadow, đổi `.t-badge--warning` sang chữ mực đậm `--text-primary` trên nền hổ phách dịu, tách `.edu-code` (mã định danh/tags) khỏi `.t-badge` (trạng thái), bổ sung `.edu-symbol`, `.edu-sticky-aside`, `.edu-option`, `[data-tone]` cho `.m-semantic-notice`, icon minh họa mặc định ở `EmptyState`, và gỡ bỏ `.bento-card--dark` ở `StudentPages.tsx`.
  - Sửa lỗi thứ tự React Hooks (`useState` sau early `return`) ở `CurriculumDetailPage` (`frontend/src/teaching/pages/CurriculumPages.tsx`) và căn gọn khoảng cách top-bar di động ở `<= 768px` (`frontend/src/index.css`).

### 6.2. Kết quả kiểm định cuối sau tất cả chỉnh sửa
- **`npm --prefix frontend run build`** (`tsc && vite build`): **PASS** (`✓ built in 4.24s`, 0 lỗi).
- **`npm run audit:ui`**: **PASS** (`Scanned 59 file(s) | Total Issues: 0 (P0 Critical: 0, P1 High: 0)`).
- **`npm test`** (**12/12 bộ test, 165/165 cases PASS, 0 FAILED**):
  - `postgres_adapter_test.mjs`: 5/5 PASS
  - `security_audit_test_suite.mjs`: 12/12 PASS
  - `phase1_version_snapshot_test_suite.mjs`: 6/6 PASS
  - `phase2_architecture_test_suite.mjs`: 4/4 PASS
  - `phase4_business_test_suite.mjs`: 6/6 PASS
  - `phase5_performance_test_suite.mjs`: 5/5 PASS
  - `elearning_full_test_suite.mjs`: 30/30 PASS
  - `teaching_test_suite.mjs`: 48/48 PASS
  - `lesson_studio_test_suite.mjs`: 12/12 PASS
  - `master_lms_test_suite.mjs`: 11/11 PASS
  - `training_lifecycle_test_suite.mjs`: 7/7 PASS
  - `virtual_classroom_test_suite.mjs`: 19/19 PASS
- **Kiểm tra trình duyệt thực tế (`http://127.0.0.1:5173`):**
  - Desktop Light (`1440x900`), Desktop Cinema Dark (`data-theme="cinema-dark"`), Student Dashboard (`/learn`) và Mobile Responsive (`390x844`): 0 console errors, 0 horizontal overflow, avatar mobile không bị cắt mép.
  - Xác nhận trực tiếp vòng đời `CT-TIEUHOC-K5` trên UI (`DRAFT -> PENDING_APPROVAL -> PUBLISHED`): khóa toàn bộ nút/input sửa khi `PENDING_APPROVAL` và `PUBLISHED`, hiển thị banner bất biến, hiển thị `+ Mở phiên bản nháp mới`, và chọn được khung đã ban hành trong modal Tạo lớp khóa học (`liquid glass`).

---

## 7. Kết quả Thực thi Phase 2 – Hoàn thiện Mô hình Học thuật và Tổ chức (`feat/phase2-academic-org-plo-clo`)

### 7.1. Hạ tầng Migration & Mô hình Dữ liệu Phase 2
- **Migration `016_phase2_org_academic_plo_clo_up.sql` & `_down.sql` + đồng bộ SQLite (`backend/teaching/trainingLifecycleSchema.mjs`, `backend/teaching/masterSchema.mjs`):**
  - Bảo toàn nguyên vẹn 80 bảng & 43 index của migration `010`; bổ sung additive columns `courses.published_version_id`, `courses.draft_source_version_id` và 6 bảng chuẩn hóa:
    1. `department_memberships`: liên kết N:N nhân sự – khoa/bộ môn (`PRIMARY` / `CONCURRENT`, `position_title`, `effective_from`/`effective_to`, partial unique tối đa 1 `PRIMARY` mỗi user).
    2. `course_department_relations`: quan hệ đơn vị với môn học (`OWNER` / `CO_TEACHING` / `CONSUMER`, partial unique tối đa 1 `OWNER` active mỗi môn học).
    3. `course_ownership_transfers`: quy trình & audit chuyển giao quyền chủ quản (`PENDING` -> `COMPLETED` / `REJECTED`).
    4. `course_clos`: chuẩn đầu ra môn học chuẩn hóa gắn `course_version_id` (nháp `NULL`, bất biến khi ban hành).
    5. `curriculum_plos`: chuẩn đầu ra chương trình đào tạo gắn `curriculum_version_id` (nháp `NULL`, bất biến khi ban hành).
    6. `plo_clo_mappings`: ma trận N:N theo cặp `(plo_id, clo_id, course_version_id)` với mức đóng góp `I` / `R` / `M`, `contribution_weight`, `evidence`, `assessment_method`.
  - Đồng bộ backfill idempotent cho dữ liệu nền và seed chuẩn hóa CLO/PLO/Ma trận PLO–CLO mẫu cho `curr_tieuhoc_k5`, `crs_toan5`, `crs_tv5`.

### 7.2. Tổ chức Khoa → Bộ môn, Đa đơn vị & Chủ quản Môn học (`§4.10`)
- **`backend/organization/departments.mjs`, `backend/users/usersService.mjs`, `backend/server_fallback.mjs`, `backend/teaching/scope.mjs`, `backend/teaching/classes.mjs`:**
  - Áp dụng `validateDepartmentHierarchy` (`ORGANIZATION -> FACULTY -> DEPARTMENT/CENTER`), chặn `DEPARTMENT` trực thuộc `DEPARTMENT`, chặn `DEPARTMENT` không có cấp trên và chặn chu trình (`422 INVALID_ORG_HIERARCHY`, `422 DEPARTMENT_CYCLE`).
  - Nạp danh sách `department_ids` & `memberships` theo hiệu lực thời gian vào `enrichUserMemberships` (`resolveUser`, `issueSessionTokensForUser`, `/teaching/me`), cập nhật `sameDept`, `assertDepartmentScope`, `canViewCourse`, `canEditCourseDraft`, `courseScopeSql`, `classScopeSql`.
  - Tách bạch `position_title` tại đơn vị khỏi quyền `RBAC` (`roles_json`); chỉ giữ 1 `OWNER` active và bổ sung API phân quyền phối hợp `CO_TEACHING` / `CONSUMER`, đề xuất & phê duyệt chuyển giao chủ quản có audit log.

### 7.3. Phiên bản Môn học, Cây nội dung 3 cấp & Chuẩn đầu ra / Ma trận PLO–CLO (`§4.7`, `§4.8`, `§4.9`)
- **`backend/teaching/curriculumLifecycleService.mjs`, `backend/teaching/courses.mjs`, `backend/teaching/contentTreeAndSnapshots.mjs`, `backend/teaching/trainingPrep.mjs`, `backend/teaching/outcomesService.mjs`, `backend/teaching/routes.mjs`:**
  - Môn học mới khởi tạo ở `DRAFT`; `assertCourseEditable` khóa sửa thông số, CLO, môn tiên quyết, đầu điểm, chia buổi khi đang `PENDING_APPROVAL`, `PUBLISHED`, `DEPRECATED`; `APPROVE_PUBLISH` đóng băng `course_versions.snapshot_json` (`schema_version: '2.1'`) và bản sao `course_clos`; `clone-to-draft` khôi phục hồ sơ, CLO, đầu điểm, session plan & lesson blocks.
  - Khóa cứng cây nội dung 3 cấp (`Topic -> Chapter -> Lesson`, trả `422 TREE_DEPTH_LIMIT_EXCEEDED` khi truyền `parent_*_id` lồng cấp 4) và hỗ trợ `PATCH /chapters/:id` di chuyển `topic_id` đồng bộ sang ngân hàng câu hỏi.
  - Bổ sung REST API cho CLO, PLO, Ma trận PLO–CLO theo từng `version_id` và Báo cáo độ phủ / khoảng trống (`uncovered_plos`, `plos_without_mastered`, `unlinked_clos`); đóng băng snapshot bất biến `curriculum_plos` + `plo_clo_mappings` khi Khung chương trình `APPROVE_PUBLISH`.

### 7.4. Giao diện Frontend Phase 2 (`frontend/src/teaching/`)
- Tạo mới `CourseOwnershipPanel.tsx` (hiển thị đơn vị chủ quản, modal phân quyền Khoa/BM `CO_TEACHING`/`CONSUMER`, đề xuất & duyệt chuyển giao) và `CurriculumPloMatrixPanel.tsx` (CRUD PLO, bộ chọn phiên bản, ma trận I/R/M và báo cáo độ phủ/khoảng trống).
- Nâng cấp `DepartmentsPage.tsx` (lọc đơn vị cấp trên theo `org_type`, hiển thị đơn vị con, danh sách môn theo vai trò đơn vị, bảng nhân sự cơ hữu/kiêm nhiệm & modal gán/thu hồi), `CourseDetailPage.tsx` (badge trạng thái + khóa sửa theo vòng đời + `CourseOwnershipPanel`), `CourseTrainingPanels.tsx` (trình soạn thảo CLO kèm Bloom/đánh giá/minh chứng & khóa `DRAFT`), và `CurriculumPages.tsx` (tab `Chuẩn đầu ra & Ma trận PLO–CLO`).

### 7.5. Kiểm định Cuối Sau Chỉnh sửa Trên Nhánh `feat/phase2-academic-org-plo-clo`
- **`npm --prefix frontend run build`** (`tsc && vite build`): **PASS** (`✓ built in 5.31s`, 100 modules, 0 lỗi).
- **`npm run audit:ui`**: **PASS** (`Scanned 61 file(s) | Total Issues: 0 (P0 Critical: 0, P1 High: 0)`).
- **`npm test`** (**13/13 bộ kiểm thử, 171/171 test cases PASS, 0 FAILED**):
  - `postgres_adapter_test.mjs`: `5/5 PASSED`
  - `security_audit_test_suite.mjs`: `12/12 PASSED`
  - `phase1_version_snapshot_test_suite.mjs`: `6/6 PASSED`
  - `phase2_academic_org_plo_clo_test_suite.mjs`: `6/6 PASSED`
  - `phase2_architecture_test_suite.mjs`: `4/4 PASSED`
  - `phase4_business_test_suite.mjs`: `6/6 PASSED`
  - `phase5_performance_test_suite.mjs`: `5/5 PASSED`
  - `elearning_full_test_suite.mjs`: `30/30 PASSED`
  - `teaching_test_suite.mjs`: `48/48 PASSED`
  - `lesson_studio_test_suite.mjs`: `12/12 PASSED`
  - `master_lms_test_suite.mjs`: `11/11 PASSED`
  - `training_lifecycle_test_suite.mjs`: `7/7 PASSED`
  - `virtual_classroom_test_suite.mjs`: `19/19 PASSED`
- **Kiểm tra trình duyệt thực tế (`http://127.0.0.1:5179` gắn trực tiếp backend Phase 2 cô lập):**
  - Xác nhận 0 console errors, 0 failed HTTP requests (`>= 400`) trên `/admin/departments`, `/teaching/courses/crs_toan5` (Ownership + CLO + khóa `PUBLISHED`), `/teaching/curricula/curr_tieuhoc_k5` (tab `Chuẩn đầu ra & Ma trận PLO–CLO` hiển thị 100% độ phủ PLO, 5 ánh xạ I/R/M và phân tích theo môn).
  - Xác nhận Dark Mode (`data-theme="cinema-dark"`) và Mobile Responsive (`390x844`): không tràn ngang toàn trang (`scrollWidth <= innerWidth`), các bảng rộng cuộn gọn trong khung nội bộ. (Sau đợt duyệt trình duyệt đã tinh gọn tiếp nhãn `Chủ quản duy nhất (Owner)` -> `Đơn vị chủ quản` và bỏ `(CO_TEACHING)` khỏi nhãn checkbox trên `CourseOwnershipPanel.tsx`, rồi chạy lại toàn bộ `build`, `audit:ui` và `npm test` đạt 100%).

---

## 8. Kết quả Thực thi Phase 3 – Hoàn thiện Ngân hàng Học liệu & Workflow Engine (`feat/phase3-resource-banks-workflow`)

### 8.1. Migration & Hạ tầng Asset Core (`§4.11` – `§4.13`)
- **Migration `017_phase3_asset_core_banks_workflow_up.sql` & `_down.sql` + đồng bộ SQLite (`backend/teaching/trainingLifecycleSchema.mjs`, `backend/teaching/masterSchema.mjs`):**
  - Bảo toàn nguyên vẹn 80 bảng & 43 index của migration `010`; mở rộng cột tương thích trên `question_bank_items`, `assignment_bank_items`, `learning_resources` (`bank_scope`, `asset_id`, `workflow_status`, `clo_id`, `bloom_level`, `current_version`) và bổ sung 7 bảng chuẩn hóa:
    1. `workflow_configs`: cấu hình Workflow Engine theo `bank_scope` (`TEACHING_BANK` / `EXAM_BANK`), `asset_kind`, `department_id`, số cấp phê duyệt (`1..3`), `require_official_release`, `enforce_official_for_exam`, `allow_self_approve`.
    2. `resource_assets`: bảng lõi dùng chung quản lý tài nguyên, câu hỏi luyện tập, câu hỏi thi, bài tập, ma trận đề độc lập (`course_id`/`lesson_id` đều tùy chọn).
    3. `resource_asset_versions`: lưu snapshot từng phiên bản (`v1`, `v2`, …), ghi chú thay đổi và tách `official_version_id` đang phát hành khỏi bản nháp mới.
    4. `lesson_resource_links`: liên kết N:N từ 1 `resource_asset` sang nhiều `lessons` thuộc nhiều môn học với `resource_role`, `usage_type`, `sort_order`, `asset_version_id`.
    5. `resource_permissions`: phân quyền chi tiết theo cá nhân / đơn vị (`OWNER`, `CO_AUTHOR`, `CONTRIBUTOR`, `CONSUMER`, `APPROVER`) hỗ trợ 3 chế độ `LINK_USE`, `INDEPENDENT_COPY`, `CO_AUTHOR`.
    6. `resource_workflow_logs`: audit log đầy đủ hành động duyệt, trả sửa, cấp độ duyệt và lý do.
    7. `exam_blueprints`: ma trận đề thi theo `CLO × Bloom × Độ khó` gắn vào `resource_assets`.
  - Đồng bộ backfill idempotent dữ liệu hiện có, gọi `seedDefaultWorkflowConfigs(db)` an toàn trong `seedTrainingLifecycleStarterData(db)` (tương thích cả PostgreSQL lẫn SQLite khi reseed), và seed câu hỏi Exam Bank mẫu (`qb_exam_toan5_1`, `qb_exam_toan5_2` ở `OFFICIAL`; `qb_exam_toan5_3_approved` ở `APPROVED`) cùng ma trận `bp_toan5_gk` (`MT-TOAN5-GK`) cho môn Toán 5.

### 8.2. Backend Asset Core, Tách Kho, 3 Chế độ Chia sẻ & Workflow Engine
- **`backend/teaching/resourceCoreService.mjs`, `backend/teaching/banks.mjs`, `backend/teaching/assessmentsAndAssignments.mjs`, `backend/teaching/studio.mjs`, `backend/teaching/http.mjs`, `backend/teaching/routes.mjs`:**
  - Tách biệt `TEACHING_BANK` và `EXAM_BANK` trên cùng `resource_assets`; giữ nguyên hành vi tương thích ngược `400 LEAF_LESSON_REQUIRED` cho endpoint legacy `POST /banks/*` khi tạo không qua `is_independent`/`EXAM_BANK`; hỗ trợ `POST /assets` tạo học liệu độc lập không bắt buộc `lesson_id`.
  - Bổ sung API `/workflow/configs`, `/assets`, `/assets/:id`, `/assets/:id/versions`, `/assets/:id/links`, `/assets/:id/links/:linkId`, `/assets/:id/share`, `/assets/:id/permissions`, `/assets/:id/workflow`, `/exam-bank/blueprints`, `/exam-bank/blueprints/:id/preview-generate`.
  - Cưỡng chế `assertOfficialExamQuestionIfRequired` trong `resolveExamQuestionsInput` (`POST/PATCH /classes/:id/exams`) và `preview-generate`: câu hỏi ở trạng thái `APPROVED` (chưa `OFFICIAL`) bị từ chối với mã `422 EXAM_QUESTION_NOT_OFFICIAL` / `422 INSUFFICIENT_OFFICIAL_QUESTIONS`.
  - Hỗ trợ kiểm tra phạm vi đơn vị phân cấp (`isDeptOrAncestorAcademic`, `listUserHierarchyDeptIds`) giúp Phòng Đào tạo / Trưởng đơn vị cấp trên duyệt được bước chuyên môn của bộ môn trực thuộc mà vẫn chặn tuyệt đối đơn vị khác nhánh hoặc tài khoản chưa gắn đơn vị.
  - Khắc phục triệt để lỗi ghi đè `spec.id` ở response `POST`/`PATCH /banks/questions` (`backend/teaching/banks.mjs`) và lỗi `intField` bỏ qua `fallback` gây `500 NOT NULL` ở `POST /classes/:id/exams` (`backend/teaching/http.mjs`).

### 8.3. Giao diện Frontend Phase 3 (`frontend/src/teaching/`)
- Cập nhật `ui.tsx`, `apiTypes.ts`, `api.ts` với nhãn & kiểu đầy đủ cho `assetWorkflow`, `bankScope`, `assetPermissionRole`, `shareMode`, `bloomLevel`.
- Tạo mới `BankWorkflowAndSharingPanels.tsx` (`AssetDetailAndWorkflowModal`, `AssetShareAndLinksModal` 3 tab Liên kết nhiều bài học / Sao chép độc lập / Đồng biên soạn & Phân quyền, `WorkflowConfigModal`, `CreateIndependentAssetModal`) và `ExamBankPanels.tsx` (`ExamBankWorkspace` tách `Câu hỏi thi` & `Ma trận đề thi`, tạo ma trận & `Sinh thử từ kho Chính thức`).
- Tích hợp vào `BanksPage.tsx` (bộ chuyển phân hệ `Ngân hàng Giảng dạy` / `Kho Đề thi & Khảo thí`, tab `Kho dùng chung & Độc lập`, cột & nút `Quy trình` / `Liên kết`) và `ClassAssessmentTabs.tsx` (lấy câu hỏi từ cả `TEACHING_BANK` và câu hỏi `OFFICIAL` của `EXAM_BANK` kèm badge phân biệt).

### 8.4. Kiểm định Cuối Sau Chỉnh sửa Trên Nhánh `feat/phase3-resource-banks-workflow`
- **`npm --prefix frontend run build`** (`tsc && vite build`): **PASS** (`✓ built in 3.89s`, 102 modules, 0 lỗi).
- **`npm run audit:ui`**: **PASS** (`Scanned 63 file(s) | Total Issues: 0 (P0 Critical: 0, P1 High: 0)`).
- **`npm test`** (**14/14 bộ kiểm thử, 177/177 test cases PASS, 0 FAILED**):
  - `postgres_adapter_test.mjs`: `5/5 PASSED`
  - `security_audit_test_suite.mjs`: `12/12 PASSED`
  - `phase1_version_snapshot_test_suite.mjs`: `6/6 PASSED`
  - `phase2_academic_org_plo_clo_test_suite.mjs`: `6/6 PASSED`
  - `phase3_resource_banks_workflow_test_suite.mjs`: `6/6 PASSED`
  - `phase2_architecture_test_suite.mjs`: `4/4 PASSED`
  - `phase4_business_test_suite.mjs`: `6/6 PASSED`
  - `phase5_performance_test_suite.mjs`: `5/5 PASSED`
  - `elearning_full_test_suite.mjs`: `30/30 PASSED`
  - `teaching_test_suite.mjs`: `48/48 PASSED`
  - `lesson_studio_test_suite.mjs`: `12/12 PASSED`
  - `master_lms_test_suite.mjs`: `11/11 PASSED`
  - `training_lifecycle_test_suite.mjs`: `7/7 PASSED`
  - `virtual_classroom_test_suite.mjs`: `19/19 PASSED`
- **Kiểm tra trình duyệt thực tế (`http://127.0.0.1:5179` gắn backend Phase 3 cô lập):**
  - Xác nhận 0 console errors, 0 failed HTTP requests (`>= 400`) qua các luồng: tạo học liệu độc lập (`Bản nháp`), gắn liên kết sang bài học, xem 3 chế độ chia sẻ, cấu hình Workflow (`WF_TEACHING_DEFAULT`, `WF_EXAM_STRICT`), kiểm tra Kho Đề thi (`QB-QB_EXAM_TOAN5_1..3` phân biệt rõ `2/2 cấp` và tách biệt `Đã duyệt (chờ công bố)` với `Chính thức`), và `Sinh thử từ kho Chính thức` trên ma trận `MT-TOAN5-GK` thành công `2` câu (`4 điểm`).
  - Xác nhận Desktop (`1280x800`), Dark Mode (`cinema-dark`) và Mobile (`390x844`): không tràn ngang toàn trang, nhãn tab hiển thị đầy đủ không cắt chữ.

---

## 9. Kết quả Thực thi Phase 4 – Chuẩn hóa Vận hành Giờ giảng, Siết Scope Thời khóa biểu & Làm mới Giao diện Azure Academic (`feat/phase4-delivery-hours-azure-ui`)

- **Phạm vi nghiệp vụ & bảo mật đã vá:**
  1. **`backend/teaching/teachingHours.mjs`:**
     - Khóa lỗ hổng bypass phạm vi khi `ACADEMIC_STAFF` thiếu `department_id` (`!user.department_id` ở `PATCH /teaching-hours/sessions/:id/record` chuyển sang `sameDept(user, cls?.department_id)`).
     - Bổ sung helper `appendDeptScopeFilter` hỗ trợ đầy đủ nhân sự kiêm nhiệm đa bộ môn (`CONCURRENT` qua `userDepartmentIds`) trên `GET /teaching-hours/quotas`, `GET /teaching-hours/analytics`, `GET /teaching-hours/timesheets`, `GET /teaching-hours/timesheets/export-finance` và `POST /teaching-hours/timesheets/generate`.
     - Chốt kiểm tra `assertDepartmentScope` khi đọc chi tiết `GET /teaching-hours/timesheets/:id`.
  2. **`backend/teaching/timetableEngine.mjs`:**
     - Siết `requireSchedulerAccess(user, cls.department_id)` tại `POST /timetable/slot-hints`, `POST /timetable/sessions/:id/move` và `POST /timetable/generate-recurrence`.
     - Nâng cấp `requireSchedulerAccess` và truy vấn khay chưa xếp lịch / audit sang `userDepartmentIds(user)` để hỗ trợ đa bộ môn kiêm nhiệm.
  3. **`backend/teaching/classes.mjs` & `frontend/src/teaching/apiTypes.ts`:**
     - Mở rộng `GET /api/v1/teaching/dashboard` với số liệu thực truy vấn từ DB: `delivery_mode_distribution`, `course_student_distribution`, `calendar_sessions` (cửa sổ -21/+30 ngày) và `teaching_hours_summary` trong tháng.
- **Chuẩn hóa Bảng màu Azure Academic & Dashboard Điều hành:**
  - Cập nhật `theme/tokens.css` (nền shell `#F5F7FB`, primary `#026AA7`, accent sky `#0EA5E9`, tint `#EBF5FF`, biến `--brand-ink` bảo đảm WCAG AA >= 4.5:1 trên cả Azure Light, Cinema Dark và Babu Teal) cùng `frontend/src/index.css` và `frontend/src/teaching/ui.tsx`.
  - Nâng cấp `TopHeader.tsx` (lời chào theo buổi + avatar Azure), `Sidebar.tsx` (ô tìm kiếm menu theo thời gian thực `"Tìm menu..."`), `StudentPages.tsx` (đồng bộ nền hero Azure) và tách `frontend/src/teaching/components/AzureDashboardWidgets.tsx` cho `TeachingDashboard.tsx` (Welcome Hero, 4 KPI Card, Donut Chart hình thức tổ chức lớp, Bar Chart quy mô theo học phần và Rail Lịch công tác + Lịch theo ngày).
- **Xác minh thực tế sau chỉnh sửa cuối:**
  - `npm --prefix frontend run build` (`tsc && vite build`): thành công trong `3.98s` (0 lỗi TypeScript/Vite).
  - `npm run audit:ui` (`impeccable_audit.mjs`): quét `64` file — `0` vấn đề (`P0: 0, P1: 0`).
  - `npm test`: **15/15 suite — 180/180 case PASSED (0 FAILED)**, bao gồm suite mới `tests/phase4_delivery_hours_azure_test_suite.mjs` (`[P4-01]`, `[P4-02]`, `[P4-03]`).
  - Kiểm thử trình duyệt thực tế (`http://localhost:5179`) trên Azure Light (`1440x900`), Cinema Dark (`1440x900`), Mobile (`390x844`) và không gian Học viên (`/learn`): 0 console error, 0 failed request, 0 tràn ngang.

### 9.1. Tinh gọn Menu, Giảm Thao tác Thừa & Sửa Sai Số liệu Nhân sự Khoa/Bộ môn
- **Sửa lỗi đếm và gán nhầm Học viên vào Nhân sự Khoa/Bộ môn:**
  - `backend/organization/departments.mjs`: Loại trừ tài khoản chỉ mang vai trò `STUDENT` (`SQL_NON_STUDENT_USER` & `isPersonnelRoles`) tại `GET /departments` (trả thêm `summary.total_unique_staff` chống đếm trùng nhân sự kiêm nhiệm), `GET /departments/:id/summary` (kèm `department.active_classes_count`), `GET /departments/:id/memberships`, `DELETE /departments/:id`; chặn `STUDENT` làm Trưởng đơn vị (`POST/PATCH /departments`) và phân công nhân sự (`POST /departments/:id/memberships`, `PUT /users/:id/memberships`) với HTTP `422`.
  - `backend/teaching/trainingLifecycleSchema.mjs`: Loại trừ `STUDENT` khỏi backfill `department_memberships` và vô hiệu hóa mềm các bản ghi backfill nhầm trước đây (`is_active = 0`).
  - `backend/users/usersService.mjs`: Chỉ tạo/giữ `department_memberships` cho nhân sự (không tạo cho `STUDENT`), tự tắt membership khi chuyển tài khoản về `STUDENT` hoặc khóa tài khoản, đồng thời gọi `appCache.invalidatePrefix(db, 'departments')` sau `POST /users`, `PATCH /users/:id` và `DELETE /users/:id`.
  - `frontend/src/teaching/pages/DepartmentsPage.tsx` & `AdminAccountsPage.tsx`: Lọc bỏ `STUDENT` khỏi danh sách chọn phân công nhân sự, dùng `summary.total_unique_staff` trên thẻ thống kê, hỗ trợ chọn dòng bảng trực tiếp (bỏ nút `"Hồ sơ ĐV"` thừa) và ẩn ô chọn Khoa/Bộ môn khi tạo/sửa `STUDENT`.
- **Tinh gọn Menu & Giao diện Tổng quan:**
  - `frontend/src/layout/navigationConfig.ts`, `Sidebar.tsx`, `SidebarGroup.tsx`, `SidebarItem.tsx`: Rút gọn menu giảng dạy thành **3 nhóm phẳng** (`Làm việc`, `Đào tạo`, `Vận hành & Tổ chức`, 12 mục) và học viên thành **2 nhóm phẳng**, bỏ submenu `?tab=` lồng nhau, bỏ nút thu/mở nhóm, bỏ ô tìm kiếm trùng lặp ở sidebar (giữ tìm kiếm `Ctrl K` trong `GlobalSearch.tsx` với shortcut sâu theo phân quyền) và ẩn breadcrumb ở `/teaching`, `/learn`.
  - `frontend/src/teaching/pages/TeachingDashboard.tsx` & `AzureDashboardWidgets.tsx`: Loại bỏ lời chào/ngày lặp lại ở hero và bỏ thẻ `"Tiêu điểm vận hành"` trùng lặp.
- **Xác minh sau tinh chỉnh cuối:**
  - `npm --prefix frontend run build` (`tsc && vite build`): `7.84s` (0 lỗi).
  - `npm run audit:ui`: Quét `64` file — `0` vấn đề (`P0: 0, P1: 0`).
  - `npm test`: **15/15 suite — 181/181 case PASSED (0 FAILED)** (bao gồm `[P4-04-DEPT-STAFF-EXCLUDE-STUDENTS]`).
  - Trình duyệt (`http://localhost:5179`): Đã xác minh `Tổ Toán – Khối 5` hiển thị **4 nhân sự** (thay vì 31), `Lớp đang hoạt động = 3`, dropdown phân công chỉ liệt kê nhân sự, menu phẳng 3 nhóm rõ ràng trên desktop `1440x900` và mobile `390x844` với 0 console error, 0 request lỗi, 0 tràn ngang.

### 9.2. Chuẩn hóa Allowlist Cán bộ & Giáo viên trên PostgreSQL 18 Live & Khởi động lại Backend
- **Nguyên nhân hiển thị 31 trên môi trường đang chạy:**
  1. Tiến trình backend cục bộ trên cổng `8000` đang chạy phiên bản cũ từ trước đợt sửa `64cd777` (trong khi Vite `:5173` proxy API về `:8000`).
  2. Môi trường thực tế sử dụng **PostgreSQL 18 (`DATABASE_URL`)** nên nhánh SQLite-only trong `trainingLifecycleSchema.mjs` không tự chạy trên PostgreSQL; đồng thời migration `016` trước đó backfill cả tài khoản `STUDENT` vào `department_memberships`.
  3. `backfillAssetCoreFromLegacy` (`backend/teaching/trainingLifecycleSchema.mjs`) còn truy vấn `sqlite_master` khi khởi tạo dữ liệu nền trên PostgreSQL 18.
- **Thay đổi đã áp dụng:**
  - `backend/teaching/scope.mjs`: Bổ sung `PERSONNEL_ROLES`, `isPersonnelRoles()` và `sqlPersonnelRolesPredicate()` theo danh sách vai trò cho phép (chỉ **Cán bộ & Giáo viên**: `SUPER_ADMIN`, `ADMIN`, `ACADEMIC_STAFF`, `HEAD_OF_DEPARTMENT`, `INSTRUCTOR`, `TEACHING_ASSISTANT`, `ASSISTANT`, `CONTENT_ADMIN`, `FINANCE`, `AUDITOR`).
  - `backend/organization/departments.mjs` & `backend/users/usersService.mjs`: Áp dụng allowlist dùng chung; `GET /departments` lọc kép cả SQL lẫn JS (`isPersonnelRoles(r.roles_json)`) chống sai lệch định dạng JSON và đếm duy nhất bằng `Set`; `DELETE /departments/:id` đồng bộ đếm nhân sự theo allowlist cả bảng chính lẫn kiêm nhiệm.
  - `backend/teaching/trainingLifecycleSchema.mjs`: Bổ sung `hasTable(db, name)` tương thích cả PostgreSQL (`to_regclass`) lẫn SQLite (`sqlite_master`) cho backfill & `backfillAssetCoreFromLegacy`, đồng thời dùng `sqlPersonnelRolesPredicate('u')` cho `department_memberships`.
  - `database/migrations/016_phase2_org_academic_plo_clo_up.sql` & `018_department_personnel_only_up.sql` / `_down.sql`: Ràng buộc backfill `016` chỉ lấy Cán bộ & Giáo viên và tạo migration bổ sung `018` tắt mềm (`is_active = 0`) các bản ghi `department_memberships` không thuộc Cán bộ & Giáo viên trên PostgreSQL 18.
  - `frontend/src/teaching/pages/DepartmentsPage.tsx`: Áp dụng allowlist `PERSONNEL_ROLES` và chuẩn hóa nhãn `Cán bộ & Giáo viên` / `Cán bộ & GV`.
  - `tests/phase4_delivery_hours_azure_test_suite.mjs`: Mở rộng `[P4-04-DEPT-STAFF-EXCLUDE-STUDENTS]` kiểm tra edge-case `[ "STUDENT" ]`, `[]`, `["GUEST"]` và tính hợp lệ migration `016` / `018`.
- **Xác minh thực tế sau chỉnh sửa cuối:**
  - Khởi động lại backend trên `http://127.0.0.1:8000` (PostgreSQL 18): `/health` HTTP `200`, migration `018_department_personnel_only` đã áp dụng, `GET /api/v1/teaching/departments` trả `khoi_5.members_count = 4` (`summary.total_unique_staff = 4`), `GET /departments/khoi_5/summary` trả 4 cán bộ & giáo viên (`GV5001`, `GVU001`, `TG5001`, `GV5002`).
  - Trình duyệt trực tiếp trên `http://127.0.0.1:5173/admin/departments`: Top StatCard `Cán bộ & Giáo viên = 4`, cột `Cán bộ & GV` hàng `KHOI5 = 4`, chi tiết nhân sự chỉ có 4 cán bộ & giáo viên, dropdown phân công loại trừ hoàn toàn `STUDENT`, 0 lỗi console/HTTP.
  - `npm --prefix frontend run build`: **PASS** (`3.99s`, 0 lỗi).
  - `npm run audit:ui`: **PASS** (`Scanned 64 file(s) | Total Issues: 0`).
  - `npm test`: **15/15 suite — 181/181 case PASSED (0 FAILED)**.

---

## 10. Báo cáo Nghiệm thu Phase 5 – Thanh Menu Ngang Trên, Tích hợp Đầy đủ 13 Bước & Bảo mật RBAC (`feat/phase5-topnav-integration-verification`)

### A. Tổng quan
- **Phase đã thực hiện:** Phase 5 (`§4.16` Chuẩn hóa trải nghiệm điều hướng, `§4.17` Chuẩn hóa API & RBAC, `§4.18` Kiểm thử tích hợp toàn hệ thống & sẵn sàng vận hành).
- **Mục tiêu:** Chuyển điều hướng chính sang **thanh menu ngang ở trên**, đồng bộ bộ công cụ PostgreSQL 18 (`010`..`018`), vá triệt để lỗ hổng RBAC phát hiện khi kiểm thử tích hợp và chạy kiểm chứng E2E 13 bước + trình duyệt đa vai trò.
- **Trạng thái hoàn thành:** **PASS** (16/16 suites — 184/184 test cases, `audit:ui` 0 lỗi, `verify_system_and_sql` 0 lỗi, PostgreSQL 18 backup/verify/dry-run 97 bảng / 985 bản ghi, live UI verification đạt 100%).

### B. Hiện trạng trước chỉnh sửa & Vấn đề phát hiện
1. **Bố cục điều hướng:** Menu điều hướng dùng thanh dọc bên trái (`Sidebar` 245px/68px) chiếm chiều ngang màn hình làm việc; cần chuyển sang **thanh menu ngang ở trên** gọn, không lặp chức năng, giữ drawer cho màn hình nhỏ (`<= 1024px`) & `Lesson Studio`.
2. **Công cụ DB & Packaging lạc hậu sau Phase 1–4:** `scripts/backup-restore-pg.mjs` chỉ liệt kê cứng `010`..`013` (bỏ sót bảng của `014`..`018`), `scripts/migrate-sqlite-to-pg.mjs` dùng regex `0[1-9][1-9]` bỏ sót `010`/migration tiếp theo, `2-migrate-db.bat` trỏ `DOWN` mặc định về `013`, `vercel.json` chỉ đóng gói `01*.sql`.
3. **Lỗ hổng RBAC cấp Khoa/Bộ môn (phát hiện bởi `P5-03`):** `GET /departments`, `GET /departments/:id/summary`, `GET /departments/:id/memberships` và `GET /users/:id/memberships` trong `backend/organization/departments.mjs` thiếu kiểm tra `isPersonnelRoles(user.roles)` nên tài khoản Học viên có gắn `department_id = 'khoi_5'` vẫn đọc được tóm tắt học thuật & danh sách nhân sự bộ môn (`200 OK`).

### C. Các thay đổi
- **Giao diện Thanh Menu Ngang (`frontend/src/layout/` & `frontend/src/index.css`):**
  - Thêm `TopNavEntry` & `getTopNavEntries(roles)` trong `navigationConfig.ts` từ nguồn duy nhất `getVisibleNavGroups(roles)`: Giảng viên/Quản trị hiển thị 6 link trực tiếp (`Tổng quan`, `Lịch giảng dạy`, `Môn học`, `Lớp môn học`, `Ngân hàng học liệu`, `Giờ giảng`) + 2 dropdown (`Chương trình`, `Tổ chức & Vận hành`, tự mở phẳng nếu vai trò chỉ có 1 mục con); Học viên hiển thị trực tiếp 5 link phẳng (`Trang học tập`, `Lịch học`, `Bài kiểm tra`, `Bài tập`, `Xin nghỉ phép`).
  - Tạo `TopNavBar.tsx` (hỗ trợ ARIA `menu`/`menuitem`, đóng khi đổi route, click ngoài hoặc nhấn `Escape`, tự căn phải `.is-align-right` cho dropdown ngoài cùng).
  - Cập nhật `TopHeader.tsx`, `AppLayout.tsx`, `Sidebar.tsx` (chế độ slide-over drawer ẩn trên desktop và chỉ mở ở `<= 1024px` hoặc màn hình flush studio) và `index.css` (100% biến theme semantic, không hardcode hex, touch target `>= 44px`).
- **Bảo mật Backend (`backend/organization/departments.mjs`):**
  - Chặn tài khoản ngoài nhóm Cán bộ & Giáo viên (`!isPersonnelRoles(user.roles)` -> `403 FORBIDDEN`) tại `GET /departments`, `GET /departments/:id/summary`, `GET /departments/:id/memberships` và nhánh xem đơn vị người khác của `GET /users/:id/memberships`.
- **Công cụ PostgreSQL 18 & Kiểm thử (`scripts/`, `2-migrate-db.bat`, `vercel.json`, `tests/`, `package.json`):**
  - Cập nhật `backup-restore-pg.mjs` (quét động `010` + `011+`), `migrate-sqlite-to-pg.mjs` (regex `01[1-9]|0[2-9]\d|...`), `2-migrate-db.bat` (mặc định rollback `018_department_personnel_only_down.sql`), `vercel.json` (`database/migrations/0*.sql`).
  - Bổ sung `tests/phase5_full_lifecycle_integration_suite.mjs` (3 test blocks: kiểm tra 010..018, chuỗi 13 bước E2E từ tạo môn học đến khóa công chuyển tài chính, và kiểm soát RBAC/scope) vào `npm test`.

### D. Kiểm thử (Kết quả đo thực tế)
- `node scripts/backup-restore-pg.mjs backup` + `verify` + `restore --dry-run` trên PostgreSQL 18 live: **PASS** (**97 bảng, 985 bản ghi**, SHA-256 `5ff8e48b942f...`).
- `npm --prefix frontend run build`: **PASS** (`✓ built in 4.31s`, 104 modules, entry `48.41 kB`, 0 cảnh báo > 500 kB, 0 lỗi TS/Vite).
- `npm run audit:ui`: **PASS** (`Scanned 65 file(s) | Total Issues: 0 (P0 Critical: 0, P1 High: 0)`).
- `node .agents/skills/ui-ux-standard/scripts/verify_system_and_sql.mjs`: **PASS** (`ALL CHECKS PASSED (0 errors)`).
- `npm test`: **16/16 suites — 184/184 test cases PASSED (0 FAILED)**.
- Trình duyệt trực tiếp (`http://127.0.0.1:5173`): Xác nhận header 1 hàng **`60px`** (bỏ ô tìm kiếm khỏi header, giữ `Ctrl+K`, đưa thanh menu ngang vào trực tiếp giữa logo và cụm tài khoản: 6 mục cho Admin/GV và 5 mục phẳng cho Học viên), kiểm thử trên Desktop `1440×900` (Azure Light & Cinema Dark), Laptop `1280×800`, Mobile `390×844` (drawer 3 nhóm + touch target `>= 44px`), Student `1440×900` — không bọc dòng, không chồng lấn, không tràn ngang (`scrollWidth <= innerWidth`), `0` console error, `0` HTTP error.

### E. Ảnh hưởng dữ liệu & Rollback
- Không xóa/sửa bảng hay mất dữ liệu cũ; kiểm thử backup & dry-run restore chỉ đọc/kiểm chứng trên snapshot JSON tạm.
- Rollback giao diện chỉ cần checkout commit trước của nhánh hoặc khôi phục layout `Sidebar`; rollback DB vẫn giữ đầy đủ `*_down.sql` (`011`..`018`).

### F. Công việc tiếp theo
- Rà soát `docs/improvement/PRODUCTION_CHECKLIST.md`, nạp các biến môi trường Production (`LMSPLUS_JWT_SECRET`, `DATABASE_URL` kèm `PGSSLMODE=verify-full`, `LMSPLUS_ALLOWED_ORIGINS`, Cloud Storage token) trước khi hợp nhất nhánh PR và triển khai chính thức.
