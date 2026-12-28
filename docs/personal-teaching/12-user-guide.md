# 12. Hướng dẫn sử dụng & kiểm tra nhanh

## 1. Giáo viên cá nhân mới
1. Mở trang đăng nhập → chọn **Đăng ký ngay** → chuyển sang tab **Giáo viên cá nhân**.
2. Nhập họ tên, email, mật khẩu → hệ thống tự động tạo workspace **Cá nhân** và mở Dashboard giảng dạy cá nhân.
3. Tạo bài giảng tại **Thư viện bài giảng** (chỉ bắt buộc nhập tên bài) → thêm nội dung / câu hỏi → nhấn **Xuất bản phiên bản**.
4. Nhấn **Mở buổi ngay** từ Dashboard để vào **Phòng dạy** kèm mã 6 ký tự và QR.
5. Bật chế độ **Trình chiếu** khi chia sẻ màn hình để ẩn đáp án và ghi chú riêng.
6. Khi nhấn **Kết thúc buổi**, chọn chuyển các nội dung chưa xong sang buổi học mới hoặc buổi có sẵn.

## 2. Học viên / khách tham gia bằng mã hoặc QR
- Mở đường dẫn `/join` hoặc quét QR `/join/<MÃ_BUỔI>`.
- Nếu có tài khoản thì kết quả gắn với hồ sơ cá nhân; nếu là khách chỉ cần nhập tên hiển thị.
- Trong lúc giáo viên mở nội dung, làm câu hỏi trực tiếp và xem ghi chú chia sẻ.

## 3. Chuyển đổi đa không gian (giáo viên dạy cả trung tâm)
- Dùng bộ chuyển **WorkspaceSwitcher** trên thanh tiêu đề để chuyển giữa **Cá nhân** và tên trung tâm.
- Menu bên trái và Dashboard tự động thay đổi theo ngữ cảnh; dữ liệu cá nhân luôn tách biệt với dữ liệu trung tâm.

## 4. Lệnh chạy kiểm thử (an toàn, không chạm DB live)
```powershell
# Kiểm thử E2E TC01–TC12 trên bản sao SQLite tạm
node tests/personal_teaching_test_suite.mjs

# Kiểm thử hồi quy bảo mật & RBAC hiện hữu
node tests/security_audit_test_suite.mjs

# Kiểm tra build, màu sắc & UI/UX
npm --prefix frontend run build
npm --prefix frontend run audit:color
npm --prefix frontend run audit:ui
```

## 5. Nạp dữ liệu mẫu (tùy chọn, chỉ môi trường dev/test)
```powershell
$tmp = "$env:TEMP\demo.sqlite"
Copy-Item database\lmsplus_elearning.sqlite $tmp -Force
$env:NODE_ENV='development'; $env:LMSPLUS_DB_CLIENT='sqlite'; $env:LMSPLUS_DB_PATH=$tmp
node scripts/seed-personal-teaching-demo.mjs
```
Tài khoản mẫu: `ha.personal@lmsplus.edu.vn` / `Demo@123456` (đa workspace) và `tuan.personal@lmsplus.edu.vn` / `Demo@123456` (độc lập). Mã phòng đang diễn ra: `LIVE77`.
