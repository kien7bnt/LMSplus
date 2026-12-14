# Báo cáo Tổng hợp Triển khai Phân hệ Learning Intelligence — Giai đoạn 1, 2 & 3 (LMS+)

> [!NOTE]
> **Phạm vi báo cáo:** Tổng hợp đầy đủ kết quả phân tích, thiết kế, mã nguồn, cơ sở dữ liệu, API, giao diện, thực nghiệm mô hình AI/ML và kết quả kiểm thử thực tế của **Phase 1 (Data Foundation)**, **Phase 2 (Baseline Mastery Engine)** và **Phase 3 (DKT Research & Independent AI Service)** trên dự án LMS+.

---

## 1. Tóm tắt Điều hành & Nguyên tắc Kiến trúc

Phân hệ **Learning Intelligence (Học tập thông minh)** được thiết kế và triển khai theo triết lý **Generic Core + Domain Profiles + Pluggable Model Providers**:

- **Không giới hạn vào Tiếng Anh / TOEIC:** Lõi hệ thống (`knowledge_taxonomies`, `knowledge_components`, `mastery_profiles`, `learning_interactions`, `mastery_model_versions`, `DktLstmModel`) hoàn toàn tham số hóa. **Tiếng Anh** (`ENG_CORE` v1.0) và **TOEIC Listening & Reading** (`TOEIC_LR` v1.0, 44 Knowledge Components, chiều phân loại Part 1–7) là cấu hình đầu tiên trên nền lõi dùng chung; đã kiểm chứng mở rộng bằng lĩnh vực ngoài tiếng Anh (**Programming Fundamentals**) mà không sửa mã lõi TOEIC.
- **Tách rạch ròi giữa Vercel Serverless Node.js ESM & Python AI Service:**
  - Runtime chính `backend/server_fallback.mjs` vận hành thuần Node.js ESM + PostgreSQL 18 (có SQLite fallback), chạy **Evidence-based Scoring** và **Bayesian Knowledge Tracing (BKT)** ngay từ ngày đầu mà không phụ thuộc Python hay Redis.
  - Dịch vụ AI (`ai-service/` — Python 3.13.9, FastAPI + PyTorch) chạy độc lập trên cổng `8010` (`profiles: ["ai"]` trong `docker-compose.yml`), tuyệt đối không dùng `backend/main.py` legacy.
- **Bảo vệ tuyệt đối luồng học tập & kiểm soát bản quyền:**
  - Mọi bài nộp học viên (`inlineHotPath: true`) không bao giờ gọi HTTP đồng bộ sang `ai-service/`. Node.js ghi tương tác + chạy cập nhật BKT/Evidence nội bộ, còn DKT được đẩy qua hàng đợi SQL Outbox bất đồng bộ cô lập (`sync_mode: 'DKT_ASYNC'`, `sequence_key = '<base>:dkt:<modelId>'`). Khi `ai-service` tắt hoặc quá `1500ms`, hệ thống tự động fallback về `BKT` qua Circuit Breaker.
  - Mọi mô hình huấn luyện trên dữ liệu phi thương mại như **Riiid EdNet (`CC-BY-NC-4.0`)** gắn `license_scope = 'RESEARCH_NON_COMMERCIAL'` và bị khóa kích hoạt Production (`HTTP 422 LICENSE_BLOCKS_PRODUCTION`).
- **Không tự ý triển khai phạm vi Phase 4–5:** Dashboard Phân tích năng lực của Giảng viên/Học viên và Luyện tập thích ứng (`Adaptive Practice`) chưa nằm trong Phase 1–3.

---

## 2. Kết quả Triển khai Chi tiết Theo Từng Giai đoạn

### 2.1. Phase 1 — Data Foundation (Hạ tầng Dữ liệu, Cấu hình Kế thừa & Thu thập Minh chứng)

1. **Cơ sở dữ liệu & Seed hệ thống (Migration `031` — 11 bảng mới, parity SQLite + PostgreSQL 18):**
   - Thư mục bảng: `knowledge_taxonomies`, `knowledge_components`, `knowledge_relations`, `mastery_profiles`, `mastery_profile_versions`, `mastery_profile_entitlements`, `mastery_config_bindings`, `class_li_config_snapshots`, `knowledge_mappings` (hỗ trợ cả `QUESTION_SINGLE`, `QUESTION_CHILD`, `LESSON`, kể cả câu `OFFICIAL`), `learning_interactions` (append-only theo `grading_revision`, `idempotency_key`), và `mastery_processing_jobs` (SQL Outbox có khóa thuê `lease_owner`/`leased_until` & `DEAD_LETTER`).
   - Toàn bộ 11 bảng mang cặp định danh phạm vi `deployment_key` & `tenant_key` phân giải ở server (`scopeContext.mjs`) để chống giả mạo từ client.
   - Đã seed idempotent **English Knowledge Taxonomy (`ENG_CORE` v1.0, 62 Knowledge Components thuộc 6 nhóm `ENG.GRAM`, `ENG.VOCAB`, `ENG.LIST`, `ENG.READ`, `ENG.SPEAK`, `ENG.WRITE`)** và Profile hệ thống **TOEIC Listening & Reading (`TOEIC_LR` v1.0)** sử dụng 44 KC cốt lõi và chiều phân loại động `exam_part` (Part 1–7).
2. **Config Resolver 5 cấp & Bất biến phiên bản lớp học:**
   - Giải quyết cấu hình hiệu lực theo ngữ cảnh: `SYSTEM → TENANT → CURRICULUM → COURSE → CLASS`, xử lý minh bạch trường hợp một môn học nằm trong nhiều khung chương trình.
   - Ghi nhận **Effective Configuration Snapshot (`class_li_config_snapshots`)** tại lớp môn học để bảo vệ lớp đang học khi chương trình/profile đổi phiên bản; hỗ trợ `emergency_disabled` và thu hồi entitlement có hiệu lực tức thời.
3. **Thu thập Minh chứng Universal & Vá lỗi Phase 0:**
   - Gắn `interactionCollector.mjs` vào đủ 4 nguồn thu thập thực tế: **Video Quiz** (`submitVideoMarkerAnswer`), **Quiz Block** (`submitStandaloneQuizBlock`), **Bài kiểm tra** (`finalizeExamAttempt`, chấm tay, phúc khảo), và **Bài tập** (`submitAssignment` / chấm điểm).
   - Xử lý chính xác `QUESTION_GROUP` (rã theo từng câu con kèm `bundle_id`, kế thừa `dimensions` câu cha, không ghi trùng dòng câu cha), tách bạch `GRADED` / `UNGRADED` (`PENDING_REVIEW`) / `SKIPPED` (`NULL` thay vì quy thành 0 sai lệch), lưu nguồn thứ tự `sequence_source` trung thực và vết `grading_revision` + `INVALIDATED/SUPERSEDED` khi chấm lại hoặc backfill `UNMAPPED`.
   - Bảo toàn `li_snapshot` xuyên suốt `normalizeQuestionSpec()`, sao chép đề/môn học, import/export, và tước bỏ qua `stripQuestionForStudent()` để không rò rỉ đáp án/nội dung nội bộ ra cổng học viên. Vá lỗi `sanitizeAssignmentAnswers()` và `SHORT_ANSWER` `PENDING_REVIEW` trong `studio.mjs`, `assessmentsAndAssignments.mjs`, `quizEngine.mjs`.
4. **RBAC & Giao diện Quản trị / Biên soạn Phase 1:**
   - Bổ sung 4 quyền phân hệ mới (`li.profiles.manage`, `li.config.manage`, `li.mapping.manage`, `li.analytics.view`) trong `rbacService.mjs` & `scope.mjs` với nhãn tiếng Việt chuẩn, tuyệt đối không lộ key quyền ra API lỗi hoặc UI.
   - Giao diện đã hoàn thiện: Màn hình Quản trị **Học tập thông minh** (`/admin/learning-intelligence`), sub-tab cấu hình tại Khung chương trình & Môn học (`CourseLearningIntelligencePanel.tsx`), trường ánh xạ kiến thức câu đơn/câu chùm & thao tác hàng loạt tại Ngân hàng câu hỏi (`QuestionDesignerModal.tsx`, `QuestionBankEduMatePanel.tsx`, `QuestionDetailDrawer.tsx`) và Inspector trong `LessonStudioPage.tsx`. Các môn chưa bật Learning Intelligence giữ nguyên trạng 100%.

---

### 2.2. Phase 2 — Baseline Mastery Engine (Evidence Scoring, BKT & Model Router)

1. **Cơ sở dữ liệu (Migration `032` — 3 bảng mới):**
   - Tạo `mastery_model_versions`, `student_model_states`, `student_mastery_states` trên cả SQLite và PostgreSQL 18.
   - Tự động khởi tạo cặp mô hình chuẩn khi phát hành Profile: **BKT Baseline (`mmv_toeic_lr_bkt_v1`, mặc định cho `TOEIC_LR` v1.0)** với nhãn trung thực `ASSUMED_DEFAULT` (`is_calibrated = false`) và **Evidence Scoring (`mmv_toeic_lr_evidence_v1`)**.
2. **Kiến trúc Provider & Bộ định tuyến (`backend/teaching/learningIntelligence/`):**
   - `baseProvider.mjs` + `providerRegistry.mjs`: Giao diện thống nhất (`checkHealth`, `validateCompatibility`, `initState`, `updateState`, `replayHistory`, `predict`).
   - `evidenceProvider.mjs`: Tính `OBSERVED_SCORE` trực tiếp từ điểm đạt/tối đa thực tế, phân biệt rõ `NO_EVIDENCE` (`NULL`) với điểm `0`.
   - `bktProvider.mjs`: Triển khai cập nhật posterior Bayes chuẩn ($P(L_t \mid \text{obs})$ theo $P(L_0), P(T), P(G), P(S)$) và dự đoán $P(\text{correct}_{t+1})$, hỗ trợ **Deterministic Markov Replay** đầy đủ khi có chấm lại, phúc khảo hoặc backfill.
   - `modelRouter.mjs`: Chọn model theo `Profile Version × Evidence Types × Compatibility × Approval Status × License Scope`, tự động fallback `DKT → BKT` kèm `routing_trace` giải trình chi tiết.
   - `masteryEngine.mjs` & `aggregationService.mjs`: Vận hành vòng đời tính toán & tổng hợp theo lớp/học viên/nhóm kỹ năng/chiều phân loại, loại trừ `NO_EVIDENCE` khỏi mẫu số và cấm cộng gộp lẫn các `metric_type` khác nhau (`OBSERVED_SCORE`, `MASTERY_PROBABILITY`, `PREDICTED_CORRECTNESS`).
3. **Giao diện Quản trị Phase 2:**
   - Bổ sung Tab **Mô hình & Bộ định tuyến** trong `LearningIntelligenceAdminPage.tsx`: thẻ trạng thái từng Provider, bảng quản lý phiên bản mô hình, modal đăng ký mô hình mới, và công cụ **Kiểm tra bộ định tuyến & Tương thích**.

---

### 2.3. Phase 3 — DKT Research & Dịch vụ AI Độc lập (`ai-service/`)

1. **Dịch vụ Python AI Service (`ai-service/`, FastAPI + PyTorch 2.10.0+cpu):**
   - **Kiến trúc `DktLstmModel` (`models/dkt_lstm.py`):** `Embedding(2*K + 2, 64)` (tách token đúng/sai cho từng KC + token `<PAD>` và `<BOS>` = `2*K+1`) → `LSTM(64, 128, num_layers=1)` → `Dropout(0.2)` → `Linear(128, K)` → `Sigmoid`. Hỗ trợ cập nhật gia tăng `step_tokens`, `replay_interactions`, và serialize trạng thái `(h_n, c_n)`.
   - **Pipeline EdNet & Cổng bản quyền (`preprocessing/ednet/`):** Nạp `contents/questions.csv` và `KT1/u*.csv`, làm sạch dòng rỗng, sắp xếp theo thời gian bảo toàn thứ tự `bundle_id`, tách tập theo hash `student_ref`, và khóa cứng `RESEARCH_NON_COMMERCIAL` / `allow_production = False` cho nguồn EdNet (`CC-BY-NC-4.0`).
   - **Bộ sinh Synthetic chuẩn hóa (`preprocessing/synthetic_generator.py`):** Đồng bộ 100% tập `TOEIC_LR_44_KCS` với đúng 44 stable key `ENG.GRAM.*`, `ENG.VOCAB.*`, `ENG.LIST.*`, `ENG.READ.*` trong `seedSystemCatalog.mjs` (và hỗ trợ xuất fixture định dạng EdNet CSV).
   - **Huấn luyện & Đánh giá đối chứng (`training/train_dkt.py`, `evaluation/evaluate_models.py`, `providers/{majority,bkt}.py`):** Xây dựng tensor bước kế tiếp chống rò rỉ tương lai (`build_next_step_tensors`), masked `BCEWithLogitsLoss`, `Adam(lr=0.001)`, `EarlyStopping`, đánh giá song song **Majority Baseline**, **BKT** và **DKT** trên 7 thước đo và 3 chiều phân lát.
   - **API Nội bộ `/internal/v1/*` (`app/main.py`):** `health`, `models`, `compatibility/validate`, `state/init`, `state/update`, `state/replay`, `predict/batch`. Bảo vệ bằng xác thực HMAC `X-LMS-Internal-Token`, không nhận PII, trả `HTTP 503 MODEL_WEIGHTS_MISSING` nếu thiếu tệp `.pt`.
2. **Tích hợp Cầu nối Node.js ESM & Admin UI:**
   - `dktHttpProvider.mjs`: Gọi HTTP tới `ai-service` với timeout `1500ms`, Circuit Breaker (`resetDktCircuitBreaker`), 0ms short-circuit khi chưa cấu hình `LMSPLUS_AI_SERVICE_URL`, băm ẩn danh `SHA-256` cho `student_ref`, và tái dựng state độc lập giữa các phiên bản mô hình.
   - **Outbox Bất đồng bộ không đụng Schema `031`:** `outboxService.mjs` & `masteryEngine.mjs` sử dụng `jobType` tương thích ràng buộc CHECK (`INTERACTION_CAPTURED` / `REPLAY_STUDENT`) gắn `payload.sync_mode = 'DKT_ASYNC'` và `sequence_key` cô lập `:dkt:<modelId>`; dùng `processed_ids` + cursor tránh cộng lặp khi nhiều câu cùng `occurred_at`; và trả lỗi rõ ràng để outbox đẩy `RETRY_WAIT` khi AI Service gặp sự cố thay vì ghi `COMPLETED` giả.
   - **Shadow Evaluation (`aggregationService.mjs`, `routes.mjs`):** Bổ sung `GET /learning-intelligence/ai-service/artifacts` và `POST /classes/:classId/learning-intelligence/shadow-evaluate` (chạy song song chỉ đọc, không ghi đè dữ liệu chính thức), cùng hỗ trợ `mid-request fallback` từ `DKT` về `BKT`.
   - **Giao diện Quản trị (`LearningIntelligenceAdminPage.tsx`):** Bổ sung dropdown **Chọn nhanh từ Dịch vụ AI (nếu đang bật)** khi đăng ký mô hình `DKT` để tự điền `model_code`, `name`, `artifact_uri`, `supported_kc_stable_keys`, `license_scope`, `evaluation_summary`; hiển thị `AUC`/`LogLoss` + nguồn dữ liệu trên bảng mô hình; chuẩn hóa hoàn toàn nhãn tiếng Việt cho kết quả định tuyến Phase 3 và gỡ bỏ thẻ Route Preview bị lặp ở Tab 4.

---

## 3. Kết quả Đánh giá Thực nghiệm Mô hình AI (Phase 3)

Chạy thực nghiệm qua `python -m training.train_dkt --bootstrap-defaults` (seed `42`, tách tập theo học viên, giao thức dự đoán bước kế tiếp chống rò rỉ tương lai):

### 3.1. Bộ Synthetic `dkt_toeic_lr_synth_v1` (44 KCs — 240 học viên, Test 36 học viên / 2,291 lượt)

| Mô hình | AUC ↑ | Accuracy ↑ | Log Loss ↓ | Brier Score ↓ | ECE (10-bin) ↓ | Precision | Recall |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Majority Baseline** | `0.49592` | `0.62200` | `0.66635` | `0.23672` | `0.03335` | `0.62200` | `1.00000` |
| **BKT (Hiệu chỉnh trên Train)** | **`0.58787`** | **`0.61589`** | **`0.65815`** | **`0.23265`** | `0.05997` | `0.64054` | `0.87158` |
| **DKT PyTorch LSTM (128d)** | `0.54632` | `0.59843` | `0.66493` | `0.23589` | **`0.03558`** | `0.61871` | `0.92351` |

- Theo nhóm kỹ năng (`BKT AUC` vs `DKT AUC`): `ENG.GRAM` (`0.52263` vs `0.48942`), `ENG.VOCAB` (`0.63392` vs `0.53393`), `ENG.LIST` (`0.59008` vs `0.56537`), `ENG.READ` (`0.59217` vs `0.56082`).
- Theo độ sâu chuỗi: Ở đoạn khởi đầu `steps_1_3` (`108` lượt), `BKT` vượt trội (`AUC 0.51332` vs `DKT 0.44565`); ở chuỗi dài `steps_11_plus` (`1,931` lượt), `DKT` đạt hiệu chỉnh xác suất rất sát (`ECE 0.03184` vs `BKT 0.06031`).

### 3.2. Bộ Nghiên cứu EdNet Part 1–7 `dkt_ednet_part_research_v1` (`CC-BY-NC-4.0` — 120 người dùng, Test 18 người dùng / 919 lượt)

| Mô hình | AUC ↑ | Accuracy ↑ | Log Loss ↓ | Brier Score ↓ | ECE (10-bin) ↓ |
|---|---:|---:|---:|---:|---:|
| **Majority Baseline** | `0.49449` | **`0.64527`** | **`0.65400`** | **`0.23065`** | **`0.02667`** |
| **BKT (Hiệu chỉnh trên Train)** | **`0.58384`** | `0.62568` | `0.67339` | `0.23763` | `0.11498` |
| **DKT PyTorch LSTM (128d)** | `0.48577` | `0.64309` | `0.66310` | `0.23514` | `0.05667` |

**Kết luận khoa học & quyết định vận hành:** Kết quả thực nghiệm khẳng định **BKT là mô hình Production mặc định hợp lý nhất** ở quy mô vừa và nhỏ (đạt AUC cao hơn DKT ở cả hai bộ dữ liệu `0.58787` và `0.58384`). Các artifact DKT được giữ minh bạch ở trạng thái nghiên cứu / `Shadow Evaluation` (`allow_production = false`) để sẵn sàng tiếp nhận dữ liệu lớn thực tế của trung tâm ở bước tiếp theo. Chi tiết xem tại [11-model-evaluation.md](./11-model-evaluation.md).

---

## 4. Tổng hợp Kiểm thử & Xác minh Kỹ thuật

| Hạng mục kiểm thử | Môi trường / Công cụ | Kết quả thực tế |
|---|---|---|
| **Python AI Service Unit & API Tests** | `cd ai-service; python -m pytest tests -q` | **`6 passed`** (0 failed) — kiểm tra anti-leakage, tách học viên, `bundle_id`, license guard EdNet, HMAC token `401/403`, missing `.pt` `503`. |
| **Huấn luyện & Đánh giá Bootstrap** | `python -m training.train_dkt --bootstrap-defaults` | Sinh & đánh giá thành công `dkt_toeic_lr_synth_v1` (44 KCs) & `dkt_ednet_part_research_v1` (7 Parts). |
| **Node.js Phase 3 Bridge Suite (SQLite)** | `LMSPLUS_DB_CLIENT=sqlite node tests/learning_intelligence_phase3_test_suite.mjs` | **`4 passed, 0 failed`** — 44 KC alignment, outbox DKT bất đồng bộ + circuit breaker + fallback BKT, replay không trùng, Shadow eval & EdNet gate. |
| **Node.js Phase 3 Bridge Suite (PG18)** | `LMSPLUS_DB_CLIENT=postgres node tests/learning_intelligence_phase3_test_suite.mjs` | **`4 passed, 0 failed`** — xác minh parity PostgreSQL 18. |
| **Node.js Phase 1 & Phase 2 Suites** | SQLite & PostgreSQL 18 | Phase 1: **`6 passed, 0 failed`** (cả 2 DB); Phase 2: **`5 passed, 0 failed`** (cả 2 DB). |
| **LMS+ Core Regression (7 suites)** | PostgreSQL 18 | Tất cả 7 bộ kiểm thử hiện hữu đều **0 failed** (`12/12`, `9/9`, `9/9`, `9/9`, `12/12`, `30/30`, `19/19`). |
| **Frontend Typecheck & Vite Build** | `cd frontend; npx tsc --noEmit; npm run build` | Exit code `0` (`294 modules transformed`, build trong `6.68s`). |
| **UI/UX Design Audit** | `node .agents/skills/ui-ux-standard/scripts/impeccable_audit.mjs` | **`0 issues (P0: 0, P1: 0) — PASS`** (0 mã màu Hex cứng). |
| **Live Browser E2E (Tab 3 & Tab 4)** | Chrome headless `:5173` + Node `:8000` + AI `:8010` | DKT hiển thị **`Sẵn sàng`**, dropdown chọn artifact hiển thị đủ 2 model (`44` & `7` kiến thức), Kiểm tra định tuyến trả kết quả tiếng Việt, **`0` enum keycode rò rỉ**, **`0` console errors**, **`0` HTTP >= 400**, không tràn ngang (`1270px <= 1280px`). |

---

## 5. Danh mục File Chính Đã Tạo & Mở rộng (Phase 1 → Phase 3)

- **Database Migrations & Schema:**
  - `database/migrations/031_learning_intelligence_phase1_foundation_{up,down}.sql`
  - `database/migrations/032_learning_intelligence_phase2_mastery_engine_{up,down}.sql`
  - `backend/teaching/trainingLifecycleSchema.mjs`
- **Backend Node.js (`backend/teaching/learningIntelligence/` & liên kết):**
  - Core & Phase 1: `scopeContext.mjs`, `seedSystemCatalog.mjs`, `taxonomyAndProfileService.mjs`, `configResolver.mjs`, `knowledgeMappingService.mjs`, `interactionCollector.mjs`, `outboxService.mjs`, `routes.mjs`
  - Phase 2 & 3 Engine/Providers: `providers/{baseProvider,bktProvider,evidenceProvider,dktHttpProvider,externalModelStubProvider}.mjs`, `providerRegistry.mjs`, `modelRegistryService.mjs`, `modelRouter.mjs`, `masteryEngine.mjs`, `aggregationService.mjs`
  - Tích hợp hệ thống LMS+: `backend/server_fallback.mjs`, `backend/users/rbacService.mjs`, `backend/teaching/{scope,routes,quizEngine,blocks,resourceCoreService,courses,curriculumLifecycleService,studio,assessmentsAndAssignments,banks}.mjs`
- **Python AI Service (`ai-service/`, tách biệt Vercel `vercel.json`):**
  - `app/{config,schemas,registry,inference,main}.py`, `models/dkt_lstm.py`, `preprocessing/synthetic_generator.py`, `preprocessing/ednet/{license_guard,pipeline}.py`, `providers/{majority,bkt}.py`, `training/train_dkt.py`, `evaluation/evaluate_models.py`, `tests/*.py`, `artifacts/{dkt_toeic_lr_synth_v1,dkt_ednet_part_research_v1}/*`, `Dockerfile`, `pyproject.toml`, `requirements.txt`, `README.md`, `docker-compose.yml`, `.gitignore`
- **Frontend (`frontend/src/`):**
  - `teaching/pages/LearningIntelligenceAdminPage.tsx`, `teaching/pages/courses/panel/CourseLearningIntelligencePanel.tsx`, `teaching/components/KnowledgeMappingFields.tsx`
  - Mở rộng: `App.tsx`, `layout/navigationConfig.ts`, `teaching/{ui,api,apiTypes}.ts`, `CourseDetailPage.tsx`, `CourseInfoTab.tsx`, `CurriculumBlueprintPanels.tsx`, `QuestionDesignerModal.tsx`, `QuestionBankEduMatePanel.tsx`, `QuestionDetailDrawer.tsx`, `BanksPage.tsx`, `ExamBankPanels.tsx`, `LessonStudioPage.tsx`
- **Kiểm thử & Tài liệu (`tests/`, `docs/learning-intelligence/`):**
  - Tests: `tests/learning_intelligence_phase{1,2,3}_test_suite.mjs`
  - Docs: `00-current-system-audit.md` → `11-model-evaluation.md`, `13-implementation-roadmap.md`, và `PHASE_1_2_3_REPORT.md`

---

## 6. Giới hạn Hiện tại & Hướng Phát triển Tiếp theo

1. **Giới hạn hiện tại được chủ động giữ nguyên theo phạm vi Phase 1–3:**
   - Kiến trúc triển khai theo giả định **single deployment/database mỗi trung tâm** (`deployment_key` / `tenant_key` đã sẵn sàng cô lập dữ liệu cho bước nâng cấp multi-tenant sau này).
   - Giảng viên và Học viên chưa có giao diện trực quan hóa năng lực (Heatmap lớp môn học, Tab *Năng lực học tập*) và chưa có luồng luyện tập thích ứng (**thuộc Phase 4 & Phase 5**).
   - Trọng số `dkt_toeic_lr_synth_v1` & `dkt_ednet_part_research_v1` chỉ phục vụ kiểm chứng/nghiên cứu (`allow_production = false`), chưa kích hoạt thay thế `BKT` trên production.
2. **Sẵn sàng bước sang Phase 4 (Mastery Analytics Dashboard):** Toàn bộ API đọc cấp lớp & học viên (`GET /classes/:classId/learning-intelligence/mastery`, `GET /classes/:classId/learning-intelligence/students/:studentId/mastery`, `GET /learn/classes/:classId/mastery-summary`, `POST /classes/:classId/learning-intelligence/recompute`, `POST /classes/:classId/learning-intelligence/shadow-evaluate`) đã hoạt động sẵn ở backend để nối trực tiếp vào UI Phase 4.
