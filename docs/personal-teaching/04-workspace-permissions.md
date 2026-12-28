# 04. Không gian làm việc & phân quyền (Workspace Permissions)

## 1. Các loại Workspace
- `PERSONAL`: thuộc sở hữu một giáo viên cá nhân (`owner_user_id`), `tenant_id = NULL`, định danh deterministic `ws_p_<sha256_prefix>`.
- `ORGANIZATION`: ánh xạ idempotent từ bảng `tenants` hiện hữu (`ws_org_<tenant_id>`).
- `TEAM`: dự phòng ở ràng buộc schema cho giai đoạn nhóm giáo viên cộng tác.

## 2. Cơ chế khởi tạo & chuyển đổi
- Khi đăng ký `PERSONAL_TEACHER` (`POST /api/v1/elearning/auth/register`) hoặc gọi `POST /api/v1/teaching/workspaces/personal/activate`: tạo idempotent duy nhất 1 workspace `PERSONAL` và 1 bản ghi `workspace_members` với `member_role = 'OWNER'`.
- Frontend lưu workspace đang chọn ở `localStorage` (`lmsplus_active_workspace_id_v1`) và gửi header `X-Workspace-Id` trên mọi request `/api/v1/teaching/*` thuộc module cá nhân.
- `WorkspaceSwitcher` trên `TopHeader` phát sự kiện `lmsplus:workspace-changed` kèm `workspaceType` để `AppLayout`, `Sidebar`, `TopNavBar` và `App.tsx` chuyển đổi đồng bộ menu và trang tổng quan.

## 3. Cô lập dữ liệu & chống IDOR
- Mọi endpoint `/personal/*` xác thực quyền bằng `resolveActiveWorkspace(db, req, user, ...)` và `requireWorkspaceAccess(db, user, workspaceId)`.
- Không tin cậy `workspace_id`, `lesson_id`, `session_id` do client gửi nếu người dùng không có quyền hợp lệ → trả `403`.
- Tài nguyên cá nhân (`tenant_id = NULL`) không tự động chuyển thành tài sản trung tâm khi giáo viên tham gia trung tâm và không bị mất khi rời trung tâm.
- Tài nguyên được chia sẻ qua bảng `lesson_shares` chỉ cho phép xem/sử dụng đúng theo `permission` (`VIEW` / `USE` / `EDIT`).

## 4. Quyền truy cập khách & buổi học công khai
Chỉ 5 endpoint sau mở chế độ optional-auth trong `backend/server_fallback.mjs`:
- `GET /api/v1/teaching/sessions/join/:code`
- `POST /api/v1/teaching/sessions/join/:code`
- `GET /api/v1/teaching/personal/sessions/:id/live-view`
- `POST /api/v1/teaching/personal/sessions/:id/leave`
- `POST /api/v1/teaching/personal/sessions/:id/items/:itemId/submit`

Dữ liệu trả về cho học viên/khách luôn lọc bỏ `is_correct`, `answer_key`, `correct_feedback`, `wrong_feedback`, `explanation`, và ghi chú riêng `PRIVATE_TEACHER`.

## 5. Menu theo ngữ cảnh Workspace
Khi workspace đang chọn là `PERSONAL`, thanh điều hướng hiển thị `PERSONAL_NAV_GROUPS` (Tổng quan, Lịch của tôi, Buổi học, Học viên, Nhóm học viên, Thư viện bài giảng, Ngân hàng câu hỏi, Khóa học, Learning Intelligence) và ẩn toàn bộ menu quản trị trung tâm.
