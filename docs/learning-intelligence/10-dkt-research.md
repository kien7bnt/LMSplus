# 10. Nghiên cứu Deep Knowledge Tracing (DKT) & Dịch vụ AI Độc lập (`ai-service/`)

> [!NOTE]
> **Trạng thái tài liệu:** **PHASE 3 ĐÃ TRIỂN KHAI & KIỂM CHỨNG** trên Python 3.13.9 (`FastAPI` + `PyTorch 2.10.0+cpu`), Node.js ESM (`dktHttpProvider.mjs`, non-blocking `:dkt:<modelId>` outbox, `shadowEvaluateClassModel`), SQLite + PostgreSQL 18, và giao diện Quản trị. File `backend/main.py` legacy hoàn toàn không được sử dụng.

---

## 1. Mục tiêu & Giới hạn Nghiên cứu của Phase 3

- **Tách rời hoàn toàn runtime AI nặng:** Node.js ESM trên Vercel Serverless (`api/index.mjs`) chỉ chạy **Evidence-based Scoring** và **BKT**. Toàn bộ tiền xử lý EdNet, huấn luyện PyTorch LSTM và suy luận DKT đặt tại thư mục độc lập `ai-service/` (Docker profile `ai`, cổng mặc định `8010`).
- **Generic Core không hard-code TOEIC:** `DktLstmModel` nhận tham số `num_kcs` động từ `vocabulary.json` (`2*K + 2` embedding tokens), dùng chung được cho tập `44` Knowledge Components của `TOEIC_LR`, tập `7` Part nghiên cứu của EdNet (`TOEIC.PART_1`..`PART_7`), hoặc bất kỳ lĩnh vực nào (Lập trình, Toán, Ngoại ngữ khác).
- **Bảo vệ đường nóng học tập & bản quyền:**
  - Mọi bài nộp của học viên (`inlineHotPath: true`) không bao giờ gọi HTTP đồng bộ sang `ai-service/`. Node.js chỉ ghi tương tác vào `learning_interactions`, cập nhật tức thời BKT/Evidence nội bộ, và đẩy job nền (`mastery_processing_jobs`, `payload.sync_mode = 'DKT_ASYNC'`, `sequence_key = '<base>:dkt:<modelId>'`).
  - DKT mặc định giữ ở trạng thái `RESEARCH` / `SHADOW` (`allow_production = false`). Mọi artifact huấn luyện từ tập Riiid EdNet (`CC-BY-NC-4.0`) mang `license_scope = 'RESEARCH_NON_COMMERCIAL'` và bị khóa cứng tại `ModelRegistryService` (`HTTP 422 LICENSE_BLOCKS_PRODUCTION`).

---

## 2. Kiến trúc `ai-service/` & Mô hình PyTorch DKT

### 2.1. Cấu trúc thư mục

| Thành phần | File | Trách nhiệm |
|---|---|---|
| API nội bộ & Guard | `ai-service/app/{config,schemas,registry,inference,main}.py` | FastAPI `/internal/v1/*`, xác thực HMAC `X-LMS-Internal-Token`, cache checkpoint LRU, không chứa PII. |
| Kiến trúc DKT | `ai-service/models/dkt_lstm.py` | Lớp `DktLstmModel`: `Embedding(2*K+2, 64) -> LSTM(64, 128, 1) -> Dropout(0.2) -> Linear(128, K)` + `torch.sigmoid`. |
| Tiền xử lý EdNet | `ai-service/preprocessing/ednet/{license_guard,pipeline}.py` | Kiểm soát giấy phép `CC-BY-NC-4.0`, đọc 11 bước `questions.csv` + `KT1/u*.csv`, tách theo học viên. |
| Sinh dữ liệu Synthetic | `ai-service/preprocessing/synthetic_generator.py` | Sinh chuỗi tương tác đa kỹ năng theo đúng 44 stable key của `TOEIC_LR` (`ENG.GRAM/VOCAB/LIST/READ.*`) + fixture EdNet schema. |
| Baseline đối chứng | `ai-service/providers/{majority,bkt}.py` | `MajorityRateBaseline` & `BktBaselinePredictor` (khớp tham số trên tập Train hoặc mặc định) chạy chung giao thức đánh giá next-step. |
| Huấn luyện & Đánh giá | `ai-service/training/train_dkt.py`, `evaluation/evaluate_models.py` | Chống rò rỉ tương lai (`build_next_step_tensors`), masked `BCEWithLogitsLoss`, `Adam(lr=0.001)`, `EarlyStopping`, 7 metric + slice. |
| Kiểm thử | `ai-service/tests/test_{preprocessing_and_leakage,dkt_training_and_eval,fastapi_internal_api}.py` | Kiểm thử tách học viên, bảo toàn thứ tự `bundle_id`, zero-future-leakage, license gate, token 401/403, missing `.pt` 503. |

### 2.2. Mã hóa Chuỗi & Kiểm soát Rò rỉ Tương lai

- Với `K` Knowledge Components có chỉ số `0 .. K-1`:
  - Token đầu vào tại bước $t$: `token = kc_idx + (K if is_correct else 0)`.
  - Token bắt đầu `<BOS>`: `2 * K + 1`; token đệm `<PAD>`: `2 * K`.
- **Dự đoán bước kế tiếp (Next-Step Prediction):** Để dự đoán câu hỏi ở vị trí $t$, `DktLstmModel` **chỉ được phép** sử dụng hidden state $(h_{t-1}, c_{t-1})$ sau khi đã quan sát $[0 \dots t-1]$ (tại $t=0$ dùng `<BOS>`).
- Tuyệt đối không đưa kết quả đúng/sai của chính câu ở bước $t$ vào đầu vào dự đoán $P(\text{correct}_t)$, và tuyệt đối không chia chung một `student_ref` giữa các tập `train` / `val` / `test`.

---

## 3. Pipeline Tiền xử lý Riiid EdNet (`CC-BY-NC-4.0`)

1. **Cổng bản quyền (`license_guard.py`):** Khi `dataset_origin == 'EDNET_PUBLIC_RESEARCH'`, bắt buộc `license_scope = 'RESEARCH_NON_COMMERCIAL'` và `allow_production = False`.
2. **Làm sạch & Sắp xếp 11 bước (`pipeline.py`):**
   - Nạp metadata câu hỏi từ `contents/questions.csv` (`question_id`, `bundle_id`, `part`, `tags`, `correct_answer`).
   - Quét từng file `KT1/u*.csv`, chuẩn hóa cột `timestamp`, `solving_id`, `question_id`, `user_answer`, `elapsed_time`.
   - Loại bỏ dòng bỏ trống (`user_answer` rỗng / null), tính `is_correct = (user_answer == correct_answer)`.
   - Sắp xếp ổn định theo `(timestamp, bundle_id, question_id, original_row_idx)` để giữ nguyên trật tự câu chùm (`bundle_id`).
   - Ánh xạ sang `TOEIC.PART_1..PART_7` (nghiên cứu cấp Part) hoặc ánh xạ tường minh qua `verified_tag_map`.
   - Chia tập xác định theo hash học viên (`split_by_student`, tỷ lệ mặc định 70% Train / 15% Val / 15% Test).

---

## 4. Cầu nối Node.js, An toàn Lỗi & Shadow Evaluation

### 4.1. `dktHttpProvider.mjs`
- Timeout ngắn `AbortSignal.timeout(1500)` kết hợp Circuit Breaker (`resetDktCircuitBreaker`, ngưỡng mở mạch khi lỗi liên tiếp) để không làm nghẽn sự kiện Node.js.
- Nếu chưa cấu hình `LMSPLUS_AI_SERVICE_URL`, `checkHealth()` trả về trạng thái chưa kích hoạt ngay ở `0ms` mà không mở socket mạng.
- Danh tính học viên gửi sang `ai-service/` được băm ẩn danh một chiều `SHA-256` (`anonymizeStudentRef`), không gửi họ tên, email hay mã sinh viên gốc.
- Không bao giờ chia sẻ hidden state `(h_n, c_n)` giữa các phiên bản mô hình khác nhau: `compat.mjs` & `replay` ép buộc tái dựng state từ lịch sử khi đổi `model_version_id`.

### 4.2. Hàng đợi Bất đồng bộ & Cơ chế Giữ Tương thích Migration `031`
- Do ràng buộc `CHECK (job_type IN ('INTERACTION_CAPTURED', 'REVISION_INVALIDATION', 'REPLAY_STUDENT', 'BACKFILL_APPLIED'))` trong Migration `031`, `outboxService.mjs` sử dụng `jobType = 'INTERACTION_CAPTURED'` hoặc `'REPLAY_STUDENT'` kèm `payload.sync_mode = 'DKT_ASYNC'` và `sequenceKey = '<base>:dkt:<modelId>'` để cô lập hoàn toàn hàng đợi DKT với luồng BKT/Evidence.
- Sử dụng bộ đệm `processed_ids` + cursor theo thời gian/ID trong `student_model_states.state_payload_json` nhằm chống đếm lặp khi nhiều câu hỏi hoặc câu con trong cùng một lần nộp bài có cùng `occurred_at`.
- Khi một job `DKT_ASYNC` gặp `ai-service` lỗi hoặc `503`, `masteryEngine` ném lỗi có kiểm soát để Outbox chuyển job sang `RETRY_WAIT` (thay vì đánh dấu `COMPLETED` giả tạo).
- Khi truy vấn API đọc nếu DKT lỗi hoặc chưa kịp cập nhật, `aggregationService.mjs` (`ensureStudentModelMaterialized`) tự động fallback sang `BKT` trong cùng request mà không báo lỗi 500 cho người dùng.

### 4.3. Shadow Evaluation (`POST /api/v1/teaching/classes/:classId/learning-intelligence/shadow-evaluate`)
- Chạy song song mô hình DKT nghiên cứu (kể cả `RESEARCH_NON_COMMERCIAL` hoặc `allow_production = false`) trên lịch sử tương tác hợp lệ của lớp hiện tại bằng endpoint `/internal/v1/state/replay` hoặc `/internal/v1/predict/batch`.
- Trả về bảng đối sánh xác suất dự đoán giữa mô hình Shadow và mô hình Active (BKT) cùng chỉ báo chênh lệch, **chỉ lưu kết quả đọc phân tích tạm thời cho giảng viên/quản trị, tuyệt đối không ghi đè `student_mastery_states` chính thức của cổng học viên**.
