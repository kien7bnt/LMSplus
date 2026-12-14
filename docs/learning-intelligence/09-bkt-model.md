# 09. Đặc tả Engine Dự đoán Thành thạo: BKT, Evidence Scoring & Model Router

> [!NOTE]
> **Trạng thái tài liệu:** **PHASE 2 ĐÃ TRIỂN KHAI & KIỂM CHỨNG** trên cả **SQLite** và **PostgreSQL 18** (Migration `032`, Provider Registry, `BktProvider`, `EvidenceProvider`, `ExternalModelStubProvider`, `ModelRouter`, `MasteryEngine`, `AggregationService`, Outbox integration và tab Admin *Mô hình & Bộ định tuyến*).

---

## 1. Kiến trúc Pluggable Model Providers

Toàn bộ lớp suy luận chạy thuần Node.js ESM (`Vercel Serverless compatible`) thông qua hợp đồng chuẩn từ [providerRegistry.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/providerRegistry.mjs) và [baseProvider.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/providers/baseProvider.mjs):

| Provider Code | File triển khai | Metric đầu ra (`output_metric_type`) | Minh chứng hỗ trợ | Trạng thái trong Phase 2 |
|---|---|---|---|---|
| `BKT` | [bktProvider.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/providers/bktProvider.mjs) | `MASTERY_PROBABILITY` | `BINARY` (`is_correct ∈ {0, 1}`) | Hoạt động mặc định cho mọi Profile |
| `EVIDENCE` | [evidenceProvider.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/providers/evidenceProvider.mjs) | `OBSERVED_SCORE` | `BINARY`, `SCORE` | Hoạt động song song đối chiếu |
| `DKT` / `EXTERNAL` | [externalModelStubProvider.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/providers/externalModelStubProvider.mjs) | `PREDICTED_CORRECTNESS` / `MASTERY_PROBABILITY` | `BINARY` | Cầu nối dự phòng Phase 3 (`checkHealth()` trả offline → kích hoạt fallback BKT) |

Mỗi Provider đều cài đặt chung giao diện: `getProviderInfo()`, `getSupportedEvidenceTypes()`, `checkHealth()`, `validateCompatibility({ profileVersion, taxonomy, modelVersion })`, `initStudentState({ modelVersion })`, `updateStateFromInteractions(...)`, `rebuildStateFromHistory(...)` và `predict(...)`.

---

## 2. Mô hình Bayesian Knowledge Tracing (`BktProvider`)

### 2.1. Tham số & Ràng buộc nhận dạng
Bộ tham số mặc định khởi tạo hiệu chỉnh cho trắc nghiệm 4 lựa chọn (`DEFAULT_BKT_PARAMS`):
- $P(L_0) = 0.20$ (`p_init`): Xác suất học viên đã nắm kiến thức trước khi có tương tác.
- $P(T) = 0.06$ (`p_learn`): Xác suất chuyển hóa từ chưa biết sang đã biết sau một bước làm đúng (ở bước làm sai được giảm tốc còn $P(T) \times 0.25 = 0.015$).
- $P(G) = 0.25$ (`p_guess`): Xác suất đoán đúng khi chưa biết (phù hợp trắc nghiệm 4 đáp án).
- $P(S) = 0.15$ (`p_slip`): Xác suất sơ suất trả lời sai dù đã nắm kiến thức.
- $P(F) = 0.03$ (`p_forget`): Hệ số suy giảm nhẹ giúp không bị khóa cứng ở trần tuyệt đối.
- $\text{max\_prior} = 0.95$: Trần tiên nghiệm tối đa để câu sai từ đỉnh vẫn phản ánh mức giảm thực chất.

> [!IMPORTANT]
> **Minh bạch học thuật (`is_calibrated = 0`):** Bộ tham số `0.20 / 0.06 / 0.25 / 0.15` (cùng `p_forget = 0.03`, `max_prior = 0.95`, `learn_on_incorrect_scale = 0.25`) được đánh dấu `parameter_origin: "RECALIBRATED_MCQ4_DEFAULT"` và `is_calibrated: false` cả ở CSDL lẫn giao diện quản trị (hiệu chỉnh hợp lý cho trắc nghiệm 4 lựa chọn, chưa hiệu chỉnh thực nghiệm trên dữ liệu thật của trung tâm).

Hàm `validateBktParameters()` cho phép cấu hình ghi đè theo nhóm (`group_overrides`) và từng kiến thức (`kc_overrides`), đồng thời cưỡng chế kiểm tra (trả `422 BKT_INVALID_PARAMETERS`):
- `p_init`, `p_guess`, `p_slip` $\in [0.001, 0.999]$; `p_learn` $\in [0, 0.999]$.
- `p_forget` $\in [0, 0.5]$; `max_prior` $\in [0.5, 1.0]$; `learn_on_incorrect_scale` $\in [0, 1.0]$.
- Ràng buộc nhận dạng chuẩn: $P(G) + P(S) < 1.0$.
- Ghi chú tương thích ngược: các mô hình chỉ truyền bộ 4 tham số cổ điển `{ p_init, p_learn, p_guess, p_slip }` giữ nguyên hành vi 4-tuple chuẩn (`p_forget = 0`, `max_prior = 1`, `learn_on_incorrect_scale = 1`).

### 2.2. Công thức Cập nhật Hậu nghiệm Bayes & Chuyển trạng thái
Với mỗi tương tác `ELIGIBLE`, `MAPPED`, `GRADED`, `BINARY` đến đúng thứ tự cho cùng `primary_kc_stable_key`:

1. **Giới hạn tiên nghiệm chống bão hòa trần:**
   $$P_{\text{prior}} = \min\bigl(\text{max\_prior},\; P(L_{t-1})\bigr)$$
2. **Cập nhật hậu nghiệm Bayes theo quan sát $Y_t \in \{0, 1\}$ (`applyBktStep`):**
   - Nếu trả lời đúng ($Y_t = 1$):
     $$P(L_t \mid Y_t = 1) = \frac{P_{\text{prior}}(1 - P(S))}{P_{\text{prior}}(1 - P(S)) + (1 - P_{\text{prior}})P(G)}$$
   - Nếu trả lời sai ($Y_t = 0$):
     $$P(L_t \mid Y_t = 0) = \frac{P_{\text{prior}}P(S)}{P_{\text{prior}}P(S) + (1 - P_{\text{prior}})(1 - P(G))}$$
3. **Chuyển trạng thái tiếp thu kiến thức & suy giảm nhẹ:**
   $$P_{\text{eff}}(T) = \begin{cases} P(T), & Y_t = 1 \\ P(T) \cdot \text{learn\_on\_incorrect\_scale}, & Y_t = 0 \end{cases}$$
   $$P(L_t) = P(L_t \mid Y_t)\bigl(1 - P(F)\bigr) + \bigl(1 - P(L_t \mid Y_t)\bigr) \cdot P_{\text{eff}}(T)$$
4. **Chỉ số chẩn đoán phụ đi kèm (giữ tách biệt khỏi $P(L_t)$):**
   $$P(\text{correct}_{t+1}) = P(L_t)(1 - P(S)) + (1 - P(L_t))P(G)$$

---

## 3. `EvidenceProvider` & Phân biệt 4 Trạng thái Dữ liệu

`EvidenceProvider` tính trực tiếp `OBSERVED_SCORE` $= \frac{\sum \text{earned\_points}}{\sum \text{max\_points}}$ trên mọi tương tác hợp lệ (`BINARY` và `SCORE`). Hệ thống phân tách rạch ròi 4 trạng thái thông qua hàm `evaluateMasteryBand()`:

1. **Chưa có minh chứng (`NO_EVIDENCE`):** `eligible_evidence_count === 0` $\Rightarrow$ `metric_value = null`, `mastery_level_code = 'INSUFFICIENT_DATA'`. Tuyệt đối không gán `0%`.
2. **Điểm 0% thực tế:** Khi có minh chứng nhưng `earned_points = 0` trên `max_points > 0` $\Rightarrow$ `metric_value = 0` (`OBSERVED_SCORE` = 0%, `NOT_MASTERED`), khác biệt hoàn toàn với `null`.
3. **Tạm tính (`PRELIMINARY`):** `min_evidence_preliminary <= eligible_count < min_evidence_confident` (mặc định `1..2` minh chứng) $\Rightarrow$ giữ `mastery_level_code = 'INSUFFICIENT_DATA'`, ghi mức gợi ý vào `preliminary_level_code` và vẫn trả `metric_value` để tham khảo sớm.
4. **Đủ độ tin cậy (`CONFIDENT`):** `eligible_count >= min_evidence_confident` (mặc định $\ge 3$ minh chứng) $\Rightarrow$ gán mức từ `mastery_policy.levels` (`NOT_MASTERED`, `DEVELOPING`, `BASIC`, `PROFICIENT`, `ADVANCED`).

---

## 4. `ModelRouter` & Cổng Kiểm soát Bản quyền

[modelRouter.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/modelRouter.mjs) chịu trách nhiệm chọn mô hình hợp lệ qua hàm `routeModelForConfig()`:

1. **Cổng kiểm soát bản quyền (`RESEARCH_NON_COMMERCIAL`):** Khi `requireProductionApproved = true`, mọi `mastery_model_versions` có `license_scope = 'RESEARCH_NON_COMMERCIAL'` hoặc chưa được phê duyệt (`approval_status !== 'APPROVED'` hoặc `allow_production !== 1`) đều bị chặn khỏi môi trường đào tạo chính thức (API tạo/cập nhật model trong [modelRegistryService.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/modelRegistryService.mjs) cũng trả `422 LICENSE_BLOCKS_PRODUCTION` nếu cố bật `allow_production = true` cho artifact nghiên cứu).
2. **Kiểm tra tương thích (`validateModelCompatibility`):** Khớp `profile_id`, `profile_version_id` (khi model ràng buộc phiên bản cụ thể), `taxonomy_id`, tập KC và loại minh chứng.
3. **Kiểm tra sẵn sàng & Fallback:** Gọi `provider.checkHealth()`. Nếu Provider ưu tiên (VD: `DKT` chưa kết nối AI Service trong Phase 2) không khả dụng hoặc chưa có model hợp lệ, Router tự động chuyển xuống chuỗi ưu tiên dự phòng `[preferredProvider, 'BKT', 'EVIDENCE']` và ghi đầy đủ `fallback_used`, `fallback_reason`, `routing_trace`.

---

## 5. `MasteryEngine`: Tăng tiến $O(1)$ vs Deterministic Markov Replay & Cô lập Trạng thái

[masteryEngine.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/masteryEngine.mjs) đồng bộ trạng thái trong bảng `student_model_states` (trạng thái Markov/bộ đếm đầy đủ) và `student_mastery_states` (bảng đọc nhanh theo từng KC):

- **Tách biệt tuyệt đối:** Mỗi bản ghi khóa theo `(deployment_key, tenant_key, student_id, profile_id, model_version_id)`. Một học viên học qua hai Profile khác nhau dùng chung cây `ENG_CORE` không bị gộp nhầm xác suất; và không bao giờ sao chép hidden state giữa các `model_version_id`.
- **Cập nhật tăng tiến $O(1)$:** Áp dụng khi tương tác mới có `grading_revision === 1` và thời điểm `occurred_at >= last_occurred_at` của `student_model_states`.
- **Deterministic Full-History Replay (`rebuildStudentProfileMastery`):** Kích hoạt tự động khi phát hiện tương tác đến muộn không theo thứ tự, `grading_revision > 1` (chấm lại tay hoặc duyệt phúc khảo làm vô hiệu hóa revision cũ), hoặc chạy `backfill-unmapped`. Toàn bộ tương tác có `is_effective_revision = 1` được sắp xếp cố định theo `occurred_at ASC, COALESCE(sequence_index, 0) ASC, recorded_at ASC, id ASC` và chạy lại từ `initStudentState()`, bảo đảm bất biến Markov và không bao giờ cộng đúp revision cũ/mới.

---

## 6. `AggregationService`: Tổng hợp Đa trục & Bảo vệ Mẫu số

[aggregationService.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/aggregationService.mjs) cung cấp góc nhìn theo học viên, lớp học và theo nhiều trục cấu hình động (`aggregateKcRecords`, `getStudentMasteryView`, `getClassMasteryOverview`):

1. **Loại trừ `NO_EVIDENCE` khỏi mẫu số & Tổng hợp đều theo chủ điểm (`KC_EQUAL_MEAN`):** Chỉ các KC có `prediction_status !== 'NO_EVIDENCE'` và `metric_value !== null` tham gia trung bình chung (mặc định dùng `KC_EQUAL_MEAN` để không bị lệch trọng số khi làm nhiều câu ở một chủ điểm đang cao; vẫn hỗ trợ `EVIDENCE_WEIGHTED_MEAN` khi Profile chỉ định tường minh). Song song trả riêng `assessed_kcs`, `total_kcs`, `coverage_pct` để không hiểu nhầm kiến thức chưa học là `0%`.
2. **Bảo vệ không trộn Metric (`CROSS_METRIC_MERGE_FORBIDDEN`):** Trả lỗi `422` nếu tập KC đầu vào trộn lẫn các `metric_type` khác nhau (VD: `MASTERY_PROBABILITY` của BKT và `OBSERVED_SCORE` của Evidence).
3. **Liên tục xuyên khóa học vs Dữ liệu cục bộ lớp (`class_scoped_evidence`):** Dữ liệu `student_mastery_states` theo `(student_id, profile_id)` theo suốt lộ trình học viên giữa các lớp dùng chung một Profile (VD: *TOEIC 450+ $\to$ TOEIC 650+*), trong khi trường `class_scoped_evidence` thống kê riêng phần đóng góp trong phạm vi lớp hiện tại.
4. **Phân nhóm đa trục:** Tự động sinh bảng tổng hợp theo cấu trúc cây danh mục (`by_taxonomy_group`), nhóm tổng hợp của Profile (`by_profile_group`, VD: *Listening / Reading*) và từng giá trị chiều phân loại (`by_dimension`, VD: *Part 1–7* hoặc *Lý thuyết / Đọc hiểu code*).
