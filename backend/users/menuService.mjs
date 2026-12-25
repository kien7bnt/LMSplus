/**
 * LMSPLUS Menu Management Service (`backend/users/menuService.mjs`)
 * Cho phép Quản trị tối cao (`SUPER_ADMIN`) cấu hình ẩn/hiện, tên hiển thị và thứ tự menu toàn hệ thống.
 * Lưu trữ trong bảng `app_meta` (tương thích SQLite & PostgreSQL, không cần migration).
 */

import { fail, nowIso } from '../teaching/http.mjs';
import { isSuperAdmin, safeJson } from '../teaching/scope.mjs';

const MENU_CONFIG_META_KEY = 'menu_config_global_v1';

export const DEFAULT_MENU_CATALOG = [
  // Làm việc
  { id: 'teaching-dashboard', group_id: 'workspace', group_label: 'Làm việc', label: 'Tổng quan', path: '/teaching', order: 10, visible: true, required_permissions: [], locked: false, super_admin_only: false },
  { id: 'teaching-schedule', group_id: 'workspace', group_label: 'Làm việc', label: 'Lịch giảng dạy', path: '/teaching/schedule', order: 20, visible: true, required_permissions: [], locked: false, super_admin_only: false },
  { id: 'teaching-intelligence', group_id: 'workspace', group_label: 'Làm việc', label: 'Phân tích học tập', path: '/teaching/intelligence', order: 30, visible: true, required_permissions: ['intelligence.view'], locked: false, super_admin_only: false },

  // Đào tạo
  { id: 'teaching-courses', group_id: 'training', group_label: 'Đào tạo', label: 'Môn học', path: '/teaching/courses', order: 40, visible: true, required_permissions: ['courses.view'], locked: false, super_admin_only: false },
  { id: 'teaching-curricula', group_id: 'training', group_label: 'Đào tạo', label: 'Khung chương trình', path: '/teaching/curricula', order: 50, visible: true, required_permissions: ['curricula.manage'], locked: false, super_admin_only: false },
  { id: 'teaching-cohorts', group_id: 'training', group_label: 'Đào tạo', label: 'Khóa học', path: '/teaching/cohorts', order: 60, visible: true, required_permissions: ['cohorts.manage'], locked: false, super_admin_only: false },
  { id: 'teaching-classes', group_id: 'training', group_label: 'Đào tạo', label: 'Lớp môn học', path: '/teaching/classes', order: 70, visible: true, required_permissions: ['courses.view'], locked: false, super_admin_only: false },
  { id: 'teaching-banks', group_id: 'training', group_label: 'Đào tạo', label: 'Kho Giảng dạy', path: '/teaching/banks', order: 80, visible: true, required_permissions: ['banks.questions.manage', 'banks.materials.manage'], locked: false, super_admin_only: false },
  { id: 'teaching-exam-bank', group_id: 'training', group_label: 'Đào tạo', label: 'Kho Khảo thí', path: '/teaching/exam-bank', order: 90, visible: true, required_permissions: ['banks.exams.manage', 'banks.workflow.approve'], locked: false, super_admin_only: false },

  // Vận hành & Tổ chức
  { id: 'teaching-timetable', group_id: 'operations', group_label: 'Vận hành & Tổ chức', label: 'Xếp thời khóa biểu', path: '/teaching/timetable', order: 100, visible: true, required_permissions: ['timetable.coordinate'], locked: false, super_admin_only: false },
  { id: 'teaching-hours', group_id: 'operations', group_label: 'Vận hành & Tổ chức', label: 'Giờ giảng', path: '/teaching/hours', order: 110, visible: true, required_permissions: ['teaching.hours.confirm', 'teaching.hours.approve'], locked: false, super_admin_only: false },
  { id: 'teaching-leave', group_id: 'operations', group_label: 'Vận hành & Tổ chức', label: 'Đơn xin nghỉ', path: '/teaching/leave-requests', order: 120, visible: true, required_permissions: ['classes.leave_forum.moderate'], locked: false, super_admin_only: false },
  { id: 'admin-centers', group_id: 'operations', group_label: 'Vận hành & Tổ chức', label: 'Trung tâm đào tạo', path: '/admin/centers', order: 130, visible: true, required_permissions: ['org.centers.manage'], locked: false, super_admin_only: false },
  { id: 'admin-facilities', group_id: 'operations', group_label: 'Vận hành & Tổ chức', label: 'Cơ sở & Phòng học', path: '/admin/facilities', order: 140, visible: true, required_permissions: ['facilities.manage', 'timetable.coordinate'], locked: false, super_admin_only: false },
  { id: 'admin-departments', group_id: 'operations', group_label: 'Vận hành & Tổ chức', label: 'Cơ cấu Đơn vị', path: '/admin/departments', order: 150, visible: true, required_permissions: ['org.departments.view', 'org.departments.manage'], locked: false, super_admin_only: false },
  { id: 'admin-accounts', group_id: 'operations', group_label: 'Vận hành & Tổ chức', label: 'Tài khoản người dùng', path: '/admin/accounts', order: 160, visible: true, required_permissions: ['users.accounts.manage'], locked: false, super_admin_only: false },
  { id: 'admin-roles', group_id: 'operations', group_label: 'Vận hành & Tổ chức', label: 'Vai trò & Phân quyền', path: '/admin/roles', order: 170, visible: true, required_permissions: ['users.roles.manage'], locked: false, super_admin_only: false },
  { id: 'admin-li-settings', group_id: 'operations', group_label: 'Vận hành & Tổ chức', label: 'Cài đặt Learning Intelligence', path: '/admin/learning-intelligence', order: 180, visible: true, required_permissions: ['intelligence.settings.manage'], locked: false, super_admin_only: false },
  { id: 'admin-menus', group_id: 'operations', group_label: 'Vận hành & Tổ chức', label: 'Quản lý Menu', path: '/admin/menus', order: 190, visible: true, required_permissions: ['org.menus.manage'], locked: true, super_admin_only: true },

  // Cổng Học viên
  { id: 'learn-home', group_id: 'learn-overview', group_label: 'Học tập (Học viên)', label: 'Trang học tập', path: '/learn', order: 200, visible: true, required_permissions: ['learn.portal.access'], locked: false, super_admin_only: false },
  { id: 'learn-schedule', group_id: 'learn-overview', group_label: 'Học tập (Học viên)', label: 'Lịch học', path: '/learn/schedule', order: 210, visible: true, required_permissions: ['learn.portal.access'], locked: false, super_admin_only: false },
  { id: 'learn-exams', group_id: 'learn-study', group_label: 'Đánh giá (Học viên)', label: 'Bài kiểm tra', path: '/learn/exams', order: 220, visible: true, required_permissions: ['learn.portal.access'], locked: false, super_admin_only: false },
  { id: 'learn-intelligence', group_id: 'learn-study', group_label: 'Đánh giá (Học viên)', label: 'Phân tích học tập', path: '/learn/intelligence', order: 230, visible: true, required_permissions: ['intelligence.view'], locked: false, super_admin_only: false },
  { id: 'learn-assignments', group_id: 'learn-study', group_label: 'Đánh giá (Học viên)', label: 'Bài tập', path: '/learn/assignments', order: 240, visible: true, required_permissions: ['learn.portal.access'], locked: false, super_admin_only: false },
  { id: 'learn-leave', group_id: 'learn-study', group_label: 'Đánh giá (Học viên)', label: 'Xin nghỉ phép', path: '/learn/leave-requests', order: 250, visible: true, required_permissions: ['learn.portal.access'], locked: false, super_admin_only: false },
];

const CATALOG_MAP = new Map(DEFAULT_MENU_CATALOG.map((it) => [it.id, it]));

async function loadMenuOverrides(db) {
  try {
    const row = await db.prepare('SELECT value FROM app_meta WHERE key = ?').get(MENU_CONFIG_META_KEY);
    if (!row?.value) return { overrides: {}, updated_at: null, updated_by: null };
    const parsed = safeJson(row.value, null);
    if (!parsed || typeof parsed !== 'object') return { overrides: {}, updated_at: null, updated_by: null };
    return {
      overrides: parsed.items && typeof parsed.items === 'object' ? parsed.items : {},
      updated_at: parsed.updated_at || null,
      updated_by: parsed.updated_by || null,
    };
  } catch {
    return { overrides: {}, updated_at: null, updated_by: null };
  }
}

function mergeMenuCatalog(overrides) {
  return DEFAULT_MENU_CATALOG.map((def) => {
    const ov = overrides[def.id];
    const customLabel = typeof ov?.label === 'string' && ov.label.trim() ? ov.label.trim().slice(0, 64) : def.label;
    const customOrder = Number.isFinite(Number(ov?.order)) ? Number(ov.order) : def.order;
    const visible = def.locked ? true : typeof ov?.visible === 'boolean' ? ov.visible : def.visible;
    return {
      ...def,
      default_label: def.label,
      label: customLabel,
      order: customOrder,
      visible,
    };
  }).sort((a, b) => a.order - b.order);
}

function requireSuperAdminMenuAccess(user) {
  if (!isSuperAdmin(user)) {
    fail(403, 'FORBIDDEN', 'Chỉ Quản trị tối cao (SUPER_ADMIN) mới có quyền cấu hình menu hệ thống.');
  }
}

export function registerMenuRoutes(route) {
  route('GET', '/menus/effective', async ({ db }) => {
    const { overrides, updated_at } = await loadMenuOverrides(db);
    return {
      items: mergeMenuCatalog(overrides).map(({ id, label, order, visible, group_id, required_permissions, super_admin_only }) => ({
        id,
        label,
        order,
        visible,
        group_id,
        required_permissions,
        super_admin_only,
      })),
      updated_at,
    };
  });

  route('GET', '/admin/menus', async ({ db, user }) => {
    requireSuperAdminMenuAccess(user);
    const { overrides, updated_at, updated_by } = await loadMenuOverrides(db);
    return {
      items: mergeMenuCatalog(overrides),
      updated_at,
      updated_by,
    };
  });

  route('PUT', '/admin/menus', async ({ db, user, body }) => {
    requireSuperAdminMenuAccess(user);
    const list = Array.isArray(body?.items) ? body.items : null;
    if (!list) {
      fail(422, 'VALIDATION_ERROR', 'Dữ liệu danh sách menu không hợp lệ.');
    }

    const nextItems = {};
    for (const entry of list) {
      const id = String(entry?.id || '').trim();
      const def = CATALOG_MAP.get(id);
      if (!def) continue;
      const cleanLabel = typeof entry?.label === 'string' && entry.label.trim()
        ? entry.label.trim().slice(0, 64)
        : def.label;
      const cleanOrder = Number.isFinite(Number(entry?.order)) ? Number(entry.order) : def.order;
      const cleanVisible = def.locked ? true : Boolean(entry?.visible);
      nextItems[id] = {
        label: cleanLabel,
        order: cleanOrder,
        visible: cleanVisible,
      };
    }

    const now = nowIso();
    const payload = {
      items: nextItems,
      updated_at: now,
      updated_by: user.full_name || user.email || user.id,
    };

    await db
      .prepare(
        `INSERT INTO app_meta (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`
      )
      .run(MENU_CONFIG_META_KEY, JSON.stringify(payload));

    return {
      items: mergeMenuCatalog(nextItems),
      updated_at: payload.updated_at,
      updated_by: payload.updated_by,
    };
  });

  route('POST', '/admin/menus/reset', async ({ db, user }) => {
    requireSuperAdminMenuAccess(user);
    await db.prepare('DELETE FROM app_meta WHERE key = ?').run(MENU_CONFIG_META_KEY);
    return {
      items: mergeMenuCatalog({}),
      updated_at: null,
      updated_by: null,
    };
  });
}
