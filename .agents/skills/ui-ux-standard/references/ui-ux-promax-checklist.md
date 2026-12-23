# LM — UI/UX Pro Max | 10-Priority Verification Checklist v2.0

**Phạm vi:** LMS/E-Learning, quản lý đào tạo, giảng dạy, học tập và Learning Intelligence.

**Mục tiêu:** Đơn giản, tự nhiên, dễ đọc, dễ hiểu, ít thao tác; nhất quán với ứng dụng đang vận hành. Không thiết kế lại hệ thống chỉ để làm mới hình thức.

**Căn cứ rà soát:** bản source LMSplus-main (3)(1) được cung cấp ngày 17/12/2026. Repository https://gitlab.com/kien7bnt/lm.git yêu cầu xác thực; cần đối chiếu lại branch/commit hiện tại trước khi áp dụng.

## 0. Quy tắc áp dụng (bắt buộc trước khi làm UI)

- [ ] Đọc AGENTS.md, .agents/skills/ui-ux-standard/SKILL.md, design-system/lms-elearning/MASTER.md và page blueprint tương ứng. Đọc route, component, CSS thực tế trước khi sửa.
- [ ] Kiểm tra theme/tokens.css, theme/tailwind.preset.js và shared UI tại frontend/src/teaching/ui.tsx; tái sử dụng Btn, PageHeader, Field, Tabs, Pagination, Modal, ConfirmDialog, SearchInput, Loading, ErrorState, EmptyState, ProgressMeter, SmartImage hoặc component tương ứng đang có.
- [ ] Không thay đổi global token, API, RBAC hoặc luồng nghiệp vụ ngoài phạm vi yêu cầu. Runtime hiện chỉ dùng **1 theme sáng (`airbnb-light`)** theo hệ 3 tầng trong `theme/tokens.css`: nền `--bg-shell-canvas` `#F1F5F9`, bề mặt `--bg-surface` `#FFFFFF`, chữ chính `--text-primary` `#0F172A`, `--brand-primary` `#0057C2`, viền control `--border-control` `#64748B`, status solid `--status-success` `#116347`/`#D1FAE5`, `--status-warning` `#92400E`/`#FEF3C7`, `--status-danger` `#B42318`/`#FEE4E2`, `--status-info` `#0057C2`/`#E0EDFF`, font `Inter`. (Chế độ tối / cinema-dark / babu-academy đã gỡ theo yêu cầu sản phẩm.)
- [ ] Xác định nhóm màn hình, người sử dụng, nhiệm vụ chính, dữ liệu bắt buộc, trạng thái và breakpoint. Áp dụng checklist chung + profile màn hình phù hợp; quy tắc riêng của catalog không bắt buộc cho mọi trang.
- [ ] P0 = lỗi nghiêm trọng, chặn nghiệm thu; P1 = lỗi quan trọng, phải khắc phục trước khi nghiệm thu; P2 = cải tiến, ghi nhận nếu còn tồn tại. Tiêu chí không áp dụng ghi N/A kèm lý do. Chưa kiểm tra ghi NOT VERIFIED, không đánh dấu PASS.

## Priority 1 — Accessibility & an toàn thao tác (P0)

- [ ] Văn bản thường đạt tương phản >= 4.5:1; tiêu đề lớn đạt >= 3:1; thành phần UI có thông tin thị giác cần thiết đạt >= 3:1 theo tiêu chuẩn áp dụng. Đo cặp màu thực tế (kể cả hover/focus/error, badge, primary CTA, placeholder cần đọc) trên cả airbnb-light, cinema-dark, babu-academy.
- [ ] Dùng semantic HTML và control native phù hợp; button cho hành động, link cho điều hướng; icon-only có tên truy cập dễ hiểu, icon trang trí không đọc thừa.
- [ ] Tất cả thao tác chính thực hiện bằng bàn phím; focus-visible rõ, không bị sticky header/dialog che; modal có tên, quản lý focus, đóng bằng Escape khi an toàn, trả focus về vị trí kích hoạt.
- [ ] Không truyền thông tin chỉ bằng màu: trạng thái, lỗi, đúng/sai, năng lực, điểm và tiến độ phải có nhãn thay thế; thông báo động quan trọng có cơ chế thông báo hỗ trợ truy cập.
- [ ] Không tự phát audio/video có tiếng; có điều khiển phát/tạm dừng và volume, hỗ trợ phụ đề/transcript khi nội dung có. Không dùng motion gây mất tập trung.

## Priority 2 — Thao tác, form & trạng thái hệ thống (P0/P1)

- [ ] Giữ chuẩn vùng bấm 44×44px của dự án; ưu tiên tuyệt đối trên touch và hành động chính. Bảng desktop có thể thiết kế compact ở phần hiển thị không tương tác; ngoại lệ hit target phải được thống nhất với AGENTS.md/MASTER.md, không tự hạ chuẩn.
- [ ] Control liền kề đủ khoảng cách, mặc định 8px khi phù hợp; không tạo vùng bấm chồng lấn. Hover, active, focus, disabled/loading có phản hồi rõ khi áp dụng; không bắt buộc scale(0.98) trên input, tab, row, checkbox hoặc thao tác gây nhảy layout.
- [ ] Form có nhãn hiển thị lâu dài, required, đơn vị và validation đúng ngữ cảnh. Lỗi gần trường lỗi, giữ dữ liệu đã nhập, thông báo cách khắc phục; không dùng placeholder thay label.
- [ ] Chống submit lặp; nút loading/disabled có lý do; các thao tác gây mất dữ liệu có xác nhận đúng mức, cảnh báo thay đổi chưa lưu; không dùng modal xác nhận cho thao tác thông thường không rủi ro.
- [ ] Loading, empty, no results, permission denied, error, retry, success, dữ liệu thiếu và dữ liệu cập nhật đều được xử lý riêng. Không dùng một empty state để thay lỗi API.
- [ ] Search/filter có clear, kết quả và điều kiện đang áp dụng, debounce khi cần; khi đổi bộ lọc reset hoặc giữ pagination theo nghiệp vụ. Không tải lại toàn màn hình cho thao tác nhỏ.

## Priority 3 — Phân cấp thông tin & tính đơn giản (P1)

- [ ] Một H1 có nghĩa, một tác vụ chính trên màn hình; ưu tiên dữ liệu phục vụ quyết định/hành động; tiêu đề, label, thông báo ngắn gọn, tiếng Việt tự nhiên.
- [ ] Không lặp tiêu đề/breadcrumb/thẻ tổng quan/copy giải thích; không dùng số thứ tự trang trí, badge vô nghĩa, icon cho mọi dòng, cards-in-cards, tiêu đề marketing trong màn quản trị.
- [ ] Ưu tiên bề mặt phẳng, nhóm thông tin bằng khoảng trắng và divider; dùng card khi cần gom nội dung liên quan. Không lạm dụng đổ bóng, radius lớn, gradient, hiệu ứng kính hoặc màu nhấn.
- [ ] Chi tiết chuyên sâu mở theo nhu cầu (drawer, panel, tab, drill-down). Không chôn hành động chính trong nhiều lớp modal/menu. Dữ liệu chính luôn có mặt trong danh sách.
- [ ] Không hiển thị mã enum, key quyền, SQL, JSON, trạng thái debug, tên framework hoặc thông số kỹ thuật không có ý nghĩa với người sử dụng.

## Priority 4 — Design system, component & typography (P1)

- [ ] Tái sử dụng component và token sẵn có; không tạo design system song song. Không hardcode Hex trong component; dùng semantic token cho nền, chữ, viền, trạng thái và thương hiệu.
- [ ] Kiểm tra đủ ba theme thực tế; token runtime là căn cứ kiểm chứng màu/font. Giữ spacing theo hệ 4px/8px, bán kính và độ đậm nhất quán; không ép cùng một radius lên mọi component.
- [ ] Font theo theme/tokens.css (runtime dùng Inter cho UI); tránh mâu thuẫn font giữa tài liệu. Body học tập 16px; UI quản trị dùng scale token, 14px cho dữ liệu bảng/nhãn thông thường nếu đọc tốt; thông tin phụ 12px trở lên. Không giảm chữ để nhét nội dung.
- [ ] Độ dài dòng nội dung đọc dài khoảng 60–75ch; tiêu đề dài tự wrap, không truncate thông tin quan trọng nếu không có cách xem đầy đủ.
- [ ] Icon cùng bộ hiện có, stroke nhất quán, kích thước theo vai trò. Không dùng raw emoji thay icon hệ thống, trừ nội dung do người dùng tạo hoặc gamification nghiệp vụ.
- [ ] Không gradient text, purple gradient trang trí, neon glow, icon-tile-stack; không flag nhầm indicator hợp lệ của navigation hoặc trạng thái nghiệp vụ chỉ vì trùng pattern.

## Priority 5 — Layout, responsive & mật độ dữ liệu (P1)

- [ ] Kiểm tra viewport 320, 375/390, 768, 1024, 1440, 1920px và zoom 200%; không che nội dung, overlap, clipping hoặc overflow ngang toàn trang. Không dùng overflow-x:hidden để che lỗi.
- [ ] Mỗi màn sử dụng layout phản hồi đúng vai trò; stage học tập ưu tiên nội dung; quản trị ưu tiên dữ liệu, filter, action; mobile ưu tiên thao tác thiết yếu.
- [ ] Bảng rộng, ma trận, lịch/thời khóa biểu có thể cuộn ngang có chủ đích trong vùng chứa; sticky header/cột định danh khi hữu ích, có tín hiệu để biết còn nội dung. Không buộc chuyển mọi bảng thành card.
- [ ] Sidebar, drawer, dialog, sticky footer không chặn nút thao tác hoặc câu hỏi; tính safe-area và viewport keyboard trên mobile.
- [ ] Toolbar tự wrap; ô tìm kiếm và filter giữ đủ không gian; modal dài có scroll nội bộ và action nhìn thấy. Không đặt các vùng cuộn lồng nếu không cần.
- [ ] Kiểm tra dữ liệu dài, tiếng Việt có dấu, tên lớp/môn dài, bảng nhiều cột và nội dung rỗng.

## Priority 6 — Data, bảng, điểm & biểu đồ (P0/P1)

- [ ] Hiển thị đúng số liệu từ API, null/unknown khác 0; format ngày/giờ, số, phần trăm, tiền, điểm theo quy ước hiện tại. Dùng tabular-nums cho giá trị so sánh và căn phải cột số.
- [ ] Bảng có header, đơn vị, phân trang, tìm/lọc/sắp xếp khi cần; trạng thái sort rõ, hàng có hành động dễ nhận biết. Giữ ngữ cảnh học viên/lớp/môn khi drill-down.
- [ ] Progress phải có giá trị chữ + mẫu số hoặc ngữ cảnh; không đồng nhất hoàn thành bài với năng lực hoặc đạt chuẩn đầu ra.
- [ ] Biểu đồ có mục đích, thời gian, đơn vị, nhãn và cách đọc dữ liệu; không dùng gradient/3D/legend rườm rà. So sánh đúng tập dữ liệu và thang điểm; thiếu mẫu thì nói rõ.
- [ ] Các trạng thái nghiệp vụ hiện có (điểm danh, phê duyệt, chuẩn đầu ra nếu đúng module) giữ nguyên nghĩa. Không thay đổi logic để phục vụ hình thức giao diện; ẩn quyền bằng UI không thay thế kiểm tra ở backend.

## Priority 7 — Navigation, learning wayfinding & workflow (P1)

- [ ] Dùng cấu trúc điều hướng hiện có; tên menu/tab đúng nghiệp vụ, không tạo menu mới nếu tích hợp tab/sub-tab là đủ.
- [ ] Trang chi tiết có back/breadcrumb khi cần, rõ ngữ cảnh khóa > lớp môn > học viên/bài học; tab/lesson active bằng dấu hiệu ngoài màu.
- [ ] Giữ bộ lọc, trang, ngữ cảnh quay lại danh sách khi hợp lý; deep link tới tab/đối tượng theo routing hiện có.
- [ ] Các tác vụ quan trọng có đường đi ngắn, CTA tên động từ rõ ràng (Tạo lớp, Lưu, Bắt đầu luyện tập...). Hạn chế nhiều nút primary cạnh nhau.
- [ ] Quyền học viên, giảng viên, cán bộ và quản trị đúng với phiên đăng nhập và phạm vi dữ liệu; không làm UI tiết lộ thao tác hoặc dữ liệu không được phép.

## Priority 8 — Media, performance & layout stability (P1)

- [ ] Ảnh, avatar, video, chart và placeholder dự trữ kích thước để tránh layout shift. Aspect ratio theo loại media/blueprint (video thông thường 16:9, avatar 1:1, course thumbnail 16:10 hoặc 4:3), không ép tài liệu/ảnh câu hỏi sai tỷ lệ.
- [ ] Lazy-load ảnh dưới fold và async decode khi phù hợp; không lazy-load ảnh LCP chính; ảnh có alt phù hợp, fallback khi media hỏng.
- [ ] Skeleton khớp kích thước/radius của component thực; không hardcode 16px cho mọi skeleton. Không flash dữ liệu cũ hoặc nhảy layout khi đổi trạng thái.
- [ ] Không fetch lại không cần thiết, tránh N+1 UI requests; pagination/virtualization khi chứng minh cần với lớp/ngân hàng lớn; giữ phản hồi thao tác ngay cả khi request chậm.
- [ ] Mục tiêu CLS < 0.1 trên flow đại diện; đo thực tế khi có công cụ, không tuyên bố đạt chỉ vì khai báo aspect-ratio. Ghi điều kiện đo và kết quả.
- [ ] Motion ngắn 150–300ms khi hữu ích; ưu tiên token easing; tôn trọng prefers-reduced-motion, không smooth scroll hoặc animation trang trí bắt buộc.

## Priority 9 — Profile chuyên biệt theo module (P0/P1)

Chỉ bật các checklist tương ứng màn hình đang sửa.

### A. Catalog / Course Detail (nếu tồn tại)
- [ ] Card theo blueprint Zero-Chrome, hình ảnh rõ và thông tin thật sự hữu ích; không áp đặt kiểu marketplace lên dashboard.
- [ ] Thanh danh mục cuộn touch khi cần; sticky enrollment bottom bar ở mobile nếu có luồng đăng ký/mua, không che nội dung.

### B. Lesson Player / Lesson Studio / Assessment
- [ ] Video/ảnh/audio hiển thị đầy đủ, lesson navigation, lưu/tiếp tục và tiến độ đúng nghiệp vụ; không mất dữ liệu trả lời khi đổi câu.
- [ ] Luyện tập được phép phản hồi đúng/sai bằng icon, chữ, giải thích; bài thi/kiểm tra chỉ hiện đáp án sau thời điểm được cấu hình, không lộ đáp án qua UI/API.
- [ ] Câu hỏi nhóm giữ nguyên ngữ cảnh audio/đoạn văn và câu con; xử lý media tải lỗi, hết giờ, nộp bài và mất kết nối theo quy tắc hiện hữu.
- [ ] Lesson Studio có preview, trạng thái unsaved, xác nhận thao tác phá hủy và thao tác sắp xếp dễ dùng.

### C. Quản lý đào tạo / Giảng viên / Quản trị
- [ ] Danh sách lớp, khóa, môn, ngân hàng, lịch, điểm danh ưu tiên toolbar + bảng + action; dùng card tổng quan chỉ khi phục vụ quyết định.
- [ ] Form nhiều mục nhóm theo nghiệp vụ; không nhồi tất cả vào một modal. Lịch/ma trận dùng vùng cuộn hợp lệ và legend cần thiết.
- [ ] Nút thêm/sửa/lưu/xóa/phân công có trạng thái và kiểm tra quyền; không làm mất selection ngoài dự kiến.

### D. Learning Intelligence (chỉ khi module đã có hoặc đang phát triển)
- [ ] Độc lập chuẩn đầu ra; không tạo trạng thái Đạt/Không đạt hoặc dùng kết quả để xét hoàn thành chương trình.
- [ ] TOEIC Listening, Reading mỗi phần 5–495; tổng 10–990 chỉ khi đủ hai phần cùng ngữ cảnh khóa/chứng chỉ. Phân biệt điểm nội bộ, điểm ước lượng và chứng chỉ thật.
- [ ] Hiển thị ước lượng có nguồn, bảng quy đổi/phiên bản, khoảng tham khảo, thời điểm và mức đủ minh chứng. Thiếu dữ liệu hiển thị lý do, không tự bịa điểm/độ tin cậy.
- [ ] Học viên: năng lực hiện tại, CTA luyện tập hôm nay, kỹ năng cần cải thiện, tiến bộ; số câu/thời lượng/lý do đề xuất rõ. Chi tiết lỗi mở theo nhu cầu.
- [ ] Giảng viên: danh sách, nhóm cần hỗ trợ, ma trận Part/kỹ năng, drill-down có số minh chứng; filter theo lớp/môn, không cộng sai giữa các lớp.
- [ ] Phân biệt Ôn lỗi / Củng cố / Kiểm tra lại bằng câu mới; hoàn thành kế hoạch không đồng nghĩa tăng năng lực. Không thay đổi điểm ước lượng chỉ vì đánh dấu hoàn thành.
- [ ] Cấu hình đánh giá động theo môn/chứng chỉ, không hard-code TOEIC ở lõi UI; không hiển thị mã nội bộ cho người dùng.

## Priority 10 — Verification & Definition of Done (P0/P1/P2)

- [ ] Đọc diff và chạy audit cho các file/thư mục đã sửa; sửa lỗi P0/P1 thực sự, phân biệt false positive có bằng chứng và đề xuất sửa rule, không bỏ qua audit để lấy PASS.
- [ ] Chạy build TypeScript/Vite và test nghiệp vụ liên quan theo scripts hiện tại:
  - `node .agents/skills/ui-ux-standard/scripts/impeccable_audit.mjs <target-path>`
  - `npm --prefix frontend run audit:ui`
  - `npm --prefix frontend run audit:color` (kiểm tra độ tương phản WCAG 2.2 AA/AAA của token, chặn hardcoded HEX/RGBA/HSL, `!important` màu, `backdrop-filter: blur`)
  - `npm --prefix frontend run build`
  - Test suite phù hợp trong `tests/` theo `package.json`, không tuyên bố đã chạy toàn bộ nếu chỉ chạy subset.
- [ ] Audit scanner là kiểm tra mẫu tĩnh, không chứng minh tự động WCAG, kích thước hit area, CLS, responsive hoặc hành vi thật. Kiểm chứng DOM/render trên browser, đo contrast/size/overflow khi có công cụ; thử bàn phím, touch, ba theme, role, dữ liệu dài và trạng thái lỗi.
- [ ] Kiểm thử luồng từ đầu tới cuối: tải dữ liệu, điều hướng, filter, form, submit, phản hồi, refresh/quay lại, quyền; không để nút giả hoặc chỉ console.log.
- [ ] Kiểm tra hồi quy màn liên quan khi sửa shared component/token; ghi viewport, theme, role và kịch bản được test. Nếu chưa test được, ghi NOT VERIFIED và lý do, không đánh dấu hoàn thành.
- [ ] Bàn giao: danh sách file sửa, bản brief mục tiêu, kết quả audit/build/test (kèm số lỗi P0/P1/P2), checklist Pass/Fail/N/A/Not verified có bằng chứng, các tồn tại và hướng xử lý. Không tuyên bố đạt 100% chỉ vì script báo 0 issue.
