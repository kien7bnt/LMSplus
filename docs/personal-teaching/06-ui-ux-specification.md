# 06. Đặc tả UI/UX — Personal Teaching Mode

## 1. Tuân thủ hệ thống thiết kế
- Tái sử dụng 100% design token trong `frontend/src/styles/` (`audit:color` = 0 lỗi hardcoded HEX/RGBA/HSL).
- Mọi trường nhập số sử dụng `<NumberInput>` (không dùng `type="number"` gốc của trình duyệt).
- Tái sử dụng component có sẵn: `PageHeader`, `Card`, `StatCard`, `Btn`, `Modal`, `Field`, `SegmentedControl`, `ViewModeToggle`, `EmptyState`, `ErrorState`, `Loading`, `BlockView`.

## 2. Danh sách màn hình mới & cập nhật
| Đường dẫn | Màn hình | Mục đích |
|---|---|---|
| `/teaching` (khi chọn `PERSONAL`) | `PersonalDashboardPage` | Dashboard hành động hằng ngày; primary action **Mở buổi ngay** |
| `/personal/lessons` | `MyLessonsPage` | Thư viện bài giảng độc lập (Grid/List, tìm kiếm, lọc, yêu thích, nhân bản, lưu trữ) |
| `/personal/lessons/:lessonId` | `PersonalLessonEditorPage` | Biên soạn block, xem trước bằng `BlockView`, xuất bản phiên bản, lịch sử sử dụng |
| `/personal/sessions` | `FlexibleSessionsPage` | Quản lý buổi theo trạng thái, tạo buổi chuẩn bị/lên lịch, sao chép |
| `/personal/sessions/:sessionId/room` | `TeachingRoomPage` | Phòng dạy 3 cột flush (header timer/QR/presentation mode, rail nội dung, khung trung tâm, panel học viên/điểm danh/kết quả/ghi chú, modal kết thúc & carry-over) |
| `/join`, `/join/:code` | `JoinSessionPage` | Tham gia bằng mã/QR cho học viên có tài khoản hoặc khách (không cần đăng nhập) |
| `/personal/students` | `PersonalStudentsPage` | Danh sách học viên cá nhân, thêm mới, drawer hồ sơ, mở buổi 1-1 |
| `/personal/groups` | `StudentGroupsPage` | Quản lý nhóm học viên tự do, thêm/xóa thành viên, mở buổi cho nhóm |
| `/personal/calendar` | `MyCalendarPage` | Lịch Ngày/Tuần/Tháng/Danh sách, khay buổi chưa xếp lịch hỗ trợ kéo thả xếp giờ, gộp lịch nhiều workspace, cảnh báo trùng giờ |
| `/personal/intelligence` | `PersonalIntelligencePage` | Phân tích theo ngữ cảnh, nhãn độ đầy đủ dữ liệu, hiệu quả bài giảng theo phiên bản, tạo buổi 1 chạm từ đề xuất |
| `/learn` (cập nhật) | `StudentHomePage` | Thêm nút **Tham gia bằng mã** và khu vực buổi học linh hoạt & bài giao trực tiếp |
| Auth (cập nhật) | `AuthPage` | Chuyển đổi đăng ký **Học viên** / **Giáo viên cá nhân** |
| Header (cập nhật) | `TopHeader` + `WorkspaceSwitcher` | Dropdown chuyển workspace cá nhân ↔ trung tâm + kích hoạt dạy cá nhân |

## 3. Chế độ trình chiếu (Presentation Mode)
Khi bật trong `TeachingRoomPage`, giao diện ẩn đáp án (`is_correct`, `answer_key`, giải thích) và ẩn ghi chú riêng của giáo viên để đảm bảo an toàn khi chia sẻ màn hình.

## 4. Đồng bộ trạng thái tương thích Vercel
Vì hạ tầng serverless không duy trì WebSocket server thường trực, `TeachingRoomPage` và `JoinSessionPage` dùng polling nhẹ chu kỳ `3.5s` khi buổi ở trạng thái `LIVE` (tự dừng khi ẩn tab).
