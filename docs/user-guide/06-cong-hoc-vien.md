# Chương 06: Cổng Học viên (Learner Portal)

Chương này hướng dẫn toàn bộ trải nghiệm học tập dành cho tài khoản **Học viên** sau khi đăng nhập vào cổng `/learn`.

---

## 1. Không gian học tập (`/learn`)

![Không gian học tập của Học viên](./screenshots/25-student-home.png)

### Các khu vực chính trên màn hình đầu
- **Thanh điều khiển trên cùng:** Chuyển nhanh giữa **Tổng quan** và danh sách **Môn học**, nút **Điểm danh 6 số**, và nút **▶ Tiếp tục học** đưa thẳng về bài học đang học dở gần nhất.
- **Thẻ Tiến độ & 3 KPI:** Theo dõi % hoàn thành khóa học, số bài đã xong, tổng số việc cần làm (*bài tập* + *đề thi*) và tỷ lệ **Chuyên cần** (*số buổi có mặt / vắng*).
- **Bảng Hoạt động học tập (4 tab):**
  - *Lịch học*: xem giờ học tiếp theo, bấm **Vào lớp online** nếu là buổi trực tuyến (hệ thống tự cấp mã `LMS_JOIN_TOKEN` xác thực danh tính học viên; nếu phòng ở chế độ Sandbox mô phỏng, hệ thống hiển thị hộp thông tin và cảnh báo không mở nhầm Zoom `3.001`).
  - *Cần làm* · *Điểm mới* · *Thảo luận*.
- **Chuyển sang chế độ `Môn học`:** Xem các lớp đang theo học hoặc duyệt/tìm các khóa học mở chế độ **`SELF_ENROLL`** (tự đăng ký học ngay) hoặc **`REQUEST_APPROVAL`** (gửi yêu cầu xin vào lớp).

### Tự điểm danh 6 chữ số
1. Bấm **Điểm danh 6 số** ở góc trên bên phải Không gian học tập.
2. Nhập chính xác **6 chữ số** do giảng viên trình chiếu trên lớp và bấm xác nhận.
3. Hệ thống ghi nhận ngay trạng thái *Có mặt* hoặc *Đi muộn* tùy theo ngưỡng phút giảng viên cấu hình cho phiên mở mã đó.

---

## 2. Chi tiết Lớp học & Học bài giảng Video Strict (`/learn/classes/:classId` & `/lessons/:lessonId`)

![Trang chi tiết lớp học dành cho Học viên](./screenshots/26-student-class-lessons.png)

Trong trang **Chi tiết Lớp môn học**, học viên sử dụng 8 tab: *Bài học*, *Điểm danh*, *Kiểm tra*, *Bài tập*, *Bảng điểm*, *Đơn nghỉ*, *Wiki môn học* và *Diễn đàn*.

![Trình phát bài giảng Video tương tác của Học viên](./screenshots/26b-student-lesson-player.png)

### Trải nghiệm học bài giảng (`StudentLessonPage`)
1. **Cột trái — Mục lục khóa học:** Theo dõi các chương, bài học đang học và bài đã hoàn thành; có thể thu gọn mục lục để tập trung tối đa.
2. **Vùng giữa — Nội dung & Trình phát Video tương tác:**
   - Hỗ trợ bật/tắt **Rạp chiếu (Cinema Focus)** làm nổi bật khung bài giảng.
   - Khi bài học gắn **Video Strict / Video Quiz**: học viên cần xem đạt tỷ lệ thời lượng tối thiểu và trả lời các câu hỏi tại **các mốc tương tác** hiện trên thanh tiến trình (các chấm cam) trước khi bấm hoàn thành bài học; nếu chưa đạt điều kiện, hệ thống sẽ báo rõ tiêu chí còn thiếu.
3. **Cột phải — Wiki & Hỏi đáp bài học:** Tra cứu nhanh thuật ngữ/công thức gắn thẻ `#từ_khóa` (hỗ trợ hiển thị công thức toán **KaTeX** trong Wiki và bài học ở cả giao diện Sáng & Tối) ngay bên cạnh bài giảng hoặc chuyển sang tab thảo luận bài học.

![Công thức toán học KaTeX hiển thị trực tiếp trong bài giảng](./screenshots/26c-student-lesson-latex.png)

---

## 3. Lịch học của tôi (`/learn/schedule`)

![Lịch học cá nhân của Học viên](./screenshots/28b-student-schedule.png)

- Xem lịch học theo **Tuần** hoặc **Tháng**, lọc theo buổi *Trực tiếp / Trực tuyến* và bấm tham gia phòng học trực tuyến ngay từ lịch học.

---

## 4. Bài kiểm tra & Phúc khảo (`/learn/exams` & `/learn/exams/:examId/take`)

![Danh sách Bài kiểm tra dành cho Học viên](./screenshots/27-student-exams.png)

1. Xem danh sách đề kiểm tra đang mở kèm thông tin lớp, số câu, tổng điểm, thời lượng giới hạn và số lượt đã thi.
2. Bấm **Bắt đầu làm bài** (hoặc **Tiếp tục làm bài** nếu còn lượt đang làm dở): hệ thống chuyển sang **màn hình làm bài kiểm tra toàn trang riêng** (`/learn/exams/:examId/take`, không mở dạng popup):
   - Bộ đếm ngược thời gian (`Còn lại MM:SS`) hiển thị trên thanh đầu trang kèm **bảng điều hướng số thứ tự câu hỏi** (*Tổng quan bài làm*) giúp nhảy nhanh tới từng câu và theo dõi số câu đã trả lời.
   - Đáp án được **lưu nháp tự động** định kỳ mỗi 25 giây hoặc bấm **Lưu tạm bài làm**; hệ thống cảnh báo nếu rời trang khi chưa lưu.
   - **Hỗ trợ nhập công thức toán LaTeX:** Với câu điền khuyết và tự luận, học viên bấm nút **`f(x) Chèn công thức LaTeX`** để chọn nhanh phân số, căn bậc, số mũ, ký hiệu giải tích/hình học và xem ngay kết quả hiển thị công thức trước khi nộp.
3. Bấm **Nộp bài kiểm tra** (hoặc hết giờ tự nộp): hệ thống **tự động chấm điểm và trả kết quả ngay lập tức** cho toàn bộ các loại câu không phải tự luận (*Trắc nghiệm 1 đáp án*, *Nhiều đáp án*, *Đúng / Sai*, *Điền khuyết* — bao gồm tự động nhận diện công thức LaTeX chuẩn hóa), đồng thời cập nhật Sổ điểm và hiển thị chi tiết điểm đạt, câu trả lời của bạn (hiển thị KaTeX), đáp án đúng & giải thích ngay trên màn hình kết quả (nếu đề có kèm câu tự luận ngắn, phần khách quan vẫn được chấm & hiện điểm tự động ngay trong khi chờ giảng viên chấm tự luận).
4. Học viên cũng có thể bấm **Xem kết quả** tại bảng lịch sử lượt thi để mở lại màn hình chi tiết bài làm bất kỳ lúc nào, hoặc bấm **Phúc khảo** nếu cần đề nghị xem xét lại điểm.

![Học viên chèn công thức LaTeX và xem trước ngay khi làm bài kiểm tra](./screenshots/27f-student-exam-latex.png)

![Màn hình làm bài kiểm tra toàn trang dành cho Học viên](./screenshots/27d-student-exam-fullpage.png)

![Kết quả tự động chấm điểm ngay sau khi nộp bài kiểm tra](./screenshots/27e-student-exam-auto-result.png)

---

## 5. Bài tập được giao (`/learn/assignments`)

![Danh sách Bài tập được giao cho Học viên](./screenshots/27b-student-assignments.png)

1. Mở bài tập để xem mô tả, hạn nộp, điểm tối đa, hình thức nộp và **bảng tiêu chí Rubric** chi tiết.
2. Tùy theo cấu hình bài tập, học viên thực hiện một trong các hình thức:
   - **Làm trực tiếp trên phần mềm (`Làm trực tiếp trên phần mềm`):** Trả lời từng câu hỏi tương tác (*Trắc nghiệm 1 đáp án*, *Nhiều đáp án*, *Đúng/Sai*, *Điền đáp án ngắn*, *Tự luận*) và/hoặc nhập bài làm trực tiếp trong ứng dụng (hỗ trợ **Lưu nháp**).
   - **Tổng hợp / Văn bản / Liên kết / Tệp đính kèm:** Soạn thảo trực tiếp, dán đường dẫn (`https://...`), hoặc tải tệp bài làm (PDF, DOCX, XLSX, ZIP, Ảnh).
3. Bấm **Nộp bài & Xem kết quả**: đối với bài làm trực tiếp gồm câu hỏi khách quan, hệ thống **tự động chấm điểm, đồng bộ Sổ điểm và hiển thị ngay kết quả chi tiết từng câu + đáp án/phản hồi** ngay trong cửa sổ làm bài; học viên cũng có thể bấm **Xem kết quả & bài làm** bất kỳ lúc nào trên thẻ bài tập để rà soát lại bài đã nộp và điểm/nhận xét từ giảng viên.
4. Sau khi có điểm chính thức, nếu có thắc mắc, học viên bấm **Phúc khảo điểm** ngay tại bài tập đó.

![Màn hình kết quả làm bài tập trực tiếp ngay sau khi nộp](./screenshots/27c-student-assignment-direct-result.png)

---

## 6. Đơn xin nghỉ phép (`/learn/leave-requests`)

![Trang gửi và theo dõi Đơn xin nghỉ phép của Học viên](./screenshots/28-student-leave-requests.png)

1. Bấm **+ Gửi đơn xin nghỉ phép**.
2. Chọn **Lớp học**, chọn **Buổi học cụ thể** (hoặc nghỉ không gắn một buổi cố định), chọn **Nhóm lý do** (*Ốm đau*, *Việc gia đình*, *Trùng lịch học thuật*...), nhập *Lý do chi tiết*, *Đề xuất học bù* và *Link minh chứng* (nếu có).
3. Theo dõi trạng thái *Chờ duyệt*, *Đã duyệt* (tự đồng bộ *Vắng có phép* vào bảng chuyên cần) hoặc *Từ chối*; có thể bấm **Hủy đơn** khi đơn vẫn đang ở trạng thái *Chờ duyệt*.

---

[← Chương 05](./05-dieu-phoi-va-van-hanh.md) · [Quay lại Mục lục](./README.md)
