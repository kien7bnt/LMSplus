/**
 * Learning Intelligence — Dịch vụ Knowledge Mapping (Câu hỏi đơn, Câu hỏi chùm QUESTION_GROUP,
 * Bài học) & Backfill có kiểm soát phiên bản.
 *
 * - Ánh xạ lưu tách biệt ở bảng `knowledge_mappings`, cho phép gắn cả trên câu `OFFICIAL`
 *   mà không sửa nội dung hoặc thay đổi trạng thái duyệt của câu hỏi.
 * - Không tự động áp dụng ánh xạ mới lên lịch sử tương tác cũ trừ khi gọi backfill khớp
 *   đúng `profile_version_id` và `target_content_version` (tạo revision mới append-only).
 */

import crypto from 'node:crypto';
import { fail, nowIso, oneOf, tx } from '../http.mjs';
import { safeJson } from '../scope.mjs';
import { resolveEffectiveLiConfig } from './configResolver.mjs';
import { drainStudentOutboxSafely } from './outboxService.mjs';

function parseMappingRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    course_id: row.course_id,
    profile_id: row.profile_id,
    profile_version_id: row.profile_version_id,
    taxonomy_id: row.taxonomy_id,
    target_type: row.target_type,
    target_id: row.target_id,
    child_question_id: row.child_question_id || '',
    target_content_version: Number(row.target_content_version || 1),
    primary_kc_id: row.primary_kc_id,
    primary_kc_stable_key: row.primary_kc_stable_key,
    related_kc_ids: safeJson(row.related_kc_ids_json, []),
    related_kc_stable_keys: safeJson(row.related_kc_stable_keys_json, []),
    dimensions: safeJson(row.dimensions_json, {}),
    mapping_version: Number(row.mapping_version || 1),
    mapping_source: row.mapping_source,
    confirmation_status: row.confirmation_status,
    confirmed_by: row.confirmed_by || null,
    confirmed_at: row.confirmed_at || null,
    updated_at: row.updated_at,
  };
}

function validateAndCleanDimensions(rawDims, dimensionsSchema = []) {
  if (!rawDims || typeof rawDims !== 'object' || Array.isArray(rawDims)) return {};
  const schemaByKey = new Map((dimensionsSchema || []).map((d) => [String(d.key), d]));
  const cleaned = {};
  for (const [k, v] of Object.entries(rawDims)) {
    const cleanVal = v === undefined || v === null ? '' : String(v).trim();
    if (!cleanVal) continue;
    const def = schemaByKey.get(k);
    if (!def) {
      fail(422, 'INVALID_DIMENSION_KEY', `Chiều phân loại "${k}" không thuộc Hồ sơ đánh giá đang áp dụng.`);
    }
    const allowedCodes = new Set(
      [...(def.values || []), ...(def.options || [])].map((opt) => String(opt.code ?? opt.value ?? ''))
    );
    if (allowedCodes.size > 0 && !allowedCodes.has(cleanVal)) {
      fail(422, 'INVALID_DIMENSION_VALUE', `Giá trị "${cleanVal}" không hợp lệ cho chiều "${def.label || k}".`);
    }
    cleaned[k] = cleanVal;
  }
  return cleaned;
}

async function resolveTargetConfigForCourse(db, scope, courseId, overrideCurriculumId = null) {
  const cfg = await resolveEffectiveLiConfig(db, {
    deploymentKey: scope.deploymentKey,
    tenantKey: scope.tenantKey,
    curriculumId: overrideCurriculumId,
    courseId,
  });
  if (!cfg.enabled || !cfg.profile || !cfg.profile_version || !cfg.taxonomy) {
    fail(422, 'LI_NOT_ENABLED_FOR_COURSE', 'Môn học này chưa bật tính năng Học tập thông minh hoặc chưa chọn Hồ sơ đánh giá.');
  }
  const kcRows = await db
    .prepare("SELECT * FROM knowledge_components WHERE taxonomy_id = ? AND status = 'ACTIVE'")
    .all(cfg.taxonomy.id);
  const kcById = new Map(kcRows.map((k) => [k.id, k]));
  const kcByKey = new Map(kcRows.map((k) => [k.stable_key, k]));
  const allowedKeys = new Set(
    Array.isArray(cfg.enabled_kc_stable_keys) && cfg.enabled_kc_stable_keys.length > 0
      ? cfg.enabled_kc_stable_keys
      : (cfg.profile_version.included_kc_stable_keys || [])
  );
  return { cfg, kcById, kcByKey, allowedKeys };
}

function validateKcSelections({ primaryKcId, primaryKcStableKey, relatedKcIds = [], kcById, kcByKey, allowedKeys }) {
  const primary = primaryKcId ? kcById.get(primaryKcId) : primaryKcStableKey ? kcByKey.get(primaryKcStableKey) : null;
  if (!primary || Number(primary.is_assessable) !== 1) {
    fail(422, 'INVALID_KNOWLEDGE_COMPONENT', 'Kiến thức chính không hợp lệ hoặc không thuộc phạm vi đánh giá.');
  }
  if (allowedKeys.size > 0 && !allowedKeys.has(primary.stable_key)) {
    fail(422, 'KC_NOT_IN_PROFILE_SCOPE', `Kiến thức "${primary.name}" nằm ngoài phạm vi Hồ sơ đánh giá của môn học.`);
  }
  const relIds = [];
  const relKeys = [];
  const seen = new Set([primary.id]);
  for (const rId of relatedKcIds || []) {
    const kc = kcById.get(String(rId)) || kcByKey.get(String(rId));
    if (!kc || Number(kc.is_assessable) !== 1 || seen.has(kc.id)) continue;
    if (allowedKeys.size > 0 && !allowedKeys.has(kc.stable_key)) continue;
    seen.add(kc.id);
    relIds.push(kc.id);
    relKeys.push(kc.stable_key);
  }
  return { primary, relIds, relKeys };
}

async function upsertOneMappingRow(
  db,
  { scope, courseId, profileId, profileVersionId, taxonomyId, targetType, targetId, childQuestionId = '', contentVersion = 1, primary, relIds, relKeys, dimensions, mappingSource = 'MANUAL', confirmationStatus = 'CONFIRMED', userId }
) {
  const now = nowIso();
  const existing = await db
    .prepare(
      `SELECT id, mapping_version FROM knowledge_mappings
       WHERE deployment_key = ? AND tenant_key = ? AND course_id = ? AND profile_version_id = ?
         AND target_type = ? AND target_id = ? AND child_question_id = ?`
    )
    .get(scope.deploymentKey, scope.tenantKey, courseId, profileVersionId, targetType, targetId, childQuestionId);

  const nextVer = existing ? Number(existing.mapping_version || 1) + 1 : 1;
  const id = existing?.id || `kmp_${crypto.randomBytes(5).toString('hex')}`;
  await db
    .prepare(
      `INSERT INTO knowledge_mappings (
         id, deployment_key, tenant_key, course_id, profile_id, profile_version_id, taxonomy_id,
         target_type, target_id, child_question_id, target_content_version,
         primary_kc_id, primary_kc_stable_key, related_kc_ids_json, related_kc_stable_keys_json,
         dimensions_json, mapping_version, mapping_source, confirmation_status,
         confirmed_by, confirmed_at, created_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (deployment_key, tenant_key, course_id, profile_version_id, target_type, target_id, child_question_id) DO UPDATE SET
         target_content_version = excluded.target_content_version,
         primary_kc_id = excluded.primary_kc_id,
         primary_kc_stable_key = excluded.primary_kc_stable_key,
         related_kc_ids_json = excluded.related_kc_ids_json,
         related_kc_stable_keys_json = excluded.related_kc_stable_keys_json,
         dimensions_json = excluded.dimensions_json,
         mapping_version = excluded.mapping_version,
         mapping_source = excluded.mapping_source,
         confirmation_status = excluded.confirmation_status,
         confirmed_by = excluded.confirmed_by,
         confirmed_at = excluded.confirmed_at,
         updated_at = excluded.updated_at`
    )
    .run(
      id,
      scope.deploymentKey,
      scope.tenantKey,
      courseId,
      profileId,
      profileVersionId,
      taxonomyId,
      targetType,
      targetId,
      childQuestionId,
      contentVersion,
      primary.id,
      primary.stable_key,
      JSON.stringify(relIds),
      JSON.stringify(relKeys),
      JSON.stringify(dimensions || {}),
      nextVer,
      mappingSource,
      confirmationStatus,
      confirmationStatus === 'CONFIRMED' ? userId : null,
      confirmationStatus === 'CONFIRMED' ? now : null,
      userId,
      now,
      now
    );
}

export async function getQuestionKnowledgeMapping(db, scope, questionRow) {
  const cfg = await resolveEffectiveLiConfig(db, {
    deploymentKey: scope.deploymentKey,
    tenantKey: scope.tenantKey,
    courseId: questionRow.course_id,
  });
  if (!cfg.enabled || !cfg.profile_version) {
    return {
      question_id: questionRow.id,
      question_type: questionRow.question_type,
      li_enabled: false,
      effective_config: cfg,
      profile_id: null,
      profile_version_id: null,
      parent_mapping: null,
      child_mappings: {},
    };
  }
  const rows = await db
    .prepare(
      `SELECT * FROM knowledge_mappings
       WHERE deployment_key = ? AND tenant_key = ? AND course_id = ? AND profile_version_id = ?
         AND target_id = ? AND target_type IN ('QUESTION', 'QUESTION_CHILD')`
    )
    .all(scope.deploymentKey, scope.tenantKey, questionRow.course_id, cfg.profile_version.id, questionRow.id);

  let parentMapping = null;
  const childMappings = {};
  for (const r of rows) {
    const parsed = parseMappingRow(r);
    if (r.target_type === 'QUESTION') parentMapping = parsed;
    else if (r.target_type === 'QUESTION_CHILD' && r.child_question_id) {
      childMappings[r.child_question_id] = parsed;
    }
  }
  return {
    question_id: questionRow.id,
    question_type: questionRow.question_type,
    li_enabled: true,
    effective_config: cfg,
    profile_id: cfg.profile.id,
    profile_version_id: cfg.profile_version.id,
    parent_mapping: parentMapping,
    child_mappings: childMappings,
  };
}

export async function upsertQuestionKnowledgeMapping(db, scope, user, questionRow, body) {
  const { cfg, kcById, kcByKey, allowedKeys } = await resolveTargetConfigForCourse(
    db,
    scope,
    questionRow.course_id,
    body?.curriculum_id || null
  );
  const contentVer = Number(questionRow.current_version || 1);
  const source = oneOf(body, 'mapping_source', ['MANUAL', 'BULK', 'IMPORT', 'CLONE'], { fallback: 'MANUAL' });
  const confirm = oneOf(body, 'confirmation_status', ['CONFIRMED', 'UNCONFIRMED'], { fallback: 'CONFIRMED' });
  const schemaDims = cfg.profile_version.dimensions_schema || [];
  const parentDims = validateAndCleanDimensions(body?.dimensions || {}, schemaDims);

  await tx(db, async () => {
    if (body?.primary_kc_id || body?.primary_kc_stable_key) {
      const { primary, relIds, relKeys } = validateKcSelections({
        primaryKcId: body.primary_kc_id,
        primaryKcStableKey: body.primary_kc_stable_key,
        relatedKcIds: body.related_kc_ids || [],
        kcById,
        kcByKey,
        allowedKeys,
      });
      await upsertOneMappingRow(db, {
        scope,
        courseId: questionRow.course_id,
        profileId: cfg.profile.id,
        profileVersionId: cfg.profile_version.id,
        taxonomyId: cfg.taxonomy.id,
        targetType: 'QUESTION',
        targetId: questionRow.id,
        childQuestionId: '',
        contentVersion: contentVer,
        primary,
        relIds,
        relKeys,
        dimensions: parentDims,
        mappingSource: source,
        confirmationStatus: confirm,
        userId: user.id,
      });
    } else if (body?.clear_parent_mapping || ('primary_kc_id' in (body || {}) && !body.primary_kc_id && !body?.children)) {
      await db
        .prepare(
          `DELETE FROM knowledge_mappings
           WHERE deployment_key = ? AND tenant_key = ? AND course_id = ? AND profile_version_id = ?
             AND target_type = 'QUESTION' AND target_id = ?`
        )
        .run(scope.deploymentKey, scope.tenantKey, questionRow.course_id, cfg.profile_version.id, questionRow.id);
    }

    const childEntries = Array.isArray(body?.children)
      ? body.children
      : body?.children && typeof body.children === 'object'
        ? Object.entries(body.children).map(([cid, val]) => ({ child_question_id: cid, ...(val || {}) }))
        : [];

    if (childEntries.length > 0) {
      const childQs = safeJson(questionRow.child_questions_json, []);
      const validChildIds = new Set(childQs.map((c) => String(c.id)));
      for (const ch of childEntries) {
        if (!ch || !ch.child_question_id) continue;
        const cId = String(ch.child_question_id).trim();
        if (questionRow.question_type === 'QUESTION_GROUP' && validChildIds.size > 0 && !validChildIds.has(cId)) {
          fail(422, 'INVALID_CHILD_QUESTION_ID', `Câu hỏi con "${cId}" không tồn tại trong câu chùm.`);
        }
        if (!ch.primary_kc_id && !ch.primary_kc_stable_key) {
          await db
            .prepare(
              `DELETE FROM knowledge_mappings
               WHERE deployment_key = ? AND tenant_key = ? AND course_id = ? AND profile_version_id = ?
                 AND target_type = 'QUESTION_CHILD' AND target_id = ? AND child_question_id = ?`
            )
            .run(scope.deploymentKey, scope.tenantKey, questionRow.course_id, cfg.profile_version.id, questionRow.id, cId);
          continue;
        }
        const { primary, relIds, relKeys } = validateKcSelections({
          primaryKcId: ch.primary_kc_id,
          primaryKcStableKey: ch.primary_kc_stable_key,
          relatedKcIds: ch.related_kc_ids || [],
          kcById,
          kcByKey,
          allowedKeys,
        });
        const childOwnDims = validateAndCleanDimensions(ch.dimensions || {}, schemaDims);
        const mergedDims = { ...parentDims, ...childOwnDims };
        await upsertOneMappingRow(db, {
          scope,
          courseId: questionRow.course_id,
          profileId: cfg.profile.id,
          profileVersionId: cfg.profile_version.id,
          taxonomyId: cfg.taxonomy.id,
          targetType: 'QUESTION_CHILD',
          targetId: questionRow.id,
          childQuestionId: cId,
          contentVersion: contentVer,
          primary,
          relIds,
          relKeys,
          dimensions: mergedDims,
          mappingSource: source,
          confirmationStatus: confirm,
          userId: user.id,
        });
      }
    }
  });

  return await getQuestionKnowledgeMapping(db, scope, questionRow);
}

export async function bulkUpsertQuestionKnowledgeMappings(db, scope, user, courseId, body) {
  const ids = Array.isArray(body?.question_ids) ? [...new Set(body.question_ids.map(String))].slice(0, 100) : [];
  if (ids.length === 0) fail(422, 'QUESTION_IDS_REQUIRED', 'Cần chọn ít nhất 1 câu hỏi để gắn kiến thức.');
  const { cfg, kcById, kcByKey, allowedKeys } = await resolveTargetConfigForCourse(db, scope, courseId, body?.curriculum_id || null);
  const { primary, relIds, relKeys } = validateKcSelections({
    primaryKcId: body?.primary_kc_id,
    primaryKcStableKey: body?.primary_kc_stable_key,
    relatedKcIds: body?.related_kc_ids || [],
    kcById,
    kcByKey,
    allowedKeys,
  });
  const dims = validateAndCleanDimensions(body?.dimensions || {}, cfg.profile_version.dimensions_schema || []);
  const ph = ids.map(() => '?').join(',');
  const qRows = await db
    .prepare(`SELECT id, course_id, question_type, current_version FROM question_bank_items WHERE id IN (${ph}) AND course_id = ? AND deleted_at IS NULL`)
    .all(...ids, courseId);
  if (qRows.length === 0) fail(404, 'QUESTIONS_NOT_FOUND', 'Không tìm thấy câu hỏi hợp lệ trong môn học.');

  await tx(db, async () => {
    for (const q of qRows) {
      await upsertOneMappingRow(db, {
        scope,
        courseId,
        profileId: cfg.profile.id,
        profileVersionId: cfg.profile_version.id,
        taxonomyId: cfg.taxonomy.id,
        targetType: 'QUESTION',
        targetId: q.id,
        childQuestionId: '',
        contentVersion: Number(q.current_version || 1),
        primary,
        relIds,
        relKeys,
        dimensions: dims,
        mappingSource: 'BULK',
        confirmationStatus: 'CONFIRMED',
        userId: user.id,
      });
    }
  });
  return { updated_count: qRows.length, primary_kc_id: primary.id, primary_kc_stable_key: primary.stable_key, profile_version_id: cfg.profile_version.id };
}

export async function getLessonKnowledgeMapping(db, scope, courseId, lessonId) {
  const cfg = await resolveEffectiveLiConfig(db, { deploymentKey: scope.deploymentKey, tenantKey: scope.tenantKey, courseId });
  if (!cfg.enabled || !cfg.profile_version) {
    return { lesson_id: lessonId, li_enabled: false, effective_config: cfg, mapping: null, mappings: [] };
  }
  const row = await db
    .prepare(
      `SELECT * FROM knowledge_mappings
       WHERE deployment_key = ? AND tenant_key = ? AND course_id = ? AND profile_version_id = ?
         AND target_type = 'LESSON' AND target_id = ?`
    )
    .get(scope.deploymentKey, scope.tenantKey, courseId, cfg.profile_version.id, lessonId);
  const parsed = parseMappingRow(row);
  return {
    lesson_id: lessonId,
    li_enabled: true,
    effective_config: cfg,
    profile_id: cfg.profile.id,
    profile_version_id: cfg.profile_version.id,
    mapping: parsed,
    mappings: parsed ? [parsed] : [],
  };
}

export async function upsertLessonKnowledgeMapping(db, scope, user, courseId, lessonId, body) {
  const { cfg, kcById, kcByKey, allowedKeys } = await resolveTargetConfigForCourse(db, scope, courseId, body?.curriculum_id || null);
  const kcIdsList = Array.isArray(body?.kc_ids) ? body.kc_ids.filter(Boolean).map(String) : null;
  const primaryKcId = body?.primary_kc_id || (kcIdsList && kcIdsList.length > 0 ? kcIdsList[0] : null);
  const relatedKcIds = Array.isArray(body?.related_kc_ids)
    ? body.related_kc_ids
    : kcIdsList && kcIdsList.length > 1
      ? kcIdsList.slice(1)
      : [];

  if (!primaryKcId && !body?.primary_kc_stable_key) {
    await db
      .prepare(
        `DELETE FROM knowledge_mappings
         WHERE deployment_key = ? AND tenant_key = ? AND course_id = ? AND profile_version_id = ?
           AND target_type = 'LESSON' AND target_id = ?`
      )
      .run(scope.deploymentKey, scope.tenantKey, courseId, cfg.profile_version.id, lessonId);
    return await getLessonKnowledgeMapping(db, scope, courseId, lessonId);
  }
  const { primary, relIds, relKeys } = validateKcSelections({
    primaryKcId,
    primaryKcStableKey: body?.primary_kc_stable_key,
    relatedKcIds,
    kcById,
    kcByKey,
    allowedKeys,
  });
  const dims = validateAndCleanDimensions(body?.dimensions || {}, cfg.profile_version.dimensions_schema || []);
  await upsertOneMappingRow(db, {
    scope,
    courseId,
    profileId: cfg.profile.id,
    profileVersionId: cfg.profile_version.id,
    taxonomyId: cfg.taxonomy.id,
    targetType: 'LESSON',
    targetId: lessonId,
    childQuestionId: '',
    contentVersion: 1,
    primary,
    relIds,
    relKeys,
    dimensions: dims,
    mappingSource: 'MANUAL',
    confirmationStatus: 'CONFIRMED',
    userId: user.id,
  });
  return await getLessonKnowledgeMapping(db, scope, courseId, lessonId);
}

/**
 * Tạo snapshot ánh xạ kiến thức (`li_snapshot`) đóng gói vào đề thi / bộ đề / bài giảng.
 * Chỉ dùng các ánh xạ CONFIRMED khớp với phiên bản cấu hình hiệu lực của môn.
 */
export async function buildQuestionLiSnapshot(db, scope, questionRow, effectiveConfig = null) {
  if (!questionRow?.id || !questionRow?.course_id) return null;
  const cfg =
    effectiveConfig ||
    (await resolveEffectiveLiConfig(db, {
      deploymentKey: scope.deploymentKey,
      tenantKey: scope.tenantKey,
      courseId: questionRow.course_id,
    }));
  if (!cfg?.enabled || !cfg?.profile_version || !cfg?.taxonomy) return null;

  const rows = await db
    .prepare(
      `SELECT * FROM knowledge_mappings
       WHERE deployment_key = ? AND tenant_key = ? AND course_id = ? AND profile_version_id = ?
         AND target_id = ? AND target_type IN ('QUESTION', 'QUESTION_CHILD') AND confirmation_status = 'CONFIRMED'`
    )
    .all(scope.deploymentKey, scope.tenantKey, questionRow.course_id, cfg.profile_version.id, questionRow.id);

  let parentMap = null;
  const childMaps = {};
  for (const r of rows) {
    const p = parseMappingRow(r);
    if (r.target_type === 'QUESTION') parentMap = p;
    else if (r.target_type === 'QUESTION_CHILD' && r.child_question_id) {
      childMaps[r.child_question_id] = {
        mapping_version: p.mapping_version,
        primary_kc_id: p.primary_kc_id,
        primary_kc_stable_key: p.primary_kc_stable_key,
        related_kc_ids: p.related_kc_ids,
        dimensions: p.dimensions,
      };
    }
  }
  if (!parentMap && Object.keys(childMaps).length === 0) {
    return {
      profile_id: cfg.profile.id,
      profile_version_id: cfg.profile_version.id,
      taxonomy_id: cfg.taxonomy.id,
      question_version: Number(questionRow.current_version || 1),
      difficulty: questionRow.difficulty || 'MEDIUM',
      bloom_level: questionRow.bloom_level || null,
      mapping_version: null,
      primary_kc_id: null,
      primary_kc_stable_key: null,
      related_kc_ids: [],
      dimensions: {},
      children: {},
    };
  }
  return {
    profile_id: cfg.profile.id,
    profile_version_id: cfg.profile_version.id,
    taxonomy_id: cfg.taxonomy.id,
    question_version: Number(questionRow.current_version || 1),
    difficulty: questionRow.difficulty || 'MEDIUM',
    bloom_level: questionRow.bloom_level || null,
    mapping_version: parentMap?.mapping_version || Object.values(childMaps)[0]?.mapping_version || 1,
    primary_kc_id: parentMap?.primary_kc_id || null,
    primary_kc_stable_key: parentMap?.primary_kc_stable_key || null,
    related_kc_ids: parentMap?.related_kc_ids || [],
    dimensions: parentMap?.dimensions || {},
    children: childMaps,
  };
}

export async function getCourseMappingSummaryMap(db, scope, courseId, questionIds = []) {
  const cfg = await resolveEffectiveLiConfig(db, { deploymentKey: scope.deploymentKey, tenantKey: scope.tenantKey, courseId });
  if (!cfg.enabled || !cfg.profile_version || !questionIds.length) {
    return { li_enabled: Boolean(cfg.enabled), byQuestionId: new Map() };
  }
  const ph = questionIds.map(() => '?').join(',');
  const rows = await db
    .prepare(
      `SELECT km.*, kc.code AS kc_code, kc.display_name AS kc_name
       FROM knowledge_mappings km
       JOIN knowledge_components kc ON kc.id = km.primary_kc_id
       WHERE km.deployment_key = ? AND km.tenant_key = ? AND km.course_id = ? AND km.profile_version_id = ?
         AND km.target_type IN ('QUESTION', 'QUESTION_CHILD') AND km.target_id IN (${ph})`
    )
    .all(scope.deploymentKey, scope.tenantKey, courseId, cfg.profile_version.id, ...questionIds);

  const byQuestionId = new Map();
  for (const r of rows) {
    const cur = byQuestionId.get(r.target_id) || { mapped: false, primary_kc_id: null, primary_kc_code: null, primary_kc_name: null, dimensions: {}, child_mapped_count: 0 };
    if (r.target_type === 'QUESTION') {
      cur.mapped = true;
      cur.primary_kc_id = r.primary_kc_id;
      cur.primary_kc_code = r.kc_code;
      cur.primary_kc_name = r.kc_name;
      cur.dimensions = safeJson(r.dimensions_json, {});
    } else {
      cur.mapped = true;
      cur.child_mapped_count += 1;
    }
    byQuestionId.set(r.target_id, cur);
  }
  return { li_enabled: true, byQuestionId };
}

export async function getCourseMappingCoverage(db, scope, courseId) {
  const cfg = await resolveEffectiveLiConfig(db, { deploymentKey: scope.deploymentKey, tenantKey: scope.tenantKey, courseId });
  const totalQ = Number(
    (await db.prepare('SELECT COUNT(*) AS n FROM question_bank_items WHERE course_id = ? AND deleted_at IS NULL').get(courseId))?.n || 0
  );
  const totalLessons = Number(
    (
      await db
        .prepare(
          `SELECT COUNT(*) AS n FROM lessons l
           JOIN chapters ch ON ch.id = l.chapter_id
           WHERE ch.course_id = ? AND COALESCE(l.publish_status,'DRAFT') <> 'ARCHIVED'`
        )
        .get(courseId)
    )?.n || 0
  );
  if (!cfg.enabled || !cfg.profile_version) {
    return {
      li_enabled: false,
      profile_version_id: null,
      total_questions: totalQ,
      mapped_questions: 0,
      coverage_pct: 0,
      total_lessons: totalLessons,
      mapped_lessons: 0,
      unmapped_interactions: 0,
      questions: { total: totalQ, mapped: 0, unmapped: totalQ, coverage_pct: 0 },
      lessons: { total: totalLessons, mapped: 0, coverage_pct: 0 },
    };
  }
  const mappedQ = Number(
    (
      await db
        .prepare(
          `SELECT COUNT(DISTINCT km.target_id) AS n
           FROM knowledge_mappings km
           JOIN question_bank_items qb ON qb.id = km.target_id AND qb.deleted_at IS NULL
           WHERE km.deployment_key = ? AND km.tenant_key = ? AND km.course_id = ? AND km.profile_version_id = ?
             AND km.target_type IN ('QUESTION', 'QUESTION_CHILD')`
        )
        .get(scope.deploymentKey, scope.tenantKey, courseId, cfg.profile_version.id)
    )?.n || 0
  );
  const mappedLessons = Number(
    (
      await db
        .prepare(
          `SELECT COUNT(DISTINCT km.target_id) AS n
           FROM knowledge_mappings km
           JOIN lessons l ON l.id = km.target_id
           JOIN chapters ch ON ch.id = l.chapter_id AND ch.course_id = km.course_id
           WHERE km.deployment_key = ? AND km.tenant_key = ? AND km.course_id = ? AND km.profile_version_id = ?
             AND km.target_type = 'LESSON'`
        )
        .get(scope.deploymentKey, scope.tenantKey, courseId, cfg.profile_version.id)
    )?.n || 0
  );
  const unmappedInteractions = Number(
    (
      await db
        .prepare(
          `SELECT COUNT(*) AS n FROM learning_interactions
           WHERE deployment_key = ? AND tenant_key = ? AND course_id = ? AND is_effective_revision = 1 AND mapping_status = 'UNMAPPED'`
        )
        .get(scope.deploymentKey, scope.tenantKey, courseId)
    )?.n || 0
  );
  const qPct = totalQ > 0 ? Math.round((mappedQ / totalQ) * 1000) / 10 : 0;
  const lPct = totalLessons > 0 ? Math.round((mappedLessons / totalLessons) * 1000) / 10 : 0;
  return {
    li_enabled: true,
    profile_version_id: cfg.profile_version.id,
    total_questions: totalQ,
    mapped_questions: mappedQ,
    coverage_pct: qPct,
    total_lessons: totalLessons,
    mapped_lessons: mappedLessons,
    unmapped_interactions: unmappedInteractions,
    questions: {
      total: totalQ,
      mapped: mappedQ,
      unmapped: Math.max(0, totalQ - mappedQ),
      coverage_pct: qPct,
    },
    lessons: {
      total: totalLessons,
      mapped: mappedLessons,
      coverage_pct: lPct,
    },
  };
}

export async function exportCourseKnowledgeMappings(db, scope, courseId) {
  const cfg = await resolveEffectiveLiConfig(db, { deploymentKey: scope.deploymentKey, tenantKey: scope.tenantKey, courseId });
  if (!cfg.enabled || !cfg.profile_version) {
    return { course_id: courseId, profile_version_id: null, items: [] };
  }
  const rows = await db
    .prepare(
      `SELECT * FROM knowledge_mappings
       WHERE deployment_key = ? AND tenant_key = ? AND course_id = ? AND profile_version_id = ?
       ORDER BY target_type ASC, target_id ASC, child_question_id ASC`
    )
    .all(scope.deploymentKey, scope.tenantKey, courseId, cfg.profile_version.id);
  return {
    course_id: courseId,
    profile_id: cfg.profile.id,
    profile_code: cfg.profile.code,
    profile_version_id: cfg.profile_version.id,
    taxonomy_id: cfg.taxonomy.id,
    exported_at: nowIso(),
    items: rows.map(parseMappingRow),
  };
}

export async function importCourseKnowledgeMappings(db, scope, user, courseId, body) {
  const items = Array.isArray(body?.items) ? body.items.slice(0, 500) : [];
  if (!items.length) fail(422, 'VALIDATION_ERROR', 'Danh sách ánh xạ import rỗng.');
  const { cfg, kcById, kcByKey, allowedKeys } = await resolveTargetConfigForCourse(db, scope, courseId);
  const schemaDims = cfg.profile_version.dimensions_schema || [];
  let imported = 0;
  let skipped = 0;
  const errors = [];

  await tx(db, async () => {
    for (let idx = 0; idx < items.length; idx += 1) {
      const it = items[idx];
      if (!it || !it.target_type || !it.target_id) {
        skipped += 1;
        errors.push({ index: idx, reason: 'MISSING_TARGET' });
        continue;
      }
      const targetType = oneOf(it, 'target_type', ['QUESTION', 'QUESTION_CHILD', 'LESSON'], { required: true });
      const targetId = String(it.target_id).trim();
      if (targetType === 'LESSON') {
        const lesRow = await db
          .prepare('SELECT l.id FROM lessons l JOIN chapters ch ON ch.id = l.chapter_id WHERE l.id = ? AND ch.course_id = ?')
          .get(targetId, courseId);
        if (!lesRow) {
          skipped += 1;
          errors.push({ index: idx, target_id: targetId, reason: 'LESSON_NOT_IN_COURSE' });
          continue;
        }
      } else {
        const qbRow = await db
          .prepare('SELECT id FROM question_bank_items WHERE id = ? AND course_id = ? AND deleted_at IS NULL')
          .get(targetId, courseId);
        if (!qbRow) {
          skipped += 1;
          errors.push({ index: idx, target_id: targetId, reason: 'QUESTION_NOT_IN_COURSE' });
          continue;
        }
      }
      const { primary, relIds, relKeys } = validateKcSelections({
        primaryKcId: it.primary_kc_id,
        primaryKcStableKey: it.primary_kc_stable_key,
        relatedKcIds: it.related_kc_ids || it.related_kc_stable_keys || [],
        kcById,
        kcByKey,
        allowedKeys,
      });
      const dims = validateAndCleanDimensions(it.dimensions || {}, schemaDims);
      await upsertOneMappingRow(db, {
        scope,
        courseId,
        profileId: cfg.profile.id,
        profileVersionId: cfg.profile_version.id,
        taxonomyId: cfg.taxonomy.id,
        targetType,
        targetId,
        childQuestionId: targetType === 'QUESTION_CHILD' ? String(it.child_question_id || '') : '',
        contentVersion: Number(it.target_content_version || 1),
        primary,
        relIds,
        relKeys,
        dimensions: dims,
        mappingSource: 'IMPORT',
        confirmationStatus: 'CONFIRMED',
        userId: user.id,
      });
      imported += 1;
    }
  });
  return { imported_count: imported, skipped_count: skipped, errors, profile_version_id: cfg.profile_version.id };
}

/**
 * Chỉ backfill các tương tác UNMAPPED khi xác định được ánh xạ CONFIRMED khớp
 * chính xác profile_version_id, target_id/child_question_id và target_content_version.
 * Ghi nhận revision mới theo cơ chế append-only.
 */
export async function backfillUnmappedInteractions(db, scope, user, { courseId, classId = null }) {
  let sql = `
    SELECT * FROM learning_interactions
    WHERE deployment_key = ? AND tenant_key = ? AND course_id = ?
      AND is_effective_revision = 1 AND mapping_status = 'UNMAPPED'
      AND bank_question_id IS NOT NULL
  `;
  const params = [scope.deploymentKey, scope.tenantKey, courseId];
  if (classId) {
    sql += ' AND subject_class_id = ?';
    params.push(classId);
  }
  const rows = await db.prepare(sql).all(...params);
  let updated = 0;
  let skippedVersionMismatch = 0;
  const now = nowIso();
  const affectedPairs = new Map();

  await tx(db, async () => {
    for (const row of rows) {
      const targetType = row.child_question_id ? 'QUESTION_CHILD' : 'QUESTION';
      const mapRow = await db
        .prepare(
          `SELECT * FROM knowledge_mappings
           WHERE deployment_key = ? AND tenant_key = ? AND course_id = ? AND profile_version_id = ?
             AND target_type = ? AND target_id = ? AND child_question_id = ? AND confirmation_status = 'CONFIRMED'`
        )
        .get(
          scope.deploymentKey,
          scope.tenantKey,
          row.course_id,
          row.profile_version_id,
          targetType,
          row.bank_question_id,
          row.child_question_id || ''
        );
      if (!mapRow) continue;
      // Kiểm tra phiên bản nội dung câu hỏi khớp nếu dữ liệu gốc có lưu question_version
      if (row.question_version !== null && row.question_version !== undefined && Number(row.question_version) !== Number(mapRow.target_content_version)) {
        skippedVersionMismatch += 1;
        continue;
      }

      const verRow = row.profile_version_id
        ? await db.prepare('SELECT evidence_policy_json FROM mastery_profile_versions WHERE id = ?').get(row.profile_version_id)
        : null;
      const evPolicy = safeJson(verRow?.evidence_policy_json, {});
      const acceptedSrc = Array.isArray(evPolicy?.accepted_source_types) ? evPolicy.accepted_source_types : [];
      const newId = `li_${crypto.randomBytes(6).toString('hex')}`;
      const nextRev = Number(row.grading_revision || 1) + 1;
      let newEligibility;
      if (row.grading_status === 'UNGRADED') {
        newEligibility = 'EXCLUDED_UNGRADED';
      } else if (row.response_status === 'SKIPPED' && row.is_correct === null) {
        newEligibility = 'EXCLUDED_SKIPPED';
      } else if (acceptedSrc.length > 0 && !acceptedSrc.includes(row.source_type)) {
        newEligibility = 'EXCLUDED_SOURCE';
      } else if (Number(row.answer_revealed || 0) === 1 && evPolicy?.exclude_after_answer_revealed !== false) {
        newEligibility = 'EXCLUDED_REVEALED';
      } else if (Number(row.hint_count || 0) > 0 && evPolicy?.exclude_with_hint !== false) {
        newEligibility = 'EXCLUDED_HINT';
      } else if (Number(row.attempt_number || 1) > 1 && evPolicy?.exclude_retries === true) {
        newEligibility = 'EXCLUDED_RETRY';
      } else {
        newEligibility = 'ELIGIBLE';
      }

      await db
        .prepare(
          `UPDATE learning_interactions
           SET is_effective_revision = 0, grading_status = 'SUPERSEDED', superseded_by_interaction_id = ?
           WHERE id = ?`
        )
        .run(newId, row.id);

      await db
        .prepare(
          `INSERT INTO learning_interactions (
             id, schema_version, deployment_key, tenant_key, idempotency_key,
             root_interaction_id, supersedes_interaction_id, superseded_by_interaction_id,
             grading_revision, is_effective_revision, revision_reason,
             student_id, department_id, cohort_id, curriculum_id, curriculum_version_id,
             course_id, course_version_id, subject_class_id, class_config_snapshot_id,
             profile_id, profile_version_id, taxonomy_id,
             source_type, assessment_id, attempt_id, attempt_number, question_id, bank_question_id,
             question_version, bundle_id, child_question_id, content_snapshot_id,
             mapping_status, primary_kc_id, primary_kc_stable_key, related_kc_ids_json, mapping_version, mapping_snapshot_json,
             dimensions_json, evidence_type, response_status, grading_status, policy_eligibility,
             is_correct, earned_points, max_points, rubric_results_json,
             difficulty, bloom_level, response_time_ms, answer_revealed, hint_count,
             sequence_index, sequence_source, data_origin, occurred_at, recorded_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'MAPPED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          newId,
          row.schema_version,
          row.deployment_key,
          row.tenant_key,
          `${row.deployment_key}:${row.tenant_key}:${row.root_interaction_id}:rev${nextRev}`,
          row.root_interaction_id,
          row.id,
          nextRev,
          `BACKFILL_CONFIRMED_MAPPING:${user.id}`,
          row.student_id,
          row.department_id,
          row.cohort_id,
          row.curriculum_id,
          row.curriculum_version_id,
          row.course_id,
          row.course_version_id,
          row.subject_class_id,
          row.class_config_snapshot_id,
          row.profile_id,
          row.profile_version_id,
          row.taxonomy_id,
          row.source_type,
          row.assessment_id,
          row.attempt_id,
          row.attempt_number,
          row.question_id,
          row.bank_question_id,
          row.question_version,
          row.bundle_id,
          row.child_question_id,
          row.content_snapshot_id,
          mapRow.primary_kc_id,
          mapRow.primary_kc_stable_key,
          mapRow.related_kc_ids_json,
          mapRow.mapping_version,
          JSON.stringify({ map_id: mapRow.id, confirmation_status: mapRow.confirmation_status, version: mapRow.mapping_version }),
          mapRow.dimensions_json || row.dimensions_json,
          row.evidence_type,
          row.response_status,
          row.grading_status,
          newEligibility,
          row.is_correct,
          row.earned_points,
          row.max_points,
          row.rubric_results_json,
          row.difficulty,
          row.bloom_level,
          row.response_time_ms,
          row.answer_revealed,
          row.hint_count,
          row.sequence_index,
          row.sequence_source,
          row.data_origin,
          row.occurred_at,
          now
        );

      await db
        .prepare(
          `INSERT INTO mastery_processing_jobs (
             id, deployment_key, tenant_key, idempotency_key, job_type, sequence_key,
             student_id, subject_class_id, profile_id, profile_version_id, interaction_id,
             payload_json, status, next_run_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, 'BACKFILL_APPLIED', ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)
           ON CONFLICT (idempotency_key) DO NOTHING`
        )
        .run(
          `mpj_${crypto.randomBytes(6).toString('hex')}`,
          row.deployment_key,
          row.tenant_key,
          `job:backfill:${newId}`,
          `${row.deployment_key}:${row.tenant_key}:${row.student_id}:${row.profile_id}`,
          row.student_id,
          row.subject_class_id,
          row.profile_id,
          row.profile_version_id,
          newId,
          JSON.stringify({ old_interaction_id: row.id, new_interaction_id: newId }),
          now,
          now,
          now
        );
      updated += 1;
      if (row.student_id && row.profile_id) {
        affectedPairs.set(`${row.student_id}:${row.profile_id}`, {
          studentId: row.student_id,
          profileId: row.profile_id,
        });
      }
    }
  });

  for (const pair of affectedPairs.values()) {
    await drainStudentOutboxSafely(db, scope, pair);
  }

  return { backfilled_count: updated, skipped_version_mismatch: skippedVersionMismatch };
}
