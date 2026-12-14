# 03. Thiết kế Cơ sở Dữ liệu & Chiến lược Migration (`031+`)

> **Trạng thái tài liệu:** **16 BẢNG PHASE 1, PHASE 2 & PHASE 5 ĐÃ TRIỂN KHAI & KIỂM CHỨNG** gồm 11 bảng Phase 1 (`031_...`), 3 bảng Phase 2 (`032_...`) và 2 bảng Phase 5 (`adaptive_practice_sessions`, `adaptive_practice_session_items`) qua [033_learning_intelligence_phase5_adaptive_practice_up.sql](file:///d:/LMS%20elearning/database/migrations/033_learning_intelligence_phase5_adaptive_practice_up.sql) / `_down.sql` trên PostgreSQL 18 và [trainingLifecycleSchema.mjs](file:///d:/LMS%20elearning/backend/teaching/trainingLifecycleSchema.mjs) cho SQLite.

---

## 1. Nguyên tắc Tương thích Kép (PostgreSQL 18 + SQLite) & Cô lập Multi-Center

- **Số thứ tự Migration Phase 1:** Tiếp nối `030_short_term_outcomes_evaluation` là **`031_learning_intelligence_phase1_foundation_up.sql`** và **`031_learning_intelligence_phase1_foundation_down.sql`** trong [database/migrations/](file:///d:/LMS%20elearning/database/migrations), kèm hàm `ensureLearningIntelligenceSchema(db)` trong [trainingLifecycleSchema.mjs](file:///d:/LMS%20elearning/backend/teaching/trainingLifecycleSchema.mjs) cho SQLite fallback. Không sửa `shared_content_blocks` ngoài phạm vi.
- **Tính Idempotent & Seed an toàn:** Mọi câu lệnh DDL/seed dùng `CREATE TABLE IF NOT EXISTS`, `CREATE UNIQUE INDEX IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `ON CONFLICT DO NOTHING` (không `DO UPDATE` ghi đè dữ liệu người dùng sửa).
- **Cô lập Deployment & Multi-Center ngay từ ngày đầu:** Tất cả bảng mới mang cặp định danh **`deployment_key`** và **`tenant_key`** (mặc định `'default'`, resolve ở server, không tin client).

---

## 2. Danh mục 11 Bảng Phase 1 (Các bảng Model/Mastery/Practice lùi sang Phase 2–5)

| # | Tên bảng | Vai trò chính | Phase |
|---|---|---|---|
| 1 | `knowledge_taxonomies` | Danh mục kiến thức độc lập theo lĩnh vực & phiên bản (VD: `ENG_CORE` v1.0). | Phase 1 |
| 2 | `knowledge_components` | Đơn vị kiến thức dạng cây (`parent_id`), `stable_key`, `kc_kind` (`GROUP|THEORY|SKILL|PRACTICAL|APPLICATION`), `is_assessable`. | Phase 1 |
| 3 | `knowledge_relations` | Quan hệ `PREREQUISITE | RELATED | EQUIVALENT | PART_OF | SUPPORTS_OUTCOME` (cầu nối tư vấn tới `course_clos`). | Phase 1 |
| 4 | `mastery_profiles` | Danh tính Hồ sơ đánh giá (`SYSTEM|CUSTOM`, `domain_code`, `distribution_scope`, `status`). | Phase 1 |
| 5 | `mastery_profile_versions` | Phiên bản Profile (`DRAFT|RESEARCH|PUBLISHED|DEPRECATED|ARCHIVED`), tham chiếu `taxonomy_id` + `included_kc_stable_keys_json` + 6 JSON policy (`dimensions_schema_json`, `evidence_policy_json`...). | Phase 1 |
| 6 | `mastery_profile_entitlements` | Quyền cấp/tạm ngưng/thu hồi (`GRANTED|SUSPENDED|REVOKED`) cho `tenant_key`. | Phase 1 |
| 7 | `mastery_config_bindings` | Gán cấu hình kế thừa 5 cấp (`SYSTEM|TENANT|CURRICULUM|COURSE|CLASS`), hỗ trợ `INHERIT|CUSTOM|DISABLED`, `emergency_disabled`, `mandatory_locks_json`. | Phase 1 |
| 8 | `class_li_config_snapshots` | **Effective Configuration Snapshot** ghim phiên bản Profile/Taxonomy theo từng lớp môn học (`snapshot_number`, `upgraded_from_snapshot_id`). | Phase 1 |
| 9 | `knowledge_mappings` | Ánh xạ `QUESTION`, `QUESTION_CHILD`, `LESSON` theo `profile_version_id` & `target_content_version`; cho phép gắn trên câu `OFFICIAL`. | Phase 1 |
| 10 | `learning_interactions` | Kho sự kiện học tập append-only (`idempotency_key UNIQUE`, `root_interaction_id`, `grading_revision`, `is_effective_revision`, `response_status`, `grading_status`, `mapping_status`, `policy_eligibility`, `bundle_id`, `child_question_id`, `data_origin`). | Phase 1 |
| 11 | `mastery_processing_jobs` | SQL Outbox bền vững có `lease_owner`, `leased_until`, `sequence_key`, exponential backoff, `DEAD_LETTER`. | Phase 1 |
| 12 | `mastery_model_versions` | Danh mục phiên bản mô hình (`BKT`, `EVIDENCE`, `DKT`, `EXTERNAL`), `license_scope`, `allow_production`, `is_calibrated`, `parameters_json`. | Phase 2 |
| 13 | `student_model_states` | Trạng thái mô hình Markov / thống kê đa chiều (`state_json`, `dimension_stats_json`, `last_occurred_at`, `last_replayed_at`) cô lập theo `(student_id, profile_id, model_version_id)`. | Phase 2 |
| 14 | `student_mastery_states` | Trạng thái năng lực từng KC cho truy vấn nhanh (`metric_type`, `metric_value`, `prediction_status`, `mastery_level_code`, `secondary_diagnostics_json`). | Phase 2 |
| 15 | `adaptive_practice_sessions` | Phiên kiểm tra đầu vào (`DIAGNOSTIC`) & luyện tập thích ứng (`PRACTICE`), lưu `baseline_summary_json`, `result_summary_json` (before/after). | Phase 5 |
| 16 | `adaptive_practice_session_items` | Từng câu hỏi trong phiên luyện tập (`question_snapshot_json`, `prior_answer_revealed`, `answer_revealed`, `response_time_ms`, chấm điểm backend). | Phase 5 |

---

## 3. Đặc tả JSON Schema Chính sách trên `mastery_profile_versions`

1. **`dimensions_schema_json`:** Mảng định nghĩa các chiều phân loại động, VD TOEIC:
   ```json
   [
     {
       "key": "exam_part",
       "label": "Phần thi TOEIC",
       "required_on_mapping": false,
       "values": [
         { "code": "PART_1", "label": "Part 1 · Photographs", "group": "LISTENING", "full_test_count": 6 },
         { "code": "PART_2", "label": "Part 2 · Question-Response", "group": "LISTENING", "full_test_count": 25 }
       ]
     }
   ]
   ```
2. **`evidence_policy_json`:** `{ "accepted_source_types": ["QUIZ_BLOCK","VIDEO_MARKER","CLASS_EXAM","CLASS_ASSIGNMENT","ADAPTIVE_PRACTICE","DIAGNOSTIC"], "first_attempt_only_for_dkt": true, "exclude_after_answer_revealed": true, "exclude_with_hint": true, "treat_exam_omitted_as_incorrect": false, "require_graded_status": true }`
3. **`mastery_policy_json`:** `{ "min_evidence_preliminary": 1, "min_evidence_confident": 3, "levels": [ { "code": "NOT_MASTERED", "label": "Chưa thành thạo", "max_exclusive": 0.40 }, { "code": "DEVELOPING", "label": "Đang phát triển", "max_exclusive": 0.60 }, { "code": "BASIC", "label": "Đạt cơ bản", "max_exclusive": 0.80 }, { "code": "PROFICIENT", "label": "Thành thạo", "max_exclusive": 0.90 }, { "code": "ADVANCED", "label": "Thành thạo cao", "max_exclusive": 1.01 } ] }`
4. **`aggregation_policy_json`:** `{ "rule": "EVIDENCE_WEIGHTED_MEAN", "ignore_insufficient_data": true, "allow_cross_metric_merge": false, "groups": [...] }`
5. **`display_config_json`:** Quy định cách nhóm kỹ năng / Part trên Dashboard giảng viên & tab *Năng lực học tập* học viên (sinh động từ config, không hard-code TOEIC).
6. **`recommendation_policy_json`:** `{ "max_recommended_lessons": 5, "default_practice_size": 10, "difficulty_strategy": "TARGET_ZONE", "allow_unmapped_fallback": false }`.

---

## 4. Backup, Rollback & Tương thích Ngược

- **Trước khi chạy `031_up.sql`:** Chụp dữ liệu hiện hành bằng `node scripts/backup-restore-pg.mjs backup` và sao lưu file SQLite local nếu đang dùng.
- **Rollback (`031_..._down.sql`):** Xóa 11 bảng Phase 1 theo thứ tự nghịch đảo phụ thuộc FK (`mastery_processing_jobs` → `learning_interactions` → `knowledge_mappings` → `class_li_config_snapshots` → `mastery_config_bindings` → `mastery_profile_entitlements` → `mastery_profile_versions` → `mastery_profiles` → `knowledge_relations` → `knowledge_components` → `knowledge_taxonomies`) và xóa bản ghi `031_learning_intelligence_phase1_foundation` khỏi `schema_migrations`. Không chạm vào bất kỳ bảng nào thuộc `000..030`.
- **Chi phí bằng 0 cho môn chưa bật:** Tại thời điểm nộp bài, Evidence Processor kiểm tra cờ kích hoạt hiệu lực qua cache/index bảng `mastery_config_bindings`; nếu chưa bật, bỏ qua ngay trong < 1 ms và không sinh bản ghi nào.
