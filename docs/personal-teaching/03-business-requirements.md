# 03. Yêu cầu nghiệp vụ — Personal Teaching Mode

## 1. Mục tiêu sản phẩm
Mở rộng LMS+ để hỗ trợ song song **giảng dạy tổ chức/trung tâm** và **giảng dạy cá nhân** mà không làm thay đổi hay gián đoạn dữ liệu, phân quyền và nghiệp vụ trung tâm hiện hữu.

## 2. Nhóm người dùng mục tiêu
1. Giáo viên giảng dạy cá nhân không thuộc trung tâm nào.
2. Gia sư dạy 1-1.
3. Giáo viên dạy các nhóm học viên tự do.
4. Giáo viên vừa có không gian cá nhân vừa giảng dạy tại một hoặc nhiều trung tâm.
5. Học viên tham gia học qua lớp chính thức, mã buổi học, đường dẫn mời hoặc mã QR (hỗ trợ cả khách chưa đăng ký tài khoản).

## 3. Nguyên tắc nghiệp vụ cốt lõi
- **Không bắt buộc cấu trúc tổ chức giả**: Giáo viên cá nhân không cần tạo trung tâm, khoa, bộ môn, chương trình đào tạo, khóa học, lớp học hay lịch học cố định.
- **Tách bạch đối tượng nghiệp vụ**:
  - `Workspace`: phạm vi sở hữu và phân quyền dữ liệu (`PERSONAL`, `ORGANIZATION`, sẵn sàng mở rộng `TEAM`).
  - `Lesson`: bài giảng độc lập có thể tồn tại với `chapter_id = NULL` và tái sử dụng cho nhiều buổi học.
  - `Student Group`: nhóm học viên độc lập, không phụ thuộc khóa học/lớp học.
  - `Session`: buổi học linh hoạt (`DRAFT`, `UNSCHEDULED`, `SCHEDULED`, `LIVE`, `COMPLETED`, `CANCELLED`), tách biệt khỏi `subject_class_id`.
  - `Session Content Item`: nội dung trong buổi học ghim `lesson_version_number`, bảo toàn lịch sử khi bài giảng gốc cập nhật.
  - `Learning Activity`: bằng chứng học tập phát sinh từ mọi ngữ cảnh (không bắt buộc `class_id`/`course_id`).

## 4. Hành trình nghiệm thu trọng tâm
1. Đăng ký tài khoản với `account_type: 'PERSONAL_TEACHER'` → tự động cấp vai trò `INSTRUCTOR` và khởi tạo duy nhất 1 workspace `PERSONAL`.
2. Tạo bài giảng độc lập chỉ với tên bài (các trường khác tùy chọn) → soạn block → xuất bản phiên bản.
3. Nhấn **Mở buổi ngay** từ Dashboard → tạo phiên `LIVE`, sinh mã tham gia 6 ký tự và mã QR, mở thẳng **Phòng dạy**.
4. Tạo buổi **Chưa xếp lịch** (không dùng ngày giờ giả), kéo thả vào **Lịch của tôi** khi chốt thời gian.
5. Học viên/khách quét QR hoặc nhập mã tại `/join/:code` → làm bài tương tác → chấm điểm server-side (không lộ đáp án).
6. Kết thúc buổi → chuyển idempotent các nội dung chưa hoàn thành sang buổi có sẵn hoặc buổi mới chưa xếp lịch.
7. Xem phân tích năng lực, hiệu quả bài giảng theo phiên bản và đề xuất buổi tiếp theo tại **Learning Intelligence**.

## 5. Giới hạn phạm vi giai đoạn này
Không triển khai: thanh toán trực tuyến, học phí, gói trả phí, marketplace bán bài giảng, livestream/video conference server riêng, tính lương giáo viên, CRM, kế toán.
