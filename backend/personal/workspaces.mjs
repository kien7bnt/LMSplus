/**
 * LMSPLUS Personal Teaching — Workspaces & Ownership Guard (`backend/personal/workspaces.mjs`)
 */

import crypto from 'node:crypto';
import { fail, nowIso, text } from '../teaching/http.mjs';
import { DEFAULT_TENANT_ID, isAdmin, userTenantId } from '../teaching/scope.mjs';
import { ensurePersonalTeachingSchema } from './schema.mjs';

export function personalWorkspaceIdForUser(userId) {
  const hash = crypto.createHash('sha256').update(`personal:${String(userId)}`).digest('hex').slice(0, 16);
  return `ws_p_${hash}`;
}

export function orgWorkspaceIdForTenant(tenantId) {
  return `ws_org_${String(tenantId || DEFAULT_TENANT_ID)}`;
}

export async function ensurePersonalWorkspace(db, user, { name = null } = {}) {
  await ensurePersonalTeachingSchema(db);
  if (!user?.id) fail(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập.');
  const wsId = personalWorkspaceIdForUser(user.id);
  const now = nowIso();
  const displayName = name || `Cá nhân — ${user.full_name || user.email || 'Giáo viên'}`;
  const existing = await db.prepare('SELECT * FROM workspaces WHERE id = ?').get(wsId);
  if (!existing) {
    await db
      .prepare(
        `INSERT INTO workspaces (id, workspace_type, name, slug, owner_user_id, tenant_id, settings_json, is_active, created_at, updated_at)
         VALUES (?, 'PERSONAL', ?, ?, ?, NULL, '{}', 1, ?, ?)
         ON CONFLICT (id) DO NOTHING`
      )
      .run(wsId, displayName, `p-${String(user.id).slice(0, 12)}`, user.id, now, now);
    await db
      .prepare(
        `INSERT INTO workspace_members (id, workspace_id, user_id, member_role, is_active, created_at, updated_at)
         VALUES (?, ?, ?, 'OWNER', 1, ?, ?)
         ON CONFLICT (workspace_id, user_id) DO NOTHING`
      )
      .run(`wm_${crypto.randomBytes(6).toString('hex')}`, wsId, user.id, now, now);
  }
  return await db.prepare('SELECT * FROM workspaces WHERE id = ?').get(wsId);
}

function resolveOrgMemberRole(user) {
  if (isAdmin(user)) return 'ADMIN';
  const roles = Array.isArray(user?.effective_roles) && user.effective_roles.length > 0
    ? user.effective_roles
    : (Array.isArray(user?.roles) ? user.roles : []);
  const staffRoles = ['INSTRUCTOR', 'TEACHING_ASSISTANT', 'ACADEMIC_STAFF', 'HEAD_OF_DEPARTMENT', 'HEAD_OF_UNIT'];
  if (roles.some((r) => staffRoles.includes(String(r).toUpperCase()))) return 'TEACHER';
  return 'MEMBER';
}

function parseSettings(raw) {
  try {
    return raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : {};
  } catch {
    return {};
  }
}

export function workspaceDto(row, memberRole = 'MEMBER') {
  if (!row) return null;
  return {
    id: row.id,
    workspace_type: row.workspace_type,
    name: row.name,
    slug: row.slug || null,
    owner_user_id: row.owner_user_id || null,
    tenant_id: row.tenant_id || null,
    member_role: memberRole,
    settings: parseSettings(row.settings_json),
    is_active: Number(row.is_active ?? 1) === 1,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function checkIsPersonalTeacher(db, user) {
  const roles = Array.isArray(user?.effective_roles) && user.effective_roles.length > 0
    ? user.effective_roles
    : (Array.isArray(user?.roles) ? user.roles : []);
  if (roles.includes('PERSONAL_TEACHER') || Boolean(user?.is_personal_teacher)) return true;
  if (!user?.id) return false;
  const row = await db.prepare('SELECT is_personal_teacher, roles_json FROM users WHERE id = ?').get(user.id).catch(() => null);
  if (Number(row?.is_personal_teacher || 0) === 1) return true;
  try {
    const parsed = JSON.parse(row?.roles_json || '[]');
    return Array.isArray(parsed) && parsed.includes('PERSONAL_TEACHER');
  } catch {
    return false;
  }
}

export async function listUserWorkspaces(db, user) {
  await ensurePersonalTeachingSchema(db);
  if (!user?.id) return [];

  // Authoritative check directly from DB so even existing JWTs or minimal user objects stay accurate
  const isStandalonePersonal = await checkIsPersonalTeacher(db, user);

  const result = [];
  const seen = new Set();

  // 1. Personal / Team workspaces where user is owner or active member
  const memberRows = await db
    .prepare(
      `SELECT w.*, wm.member_role
       FROM workspaces w
       JOIN workspace_members wm ON wm.workspace_id = w.id
       WHERE wm.user_id = ? AND wm.is_active = 1 AND w.is_active = 1
       ORDER BY CASE w.workspace_type WHEN 'PERSONAL' THEN 0 WHEN 'TEAM' THEN 1 ELSE 2 END, w.name`
    )
    .all(user.id);
  for (const r of memberRows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    result.push(workspaceDto(r, r.member_role));
  }

  // Fallback for direct owner row without membership row
  const ownedRows = await db
    .prepare('SELECT * FROM workspaces WHERE owner_user_id = ? AND is_active = 1')
    .all(user.id);
  for (const r of ownedRows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    result.push(workspaceDto(r, 'OWNER'));
  }

  // 2. ORGANIZATION workspaces: authoritative DB membership check for standalone personal teachers
  //    Chỉ hiển thị trung tâm khi tài khoản THỰC SỰ có vai trò thuộc trung tâm trong user_tenant_memberships
  //    (loại trừ trường hợp dòng membership chỉ chứa duy nhất 'PERSONAL_TEACHER').
  let tenants = [];
  if (isStandalonePersonal) {
    const utmRows = await db
      .prepare(
        `SELECT utm.tenant_id AS id, t.name, utm.roles_json
         FROM user_tenant_memberships utm
         JOIN tenants t ON t.id = utm.tenant_id
         WHERE utm.user_id = ? AND utm.is_active = 1 AND t.is_active = 1`
      )
      .all(user.id)
      .catch(() => []);
    tenants = utmRows.filter((r) => {
      try {
        const mRoles = JSON.parse(r.roles_json || '[]');
        return Array.isArray(mRoles) && mRoles.some((role) => String(role).toUpperCase() !== 'PERSONAL_TEACHER');
      } catch {
        return false;
      }
    });
  } else {
    tenants = Array.isArray(user.available_tenants)
      ? user.available_tenants
      : user.tenant_id
        ? [{ id: userTenantId(user), name: user.tenant?.name || 'Trung tâm Đào tạo' }]
        : [];
  }

  for (const t of tenants) {
    const tid = t.id || t.tenant_id;
    if (!tid) continue;
    const orgWsId = orgWorkspaceIdForTenant(tid);
    if (seen.has(orgWsId)) continue;
    const wsRow = await db.prepare('SELECT * FROM workspaces WHERE id = ? AND is_active = 1').get(orgWsId);
    if (wsRow) {
      seen.add(wsRow.id);
      result.push(workspaceDto(wsRow, resolveOrgMemberRole(user)));
    }
  }

  return result;
}

export async function requireWorkspaceAccess(db, user, workspaceId, { requireManage = false } = {}) {
  await ensurePersonalTeachingSchema(db);
  if (!user?.id) fail(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập.');
  const targetId = String(workspaceId || '').trim();
  if (!targetId) fail(400, 'WORKSPACE_REQUIRED', 'Thiếu thông tin không gian làm việc.');

  const ws = await db.prepare('SELECT * FROM workspaces WHERE id = ? AND is_active = 1').get(targetId);
  if (!ws) fail(404, 'WORKSPACE_NOT_FOUND', 'Không tìm thấy không gian làm việc.');

  if (ws.workspace_type === 'PERSONAL') {
    const isOwner = String(ws.owner_user_id || '') === String(user.id);
    const mem = await db
      .prepare('SELECT member_role, is_active FROM workspace_members WHERE workspace_id = ? AND user_id = ?')
      .get(ws.id, user.id);
    if (!isOwner && (!mem || Number(mem.is_active ?? 0) !== 1)) {
      fail(403, 'WORKSPACE_ACCESS_DENIED', 'Bạn không có quyền truy cập không gian làm việc này.');
    }
    const role = isOwner ? 'OWNER' : mem.member_role;
    if (requireManage && !['OWNER', 'ADMIN', 'TEACHER'].includes(role)) {
      fail(403, 'WORKSPACE_MANAGE_DENIED', 'Bạn chỉ có quyền xem trong không gian làm việc này.');
    }
    return { workspace: ws, memberRole: role };
  }

  // ORGANIZATION workspace: match tenant membership
  const availableIds = new Set(
    (Array.isArray(user.available_tenants) ? user.available_tenants : [])
      .map((t) => String(t.id || t.tenant_id || ''))
      .filter(Boolean)
  );
  if (user.tenant_id) availableIds.add(String(user.tenant_id));
  if (user.home_tenant_id) availableIds.add(String(user.home_tenant_id));
  const mem = await db
    .prepare('SELECT member_role, is_active FROM workspace_members WHERE workspace_id = ? AND user_id = ?')
    .get(ws.id, user.id);
  const allowed = availableIds.has(String(ws.tenant_id || '')) || (mem && Number(mem.is_active ?? 0) === 1);
  if (!allowed) {
    fail(403, 'WORKSPACE_ACCESS_DENIED', 'Bạn không thuộc không gian làm việc này.');
  }
  const role = mem?.member_role || resolveOrgMemberRole(user);
  if (requireManage && !['OWNER', 'ADMIN', 'TEACHER'].includes(role)) {
    fail(403, 'WORKSPACE_MANAGE_DENIED', 'Bạn không có quyền quản lý hoặc tạo nội dung trong không gian làm việc này.');
  }
  return { workspace: ws, memberRole: role };
}

/** Lấy workspace đang chọn từ header `X-Workspace-Id` (KHÔNG tự cấp workspace cá nhân cho tài khoản chưa được cấp quyền). */
export async function resolveActiveWorkspace(db, req, user, { autoCreatePersonal = false, requireManage = false } = {}) {
  await ensurePersonalTeachingSchema(db);
  const reqWsId = req?.headers?.['x-workspace-id'] ? String(req.headers['x-workspace-id']).trim() : '';
  if (reqWsId) {
    return await requireWorkspaceAccess(db, user, reqWsId, { requireManage });
  }
  const personalId = personalWorkspaceIdForUser(user.id);
  const existingPersonal = await db.prepare('SELECT * FROM workspaces WHERE id = ? AND is_active = 1').get(personalId);
  if (existingPersonal) {
    return { workspace: existingPersonal, memberRole: 'OWNER' };
  }
  const isGrantedPersonal = await checkIsPersonalTeacher(db, user);
  if (autoCreatePersonal && isGrantedPersonal) {
    const ws = await ensurePersonalWorkspace(db, user);
    return { workspace: ws, memberRole: 'OWNER' };
  }
  const list = await listUserWorkspaces(db, user);
  if (list.length > 0) {
    const raw = await db.prepare('SELECT * FROM workspaces WHERE id = ?').get(list[0].id);
    const memberRole = list[0].member_role;
    if (requireManage && !['OWNER', 'ADMIN', 'TEACHER'].includes(memberRole)) {
      fail(403, 'WORKSPACE_MANAGE_DENIED', 'Bạn không có quyền tạo hoặc quản lý nội dung trong không gian làm việc này.');
    }
    return { workspace: raw, memberRole };
  }
  fail(403, 'PERSONAL_WORKSPACE_NOT_GRANTED', 'Tài khoản của bạn chưa được cấp quyền không gian giảng dạy cá nhân. Vui lòng liên hệ Quản trị viên.');
}

export function registerWorkspaceRoutes(route) {
  route('GET', '/workspaces', async ({ db, user }) => {
    const items = await listUserWorkspaces(db, user);
    const hasPersonal = items.some((w) => w.workspace_type === 'PERSONAL' && w.owner_user_id === user.id);
    const isPt = await checkIsPersonalTeacher(db, user);
    return {
      items,
      has_personal_workspace: hasPersonal,
      is_personal_teacher: isPt,
    };
  });

  route('POST', '/workspaces/personal/activate', async ({ db, user, body }) => {
    const targetUserId = body?.user_id ? String(body.user_id).trim() : user.id;
    const isSelf = targetUserId === user.id;
    const adminCaller = isAdmin(user);

    // Chặn người dùng tự cấp thêm quyền giảng dạy cá nhân cho chính mình
    if (isSelf) {
      const personalId = personalWorkspaceIdForUser(user.id);
      const existing = await db.prepare('SELECT * FROM workspaces WHERE id = ? AND is_active = 1').get(personalId);
      if (existing) {
        return [200, { workspace: workspaceDto(existing, 'OWNER'), already_existed: true }];
      }
      const isGranted = await checkIsPersonalTeacher(db, user);
      if (!isGranted && !adminCaller) {
        fail(403, 'SELF_ACTIVATION_FORBIDDEN', 'Bạn không thể tự cấp quyền giảng dạy cá nhân cho bản thân. Vui lòng liên hệ Quản trị viên.');
      }
      const customName = body?.name ? text(body, 'name', { max: 120, label: 'tên không gian làm việc' }) : null;
      const ws = await ensurePersonalWorkspace(db, user, { name: customName });
      return [200, { workspace: workspaceDto(ws, 'OWNER'), already_existed: false }];
    }

    // Chỉ Quản trị viên mới được cấp không gian cá nhân cho tài khoản khác
    if (!adminCaller) {
      fail(403, 'FORBIDDEN', 'Chỉ Quản trị viên mới được cấp quyền không gian cá nhân cho tài khoản khác.');
    }
    const targetRow = await db.prepare('SELECT id, full_name, email FROM users WHERE id = ?').get(targetUserId);
    if (!targetRow) fail(404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.');
    const customName = body?.name ? text(body, 'name', { max: 120, label: 'tên không gian làm việc' }) : null;
    const ws = await ensurePersonalWorkspace(db, targetRow, { name: customName });
    return [200, { workspace: workspaceDto(ws, 'OWNER'), already_existed: false }];
  });

  route('GET', '/workspaces/:id/context', async ({ db, user, params }) => {
    const { workspace, memberRole } = await requireWorkspaceAccess(db, user, params.id);
    return {
      workspace: workspaceDto(workspace, memberRole),
      permissions: {
        can_manage: ['OWNER', 'ADMIN', 'TEACHER'].includes(memberRole),
        is_owner: memberRole === 'OWNER',
        is_personal: workspace.workspace_type === 'PERSONAL',
      },
    };
  });

  route('PATCH', '/workspaces/:id', async ({ db, user, params, body }) => {
    const { workspace, memberRole } = await requireWorkspaceAccess(db, user, params.id, { requireManage: true });
    if (workspace.workspace_type === 'PERSONAL' && memberRole !== 'OWNER') {
      fail(403, 'FORBIDDEN', 'Chỉ chủ sở hữu mới sửa được không gian cá nhân.');
    }
    const name = body?.name !== undefined ? text(body, 'name', { required: true, max: 120, label: 'tên không gian làm việc' }) : workspace.name;
    const settings = body?.settings && typeof body.settings === 'object'
      ? { ...parseSettings(workspace.settings_json), ...body.settings }
      : parseSettings(workspace.settings_json);
    const now = nowIso();
    await db
      .prepare('UPDATE workspaces SET name = ?, settings_json = ?, updated_at = ? WHERE id = ?')
      .run(name, JSON.stringify(settings), now, workspace.id);
    const updated = await db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspace.id);
    return { workspace: workspaceDto(updated, memberRole) };
  });
}
