# 10. Checklist triển khai (Implementation Checklist)

- [x] Phase 0 — Audit hiện trạng & tài liệu kiến trúc (`01-current-state-analysis.md`, `02-data-model.md`)
- [x] Phase 1 — Schema & migration additive (`035_personal_teaching_workspaces_up/down.sql`, `backend/personal/schema.mjs`, `backend/personal/workspaces.mjs`)
- [x] Phase 2 — Thư viện bài giảng độc lập (`backend/personal/lessons.mjs`, `MyLessonsPage.tsx`, `PersonalLessonEditorPage.tsx`)
- [x] Phase 3 — Buổi học linh hoạt & Content Builder (`backend/personal/sessions.mjs`, `FlexibleSessionsPage.tsx`)
- [x] Phase 4 — Phòng dạy, QR, học viên khách (`TeachingRoomPage.tsx`, `JoinSessionPage.tsx`, `QrCodeSvg.tsx`)
- [x] Phase 5 — Học viên, Nhóm & Lịch cá nhân (`backend/personal/studentsAndGroups.mjs`, `PersonalStudentsPage.tsx`, `StudentGroupsPage.tsx`, `MyCalendarPage.tsx`)
- [x] Phase 6 — Dashboard, Workspace Switcher, Sidebar theo workspace, Auth toggle, Student Hub (`PersonalDashboardPage.tsx`, `WorkspaceSwitcher.tsx`, `TopHeader.tsx`, `navigationConfig.ts`, `AppLayout.tsx`, `AuthPage.tsx`, `StudentPages.tsx`, `App.tsx`)
- [x] Phase 7 — Learning Intelligence đa ngữ cảnh (`backend/personal/intelligence.mjs`, `PersonalIntelligencePage.tsx`)
- [x] Demo seed opt-in (`scripts/seed-personal-teaching-demo.mjs` — không tự chạy trên production)
- [x] Bộ test tích hợp TC01–TC12 (`tests/personal_teaching_test_suite.mjs`) & regression `security_audit_test_suite.mjs`
- [x] Kiểm tra `build`, `audit:color`, `audit:ui`
- [ ] Kiểm thử trực quan trên trình duyệt (chưa thực hiện trong phiên này — ghi nhận `NOT VERIFIED`)
- [ ] Kiểm thử trực tiếp trên PostgreSQL 18 (chỉ kiểm tra cú pháp & migration SQL tương thích; chưa kết nối PG live — ghi nhận `NOT VERIFIED`)
