# 01. Đặc tả Yêu cầu Sản phẩm & Phạm vi — Learning Intelligence (Phase 1)

> [!NOTE]
> **Trạng thái tài liệu:** ĐÃ TRIỂN KHAI & KIỂM CHỨNG PHASE 1 (Data Foundation, Configuration & Evidence Collection). Các tính năng Engine dự đoán nâng cao (Phase 2–6) chưa triển khai và nằm ngoài phạm vi phát hành hiện tại.

---

## 1. Mục tiêu Sản phẩm & Triết lý Thiết kế

Phân hệ **Learning Intelligence – Học tập thông minh** bổ sung năng lực theo dõi tri thức/kỹ năng chi tiết (`Knowledge Component`), cấu hình đánh giá linh hoạt theo từng lĩnh vực đào tạo (`Mastery Profile`), và thu thập luồng minh chứng học tập chuẩn hóa (`learning_interactions`) trực tiếp trên nền tảng LMS+ hiện có.

### 1.1. Ba nguyên tắc kiến trúc cốt lõi
1. **Generic Core + Domain Profiles + Pluggable Model Providers:**
   - Nghiệp vụ lõi (`ConfigResolver`, `KnowledgeMapping`, `InteractionCollector`, `OutboxService`) hoàn toàn độc lập với lĩnh vực đào tạo.
   - Thông tin đặc thù lĩnh vực (như Part 1–7 của TOEIC, hay hình thức đánh giá của Lập trình) được khai báo dưới dạng dữ liệu động trong `mastery_profile_versions.dimensions_schema_json` và `knowledge_components`.
   - Tuyệt đối không hard-code cấu trúc Tiếng Anh hay TOEIC trong mã nguồn lõi.
2. **Tận dụng hệ thống LMS+ hiện có — Không tác động ngược:**
   - Môn học/khung chương trình chưa bật Learning Intelligence vận hành hoàn toàn bình thường, không sinh bản ghi `learning_interactions` hay job hàng đợi.
   - Không tạo ngân hàng câu hỏi, đề thi, bài học hay cơ chế RBAC riêng; mở rộng có kiểm soát trên `question_bank_items`, `lessons`, `class_exams`, `class_assignments` và bảng quyền chuẩn `rbacService.mjs`.
   - Lỗi xử lý bất đồng bộ hoặc AI Service (Phase 2–3) không bao giờ làm gián đoạn luồng làm bài, nộp bài hay chấm điểm của học viên và giảng viên.
3. **Phân tách rạch ròi 6 nhóm chỉ số:**
   - **Tiến độ học tập** (`lesson_progress`), **Điểm số thực tế** (`OBSERVED_SCORE`), **Mức độ thành thạo** (`MASTERY_PROBABILITY`, Phase 2+), **Xác suất trả lời đúng kế tiếp** (`PREDICTED_CORRECTNESS`, Phase 3+), **Chuẩn đầu ra** (`course_clos` / `curriculum_plos`, Migration `030`), và **Độ sẵn sàng mục tiêu chứng chỉ** là 6 khái niệm tách biệt, không dùng thay thế lẫn nhau.

---

## 2. Phạm vi Phase 1 vs Phase 2–6

| Hạng mục | Trạng thái | Ghi chú thực tế |
|---|---|---|
| Knowledge Taxonomy & Knowledge Component (`ENG_CORE` v1.0) | **Phase 1 — Hoàn thành** | Hỗ trợ đa cấp, chống chu trình, phiên bản hóa bất biến khi phát hành. |
| Mastery Profile & Version (`TOEIC_LR` v1.0) + Assessment Dimensions | **Phase 1 — Hoàn thành** | Tách `SYSTEM` / `CUSTOM`, trạng thái phát hành `DRAFT`/`RESEARCH`/`PUBLISHED`/`DEPRECATED`/`ARCHIVED`. |
| Profile Entitlement & Deployment/Tenant Scoping | **Phase 1 — Hoàn thành** | Kiểm soát cấp quyền `GRANTED`/`SUSPENDED`/`REVOKED`; phân biệt `deployment_key` và `tenant_key`; chặn giả mạo từ client. |
| Config Resolver 5 cấp + Cohort Class Snapshot + Kill-Switch | **Phase 1 — Hoàn thành** | Phân giải `SYSTEM -> TENANT -> CURRICULUM -> COURSE -> CLASS`, disambiguation đa khung chương trình, khóa cấu hình theo lớp. |
| Knowledge Mapping (`QUESTION`, `QUESTION_CHILD`, `LESSON`, `OFFICIAL`) | **Phase 1 — Hoàn thành** | Tích hợp vào modal, drawer câu hỏi (kể cả `OFFICIAL`), hàng loạt, Import/Export JSON, clone môn học, backfill `UNMAPPED`. |
| Universal Learning Interaction + Revision Chain + SQL Outbox | **Phase 1 — Hoàn thành** | Thu thập từ 4 nguồn (`VIDEO_QUIZ`, `LESSON_QUIZ`, `EXAM`, `ASSIGNMENT`), append-only, xử lý chấm lại/phúc khảo, hàng đợi FIFO. |
| Evidence-based / BKT Mastery Engine & Model Router | **Phase 2 — Kế hoạch** | Dùng dữ liệu `learning_interactions` và `mastery_processing_jobs` từ Phase 1. |
| Python AI Service, DKT Training/Inference & Dataset Licensing | **Phase 3 — Kế hoạch** | Quản lý bản quyền dataset/model tách biệt trạng thái phát hành Profile. |
| Dashboard Giảng viên, Cổng Học viên & Adaptive Practice | **Phase 4–6 — Kế hoạch** | Chưa mở giao diện thống kê thành thạo hay luyện tập thích ứng trong Phase 1. |

---

## 3. Giới hạn Kiến trúc Multi-Center Hiện hành (Phase 1)

- Giả định triển khai hiện tại của LMS+ là **single deployment/database cho mỗi trung tâm** (`deployment_key` sinh duy nhất cho mỗi CSDL qua `scopeContext.mjs`, `tenant_key` mặc định `'default'`).
- Không coi phòng ban/khoa (`departments`) là tenant độc lập và chưa di cư toàn bộ bảng LMS+ lõi sang multi-tenant trong Phase 1.
- Mọi bảng và API Learning Intelligence đã mang sẵn cặp khóa `(deployment_key, tenant_key)` được xác thực hoàn toàn phía server để sẵn sàng nâng cấp kết nối AI Service tập trung ở các Phase sau mà không rò rỉ dữ liệu học viên.
