# LMS+ Learning Intelligence — Standalone Python AI Service (`ai-service/`)

Dịch vụ Python **FastAPI + PyTorch** độc lập dành cho nghiên cứu, huấn luyện, đánh giá đối sánh và suy luận **Deep Knowledge Tracing (DKT)**, tách rời hoàn toàn khỏi Vercel Serverless Node.js (`api/index.mjs`) và không dùng `backend/main.py` legacy.

## 1. Cấu trúc thư mục

- `models/dkt_lstm.py`: Mạng PyTorch LSTM (`Embedding -> LSTM -> Dropout -> Linear -> Sigmoid`) nhận vocabulary động theo từng phiên bản mô hình, đảm bảo zero-future-leakage khi huấn luyện và tái dựng trạng thái `(h_t, c_t)` khớp từng bước với `replay`.
- `preprocessing/ednet/`: Cổng kiểm soát bản quyền **CC BY-NC 4.0** (`license_guard.py`) và pipeline 11 bước đọc `contents/questions.csv` + `KT1/u*.csv` (`pipeline.py`), bảo toàn `bundle_id`, chia tập theo học viên (`student_id`) và hỗ trợ ánh xạ theo `PART_1..PART_7` hoặc bảng mapping tag có kiểm chứng.
- `preprocessing/synthetic_generator.py`: Bộ sinh dữ liệu giả lập có kiểm soát (`data_origin = SYNTHETIC`) cho `TOEIC_LR` (44 KCs + Part 1–7 + câu chùm `bundle_id`), fixture EdNet-KT1 CSV và danh mục ngoài tiếng Anh.
- `providers/`: `majority.py` (tỷ lệ đúng + làm mượt Laplace trên tập `train`) và `bkt.py` (BKT chuẩn phục vụ đối sánh công bằng cùng tập `test`).
- `training/train_dkt.py` & `evaluation/evaluate_models.py`: Huấn luyện DKT (`BCEWithLogitsLoss`, `Adam`, Early Stopping trên `val_log_loss`) và đánh giá đối sánh `AUC`, `Accuracy`, `Log Loss`, `Brier Score`, `ECE`, precision/recall theo tổng thể, nhóm kỹ năng, Part và độ sâu tương tác.
- `app/`: FastAPI service cổng `8010` (`/internal/v1/*`), xác thực bắt buộc header `X-LMS-Internal-Token`.

## 2. Lệnh vận hành cục bộ

```bash
cd ai-service

# 1. Huấn luyện & đánh giá DKT giả lập (44 KCs TOEIC L&R) + Research EdNet-schema (7 Parts)
python -m training.train_dkt --bootstrap-defaults

# 2. Chạy toàn bộ bộ kiểm thử Python
pytest tests -q

# 3. Khởi động AI Service nội bộ trên cổng 8010
LMSPLUS_AI_INTERNAL_TOKEN="dev-ai-internal-token" uvicorn app.main:app --host 127.0.0.1 --port 8010
```

> **Lưu ý pháp lý & học thuật:** Mọi mô hình huấn luyện từ EdNet bắt buộc mang `license_scope = "RESEARCH_NON_COMMERCIAL"` và `allow_production = false`. Các kết quả trên dữ liệu giả lập chỉ dùng kiểm chứng pipeline và kỹ thuật; không dùng làm bằng chứng độ chính xác trên dữ liệu học viên thật.
