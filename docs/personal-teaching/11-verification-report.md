# 11. Báo cáo kiểm thử & nghiệm thu — Personal Teaching Mode

## 1. Tổng hợp kết quả thực tế đã chạy

| Hạng mục | Lệnh thực thi | Kết quả | Ghi chú |
|---|---|---|---|
| Kiểm thử E2E TC01–TC12 | `node tests/personal_teaching_test_suite.mjs` | **PASS (12/12)** | Chạy trên bản sao SQLite tạm (`os.tmpdir()`), không chạm DB live |
| Hồi quy bảo mật & RBAC cũ | `node tests/security_audit_test_suite.mjs` | **PASS (12/12)** | 0 lỗi |
| Demo seed & tính idempotent | `node scripts/seed-personal-teaching-demo.mjs` (chạy 2 lần trên DB tạm) | **PASS (`0,0`)** | 2 GV, 15 bài, 20 HV, 4 nhóm, 6 buổi học, mã LIVE `LIVE77` |
| TypeScript & Vite build | `npm --prefix frontend run build` | **PASS (`0`)** | `✓ built in 13.91s`, 0 lỗi TS |
| Audit màu sắc & WCAG 2.2 | `npm --prefix frontend run audit:color` | **PASS (0 issue)** | 145 file, 0 hardcoded HEX/RGBA/HSL |
| Impeccable UI/UX audit | `npm --prefix frontend run audit:ui` | **PASS (0 issue)** | 132 file, P0: 0, P1: 0 |
| Kiểm tra CSS custom properties | Đối chiếu `frontend/src/personal` với `theme/tokens.css` & `styles/*.css` | **PASS** | Đã sửa `--status-*-text` → `--status-*` và `--font-mono` |
| Kiểm thử trực quan trình duyệt | — | **NOT VERIFIED** | Chưa mở trình duyệt kiểm thử visual/responsive thực tế trong phiên này |
| Kết nối PostgreSQL 18 live | — | **NOT VERIFIED** | Migration & code tương thích cú pháp PG (`ON CONFLICT`, `DROP NOT NULL`, `addColumn`), chưa chạy trên PG live |

## 2. Lỗi thực tế phát hiện và đã khắc phục trong lúc kiểm thử
1. **Bug nghiêm trọng tại `backend/personal/lessons.mjs`**: `validateBlocks(input, ctx)` là hàm `async` trả về `{ ok, blocks }`, không phải mảng đồng bộ → đã bổ sung `await` và kiểm tra `!validated.ok`, dùng `validated.blocks`.
2. **Chuẩn hóa chấm điểm tại `backend/personal/sessions.mjs`**: `gradeQuestionResponse` yêu cầu object `{ selected_option_id, ... }` và `answer_key: { correct_option_ids }` → đã chuẩn hóa input trong handler `POST /personal/sessions/:id/items/:itemId/submit`.
3. **Token CSS chưa định nghĩa**: Đã thay `--status-warning-text`, `--status-success-text`, `--status-danger-text`, `--font-mono` trong `MyCalendarPage.tsx`, `PersonalIntelligencePage.tsx`, `PersonalLessonEditorPage.tsx`.
4. **Cột SQL thực tế trong demo seed**: Đã khớp schema thật của bảng `users` (dùng `roles_json`, `tenant_id`), `lessons` (`status`), `lesson_blocks`, `lesson_versions` (`blocks_snapshot_json`), `sessions` (`session_status`).
5. **TypeScript exports & props**: Export thêm `IconPlay` trong `Icons.tsx`; đổi `BlockRenderer` → `BlockView`; bỏ prop `open` thừa trên `Modal`; đổi `ViewModeToggle value=` → `mode=`; thêm import `useAsync` trong `TeachingRoomPage.tsx`.

## 3. Rủi ro / việc cần kiểm chứng tiếp trước khi deploy production
- Chạy kiểm thử trình duyệt (desktop 1440px, tablet 768px, mobile 390px) cho luồng đăng ký GV cá nhân → tạo bài → mở phòng dạy → quét QR `/join/:code` → kết thúc & carry-over.
- Chạy thử migration `035_personal_teaching_workspaces_up.sql` trên staging PostgreSQL 18 trước khi áp dụng production.
- Chưa commit/push GitLab và chưa đồng bộ sang `D:\LMS elearning` theo nguyên tắc chờ xác nhận.
