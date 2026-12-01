# LMSPLUS — SOURCE AUDIT & DOMAIN REFACTOR BASELINE

- Ngày: 2026-12-01
- Repository: `kien7bnt/LMSplus`
- Baseline: `main` @ `8fdf6162ff0d1df47d81e6e3bff46c142cf32214`
- Audit branch: `refactor/domain-model-audit`
- Phạm vi đã đọc: repo tree (316 paths), README/AGENTS, migrations 010–014, DB client, Vercel entry, teaching domain modules, major frontend training screens and existing test suites.
- Giới hạn: đây là static source review. Chưa chạy Node/Vite/PostgreSQL integration tests trong môi trường này. Không có thay đổi production data.

## 1. Kết luận

Không nên viết lại toàn bộ LMSPLUS. Dự án đã có nhiều năng lực có thể giữ lại: React/TypeScript/Vite, Node ESM API runtime, PostgreSQL adapter, 3-level content tree (Topic → Chapter → Lesson), course version snapshots, class-level pinned course version, E-learning, Video Quiz, assignments, attendance, timetable, timesheets, virtual classroom, theme system.

Vấn đề chính là các miền nghiệp vụ mới được bổ sung chồng lên mô hình cũ, nhưng chưa có một ranh giới dữ liệu và một quy trình version/publish nhất quán. Cần refactor tăng dần, tương thích dữ liệu/API, theo từng domain.

## 2. P0 — Cần xử lý trước khi mở rộng tính năng

### P0-01 — Production có thể tự fallback sang SQLite

- File: `backend/db/client.mjs`, hàm `resolveDbMode()`.
- Hiện trạng: nếu không có `DATABASE_URL`, `POSTGRES_URL`, `PGHOST`, code trả về `sqlite`, không phân biệt production. Ở serverless, đường dẫn DB mặc định có thể nằm dưới `/tmp`.
- Tác động: production/preview thiếu biến PostgreSQL vẫn có thể khởi động vào DB tạm, dữ liệu không bền vững hoặc phân tán giữa các instance.
- Hướng sửa: fail-closed ở production (và kiểm soát rõ môi trường serverless); bắt buộc PostgreSQL cấu hình hợp lệ, không âm thầm dùng SQLite.

### P0-02 — Cohort chưa thực sự được khóa vào phiên bản Khung chương trình

- Files: `backend/teaching/curriculaAndCohorts.mjs`, `backend/teaching/trainingPrep.mjs`.
- Hiện trạng:
  - Schema `program_cohorts.curriculum_version_id` đã có.
  - `POST /cohorts` không ghi `curriculum_version_id`.
  - `POST /cohorts/:id/generate-classes` đọc trực tiếp `curriculum_subjects` hiện tại và chọn phiên bản Môn học mới nhất.
  - `POST /training/cohorts/initialize` có ghi phiên bản khung mới nhất, nhưng vẫn tính cấu trúc từ dữ liệu hiện tại và chọn phiên bản Môn học mới nhất tại thời điểm mở lớp; nếu chưa có phiên bản môn, endpoint tự tạo bản PUBLISHED.
- Tác động: hai đường mở lớp có hành vi khác nhau; một Cohort có thể không tái lập được đúng cấu trúc/phiên bản đã duyệt. Wizard còn có nguy cơ lấy bài tập từ ngân hàng đang thay đổi thay vì từ snapshot của phiên bản môn.
- Hướng sửa: version Khung phải chứa danh sách môn + đúng `course_version_id` của từng môn + PLO/mapping + cấu trúc buổi; mọi cách tạo lớp phải đọc đúng snapshot này. Cohort phải lưu `curriculum_version_id`; không tự sinh phiên bản Môn học khi mở lớp.

### P0-03 — Bản Khung đã ban hành chưa bất biến trên mọi API

- Files: `backend/teaching/curriculaAndCohorts.mjs`, `backend/teaching/trainingPrep.mjs`.
- Hiện trạng: một số API cũ như CRUD môn trong khung, cập nhật giai đoạn/cấu trúc/phí/session plan có thể ghi trực tiếp vào bảng nháp hiện hành; việc tự mở draft mới chỉ nằm ở một phần API lưu blueprint. `POST /curricula` và UI tạo khung có thể mặc định trạng thái ACTIVE/PUBLISHED.
- Tác động: có đường vòng sửa dữ liệu nền của bản đã ban hành mà không có version mới.
- Hướng sửa: chỉ DRAFT được chỉnh; khi sửa bản PUBLISHED phải fork đúng một draft mới; PENDING_APPROVAL không được sửa trước khi RETURN_DRAFT; publish là một transaction tạo snapshot bất biến.

## 3. P1 — Sai hoặc thiếu mô hình nghiệp vụ

### P1-01 — PLO/CLO chưa được mô hình hóa thành các thực thể độc lập

- Hiện trạng: CLO đang nằm trong `courses.outcomes_json`; không tìm thấy bảng/route PLO cấp Khung hay bảng ma trận PLO–CLO.
- Thiếu: CRUD PLO theo phiên bản Khung, CLO theo phiên bản Môn học, mapping N:N theo từng phiên bản khung, mức đóng góp I/R/M, liên kết CLO với assessment evidence và báo cáo attainment.
- Hướng sửa: PLO thuộc Curriculum Version; CLO thuộc Course Version; mapping PLO–CLO thuộc Curriculum Version, mỗi mapping tham chiếu chính xác Course Version/CLO Version của Môn được đưa vào khung.

### P1-02 — Tổ chức và chủ quản Môn học chưa hỗ trợ các quan hệ đã thống nhất

- Hiện trạng: `users.department_id` và `courses.department_id` đại diện một đơn vị duy nhất; phân quyền `sameDept` và `courseScopeSql` cũng dựa trên một department.
- Thiếu: giảng viên thuộc nhiều Bộ môn (đơn vị chính/kiêm nhiệm), quan hệ Môn học–Khoa N:N, một Khoa chủ quản và các Khoa phối hợp/sử dụng, lịch sử chuyển giao chủ quản.
- Hướng sửa: bảng membership và bảng quan hệ Môn học–Khoa có vai trò, quyền biên soạn/phê duyệt/sử dụng; giữ `department_id` cũ để tương thích rồi chuyển dữ liệu dần.

### P1-03 — Tài nguyên ngân hàng gắn với một Bài học thay vì được liên kết độc lập

- Files: schema migration 010, `backend/teaching/banks.mjs`, `frontend/src/teaching/pages/BanksPage.tsx`.
- Hiện trạng: nhiều bảng dùng một `lesson_id`; assignment bank yêu cầu `lesson_id NOT NULL`; giao diện có 3 tab câu hỏi/bài tập/tài nguyên theo cây môn.
- Thiếu: resource identity/version độc lập; link một tài nguyên đến nhiều bài; quyền Owner/Contributor/Consumer/Approver; link-use/copy/co-author; hai phạm vi Kho giảng dạy/Kho thi; workflow cấu hình; trạng thái Approved khác Official.
- Hướng sửa: bổ sung bảng liên kết lesson-resource; không xóa các cột cũ ngay; tổ chức 2 kho theo miền nghiệp vụ trên cùng resource core.

### P1-04 — Đường tạo phiên bản Môn học chưa thống nhất

- File: `backend/teaching/contentTreeAndSnapshots.mjs`.
- Hiện trạng: `POST /courses/:id/versions` tạo phiên bản PUBLISHED trực tiếp, tách khỏi lifecycle SUBMIT_REVIEW/APPROVE_PUBLISH; snapshot clone-to-draft hiện chủ yếu phục hồi lesson blocks.
- Hướng sửa: một service publish duy nhất; API cũ thành compatibility endpoint có guard hoặc deprecate; snapshot/restore phải bao gồm course profile, CLO, content tree, lesson data, assessment, session plan, assignment/resource references và version nguồn.

### P1-05 — Mô hình Course đang trộn dữ liệu học thuật với dữ liệu ghi danh/lớp

- Files: migration 010, `courses.mjs`, `learn.mjs`, `classes.mjs`.
- Hiện trạng: `courses` mang đồng thời thông tin môn học, instructor/department đơn trị, chính sách ghi danh và trạng thái/progress của học viên.
- Hướng sửa: giữ tên bảng/API cũ để tương thích trước mắt, nhưng phân tách domain contract và chuyển dần learner progress sang enrollment/progress tables.

## 4. P2 — Kiến trúc và vận hành

- Node ESM là runtime Vercel đang gọi qua `api/index.mjs`; Python FastAPI là nhánh kế thừa cần xác định rõ endpoint nào còn được vận hành, tránh sửa song song.
- Schema SQLite runtime nằm rải trong `schema.mjs`, `masterSchema.mjs`, `trainingLifecycleSchema.mjs`, còn PostgreSQL phụ thuộc migrations. Cần một nguồn schema chính và giữ adapter/migration tương thích.
- `chapters.subject_class_id` còn là dấu vết mô hình lớp cũ; code tạo chương Master Course phải ghi giá trị rỗng và dùng `course_id`.
- Module route/service và React page quá lớn; tách theo domain sau khi hợp nhất business rules, không di chuyển file chỉ để làm đẹp.
- Migration 010 là baseline schema, migrations 011–014 là phần mở rộng; các migration 000–009 là lịch sử cũ. Tài liệu README/plan cần ghi rõ để tránh coi tất cả là chuỗi migration tuyến tính.

## 5. Kiến trúc nghiệp vụ đích

1. Organization: Faculty → Department; lecturer memberships N:N, có primary/concurrent; position tách khỏi RBAC permission.
2. Academic: Subject + draft + immutable Subject Versions; Topic → Chapter → Lesson đúng 3 cấp; CLO thuộc Subject Version.
3. Resource: Teaching Bank + Exam Bank; tài nguyên độc lập và versioned; workflow draft → review → approved → official; link-use/copy/co-author.
4. Curriculum: Curriculum + immutable Curriculum Versions; PLO thuộc Curriculum Version; chứa exact Subject Version references; ma trận PLO–CLO N:N với I/R/M.
5. Delivery: Program Cohort 1:N Subject Classes; Cohort ghim Curriculum Version; Subject Class ghim Subject Version; class-specific additions tách khỏi master snapshot.
6. E-learning: tiêu thụ snapshot của Subject Version + class additions; strict video anti-skip.
7. Assessment/Examination: cấu hình đánh giá chuẩn ở môn; lớp được điều chỉnh trong phạm vi cho phép; exam flow Question → Matrix → Paper Set → Exam Paper, nhưng cho phép biên soạn đề thủ công.
8. Teaching operation: sessions/timetable/conflict checking; actual instructor/substitute/makeup/leave; timesheet teacher confirmation → academic approval → finance export.

## 6. Các quyết định nghiệp vụ đã chốt

- Department trực thuộc Faculty.
- Lecturer có thể thuộc nhiều Department.
- Môn có một Faculty chủ quản tại một thời điểm; Faculty khác có thể phối hợp/sử dụng; chuyển giao chủ quản phải lưu lịch sử.
- Môn học thuộc nhiều Khung chương trình.
- Cây môn đúng 3 cấp: Chủ đề → Chương → Bài học.
- Đề cương là một phần Subject Version.
- Version chỉ sinh khi ban hành; bản đã ban hành bất biến.
- Curriculum Version chứa PLO; Subject Version chứa CLO; mapping nhiều-nhiều.
- Lớp khóa học ↔ lớp môn học: linked, 1:N.
- Lớp môn học snapshot nội dung môn; được bổ sung riêng, không sửa nội dung chuẩn.
- 1 tiết mặc định 45 phút, cấu hình theo môn.
- Strict video anti-skip.
- Approval workflow cấu hình theo loại tài nguyên/quyền/phạm vi.
- Triển khai 5 phase và nghiệm thu từng phase.

## 7. Quyết định còn mở — không được tự ý giả định

1. Một tài nguyên được liên kết vào nhiều bài học (đề xuất: có; nếu cần độc lập thì tạo bản sao).
2. Mỗi môn chỉ có một draft tại một thời điểm hay nhiều draft song song (đề xuất: một draft đang hoạt động, có khóa chỉnh sửa/đồng biên soạn).
3. Phạm vi điều chỉnh cấu hình đánh giá tại lớp môn học so với cấu hình chuẩn ở Môn học (đề xuất: lớp chỉ thay đổi các trường được phép và có audit).
4. Mức độ đồng bộ/đổi mới dữ liệu cho các lớp cũ chưa được chuyển sang model snapshot hoàn chỉnh.

## 8. Kế hoạch khắc phục

### Phase 1 — An toàn dữ liệu và bất biến version
- Fail-closed DB production.
- Một quy trình DRAFT → PENDING_APPROVAL → PUBLISHED → new DRAFT.
- Cohort ghim Curriculum Version và Subject Version references.
- Mọi đường tạo lớp đọc snapshot đã ban hành.
- Bổ sung test regression cho update published/old cohort pin/old subject version.
- Không xóa DB, không truncate, không chạy migration trên production.

### Phase 2 — Organization & Academic
- Faculty/Department hierarchy validation.
- Lecturer memberships and positions.
- Subject–Faculty ownership/collaboration.
- Normalized CLO and PLO plus versioned PLO–CLO matrix.

### Phase 3 — Resource Banks & Assessment
- Resource version and relation tables.
- Teaching/Exam bank domains and sharing roles.
- Configurable approval workflows.
- CLO mappings for assessment evidence and exam blueprints.

### Phase 4 — Delivery & Teaching Operations
- Curriculum-driven cohort creation and timetable.
- Snapshot + class additions.
- Session/teacher substitution/actual teaching hours and finance handoff.

### Phase 5 — Frontend, migration, regression & UX
- Build UI/API around stable domain contracts.
- Data backfill and compatibility adapters.
- Full regression and PostgreSQL validation.

## 9. Xác minh

- Static review completed against source files listed above.
- Vercel status check for baseline commit reports success; this is not equivalent to running the full test suite.
- Repository has no checked-in `.github/workflows` files at this baseline.
- Full `npm test`, Vite build, PG migration tests, data migration and production smoke test are NOT claimed as run in this audit environment.

## 10. First remediation slice on `refactor/domain-model-audit`

The following changes have been made on the audit branch (not merged into `main`):

- `backend/db/client.mjs`: production now requires PostgreSQL configuration and rejects explicit SQLite mode instead of silently selecting ephemeral SQLite.
- `backend/teaching/curriculaAndCohorts.mjs`: new Curriculum records are always created as `DRAFT`; client-supplied `ACTIVE` / `PUBLISHED` values cannot bypass the approval lifecycle.
- `frontend/src/teaching/pages/CurriculumPages.tsx`: the create form now explains that a new framework starts as a draft and must pass review before opening classes.
- Tests updated: production DB fail-closed coverage, initial Curriculum ACTIVE-bypass regression, and Master LMS test now explicitly submits/approves its newly created Curriculum before cohort creation.

Validation status: the tests are authored but have not been executed in this environment. The Vercel check for the current branch head is pending; do not treat it as a passing test suite.
