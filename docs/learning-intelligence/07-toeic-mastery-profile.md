# 07. Đặc tả Hồ sơ Đánh giá TOEIC Listening & Reading (`TOEIC_LR` v1.0)

> [!NOTE]
> **Trạng thái tài liệu:** ĐÃ TRIỂN KHAI & KIỂM CHỨNG PHASE 1 trong [seedSystemCatalog.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/seedSystemCatalog.mjs) và [taxonomyAndProfileService.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/taxonomyAndProfileService.mjs).

---

## 1. Thông tin Hồ sơ (`mastery_profiles` & `mastery_profile_versions`)

- **Profile ID / Code:** `mpr_toeic_lr` / `TOEIC_LR`
- **Profile Version ID / Nhãn:** `mpv_toeic_lr_v1` / `1.0` (`version_number = 1`)
- **Lĩnh vực (`domain_code`):** `ENGLISH`
- **Loại (`profile_kind`):** `SYSTEM` | **Phạm vi phân phối (`distribution_scope`):** `ALL_TENANTS`
- **Trạng thái phát hành Phase 1:** `PUBLISHED` (khả dụng cho cấu hình lớp/môn học; quy định tương thích mặc định với `["EVIDENCE", "BKT"]`, `default_provider_code = "BKT"` cho Phase 2).
- **Quyền sử dụng mặc định (`mastery_profile_entitlements`):** Khởi tạo `GRANTED` cho `tenant_key = 'default'`, cho phép quản trị hệ thống tạm khóa (`SUSPENDED`) hoặc thu hồi (`REVOKED`) và ép tắt ngay cả lớp đã khóa snapshot.
- **Tham chiếu kiến thức:** Danh sách `included_kc_stable_keys_json` gồm toàn bộ **44 đơn vị kiến thức `is_assessable = 1`** của `ENG_CORE` (`Grammar`, `Vocabulary`, `Listening`, `Reading`).

---

## 2. Chiều Phân loại Động (`dimensions_schema_json`) — Part 1–7

Thay vì tạo cột cứng `toeic_part` trong CSDL dùng chung, `TOEIC_LR` v1.0 khai báo 1 chiều phân loại động với khóa `exam_part` (nhãn: *Phần thi TOEIC*, `required: false` khi gán từng câu đơn hoặc kế thừa theo nhóm):

| Mã (`code`) | Nhãn hiển thị (`label`) | Nhóm kỹ năng (`group`) | Số câu chuẩn bài thi đầy đủ |
|---|---|---|---|
| `PART_1` | `Part 1 · Photographs` | `Listening` | 6 |
| `PART_2` | `Part 2 · Question–Response` | `Listening` | 25 |
| `PART_3` | `Part 3 · Conversations` | `Listening` | 39 |
| `PART_4` | `Part 4 · Talks` | `Listening` | 30 |
| `PART_5` | `Part 5 · Incomplete Sentences` | `Reading` | 30 |
| `PART_6` | `Part 6 · Text Completion` | `Reading` | 16 |
| `PART_7` | `Part 7 · Reading Comprehension` | `Reading` | 54 |

Một đơn vị kiến thức (ví dụ `Từ vựng theo ngữ cảnh` hoặc `Suy luận`) có thể được gắn linh hoạt vào nhiều Part (`PART_5`, `PART_6`, `PART_7` hoặc `PART_3`, `PART_4`, `PART_7`). Khi chọn hồ sơ ngoài tiếng Anh (ví dụ `PROG_FUND` với chiều `eval_mode`), giao diện ngân hàng câu hỏi và khóa học tự động render các trường tương ứng từ schema động này.

---

## 3. Chính sách Cấu hình trong Phiên bản `1.0`

- **Chính sách thu thập minh chứng (`evidence_policy_json`):**
  - `accepted_sources`: `["LESSON_QUIZ", "VIDEO_QUIZ", "EXAM", "ASSIGNMENT"]`
  - `exclude_after_answer_revealed`: `true` (đánh dấu & loại khỏi tập huấn luyện/suy luận mặc định nếu làm sau khi đã mở đáp án)
  - `exclude_retries`: `false` (vẫn ghi nhận có phân biệt `attempt_number`, có thể bật lọc lần đầu ở cấp cấu hình hoặc mô hình)
  - `treat_omitted_as_wrong`: `false` (câu bỏ trống giữ trạng thái `SKIPPED`, `is_correct = NULL`, không tự quy về `0`)
  - `require_graded`: `true` (câu `UNGRADED` không bao giờ tính thành đúng hoặc sai)
- **Chính sách đánh giá thành thạo (`mastery_policy_json`):**
  - `mastery_threshold_pct`: `70` (chỉ áp dụng diễn giải ở Phase 2+, cho phép chỉnh trong bản `DRAFT`)
  - `min_evidence_count`: `3`
  - `primary_kc_weight`: `1.0`, `related_kc_max`: `5`
- **Tính bất biến phiên bản:** Chỉnh sửa chính sách trên `mpv_toeic_lr_v1` khi đang `PUBLISHED` bị từ chối với HTTP `409 VERSION_IMMUTABLE`. Mọi điều chỉnh phải nhân bản phiên bản nháp (`POST /learning-intelligence/profiles/:id/versions`) và phát hành phiên bản mới; lớp đang chạy giữ nguyên `class_li_config_snapshots` cho tới khi cán bộ có quyền bấm nâng cấp có kiểm soát.

---

## 4. Tách biệt Trạng thái Profile & Bản quyền Dữ liệu/Mô hình (EdNet / DKT)

- `TOEIC_LR` v1.0 ở trạng thái `PUBLISHED` trong Phase 1 chỉ phục vụ cấu hình, ánh xạ và thu thập dữ liệu sạch; các thuật toán sản xuất trong tương lai phân tầng rõ ràng:
  1. **Trạng thái phát hành Profile** (`DRAFT` | `RESEARCH` | `PUBLISHED` | `DEPRECATED` | `ARCHIVED`).
  2. **Trạng thái phê duyệt Model Version** & **Quyền sử dụng Dataset thương mại** (đặc biệt với bộ dữ liệu nghiên cứu như EdNet khi sang Phase 3).
- Mô hình huấn luyện trên dữ liệu chỉ phục vụ nghiên cứu sẽ bị chặn sử dụng trên môi trường production bất kể chỉ số AUC, không ảnh hưởng tới việc vận hành Profile với `EVIDENCE` / `BKT` ở Phase 2+.
