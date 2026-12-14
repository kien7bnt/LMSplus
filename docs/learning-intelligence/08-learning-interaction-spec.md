# 08. Đặc tả Dữ liệu Tương tác Học tập (`learning_interactions`) & SQL Outbox

> [!NOTE]
> **Trạng thái tài liệu:** ĐÃ TRIỂN KHAI & KIỂM CHỨNG PHASE 1 trong [interactionCollector.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/interactionCollector.mjs), [outboxService.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/outboxService.mjs) và Migration `031`.

---

## 1. Cấu trúc Bảng `learning_interactions` (Append-Only)

Bảng lưu trữ minh chứng chi tiết ở mức **từng câu hỏi hoặc từng câu con (`QUESTION_GROUP`)**, dùng chung cho mọi lĩnh vực (`schema_version = 1`):

- **Định danh & Cô lập:** `id`, `schema_version`, `deployment_key`, `tenant_key`, `idempotency_key` (`UNIQUE`).
- **Chuỗi phiên bản chấm điểm (Revision Chain):**
  - `root_interaction_id`: định danh bất biến của lượt làm câu hỏi gốc.
  - `supersedes_interaction_id` & `superseded_by_interaction_id`: liên kết hai chiều giữa bản ghi cũ và bản ghi mới.
  - `grading_revision` (`1, 2, 3...`), `is_effective_revision` (`1` chỉ cho bản ghi hiệu lực cuối cùng), `revision_reason`.
- **Ngữ cảnh đào tạo & cấu hình hiệu lực:** `student_id`, `department_id`, `cohort_id`, `curriculum_id`, `curriculum_version_id`, `course_id`, `course_version_id`, `subject_class_id`, `class_config_snapshot_id`, `profile_id`, `profile_version_id`, `taxonomy_id`.
- **Nguồn phát sinh & định danh câu hỏi:** `source_type` (`VIDEO_QUIZ | LESSON_QUIZ | EXAM | ASSIGNMENT`), `assessment_id`, `attempt_id`, `attempt_number`, `question_id`, `bank_question_id`, `question_version`, `bundle_id`, `child_question_id`, `content_snapshot_id`.
- **Ánh xạ kiến thức tại thời điểm thu thập:** `mapping_status` (`MAPPED | UNMAPPED`), `primary_kc_id`, `primary_kc_stable_key`, `related_kc_ids_json`, `mapping_version`, `mapping_snapshot_json`, `dimensions_json`.
- **Minh chứng & trạng thái chính sách:** `evidence_type`, `response_status` (`ANSWERED | SKIPPED`), `grading_status` (`GRADED | UNGRADED | INVALIDATED | SUPERSEDED`), `policy_eligibility` (`ELIGIBLE | EXCLUDED_UNGRADED | EXCLUDED_SKIPPED | EXCLUDED_UNMAPPED | EXCLUDED_REVEALED | EXCLUDED_RETRY | EXCLUDED_HINT | EXCLUDED_SOURCE | SUPERSEDED | INVALIDATED`), `is_correct` (`NULL | 0 | 1`), `earned_points`, `max_points`.
- **Ngữ cảnh trả lời thực tế (không bịa dữ liệu thiếu):** `difficulty`, `bloom_level`, `response_time_ms` (`NULL` nếu LMS chưa đo từng câu), `answer_revealed`, `hint_count`, `sequence_index`, `sequence_source` (`REALTIME_SUBMIT | QUIZ_ITEM_ORDER | EXAM_QUESTION_ORDER | ASSIGNMENT_ITEM_ORDER`), `data_origin` (`LIVE`), `occurred_at`, `recorded_at`.

---

## 2. 4 Điểm Thu thập Tích hợp Phía Backend

Mọi sự kiện được ghi nhận trực tiếp ở backend **sau khi chấm điểm hợp lệ** (tuyệt đối không tin kết quả đúng/sai do frontend gửi):

| Nguồn (`source_type`) | Hàm tích hợp trong source LMS+ | Đặc tả ánh xạ & chấm điểm |
|---|---|---|
| `VIDEO_QUIZ` | `submitVideoMarkerAnswer()` ([studio.mjs](file:///d:/LMS%20elearning/backend/teaching/studio.mjs)) | Truyền `sequence_source = 'REALTIME_SUBMIT'`, chống gửi trùng `idempotency_key`, phát hiện `answer_revealed` từ các lần thử trước. |
| `LESSON_QUIZ` | `submitStandaloneQuizBlock()` ([studio.mjs](file:///d:/LMS%20elearning/backend/teaching/studio.mjs)) | Bảo toàn `bank_question_id`, hỗ trợ chấm câu con (`child_grades`), sửa lỗi gán cứng `GRADED` khi có câu `SHORT_ANSWER` -> chuyển `PENDING_REVIEW` (`UNGRADED`). |
| `EXAM` | `finalizeExamAttempt()`, `POST /exam-attempts/:attemptId/grade`, `POST /appeals/:appealId/review` ([assessmentsAndAssignments.mjs](file:///d:/LMS%20elearning/backend/teaching/assessmentsAndAssignments.mjs)) | Thu thập cả câu tự động, câu con chùm, câu bỏ trống (`SKIPPED`) và câu chờ chấm (`UNGRADED`); tự sinh revision mới khi giảng viên chấm lại hoặc duyệt phúc khảo. |
| `ASSIGNMENT` | `upsertStudentAssignmentSubmission()`, `POST /assignments/:id/submissions/:subId/grade`, `POST /appeals/:appealId/review` ([assessmentsAndAssignments.mjs](file:///d:/LMS%20elearning/backend/teaching/assessmentsAndAssignments.mjs)) | Hỗ trợ đủ 8 dạng câu hỏi sau khi vá `sanitizeAssignmentAnswers` (bao gồm `FILL_BLANK`, `ORDERING`, `MATCHING`, `QUESTION_GROUP`). |

### Quy tắc bất biến đối với `QUESTION_GROUP` & Tránh nhân bản
- Với câu hỏi chùm (`QUESTION_GROUP`), hệ thống duyệt `spec.child_questions` và phát sinh **đúng 1 bản ghi cho mỗi câu con** (gắn `bundle_id = questionId`, `child_question_id = cq.id`). **Không bao giờ** phát sinh bản ghi tổng hợp cho câu cha.
- Một lượt trả lời gắn 1 `primary_kc_id` và danh sách `related_kc_ids_json`: **không nhân bản** 1 lượt trả lời thành nhiều hàng `learning_interactions` độc lập theo số lượng kiến thức phụ.

---

## 3. Luồng Chấm lại, Phúc khảo & Backfill An toàn

1. **Khởi tạo (`INITIAL`):** Tạo bản ghi `grading_revision = 1`, `is_effective_revision = 1`, `idempotency_key` xác định (`{dep}:{ten}:{source}:{attempt}:{itemKey}:rev1`). Nếu trùng `idempotency_key`, bỏ qua idempotent.
2. **Chấm lại / Phúc khảo (`REGRADE`):**
   - Tìm bản ghi `is_effective_revision = 1` hiện tại; nếu kết quả (`grading_status`, `is_correct`, `earned_points`) không đổi thì trả `UNCHANGED`.
   - Nếu có thay đổi: đánh dấu bản ghi cũ `is_effective_revision = 0`, `grading_status = 'SUPERSEDED'`, trỏ `superseded_by_interaction_id` tới ID mới; chèn bản ghi `grading_revision = old + 1`, `supersedes_interaction_id = old.id`, giữ nguyên `root_interaction_id`.
3. **Backfill ánh xạ muộn (`backfillUnmappedInteractions`):**
   - Chỉ áp dụng cho các bản ghi `mapping_status = 'UNMAPPED'` khi tìm thấy bản ánh xạ `CONFIRMED` khớp đúng `profile_version_id`, `target_id/child_question_id` và `target_content_version` (`question_version`).
   - Giữ nguyên `row.grading_status` (câu `UNGRADED` vẫn giữ `UNGRADED` + `EXCLUDED_UNGRADED`) và tạo revision kế tiếp trong chuỗi append-only mà không sửa đè lịch sử.

---

## 4. SQL Transactional Outbox (`mastery_processing_jobs`)

- Mỗi khi sinh interaction mới, regrade revision hoặc backfill mapping, collector/mapping đẩy bản ghi job tương ứng vào `mastery_processing_jobs` (`INTERACTION_CAPTURED | REVISION_INVALIDATION | BACKFILL_APPLIED`, `sequence_key = deployment:tenant:student:profile`).
- `leaseAndProcessOutboxJobs()` xử lý tối ưu cho kiến trúc Serverless:
  - Dùng `lease_owner` và `leased_until` để cấp khóa tạm thời, tự động thu hồi job hết hạn lease.
  - Kiểm soát thứ tự **FIFO theo `sequence_key`**: bỏ qua job sau nếu job trước cùng cặp `(student_id, profile_id)` còn đang `PENDING`, `LEASED`, `RETRY_WAIT` hoặc `DEAD_LETTER`.
  - Hỗ trợ retry với backoff theo cấp số (`30s * 2^(attempt-1)`), chuyển `DEAD_LETTER` khi vượt `max_attempts = 5`, và cho phép quản trị viên bấm thử lại thủ công (`POST /learning-intelligence/jobs/:id/retry`).
