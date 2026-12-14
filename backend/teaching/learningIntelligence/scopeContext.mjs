/**
 * Learning Intelligence — Ngữ cảnh Deployment & Tenant (tách biệt với phòng ban / bộ môn).
 *
 * - `deployment_key`: định danh ổn định cho bản cài đặt LMS+ (ưu tiên `LMSPLUS_DEPLOYMENT_KEY`,
 *   fallback tự sinh một lần vào `app_meta.li_deployment_key`), tránh trùng khi kết nối AI Service.
 * - `tenant_key`: định danh không gian trung tâm phía backend (mặc định `'default'` cho single-center
 *   deployment trong Phase 1; không bao giờ tin giá trị từ frontend).
 */
import crypto from 'node:crypto';
import { fail } from '../http.mjs';
import { appCache } from '../../common/cache.mjs';

export function dbScopeLabel(db) {
  return String(db?.targetLabel || db?.dbPath || 'default');
}

export async function getOrInitDeploymentKey(db) {
  const ns = dbScopeLabel(db);
  const envKey = String(process.env.LMSPLUS_DEPLOYMENT_KEY || '').trim().slice(0, 64);
  if (envKey) {
    return envKey;
  }

  try {
    const cacheKey = appCache.makeKey(db, 'li_deployment_key', ns);
    const cached = appCache.get(cacheKey);
    if (cached) return cached;

    const existing = await db.prepare("SELECT value FROM app_meta WHERE key = 'li_deployment_key'").get();
    if (existing?.value) {
      const val = String(existing.value).trim().slice(0, 64);
      if (val) {
        appCache.set(cacheKey, val);
        return val;
      }
    }
    const generated = `dep_${crypto.randomBytes(6).toString('hex')}`;
    await db
      .prepare("INSERT INTO app_meta (key, value) VALUES ('li_deployment_key', ?) ON CONFLICT (key) DO NOTHING")
      .run(generated);
    const winner = await db.prepare("SELECT value FROM app_meta WHERE key = 'li_deployment_key'").get();
    const finalVal = String(winner?.value || generated).trim().slice(0, 64);
    appCache.set(cacheKey, finalVal);
    return finalVal;
  } catch {
    return 'default';
  }
}

export function resolveTenantKey(user) {
  const fromUser = String(user?.tenant_key || '').trim().slice(0, 64);
  if (fromUser) return fromUser;
  const fromEnv = String(process.env.LMSPLUS_TENANT_KEY || '').trim().slice(0, 64);
  return fromEnv || 'default';
}

export async function resolveLiScope(db, user) {
  const deploymentKey = await getOrInitDeploymentKey(db);
  const tenantKey = resolveTenantKey(user);
  return { deploymentKey, tenantKey };
}

export function assertNoClientScopeSpoofing(body, query, scope) {
  const reqTenant =
    (body && typeof body.tenant_key === 'string' && body.tenant_key.trim()) ||
    (query && typeof query.get === 'function' && query.get('tenant_key')?.trim()) ||
    '';
  if (reqTenant && reqTenant !== scope.tenantKey) {
    fail(403, 'TENANT_SCOPE_FORBIDDEN', 'Bạn không có quyền truy cập phạm vi dữ liệu trung tâm khác.');
  }
  const reqDeploy =
    (body && typeof body.deployment_key === 'string' && body.deployment_key.trim()) ||
    (query && typeof query.get === 'function' && query.get('deployment_key')?.trim()) ||
    '';
  if (reqDeploy && reqDeploy !== scope.deploymentKey) {
    fail(403, 'DEPLOYMENT_SCOPE_FORBIDDEN', 'Định danh môi trường triển khai không khớp với phạm vi hợp lệ.');
  }
}

export function resetDeploymentCacheForTests() {
  deploymentCache.clear();
}
