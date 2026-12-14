# 04. Đặc tả API Nghiệp vụ (Node.js) & API Nội bộ AI Service

> [!NOTE]
> **Trạng thái tài liệu:** **API PHASE 1 – PHASE 4 ĐÃ TRIỂN KHAI & KIỂM CHỨNG** qua [routes.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/routes.mjs), [aggregationService.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/aggregationService.mjs) và Dịch vụ AI Python nội bộ [ai-service/app/main.py](file:///d:/LMS%20elearning/ai-service/app/main.py) (gồm Taxonomies, Profiles, Config Resolver + Snapshot, Knowledge Mapping, Outbox, Provider & Model Registry, Router Preview, AI Service Artifacts Discovery, Shadow Evaluation và Bộ API Mastery Analytics Phase 4 chuẩn hóa 5 trạng thái dữ liệu, drill-down minh chứng & cô lập RBAC/HMAC). Chỉ còn **Adaptive Practice APIs** thuộc phạm vi Phase 5 chưa triển khai.

---

## 1. Mở rộng Phân quyền RBAC (Không lộ keycode ra UI / Lỗi HTTP)

Tận dụng hệ thống RBAC trong [rbacService.mjs](file:///d:/LMS%20elearning/backend/users/rbacService.mjs) và [scope.mjs](file:///d:/LMS%20elearning/backend/teaching/scope.mjs) (`hasRbacPermission`, `requireRbacPermission`). Bổ sung nhóm thứ 7 `intelligence` (**Học tập thông minh & Phân tích năng lực**, nâng tổng số quyền từ 28 lên **32 quyền**):

| Key quyền nội bộ | Nhãn hiển thị UI | Mặc định gán cho |
|---|---|---|
| `li.profiles.manage` | Quản lý Hồ sơ đánh giá & Danh mục kiến thức hệ thống | `SUPER_ADMIN`, `ADMIN` |
| `li.config.manage` | Cấu hình Học tập thông minh cho chương trình, môn học & lớp | `SUPER_ADMIN`, `ADMIN`, `ACADEMIC_STAFF`, `HEAD_OF_DEPARTMENT` |
| `li.mapping.manage` | Ánh xạ đơn vị kiến thức cho câu hỏi & bài học | `SUPER_ADMIN`, `ADMIN`, `ACADEMIC_STAFF`, `HEAD_OF_DEPARTMENT`, `INSTRUCTOR` |
| `li.analytics.view` | Xem cấu hình & dữ liệu minh chứng học tập thông minh | `SUPER_ADMIN`, `ADMIN`, `ACADEMIC_STAFF`, `HEAD_OF_DEPARTMENT`, `INSTRUCTOR`, `TEACHING_ASSISTANT` |

- Học viên dùng quyền `learn.portal.access` kết hợp kiểm tra ghi danh thực tế; **tuyệt đối không tin `tenant_key` / `deployment_key` / `student_id` do client gửi**.
- Toàn bộ thông báo lỗi `403` trả câu tiếng Việt thuần nghiệp vụ, tuyệt đối không chứa tên key quyền hay key vai trò.

---

## 2. Business API trên Node.js ESM (`/api/v1/teaching/*`)

### 2.1. Knowledge Taxonomies, Mastery Profiles & Entitlements (Phase 1)
| Method | Path | Quyền & Scope | Chức năng |
|---|---|---|---|
| `GET` / `POST` | `/learning-intelligence/taxonomies` | `li.profiles.manage` / `li.config.manage` | Danh sách / Tạo Knowledge Taxonomy (`ENG_CORE`, custom domain). |
| `GET` / `PATCH` | `/learning-intelligence/taxonomies/:id` | `li.profiles.manage` / `li.config.manage` | Chi tiết cây KC + relations / Cập nhật bản `DRAFT`. |
| `POST` | `/learning-intelligence/taxonomies/:id/versions` | `li.profiles.manage` | Nhân bản lên phiên bản taxonomy nháp mới. |
| `POST` | `/learning-intelligence/taxonomies/:id/publish` | `li.profiles.manage` | Phát hành phiên bản taxonomy (`DRAFT -> PUBLISHED`). |
| `POST` / `PATCH` / `DELETE` | `/learning-intelligence/taxonomies/:id/components(/:kcId)` | `li.profiles.manage` | Thêm/sửa/xóa Knowledge Component trên bản `DRAFT` (giữ `stable_key`). |
| `GET` / `POST` | `/learning-intelligence/profiles` | `li.profiles.manage` / `li.config.manage` | Danh sách / Tạo Mastery Profile (kèm `profile_version` v1.0). |
| `GET` | `/learning-intelligence/profiles/:id` | `li.profiles.manage` / `li.config.manage` | Chi tiết Profile, các phiên bản, dimensions, policies & entitlements. |
| `POST` | `/learning-intelligence/profiles/:id/duplicate` | `li.profiles.manage` | Sao chép sang Profile mới. |
| `POST` | `/learning-intelligence/profiles/:id/versions` | `li.profiles.manage` | Tạo bản nháp phiên bản Profile mới. |
| `PUT` | `/learning-intelligence/profile-versions/:verId` | `li.profiles.manage` | Sửa bản `DRAFT` (chặn sửa bản `PUBLISHED` -> `409 VERSION_IMMUTABLE`). |
| `POST` | `/learning-intelligence/profile-versions/:verId/publish` & `/deprecate` | `li.profiles.manage` | Phát hành / Ngừng dùng phiên bản Profile. |
| `PUT` | `/learning-intelligence/profiles/:id/entitlements` | `li.profiles.manage` | Cấp/tạm ngưng/thu hồi quyền sử dụng Profile theo `tenant_key`. |

### 2.2. Config Inheritance Resolver & Class Configuration Snapshots (Phase 1)
| Method | Path | Quyền & Scope | Chức năng |
|---|---|---|---|
| `GET` | `/learning-intelligence/config/effective` | `li.config.manage` hoặc xem môn/lớp | Query `?scope_type=...&scope_id=...&curriculum_id=...&cohort_id=...` → chạy Config Resolver 5 cấp + phát hiện môn thuộc nhiều khung CT. |
| `PUT` | `/learning-intelligence/config/bindings` | `li.config.manage` + `assertDepartmentScope` | Lưu `mastery_config_bindings` (`INHERIT|CUSTOM|DISABLED`), `emergency_disabled`, `mandatory_locks`. |
| `DELETE` | `/learning-intelligence/config/bindings/:scopeType/:scopeId` | `li.config.manage` + `assertDepartmentScope` | Khôi phục cấu hình kế thừa từ cấp trên. |
| `GET` | `/courses/:courseId/learning-intelligence` | `canViewCourse` | Tổng hợp cấu hình hiệu lực của môn, ngữ cảnh khung CT, độ phủ mapping & danh sách snapshot các lớp. |
| `GET` | `/classes/:classId/learning-intelligence/snapshot` | `canViewCourse` / lớp | Xem Effective Configuration Snapshot đang ghim tại lớp môn học. |
| `POST` | `/classes/:classId/learning-intelligence/pin-snapshot` & `/upgrade-snapshot` | `li.config.manage` | Ghim snapshot lần đầu hoặc nâng cấp phiên bản Profile cho lớp có kiểm soát. |

### 2.3. Knowledge Mapping, Backfill & SQL Outbox Audit (Phase 1)
| Method | Path | Quyền & Scope | Chức năng |
|---|---|---|---|
| `GET` / `PUT` | `/banks/questions/:id/knowledge-mapping` | `canViewCourse` / `li.mapping.manage` + `canEditCourseDraft` | Đọc/lưu ánh xạ cho câu hỏi đơn & từng câu con `QUESTION_GROUP`, áp dụng cả trên câu `OFFICIAL`. |
| `POST` | `/banks/questions/bulk-knowledge-mapping` | `li.mapping.manage` + `canEditCourseDraft` | Gắn hàng loạt KC / chiều phân loại tối đa 100 câu (cả `OFFICIAL`). |
| `GET` / `PUT` | `/lessons/:lessonId/knowledge-mapping` | `canViewCourse` / `li.mapping.manage` + `canEditCourseDraft` | Gắn/xem danh sách KC mục tiêu của bài học. |
| `GET` / `POST` | `/courses/:courseId/knowledge-mappings/export` & `/import` | `li.mapping.manage` | Xuất/nhập ánh xạ kiến thức theo định dạng JSON chuẩn. |
| `POST` | `/courses/:courseId/learning-intelligence/backfill-unmapped` | `li.config.manage` | Tạo revision mới gắn KC cho các `learning_interactions` đang `UNMAPPED` khi khớp đúng `profile_version_id` & `target_content_version`. |
| `GET` | `/courses/:courseId/learning-intelligence/interactions-summary` | `li.analytics.view` | Thống kê minh chứng thực tế (`GRADED`, `UNGRADED`, `SKIPPED`, `UNMAPPED`, `SUPERSEDED`). |
| `GET` / `POST` | `/learning-intelligence/jobs/summary` & `/learning-intelligence/jobs/process` & `/learning-intelligence/jobs/:id/retry` | `li.profiles.manage` / `li.config.manage` | Theo dõi & xử lý/chạy lại hàng đợi SQL Outbox (`mastery_processing_jobs`). |

### 2.3b. Model Registry, Router Preview & Mastery Read/Recompute APIs (Phase 2 — Đã triển khai)
| Method | Path | Quyền & Scope | Chức năng |
|---|---|---|---|
| `GET` | `/learning-intelligence/providers` | `li.analytics.view` | Liệt kê Provider đã đăng ký (`BKT`, `EVIDENCE`, `DKT`/`EXTERNAL`) kèm trạng thái sẵn sàng (`checkHealth`). |
| `GET` / `POST` / `PATCH` | `/learning-intelligence/models(/:id)` | `li.analytics.view` / `li.profiles.manage` | Quản lý phiên bản mô hình, tham số BKT & cưỡng chế chặn bản quyền `RESEARCH_NON_COMMERCIAL` trên production. |
| `POST` | `/learning-intelligence/models/route-preview` | `li.analytics.view` | Kiểm thử lựa chọn model, kiểm tra tương thích & cơ chế fallback (`DKT -> BKT`) kèm `routing_trace`. |
| `GET` | `/classes/:classId/learning-intelligence/snapshot` | `li.analytics.view` hoặc `can_view` / `can_view_roster` | Trả cấu hình snapshot hiệu lực gắn với lớp môn học (lọc bỏ chi tiết cấu hình nội bộ cho học viên). |
| `GET` | `/classes/:classId/learning-intelligence/mastery` *(alias `/dashboard`)* | `li.analytics.view` + `classCapabilities.can_view_roster` | Tổng quan năng lực toàn lớp (chống trộn `OBSERVED_SCORE` / `MASTERY_PROBABILITY` / `PREDICTED_CORRECTNESS`, hỗ trợ `evidence_scope=CLASS\|PROFILE`, `from`, `to`, trả đủ `data_status`, `computation_status`, `calibration_status`, phân bố 5 trạng thái và ma trận Học viên × KC). |
| `GET` | `/classes/:classId/learning-intelligence/students/:studentId/mastery` *(alias `/students/:studentId`)* | `li.analytics.view` (lớp mình, ưu tiên kiểm tra TA/GV trước student) hoặc chính `studentId` | Hồ sơ năng lực chi tiết theo KC, nhóm cây/Profile, chiều phân loại (VD: TOEIC Part 1–7 tách `observed_score` vs `kc_mastery`), `progress_timeline` (`include_timeline=1`), `evidence_items` (`include_evidence=1`, không lộ đáp án) và 5 trạng thái dữ liệu. |
| `GET` | `/learn/classes/:classId/mastery-summary` | Học viên `ACTIVE` hoặc `COMPLETED` trong lớp (`student_visibility_enabled`; hỗ trợ `?silent=1`) | Cổng học viên đọc kết quả năng lực đã qua `sanitizeMasteryViewForStudent()` (không lộ thông số ML/calibration thô hoặc đáp án đề chưa tiết lộ). |
| `POST` | `/classes/:classId/learning-intelligence/recompute` | `li.config.manage` hoặc `can_manage_class` | Đẩy job replay & tính lại trạng thái năng lực cho học viên (bắt buộc đã ghi danh lớp) hoặc cả lớp; chặn `model_version_id` chưa `PRODUCTION_APPROVED` hoặc `COMMERCIAL_BLOCKED`; hỗ trợ xả job `:dkt:` theo `sequence_key`. |
| `GET` | `/learning-intelligence/ai-service/artifacts` | `li.profiles.manage` hoặc `li.analytics.view` | Truy vấn danh sách checkpoint & `evaluation_summary` đã huấn luyện trên `ai-service/` để chọn nhanh khi đăng ký mô hình DKT. |
| `POST` | `/classes/:classId/learning-intelligence/shadow-evaluate` | `li.analytics.view` + `classCapabilities.can_view_roster` | Chạy đối sánh song song (chỉ đọc, không ghi đè điểm/trạng thái chính thức) giữa mô hình Shadow DKT (pseudonym HMAC `student_ref`, không gửi `occurred_at`/PII) và mô hình Active của lớp. |

### 2.4. Chuẩn hợp đồng dữ liệu Mastery Analytics (Phase 4)
Mọi endpoint đọc/tổng hợp năng lực đều thống nhất trả về:
- **5 `data_status` tách biệt:** `NO_EVIDENCE` (giữ `score = null`, không biến thành `0`), `INSUFFICIENT_EVIDENCE`, `EVALUATED`, `PENDING`, `STALE`.
- **`computation_status`:** `UP_TO_DATE` | `PENDING` | `STALE` và **`calibration_status`:** `DIRECT_OBSERVATION` | `CALIBRATED` | `UNCALIBRATED_PRIOR` (hiển thị rõ trạng thái chưa hiệu chuẩn cho `BKT_UNTOUCHED`).
- **Tách riêng 3 `metric_type`:** `OBSERVED_SCORE`, `MASTERY_PROBABILITY`, `PREDICTED_CORRECTNESS` — cấm cộng gộp khác hệ quy chiếu.
- **Khắc phục P0–P2 Audit:** `GET /learning-intelligence/config/effective` kiểm tra quyền `class_id`/`curriculum_id` và ẩn `bindings`/`chain`/`mandatory_locks` với học viên; `DELETE /config/bindings/:scopeType/:scopeId` kiểm tra phạm vi khoa/bộ môn.

### 2.5. Recommendations, Diagnostic & Adaptive Practice *(Phase 5 — ĐÃ TRIỂN KHAI & KIỂM CHỨNG)*
| Method | Path | Quyền & Scope | Chức năng |
|---|---|---|---|
| `GET` | `/learn/classes/:classId/recommendations` | Học viên `ACTIVE` / `COMPLETED` trong lớp (hỗ trợ `?silent=1`, `evidence_scope=CLASS\|PROFILE`) | Trả trạng thái kiểm tra đầu vào (`diagnostic`), danh sách `focus_areas` (ưu tiên tiên quyết `PREREQUISITE_GAP`), bài học xuất bản được gợi ý (`recommended_lessons`), bài luyện tập gợi ý (`recommended_drills`) và lịch sử phiên gần đây — ngôn ngữ thuần Việt, không thuật ngữ ML. |
| `GET` | `/learn/classes/:classId/practice-sessions` | Học viên `ACTIVE` / `COMPLETED` trong lớp | Danh sách các phiên `DIAGNOSTIC` & `PRACTICE` của chính học viên trong lớp. |
| `POST` | `/learn/classes/:classId/practice-sessions` | Học viên `ACTIVE` trong lớp (`enable_diagnostic` / `enable_recommendations`) | Khởi tạo (HTTP `201`) hoặc tiếp tục (HTTP `200`) phiên `DIAGNOSTIC` hoặc `PRACTICE` — lọc SQL cứng chỉ chọn `TEACHING_BANK` + `OFFICIAL` + tự chấm, loại trừ `EXAM_BANK`/`class_exams`/`exam_paper_set_questions`, áp `stripQuestionForStudent()` + `hydrateQuestionMedia()`. |
| `GET` | `/learn/practice-sessions/:sessionId` | Chính học viên sở hữu phiên (`student_id === user.id`) + kill-switch live | Trả chi tiết phiên luyện tập; ẩn hoàn toàn `answer_key`/`correct_answer`/`explanation` đối với câu `PENDING` và với phiên `DIAGNOSTIC`. |
| `POST` | `/learn/practice-sessions/:sessionId/submit` | Chính học viên sở hữu phiên (`IN_PROGRESS`) | Chấm backend qua `gradeQuestionResponse()`, chống nộp trùng (`409 ITEM_ALREADY_SUBMITTED`), ghi nhận `learning_interactions` (`DIAGNOSTIC` / `ADAPTIVE_PRACTICE`, `SKIPPED -> NULL`, đánh dấu `EXCLUDED_REVEALED` nếu câu đã từng lộ đáp án) và cập nhật BKT/Outbox không chạm sổ điểm/CĐR. |
| `POST` | `/learn/practice-sessions/:sessionId/complete` | Chính học viên sở hữu phiên (`IN_PROGRESS`) | Chốt `COMPLETED` (tính delta `before -> after` từng KC vào `result_summary_json`) hoặc `ABANDONED`. |

---

## 3. Internal AI Service API (Python FastAPI — Cổng `8010`)

Chỉ lắng nghe mạng nội bộ / Docker network; bắt buộc header `X-LMS-Internal-Token` khớp `LMSPLUS_AI_INTERNAL_TOKEN`. **Không nhận trực tiếp kết quả đúng/sai từ client trình duyệt.**

| Method | Path | Input chính | Output chính |
|---|---|---|---|
| `GET` | `/internal/v1/health` | — | Trạng thái FastAPI, PyTorch version, số model đã nạp vào memory, uptime. |
| `GET` | `/internal/v1/models` | — | Danh sách artifact + `model_manifest.json` (`model_version_id`, `provider_code`, `profile_code`, `profile_version`, `supported_kc_count`, `license_scope`). |
| `POST` | `/internal/v1/compatibility/validate` | `{ model_version_id, profile_version_id, kc_keys[] }` | `{ compatible: boolean, reasons: string[], mapped_kcs: string[], unmapped_kcs: string[] }`. |
| `POST` | `/internal/v1/state/init` | `{ model_version_id, student_ref }` | `{ state_payload, initial_predictions[] }`. |
| `POST` | `/internal/v1/state/update` | `{ model_version_id, state_payload, interactions: [{ kc_key, is_correct, dimensions, ts_seq }] }` | `{ new_state_payload, predictions: [{ kc_key, metric_type, metric_value }], inference_ms }`. |
| `POST` | `/internal/v1/predict/batch` | `{ model_version_id, items: [{ student_ref, state_payload, target_kc_keys[] }] }` | `{ results[] }` dùng cho shadow evaluation & tái tính hàng loạt. |
| `POST` | `/internal/v1/state/replay` | `{ model_version_id, interactions_ordered[] }` | Tái dựng toàn bộ `state_payload` và `predictions[]` từ đầu chuỗi hợp lệ khi đổi model version. |

- **Timeout & Fallback Policy từ Node.js:** Mọi lời gọi từ Intelligence Engine sang `ai-service/` đặt `AbortSignal.timeout(1500)`. Nếu timeout, `5xx` hoặc mismatch compatibility → lưu trạng thái job sang `FAILED_RETRY` trong `mastery_processing_jobs`, ghi log cảnh báo nội bộ (không làm fail request nộp bài của học viên), và tự động phục vụ bằng **BKT Provider** chạy trên Node.js.
