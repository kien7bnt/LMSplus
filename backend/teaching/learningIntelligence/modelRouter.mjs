/**
 * Learning Intelligence — Model Router & Compatibility Validator (§15.2).
 *
 * Nguyên tắc định tuyến bắt buộc:
 *  - Kiểm tra đồng thời quyền bản quyền (`RESEARCH_NON_COMMERCIAL` bị chặn ở Production),
 *    trạng thái phê duyệt (`APPROVED` + `allow_production = 1`), tính tương thích Profile/Taxonomy/KC,
 *    và trạng thái sẵn sàng của Provider (`checkHealth()`).
 *  - Nếu Provider ưu tiên (ví dụ DKT chưa khả dụng hoặc chưa đạt điều kiện) bị loại -> tự động fallback
 *    về BKT hoặc EVIDENCE, ghi nhận đầy đủ `fallback_used`, `fallback_reason` và `routing_trace`.
 */

import { fail } from '../http.mjs';
import { ensureBaselineModelsForProfile, parseModelVersionRow } from './modelRegistryService.mjs';
import { getProvider, hasProvider } from './providerRegistry.mjs';

export function validateModelCompatibility({ profileVersion, taxonomy, modelVersion, provider }) {
  return provider.validateCompatibility({ profileVersion, taxonomy, modelVersion });
}

export async function routeModelForConfig(
  db,
  scope,
  effectiveConfig,
  { preferredProviderCode = null, targetModelVersionId = null, requireProductionApproved = true } = {}
) {
  if (!effectiveConfig?.profile?.id || !effectiveConfig?.profile_version) {
    return null;
  }
  const profileId = effectiveConfig.profile.id;
  const profileVersion = effectiveConfig.profile_version;
  const taxonomy = effectiveConfig.taxonomy || null;

  await ensureBaselineModelsForProfile(db, scope, profileId);

  const rawRows = await db
    .prepare(
      `SELECT m.*, p.code AS profile_code, p.name AS profile_name, t.code AS taxonomy_code
       FROM mastery_model_versions m
       JOIN mastery_profiles p ON p.id = m.profile_id
       JOIN knowledge_taxonomies t ON t.id = m.taxonomy_id
       WHERE m.profile_id = ? AND m.deployment_key = ?
         AND (m.owner_tenant_key = ? OR (p.profile_kind = 'SYSTEM' AND m.owner_tenant_key = p.owner_tenant_key))
         AND m.approval_status <> 'ARCHIVED' AND m.approval_status <> 'DEPRECATED'
       ORDER BY CASE WHEN m.owner_tenant_key = ? THEN 0 ELSE 1 END, m.is_default_for_profile DESC, m.version_number DESC, m.updated_at DESC`
    )
    .all(profileId, scope.deploymentKey, scope.tenantKey, scope.tenantKey);
  const allModels = rawRows.map(parseModelVersionRow);

  const routingTrace = [];
  const evaluatedIds = new Set();
  const evaluateCandidate = async (mv) => {
    evaluatedIds.add(mv.id);
    if (!hasProvider(mv.provider_code)) {
      routingTrace.push({ model_id: mv.id, provider_code: mv.provider_code, accepted: false, reason: 'PROVIDER_UNREGISTERED' });
      return null;
    }
    if (requireProductionApproved) {
      if (mv.license_scope === 'RESEARCH_NON_COMMERCIAL') {
        routingTrace.push({
          model_id: mv.id,
          provider_code: mv.provider_code,
          accepted: false,
          reason: 'RESEARCH_NON_COMMERCIAL_BLOCKED_IN_PRODUCTION',
        });
        return null;
      }
      if (mv.approval_status !== 'APPROVED' || !mv.allow_production) {
        routingTrace.push({
          model_id: mv.id,
          provider_code: mv.provider_code,
          accepted: false,
          reason: `NOT_APPROVED_FOR_PRODUCTION (${mv.approval_status})`,
        });
        return null;
      }
    }
    const provider = getProvider(mv.provider_code);
    const compat = validateModelCompatibility({ profileVersion, taxonomy, modelVersion: mv, provider });
    if (!compat.compatible) {
      routingTrace.push({
        model_id: mv.id,
        provider_code: mv.provider_code,
        accepted: false,
        reason: `INCOMPATIBLE: ${compat.reasons.join('; ')}`,
      });
      return null;
    }
    const health = await provider.checkHealth();
    if (!health.healthy) {
      routingTrace.push({
        model_id: mv.id,
        provider_code: mv.provider_code,
        accepted: false,
        reason: health.reason || 'PROVIDER_UNHEALTHY',
      });
      return null;
    }
    routingTrace.push({ model_id: mv.id, provider_code: mv.provider_code, accepted: true, reason: 'SELECTED' });
    return { provider, provider_code: mv.provider_code, model_version: mv, compatibility: compat, health };
  };

  if (targetModelVersionId) {
    const specific = allModels.find((m) => m.id === targetModelVersionId);
    if (!specific) {
      fail(404, 'MODEL_VERSION_NOT_FOUND', 'Không tìm thấy phiên bản mô hình được chỉ định.');
    }
    const res = await evaluateCandidate(specific);
    if (res) {
      return {
        selected: res,
        fallback_used: false,
        fallback_reason: null,
        requested_provider_code: specific.provider_code,
        routing_trace: routingTrace,
      };
    }
  }

  let desiredPrimary = preferredProviderCode
    ? String(preferredProviderCode).toUpperCase()
    : String(profileVersion.default_provider_code || 'BKT').toUpperCase();

  if (!preferredProviderCode) {
    const explicitDefault = allModels.find((m) => m.is_default_for_profile);
    if (explicitDefault) {
      const matchedDefault = await evaluateCandidate(explicitDefault);
      if (matchedDefault) {
        return {
          selected: matchedDefault,
          fallback_used: false,
          fallback_reason: null,
          requested_provider_code: explicitDefault.provider_code,
          routing_trace: routingTrace,
        };
      }
      desiredPrimary = explicitDefault.provider_code;
    }
  }

  const priorityChain = [...new Set([desiredPrimary, String(profileVersion.default_provider_code || 'BKT').toUpperCase(), 'BKT', 'EVIDENCE'])];

  for (const pCode of priorityChain) {
    const candidates = allModels.filter((m) => m.provider_code === pCode && !evaluatedIds.has(m.id));
    if (candidates.length === 0 && pCode === desiredPrimary && !routingTrace.some((t) => t.provider_code === pCode)) {
      routingTrace.push({ model_id: null, provider_code: pCode, accepted: false, reason: 'NO_MODEL_REGISTERED_FOR_PROVIDER' });
      continue;
    }
    for (const mv of candidates) {
      const matched = await evaluateCandidate(mv);
      if (matched) {
        const fallbackUsed = matched.provider_code !== desiredPrimary;
        const primaryRejects = routingTrace
          .filter((t) => !t.accepted && t.provider_code === desiredPrimary)
          .map((t) => t.reason);
        return {
          selected: matched,
          fallback_used: fallbackUsed,
          fallback_reason: fallbackUsed ? (primaryRejects.join(' | ') || `FALLBACK_TO_${matched.provider_code}`) : null,
          requested_provider_code: desiredPrimary,
          routing_trace: routingTrace,
        };
      }
    }
  }

  return null;
}

/**
 * Trả về các mô hình baseline hoạt động song song cần được giữ đồng bộ trạng thái
 * (ví dụ cả `BKT` mặc định lẫn `EVIDENCE` quan sát trực tiếp) cho một Hồ sơ.
 */
export async function resolveAllActiveBaselineModels(db, scope, effectiveConfig) {
  const selectedList = [];
  const seenModelIds = new Set();
  const primary = await routeModelForConfig(db, scope, effectiveConfig);
  if (primary?.selected?.model_version?.id) {
    selectedList.push(primary.selected);
    seenModelIds.add(primary.selected.model_version.id);
  }
  for (const pCode of ['BKT', 'EVIDENCE', 'DKT']) {
    if (primary?.selected?.provider_code === pCode) continue;
    const alt = await routeModelForConfig(db, scope, effectiveConfig, { preferredProviderCode: pCode });
    if (alt?.selected?.model_version?.id && !seenModelIds.has(alt.selected.model_version.id)) {
      selectedList.push(alt.selected);
      seenModelIds.add(alt.selected.model_version.id);
    }
  }
  return { primary, models: selectedList };
}
