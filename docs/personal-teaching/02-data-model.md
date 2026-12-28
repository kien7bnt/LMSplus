# 02 — Mô hình dữ liệu & Migration (Data Model & ERD)

## 1. Sơ đồ quan hệ tổng thể (ERD)

```mermaid
erDiagram
    users ||--o{ workspaces : "sở hữu (PERSONAL)"
    users ||--o{ workspace_members : "tham gia"
    workspaces ||--o{ workspace_members : "gồm"
    tenants ||--o| workspaces : "ánh xạ (ORGANIZATION)"

    workspaces ||--o{ lesson_folders : "phân loại"
    workspaces ||--o{ lesson_collections : "bộ sưu tập"
    lesson_collections ||--o{ lesson_collection_items : "gồm"
    lessons ||--o{ lesson_collection_items : "thuộc"
    workspaces ||--o{ lessons : "sở hữu (standalone)"
    lesson_folders ||--o{ lessons : "chứa"
    lessons ||--o{ lesson_blocks : "nội dung khối"
    lessons ||--o{ lesson_versions : "snapshot phiên bản"
    lessons ||--o{ lesson_shares : "chia sẻ"

    workspaces ||--o{ teacher_student_relationships : "quản lý HV"
    users ||--o{ teacher_student_relationships : "liên kết tài khoản"
    workspaces ||--o{ student_groups : "nhóm HV"
    student_groups ||--o{ student_group_members : "thành viên"

    workspaces ||--o{ sessions : "sở hữu (standalone)"
    student_groups ||--o{ sessions : "gắn nhóm"
    sessions ||--o{ session_content_items : "kế hoạch nội dung"
    lessons ||--o{ session_content_items : "tái sử dụng"
    sessions ||--o{ session_participants : "người tham gia/điểm danh"
    sessions ||--o{ session_invitations : "lời mời/link"
    sessions ||--o{ session_notes : "ghi chú"
    session_content_items ||--o{ session_content_progress : "tiến độ & kết quả từng buổi"
    workspaces ||--o{ learning_activities : "bằng chứng LI đa ngữ cảnh"
```

## 2. Bảng mới (100% Additive)

1. **`workspaces`**: `id`, `workspace_type` (`PERSONAL|TEAM|ORGANIZATION`), `name`, `slug`, `owner_user_id`, `tenant_id`, `settings_json`, `is_active`, `created_at`, `updated_at`.
2. **`workspace_members`**: `id`, `workspace_id`, `user_id`, `member_role` (`OWNER|ADMIN|TEACHER|ASSISTANT|MEMBER`), `is_active`, `created_at`, `updated_at`. UNIQUE `(workspace_id, user_id)`.
3. **`lesson_folders`**: `id`, `workspace_id`, `parent_id`, `name`, `sort_order`, `created_at`, `updated_at`.
4. **`lesson_collections`** & **`lesson_collection_items`**: nhóm bài giảng theo bộ sưu tập/chủ đề tùy biến.
5. **`lesson_shares`**: `id`, `lesson_id`, `workspace_id`, `target_type` (`USER|WORKSPACE|GROUP|PUBLIC_LINK`), `target_id`, `permission` (`VIEW|USE|EDIT`), `created_by`, `created_at`.
6. **`teacher_student_relationships`**: `id`, `workspace_id`, `teacher_id`, `student_id` (nullable khi mới thêm email chưa có TK), `display_name`, `email`, `phone`, `tags_json`, `private_notes`, `status` (`ACTIVE|ARCHIVED`), `created_at`, `updated_at`.
7. **`student_groups`** & **`student_group_members`**: nhóm học viên độc lập với khóa/lớp; UNIQUE `(group_id, member_key)`.
8. **`session_content_items`**: kế hoạch nội dung từng buổi học (`lesson_id`, `lesson_version_number`, `item_type`, `title`, `duration_minutes`, `sort_order`, `teaching_status`, `visibility_status`, `teacher_note`, `content_json`, `moved_from_session_id`).
9. **`session_participants`**: người tham gia thực tế (`user_id` hoặc `guest_id`, `display_name`, `join_method`, `status`, `attendance_status`, `is_online`, `joined_at`, `last_seen_at`, `left_at`, `linked_user_id`).
10. **`session_invitations`**: link/mã mời riêng (`invite_token`, `target_email`, `target_user_id`, `status`, `expires_at`).
11. **`session_content_progress`**: kết quả/tiến độ **tách biệt theo từng buổi & từng lần học** (không ghi đè khi tái sử dụng bài giảng ở buổi khác!).
12. **`session_notes`**: ghi chú riêng giáo viên (`PRIVATE_TEACHER`) hoặc tóm tắt chia sẻ học viên (`SHARED_SUMMARY`).
13. **`learning_activities`**: kho bằng chứng hoạt động học tập đa ngữ cảnh (`workspace_id`, `session_id`, `content_item_id`, `lesson_id`, `lesson_version_number`, `student_group_id`, `user_id`, `guest_id`, `subject_tag`, `skill_tag`, `topic_tag`, `activity_type`, `question_ref`, `is_correct`, `score`, `max_score`, `time_spent_sec`, `metadata_json`, `occurred_at`).
14. **`direct_assignments`**: giao bài giảng / bài tập trực tiếp cho học viên hoặc nhóm ngoài lớp chính thức (`workspace_id`, `teacher_id`, `target_type`, `target_id`, `lesson_id`, `lesson_version_number`, `title`, `instructions`, `due_at`, `access_policy`, `status`).

## 3. Bảng hiện hữu được mở rộng (không tạo trùng)
- **`lessons`**: nới `chapter_id` NULL + thêm `workspace_id`, `owner_user_id`, `is_standalone`, `folder_id`, `subject_label`, `topic_label`, `level_label`, `skills_json`, `tags_json`, `thumbnail_url`, `instructor_notes`, `is_favorite`, `usage_count`, `archived_at`.
- **`sessions`**: nới nullable cho `subject_class_id`, `scheduled_start_at`, `scheduled_end_at`, `confirmation_deadline_at`, `actual_start_at`, `actual_end_at` + thêm `workspace_id`, `owner_user_id`, `context_type`, `audience_type`, `lifecycle_status`, `student_group_id`, `join_code`, `join_policy`, `allow_guest`, `is_locked`, `post_session_access`, `post_session_access_until`, `duration_minutes`, `active_content_item_id`, `meeting_url`, `notes`, `source_session_id`.

## 4. Migration & Rollback
- File migration: `database/migrations/035_personal_teaching_workspaces_up.sql` & `_down.sql`.
- Backfill tự động an toàn (idempotent): tạo `ORGANIZATION` workspace tương ứng mỗi `tenants` đang có và gán `workspace_id` mặc định cho các bản ghi `lessons`/`sessions` hiện hữu khi trống.
- Rollback chỉ xóa bảng mới nếu được yêu cầu chủ đích; không phá hủy bảng gốc hay dữ liệu trung tâm.
