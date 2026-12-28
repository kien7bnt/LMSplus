# 08. Kế hoạch di trú dữ liệu (Migration Plan)

## 1. Nguyên tắc an toàn
- **100% additive**: Không xóa, không ghi đè, không reset bảng hay dữ liệu trung tâm hiện hữu.
- Hỗ trợ đồng thời **SQLite** (`node:sqlite`) và **PostgreSQL 18** (`pg`).
- Idempotent: có thể chạy nhiều lần không phát sinh lỗi hay bản ghi trùng.

## 2. File migration & bootstrap
- `database/migrations/035_personal_teaching_workspaces_up.sql`
- `database/migrations/035_personal_teaching_workspaces_down.sql`
- `backend/personal/schema.mjs` (`ensurePersonalTeachingSchema(db)` gọi tự động khi backend khởi động).

## 3. Các thay đổi schema chính
1. Tạo 16 bảng mới:
   `workspaces`, `workspace_members`, `lesson_folders`, `lesson_collections`, `lesson_collection_items`, `lesson_shares`, `teacher_student_relationships`, `student_groups`, `student_group_members`, `session_content_items`, `session_participants`, `session_invitations`, `session_content_progress`, `session_notes`, `learning_activities`, `direct_assignments`.
2. Nới ràng buộc `NOT NULL` an toàn:
   - `lessons.chapter_id`
   - `sessions.subject_class_id`, `scheduled_start_at`, `scheduled_end_at`, `confirmation_deadline_at`, `actual_start_at`, `actual_end_at`
   - Trên SQLite: chỉ rebuild trong transaction khi `PRAGMA table_info(...)` phát hiện cột vẫn `notnull = 1`, đồng thời giữ lại toàn bộ index hiện có.
   - Trên PostgreSQL: `ALTER TABLE ... ALTER COLUMN ... DROP NOT NULL`.
3. Bổ sung cột mở rộng nullable/có giá trị mặc định trên `lessons` (`workspace_id`, `owner_user_id`, `is_standalone`, `folder_id`, `subject_label`, `topic_label`, `level_label`, `skills_json`, `tags_json`, `thumbnail_url`, `instructor_notes`, `is_favorite`, `usage_count`, `archived_at`) và `sessions` (`workspace_id`, `owner_user_id`, `context_type`, `audience_type`, `lifecycle_status`, `student_group_id`, `join_code`, `join_policy`, `allow_guest`, `is_locked`, `post_session_access`, `post_session_access_until`, `duration_minutes`, `active_content_item_id`, `meeting_url`, `notes`, `source_session_id`).
4. Backfill idempotent: mỗi `tenant` hiện hữu tạo 1 bản ghi `ORGANIZATION` workspace (`ws_org_<tenant_id>`).

## 4. Rollback
Dùng `035_personal_teaching_workspaces_down.sql` chỉ khi chắc chắn chưa có dữ liệu cá nhân cần giữ. Luôn backup database trước khi chạy migration trên môi trường production.
