/**
 * Learning Intelligence — Model Version Registry & Commercial License Gate (Phase 2).
 */

import crypto from 'node:crypto';
import { fail, nowIso, oneOf, text, tx } from '../http.mjs';
import { safeJson } from '../scope.mjs';
import { appCache } from '../../common/cache.mjs';
import { getProvider, hasProvider } from './providerRegistry.mjs';
import { DEFAULT_BKT_PARAMS, validateBktParameters } from './providers/bktProvider.mjs';

const CODE_RE = /^[A-Z0-9][A-Z0-9._-]{1,63}$/;
const PROVIDER_CODES = ['EVIDENCE', 'BKT', 'DKT', 'EXTERNAL'];
const APPROVAL_STATUSES = ['DRAFT', 'RESEARCH', 'APPROVED', 'DEPRECATED', 'ARCHIVED'];
const LICENSE_SCOPES = ['INTERNAL_PROPRIETARY', 'RESEARCH_NON_COMMERCIAL', 'COMMERCIAL_APPROVED'];
const METRIC_TYPES = ['MASTERY_PROBABILITY', 'OBSERVED_SCORE', 'PREDICTED_CORRECTNESS', 'RUBRIC_LEVEL'];

function defaultMetricForProvider(providerCode) {
  switch (providerCode) {
    case 'BKT':
      return 'MASTERY_PROBABILITY';
    case 'EVIDENCE':
      return 'OBSERVED_SCORE';
    case 'DKT':
      return 'PREDICTED_CORRECTNESS';
    default:
      return 'MASTERY_PROBABILITY';
  }
}

export function parseModelVersionRow(r) {
  if (!r) return null;
  const params = safeJson(r.parameters_json, {});
  return {
    id: r.id,
    deployment_key: r.deployment_key,
    owner_tenant_key: r.owner_tenant_key,
    provider_code: r.provider_code,
    model_code: r.model_code,
    version_number: Number(r.version_number || 1),
    version_label: r.version_label,
    name: r.name,
    description: r.description || '',
    profile_id: r.profile_id,
    profile_code: r.profile_code || undefined,
    profile_name: r.profile_name || undefined,
    compatible_profile_version_ids: safeJson(r.compatible_profile_version_ids_json, []),
    taxonomy_id: r.taxonomy_id,
    taxonomy_code: r.taxonomy_code || undefined,
    supported_kc_stable_keys: safeJson(r.supported_kc_stable_keys_json, []),
    supported_evidence_types: safeJson(r.supported_evidence_types_json, ['BINARY']),
    output_metric_type: r.output_metric_type,
    parameters: params,
    is_calibrated: Number(r.is_calibrated || 0) === 1,
    approval_status: r.approval_status,
    license_scope: r.license_scope,
    allow_production: Number(r.allow_production || 0) === 1,
    is_default_for_profile: Number(r.is_default_for_profile || 0) === 1,
    artifact_uri: r.artifact_uri || null,
    evaluation_summary: safeJson(r.evaluation_summary_json, {}),
    created_by: r.created_by || null,
    approved_by: r.approved_by || null,
    approved_at: r.approved_at || null,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function assertCommercialLicenseGate(licenseScope, allowProduction) {
  if (licenseScope === 'RESEARCH_NON_COMMERCIAL' && allowProduction) {
    fail(
      422,
      'LICENSE_BLOCKS_PRODUCTION',
      'Mô hình sử dụng tập dữ liệu nghiên cứu phi thương mại không được phép kích hoạt cho môi trường đào tạo chính thức.'
    );
  }
}

async function resolveProfileAssessableKcKeys(db, profileId) {
  const row = await db
    .prepare(
      `SELECT pv.taxonomy_id, pv.included_kc_stable_keys_json
       FROM mastery_profiles p
       LEFT JOIN mastery_profile_versions pv ON pv.id = COALESCE(p.published_version_id, p.latest_version_id)
       WHERE p.id = ?`
    )
    .get(profileId);
  if (!row?.taxonomy_id) return [];
  const kcRows = await db
    .prepare("SELECT stable_key FROM knowledge_components WHERE taxonomy_id = ? AND is_assessable = 1 AND status = 'ACTIVE'")
    .all(row.taxonomy_id);
  const allAssessable = kcRows.map((k) => k.stable_key);
  const includedRaw = safeJson(row.included_kc_stable_keys_json, []);
  if (Array.isArray(includedRaw) && includedRaw.length > 0) {
    const validSet = new Set(allAssessable);
    return includedRaw.filter((sk) => validSet.has(sk));
  }
  return allAssessable;
}

function enrichModelCoverage(model, profileKeys = []) {
  const total = profileKeys.length;
  const sup = Array.isArray(model.supported_kc_stable_keys) ? model.supported_kc_stable_keys : [];
  let covered = total;
  if (sup.length > 0 && total > 0) {
    const supSet = new Set(sup);
    covered = profileKeys.filter((k) => supSet.has(k)).length;
  }
  const coveragePct = total > 0 ? Math.round((covered / total) * 1000) / 10 : 100;
  return {
    ...model,
    profile_kc_count: total,
    covered_profile_kc_count: covered,
    kc_coverage_pct: coveragePct,
    has_full_kc_coverage: total === 0 || covered >= total,
  };
}

async function assertModelEligibleForDefault(db, { providerCode, profileId, supportedKcs }) {
  const health = await getProvider(providerCode).checkHealth();
  if (!health?.healthy) {
    fail(
      422,
      'DEFAULT_PROVIDER_UNHEALTHY',
      'Không thể đặt làm mặc định khi dịch vụ thuật toán chưa kết nối hoặc chưa sẵn sàng.'
    );
  }
  const profileKeys = await resolveProfileAssessableKcKeys(db, profileId);
  if (Array.isArray(supportedKcs) && supportedKcs.length > 0 && profileKeys.length > 0) {
    const supSet = new Set(supportedKcs);
    const covered = profileKeys.filter((k) => supSet.has(k)).length;
    if (covered < profileKeys.length) {
      fail(
        422,
        'DEFAULT_INCOMPLETE_KC_COVERAGE',
        `Không thể đặt làm mặc định: mô hình mới bao phủ ${covered}/${profileKeys.length} đơn vị kiến thức của hồ sơ.`
      );
    }
  }
}

/**
 * Bảo đảm mọi Hồ sơ đánh giá sau khi phát hành đều có sẵn 2 mô hình baseline chuẩn
 * (`BKT_BASELINE` chưa hiệu chỉnh giả định + `EVIDENCE_BASELINE`) chạy trên Node.js.
 */
export async function ensureBaselineModelsForProfile(db, scope, profileId) {
  const prof = await db
    .prepare(
      `SELECT p.*, COALESCE(pv.taxonomy_id, '') AS ver_taxonomy_id
       FROM mastery_profiles p
       LEFT JOIN mastery_profile_versions pv ON pv.id = COALESCE(p.published_version_id, p.latest_version_id)
       WHERE p.id = ? AND p.deployment_key = ?`
    )
    .get(profileId, scope.deploymentKey);
  if (!prof || !prof.ver_taxonomy_id) return [];

  const existing = await db
    .prepare('SELECT id, provider_code, is_default_for_profile FROM mastery_model_versions WHERE profile_id = ? AND deployment_key = ?')
    .all(prof.id, scope.deploymentKey);
  const hasBkt = existing.some((m) => m.provider_code === 'BKT');
  const hasEvidence = existing.some((m) => m.provider_code === 'EVIDENCE');
  const hasAnyDefault = existing.some((m) => Number(m.is_default_for_profile) === 1);
  if (hasBkt && hasEvidence) return existing;

  const ts = nowIso();
  const safeProfSlug = String(prof.id).replace(/[^A-Za-z0-9_]/g, '').slice(0, 28);
  const bktParams = {
    ...DEFAULT_BKT_PARAMS,
    is_calibrated: false,
    parameter_origin: 'RECALIBRATED_MCQ4_DEFAULT',
    calibration_note:
      'Tham số BKT khởi tạo hiệu chỉnh cho trắc nghiệm 4 lựa chọn (P(G)=0.25, P(S)=0.15, P(T)=0.06, suy giảm 3%, trần tiên nghiệm 95%; chưa hiệu chỉnh thực nghiệm trên dữ liệu thật).',
  };

  if (!hasBkt) {
    const bktId = prof.id === 'mpr_toeic_lr' ? 'mmv_toeic_lr_bkt_v1' : `mmv_${safeProfSlug}_bkt_v1`;
    await db
      .prepare(
        `INSERT INTO mastery_model_versions (
           id, deployment_key, owner_tenant_key, provider_code, model_code, version_number, version_label,
           name, description, profile_id, compatible_profile_version_ids_json, taxonomy_id,
           supported_kc_stable_keys_json, supported_evidence_types_json, output_metric_type, parameters_json,
           is_calibrated, approval_status, license_scope, allow_production, is_default_for_profile,
           evaluation_summary_json, approved_at, created_at, updated_at
         ) VALUES (?, ?, ?, 'BKT', 'BKT_BASELINE', 1, '1.0',
           ?, 'Mô hình Bayesian Knowledge Tracing hiệu chỉnh cho trắc nghiệm 4 lựa chọn (chưa hiệu chỉnh thực nghiệm).',
           ?, '[]', ?, '[]', '["BINARY"]', 'MASTERY_PROBABILITY', ?,
           0, 'APPROVED', 'INTERNAL_PROPRIETARY', 1, ?, '{}', ?, ?, ?
         ) ON CONFLICT DO NOTHING`
      )
      .run(
        bktId,
        scope.deploymentKey,
        prof.owner_tenant_key || scope.tenantKey,
        `BKT Baseline — ${prof.name}`,
        prof.id,
        prof.ver_taxonomy_id,
        JSON.stringify(bktParams),
        hasAnyDefault ? 0 : 1,
        ts,
        ts,
        ts
      );
  }

  if (!hasEvidence) {
    const evId = prof.id === 'mpr_toeic_lr' ? 'mmv_toeic_lr_evidence_v1' : `mmv_${safeProfSlug}_ev_v1`;
    await db
      .prepare(
        `INSERT INTO mastery_model_versions (
           id, deployment_key, owner_tenant_key, provider_code, model_code, version_number, version_label,
           name, description, profile_id, compatible_profile_version_ids_json, taxonomy_id,
           supported_kc_stable_keys_json, supported_evidence_types_json, output_metric_type, parameters_json,
           is_calibrated, approval_status, license_scope, allow_production, is_default_for_profile,
           evaluation_summary_json, approved_at, created_at, updated_at
         ) VALUES (?, ?, ?, 'EVIDENCE', 'EVIDENCE_BASELINE', 1, '1.0',
           ?, 'Tổng hợp trực tiếp điểm quan sát từ các nguồn đánh giá hợp lệ.',
           ?, '[]', ?, '[]', '["BINARY","SCORE"]', 'OBSERVED_SCORE', '{}',
           1, 'APPROVED', 'INTERNAL_PROPRIETARY', 1, 0, '{}', ?, ?, ?
         ) ON CONFLICT DO NOTHING`
      )
      .run(
        evId,
        scope.deploymentKey,
        prof.owner_tenant_key || scope.tenantKey,
        `Evidence Scoring — ${prof.name}`,
        prof.id,
        prof.ver_taxonomy_id,
        ts,
        ts,
        ts
      );
  }

  return await db
    .prepare('SELECT id, provider_code, is_default_for_profile FROM mastery_model_versions WHERE profile_id = ? AND deployment_key = ?')
    .all(prof.id, scope.deploymentKey);
}

export async function listModelVersions(db, scope, { profileId = '', providerCode = '', approvalStatus = '', includeArchived = false } = {}) {
  let sql = `
    SELECT m.*, p.code AS profile_code, p.name AS profile_name, t.code AS taxonomy_code
    FROM mastery_model_versions m
    JOIN mastery_profiles p ON p.id = m.profile_id
    JOIN knowledge_taxonomies t ON t.id = m.taxonomy_id
    WHERE m.deployment_key = ?
      AND (m.owner_tenant_key = ? OR (p.profile_kind = 'SYSTEM' AND m.owner_tenant_key = p.owner_tenant_key))
  `;
  const params = [scope.deploymentKey, scope.tenantKey];
  if (profileId) {
    sql += ' AND m.profile_id = ?';
    params.push(profileId);
  }
  if (providerCode) {
    sql += ' AND m.provider_code = ?';
    params.push(String(providerCode).toUpperCase());
  }
  if (approvalStatus) {
    sql += ' AND m.approval_status = ?';
    params.push(String(approvalStatus).toUpperCase());
  }
  if (!includeArchived) {
    sql += " AND m.approval_status <> 'ARCHIVED'";
  }
  sql += ' ORDER BY p.name ASC, m.is_default_for_profile DESC, m.provider_code ASC, m.version_number DESC';
  const rows = await db.prepare(sql).all(...params);
  const kcCache = new Map();
  const out = [];
  for (const r of rows) {
    const parsed = parseModelVersionRow(r);
    if (!kcCache.has(parsed.profile_id)) {
      kcCache.set(parsed.profile_id, await resolveProfileAssessableKcKeys(db, parsed.profile_id));
    }
    out.push(enrichModelCoverage(parsed, kcCache.get(parsed.profile_id)));
  }
  return out;
}

export async function getModelVersionById(db, scope, modelId) {
  const row = await db
    .prepare(
      `SELECT m.*, p.code AS profile_code, p.name AS profile_name, t.code AS taxonomy_code
       FROM mastery_model_versions m
       JOIN mastery_profiles p ON p.id = m.profile_id
       JOIN knowledge_taxonomies t ON t.id = m.taxonomy_id
       WHERE m.id = ? AND m.deployment_key = ?
         AND (m.owner_tenant_key = ? OR (p.profile_kind = 'SYSTEM' AND m.owner_tenant_key = p.owner_tenant_key))`
    )
    .get(modelId, scope.deploymentKey, scope.tenantKey);
  if (!row) fail(404, 'MODEL_VERSION_NOT_FOUND', 'Không tìm thấy phiên bản mô hình dự đoán.');
  const parsed = parseModelVersionRow(row);
  const profileKeys = await resolveProfileAssessableKcKeys(db, parsed.profile_id);
  return enrichModelCoverage(parsed, profileKeys);
}

export async function createModelVersion(db, scope, user, body) {
  const providerCode = oneOf(body, 'provider_code', PROVIDER_CODES, { required: true, label: 'thuật toán' });
  if (!hasProvider(providerCode)) {
    fail(422, 'PROVIDER_NOT_SUPPORTED', 'Thuật toán này chưa được đăng ký trong hệ thống.');
  }
  const profileId = text(body, 'profile_id', { required: true, max: 64, label: 'hồ sơ đánh giá' });
  const prof = await db
    .prepare("SELECT * FROM mastery_profiles WHERE id = ? AND deployment_key = ? AND (owner_tenant_key = ? OR profile_kind = 'SYSTEM')")
    .get(profileId, scope.deploymentKey, scope.tenantKey);
  if (!prof) fail(404, 'PROFILE_NOT_FOUND', 'Không tìm thấy Hồ sơ đánh giá.');

  const modelCode = text(body, 'model_code', { required: true, max: 64, label: 'mã mô hình' }).toUpperCase();
  if (!CODE_RE.test(modelCode)) {
    fail(422, 'VALIDATION_ERROR', 'Mã mô hình chỉ gồm chữ in hoa, số, dấu chấm và gạch nối.');
  }
  const name = text(body, 'name', { required: true, max: 200, label: 'tên mô hình' });
  const description = text(body, 'description', { max: 1000 }) || '';

  const refVer = await db
    .prepare('SELECT id, taxonomy_id FROM mastery_profile_versions WHERE id = ?')
    .get(prof.published_version_id || prof.latest_version_id);
  const taxonomyId = body?.taxonomy_id ? String(body.taxonomy_id).trim() : refVer?.taxonomy_id;
  if (!taxonomyId) fail(422, 'TAXONOMY_REQUIRED', 'Thiếu danh mục kiến thức cho mô hình.');

  const maxRow = await db
    .prepare(
      `SELECT COALESCE(MAX(version_number), 0) AS m
       FROM mastery_model_versions
       WHERE deployment_key = ? AND owner_tenant_key = ? AND profile_id = ? AND provider_code = ? AND model_code = ?`
    )
    .get(scope.deploymentKey, scope.tenantKey, prof.id, providerCode, modelCode);
  const nextVerNum = Number(maxRow?.m || 0) + 1;
  const versionLabel = text(body, 'version_label', { max: 32 }) || `${nextVerNum}.0`;

  const approvalStatus = oneOf(body, 'approval_status', APPROVAL_STATUSES, { fallback: 'DRAFT', label: 'trạng thái phê duyệt' });
  const licenseScope = oneOf(body, 'license_scope', LICENSE_SCOPES, { fallback: 'INTERNAL_PROPRIETARY', label: 'phạm vi bản quyền' });
  const allowProduction = Boolean(body?.allow_production);
  assertCommercialLicenseGate(licenseScope, allowProduction);

  if (allowProduction && approvalStatus !== 'APPROVED') {
    fail(422, 'APPROVAL_REQUIRED_FOR_PRODUCTION', 'Chỉ mô hình ở trạng thái Đã phê duyệt mới được bật cho đào tạo chính thức.');
  }

  const outputMetric = oneOf(body, 'output_metric_type', METRIC_TYPES, {
    fallback: defaultMetricForProvider(providerCode),
    label: 'loại chỉ số đầu ra',
  });

  let cleanParams = body?.parameters && typeof body.parameters === 'object' ? body.parameters : {};
  let isCalibrated = body?.is_calibrated ? 1 : 0;
  if (providerCode === 'BKT') {
    cleanParams = validateBktParameters({ ...cleanParams, is_calibrated: Boolean(body?.is_calibrated ?? cleanParams?.is_calibrated) });
    isCalibrated = cleanParams.is_calibrated ? 1 : 0;
  }

  const compatVers = Array.isArray(body?.compatible_profile_version_ids) ? body.compatible_profile_version_ids.map(String) : [];
  const supportedKcs = Array.isArray(body?.supported_kc_stable_keys) ? body.supported_kc_stable_keys.map(String) : [];
  const supportedEv =
    Array.isArray(body?.supported_evidence_types) && body.supported_evidence_types.length > 0
      ? body.supported_evidence_types.map((x) => String(x).toUpperCase())
      : providerCode === 'EVIDENCE'
        ? ['BINARY', 'SCORE']
        : ['BINARY'];
  const artifactUri = body?.artifact_uri ? text(body, 'artifact_uri', { max: 500 }) : null;
  const evalSummary = body?.evaluation_summary && typeof body.evaluation_summary === 'object' ? body.evaluation_summary : {};
  const isDefault = Boolean(body?.is_default_for_profile) && allowProduction && approvalStatus === 'APPROVED';
  if (isDefault) {
    await assertModelEligibleForDefault(db, { providerCode, profileId: prof.id, supportedKcs });
  }

  const id = `mmv_${crypto.randomBytes(5).toString('hex')}`;
  const now = nowIso();
  await tx(db, async () => {
    if (isDefault) {
      await db
        .prepare('UPDATE mastery_model_versions SET is_default_for_profile = 0, updated_at = ? WHERE profile_id = ? AND deployment_key = ? AND owner_tenant_key = ?')
        .run(now, prof.id, scope.deploymentKey, scope.tenantKey);
      if (prof.owner_tenant_key === scope.tenantKey) {
        const verIds = [prof.published_version_id, prof.latest_version_id].filter(Boolean);
        if (verIds.length > 0) {
          await db
            .prepare(
              `UPDATE mastery_profile_versions SET default_provider_code = ?, updated_at = ?
               WHERE profile_id = ? AND id IN (${verIds.map(() => '?').join(',')})`
            )
            .run(providerCode, now, prof.id, ...verIds);
        }
      }
    }
    await db
      .prepare(
        `INSERT INTO mastery_model_versions (
           id, deployment_key, owner_tenant_key, provider_code, model_code, version_number, version_label,
           name, description, profile_id, compatible_profile_version_ids_json, taxonomy_id,
           supported_kc_stable_keys_json, supported_evidence_types_json, output_metric_type, parameters_json,
           is_calibrated, approval_status, license_scope, allow_production, is_default_for_profile,
           artifact_uri, evaluation_summary_json, created_by, approved_by, approved_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        scope.deploymentKey,
        scope.tenantKey,
        providerCode,
        modelCode,
        nextVerNum,
        versionLabel,
        name,
        description,
        prof.id,
        JSON.stringify(compatVers),
        taxonomyId,
        JSON.stringify(supportedKcs),
        JSON.stringify(supportedEv),
        outputMetric,
        JSON.stringify(cleanParams),
        isCalibrated,
        approvalStatus,
        licenseScope,
        allowProduction ? 1 : 0,
        isDefault ? 1 : 0,
        artifactUri,
        JSON.stringify(evalSummary),
        user?.id || null,
        approvalStatus === 'APPROVED' ? user?.id || null : null,
        approvalStatus === 'APPROVED' ? now : null,
        now,
        now
      );
  });

  appCache.invalidatePrefix(db, 'li_cfg');
  return await getModelVersionById(db, scope, id);
}

export async function updateModelVersion(db, scope, user, modelId, body) {
  const cur = await getModelVersionById(db, scope, modelId);
  if (cur.owner_tenant_key !== scope.tenantKey) {
    fail(403, 'TENANT_SCOPE_FORBIDDEN', 'Bạn không có quyền chỉnh sửa mô hình thuộc phạm vi đơn vị khác.');
  }
  const name = 'name' in (body || {}) ? text(body, 'name', { required: true, max: 200 }) : cur.name;
  const description = 'description' in (body || {}) ? text(body, 'description', { max: 1000 }) || '' : cur.description;
  const approvalStatus =
    'approval_status' in (body || {})
      ? oneOf(body, 'approval_status', APPROVAL_STATUSES, { fallback: cur.approval_status })
      : cur.approval_status;
  const licenseScope =
    'license_scope' in (body || {})
      ? oneOf(body, 'license_scope', LICENSE_SCOPES, { fallback: cur.license_scope })
      : cur.license_scope;
  const allowProduction = 'allow_production' in (body || {}) ? Boolean(body.allow_production) : cur.allow_production;
  assertCommercialLicenseGate(licenseScope, allowProduction);

  if (allowProduction && approvalStatus !== 'APPROVED') {
    fail(422, 'APPROVAL_REQUIRED_FOR_PRODUCTION', 'Chỉ mô hình ở trạng thái Đã phê duyệt mới được bật cho đào tạo chính thức.');
  }

  let nextParams = 'parameters' in (body || {}) && body.parameters && typeof body.parameters === 'object' ? body.parameters : cur.parameters;
  let isCalibrated = 'is_calibrated' in (body || {}) ? (body.is_calibrated ? 1 : 0) : (cur.is_calibrated ? 1 : 0);
  if (cur.provider_code === 'BKT') {
    nextParams = validateBktParameters({ ...nextParams, is_calibrated: isCalibrated === 1 });
    isCalibrated = nextParams.is_calibrated ? 1 : 0;
  }

  const isDefault = 'is_default_for_profile' in (body || {}) ? Boolean(body.is_default_for_profile) : cur.is_default_for_profile;
  if (isDefault && (!allowProduction || approvalStatus !== 'APPROVED')) {
    fail(422, 'DEFAULT_REQUIRES_APPROVED_PROD', 'Mô hình mặc định phải được phê duyệt và cho phép chạy chính thức.');
  }
  const compatVers = Array.isArray(body?.compatible_profile_version_ids)
    ? body.compatible_profile_version_ids.map(String)
    : cur.compatible_profile_version_ids;
  const supportedKcs = Array.isArray(body?.supported_kc_stable_keys)
    ? body.supported_kc_stable_keys.map(String)
    : cur.supported_kc_stable_keys;
  if ('is_default_for_profile' in (body || {}) && Boolean(body.is_default_for_profile)) {
    await assertModelEligibleForDefault(db, { providerCode: cur.provider_code, profileId: cur.profile_id, supportedKcs });
  }
  const artifactUri = 'artifact_uri' in (body || {}) ? (body.artifact_uri ? text(body, 'artifact_uri', { max: 500 }) : null) : cur.artifact_uri;
  const evalSummary = 'evaluation_summary' in (body || {}) && body.evaluation_summary && typeof body.evaluation_summary === 'object'
    ? body.evaluation_summary
    : cur.evaluation_summary;

  const now = nowIso();
  const affectsPredictions =
    'parameters' in (body || {}) ||
    'is_calibrated' in (body || {}) ||
    'supported_kc_stable_keys' in (body || {}) ||
    'artifact_uri' in (body || {});

  await tx(db, async () => {
    if (isDefault) {
      await db
        .prepare('UPDATE mastery_model_versions SET is_default_for_profile = 0, updated_at = ? WHERE profile_id = ? AND deployment_key = ? AND owner_tenant_key = ? AND id <> ?')
        .run(now, cur.profile_id, scope.deploymentKey, scope.tenantKey, cur.id);
      const profRow = await db
        .prepare('SELECT owner_tenant_key, published_version_id, latest_version_id FROM mastery_profiles WHERE id = ? AND deployment_key = ?')
        .get(cur.profile_id, scope.deploymentKey);
      if (profRow && profRow.owner_tenant_key === scope.tenantKey) {
        const verIds = [profRow.published_version_id, profRow.latest_version_id].filter(Boolean);
        if (verIds.length > 0) {
          await db
            .prepare(
              `UPDATE mastery_profile_versions SET default_provider_code = ?, updated_at = ?
               WHERE profile_id = ? AND id IN (${verIds.map(() => '?').join(',')})`
            )
            .run(cur.provider_code, now, cur.profile_id, ...verIds);
        }
      }
    }
    await db
      .prepare(
        `UPDATE mastery_model_versions
         SET name = ?, description = ?, approval_status = ?, license_scope = ?,
             allow_production = ?, is_default_for_profile = ?, is_calibrated = ?,
             parameters_json = ?, compatible_profile_version_ids_json = ?,
             supported_kc_stable_keys_json = ?, artifact_uri = ?, evaluation_summary_json = ?,
             approved_by = COALESCE(approved_by, ?),
             approved_at = COALESCE(approved_at, ?),
             updated_at = ?
         WHERE id = ?`
      )
      .run(
        name,
        description,
        approvalStatus,
        licenseScope,
        allowProduction ? 1 : 0,
        isDefault ? 1 : 0,
        isCalibrated,
        JSON.stringify(nextParams),
        JSON.stringify(compatVers),
        JSON.stringify(supportedKcs),
        artifactUri,
        JSON.stringify(evalSummary),
        approvalStatus === 'APPROVED' ? user?.id || null : null,
        approvalStatus === 'APPROVED' ? now : null,
        now,
        cur.id
      );
    if (affectsPredictions) {
      await db
        .prepare(
          `UPDATE student_model_states
           SET needs_replay = 1, updated_at = ?
           WHERE deployment_key = ? AND tenant_key = ? AND profile_id = ? AND model_version_id = ?`
        )
        .run(now, scope.deploymentKey, scope.tenantKey, cur.profile_id, cur.id);
    }
  });

  appCache.invalidatePrefix(db, 'li_cfg');
  return await getModelVersionById(db, scope, cur.id);
}
