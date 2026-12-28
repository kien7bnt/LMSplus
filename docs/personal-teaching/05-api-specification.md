# 05. Đặc tả API — Personal Teaching Mode

Tất cả route gắn dưới prefix `/api/v1/teaching` (trừ đăng ký tài khoản tại `/api/v1/elearning/auth/register`).

## 1. Workspaces
| Method | Endpoint | Mô tả |
|---|---|---|
| `GET` | `/workspaces` | Danh sách workspace của người dùng hiện tại (`PERSONAL` & `ORGANIZATION`) |
| `POST` | `/workspaces/personal/activate` | Kích hoạt idempotent workspace cá nhân |
| `GET` | `/workspaces/:id/context` | Thông tin ngữ cảnh và quyền trong workspace |
| `PATCH` | `/workspaces/:id` | Cập nhật tên/cài đặt workspace |

## 2. Dashboard
| Method | Endpoint | Mô tả |
|---|---|---|
| `GET` | `/personal/dashboard` | KPI thực tế, buổi `LIVE`/hôm nay, buổi `UNSCHEDULED`, bài giảng gần đây, học viên cần quan tâm |

## 3. Thư viện bài giảng độc lập
| Method | Endpoint | Mô tả |
|---|---|---|
| `GET/POST` | `/personal/lesson-folders` | Danh sách / tạo thư mục bài giảng |
| `DELETE` | `/personal/lesson-folders/:id` | Xóa thư mục |
| `GET/POST` | `/personal/lessons` | Tìm kiếm/lọc/tạo bài giảng độc lập (`chapter_id = NULL`) |
| `GET/PATCH` | `/personal/lessons/:id` | Chi tiết (kèm phiên bản, lịch sử sử dụng, chia sẻ) / cập nhật |
| `PUT` | `/personal/lessons/:id/blocks` | Lưu mảng block (tái sử dụng `lesson_blocks` + `validateBlocks`) |
| `POST` | `/personal/lessons/:id/publish` | Xuất bản phiên bản snapshot (`lesson_versions`) |
| `POST` | `/personal/lessons/:id/duplicate` | Nhân bản bài giảng |
| `POST` | `/personal/lessons/:id/shares` | Chia sẻ bài giảng (`USER`/`WORKSPACE`/`GROUP`/`PUBLIC_LINK`) |

## 4. Buổi học linh hoạt & Phòng dạy
| Method | Endpoint | Mô tả |
|---|---|---|
| `GET/POST` | `/personal/sessions` | Danh sách (hỗ trợ `all_workspaces=1`) / tạo buổi `SCHEDULED`/`UNSCHEDULED`/`DRAFT` |
| `POST` | `/personal/sessions/instant` | Mở buổi `LIVE` ngay (0 trường bắt buộc, idempotent qua `idempotency_key`) |
| `GET/PATCH` | `/personal/sessions/:id` | Chi tiết phòng dạy / cập nhật thông tin & lịch |
| `POST` | `/personal/sessions/:id/transition` | Chuyển trạng thái theo state machine backend; trả danh sách mục chưa xong khi `COMPLETED` |
| `POST` | `/personal/sessions/:id/clone` | Nhân bản kế hoạch buổi (không sao chép kết quả, điểm danh, mã cũ) |
| `POST` | `/personal/sessions/:id/items` | Thêm bài giảng hoặc hoạt động vào buổi |
| `PUT` | `/personal/sessions/:id/items/reorder` | Đổi thứ tự nội dung |
| `PATCH/DELETE` | `/personal/sessions/:id/items/:itemId` | Cập nhật trạng thái dạy/hiển thị hoặc xóa mục |
| `POST` | `/personal/sessions/:id/active-item` | Đặt nội dung đang giảng |
| `POST` | `/personal/sessions/:id/carry-over` | Chuyển nội dung chưa hoàn thành idempotent sang buổi khác |
| `POST` | `/personal/sessions/:id/participants` | Thêm học viên |
| `PATCH` | `/personal/sessions/:id/participants/:pid` | Phê duyệt / từ chối / điểm danh / liên kết tài khoản |
| `POST` | `/personal/sessions/:id/notes` | Lưu ghi chú riêng hoặc ghi chú chia sẻ |

## 5. Tham gia bằng mã / QR & Học viên khách (Optional Auth)
| Method | Endpoint | Mô tả |
|---|---|---|
| `GET` | `/sessions/join/:code` | Xem thông tin công khai của buổi học |
| `POST` | `/sessions/join/:code` | Tham gia buổi học (tài khoản hoặc khách với `guest_id` server cấp) |
| `GET` | `/personal/sessions/:id/live-view` | Dữ liệu phòng học an toàn (đã loại bỏ đáp án & ghi chú riêng) |
| `POST` | `/personal/sessions/:id/items/:itemId/submit` | Nộp câu trả lời, chấm điểm server-side & ghi `learning_activities` |
| `POST` | `/personal/sessions/:id/leave` | Rời buổi học |

## 6. Học viên, Nhóm & Giao bài trực tiếp
- `GET/POST /personal/students`, `GET/PATCH /personal/students/:id`
- `GET/POST /personal/groups`, `GET /personal/groups/:id`, `POST /personal/groups/:id/members`, `DELETE /personal/groups/:id/members/:memberId`
- `POST /personal/assignments`
- `GET /learn/personal/overview` (cổng học viên: buổi đang diễn ra, sắp tới, lịch sử, bài giao trực tiếp)

## 7. Learning Intelligence
- `GET /personal/intelligence/overview` (lọc theo `student_id`, `group_id`, `session_id`, `lesson_id`, `skill`, `from`, `to`)
- `POST /personal/intelligence/create-session` (tạo buổi học từ đề xuất)
