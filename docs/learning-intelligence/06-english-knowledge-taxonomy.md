# 06. Đặc tả Danh mục Kiến thức Tiếng Anh Chuẩn (`ENG_CORE` v1.0)

> [!NOTE]
> **Trạng thái tài liệu:** ĐÃ TRIỂN KHAI & KIỂM CHỨNG PHASE 1 trong [seedSystemCatalog.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/seedSystemCatalog.mjs) và [taxonomyAndProfileService.mjs](file:///d:/LMS%20elearning/backend/teaching/learningIntelligence/taxonomyAndProfileService.mjs).

---

## 1. Thông tin Danh mục Seed Hệ thống

- **ID / Code:** `ktx_eng_v1` / `ENG_CORE`
- **Tên hiển thị:** *Danh mục Kiến thức Tiếng Anh Chuẩn LMS+*
- **Lĩnh vực (`domain_code`):** `ENGLISH`
- **Phiên bản:** `version_number = 1`, `version_label = '1.0'`, `status = 'PUBLISHED'`, `is_system = 1`
- **Cơ chế Seed an toàn:** Khởi tạo idempotent bằng `INSERT ... ON CONFLICT DO NOTHING` mỗi lần khởi động server (`ensureLearningIntelligenceSystemSeed`), không ghi đè thay đổi của người dùng và không nhân bản khi chạy lại.

---

## 2. Cấu trúc Cây 62 Nút & Quy ước `stable_key`

Toàn bộ danh mục gồm **6 nhóm cấp 1 (`kc_kind = 'GROUP'`, `is_assessable = 0`)** và **56 đơn vị kiến thức/kỹ năng lá**, tổng cộng **62 bản ghi** (trong đó **44 nút `is_assessable = 1`** thuộc phạm vi đánh giá Phase 1 của TOEIC Listening & Reading, và **12 nút thuộc Speaking/Writing là nhóm mở rộng `is_assessable = 0`**):

| Nhóm (`GROUP`) | Số đơn vị con | `kc_kind` | Đưa vào đánh giá (`is_assessable`) | Quy ước `stable_key` |
|---|---|---|---|---|
| **Grammar (Ngữ pháp)** | 14 (`VERB_TENSE`, `PARTS_OF_SPEECH`, `SENTENCE_STRUCT`, `SV_AGREEMENT`, `VOICE`, `PRONOUN`, `PREPOSITION`, `CONJUNCTION`, `REL_CLAUSE`, `ADV_CLAUSE`, `CONDITIONAL`, `COMPARISON`, `INFINITIVE_GERUND`, `MODAL`) | `THEORY` | Có (`1`) | `ENG.GRAMMAR.*` |
| **Vocabulary (Từ vựng)** | 8 (`BASIC`, `TOPIC`, `CONTEXT`, `COLLOCATION`, `WORD_FORM`, `SYNONYM`, `ANTONYM`, `PHRASAL_VERB`) | `THEORY` | Có (`1`) | `ENG.VOCAB.*` |
| **Listening (Nghe hiểu)** | 12 (`KEYWORD`, `SOUND_WORD`, `MAIN_IDEA`, `DETAIL`, `QUESTION_UNDERSTAND`, `DIRECT_RESPONSE`, `INDIRECT_RESPONSE`, `INFERENCE`, `SPEAKER_PURPOSE`, `CONTEXT_ID`, `MULTI_SPEAKER`, `CROSS_AUDIO`) | `SKILL` | Có (`1`) | `ENG.LISTENING.*` |
| **Reading (Đọc hiểu)** | 10 (`MAIN_IDEA`, `DETAIL`, `SKIMMING`, `SCANNING`, `INFERENCE`, `VOCAB_CONTEXT`, `TEXT_PURPOSE`, `SENTENCE_COHESION`, `PARAGRAPH_COHESION`, `MULTI_PASSAGE_SYNTH`) | `SKILL` | Có (`1`) | `ENG.READING.*` |
| **Speaking (Nói — Mở rộng)** | 6 (`PRONUNCIATION`, `FLUENCY`, `VOCAB`, `GRAMMAR`, `RESPONSIVENESS`, `EXPRESSION`) | `SKILL` | Không (`0` — Nhóm mở rộng) | `ENG.SPEAK.*` |
| **Writing (Viết — Mở rộng)** | 6 (`SPELLING`, `SENTENCE_STRUCT`, `GRAMMAR`, `VOCAB`, `ORGANIZATION`, `COHERENCE`) | `SKILL` | Không (`0` — Nhóm mở rộng) | `ENG.WRITE.*` |

- `stable_key` giữ nguyên định danh ổn định khi sao chép sang phiên bản danh mục mới (`version_number = 2`, `3`...), giúp tái sử dụng giữa nhiều Profile (`TOEIC_LR`, tương lai IELTS, Tiếng Anh nền tảng/chuyên ngành) mà không gộp chéo trạng thái dự đoán giữa các Profile.

---

## 3. Quan hệ Kiến thức (`knowledge_relations`) & Ràng buộc Dữ liệu

### 3.1. 5 Liên kết Mẫu Khởi tạo trong `ENG_CORE`
- `ENG.GRAMMAR.SENTENCE_STRUCT` —(`PREREQUISITE`)→ `ENG.GRAMMAR.REL_CLAUSE`
- `ENG.GRAMMAR.SENTENCE_STRUCT` —(`PREREQUISITE`)→ `ENG.GRAMMAR.ADV_CLAUSE`
- `ENG.GRAMMAR.VERB_TENSE` —(`PREREQUISITE`)→ `ENG.GRAMMAR.CONDITIONAL`
- `ENG.VOCAB.CONTEXT` —(`RELATED`)→ `ENG.READING.VOCAB_CONTEXT`
- `ENG.LISTENING.INFERENCE` —(`RELATED`)→ `ENG.READING.INFERENCE`

### 3.2. Bất biến Phiên bản & Chống Chu trình
- Danh mục ở trạng thái `PUBLISHED` không cho phép thêm/sửa/xóa nút kiến thức trực tiếp; muốn chỉnh sửa phải tạo bản nháp mới qua `POST /learning-intelligence/taxonomies/:id/versions`.
- Khi thêm hoặc đổi `parent_id` cho một Knowledge Component ở trạng thái `DRAFT`, service kiểm tra toàn bộ chuỗi cha-con để chặn chu trình vòng (`CYCLE_DETECTED`, HTTP `422`).
- Nhãn loại kiến thức chuẩn trên DB dùng enum `GROUP | THEORY | SKILL | PRACTICAL | APPLICATION` (giá trị `COMPETENCY` từ client được chuẩn hóa sang `APPLICATION`) và hiển thị 100% tiếng Việt trên giao diện.
