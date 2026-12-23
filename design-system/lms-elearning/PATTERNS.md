# PATTERNS — Mẫu Giao diện & Tối giản Thao tác LMSPLUS
> **Áp dụng:** Tất cả màn hình quản trị đào tạo, biên soạn nội dung và cổng học tập trên nền React + TypeScript (`frontend/src/teaching/ui.tsx` + `frontend/src/styles/trenning-saas.css`).
> **Bảng màu cố định:** Giữ nguyên bảng màu gốc xanh–trắng từ `theme/tokens.css` (`--brand-primary: #0170F0`, `--bg-shell-canvas: #F5F7FB`, `--bg-surface: #FFFFFF`). Tuyệt đối không hardcode mã màu Hex trong TSX/CSS.

---

## 1. Hàng số liệu KPI phẳng (`StatCard` / `AzureKpiStrip`)
- Tối đa 4 ô trên một hàng; không tô nền đặc cả thẻ hoặc dùng gradient.
- Mỗi ô dùng nền trắng `--bg-surface`, viền `1px solid var(--border-subtle)`, một `<ContentTypeSymbol />` hoặc `edu-symbol` nền `--edu-tint-*` bên góc, con số đậm `tabular-nums`, nhãn phụ nhạt.
- Biểu đồ đọc màu từ biến CSS (`getComputedStyle`) và tự vẽ lại khi thuộc tính `data-theme` thay đổi giữa Light/Dark.

## 2. Lưới thẻ bấm được (`.edu-card-hover`) vs Bảng dữ liệu chuẩn
- Dùng `<ViewModeToggle />` (`grid` | `table`) cho danh sách Khung chương trình, Khóa học, Môn học, Lớp môn học.
- **Lưới thẻ (`grid`):**
  - Toàn bộ thẻ là một `<Link className="trn-entity-card edu-card-hover">` khi không có nút phụ bên trong; nếu có menu `⋯`, đặt thẻ `<article>` với link kéo dài hoặc link riêng trên tiêu đề — **không bao giờ lồng `<button>` bên trong `<Link>`**.
  - Hiển thị `<ContentTypeSymbol />`, `<CodeChip />`, `<Badge />` trạng thái, tiêu đề đậm 2 dòng, mô tả phụ 1–2 dòng và chân thẻ chứa chỉ số `tabular-nums`.
- **Bảng dữ liệu (`table`):**
  - Chỉ giữ **1 link mỏ neo đậm** trên cột Tên; không đặt nút `IconEye` ("Xem chi tiết") lặp lại ở cột Thao tác; mã bản ghi dùng `<CodeChip />`; `<Badge />` chỉ dành cho trạng thái.

## 3. Chi tiết có Cột tóm tắt dính (`<SummaryRailLayout />`, 8/4)
- Cột trái (`minmax(0, 1fr)`) chứa biểu mẫu và nội dung chính; cột phải (`320px`, `position: sticky`) chứa 3–5 chỉ số tóm tắt + tối đa 1 nút `primary` CTA và 1 nút phụ / `<ActionMenu />`.
- Áp dụng cho: `CurriculumDetailPage` (tab Tổng quan & Học phí), `CourseDetailPage` (tab Thông tin & Chuẩn đầu ra), `CohortDetailPage`.

## 4. Trạng thái rỗng cấp trang (`EmptyState`) & Đặt lại bộ lọc (`FilterChipBar`)
- Phân biệt rõ *chưa có dữ liệu* (1 icon symbol + giải thích ngắn + 1 CTA chính) với *lọc không ra kết quả* (hiển thị chip bộ lọc đang bật trong `<FilterChipBar />` kèm nút `Đặt lại bộ lọc` 1-click).

## 5. Chọn nhanh dạng viên thuốc (`<SegmentedControl />`)
- Mọi bộ lọc hoặc chế độ xem có **≤ 5 giá trị loại trừ nhau** (trạng thái, chế độ xem con) bắt buộc dùng `<SegmentedControl />` (1 click) thay cho dropdown Select.

## 6. Cây + Chi tiết (`4/8` Master–Detail)
- Dữ liệu phân cấp (`CourseOutlineTab`: Chủ đề → Chương → Bài học; `DepartmentsPage`: Đơn vị → Chi tiết) dùng 2 cột `340px / minmax(0, 1fr)`:
  - Ô tìm kiếm bỏ dấu tiếng Việt (giữ cả node khớp và cấp cha).
  - Hỗ trợ phím `↑ / ↓` di chuyển, `→ / ←` mở/gập, `Enter` chọn.
  - Nhớ trạng thái mở/gập bằng `localStorage` và đồng bộ node đang chọn lên URL (`?node=...` hoặc `?dept=...` qua `replace: true`).
  - Cho phép sửa tiêu đề, thuộc tính và thêm con trực tiếp ở cột chi tiết bên phải để tránh chuỗi popup.

## 7. Luồng Khởi tạo & Chọn hàng loạt kiểu Trenning
- **Focused Creation Wizard (`<WizardSheetModal />`):** Header `56px` có nút đóng `×`, chỉ báo bước kèm thanh tiến độ đáy `--brand-primary`, nút `Quay lại` / `Tiếp tục` ở góc phải, không gian soạn thảo giữa trang rộng thoáng (`CurriculumCreateWizardModal`).
- **Trục Lộ trình dọc (`Vertical Stage Timeline`):** Giai đoạn làm mốc phân tầng; thẻ Môn học nối theo trục dọc có thứ tự `#N`, nút `↑/↓`, huy hiệu tiên quyết và nút `+ Thêm môn vào giai đoạn` trực tiếp tại từng giai đoạn.
- **Chọn hàng loạt 2 cột (`<TwoPanePickerModal />`):** Bên trái là kho dữ liệu có tìm kiếm & chọn nhanh (`card` grid cho Học viên kiểu Step 3 Assign Learners, hoặc `row` list cho Môn học kiểu Select from Library); bên phải là cột `Đã chọn (N)` có nút `Bỏ chọn tất cả` và từng thẻ `×` gỡ nhanh.
