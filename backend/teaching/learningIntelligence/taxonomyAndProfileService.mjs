/**
 * Learning Intelligence — Quản lý Danh mục Kiến thức (Knowledge Taxonomy),
 * Knowledge Component (cây nhiều cấp + stable_key), Quan hệ Kiến thức,
 * Hồ sơ đánh giá thành thạo (Mastery Profile + Versioning) và Quyền phân phối (Entitlements).
 */

import crypto from 'node:crypto';
import { fail, mapAsync, nowIso, oneOf, text, tx } from '../http.mjs';
import { safeJson } from '../scope.mjs';
import { appCache } from '../../common/cache.mjs';
import { ensureBaselineModelsForProfile } from './modelRegistryService.mjs';
import { resolveLiScope } from './scopeContext.mjs';
import {
  TOEIC_LR_AGGREGATION_POLICY,
  TOEIC_LR_DISPLAY_CONFIG,
  TOEIC_LR_EVIDENCE_POLICY,
  TOEIC_LR_MASTERY_POLICY,
  TOEIC_LR_RECOMMENDATION_POLICY,
} from './seedSystemCatalog.mjs';

const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{1,63}$/;

export function parseTaxonomyRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    deployment_key: row.deployment_key,
    tenant_key: row.tenant_key,
    code: row.code,
    version_number: Number(row.version_number || 1),
    version_label: row.version_label,
    domain_code: row.domain_code,
    name: row.name,
    description: row.description || '',
    taxonomy_kind: row.taxonomy_kind,
    status: row.status,
    previous_taxonomy_id: row.previous_taxonomy_id || null,
    metadata: safeJson(row.metadata_json, {}),
    created_by: row.created_by || null,
    published_at: row.published_at || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function parseKcRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    taxonomy_id: row.taxonomy_id,
    stable_key: row.stable_key,
    code: row.code,
    name: row.name,
    display_name: row.display_name,
    description: row.description || '',
    parent_id: row.parent_id || null,
    kc_kind: row.kc_kind,
    kc_type: row.kc_kind,
    level_depth: Number(row.level_depth || 1),
    sort_order: Number(row.sort_order || 10),
    is_assessable: Number(row.is_assessable) === 1,
    status: row.status,
    metadata: safeJson(row.metadata_json, {}),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function parseProfileVersionRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    profile_id: row.profile_id,
    version_number: Number(row.version_number || 1),
    version_label: row.version_label,
    status: row.status,
    taxonomy_id: row.taxonomy_id,
    taxonomy_version_label: row.taxonomy_version_label,
    included_kc_stable_keys: safeJson(row.included_kc_stable_keys_json, []),
    dimensions_schema: safeJson(row.dimensions_schema_json, []),
    evidence_policy: safeJson(row.evidence_policy_json, {}),
    mastery_policy: safeJson(row.mastery_policy_json, {}),
    aggregation_policy: safeJson(row.aggregation_policy_json, {}),
    recommendation_policy: safeJson(row.recommendation_policy_json, {}),
    display_config: safeJson(row.display_config_json, {}),
    compatible_providers: safeJson(row.compatible_providers_json, ['EVIDENCE', 'BKT']),
    default_provider_code: row.default_provider_code || 'BKT',
    changelog_note: row.changelog_note || '',
    published_by: row.published_by || null,
    published_at: row.published_at || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function listTaxonomies(db, scope, { domainCode = '', includeArchived = false } = {}) {
  let sql = `SELECT * FROM knowledge_taxonomies WHERE deployment_key = ? AND (tenant_key = ? OR taxonomy_kind = 'SYSTEM')`;
  const params = [scope.deploymentKey, scope.tenantKey];
  if (domainCode) {
    sql += ' AND UPPER(domain_code) = ?';
    params.push(domainCode.toUpperCase());
  }
  if (!includeArchived) {
    sql += " AND status <> 'ARCHIVED'";
  }
  sql += ' ORDER BY taxonomy_kind ASC, domain_code ASC, version_number DESC, code ASC';
  const rows = await db.prepare(sql).all(...params);
  const kcCounts = await db
    .prepare(
      `SELECT taxonomy_id, COUNT(*) AS total_kcs,
              SUM(CASE WHEN is_assessable = 1 AND status = 'ACTIVE' THEN 1 ELSE 0 END) AS assessable_kcs
       FROM knowledge_components GROUP BY taxonomy_id`
    )
    .all();
  const countMap = new Map(kcCounts.map((c) => [c.taxonomy_id, c]));
  return rows.map((r) => {
    const cnt = countMap.get(r.id);
    return {
      ...parseTaxonomyRow(r),
      total_kcs: Number(cnt?.total_kcs || 0),
      components_count: Number(cnt?.total_kcs || 0),
      assessable_kcs: Number(cnt?.assessable_kcs || 0),
    };
  });
}

export async function getTaxonomyDetail(db, scope, taxonomyId) {
  const row = await db
    .prepare(`SELECT * FROM knowledge_taxonomies WHERE id = ? AND deployment_key = ? AND (tenant_key = ? OR taxonomy_kind = 'SYSTEM')`)
    .get(taxonomyId, scope.deploymentKey, scope.tenantKey);
  if (!row) fail(404, 'TAXONOMY_NOT_FOUND', 'Không tìm thấy danh mục kiến thức.');

  const kcRows = await db
    .prepare('SELECT * FROM knowledge_components WHERE taxonomy_id = ? ORDER BY level_depth ASC, sort_order ASC, code ASC')
    .all(row.id);
  const relRows = await db.prepare('SELECT * FROM knowledge_relations WHERE taxonomy_id = ? ORDER BY created_at ASC').all(row.id);
  return {
    ...parseTaxonomyRow(row),
    components: kcRows.map(parseKcRow),
    relations: relRows.map((r) => ({
      id: r.id,
      taxonomy_id: r.taxonomy_id,
      from_kc_id: r.from_kc_id,
      relation_type: r.relation_type,
      to_kc_id: r.to_kc_id || null,
      target_outcome_id: r.target_outcome_id || null,
      weight: Number(r.weight || 1),
      metadata: safeJson(r.metadata_json, {}),
    })),
  };
}

export async function createTaxonomy(db, scope, user, body) {
  const code = text(body, 'code', { required: true, max: 64, label: 'mã danh mục' }).toUpperCase();
  if (!CODE_RE.test(code)) fail(422, 'VALIDATION_ERROR', 'Mã danh mục chỉ gồm chữ, số, dấu chấm và gạch nối.');
  const domainCode = text(body, 'domain_code', { required: true, max: 40, label: 'lĩnh vực đào tạo' }).toUpperCase();
  const name = text(body, 'name', { required: true, max: 200, label: 'tên danh mục kiến thức' });
  const description = text(body, 'description', { max: 1000, label: 'mô tả' }) || '';
  const versionLabel = text(body, 'version_label', { max: 32, label: 'nhãn phiên bản' }) || '1.0';
  const kind = oneOf(body, 'taxonomy_kind', ['SYSTEM', 'CUSTOM'], { fallback: 'CUSTOM', label: 'loại danh mục' });

  const id = `ktx_${crypto.randomBytes(5).toString('hex')}`;
  const now = nowIso();
  await tx(db, async () => {
    await db
      .prepare(
        `INSERT INTO knowledge_taxonomies (
           id, deployment_key, tenant_key, code, version_number, version_label, domain_code,
           name, description, taxonomy_kind, status, metadata_json, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?, ?)`
      )
      .run(
        id,
        scope.deploymentKey,
        scope.tenantKey,
        code,
        versionLabel,
        domainCode,
        name,
        description,
        kind,
        JSON.stringify(body?.metadata && typeof body.metadata === 'object' ? body.metadata : {}),
        user.id,
        now,
        now
      );

    if (Array.isArray(body?.components) && body.components.length > 0) {
      await upsertComponentsBatch(db, id, body.components, now);
    }
  });
  return await getTaxonomyDetail(db, scope, id);
}

async function upsertComponentsBatch(db, taxonomyId, components, now) {
  const codeToId = new Map();
  const existingRows = await db.prepare('SELECT id, code, stable_key, level_depth FROM knowledge_components WHERE taxonomy_id = ?').all(taxonomyId);
  for (const r of existingRows) codeToId.set(r.code, r);

  for (let i = 0; i < components.length; i += 1) {
    const raw = components[i];
    if (!raw || typeof raw !== 'object') continue;
    const code = text(raw, 'code', { required: true, max: 64, label: `mã kiến thức #${i + 1}` }).toUpperCase();
    const stableKey = (text(raw, 'stable_key', { max: 120, label: 'khóa ổn định' }) || code).toUpperCase();
    const name = text(raw, 'name', { required: true, max: 200, label: `tên kiến thức #${i + 1}` });
    const displayName = text(raw, 'display_name', { max: 200, label: 'tên hiển thị' }) || name;
    const description = text(raw, 'description', { max: 1000, label: 'mô tả' }) || '';
    const rawKind = oneOf({ k: raw.kc_kind ?? raw.kc_type ?? 'SKILL' }, 'k', ['GROUP', 'THEORY', 'SKILL', 'PRACTICAL', 'APPLICATION', 'COMPETENCY'], { fallback: 'SKILL', label: 'loại kiến thức' });
    const kcKind = rawKind === 'COMPETENCY' ? 'APPLICATION' : rawKind;
    const sortOrder = Number.isFinite(Number(raw.sort_order)) ? Number(raw.sort_order) : (i + 1) * 10;
    const isAssessable = raw.is_assessable === false || kcKind === 'GROUP' ? 0 : 1;

    let parentId = raw.parent_id ? String(raw.parent_id).trim() : null;
    if (!parentId && raw.parent_code) {
      parentId = codeToId.get(String(raw.parent_code).trim().toUpperCase())?.id || null;
    }
    const parentDepth = parentId
      ? Number((await db.prepare('SELECT level_depth FROM knowledge_components WHERE id = ? AND taxonomy_id = ?').get(parentId, taxonomyId))?.level_depth || 1)
      : 0;
    const levelDepth = parentId ? parentDepth + 1 : 1;

    const kcId = `kc_${crypto.randomBytes(5).toString('hex')}`;
    await db
      .prepare(
        `INSERT INTO knowledge_components (
           id, taxonomy_id, stable_key, code, name, display_name, description, parent_id,
           kc_kind, level_depth, sort_order, is_assessable, status, metadata_json, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`
      )
      .run(
        kcId,
        taxonomyId,
        stableKey,
        code,
        name,
        displayName,
        description,
        parentId,
        kcKind,
        levelDepth,
        sortOrder,
        isAssessable,
        JSON.stringify(raw.metadata && typeof raw.metadata === 'object' ? raw.metadata : {}),
        now,
        now
      );
    codeToId.set(code, { id: kcId, code, stable_key: stableKey, level_depth: levelDepth });
  }
}

export async function cloneTaxonomyVersion(db, scope, user, taxonomyId, body = {}) {
  const src = await getTaxonomyDetail(db, scope, taxonomyId);
  const siblings = await db
    .prepare('SELECT MAX(version_number) AS max_v FROM knowledge_taxonomies WHERE deployment_key = ? AND tenant_key = ? AND code = ?')
    .get(scope.deploymentKey, scope.tenantKey, src.code);
  const nextVer = Number(siblings?.max_v || src.version_number || 1) + 1;
  const versionLabel = text(body, 'version_label', { max: 32, label: 'nhãn phiên bản' }) || `${nextVer}.0`;
  const newId = `ktx_${crypto.randomBytes(5).toString('hex')}`;
  const now = nowIso();

  await tx(db, async () => {
    await db
      .prepare(
        `INSERT INTO knowledge_taxonomies (
           id, deployment_key, tenant_key, code, version_number, version_label, domain_code,
           name, description, taxonomy_kind, status, previous_taxonomy_id, metadata_json, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?, ?, ?)`
      )
      .run(
        newId,
        scope.deploymentKey,
        scope.tenantKey,
        src.code,
        nextVer,
        versionLabel,
        src.domain_code,
        src.name,
        src.description,
        src.taxonomy_kind === 'SYSTEM' && scope.tenantKey !== 'default' ? 'CUSTOM' : src.taxonomy_kind,
        src.id,
        JSON.stringify(src.metadata || {}),
        user.id,
        now,
        now
      );

    const idMap = new Map();
    const sorted = [...src.components].sort((a, b) => a.level_depth - b.level_depth || a.sort_order - b.sort_order);
    for (const c of sorted) {
      const nextKcId = `kc_${crypto.randomBytes(5).toString('hex')}`;
      idMap.set(c.id, nextKcId);
      await db
        .prepare(
          `INSERT INTO knowledge_components (
             id, taxonomy_id, stable_key, code, name, display_name, description, parent_id,
             kc_kind, level_depth, sort_order, is_assessable, status, metadata_json, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          nextKcId,
          newId,
          c.stable_key,
          c.code,
          c.name,
          c.display_name,
          c.description,
          c.parent_id ? idMap.get(c.parent_id) || null : null,
          c.kc_kind,
          c.level_depth,
          c.sort_order,
          c.is_assessable ? 1 : 0,
          c.status,
          JSON.stringify(c.metadata || {}),
          now,
          now
        );
    }

    for (const r of src.relations) {
      const fromMapped = idMap.get(r.from_kc_id);
      const toMapped = r.to_kc_id ? idMap.get(r.to_kc_id) : null;
      if (!fromMapped || (r.to_kc_id && !toMapped)) continue;
      await db
        .prepare(
          `INSERT INTO knowledge_relations (id, taxonomy_id, from_kc_id, relation_type, to_kc_id, target_outcome_id, weight, metadata_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(`krel_${crypto.randomBytes(5).toString('hex')}`, newId, fromMapped, r.relation_type, toMapped, r.target_outcome_id, r.weight, JSON.stringify(r.metadata || {}), now);
    }
  });

  return await getTaxonomyDetail(db, scope, newId);
}

export async function publishTaxonomy(db, scope, taxonomyId) {
  const row = await db
    .prepare('SELECT * FROM knowledge_taxonomies WHERE id = ? AND deployment_key = ? AND tenant_key = ?')
    .get(taxonomyId, scope.deploymentKey, scope.tenantKey);
  if (!row) fail(404, 'TAXONOMY_NOT_FOUND', 'Không tìm thấy danh mục kiến thức thuộc phạm vi này.');
  if (row.status === 'PUBLISHED') return await getTaxonomyDetail(db, scope, row.id);
  const kcCount = (await db.prepare('SELECT COUNT(*) AS n FROM knowledge_components WHERE taxonomy_id = ? AND is_assessable = 1 AND status = \'ACTIVE\'').get(row.id))?.n || 0;
  if (Number(kcCount) === 0) {
    fail(422, 'TAXONOMY_EMPTY', 'Danh mục kiến thức cần ít nhất 1 đơn vị kiến thức đánh giá được trước khi phát hành.');
  }
  const now = nowIso();
  await db
    .prepare("UPDATE knowledge_taxonomies SET status = 'PUBLISHED', published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ?")
    .run(now, now, row.id);
  return await getTaxonomyDetail(db, scope, row.id);
}

export async function addOrUpdateTaxonomyComponent(db, scope, taxonomyId, kcId, body) {
  const tax = await db
    .prepare('SELECT * FROM knowledge_taxonomies WHERE id = ? AND deployment_key = ? AND tenant_key = ?')
    .get(taxonomyId, scope.deploymentKey, scope.tenantKey);
  if (!tax) fail(404, 'TAXONOMY_NOT_FOUND', 'Không tìm thấy danh mục kiến thức.');
  if (tax.status !== 'DRAFT') {
    fail(409, 'VERSION_IMMUTABLE', 'Danh mục kiến thức đã phát hành không thể sửa trực tiếp; hãy tạo phiên bản nháp mới.');
  }

  const now = nowIso();
  if (!kcId) {
    await upsertComponentsBatch(db, tax.id, [body], now);
    return await getTaxonomyDetail(db, scope, tax.id);
  }

  const cur = await db.prepare('SELECT * FROM knowledge_components WHERE id = ? AND taxonomy_id = ?').get(kcId, tax.id);
  if (!cur) fail(404, 'KC_NOT_FOUND', 'Không tìm thấy đơn vị kiến thức.');

  const name = 'name' in body ? text(body, 'name', { required: true, max: 200, label: 'tên kiến thức' }) : cur.name;
  const displayName = 'display_name' in body ? text(body, 'display_name', { required: true, max: 200 }) : cur.display_name;
  const description = 'description' in body ? (text(body, 'description', { max: 1000 }) || '') : cur.description;
  const rawKind = ('kc_kind' in body || 'kc_type' in body) ? oneOf({ k: body.kc_kind ?? body.kc_type }, 'k', ['GROUP', 'THEORY', 'SKILL', 'PRACTICAL', 'APPLICATION', 'COMPETENCY'], { fallback: cur.kc_kind }) : cur.kc_kind;
  const kcKind = rawKind === 'COMPETENCY' ? 'APPLICATION' : rawKind;
  const sortOrder = 'sort_order' in body && Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : cur.sort_order;
  const status = 'status' in body ? oneOf(body, 'status', ['ACTIVE', 'INACTIVE'], { fallback: cur.status }) : cur.status;
  const isAssessable = 'is_assessable' in body ? (body.is_assessable ? 1 : 0) : cur.is_assessable;

  let parentId = cur.parent_id;
  let levelDepth = cur.level_depth;
  if ('parent_id' in body) {
    parentId = body.parent_id ? String(body.parent_id).trim() : null;
    if (parentId === cur.id) fail(422, 'KC_CYCLE', 'Đơn vị kiến thức không thể tự làm cấp cha của chính nó.');
    if (parentId) {
      let probe = parentId;
      const seen = new Set([cur.id]);
      while (probe) {
        if (seen.has(probe)) fail(422, 'KC_CYCLE', 'Phát hiện vòng lặp quan hệ cha - con trong cây kiến thức.');
        seen.add(probe);
        const p = await db.prepare('SELECT id, parent_id, level_depth FROM knowledge_components WHERE id = ? AND taxonomy_id = ?').get(probe, tax.id);
        if (!p) fail(404, 'PARENT_KC_NOT_FOUND', 'Không tìm thấy đơn vị kiến thức cha.');
        if (probe === parentId) levelDepth = Number(p.level_depth || 1) + 1;
        probe = p.parent_id;
      }
    } else {
      levelDepth = 1;
    }
  }

  await db
    .prepare(
      `UPDATE knowledge_components
       SET name = ?, display_name = ?, description = ?, parent_id = ?, kc_kind = ?, level_depth = ?,
           sort_order = ?, is_assessable = ?, status = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(name, displayName, description, parentId, kcKind, levelDepth, sortOrder, isAssessable, status, now, cur.id);

  return await getTaxonomyDetail(db, scope, tax.id);
}

export async function deleteTaxonomyComponent(db, scope, taxonomyId, kcId) {
  const tax = await db
    .prepare('SELECT * FROM knowledge_taxonomies WHERE id = ? AND deployment_key = ? AND tenant_key = ?')
    .get(taxonomyId, scope.deploymentKey, scope.tenantKey);
  if (!tax) fail(404, 'TAXONOMY_NOT_FOUND', 'Không tìm thấy danh mục kiến thức.');
  if (tax.status !== 'DRAFT') {
    fail(409, 'VERSION_IMMUTABLE', 'Chỉ được xóa đơn vị kiến thức khi danh mục đang ở trạng thái bản nháp.');
  }
  const hasChildren = await db.prepare('SELECT 1 FROM knowledge_components WHERE parent_id = ?').get(kcId);
  if (hasChildren) fail(409, 'KC_HAS_CHILDREN', 'Không thể xóa nhóm kiến thức đang có mục con.');
  const usedMap = await db.prepare('SELECT 1 FROM knowledge_mappings WHERE primary_kc_id = ? LIMIT 1').get(kcId);
  const usedInter = await db.prepare('SELECT 1 FROM learning_interactions WHERE primary_kc_id = ? LIMIT 1').get(kcId);
  if (usedMap || usedInter) fail(409, 'KC_IN_USE', 'Đơn vị kiến thức này đã phát sinh ánh xạ hoặc dữ liệu học tập.');
  await db.prepare('DELETE FROM knowledge_components WHERE id = ? AND taxonomy_id = ?').run(kcId, tax.id);
  return await getTaxonomyDetail(db, scope, tax.id);
}

export async function upsertKnowledgeRelation(db, scope, taxonomyId, body) {
  const tax = await db
    .prepare('SELECT * FROM knowledge_taxonomies WHERE id = ? AND deployment_key = ? AND tenant_key = ?')
    .get(taxonomyId, scope.deploymentKey, scope.tenantKey);
  if (!tax) fail(404, 'TAXONOMY_NOT_FOUND', 'Không tìm thấy danh mục kiến thức.');

  const fromKcId = text(body, 'from_kc_id', { required: true, max: 64, label: 'kiến thức nguồn' });
  const relType = oneOf(body, 'relation_type', ['PREREQUISITE', 'RELATED', 'EQUIVALENT', 'PART_OF', 'SUPPORTS_OUTCOME'], {
    required: true,
    label: 'loại quan hệ',
  });
  const toKcId = body?.to_kc_id ? text(body, 'to_kc_id', { max: 64 }) : null;
  const targetOutcomeId = body?.target_outcome_id ? text(body, 'target_outcome_id', { max: 64 }) : null;
  if (relType === 'SUPPORTS_OUTCOME') {
    if (!targetOutcomeId) fail(422, 'OUTCOME_REQUIRED', 'Cần chọn chuẩn đầu ra môn học để tạo liên kết tham chiếu.');
    const clo = await db.prepare('SELECT id FROM course_clos WHERE id = ?').get(targetOutcomeId);
    if (!clo) fail(404, 'OUTCOME_NOT_FOUND', 'Không tìm thấy chuẩn đầu ra môn học.');
  } else if (!toKcId || toKcId === fromKcId) {
    fail(422, 'TARGET_KC_INVALID', 'Cần chọn kiến thức đích hợp lệ khác với kiến thức nguồn.');
  }
  const fromRow = await db.prepare('SELECT id FROM knowledge_components WHERE id = ? AND taxonomy_id = ?').get(fromKcId, tax.id);
  if (!fromRow) fail(404, 'KC_NOT_FOUND', 'Không tìm thấy kiến thức nguồn trong danh mục.');
  if (toKcId) {
    const toRow = await db.prepare('SELECT id FROM knowledge_components WHERE id = ? AND taxonomy_id = ?').get(toKcId, tax.id);
    if (!toRow) fail(404, 'KC_NOT_FOUND', 'Không tìm thấy kiến thức đích trong danh mục.');
  }
  const weight = Number.isFinite(Number(body?.weight)) ? Math.max(0.1, Math.min(10, Number(body.weight))) : 1;
  const id = `krel_${crypto.randomBytes(5).toString('hex')}`;
  await db
    .prepare(
      `INSERT INTO knowledge_relations (id, taxonomy_id, from_kc_id, relation_type, to_kc_id, target_outcome_id, weight, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(id, tax.id, fromKcId, relType, toKcId, targetOutcomeId, weight, JSON.stringify({}), nowIso());
  return { id, taxonomy_id: tax.id, from_kc_id: fromKcId, relation_type: relType, to_kc_id: toKcId, target_outcome_id: targetOutcomeId, weight };
}

export async function listProfiles(db, scope, { domainCode = '', includeArchived = false } = {}) {
  let sql = `
    SELECT p.*,
           ent.entitlement_status,
           ent.allow_custom_policy_override
    FROM mastery_profiles p
    LEFT JOIN mastery_profile_entitlements ent
      ON ent.profile_id = p.id AND ent.deployment_key = p.deployment_key AND ent.tenant_key = ?
    WHERE p.deployment_key = ?
      AND (
        p.owner_tenant_key = ?
        OR (p.profile_kind = 'SYSTEM' AND p.distribution_scope IN ('ALL_TENANTS', 'ENTITLED_ONLY'))
      )
  `;
  const params = [scope.tenantKey, scope.deploymentKey, scope.tenantKey];
  if (domainCode) {
    sql += ' AND UPPER(p.domain_code) = ?';
    params.push(domainCode.toUpperCase());
  }
  if (!includeArchived) {
    sql += " AND p.status <> 'ARCHIVED'";
  }
  sql += ' ORDER BY p.profile_kind ASC, p.domain_code ASC, p.name ASC';
  const rows = await db.prepare(sql).all(...params);
  const verRows = await db
    .prepare('SELECT id, profile_id, version_number, version_label, status, taxonomy_id, published_at, updated_at FROM mastery_profile_versions ORDER BY version_number DESC')
    .all();
  const verByProfile = new Map();
  for (const v of verRows) {
    if (!verByProfile.has(v.profile_id)) verByProfile.set(v.profile_id, []);
    verByProfile.get(v.profile_id).push({
      id: v.id,
      version_number: Number(v.version_number),
      version_label: v.version_label,
      status: v.status,
      taxonomy_id: v.taxonomy_id,
      published_at: v.published_at || null,
      updated_at: v.updated_at,
    });
  }

  return rows.map((r) => ({
    id: r.id,
    deployment_key: r.deployment_key,
    owner_tenant_key: r.owner_tenant_key,
    code: r.code,
    name: r.name,
    domain_code: r.domain_code,
    description: r.description || '',
    profile_kind: r.profile_kind,
    profile_type: r.profile_kind,
    distribution_scope: r.distribution_scope,
    status: r.status,
    entitlement_status:
      r.owner_tenant_key === scope.tenantKey
        ? (r.entitlement_status || 'GRANTED')
        : (r.entitlement_status || (r.distribution_scope === 'ALL_TENANTS' ? 'GRANTED' : 'REVOKED')),
    allow_custom_policy_override: Number(r.allow_custom_policy_override ?? 1) === 1,
    latest_version_id: r.latest_version_id || null,
    published_version_id: r.published_version_id || null,
    latest_version: (verByProfile.get(r.id) || [])[0] || null,
    versions: verByProfile.get(r.id) || [],
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}

export async function getProfileDetail(db, scope, profileId) {
  const row = await db
    .prepare(
      `SELECT * FROM mastery_profiles
       WHERE id = ? AND deployment_key = ?
         AND (
           owner_tenant_key = ?
           OR (profile_kind = 'SYSTEM' AND distribution_scope IN ('ALL_TENANTS', 'ENTITLED_ONLY'))
         )`
    )
    .get(profileId, scope.deploymentKey, scope.tenantKey);
  if (!row) fail(404, 'PROFILE_NOT_FOUND', 'Không tìm thấy Hồ sơ đánh giá thành thạo.');

  const versions = await db
    .prepare('SELECT * FROM mastery_profile_versions WHERE profile_id = ? ORDER BY version_number DESC')
    .all(row.id);
  const isOwnerTenant = row.owner_tenant_key === scope.tenantKey;
  const entitlements = isOwnerTenant
    ? await db
        .prepare('SELECT * FROM mastery_profile_entitlements WHERE deployment_key = ? AND profile_id = ? ORDER BY tenant_key ASC')
        .all(scope.deploymentKey, row.id)
    : await db
        .prepare('SELECT * FROM mastery_profile_entitlements WHERE deployment_key = ? AND profile_id = ? AND tenant_key = ? ORDER BY tenant_key ASC')
        .all(scope.deploymentKey, row.id, scope.tenantKey);

  const parsedVersions = await mapAsync(versions, async (v) => {
    const tax = await db.prepare('SELECT * FROM knowledge_taxonomies WHERE id = ?').get(v.taxonomy_id);
    const kcs = await db
      .prepare('SELECT * FROM knowledge_components WHERE taxonomy_id = ? ORDER BY level_depth ASC, sort_order ASC, code ASC')
      .all(v.taxonomy_id);
    return {
      ...parseProfileVersionRow(v),
      taxonomy: parseTaxonomyRow(tax),
      taxonomy_components: kcs.map(parseKcRow),
    };
  });

  const currentEnt = entitlements.find((e) => e.tenant_key === scope.tenantKey) || null;
  const effectiveEntStatus =
    currentEnt?.entitlement_status ||
    (row.owner_tenant_key === scope.tenantKey || row.distribution_scope === 'ALL_TENANTS' ? 'GRANTED' : 'REVOKED');
  return {
    id: row.id,
    deployment_key: row.deployment_key,
    owner_tenant_key: row.owner_tenant_key,
    code: row.code,
    name: row.name,
    domain_code: row.domain_code,
    description: row.description || '',
    profile_kind: row.profile_kind,
    profile_type: row.profile_kind,
    distribution_scope: row.distribution_scope,
    status: row.status,
    latest_version_id: row.latest_version_id || null,
    published_version_id: row.published_version_id || null,
    latest_version: parsedVersions[0] || null,
    entitlement_status: effectiveEntStatus,
    entitlement: currentEnt
      ? { ...currentEnt, status: currentEnt.entitlement_status, is_default: Number(currentEnt.allow_custom_policy_override ?? 1) === 1 }
      : { entitlement_status: effectiveEntStatus, status: effectiveEntStatus, is_default: false },
    versions: parsedVersions,
    entitlements,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function createProfile(db, scope, user, body) {
  const code = text(body, 'code', { required: true, max: 64, label: 'mã hồ sơ' }).toUpperCase();
  if (!CODE_RE.test(code)) fail(422, 'VALIDATION_ERROR', 'Mã hồ sơ chỉ gồm chữ, số, dấu chấm và gạch nối.');
  const name = text(body, 'name', { required: true, max: 200, label: 'tên hồ sơ đánh giá' });
  const domainCode = text(body, 'domain_code', { required: true, max: 40, label: 'lĩnh vực đào tạo' }).toUpperCase();
  const description = text(body, 'description', { max: 1000, label: 'mô tả' }) || '';
  const profileKind = oneOf({ k: body.profile_kind ?? body.profile_type ?? 'CUSTOM' }, 'k', ['SYSTEM', 'CUSTOM'], { fallback: 'CUSTOM', label: 'loại hồ sơ' });
  const distributionScope = oneOf(body, 'distribution_scope', ['ALL_TENANTS', 'ENTITLED_ONLY', 'OWNER_ONLY'], {
    fallback: profileKind === 'SYSTEM' ? 'ALL_TENANTS' : 'OWNER_ONLY',
    label: 'phạm vi phân phối',
  });
  const taxonomyId = text(body, 'taxonomy_id', { required: true, max: 64, label: 'danh mục kiến thức' });
  const tax = await db
    .prepare("SELECT * FROM knowledge_taxonomies WHERE id = ? AND deployment_key = ? AND (tenant_key = ? OR taxonomy_kind = 'SYSTEM')")
    .get(taxonomyId, scope.deploymentKey, scope.tenantKey);
  if (!tax) fail(404, 'TAXONOMY_NOT_FOUND', 'Không tìm thấy danh mục kiến thức được chọn.');

  const assessableKcs = await db
    .prepare("SELECT stable_key FROM knowledge_components WHERE taxonomy_id = ? AND is_assessable = 1 AND status = 'ACTIVE' ORDER BY sort_order ASC")
    .all(tax.id);
  const includedKeys = Array.isArray(body?.included_kc_stable_keys)
    ? body.included_kc_stable_keys.map(String)
    : assessableKcs.map((k) => k.stable_key);

  const profileId = `mpr_${crypto.randomBytes(5).toString('hex')}`;
  const verId = `mpv_${crypto.randomBytes(5).toString('hex')}`;
  const versionLabel = text(body, 'version_label', { max: 32 }) || '1.0';
  const now = nowIso();

  await tx(db, async () => {
    await db
      .prepare(
        `INSERT INTO mastery_profiles (
           id, deployment_key, owner_tenant_key, code, name, domain_code, description,
           profile_kind, distribution_scope, status, latest_version_id, published_version_id,
           created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, NULL, ?, ?, ?)`
      )
      .run(profileId, scope.deploymentKey, scope.tenantKey, code, name, domainCode, description, profileKind, distributionScope, verId, user.id, now, now);

    await db
      .prepare(
        `INSERT INTO mastery_profile_versions (
           id, profile_id, version_number, version_label, status, taxonomy_id, taxonomy_version_label,
           included_kc_stable_keys_json, dimensions_schema_json, evidence_policy_json, mastery_policy_json,
           aggregation_policy_json, recommendation_policy_json, display_config_json,
           compatible_providers_json, default_provider_code, changelog_note, created_at, updated_at
         ) VALUES (?, ?, 1, ?, 'DRAFT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Khởi tạo bản nháp v1.0', ?, ?)`
      )
      .run(
        verId,
        profileId,
        versionLabel,
        tax.id,
        tax.version_label,
        JSON.stringify(includedKeys),
        JSON.stringify(Array.isArray(body?.dimensions_schema) ? body.dimensions_schema : []),
        JSON.stringify(body?.evidence_policy && typeof body.evidence_policy === 'object' ? body.evidence_policy : TOEIC_LR_EVIDENCE_POLICY),
        JSON.stringify(body?.mastery_policy && typeof body.mastery_policy === 'object' ? body.mastery_policy : TOEIC_LR_MASTERY_POLICY),
        JSON.stringify(body?.aggregation_policy && typeof body.aggregation_policy === 'object' ? body.aggregation_policy : TOEIC_LR_AGGREGATION_POLICY),
        JSON.stringify(body?.recommendation_policy && typeof body.recommendation_policy === 'object' ? body.recommendation_policy : TOEIC_LR_RECOMMENDATION_POLICY),
        JSON.stringify(body?.display_config && typeof body.display_config === 'object' ? body.display_config : { show_prediction_vs_score_disclaimer: true, sections: [] }),
        JSON.stringify(Array.isArray(body?.compatible_providers) ? body.compatible_providers : ['EVIDENCE', 'BKT']),
        body?.default_provider_code || 'BKT',
        now,
        now
      );

    await db
      .prepare(
        `INSERT INTO mastery_profile_entitlements (
           id, deployment_key, tenant_key, profile_id, entitlement_status, allow_custom_policy_override, notes, granted_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 'GRANTED', 1, 'Tự động cấp cho đơn vị tạo hồ sơ', ?, ?, ?)
         ON CONFLICT DO NOTHING`
      )
      .run(`mpe_${crypto.randomBytes(5).toString('hex')}`, scope.deploymentKey, scope.tenantKey, profileId, user.id, now, now);
  });

  appCache.invalidatePrefix(db, 'li_cfg');
  return await getProfileDetail(db, scope, profileId);
}

export async function createProfileDraftVersion(db, scope, user, profileId, body = {}) {
  const prof = await getProfileDetail(db, scope, profileId);
  if (prof.owner_tenant_key !== scope.tenantKey) {
    fail(403, 'TENANT_SCOPE_FORBIDDEN', 'Bạn không có quyền tạo phiên bản mới cho hồ sơ thuộc đơn vị khác.');
  }
  const srcVer =
    (body?.source_version_id && prof.versions.find((v) => v.id === body.source_version_id)) ||
    prof.versions[0];
  if (!srcVer) fail(422, 'PROFILE_NO_SOURCE_VERSION', 'Hồ sơ chưa có phiên bản gốc để nhân bản.');

  const maxNum = Math.max(...prof.versions.map((v) => v.version_number), 0);
  const nextNum = maxNum + 1;
  const verLabel = text(body, 'version_label', { max: 32 }) || `${nextNum}.0`;
  const nextId = `mpv_${crypto.randomBytes(5).toString('hex')}`;
  const taxId = body?.taxonomy_id ? String(body.taxonomy_id).trim() : srcVer.taxonomy_id;
  const tax = await db
    .prepare("SELECT id, version_label FROM knowledge_taxonomies WHERE id = ? AND deployment_key = ? AND (tenant_key = ? OR taxonomy_kind = 'SYSTEM')")
    .get(taxId, scope.deploymentKey, scope.tenantKey);
  if (!tax) fail(404, 'TAXONOMY_NOT_FOUND', 'Không tìm thấy danh mục kiến thức.');
  const now = nowIso();

  await tx(db, async () => {
    await db
      .prepare(
        `INSERT INTO mastery_profile_versions (
           id, profile_id, version_number, version_label, status, taxonomy_id, taxonomy_version_label,
           included_kc_stable_keys_json, dimensions_schema_json, evidence_policy_json, mastery_policy_json,
           aggregation_policy_json, recommendation_policy_json, display_config_json,
           compatible_providers_json, default_provider_code, changelog_note, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 'DRAFT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        nextId,
        prof.id,
        nextNum,
        verLabel,
        tax.id,
        tax.version_label,
        JSON.stringify(srcVer.included_kc_stable_keys || []),
        JSON.stringify(srcVer.dimensions_schema || []),
        JSON.stringify(srcVer.evidence_policy || {}),
        JSON.stringify(srcVer.mastery_policy || {}),
        JSON.stringify(srcVer.aggregation_policy || {}),
        JSON.stringify(srcVer.recommendation_policy || {}),
        JSON.stringify(srcVer.display_config || {}),
        JSON.stringify(srcVer.compatible_providers || ['EVIDENCE', 'BKT']),
        srcVer.default_provider_code || 'BKT',
        text(body, 'changelog_note', { max: 500 }) || `Phiên bản mới từ v${srcVer.version_label}`,
        now,
        now
      );
    await db.prepare('UPDATE mastery_profiles SET latest_version_id = ?, updated_at = ? WHERE id = ?').run(nextId, now, prof.id);
  });

  return await getProfileDetail(db, scope, prof.id);
}

export async function updateProfileDraftVersion(db, scope, verId, body) {
  const ver = await db.prepare('SELECT * FROM mastery_profile_versions WHERE id = ?').get(verId);
  if (!ver) fail(404, 'PROFILE_VERSION_NOT_FOUND', 'Không tìm thấy phiên bản hồ sơ đánh giá.');
  const prof = await db.prepare('SELECT * FROM mastery_profiles WHERE id = ? AND deployment_key = ?').get(ver.profile_id, scope.deploymentKey);
  if (!prof) fail(404, 'PROFILE_NOT_FOUND', 'Không tìm thấy hồ sơ đánh giá.');
  if (prof.owner_tenant_key !== scope.tenantKey) {
    fail(403, 'TENANT_SCOPE_FORBIDDEN', 'Bạn không có quyền chỉnh sửa phiên bản hồ sơ thuộc đơn vị khác.');
  }
  if (ver.status !== 'DRAFT') {
    fail(409, 'VERSION_IMMUTABLE', 'Phiên bản hồ sơ đã phát hành là bất biến; vui lòng tạo phiên bản nháp mới để chỉnh sửa.');
  }

  let taxId = ver.taxonomy_id;
  let taxLabel = ver.taxonomy_version_label;
  if ('taxonomy_id' in body && body.taxonomy_id && body.taxonomy_id !== ver.taxonomy_id) {
    const tax = await db
      .prepare("SELECT id, version_label FROM knowledge_taxonomies WHERE id = ? AND deployment_key = ? AND (tenant_key = ? OR taxonomy_kind = 'SYSTEM')")
      .get(body.taxonomy_id, scope.deploymentKey, scope.tenantKey);
    if (!tax) fail(404, 'TAXONOMY_NOT_FOUND', 'Không tìm thấy danh mục kiến thức.');
    taxId = tax.id;
    taxLabel = tax.version_label;
  }

  const includedKeys = Array.isArray(body.included_kc_stable_keys)
    ? body.included_kc_stable_keys.map(String)
    : safeJson(ver.included_kc_stable_keys_json, []);
  const dimensions = Array.isArray(body.dimensions_schema) ? body.dimensions_schema : safeJson(ver.dimensions_schema_json, []);
  const evidencePolicy = body.evidence_policy && typeof body.evidence_policy === 'object' ? body.evidence_policy : safeJson(ver.evidence_policy_json, {});
  const masteryPolicy = body.mastery_policy && typeof body.mastery_policy === 'object' ? body.mastery_policy : safeJson(ver.mastery_policy_json, {});
  const aggPolicy = body.aggregation_policy && typeof body.aggregation_policy === 'object' ? body.aggregation_policy : safeJson(ver.aggregation_policy_json, {});
  const recPolicy = body.recommendation_policy && typeof body.recommendation_policy === 'object' ? body.recommendation_policy : safeJson(ver.recommendation_policy_json, {});
  const displayCfg = body.display_config && typeof body.display_config === 'object' ? body.display_config : safeJson(ver.display_config_json, {});
  const providers = Array.isArray(body.compatible_providers) ? body.compatible_providers : safeJson(ver.compatible_providers_json, ['EVIDENCE', 'BKT']);
  const defaultProvider = body.default_provider_code ? String(body.default_provider_code) : ver.default_provider_code;
  const changelog = 'changelog_note' in body ? text(body, 'changelog_note', { max: 500 }) : ver.changelog_note;
  const now = nowIso();

  await db
    .prepare(
      `UPDATE mastery_profile_versions
       SET taxonomy_id = ?, taxonomy_version_label = ?, included_kc_stable_keys_json = ?,
           dimensions_schema_json = ?, evidence_policy_json = ?, mastery_policy_json = ?,
           aggregation_policy_json = ?, recommendation_policy_json = ?, display_config_json = ?,
           compatible_providers_json = ?, default_provider_code = ?, changelog_note = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(
      taxId,
      taxLabel,
      JSON.stringify(includedKeys),
      JSON.stringify(dimensions),
      JSON.stringify(evidencePolicy),
      JSON.stringify(masteryPolicy),
      JSON.stringify(aggPolicy),
      JSON.stringify(recPolicy),
      JSON.stringify(displayCfg),
      JSON.stringify(providers),
      defaultProvider,
      changelog,
      now,
      ver.id
    );

  if (body?.profile_name || body?.profile_description !== undefined) {
    const pName = body.profile_name ? text({ profile_name: body.profile_name }, 'profile_name', { required: true, max: 200 }) : prof.name;
    const pDesc = body.profile_description !== undefined ? text({ d: body.profile_description }, 'd', { max: 1000 }) : prof.description;
    await db.prepare('UPDATE mastery_profiles SET name = ?, description = ?, updated_at = ? WHERE id = ?').run(pName, pDesc, now, prof.id);
  }
  appCache.invalidatePrefix(db, 'li_cfg');
  return await getProfileDetail(db, scope, prof.id);
}

export async function publishOrDeprecateProfileVersion(db, scope, user, verId, action = 'PUBLISH', body = {}) {
  const ver = await db.prepare('SELECT * FROM mastery_profile_versions WHERE id = ?').get(verId);
  if (!ver) fail(404, 'PROFILE_VERSION_NOT_FOUND', 'Không tìm thấy phiên bản hồ sơ đánh giá.');
  const prof = await db.prepare('SELECT * FROM mastery_profiles WHERE id = ? AND deployment_key = ?').get(ver.profile_id, scope.deploymentKey);
  if (!prof) fail(404, 'PROFILE_NOT_FOUND', 'Không tìm thấy hồ sơ đánh giá.');
  if (prof.owner_tenant_key !== scope.tenantKey) {
    fail(403, 'TENANT_SCOPE_FORBIDDEN', 'Bạn không có quyền phát hành hoặc ngừng sử dụng hồ sơ thuộc đơn vị khác.');
  }

  const now = nowIso();
  if (action === 'DEPRECATE') {
    await db.prepare("UPDATE mastery_profile_versions SET status = 'DEPRECATED', updated_at = ? WHERE id = ?").run(now, ver.id);
    if (prof.published_version_id === ver.id) {
      await db.prepare("UPDATE mastery_profiles SET status = 'DEPRECATED', updated_at = ? WHERE id = ?").run(now, prof.id);
    }
    appCache.invalidatePrefix(db, 'li_cfg');
    return await getProfileDetail(db, scope, prof.id);
  }

  const keys = safeJson(ver.included_kc_stable_keys_json, []);
  if (!Array.isArray(keys) || keys.length === 0) {
    fail(422, 'PROFILE_NO_KCS', 'Hồ sơ đánh giá cần chọn ít nhất 1 đơn vị kiến thức trước khi phát hành.');
  }

  await tx(db, async () => {
    if (body?.deprecate_previous) {
      await db
        .prepare("UPDATE mastery_profile_versions SET status = 'DEPRECATED', updated_at = ? WHERE profile_id = ? AND id <> ? AND status = 'PUBLISHED'")
        .run(now, prof.id, ver.id);
    }
    await db
      .prepare("UPDATE mastery_profile_versions SET status = 'PUBLISHED', published_by = ?, published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ?")
      .run(user.id, now, now, ver.id);
    await db
      .prepare("UPDATE mastery_profiles SET status = 'PUBLISHED', published_version_id = ?, latest_version_id = ?, updated_at = ? WHERE id = ?")
      .run(ver.id, ver.id, now, prof.id);
  });

  await ensureBaselineModelsForProfile(db, scope, prof.id);
  appCache.invalidatePrefix(db, 'li_cfg');
  return await getProfileDetail(db, scope, prof.id);
}

export async function duplicateProfile(db, scope, user, sourceProfileId, body = {}) {
  const src = await getProfileDetail(db, scope, sourceProfileId);
  const srcVer = src.versions.find((v) => v.id === src.published_version_id) || src.versions[0];
  const nextCode =
    text(body, 'code', { max: 64 })?.toUpperCase() || `${src.code}_COPY_${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const nextName = text(body, 'name', { max: 200 }) || `${src.name} (Bản sao)`;

  return await createProfile(db, scope, user, {
    code: nextCode,
    name: nextName,
    domain_code: src.domain_code,
    description: src.description,
    profile_kind: 'CUSTOM',
    distribution_scope: 'OWNER_ONLY',
    taxonomy_id: srcVer.taxonomy_id,
    included_kc_stable_keys: srcVer.included_kc_stable_keys,
    dimensions_schema: srcVer.dimensions_schema,
    evidence_policy: srcVer.evidence_policy,
    mastery_policy: srcVer.mastery_policy,
    aggregation_policy: srcVer.aggregation_policy,
    recommendation_policy: srcVer.recommendation_policy,
    display_config: srcVer.display_config,
    compatible_providers: srcVer.compatible_providers,
    default_provider_code: srcVer.default_provider_code,
  });
}

export async function updateProfileEntitlement(db, scope, user, profileId, body) {
  const prof = await db.prepare('SELECT * FROM mastery_profiles WHERE id = ? AND deployment_key = ?').get(profileId, scope.deploymentKey);
  if (!prof) fail(404, 'PROFILE_NOT_FOUND', 'Không tìm thấy Hồ sơ đánh giá.');
  if (prof.owner_tenant_key !== scope.tenantKey) {
    fail(403, 'TENANT_SCOPE_FORBIDDEN', 'Chỉ đơn vị sở hữu hồ sơ mới được cấp hoặc thu hồi quyền phân phối.');
  }
  const targetTenant = text(body, 'target_tenant_key', { max: 64 }) || scope.tenantKey;
  const status = oneOf({ entitlement_status: body?.entitlement_status ?? body?.status }, 'entitlement_status', ['GRANTED', 'SUSPENDED', 'REVOKED'], { required: true, label: 'trạng thái phân phối' });
  const allowCustom = body?.allow_custom_policy_override === false ? 0 : 1;
  const notes = text(body, 'notes', { max: 400 }) || '';
  const now = nowIso();

  await db
    .prepare(
      `INSERT INTO mastery_profile_entitlements (
         id, deployment_key, tenant_key, profile_id, entitlement_status, allow_custom_policy_override, notes, granted_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (deployment_key, tenant_key, profile_id) DO UPDATE SET
         entitlement_status = excluded.entitlement_status,
         allow_custom_policy_override = excluded.allow_custom_policy_override,
         notes = excluded.notes,
         granted_by = excluded.granted_by,
         updated_at = excluded.updated_at`
    )
    .run(`mpe_${crypto.randomBytes(5).toString('hex')}`, scope.deploymentKey, targetTenant, prof.id, status, allowCustom, notes, user.id, now, now);

  appCache.invalidatePrefix(db, 'li_cfg');
  return await getProfileDetail(db, scope, prof.id);
}

export async function resolveProfileFromScope(db, user, profileId, body, query) {
  const scope = await resolveLiScope(db, user);
  return { scope, detail: await getProfileDetail(db, scope, profileId) };
}
