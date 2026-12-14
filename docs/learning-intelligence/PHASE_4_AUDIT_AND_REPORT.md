# BÁO CÁO AUDIT KỸ THUẬT PHASE 1–3 & NGHIỆM THU PHASE 4 — LEARNING INTELLIGENCE

> **Phạm vi thực hiện:** Technical Readiness Audit toàn diện Phase 1–3 trên source code thực tế (Backend Node.js ESM, Python AI Service, PostgreSQL 18 & SQLite, Frontend React/TypeScript), khắc phục toàn bộ lỗi bảo mật/toàn vẹn dữ liệu/API contract, chuẩn hóa bộ API Mastery Analytics 5 trạng thái và triển khai hoàn chỉnh **Phase 4 — Mastery Analytics** cho Giảng viên & Học viên. Không mở rộng sang Phase 5 (Adaptive Practice), không thêm schema migration, không sửa `backend/main.py` legacy, chưa commit/push git.

---

## 1. Kết quả Technical Readiness Audit (Phase 1–3)

### 1.1. Ma trận Thiết kế vs Thực thi thực tế (Design vs Implementation Completeness Matrix)

| Phân hệ / Thành phần | Thiết kế ban đầu | Trạng thái Audit trước khi sửa | Hành động xử lý trong đợt Audit & Phase 4 |
|---|---|---|---|
| **Config Resolver & Snapshot** ([configResolver.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/configResolver.mjs)) | Phân giải 5 cấp + cố định snapshot theo lớp + khóa quyền cấp trên | Thiếu lọc `deployment_key`+`tenant_key` ở vài truy vấn snapshot; frontend đọc alias `inheritance_mode`/`li_enabled` chưa khớp; `allow_custom_policy_override === 0` chưa chặn triệt để | Đã bổ sung scope `deployment_key`/`tenant_key`, đồng bộ alias binding, cưỡng chế lock chính sách cấp trên, bảo toàn `disambiguation_required: true` khi môn học thuộc nhiều khung chương trình |
| **Taxonomy & Profile Versioning** ([taxonomyAndProfileService.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/taxonomyAndProfileService.mjs)) | Cách ly Profile `OWNER_ONLY` theo tenant, không sửa bản phát hành | Thiếu kiểm tra `owner_tenant_key === scope.tenantKey` ở một số nhánh tạo/sửa/publish/entitlement; `seedSystemCatalog.mjs` lệch `deployment_key` khi boot | Đã khóa toàn bộ nhánh kiểm tra ownership/tenant, tách dữ liệu `OWNER_ONLY`, đồng bộ `deployment_key` cho 4 seed hệ thống |
| **Knowledge Mapping** ([knowledgeMappingService.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/knowledgeMappingService.mjs)) | Ánh xạ gắn phiên bản/snapshot, kiểm tra ownership khi import & backfill | `getCourseMappingCoverage` thiếu join `lessons`/`chapters`; import thiếu check target ownership; `backfillUnmappedInteractions` bỏ sót `EXCLUDED_REVEALED`/`HINT`/`RETRY` | Đã sửa join, kiểm tra ownership khi import và bảo toàn đầy đủ `evidence_policy` + tiền tố `idempotency_key` khi backfill |
| **Interaction Collector & Outbox** ([interactionCollector.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/interactionCollector.mjs), [outboxService.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/outboxService.mjs)) | Hook giao dịch an toàn, append-only, outbox lease/retry/replay chuẩn | Một số hook `collect*` nằm trong `tx()`; regrade gọi AI đồng bộ trên hot-path; hoàn tất/lỗi outbox thiếu `AND lease_owner = ?`; `studio.mjs` gọi `resolveLiScope` với biến `user` undefined | Đã đưa hook ra ngoài `tx()`, chuyển `:dkt:` replay sang async outbox (hủy job tăng dần cũ hơn), khóa `lease_owner`, vá `studio.mjs`, dọn KC mồ côi khi replay |
| **DKT HTTP Provider & Pseudonym** ([dktHttpProvider.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/providers/dktHttpProvider.mjs)) | Pseudonym hóa học viên, không gửi PII/timestamp sang AI Service, circuit breaker chuẩn | Dùng SHA-256 không key (`student_ref`) dễ đoán từ mã HV; gửi kèm `occurred_at`/`sequence_index`; circuit breaker ghi success trước `if (!resp.ok)`; bug `output_metric_type` & `validateCompatibility` | Thay bằng **HMAC-SHA256 có key & tách miền (`stu_<32hex>`)**, loại bỏ hoàn toàn `occurred_at`/`sequence_index`/PII, sửa circuit breaker, enforcing `first_attempt_only_for_dkt`, hỗ trợ `Shadow Mode` cho `EDNET_PART_GRANULARITY` mà vẫn chặn production |
| **Python AI Service** ([ai-service/app/main.py](file:///d:/LMS%20elearning/ai-service/app/main.py), [registry.py](file:///d:/LMS%20elearning/ai-service/app/registry.py), [schemas.py](file:///d:/LMS%20elearning/ai-service/app/schemas.py)) | API nội bộ khóa chặt, không lộ OpenAPI, ổn định đa luồng | `/openapi.json` & `/docs` còn mở; thiếu `max_length` list payload; tra cứu model lạ có nguy cơ evict cache; handler `async def` chặn event loop cho CPU PyTorch; lỗi `hidden_state` trả 500 | Đã đặt `openapi_url=None` (404), giới hạn `max_length=2500` (`500` batch), thêm `threading.Lock()` + mtime cache scan 2s chống evict, chuyển CPU inference sang sync `def` (threadpool), map `ValueError` -> `422 INVALID_HIDDEN_STATE` |
| **RBAC & Phạm vi dữ liệu API** ([routes.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/routes.mjs)) | Kiểm tra quyền & scope theo lớp/khoa, không lộ dữ liệu nội bộ | `GET /config/effective` thiếu check `classId` và lộ `bindings`/`chain`; `DELETE /bindings` thiếu scope; `recompute` nhận HV chưa ghi danh & model `RESEARCH_NON_COMMERCIAL`; HV dual-role TA bị nhận nhầm là HV | Đã vá toàn bộ `[P0-1]`, `[P1-7]`, `[P1-8]`, `[P2-8]`, lọc dữ liệu HV qua `sanitizeMasteryViewForStudent()` |

### 1.2. Đánh giá Chất lượng Mô hình Trung thực (`BKT_UNTOUCHED` vs `BKT_CALIBRATED` vs `DKT_PYTORCH`)

Số liệu thực nghiệm trích trực tiếp từ [dkt_toeic_lr_synth_v1/evaluation_report.json](file:///d:/LMS%20elearning/ai-service/artifacts/dkt_toeic_lr_synth_v1/evaluation_report.json) (`n_test = 36` HV, `2,291` lượt) và [dkt_ednet_part_research_v1/evaluation_report.json](file:///d:/LMS%20elearning/ai-service/artifacts/dkt_ednet_part_research_v1/evaluation_report.json) (`n_test = 18` user, `919` lượt):

| Bộ dữ liệu | Mô hình | AUC ↑ | Accuracy ↑ | Log Loss ↓ | Brier ↓ | ECE (10-bin) ↓ | Precision / Recall |
|---|---|---:|---:|---:|---:|---:|---|
| Synthetic (`2,291` lượt) | **Majority Baseline** | `0.49592` | `0.62200` | `0.66635` | `0.23672` | `0.03335` | `0.62200` / `1.00000` |
| Synthetic (`2,291` lượt) | **BKT Mặc định Production (`BKT_UNTOUCHED`)** | `0.58762` | `0.52466` | `0.71275` | `0.25880` | `0.15753` | `0.71429` / `0.39298` |
| Synthetic (`2,291` lượt) | **BKT Hiệu chỉnh (`BKT_CALIBRATED`)** | **`0.58787`** | **`0.61589`** | **`0.65815`** | **`0.23265`** | `0.05997` | `0.64054` / `0.87158` |
| Synthetic (`2,291` lượt) | **DKT PyTorch LSTM (128d)** | `0.54632` | `0.59843` | `0.66493` | `0.23589` | **`0.03558`** | `0.61871` / `0.92351` |
| EdNet-schema (`919` lượt) | **Majority Baseline** | `0.49449` | **`0.64527`** | **`0.65400`** | **`0.23065`** | **`0.02667`** | — |
| EdNet-schema (`919` lượt) | **BKT Mặc định Production (`BKT_UNTOUCHED`)** | **`0.58467`** | `0.56692` | `0.71441` | `0.25398` | `0.16400` | `0.66497` / `0.66273` |
| EdNet-schema (`919` lượt) | **BKT Hiệu chỉnh (`BKT_CALIBRATED`)** | `0.58384` | `0.62568` | `0.67339` | `0.23763` | `0.11498` | `0.66232` / `0.85666` |
| EdNet-schema (`919` lượt) | **DKT PyTorch LSTM (128d)** | `0.48577` | `0.64309` | `0.66310` | `0.23514` | `0.05667` | — |

- **Cold-start & Độ sâu tương tác (`BKT_UNTOUCHED`):** Trên `steps_1_3` có `AUC = 0.51332`, `Recall = 0.06452`, `ECE = 0.18809` (Synthetic) và `AUC = 0.52707`, `Recall = 0.08571`, `ECE = 0.25360` (EdNet-schema); lên `steps_11_plus` tăng rõ lên `AUC = 0.59502` / `0.60529`.
- **Kết luận khoa học:**
  1. Bắt buộc tách rạch ròi **`OBSERVED_SCORE`** (điểm quan sát thực tế), **`MASTERY_PROBABILITY`** (ước lượng năng lực BKT) và **`PREDICTED_CORRECTNESS`** (xác suất trả lời đúng bước kế tiếp của DKT) — cấm cộng gộp.
  2. `BKT_UNTOUCHED` đủ độ phân tách để **xếp hạng tương đối kỹ năng mạnh/yếu khi học viên đã có tối thiểu 3 minh chứng**, nhưng **chưa được hiệu chuẩn xác suất (`UNCALIBRATED_PRIOR`)** nên không được diễn giải như điểm thi TOEIC hay xác suất đậu tuyệt đối.
  3. Toàn bộ DKT artifact tiếp tục giữ `allow_production = false` (`RESEARCH_NON_COMMERCIAL` / `SYNTHETIC`).

---

## 2. Những Lỗi Đã Phát Hiện & Đã Sửa

1. **Bảo mật & Cô lập dữ liệu (`[P0-1]`, `[P0-2]`):**
   - Khóa `GET /learning-intelligence/config/effective` theo quyền lớp/khung CT và ẩn cấu trúc `bindings`/`chain`/`mandatory_locks` khỏi học viên.
   - Đổi `student_ref` sang **HMAC-SHA256 có khóa & tách miền (`stu_<32hex>`)**, xóa sạch `occurred_at`/`sequence_index`/PII trước khi gọi `ai-service`.
   - Khóa cô lập tenant trong `taxonomyAndProfileService.mjs`, `modelRegistryService.mjs`, `modelRouter.mjs`, `configResolver.mjs` và đồng bộ `deployment_key` trong `seedSystemCatalog.mjs`.
2. **Toàn vẹn dữ liệu & Xử lý bất đồng bộ (`[P1]`):**
   - Chuyển hook `collect*` ra ngoài `tx()`, thay hot-path AI HTTP bằng async outbox `REPLAY_STUDENT` (cùng khóa `:dkt:` hủy job incremental cũ), siết `AND lease_owner = ?` trong `outboxService.mjs`.
   - Khắc phục `studio.mjs` (`resolveLiScope`), `knowledgeMappingService.mjs` (import ownership + `lessons`/`chapters` join + giữ policy/idempotency khi backfill), `baseProvider.mjs` (`evaluateMasteryBand` trả `'PRELIMINARY'` khi `0 < n < minPrelim`).
   - Chặn `DELETE /config/bindings` ngoài phạm vi khoa/bộ môn, chặn `POST /recompute` cho học viên chưa ghi danh hoặc model `RESEARCH_NON_COMMERCIAL`, thêm check `can_view_roster` cho `shadow-evaluate`.
3. **Sửa lỗi Frontend & Browser E2E Audit (`[P2]` + E2E):**
   - Dual-role `STUDENT + TEACHING_ASSISTANT` được kiểm tra quyền trợ giảng/giảng viên trước khi rơi vào luồng học viên.
   - Sửa lọc KC theo `stable_key` (`KnowledgeMappingFields.tsx`, `CourseLearningIntelligencePanel.tsx`), ánh xạ nhãn hiển thị cho `dimensions_json` (`QuestionDetailDrawer.tsx`), đồng bộ alias binding (`LearningIntelligenceAdminPage.tsx`).
   - Xử lý 3 lỗi thực tế phát hiện qua Live Browser E2E: làm tròn điểm `pctNumber` trong `StudentMasteryPanel.tsx` (`Math.min(100, Math.max(0, Math.round(Number(val) * 1000) / 10))`), xếp dọc card Nhóm kỹ năng trong `ClassMasteryAnalyticsTab.tsx` để không cắt chữ ở `1366px`, và thay thế mã `UPPER_SNAKE_CASE` (`kc_code`) thô trên UI bằng tên tiếng Việt chuẩn (`kc_name`/`group_name`).

---

## 3. Các API Đã Chuẩn Hóa & Bổ Sung (Phase 4)

- Chuẩn hóa payload tại [aggregationService.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/aggregationService.mjs) & [routes.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/routes.mjs):
  - **5 `data_status` tường minh:** `NO_EVIDENCE` (`score = null`, không bao giờ biến thành `0`), `INSUFFICIENT_EVIDENCE`, `EVALUATED`, `PENDING`, `STALE`.
  - Bổ sung `computation_status` (`UP_TO_DATE` | `PENDING` | `STALE`) và `calibration_status` (`DIRECT_OBSERVATION` | `CALIBRATED` | `UNCALIBRATED_PRIOR`).
  - Hỗ trợ `evidence_scope=CLASS|PROFILE`, bộ lọc ngày `from`/`to` (tính chiếu read-only trong bộ nhớ, không làm bẩn DB), `include_timeline=1` và `include_evidence=1` (drill-down minh chứng đã lọc bỏ đáp án).
- **Endpoints chính:**
  - `GET /classes/:classId/learning-intelligence/snapshot`
  - `GET /classes/:classId/learning-intelligence/mastery` *(alias `/dashboard`)*
  - `GET /classes/:classId/learning-intelligence/students/:studentId/mastery` *(alias `/students/:studentId`)*
  - `GET /learn/classes/:classId/mastery-summary` *(hỗ trợ `?silent=1` cho tab discovery không gây HTTP 403 console noise)*
  - `POST /classes/:classId/learning-intelligence/recompute`

---

## 4. Danh sách File Thay Đổi / Bổ Sung

- **Python AI Service:** [ai-service/app/schemas.py](file:///d:/LMS%20elearning/ai-service/app/schemas.py), [ai-service/app/registry.py](file:///d:/LMS%20elearning/ai-service/app/registry.py), [ai-service/app/main.py](file:///d:/LMS%20elearning/ai-service/app/main.py), [ai-service/tests/test_fastapi_internal_api.py](file:///d:/LMS%20elearning/ai-service/tests/test_fastapi_internal_api.py)
- **Backend Learning Intelligence:** [routes.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/routes.mjs), [aggregationService.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/aggregationService.mjs), [configResolver.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/configResolver.mjs), [taxonomyAndProfileService.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/taxonomyAndProfileService.mjs), [knowledgeMappingService.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/knowledgeMappingService.mjs), [interactionCollector.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/interactionCollector.mjs), [outboxService.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/outboxService.mjs), [masteryEngine.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/masteryEngine.mjs), [modelRegistryService.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/modelRegistryService.mjs), [modelRouter.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/modelRouter.mjs), [seedSystemCatalog.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/seedSystemCatalog.mjs), [providers/baseProvider.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/providers/baseProvider.mjs), [providers/dktHttpProvider.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/providers/dktHttpProvider.mjs)
- **Backend LMS+ Hooks & Tests:** [assessmentsAndAssignments.mjs](file:///d:/LMS%20elearning/backend/teaching/assessmentsAndAssignments.mjs), [studio.mjs](file:///d:/LMS%20elearning/backend/teaching/studio.mjs), [learning_intelligence_phase1_test_suite.mjs](file:///d:/LMS%20elearning/tests/learning_intelligence_phase1_test_suite.mjs), [learning_intelligence_phase2_test_suite.mjs](file:///d:/LMS%20elearning/tests/learning_intelligence_phase2_test_suite.mjs), [learning_intelligence_phase3_test_suite.mjs](file:///d:/LMS%20elearning/tests/learning_intelligence_phase3_test_suite.mjs), [learning_intelligence_phase4_test_suite.mjs](file:///d:/LMS%20elearning/tests/learning_intelligence_phase4_test_suite.mjs) *(mới)*
- **Frontend:** [ClassMasteryAnalyticsTab.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/pages/classes/ClassMasteryAnalyticsTab.tsx) *(mới)*, [StudentMasteryPanel.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/pages/student/StudentMasteryPanel.tsx) *(mới)*, [ClassDetailPage.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/pages/classes/ClassDetailPage.tsx), [StudentPages.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/pages/student/StudentPages.tsx), [api.ts](file:///d:/LMS%20elearning/frontend/src/teaching/api.ts), [apiTypes.ts](file:///d:/LMS%20elearning/frontend/src/teaching/apiTypes.ts), [ui.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/ui.tsx), [KnowledgeMappingFields.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/components/KnowledgeMappingFields.tsx), [QuestionDetailDrawer.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/components/QuestionDetailDrawer.tsx), [CourseLearningIntelligencePanel.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/pages/courses/panel/CourseLearningIntelligencePanel.tsx), [LearningIntelligenceAdminPage.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/pages/LearningIntelligenceAdminPage.tsx)
- **Tài liệu:** [04-api-specification.md](file:///d:/LMS%20elearning/docs/learning-intelligence/04-api-specification.md), [05-ui-ux-design.md](file:///d:/LMS%20elearning/docs/learning-intelligence/05-ui-ux-design.md), [11-model-evaluation.md](file:///d:/LMS%20elearning/docs/learning-intelligence/11-model-evaluation.md), [13-implementation-roadmap.md](file:///d:/LMS%20elearning/docs/learning-intelligence/13-implementation-roadmap.md), [PHASE_4_AUDIT_AND_REPORT.md](file:///d:/LMS%20elearning/docs/learning-intelligence/PHASE_4_AUDIT_AND_REPORT.md) *(mới)*

---

## 5. Giao diện Đã Triển khai (Phase 4)

- **Giảng viên ([ClassMasteryAnalyticsTab.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/pages/classes/ClassMasteryAnalyticsTab.tsx) trong [ClassDetailPage.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/pages/classes/ClassDetailPage.tsx)):**
  - Chỉ hiện tab **Phân tích năng lực** khi lớp đã bật Learning Intelligence.
  - Banner trạng thái hiệu chuẩn (`calibration_status` + `computation_status`), 4 thẻ KPI (`Sĩ số / Có dữ liệu`, `Trung bình lớp`, `Cần hỗ trợ`, `Đủ dữ liệu`), bộ lọc Phạm vi minh chứng (`Trong lớp này` / `Hồ sơ năng lực học viên`), Từ ngày – Đến ngày, Nhóm kỹ năng, Chiều phân loại (TOEIC Part 1–7) và Trạng thái dữ liệu.
  - Heatmap **Học viên × Kiến thức** (`tabular-nums`, giữ `-` / `Chưa có minh chứng` rõ ràng), bảng **Nhóm kiến thức** & **TOEIC Part 1–7** tách biệt `Observed Score` và `Mastery Score`, bảng **Học viên cần hỗ trợ** và **Slide-over Drawer chi tiết học viên** kèm biểu đồ SVG đa ngày & **Evidence Drill-Down** từng câu làm bài.
- **Học viên ([StudentMasteryPanel.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/pages/student/StudentMasteryPanel.tsx) trong [StudentPages.tsx](file:///d:/LMS%20elearning/frontend/src/teaching/pages/student/StudentPages.tsx)):**
  - Tab **Năng lực học tập** chỉ hiển thị khi cấu hình cho phép (`?silent=1` -> `enabled: true`).
  - Tổng quan năng lực, tiến độ theo từng nhóm kỹ năng / Part, biểu đồ tiến bộ SVG theo ngày, 3 nhóm rõ ràng: **Đã thành thạo**, **Cần cải thiện**, **Chưa đủ dữ liệu đánh giá**.
  - **Không chứa thuật ngữ ML** (`BKT`, `DKT`, `AUC`, `ECE`, `Hidden State`), **không đưa gợi ý luyện tập tự động**, có đầy đủ Loading / Empty / Error state và tuân thủ Impeccable Design System (`0` hex cứng, `0` tràn UI).

---

## 6. Kết quả Kiểm thử Thực tế

| Bộ kiểm thử | Môi trường | Kết quả |
|---|---|---|
| `python -m pytest tests -q` ([ai-service](file:///d:/LMS%20elearning/ai-service)) | Python 3.13.9 + PyTorch 2.10.0+cpu | **`6 passed, 0 failed`** |
| `node tests/learning_intelligence_phase4_test_suite.mjs` | SQLite & PostgreSQL 18 | **SQLite `7/7 passed`**; **PG18 `7/7 passed`** |
| `node tests/learning_intelligence_phase1_test_suite.mjs` | SQLite & PostgreSQL 18 | **SQLite `6/6 passed`**; **PG18 `6/6 passed`** |
| `node tests/learning_intelligence_phase2_test_suite.mjs` | SQLite & PostgreSQL 18 | **SQLite `5/5 passed`**; **PG18 `5/5 passed`** |
| `node tests/learning_intelligence_phase3_test_suite.mjs` | SQLite & PostgreSQL 18 | **SQLite `4/4 passed`**; **PG18 `4/4 passed`** |
| Core LMS+ Regression Suites (`security_audit`, `outcomes_short_term`, `edumate_banks_matrix_variants`, `lesson_studio`) | SQLite | **`12/12` + `9/9` + `9/9` + `12/12` passed (`42/42`)** |
| Frontend `npx tsc --noEmit; npm run build` | TypeScript + Vite | **`0` lỗi biên dịch, build thành công (`5.31s`)** |
| Impeccable Static Audit (`impeccable_audit.mjs`) | Frontend source | **`0` vấn đề** |
| Live Browser E2E (PG18 + AI Service `:8010` + Backend `:8000` + Vite `:5173`) | Chromium headless | Giảng viên & Học viên đều tải sạch (`0` HTTP >= 400, `0` từ khóa ML ở cổng HV, `0` key thô trên bảng; đã dọn sạch dữ liệu fixture `CLEANUP_DONE`) |

---

## 7. Các Giới hạn Còn Tồn tại

1. **Chưa hiệu chuẩn BKT trên dữ liệu học viên thật (`UNCALIBRATED_PRIOR`):** Tham số mặc định `BKT_UNTOUCHED` có `ECE` cao (`0.15753`–`0.16400`) và bảo thủ ở 1–3 câu đầu (`Recall 0.06452`). Cần thu thập chuỗi dữ liệu thật trước khi hiệu chuẩn lại tham số (`BKT_CALIBRATED`) hoặc nâng cấp DKT lên `APPROVED`.
2. **Kiến trúc Multi-tenant mức single-deployment:** Hệ thống cô lập theo `deployment_key` + `tenant_key` trên mỗi instance, chưa chuyển toàn bộ lõi LMS+ sang multi-tenant database dùng chung toàn cục.
3. **DKT Artifact ở trạng thái nghiên cứu (`allow_production = false`):** DKT trên tập `120–240` mẫu vẫn đạt AUC thấp hơn BKT và bản EdNet chỉ có `RESEARCH_NON_COMMERCIAL`. Chỉ được bật Shadow Evaluation, bị khóa hoàn toàn trên cổng học viên.
4. **Tính năng Phase 5 chưa triển khai:** Kiểm tra năng lực đầu vào (`DIAGNOSTIC`), Adaptive Practice, sinh đề thích ứng và gợi ý bài học/bài tập tự động chưa nằm trong phạm vi hiện tại.

---

## 8. Đánh giá Khả năng Đưa Phase 4 Vào Sử dụng Thực tế

- **Khuyến nghị: Sẵn sàng triển khai thực tế ở mức Phân tích & Chẩn đoán hỗ trợ (Decision-Support Analytics)** với **`BKT` mặc định / `Evidence-based Scoring`** cho các môn học **chủ động bật** Learning Intelligence, với 3 điều kiện vận hành bắt buộc giữ nguyên:
  1. Giữ nguyên banner minh bạch `UNCALIBRATED_PRIOR` để giảng viên hiểu chỉ số BKT là ước lượng tham khảo theo lịch sử minh chứng thực tế (`EVALUATED` vs `INSUFFICIENT_EVIDENCE` vs `NO_EVIDENCE`), tách biệt khỏi điểm tổng kết và chuẩn đầu ra chốt.
  2. Giữ `allow_production = false` cho mọi artifact DKT hiện tại; chỉ kích hoạt DKT vào vận hành chính thức sau khi huấn luyện trên dữ liệu hợp lệ quy mô lớn và vượt qua ngưỡng kiểm định `AUC`/`LogLoss`/`ECE`.
  3. Không sử dụng điểm dự đoán làm điều kiện xét hoàn thành khóa học chính thức.
