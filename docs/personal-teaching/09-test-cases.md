# 09. Kịch bản kiểm thử (TC01–TC12)

Toàn bộ kịch bản được tự động hóa trong `tests/personal_teaching_test_suite.mjs` và chạy trên **bản sao SQLite tạm** trong `os.tmpdir()` (không chạm DB live).

| Mã | Nội dung kiểm thử | Tiêu chí đạt |
|---|---|---|
| TC01 | Giáo viên độc lập đăng ký (`PERSONAL_TEACHER`) | HTTP 201, có role `INSTRUCTOR`, tự tạo duy nhất 1 workspace `PERSONAL`, kích hoạt lặp lại không trùng, truy cập được `/personal/dashboard` |
| TC02 | Bài giảng độc lập | Tạo bài không cần `course_id`/`chapter_id`, lưu `lesson_blocks`, xuất bản `v1` |
| TC03 | Mở buổi ngay | Tạo phiên `LIVE` với 0 trường bắt buộc, sinh `join_code`, gửi lại cùng `idempotency_key` trả cùng `session_id` |
| TC04 | Buổi chưa xếp lịch | Tạo phiên `UNSCHEDULED` kèm 3 bài giảng, `scheduled_start_at = null` (không có ngày giờ giả) |
| TC05 | Tái sử dụng bài giảng | Gắn 1 bài vào 5+ buổi khác nhau, không nhân bản bài gốc, `usage_history` ghi đủ lượt dùng |
| TC06 | Thêm nội dung khi `LIVE` | Thêm bài giảng và hoạt động tự do khi buổi đang diễn ra, mở hiển thị và đặt nội dung đang giảng |
| TC07 | Chuyển nội dung chưa hoàn thành | Đánh dấu xong 1 mục, kết thúc buổi trả mục còn lại, gọi `carry-over` 2 lần chỉ chuyển 1 lần (idempotent) |
| TC08 | Ghim phiên bản bài giảng | Sửa và xuất bản `v2` sau khi buổi cũ kết thúc → buổi cũ vẫn ghim `lesson_version_number = 1` |
| TC09 | Chống truy cập chéo workspace | Giáo viên B đọc bài giảng / buổi học / giả mạo `X-Workspace-Id` của Giáo viên A → HTTP `403` |
| TC10 | Learning Intelligence độc lập | Hoạt động từ buổi không có `class_id` được ghi vào `learning_activities`, thống kê chính xác và gán nhãn `VERY_LOW` trung thực khi chỉ có 1 lượt |
| TC11 | Học viên khách tham gia QR/mã | Preview/join không cần đăng nhập, `live-view` không chứa `is_correct` / `answer_key`, nộp bài chấm server-side |
| TC12 | Hồi quy nghiệp vụ trung tâm | `/health` = 200, endpoint trung tâm giữ nguyên guard `401` khi chưa đăng nhập, CRUD nhóm/học viên cá nhân hoạt động |
