# 01 — Phân tích hiện trạng hệ thống (Current State Analysis)

> Khảo sát trực tiếp từ mã nguồn thực tế `d:\LMS+new\LMSplus-main` (commit nền `c46eb41`, 114 bảng SQLite hiện có).

## 1. Kiến trúc & Công nghệ hiện tại
- **Frontend:** React 18, TypeScript 5.6, Vite 5, React Router 6, Tailwind v3 + hệ thống design token 3 tầng (`theme/tokens.css`, `frontend/src/styles/*`). Công cụ kiểm định bắt buộc: `audit:color` (WCAG 2.2 AA, 0 màu hardcode) và `audit:ui` (`impeccable_audit.mjs`).
- **Backend:** Node.js ESM (`backend/server_fallback.mjs` + `backend/teaching/routes.mjs`), chạy cả local HTTP và Vercel Serverless (`api/index.mjs`). **Không có WebSocket server thường trực** — realtime khi dạy phải dùng polling nhẹ theo trạng thái `LIVE`.
- **Database:** Dual adapter `backend/db/client.mjs` hỗ trợ cả **SQLite (`node:sqlite`)** và **PostgreSQL 18 (`pg`)**. Các hàm `ensureTeachingSchema`, `ensureMasterLmsSchema` hiện thoát sớm khi `db.isPg === true`, nên mọi thay đổi schema mới cần vừa có migration SQL (`035_*`), vừa có runtime idempotent helper `ensurePersonalTeachingSchema(db)` chạy an toàn trên cả SQLite và PostgreSQL.
- **Auth & Multi-tenant:** JWT HS256 (`24h`), Refresh Token Rotation (`90d`), đồng bộ multi-tab (`elearningClient.ts`), `tenants` + `user_tenant_memberships` (`X-Tenant-Id`). Media stream dùng HMAC `?st=` (`24h`).
- **Phát tài liệu & học liệu:** `BlockRenderer.tsx`, `DocumentInlineViewer.tsx` (preview DOCX/PPTX/XLSX/CSV/JSON/text), `InteractiveVideoPlayer.tsx`, `QuestionEditorFields.tsx`, `LessonStudioPage.tsx`. Upload tối đa `25 MB`.

## 2. Đánh giá tái sử dụng & Ràng buộc hiện tại

| Thành phần / Bảng thực tế | Trạng thái | Ràng buộc bắt buộc phát hiện | Chiến lược mở rộng |
| :--- | :--- | :--- | :--- |
| `users`, `auth_refresh_tokens`, `rbac_roles` | Tái sử dụng nguyên trạng | `POST /auth/register` mặc định khóa role `STUDENT`. | Bổ sung `account_type: 'PERSONAL_TEACHER'` khi tự đăng ký -> tạo user `INSTRUCTOR` + `PERSONAL` workspace, không tạo `tenant`/`department` giả. |
| `tenants`, `user_tenant_memberships` | Tái sử dụng nguyên trạng | Giả định mọi người dùng thuộc 1 trung tâm (`ten_default`). | Bổ sung lớp `workspaces` + `workspace_members` (loại `PERSONAL`, `TEAM`, `ORGANIZATION`). Mỗi tenant cũ tự map sang 1 `ORGANIZATION` workspace. |
| `courses`, `chapters` | Tái sử dụng cho chế độ Tổ chức | `courses.instructor_id`, `department_id`, `department_name` đều `NOT NULL`. `chapters.subject_class_id` là `NOT NULL`. | Không tạo course/chapter giả cho giáo viên cá nhân. Giữ nguyên cho luồng trung tâm. |
| `lessons` | Mở rộng | `lessons.chapter_id TEXT NOT NULL REFERENCES chapters(id)`. | Nới `chapter_id` thành `NULL` (SQLite rebuild an toàn + PG `DROP NOT NULL`), bổ sung cột `workspace_id`, `owner_user_id`, `is_standalone`, metadata thư viện (`folder_id`, `subject_label`, `topic_label`, `level_label`, `skills_json`, `tags_json`, `thumbnail_url`, `instructor_notes`, `is_favorite`, `usage_count`, `archived_at`). |
| `lesson_blocks`, `lesson_versions` | Tái sử dụng nguyên trạng | Khóa ngoại `lesson_id -> lessons(id)`. | Dùng lại 100% schema block `1.2` và snapshot `lesson_versions` cho cả bài giảng độc lập! |
| `sessions` | Mở rộng | `subject_class_id`, `scheduled_start_at`, `scheduled_end_at`, `confirmation_deadline_at`, `actual_start_at`, `actual_end_at` đều `NOT NULL`. | Nới nullable an toàn, bổ sung `workspace_id`, `owner_user_id`, `context_type` (`CLASS`/`STANDALONE`), `audience_type` (`INDIVIDUAL`/`GROUP`/`WORKSHOP`), `lifecycle_status` (`DRAFT`/`UNSCHEDULED`/`SCHEDULED`/`LIVE`/`COMPLETED`/`CANCELLED`), `student_group_id`, `join_code`, `join_policy`, `allow_guest`, `is_locked`, `post_session_access`, `active_content_item_id`, `meeting_url`, `notes`, `source_session_id`. |
| `session_lessons`, `session_plan_items` | Giữ nguyên cho trung tâm | Chỉ gắn `lesson_id` đơn giản, không có trạng thái giảng dạy từng mục hay hiển thị cho HV. | Bổ sung `session_content_items`, `session_content_progress`, `session_participants`, `session_invitations`, `session_notes`. |
| `lesson_progress`, `attendance_records` | Giữ nguyên cho lớp chính thức | `subject_class_id NOT NULL REFERENCES subject_classes(id)`. | Buổi học độc lập lưu tiến độ/điểm danh tại `session_content_progress` & `session_participants` — không làm gãy ràng buộc cũ. |
| `learning_events` | Giữ nguyên | Chỉ có `(idempotency_key, student_id, lesson_id, event_type, occurred_at)`. | Bổ sung bảng bằng chứng mở rộng `learning_activities` (không phụ thuộc `class_id`/`course_id`, hỗ trợ guest & multi-skill) dùng cho Learning Intelligence. |
| `learningIntelligence.mjs` | Mở rộng | Hardcode TOEIC L/R qua `courses` (`TOE101`/`TOE102`) và `class_id`. | Giữ nguyên 100% API TOEIC L/R hiện có; bổ sung engine phân tích đa ngữ cảnh theo `workspace_id`, `session_id`, `lesson_id`, `group_id`, `skill_tag` (có kiểm tra độ đầy đủ dữ liệu). |
| `AppLayout`, `Sidebar`, `TopHeader`, `navigationConfig.ts` | Mở rộng | Menu mới chỉ theo vai trò & tenant, chưa theo `workspace_type`. | Thêm `WorkspaceSwitcher` và nhánh menu riêng gọn gàng cho `PERSONAL` workspace. |
| `TeachingDashboard`, `StudentPages` | Mở rộng | Gắn với lớp/khóa trung tâm. | Khi ở `PERSONAL` workspace, hiển thị Dashboard hành động cá nhân (`Mở buổi ngay` ≤ 2 click). `/learn` bổ sung tham gia bằng mã, buổi học cá nhân, bài giảng được giao. |

## 3. Rủi ro migration & Biện pháp kiểm soát
1. **Rebuild bảng SQLite (`lessons`, `sessions`):** Chỉ chạy khi cột vẫn còn `notnull === 1`; bọc trong `BEGIN ... COMMIT` với `PRAGMA foreign_keys = OFF` và rollback nếu lỗi; sao chép đầy đủ **tất cả** cột hiện có.
2. **PostgreSQL 18:** Dùng migration `035_personal_teaching_workspaces_up.sql` chỉ `ADD COLUMN IF NOT EXISTS`, `ALTER COLUMN ... DROP NOT NULL`, `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS` — hoàn toàn idempotent và không khóa dữ liệu lâu.
3. **Bảo toàn dữ liệu lịch sử & Regression:** Mọi query hiện tại của trung tâm vẫn chạy đúng vì dữ liệu cũ giữ nguyên `chapter_id IS NOT NULL`, `context_type = 'CLASS'`, `subject_class_id IS NOT NULL`.
4. **Cách ly đa workspace (Anti-IDOR):** Mọi endpoint `/api/v1/teaching/personal/*` xác thực `workspace_id` + quyền thành viên/sở hữu tại backend; tuyệt đối không chấp nhận dữ liệu từ workspace khác qua đổi ID URL.
5. **Realtime trên Vercel Serverless:** Không cài WebSocket daemon; dùng polling thông minh `2.5–3s` khi buổi đang `LIVE` và tạm dừng khi tab bị ẩn (`document.visibilityState === 'hidden'`).
