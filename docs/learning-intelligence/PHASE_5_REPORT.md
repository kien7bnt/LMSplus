# BÁO CÁO NGHIỆM THU PHASE 5 — LEARNING INTELLIGENCE (PERSONALIZED LEARNING & ADAPTIVE PRACTICE)

> **Phạm vi thực hiện:** Triển khai **Phase 5 — Personalized Recommendations, Diagnostic Entry Check & Adaptive Practice** trên kiến trúc **Generic Core + Domain Profiles** sẵn có. Không tiến sang Phase 6, không sửa `backend/main.py`, không huấn luyện lại DKT, không làm thay đổi sổ điểm (`class_gradebook_entries`) hay Chuẩn đầu ra chốt (`student_course_outcome_results`), chưa `git commit`/`git push`.

---

## 1. Tính năng đã triển khai

1. **Migration `033` & SQLite Dual-Engine Parity:**
   - Tạo mới 2 bảng [adaptive_practice_sessions](file:///d:/LMS%20elearning/database/migrations/033_learning_intelligence_phase5_adaptive_practice_up.sql) & `adaptive_practice_session_items` (kèm rollback `_down.sql` và DDL SQLite trong [trainingLifecycleSchema.mjs](file:///d:/LMS%20elearning/backend/teaching/trainingLifecycleSchema.mjs)), nâng tổng số bảng Learning Intelligence lên 16 bảng.
   - Đã sao lưu PostgreSQL 18 trước DDL (`124 bảng`, `13,453 bản ghi` -> `database/backups/lmsplus-pg18-2026-12-14T09-44-41.json`).
2. **Mở rộng Thu thập Minh chứng ([interactionCollector.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/interactionCollector.mjs)):**
   - Bổ sung `collectPracticeSessionInteraction()` ghi nhận sự kiện từ `DIAGNOSTIC` và `ADAPTIVE_PRACTICE` kèm `response_time_ms` thực đo từ phiên làm bài (`REALTIME_SUBMIT`), tách câu con `QUESTION_GROUP`, và giữ `SKIPPED -> is_correct = NULL` (`EXCLUDED_SKIPPED`).
   - Bảo đảm tương thích ngược với cấu hình 4 nguồn cũ (`LESSON_QUIZ`, `VIDEO_QUIZ`, `EXAM`, `ASSIGNMENT`) đồng thời vẫn tôn trọng cờ `enable_diagnostic` và `enable_recommendations`.
3. **Rule-based Recommendation & Adaptive Practice Engine ([recommendationEngine.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/recommendationEngine.mjs)):**
   - **Kho câu hỏi an toàn tuyệt đối (`loadSafePracticeQuestionPool`):** Lọc cứng trong SQL chỉ lấy câu `TEACHING_BANK` ở trạng thái `OFFICIAL`, thuộc môn học của lớp, loại trừ toàn bộ câu `EXAM_BANK`, câu đang nằm trong `class_exams` (`status NOT IN ('CANCELLED', 'ARCHIVED')`) hoặc `exam_paper_set_questions`, và lọc bỏ câu tự luận chấm tay (`isAutoGradableSpec`).
   - **Đề xuất đa tiêu chí dựa trên Profile (`prioritizeKnowledgeComponents`, `buildRecommendedLessons`, `buildRecommendedDrills`):**
     - Đánh dấu `PREREQUISITE_GAP` (+40 điểm ưu tiên) cho kiến thức tiên quyết (`from_kc_id --PREREQUISITE--> to_kc_id`) khi kiến thức đích đang yếu (`EVALUATED` hoặc `INSUFFICIENT_EVIDENCE` có mức sơ bộ `NOT_MASTERED`/`DEVELOPING`).
     - Gợi ý bài học đã xuất bản của lớp (kèm tiến độ `lesson_progress`, ưu tiên bài chưa hoàn thành).
     - Chiến lược độ khó `TARGET_ZONE`, rải đều giữa nhiều chủ điểm, ưu tiên câu chưa từng làm / chưa lộ đáp án.
   - **Phân tách `DIAGNOSTIC` vs `PRACTICE` & Chống lạm phát điểm:**
     - `DIAGNOSTIC`: Không tiết lộ đáp án trước hay sau khi nộp (`answer_revealed = 0`), chặn làm lại khi đã hoàn thành (`409 DIAGNOSTIC_ALREADY_COMPLETED`).
     - `PRACTICE`: Chấm phía backend qua `gradeQuestionResponse()`, chống nộp trùng (`409 ITEM_ALREADY_SUBMITTED`), chỉ mở đáp án + giải thích sau khi từng câu đã khóa `SUBMITTED`, và tự động gắn cờ `prior_answer_revealed = 1` → `EXCLUDED_REVEALED` nếu học viên luyện lại câu đã xem đáp án.
   - **Chốt tổng kết (`result_summary_json`):** Đối chiếu trước–sau theo từng chủ điểm (`before_value -> after_value`), tuyệt đối không chạm sổ điểm hay kết quả CĐR.
4. **Giao diện Học viên (`AdaptivePracticePage.tsx` & `StudentMasteryPanel.tsx`):**
   - Tab **Năng lực học tập** ([StudentMasteryPanel.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/pages/student/StudentMasteryPanel.tsx)) hiển thị banner Kiểm tra đầu vào, banner tiếp tục phiên dở dang, danh sách **Bài học được gợi ý**, các gói **Luyện tập cá nhân hóa** + bộ chọn tùy chỉnh (Nhóm kỹ năng / Phần thi động từ Profile / Số câu), nút **Luyện tập** nhanh ngay trên từng chủ điểm cần cải thiện hoặc chưa đủ dữ liệu, và **Lịch sử luyện tập & kiểm tra đầu vào**.
   - Trang làm bài [AdaptivePracticePage.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/pages/student/AdaptivePracticePage.tsx) (`/learn/classes/:classId/practice/:sessionId`) tái sử dụng `<StudentQuestionInputItem>` hỗ trợ đủ 8 dạng câu hỏi (gồm `QUESTION_GROUP`), đo thời gian phản hồi thực, phản hồi tức thì ở chế độ luyện tập và màn hình tổng kết tiến bộ `Trước phiên → Sau phiên`.

---

## 2. Danh sách File Tạo mới / Cập nhật

- **Migrations & Schema:** [033_learning_intelligence_phase5_adaptive_practice_up.sql](file:///d:/LMS%20elearning/database/migrations/033_learning_intelligence_phase5_adaptive_practice_up.sql), [033_learning_intelligence_phase5_adaptive_practice_down.sql](file:///d:/LMS%20elearning/database/migrations/033_learning_intelligence_phase5_adaptive_practice_down.sql), [trainingLifecycleSchema.mjs](file:///d:/LMS%20elearning/backend/teaching/trainingLifecycleSchema.mjs)
- **Backend:** [recommendationEngine.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/recommendationEngine.mjs) *(mới)*, [interactionCollector.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/interactionCollector.mjs), [routes.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/routes.mjs), [backend/teaching/routes.mjs](file:///d:/LMS%20elearning/backend/teaching/routes.mjs)
- **Frontend:** [AdaptivePracticePage.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/pages/student/AdaptivePracticePage.tsx) *(mới)*, [StudentMasteryPanel.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/pages/student/StudentMasteryPanel.tsx), [CourseLearningIntelligencePanel.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/pages/courses/panel/CourseLearningIntelligencePanel.tsx), [App.tsx](file:///d:/LMS%20elearning/frontend/src/App.tsx), [api.ts](file:///d:/LMS%20elearning/frontend/src/teaching/api.ts), [apiTypes.ts](file:///d:/LMS%20elearning/frontend/src/teaching/apiTypes.ts), [ui.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/ui.tsx)
- **Tests & Docs:** [learning_intelligence_phase5_test_suite.mjs](file:///d:/LMS%20elearning/tests/learning_intelligence_phase5_test_suite.mjs) *(mới)*, [12-testing-plan.md](./12-testing-plan.md) *(mới)*, [02-system-architecture.md](./02-system-architecture.md), [03-database-design.md](./03-database-design.md), [04-api-specification.md](./04-api-specification.md), [05-ui-ux-design.md](./05-ui-ux-design.md), [13-implementation-roadmap.md](./13-implementation-roadmap.md), [PHASE_5_REPORT.md](./PHASE_5_REPORT.md) *(mới)*

---

## 3. Kết quả Kiểm thử Thực tế

- [learning_intelligence_phase5_test_suite.mjs](file:///d:/LMS%20elearning/tests/learning_intelligence_phase5_test_suite.mjs): **SQLite `6/6 passed`**; **PostgreSQL 18 `6/6 passed`**
- Regression Phase 1–4 (`phase1`..`phase4`): **SQLite `6/6` + `5/5` + `4/4` + `7/7` passed**; **PostgreSQL 18 `6/6` + `5/5` + `4/4` + `7/7` passed**
- Python AI Service (`cd ai-service; python -m pytest tests -q`): **`6 passed, 0 failed`**
- Core LMS+ Regressions (SQLite): `security_audit` **`12/12`**, `outcomes_short_term` **`9/9`**, `edumate_banks_matrix_variants` **`9/9`**, `lesson_studio` **`12/12`** (`42/42`)
- Frontend `tsc --noEmit; npm run build`: **`0` lỗi**, build Vite thành công
- Impeccable Static Audit (`npm run audit:ui`): **`107` file, `0` lỗi** (`0` P0, `0` P1)
- Live Browser E2E trên PG18 + Vite `:5173`: Đã kiểm thử thực tế luồng học viên (khởi tạo từ nút gợi ý, làm `QUESTION_GROUP` + câu đơn, kiểm tra đáp án/giải thích, hoàn thành & xem bảng tiến bộ, quay lại tab *Năng lực học tập* thấy cập nhật lịch sử & chỉ số); `0` console error, `0` HTTP `>= 400`, đã dọn sạch dữ liệu fixture (`CLEANUP_DONE`).

---

## 4. Giới hạn còn tồn tại & Sẵn sàng Phase 6

1. Gợi ý bài học hiện ghép dựa trên ánh xạ `LESSON` → `knowledge_mappings`; nếu môn học chỉ ánh xạ câu hỏi mà chưa ánh xạ bài học, danh sách *Bài học được gợi ý* sẽ hiển thị trạng thái rỗng sạch (cùng các bài luyện tập vẫn hoạt động từ ánh xạ câu hỏi).
2. `BKT` mặc định giữ trạng thái `UNCALIBRATED_PRIOR` và mọi artifact DKT giữ `allow_production = false` (`Shadow Mode` only) cho đến khi có dữ liệu thật đủ lớn để hiệu chuẩn.
3. **Phase 6 (`14-extension-guide.md`)** về kiểm chứng toàn trình đa lĩnh vực ngoài tiếng Anh sẵn sàng triển khai ở bước kế tiếp.
