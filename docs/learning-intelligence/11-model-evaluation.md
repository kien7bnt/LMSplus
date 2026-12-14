# 11. Báo cáo Đánh giá & Đối sánh Mô hình (DKT vs BKT vs Majority Baseline)

> [!NOTE]
> **Trạng thái tài liệu:** **ĐÃ CHẠY THỰC NGHIỆM & GHI NHẬN TRUNG THỰC (PHASE 3)**. Toàn bộ số liệu dưới đây được trích nguyên trạng từ hai báo cáo đầu ra thực tế của lệnh `python -m training.train_dkt --bootstrap-defaults`:
> - [ai-service/artifacts/dkt_toeic_lr_synth_v1/evaluation_report.json](file:///d:/LMS%20elearning/ai-service/artifacts/dkt_toeic_lr_synth_v1/evaluation_report.json)
> - [ai-service/artifacts/dkt_ednet_part_research_v1/evaluation_report.json](file:///d:/LMS%20elearning/ai-service/artifacts/dkt_ednet_part_research_v1/evaluation_report.json)

---

## 1. Giao thức Đánh giá Công bằng (Zero-Leakage Next-Step Protocol)

- **Tách tập ở cấp học viên:** Không học viên nào xuất hiện ở cả tập `train`, `val` và `test` (`70% / 15% / 15%`, seed cố định `42`).
- **Dự đoán trước khi quan sát:** Với mỗi tương tác $t$ trong tập `test`, cả 3 mô hình (**Majority Baseline**, **BKT**, và **DKT PyTorch LSTM**) đều dự đoán xác suất trả lời đúng $P(\text{correct}_t \mid \text{history}_{<t})$ **trước khi** cập nhật trạng thái bằng kết quả đúng/sai tại bước $t$.
- **Thước đo bắt buộc:** `AUC`, `Accuracy`, `Log Loss`, `Brier Score`, `ECE (10 bins)`, `Precision`, `Recall`, đồng thời phân lát (`slice`) theo **nhóm kỹ năng**, **TOEIC Part 1–7**, và **độ sâu tương tác** (`1–3`, `4–10`, `11+` bước).

---

## 2. Kết quả Thực nghiệm 1 — Synthetic TOEIC L&R 44 KCs (`dkt_toeic_lr_synth_v1`)

- **Quy mô dữ liệu:** `240` học viên tổng hợp theo cấu hình `44` Knowledge Components của `TOEIC_LR` (`ENG.GRAM.*`, `ENG.VOCAB.*`, `ENG.LIST.*`, `ENG.READ.*`); tập Test gồm **`36` học viên** với **`2,291` lượt dự đoán** (tỷ lệ trả lời đúng thực tế `positive_rate = 0.622`).
- **Thông số artifact:** `dataset_origin = SYNTHETIC`, `license_scope = INTERNAL_PROPRIETARY`, `allow_production = false`, `best_epoch = 15`.

### 2.1. Bảng Đối sánh Tổng thể (Tập Test — 2,291 lượt)

| Mô hình | AUC ↑ | Accuracy ↑ | Log Loss ↓ | Brier Score ↓ | ECE (10-bin) ↓ | Precision | Recall |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Majority Baseline** | `0.49592` | `0.62200` | `0.66635` | `0.23672` | `0.03335` | `0.62200` | `1.00000` |
| **BKT Mặc định Production (`BKT_UNTOUCHED`: `p_init=0.25, p_learn=0.15, p_guess=0.20, p_slip=0.10`)** | `0.58762` | `0.52466` | `0.71275` | `0.25880` | `0.15753` | `0.71429` | `0.39298` |
| **BKT (Hiệu chỉnh trên Train — `BKT_CALIBRATED`)** | **`0.58787`** | **`0.61589`** | **`0.65815`** | **`0.23265`** | `0.05997` | `0.64054` | `0.87158` |
| **DKT PyTorch LSTM (128d)** | `0.54632` | `0.59843` | `0.66493` | `0.23589` | **`0.03558`** | `0.61871` | `0.92351` |

> [!WARNING]
> **Phát hiện kiểm định Phase 4 (`BKT_UNTOUCHED` vs `BKT_CALIBRATED`):** Cấu hình BKT mặc định chạy trong Production (`BKT_UNTOUCHED`: `p_init=0.25, p_learn=0.15, p_guess=0.20, p_slip=0.10`) giữ nguyên khả năng **xếp hạng tương đối** (`AUC = 0.58762` tương đương `0.58787` sau hiệu chỉnh), nhưng có **độ lệch hiệu chỉnh cao** (`ECE = 0.15753`, `Log Loss = 0.71275`, `Accuracy = 0.52466`) và **rất bảo thủ ở giai đoạn khởi đầu ít dữ liệu (`steps_1_3`: `Recall = 0.06452`, `ECE = 0.18809`)**. Vì vậy Phase 4 **không hiển thị `BKT_UNTOUCHED` như xác suất thực nghiệm tuyệt đối hay điểm thi TOEIC**, mà gắn nhãn `calibration_status = UNCALIBRATED_PRIOR` và chỉ dùng làm tín hiệu xếp hạng/chẩn đoán kết hợp với `OBSERVED_SCORE`.

### 2.2. Phân lát theo Nhóm Kỹ năng (`BKT_CALIBRATED` vs `DKT_PYTORCH`)

| Nhóm kỹ năng | Số dự đoán | Tỷ lệ đúng | BKT AUC | DKT AUC | BKT Log Loss | DKT Log Loss |
|---|---:|---:|---:|---:|---:|---:|
| `ENG.GRAM` | 451 | `0.60089` | **`0.52263`** | `0.48942` | `0.68835` | **`0.68713`** |
| `ENG.VOCAB` | 405 | `0.60494` | **`0.63392`** | `0.53393` | **`0.63967`** | `0.67419` |
| `ENG.LIST` | 733 | `0.65211` | **`0.59008`** | `0.56537` | **`0.64341`** | `0.64470` |
| `ENG.READ` | 702 | `0.61396` | **`0.59217`** | `0.56082` | **`0.66482`** | `0.66646` |

### 2.3. Phân lát theo TOEIC Part 1–7 (`BKT_CALIBRATED` vs `DKT_PYTORCH`)

| Part | Số dự đoán | Tỷ lệ đúng | BKT AUC | DKT AUC | BKT Log Loss | DKT Log Loss |
|---|---:|---:|---:|---:|---:|---:|
| `PART_1` | 91 | `0.48352` | `0.46736` | **`0.52539`** | **`0.71530`** | `0.73039` |
| `PART_2` | 69 | `0.60870` | **`0.54012`** | `0.50397` | **`0.67457`** | `0.68429` |
| `PART_3` | 348 | `0.63218` | **`0.62823`** | `0.57670` | **`0.63706`** | `0.65199` |
| `PART_4` | 253 | `0.72727` | `0.52702` | **`0.53631`** | `0.62761` | **`0.60908`** |
| `PART_5` | 352 | `0.59659` | **`0.47381`** | `0.45694` | `0.70026` | **`0.69477`** |
| `PART_6` | 468 | `0.63248` | **`0.61955`** | `0.51208` | **`0.64214`** | `0.66775` |
| `PART_7` | 710 | `0.60423` | **`0.60759`** | `0.58406` | **`0.66014`** | `0.66427` |

### 2.4. Phân lát theo Độ sâu Tương tác (`by_interaction_depth`)

| Số bước đã học | Số dự đoán | BKT Untouched AUC / ECE | BKT Calibrated AUC / ECE | DKT AUC / ECE |
|---|---:|---:|---:|---:|
| `steps_1_3` (Cold start) | 108 | `0.51332` / `0.18809` (Recall `0.06452`) | **`0.51332`** / **`0.04193`** | `0.44565` / `0.09387` |
| `steps_4_10` | 252 | `0.55168` / `0.20692` (Recall `0.14839`) | **`0.55168`** / `0.07216` | `0.51979` / **`0.05126`** |
| `steps_11_plus` | 1,931 | `0.59502` / `0.15020` (Recall `0.44123`) | **`0.59531`** / `0.06031` | `0.55239` / **`0.03184`** |

---

## 3. Kết quả Thực nghiệm 2 — EdNet Part 1–7 Research Fixture (`dkt_ednet_part_research_v1`)

- **Quy mô dữ liệu:** `120` người dùng theo đúng schema EdNet (`questions.csv` + `KT1/u*.csv`, 7 kỹ năng `TOEIC.PART_1..PART_7`), tập Test **`18` người dùng** với **`919` lượt dự đoán** (`positive_rate = 0.64527`).
- **Thông số & Bản quyền:** `dataset_origin = EDNET_PUBLIC_RESEARCH`, `license_scope = RESEARCH_NON_COMMERCIAL`, `allow_production = false`, `best_epoch = 5`.

| Mô hình | AUC ↑ | Accuracy ↑ | Log Loss ↓ | Brier Score ↓ | ECE (10-bin) ↓ |
|---|---:|---:|---:|---:|---:|
| **Majority Baseline** | `0.49449` | **`0.64527`** | **`0.65400`** | **`0.23065`** | **`0.02667`** |
| **BKT Mặc định Production (`BKT_UNTOUCHED`)** | **`0.58467`** | `0.56692` | `0.71441` | `0.25398` | `0.16400` |
| **BKT (Hiệu chỉnh trên Train — `BKT_CALIBRATED`)** | `0.58384` | `0.62568` | `0.67339` | `0.23763` | `0.11498` |
| **DKT PyTorch LSTM (128d)** | `0.48577` | `0.64309` | `0.66310` | `0.23514` | `0.05667` |

- Theo độ sâu trên tập 18 người dùng EdNet-schema (`BKT_UNTOUCHED`): `steps_1_3` (`54` lượt: `AUC = 0.52707`, `Accuracy = 0.38889`, `Log Loss = 0.78202`, `ECE = 0.25360`, `Recall = 0.08571`), `steps_4_10` (`126` lượt: `AUC = 0.51414`, `Accuracy = 0.48413`, `Log Loss = 0.75319`, `ECE = 0.18922`, `Recall = 0.42683`), `steps_11_plus` (`739` lượt: `AUC = 0.60529`, `Accuracy = 0.59405`, `Log Loss = 0.70285`, `ECE = 0.15648`, `Recall = 0.74580`).
- Các biến động theo độ sâu này khẳng định: trước khi có tập dữ liệu thật của LMS+ để hiệu chuẩn tham số BKT hoặc huấn luyện DKT đạt ngưỡng phê duyệt, kết quả BKT mặc định chỉ phục vụ nhận diện điểm mạnh/yếu tương đối khi đủ minh chứng (`EVALUATED`), và **tuyệt đối không tuyên bố dự đoán chính xác năng lực hay điểm thi TOEIC thực tế**.

---

## 4. Phân tích Trung thực & Chính sách Phát hành Mô hình

1. **Vì sao BKT vượt DKT ở quy mô nhỏ (`120–240` học viên)?**
   - Với từ vựng `44` KC (`dkt_toeic_lr_synth_v1`), mạng LSTM 128 chiều có số tham số lớn gấp nhiều lần so với số lượng chuyển trạng thái quan sát trên ~168 học viên tập Train, nên dễ thiếu dữ liệu tổng quát hóa, đặc biệt ở giai đoạn `steps_1_3` (`DKT AUC 0.44565` vs `BKT 0.51332`). Dù vậy, trên cả chuỗi dài (`steps_11_plus`), DKT có **độ hiệu chỉnh xác suất (ECE) rất tốt (`0.03184` so với `0.06031`)** và học được xu hướng tốt hơn Majority Baseline (`0.54632` vs `0.49592` tổng thể).
   - Ở tập `120` người dùng `dkt_ednet_part_research_v1`, DKT dừng sớm ở epoch 5 (`AUC 0.48577`), khẳng định quy luật thực tế trong nghiên cứu Knowledge Tracing: **Deep Learning chỉ vượt BKT khi có hàng nghìn đến hàng chục nghìn chuỗi học viên thực tế**.
2. **Quyết định vận hành mặc định:**
   - **Giữ `BKT` làm mô hình mặc định cho Production (`TOEIC_LR` v1.0)** — hoàn toàn hợp lý về mặt khoa học dữ liệu và hạ tầng Serverless.
   - **Giữ mọi artifact DKT hiện tại ở trạng thái `RESEARCH` / `SHADOW` (`allow_production = false`)**. Giảng viên và cán bộ nghiên cứu có thể chạy **Shadow Evaluation** (`POST /classes/:classId/learning-intelligence/shadow-evaluate`) mà không ảnh hưởng bảng điểm hoặc cổng học viên.
3. **Điều kiện tối thiểu để nâng cấp một phiên bản DKT lên `APPROVED` (`allow_production = true`):**
   - `license_scope` phải là `INTERNAL_PROPRIETARY` hoặc `COMMERCIAL_APPROVED` (tuyệt đối không phải `RESEARCH_NON_COMMERCIAL` từ EdNet).
   - Huấn luyện trên tập dữ liệu thật của LMS+ (tối thiểu khuyến nghị `>= 1,000` học viên có lịch sử hợp lệ) khớp đúng `supported_kc_stable_keys`.
   - Đạt **đồng thời**: `DKT AUC > BKT AUC` (trên tập Test độc lập), `DKT Log Loss <= BKT Log Loss`, `ECE <= 0.05`, và không suy giảm đáng kể ở nhóm `steps_1_3` hoặc các nhóm KC chính.
