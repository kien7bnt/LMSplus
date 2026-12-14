# 12. Kế hoạch & Kết quả Kiểm thử Toàn diện — Learning Intelligence (Phase 1 → Phase 5)

> [!NOTE]
> **Trạng thái tài liệu:** **ĐÃ THỰC THI & KIỂM CHỨNG ĐỒNG BỘ TRÊN SQLITE, POSTGRESQL 18, PYTHON AI SERVICE, VITE BUILD & LIVE BROWSER E2E**.

---

## 1. Ma trận Kiểm thử Automated Suites (Backend, Engine, Bảo mật & AI Service)

| Bộ kiểm thử | Phạm vi kiểm chứng chính | SQLite | PostgreSQL 18 | Python / UI |
|---|---|---:|---:|---:|
| [learning_intelligence_phase1_test_suite.mjs](file:///d:/LMS%20elearning/tests/learning_intelligence_phase1_test_suite.mjs) | `ENG_CORE` + `TOEIC_LR` seed, Taxonomy cycle check, Config Resolver 5 cấp, Snapshot lớp, Mapping đơn/chùm/`OFFICIAL`, Collector 4 nguồn + Outbox, Isolation & `PROG_FUND` extensibility | **6/6 passed** | **6/6 passed** | — |
| [learning_intelligence_phase2_test_suite.mjs](file:///d:/LMS%20elearning/tests/learning_intelligence_phase2_test_suite.mjs) | Toán học BKT Bayes, phân biệt `NO_EVIDENCE` vs `0%`, Model Router fallback & license gate, Aggregation không biến `NULL -> 0`, Replay đồng nhất | **5/5 passed** | **5/5 passed** | — |
| [learning_intelligence_phase3_test_suite.mjs](file:///d:/LMS%20elearning/tests/learning_intelligence_phase3_test_suite.mjs) | Sức khỏe `ai-service/`, phát hiện artifact, chặn EdNet `RESEARCH_NON_COMMERCIAL` ở production, Shadow Evaluation, Non-blocking Outbox (`DKT_ASYNC`), Circuit Breaker fallback | **4/4 passed** | **4/4 passed** | — |
| [learning_intelligence_phase4_test_suite.mjs](file:///d:/LMS%20elearning/tests/learning_intelligence_phase4_test_suite.mjs) | Pseudonym HMAC `student_ref` + 0 PII/timestamp, Tenant isolation (`OWNER_ONLY`), 5 `data_status`, `CLASS`/`PROFILE` + lọc ngày chỉ đọc, `sanitizeMasteryViewForStudent()`, EdNet Part Shadow | **7/7 passed** | **7/7 passed** | — |
| [learning_intelligence_phase5_test_suite.mjs](file:///d:/LMS%20elearning/tests/learning_intelligence_phase5_test_suite.mjs) | Migration `033` down/up idempotency, lọc cứng `TEACHING_BANK` + `OFFICIAL` (loại `EXAM_BANK`, `class_exams`, `exam_paper_set_questions`, `DRAFT`, tự luận), `DIAGNOSTIC` (không lộ đáp án, `409` làm lại, `SKIPPED -> NULL`), `PREREQUISITE_GAP` + bài học chưa hoàn thành, `PRACTICE` (`409` nộp trùng, reveal đáp án, 0 thay đổi sổ điểm/CĐR, lặp câu -> `EXCLUDED_REVEALED`), cách ly sở hữu & fallback khi AI tắt | **6/6 passed** | **6/6 passed** | — |
| [ai-service/tests](file:///d:/LMS%20elearning/ai-service/tests/test_fastapi_internal_api.py) | Internal Token Auth, ẩn `/openapi.json` & `/docs` (`404`), non-eviction cache model, `422 INVALID_HIDDEN_STATE` | — | — | **6 passed** |

---

## 2. Kiểm thử Hồi quy LMS+ Lõi (Không tác động ngược)

Chạy đầy đủ bằng `LMSPLUS_DB_CLIENT=sqlite` sau triển khai Phase 5:
- [security_audit_test_suite.mjs](file:///d:/LMS%20elearning/tests/security_audit_test_suite.mjs): **12/12 passed**
- [outcomes_short_term_test_suite.mjs](file:///d:/LMS%20elearning/tests/outcomes_short_term_test_suite.mjs): **9/9 passed**
- [edumate_banks_matrix_variants_test_suite.mjs](file:///d:/LMS%20elearning/tests/edumate_banks_matrix_variants_test_suite.mjs): **9/9 passed**
- [lesson_studio_test_suite.mjs](file:///d:/LMS%20elearning/tests/lesson_studio_test_suite.mjs): **12/12 passed**

---

## 3. Kiểm thử Frontend Build, Impeccable Design Audit & Live Browser E2E

1. **Biên dịch & Build tĩnh (`cd frontend; npx tsc --noEmit; npm run build`):** `0` lỗi TypeScript, build Vite thành công.
2. **Impeccable × Airbnb DLS Audit (`cd frontend; npm run audit:ui`):** `107` file quét, **`0` vấn đề** (`0` P0, `0` P1, không có Hex cứng).
3. **Live Browser E2E (Chromium trên Vite `:5173` + Backend PG18 `:8000` + AI Service `:8010`):**
   - Học viên đăng nhập vào `/learn/classes/:classId?tab=mastery`: xác nhận hiển thị banner **Kiểm tra đầu vào**, **Bài học được gợi ý cho bạn**, **Luyện tập cá nhân hóa** (`0` thuật ngữ ML, `0` mã `UPPER_SNAKE_CASE` thô, `0` lỗi console, `0` HTTP `>= 400`).
   - Bấm **Bắt đầu luyện tập** → `/learn/classes/:classId/practice/:sessionId`: xác nhận không lộ đáp án trước khi nộp, làm cả `QUESTION_GROUP` và câu đơn qua `<StudentQuestionInputItem>`, xem phản hồi + đáp án + giải thích ngay sau **Kiểm tra đáp án**, xem bảng tiến bộ *Trước phiên → Sau phiên* khi hoàn thành, và quay lại tab **Năng lực học tập** thấy bảng lịch sử + chỉ số BKT cập nhật ngay lập tức.
