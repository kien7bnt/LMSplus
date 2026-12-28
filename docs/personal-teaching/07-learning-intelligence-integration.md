# 07. Tích hợp Learning Intelligence

## 1. Kiến trúc không phụ thuộc môn học / lớp học
- Bảng `learning_activities` ghi nhận mọi hoạt động thực tế với `workspace_id`, `session_id`, `content_item_id`, `lesson_id`, `lesson_version_number`, `student_group_id`, `user_id`/`guest_id`, `subject_tag`, `skill_tag`, `topic_tag`, `is_correct`, `score`, `max_score`, `time_spent_sec`, và `idempotency_key`.
- Không bắt buộc `subject_class_id` hay `course_id` → dùng chung được cho buổi tự do, dạy 1-1, nhóm học viên, TOEIC, Ngữ pháp, Lập trình, IELTS, v.v.
- Bộ dữ liệu demo TOEIC là bộ minh họa đầu tiên; logic backend hoàn toàn tổng quát, không hardcode tên môn/kỹ năng.

## 2. Cơ chế độ đầy đủ dữ liệu (Data Sufficiency)
| Số lượt chấm (`attempts`) | Mã | Nhãn hiển thị | Quy tắc đánh giá |
|---|---|---|---|
| `0` | `NO_DATA` | Chưa có dữ liệu | Không kết luận mạnh/yếu |
| `1–3` | `VERY_LOW` | Mẫu rất ít | `INSUFFICIENT_DATA` (không gán điểm mạnh/yếu) |
| `4–11` | `LOW_DATA` | Cần thêm dữ liệu | Ghi chú rõ gợi ý tham khảo ban đầu |
| `>= 12` | `SUFFICIENT` | Đủ dữ liệu | Phân loại `STRENGTH` (>=80%), `DEVELOPING` (60–79%), `WEAKNESS` (<60%) |

## 3. Phân tích hiệu quả bài giảng theo phiên bản
Gom nhóm theo cặp `(lesson_id, lesson_version_number)` để khi giáo viên sửa bài giảng lên v2, dữ liệu thống kê của v1 vẫn được giữ nguyên tách bạch.

## 4. Đề xuất buổi học tiếp theo
- Chọn tối đa 3 kỹ năng ở trạng thái `WEAKNESS` hoặc `DEVELOPING`.
- Tìm bài giảng khớp kỹ năng trong thư viện cùng workspace (không lặp bài).
- Trả về lý do đề xuất, tổng thời lượng dự kiến và nhãn độ đầy đủ dữ liệu.
- Giáo viên nhấn **Tạo buổi từ đề xuất** → gọi `POST /personal/intelligence/create-session` tạo buổi `UNSCHEDULED` sẵn sàng chỉnh sửa hoặc mở dạy ngay.
