/**
 * Learning Intelligence — Config Resolver 5 cấp (SYSTEM -> TENANT -> CURRICULUM -> COURSE -> CLASS)
 * và quản lý Effective Configuration Snapshot cố định theo Lớp môn học (`class_li_config_snapshots`).
 *
 * Nguyên tắc bảo mật & vận hành bắt buộc (§5):
 *  - Tính theo ngữ cảnh thực tế `(deployment_key, tenant_key, curriculum_id, course_id, subject_class_id)`.
 *  - Cấp dưới KHÔNG ĐƯỢC ghi đè giới hạn bắt buộc (`mandatory_locks`) từ cấp trên.
 *  - Tắt khẩn cấp (`emergency_disabled = 1`) hoặc thu hồi quyền (`REVOKED` / `SUSPENDED`) ở cấp trên
 *    có hiệu lực NGAY LẬP TỨC, kể cả đối với lớp đã có snapshot cố định.
 */

import crypto from 'node:crypto';
import { fail, nowIso, oneOf, tx } from '../http.mjs';
import { safeJson } from '../scope.mjs';
import { appCache } from '../../common/cache.mjs';
import { parseKcRow, parseProfileVersionRow, parseTaxonomyRow } from './taxonomyAndProfileService.mjs';

const SCOPE_ORDER = ['SYSTEM', 'TENANT', 'CURRICULUM', 'COURSE', 'CLASS'];

const DEFAULT_FLAGS = {
  enable_diagnostic: true,
  enable_recommendations: true,
  enable_student_view: true,
};

function parseBindingRow(row) {
  if (!row) return null;
  const enabledBool = row.enabled === null || row.enabled === undefined ? null : Number(row.enabled) === 1;
  const diagBool = row.enable_diagnostic === null || row.enable_diagnostic === undefined ? null : Number(row.enable_diagnostic) === 1;
  const recBool =
    row.enable_recommendations === null || row.enable_recommendations === undefined ? null : Number(row.enable_recommendations) === 1;
  const studBool =
    row.enable_student_view === null || row.enable_student_view === undefined ? null : Number(row.enable_student_view) === 1;
  return {
    id: row.id,
    scope_type: row.scope_type,
    scope_id: row.scope_id,
    mode: row.mode,
    inheritance_mode: row.mode,
    enabled: enabledBool,
    li_enabled: enabledBool,
    emergency_disabled: Number(row.emergency_disabled || 0) === 1,
    mandatory_locks: safeJson(row.mandatory_locks_json, {}),
    profile_id: row.profile_id || null,
    profile_version_id: row.profile_version_id || null,
    enabled_kc_stable_keys: safeJson(row.enabled_kc_stable_keys_json, []),
    evidence_sources: safeJson(row.evidence_sources_json, []),
    enable_diagnostic: diagBool,
    placement_enabled: diagBool,
    enable_recommendations: recBool,
    recommendation_enabled: recBool,
    enable_student_view: studBool,
    student_visibility_enabled: studBool,
    updated_at: row.updated_at,
  };
}

function parseSnapshotRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    subject_class_id: row.subject_class_id,
    cohort_id: row.cohort_id || null,
    curriculum_id: row.curriculum_id || null,
    curriculum_version_id: row.curriculum_version_id || null,
    course_id: row.course_id,
    course_version_id: row.course_version_id || null,
    snapshot_number: Number(row.snapshot_number || 1),
    is_active: Number(row.is_active) === 1,
    enabled: Number(row.enabled) === 1,
    profile_id: row.profile_id || null,
    profile_version_id: row.profile_version_id || null,
    taxonomy_id: row.taxonomy_id || null,
    taxonomy_version_label: row.taxonomy_version_label || null,
    effective_config: safeJson(row.effective_config_json, {}),
    provenance: safeJson(row.provenance_json, {}),
    upgraded_from_snapshot_id: row.upgraded_from_snapshot_id || null,
    upgrade_reason: row.upgrade_reason || '',
    pinned_at: row.pinned_at,
  };
}

async function resolveProfileVersionPair(db, profileId, profileVersionId) {
  if (!profileId && !profileVersionId) return { profile: null, profileVersion: null, taxonomy: null };
  const ver = profileVersionId
    ? await db.prepare('SELECT * FROM mastery_profile_versions WHERE id = ?').get(profileVersionId)
    : await db
        .prepare("SELECT * FROM mastery_profile_versions WHERE profile_id = ? AND status = 'PUBLISHED' ORDER BY version_number DESC LIMIT 1")
        .get(profileId);
  const resolvedVer =
    ver || (profileId ? await db.prepare('SELECT * FROM mastery_profile_versions WHERE profile_id = ? ORDER BY version_number DESC LIMIT 1').get(profileId) : null);
  const prof = await db.prepare('SELECT * FROM mastery_profiles WHERE id = ?').get(profileId || resolvedVer?.profile_id || '');
  const tax = resolvedVer?.taxonomy_id ? await db.prepare('SELECT * FROM knowledge_taxonomies WHERE id = ?').get(resolvedVer.taxonomy_id) : null;
  const kcRows = tax
    ? await db.prepare("SELECT * FROM knowledge_components WHERE taxonomy_id = ? AND status = 'ACTIVE' ORDER BY level_depth ASC, sort_order ASC, code ASC").all(tax.id)
    : [];
  const parsedTax = parseTaxonomyRow(tax);
  if (parsedTax) parsedTax.components = kcRows.map(parseKcRow);
  return {
    profile: prof || null,
    profileVersion: parseProfileVersionRow(resolvedVer),
    taxonomy: parsedTax,
  };
}

async function checkProfileEntitlementAllowed(db, { deploymentKey, tenantKey, profileRow }) {
  if (!profileRow) return { allowed: false, reason: 'PROFILE_NOT_SELECTED' };
  if (profileRow.status === 'ARCHIVED') return { allowed: false, reason: 'PROFILE_ARCHIVED' };
  const ent = await db
    .prepare('SELECT * FROM mastery_profile_entitlements WHERE deployment_key = ? AND tenant_key = ? AND profile_id = ?')
    .get(deploymentKey, tenantKey, profileRow.id);
  if (ent && ['REVOKED', 'SUSPENDED'].includes(ent.entitlement_status)) {
    return { allowed: false, reason: `ENTITLEMENT_${ent.entitlement_status}`, entitlement: ent };
  }
  if (profileRow.distribution_scope === 'OWNER_ONLY' && profileRow.owner_tenant_key !== tenantKey) {
    return { allowed: false, reason: 'ENTITLEMENT_OWNER_ONLY', entitlement: ent || null };
  }
  if (profileRow.distribution_scope === 'ENTITLED_ONLY' && (!ent || ent.entitlement_status !== 'GRANTED')) {
    return { allowed: false, reason: 'ENTITLEMENT_REQUIRED', entitlement: ent || null };
  }
  return { allowed: true, reason: null, entitlement: ent || null };
}

export async function resolveEffectiveLiConfig(
  db,
  { deploymentKey, tenantKey, curriculumId = null, courseId = null, classId = null, ignoreSnapshot = false }
) {
  if (!ignoreSnapshot) {
    const cacheScope = `${deploymentKey}:${tenantKey}:${curriculumId || ''}:${courseId || ''}:${classId || ''}`;
    const cached = appCache.get(appCache.makeKey(db, 'li_cfg', cacheScope));
    if (cached !== undefined) return cached;
  }
  const loader = async () => {
    let resolvedCourseId = courseId || null;
    let resolvedCurriculumId = curriculumId || null;
    let resolvedCohortId = null;
    let resolvedCurriculumVersionId = null;
    let resolvedCourseVersionId = null;

    if (classId) {
      const cls = await db
        .prepare('SELECT id, course_id, cohort_id, curriculum_version_id, course_version_id FROM subject_classes WHERE id = ?')
        .get(classId);
      if (cls) {
        resolvedCourseId = resolvedCourseId || cls.course_id;
        resolvedCohortId = cls.cohort_id || null;
        resolvedCurriculumVersionId = cls.curriculum_version_id || null;
        resolvedCourseVersionId = cls.course_version_id || null;
        if (!resolvedCurriculumId && cls.cohort_id) {
          const coh = await db.prepare('SELECT curriculum_id, curriculum_version_id FROM program_cohorts WHERE id = ?').get(cls.cohort_id);
          if (coh) {
            resolvedCurriculumId = coh.curriculum_id || null;
            resolvedCurriculumVersionId = resolvedCurriculumVersionId || coh.curriculum_version_id || null;
          }
        }
        if (!resolvedCurriculumId && cls.curriculum_version_id) {
          const cv = await db.prepare('SELECT curriculum_id FROM curriculum_versions WHERE id = ?').get(cls.curriculum_version_id);
          if (cv) resolvedCurriculumId = cv.curriculum_id || null;
        }
      }
    }

    // Detect all curricula containing this course (critical for multi-curriculum disambiguation)
    const courseCurricula = resolvedCourseId
      ? await db
          .prepare(
            `SELECT DISTINCT cu.id AS curriculum_id, cu.code, cu.title
             FROM curriculum_subjects cs
             JOIN curricula cu ON cu.id = cs.curriculum_id
             WHERE cs.course_id = ?
             ORDER BY cu.code ASC`
          )
          .all(resolvedCourseId)
      : [];

    if (!resolvedCurriculumId && !classId && courseCurricula.length === 1) {
      resolvedCurriculumId = courseCurricula[0].curriculum_id;
    }

    // Load all applicable bindings along the hierarchy
    const targets = [
      ['SYSTEM', 'GLOBAL'],
      ['TENANT', tenantKey],
    ];
    if (resolvedCurriculumId) targets.push(['CURRICULUM', resolvedCurriculumId]);
    if (resolvedCourseId) targets.push(['COURSE', resolvedCourseId]);
    if (classId) targets.push(['CLASS', classId]);

    const bindingsByScope = {};
    for (const [st, sid] of targets) {
      const row = await db
        .prepare('SELECT * FROM mastery_config_bindings WHERE deployment_key = ? AND tenant_key = ? AND scope_type = ? AND scope_id = ?')
        .get(deploymentKey, tenantKey, st, sid);
      if (row) bindingsByScope[st] = parseBindingRow(row);
    }

    // Check mandatory upper-level kill switches FIRST (always override even snapshotted classes)
    const sysBinding = bindingsByScope.SYSTEM || null;
    const tenantBinding = bindingsByScope.TENANT || null;
    const upperEmergency = Boolean(sysBinding?.emergency_disabled || tenantBinding?.emergency_disabled);
    const upperForceDisabled = Boolean(
      sysBinding?.mandatory_locks?.force_disabled || tenantBinding?.mandatory_locks?.force_disabled
    );

    const lockedFields = {
      ...(sysBinding?.mandatory_locks || {}),
      ...(tenantBinding?.mandatory_locks || {}),
    };

    // Check active class snapshot if inspecting a class (unless bypassed during upgrade computation)
    const activeSnapshotRow = (classId && !ignoreSnapshot)
      ? await db
          .prepare('SELECT * FROM class_li_config_snapshots WHERE deployment_key = ? AND tenant_key = ? AND subject_class_id = ? AND is_active = 1 ORDER BY snapshot_number DESC LIMIT 1')
          .get(deploymentKey, tenantKey, classId)
      : null;
    const activeSnapshot = parseSnapshotRow(activeSnapshotRow);

    if (upperEmergency || upperForceDisabled) {
      return {
        deployment_key: deploymentKey,
        tenant_key: tenantKey,
        enabled: false,
        emergency_disabled: true,
        disable_reason: 'EMERGENCY_DISABLED',
        disabled_reason: 'EMERGENCY_DISABLED',
        disable_message: 'Tính năng Học tập thông minh đang tạm tắt từ cấu hình cấp hệ thống hoặc trung tâm.',
        is_snapshotted: Boolean(activeSnapshot),
        class_snapshot: activeSnapshot,
        context: {
          curriculum_id: resolvedCurriculumId,
          cohort_id: resolvedCohortId,
          course_id: resolvedCourseId,
          class_id: classId,
          multi_curriculum_contexts: courseCurricula,
          ambiguous_curricula: !resolvedCurriculumId && courseCurricula.length > 1,
        },
        bindings: bindingsByScope,
        chain: bindingsByScope,
        mandatory_locks: lockedFields,
        provenance: { source_scope: sysBinding?.emergency_disabled ? 'SYSTEM' : 'TENANT', source_id: sysBinding?.emergency_disabled ? 'GLOBAL' : tenantKey },
      };
    }

    // Check class explicit DISABLED binding even if snapshot exists
    const classBinding = bindingsByScope.CLASS || null;
    if (classBinding && (classBinding.mode === 'DISABLED' || classBinding.enabled === false)) {
      return {
        deployment_key: deploymentKey,
        tenant_key: tenantKey,
        enabled: false,
        disable_reason: 'CLASS_DISABLED',
        disabled_reason: 'CLASS_DISABLED',
        disable_message: 'Lớp môn học này đã tắt tính năng Học tập thông minh.',
        is_snapshotted: Boolean(activeSnapshot),
        class_snapshot: activeSnapshot,
        context: {
          curriculum_id: resolvedCurriculumId,
          cohort_id: resolvedCohortId,
          course_id: resolvedCourseId,
          class_id: classId,
          multi_curriculum_contexts: courseCurricula,
          ambiguous_curricula: false,
        },
        bindings: bindingsByScope,
        chain: bindingsByScope,
        mandatory_locks: lockedFields,
        provenance: { source_scope: 'CLASS', source_id: classId },
      };
    }

    // If class has an active pinned snapshot, honor pinned profile_version & policy while checking live entitlement & upper locks
    if (classId && activeSnapshot) {
      const snapCfg = activeSnapshot.effective_config || {};
      const { profile, profileVersion, taxonomy } = await resolveProfileVersionPair(
        db,
        activeSnapshot.profile_id,
        activeSnapshot.profile_version_id
      );
      if (activeSnapshot.enabled && profile) {
        const entCheck = await checkProfileEntitlementAllowed(db, { deploymentKey, tenantKey, profileRow: profile });
        if (!entCheck.allowed) {
          return {
            deployment_key: deploymentKey,
            tenant_key: tenantKey,
            enabled: false,
            emergency_disabled: false,
            disable_reason: entCheck.reason,
            disabled_reason: entCheck.reason,
            disable_message: 'Quyền sử dụng Hồ sơ đánh giá của lớp học đã bị thu hồi hoặc tạm ngưng.',
            is_snapshotted: true,
            class_snapshot: activeSnapshot,
            profile: { id: profile.id, code: profile.code, name: profile.name, domain_code: profile.domain_code, status: profile.status },
            profile_version: profileVersion,
            taxonomy,
            context: { curriculum_id: resolvedCurriculumId, cohort_id: resolvedCohortId, course_id: resolvedCourseId, class_id: classId, multi_curriculum_contexts: courseCurricula, ambiguous_curricula: false },
            bindings: bindingsByScope,
            chain: bindingsByScope,
            mandatory_locks: lockedFields,
            provenance: activeSnapshot.provenance || {},
          };
        }
      }

      const finalStudentView =
        lockedFields.force_disable_student_view === true
          ? false
          : (snapCfg.enable_student_view ?? DEFAULT_FLAGS.enable_student_view);
      const finalRecs =
        lockedFields.force_disable_recommendations === true
          ? false
          : (snapCfg.enable_recommendations ?? DEFAULT_FLAGS.enable_recommendations);

      // Check whether course now points to a newer published profile version so UI can offer explicit upgrade
      const latestCourseBinding = bindingsByScope.COURSE || bindingsByScope.CURRICULUM || null;
      const latestPublishedVerId =
        latestCourseBinding?.profile_version_id ||
        profile?.published_version_id ||
        null;
      const hasUpgradeAvailable = Boolean(
        latestPublishedVerId &&
        activeSnapshot.profile_version_id &&
        latestPublishedVerId !== activeSnapshot.profile_version_id
      );

      return {
        deployment_key: deploymentKey,
        tenant_key: tenantKey,
        enabled: activeSnapshot.enabled && Boolean(profileVersion),
        emergency_disabled: false,
        disable_reason: activeSnapshot.enabled ? null : 'SNAPSHOT_DISABLED',
        disabled_reason: activeSnapshot.enabled ? null : 'SNAPSHOT_DISABLED',
        is_snapshotted: true,
        has_upgrade_available: hasUpgradeAvailable,
        latest_available_profile_version_id: latestPublishedVerId,
        class_snapshot: activeSnapshot,
        profile: profile ? { id: profile.id, code: profile.code, name: profile.name, domain_code: profile.domain_code, status: profile.status, profile_kind: profile.profile_kind } : null,
        profile_version: profileVersion,
        taxonomy,
        enabled_kc_stable_keys: snapCfg.enabled_kc_stable_keys || profileVersion?.included_kc_stable_keys || [],
        kc_scope_ids: snapCfg.enabled_kc_stable_keys || profileVersion?.included_kc_stable_keys || [],
        evidence_sources: snapCfg.evidence_sources || profileVersion?.evidence_policy?.accepted_source_types || [],
        enable_diagnostic: snapCfg.enable_diagnostic ?? DEFAULT_FLAGS.enable_diagnostic,
        placement_enabled: snapCfg.enable_diagnostic ?? DEFAULT_FLAGS.enable_diagnostic,
        enable_recommendations: finalRecs,
        recommendation_enabled: finalRecs,
        enable_student_view: finalStudentView,
        student_visibility_enabled: finalStudentView,
        context: {
          curriculum_id: resolvedCurriculumId,
          cohort_id: resolvedCohortId,
          course_id: resolvedCourseId,
          class_id: classId,
          multi_curriculum_contexts: courseCurricula,
          ambiguous_curricula: false,
        },
        bindings: bindingsByScope,
        chain: bindingsByScope,
        mandatory_locks: lockedFields,
        provenance: { ...activeSnapshot.provenance, pinned_snapshot_id: activeSnapshot.id, pinned_snapshot_number: activeSnapshot.snapshot_number },
      };
    }

    // Walk inheritance hierarchy dynamically
    let enabled = false;
    let enabledProvenance = { scope_type: 'SYSTEM', scope_id: 'GLOBAL', mode: 'DEFAULT_OFF' };
    let profileId = null;
    let profileVersionId = null;
    let profileProvenance = null;
    let enabledKcKeys = null;
    let kcProvenance = null;
    let evidenceSources = null;
    let evProvenance = null;
    let enableDiagnostic = DEFAULT_FLAGS.enable_diagnostic;
    let enableRecommendations = DEFAULT_FLAGS.enable_recommendations;
    let enableStudentView = DEFAULT_FLAGS.enable_student_view;
    let activeMode = 'INHERIT';

    for (const scopeType of SCOPE_ORDER) {
      const b = bindingsByScope[scopeType];
      if (!b) continue;
      if (b.mode === 'DISABLED') {
        enabled = false;
        activeMode = 'DISABLED';
        enabledProvenance = { scope_type: scopeType, scope_id: b.scope_id, mode: 'DISABLED' };
        continue;
      }
      if (b.mode === 'INHERIT') {
        if (b.enabled !== null) {
          enabled = b.enabled;
          enabledProvenance = { scope_type: scopeType, scope_id: b.scope_id, mode: b.mode };
        }
        continue;
      }
      // CUSTOM override
      activeMode = scopeType === (classId ? 'CLASS' : courseId ? 'COURSE' : curriculumId ? 'CURRICULUM' : 'TENANT') ? 'CUSTOM' : 'INHERIT';
      if (b.enabled !== null) {
        enabled = b.enabled;
        enabledProvenance = { scope_type: scopeType, scope_id: b.scope_id, mode: 'CUSTOM' };
      }
      if (b.profile_id) {
        profileId = b.profile_id;
        profileVersionId = b.profile_version_id || null;
        profileProvenance = { scope_type: scopeType, scope_id: b.scope_id };
      }
      if (Array.isArray(b.enabled_kc_stable_keys) && b.enabled_kc_stable_keys.length > 0) {
        enabledKcKeys = b.enabled_kc_stable_keys;
        kcProvenance = { scope_type: scopeType, scope_id: b.scope_id };
      }
      if (Array.isArray(b.evidence_sources) && b.evidence_sources.length > 0) {
        evidenceSources = b.evidence_sources;
        evProvenance = { scope_type: scopeType, scope_id: b.scope_id };
      }
      if (b.enable_diagnostic !== null) enableDiagnostic = b.enable_diagnostic;
      if (b.enable_recommendations !== null) enableRecommendations = b.enable_recommendations;
      if (b.enable_student_view !== null) enableStudentView = b.enable_student_view;
    }

    if (lockedFields.force_disable_student_view === true) enableStudentView = false;
    if (lockedFields.force_disable_recommendations === true) enableRecommendations = false;

    const { profile, profileVersion, taxonomy } = await resolveProfileVersionPair(db, profileId, profileVersionId);
    let disableReason = enabled ? null : 'NOT_ENABLED';

    if (enabled) {
      if (!profile || !profileVersion) {
        enabled = false;
        disableReason = 'PROFILE_NOT_SELECTED';
      } else {
        const entCheck = await checkProfileEntitlementAllowed(db, { deploymentKey, tenantKey, profileRow: profile });
        if (!entCheck.allowed) {
          enabled = false;
          disableReason = entCheck.reason;
        }
      }
    }

    const finalKcs =
      enabledKcKeys && enabledKcKeys.length > 0
        ? enabledKcKeys
        : (profileVersion?.included_kc_stable_keys || []);
    const finalSources =
      evidenceSources && evidenceSources.length > 0
        ? evidenceSources
        : (profileVersion?.evidence_policy?.accepted_source_types || ['LESSON_QUIZ', 'VIDEO_QUIZ', 'ASSIGNMENT', 'EXAM']);

    return {
      deployment_key: deploymentKey,
      tenant_key: tenantKey,
      enabled,
      disable_reason: disableReason,
      disabled_reason: disableReason,
      emergency_disabled: false,
      disambiguation_required: !resolvedCurriculumId && courseCurricula.length > 1,
      multi_curriculum_candidates: courseCurricula,
      mode: activeMode,
      inheritance_mode: activeMode,
      source_level: enabledProvenance?.scope_type || null,
      is_snapshotted: false,
      class_snapshot: null,
      profile: profile ? { id: profile.id, code: profile.code, name: profile.name, domain_code: profile.domain_code, status: profile.status, profile_kind: profile.profile_kind, profile_type: profile.profile_kind } : null,
      profile_version: profileVersion,
      taxonomy,
      enabled_kc_stable_keys: finalKcs,
      kc_scope_ids: finalKcs,
      evidence_sources: finalSources,
      enable_diagnostic: enableDiagnostic,
      placement_enabled: enableDiagnostic,
      enable_recommendations: enableRecommendations,
      recommendation_enabled: enableRecommendations,
      enable_student_view: enableStudentView,
      student_visibility_enabled: enableStudentView,
      context: {
        curriculum_id: resolvedCurriculumId,
        cohort_id: resolvedCohortId,
        course_id: resolvedCourseId,
        class_id: classId,
        multi_curriculum_contexts: courseCurricula,
        ambiguous_curricula: !resolvedCurriculumId && courseCurricula.length > 1,
      },
      bindings: bindingsByScope,
      chain: bindingsByScope,
      mandatory_locks: lockedFields,
      provenance: {
        enabled_from: enabledProvenance,
        profile_from: profileProvenance,
        kc_scope_from: kcProvenance || profileProvenance,
        evidence_from: evProvenance || profileProvenance,
      },
    };
  };
  const out = await loader();
  if (!ignoreSnapshot) {
    appCache.set(appCache.makeKey(db, 'li_cfg', `${deploymentKey}:${tenantKey}:${curriculumId || ''}:${courseId || ''}:${classId || ''}`), out);
  }
  return out;
}

export async function upsertConfigBinding(db, { deploymentKey, tenantKey }, user, body) {
  const scopeType = oneOf(body, 'scope_type', SCOPE_ORDER, { required: true, label: 'cấp cấu hình' });
  const scopeId =
    scopeType === 'SYSTEM'
      ? 'GLOBAL'
      : scopeType === 'TENANT'
        ? tenantKey
        : String(body?.scope_id || '').trim();
  if (!scopeId) fail(422, 'SCOPE_ID_REQUIRED', 'Thiếu định danh đối tượng cần cấu hình.');

  const mode = oneOf(
    { mode: body?.mode ?? body?.inheritance_mode ?? 'CUSTOM' },
    'mode',
    ['INHERIT', 'CUSTOM', 'DISABLED'],
    { fallback: 'CUSTOM', label: 'chế độ cấu hình' }
  );
  const rawEnabled = body?.enabled !== undefined ? body.enabled : body?.li_enabled;
  const enabled = mode === 'DISABLED' ? 0 : rawEnabled === undefined || rawEnabled === null ? (mode === 'CUSTOM' ? 1 : null) : (rawEnabled ? 1 : 0);
  const emergencyDisabled = ['SYSTEM', 'TENANT'].includes(scopeType) && body?.emergency_disabled ? 1 : 0;
  const mandatoryLocks =
    ['SYSTEM', 'TENANT'].includes(scopeType) && body?.mandatory_locks && typeof body.mandatory_locks === 'object'
      ? body.mandatory_locks
      : {};

  let profileId = body?.profile_id ? String(body.profile_id).trim() : null;
  let profileVersionId = body?.profile_version_id ? String(body.profile_version_id).trim() : null;
  if (mode === 'CUSTOM' && enabled === 1 && profileId) {
    const prof = await db.prepare('SELECT * FROM mastery_profiles WHERE id = ? AND deployment_key = ?').get(profileId, deploymentKey);
    if (!prof) fail(404, 'PROFILE_NOT_FOUND', 'Không tìm thấy Hồ sơ đánh giá được chọn.');
    const entCheck = await checkProfileEntitlementAllowed(db, { deploymentKey, tenantKey, profileRow: prof });
    if (!entCheck.allowed) {
      fail(403, 'PROFILE_ENTITLEMENT_DENIED', 'Đơn vị của bạn chưa được cấp quyền sử dụng Hồ sơ đánh giá này.');
    }
    if (!profileVersionId) {
      profileVersionId = prof.published_version_id || prof.latest_version_id || null;
    } else {
      const pv = await db.prepare('SELECT id FROM mastery_profile_versions WHERE id = ? AND profile_id = ?').get(profileVersionId, prof.id);
      if (!pv) fail(404, 'PROFILE_VERSION_NOT_FOUND', 'Phiên bản Hồ sơ đánh giá không khớp với hồ sơ đã chọn.');
    }
  } else if (mode !== 'CUSTOM') {
    profileId = null;
    profileVersionId = null;
  }

  const rawKcList = body?.enabled_kc_stable_keys ?? body?.kc_scope_ids;
  const enabledKcs = Array.isArray(rawKcList) ? rawKcList.map(String) : [];
  const evidenceSources = Array.isArray(body?.evidence_sources) ? body.evidence_sources.map(String) : [];
  if (mode === 'CUSTOM' && enabled === 1 && profileId) {
    const profRow = await db.prepare('SELECT * FROM mastery_profiles WHERE id = ? AND deployment_key = ?').get(profileId, deploymentKey);
    const entCheck = profRow ? await checkProfileEntitlementAllowed(db, { deploymentKey, tenantKey, profileRow: profRow }) : null;
    if (
      profRow &&
      profRow.owner_tenant_key !== tenantKey &&
      entCheck?.entitlement &&
      Number(entCheck.entitlement.allow_custom_policy_override) === 0 &&
      (enabledKcs.length > 0 || evidenceSources.length > 0)
    ) {
      fail(403, 'POLICY_OVERRIDE_FORBIDDEN', 'Quyền phân phối hồ sơ hiện tại không cho phép tùy chỉnh phạm vi kiến thức hoặc nguồn minh chứng.');
    }
  }
  const rawDiag = body?.enable_diagnostic !== undefined ? body.enable_diagnostic : body?.placement_enabled;
  const rawRecs = body?.enable_recommendations !== undefined ? body.enable_recommendations : body?.recommendation_enabled;
  const rawStud = body?.enable_student_view !== undefined ? body.enable_student_view : body?.student_visibility_enabled;
  const enableDiag = rawDiag === undefined || rawDiag === null ? null : (rawDiag ? 1 : 0);
  const enableRecs = rawRecs === undefined || rawRecs === null ? null : (rawRecs ? 1 : 0);
  const enableStud = rawStud === undefined || rawStud === null ? null : (rawStud ? 1 : 0);

  const now = nowIso();
  const id = `mcb_${crypto.randomBytes(5).toString('hex')}`;
  await db
    .prepare(
      `INSERT INTO mastery_config_bindings (
         id, deployment_key, tenant_key, scope_type, scope_id, mode, enabled,
         emergency_disabled, mandatory_locks_json, profile_id, profile_version_id,
         enabled_kc_stable_keys_json, evidence_sources_json,
         enable_diagnostic, enable_recommendations, enable_student_view,
         updated_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (deployment_key, tenant_key, scope_type, scope_id) DO UPDATE SET
         mode = excluded.mode,
         enabled = excluded.enabled,
         emergency_disabled = excluded.emergency_disabled,
         mandatory_locks_json = excluded.mandatory_locks_json,
         profile_id = excluded.profile_id,
         profile_version_id = excluded.profile_version_id,
         enabled_kc_stable_keys_json = excluded.enabled_kc_stable_keys_json,
         evidence_sources_json = excluded.evidence_sources_json,
         enable_diagnostic = excluded.enable_diagnostic,
         enable_recommendations = excluded.enable_recommendations,
         enable_student_view = excluded.enable_student_view,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`
    )
    .run(
      id,
      deploymentKey,
      tenantKey,
      scopeType,
      scopeId,
      mode,
      enabled,
      emergencyDisabled,
      JSON.stringify(mandatoryLocks),
      profileId,
      profileVersionId,
      JSON.stringify(enabledKcs),
      JSON.stringify(evidenceSources),
      enableDiag,
      enableRecs,
      enableStud,
      user.id,
      now,
      now
    );

  appCache.invalidatePrefix(db, 'li_cfg');
  return await resolveEffectiveLiConfig(db, {
    deploymentKey,
    tenantKey,
    curriculumId: scopeType === 'CURRICULUM' ? scopeId : body?.curriculum_id || null,
    courseId: scopeType === 'COURSE' ? scopeId : body?.course_id || null,
    classId: scopeType === 'CLASS' ? scopeId : body?.class_id || null,
  });
}

export async function resetConfigBinding(db, { deploymentKey, tenantKey }, scopeType, scopeId, context = {}) {
  await db
    .prepare('DELETE FROM mastery_config_bindings WHERE deployment_key = ? AND tenant_key = ? AND scope_type = ? AND scope_id = ?')
    .run(deploymentKey, tenantKey, scopeType, scopeId);
  appCache.invalidatePrefix(db, 'li_cfg');
  return await resolveEffectiveLiConfig(db, {
    deploymentKey,
    tenantKey,
    curriculumId: context.curriculumId || null,
    courseId: context.courseId || null,
    classId: context.classId || null,
  });
}

export async function pinClassLiConfigSnapshot(
  db,
  { deploymentKey, tenantKey, classId, actorId = null, reason = 'PIN_ON_CLASS_INIT', targetProfileVersionId = null }
) {
  const cls = await db
    .prepare('SELECT id, course_id, cohort_id, curriculum_version_id, course_version_id FROM subject_classes WHERE id = ?')
    .get(classId);
  if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');

  let curriculumId = null;
  if (cls.cohort_id) {
    const coh = await db.prepare('SELECT curriculum_id FROM program_cohorts WHERE id = ?').get(cls.cohort_id);
    curriculumId = coh?.curriculum_id || null;
  } else if (cls.curriculum_version_id) {
    const cv = await db.prepare('SELECT curriculum_id FROM curriculum_versions WHERE id = ?').get(cls.curriculum_version_id);
    curriculumId = cv?.curriculum_id || null;
  }

  // Temporarily clear snapshot bypass check by inspecting current active snapshot and resolving inheritance
  const curSnapRow = await db
    .prepare('SELECT * FROM class_li_config_snapshots WHERE deployment_key = ? AND tenant_key = ? AND subject_class_id = ? AND is_active = 1 ORDER BY snapshot_number DESC LIMIT 1')
    .get(deploymentKey, tenantKey, cls.id);
  if (curSnapRow && !targetProfileVersionId && reason === 'PIN_ON_CLASS_INIT') {
    return parseSnapshotRow(curSnapRow);
  }

  const resolvedLive = await resolveEffectiveLiConfig(db, {
    deploymentKey,
    tenantKey,
    curriculumId,
    courseId: cls.course_id,
    classId: cls.id,
    ignoreSnapshot: true,
  });

  let profileId = resolvedLive.profile?.id || null;
  let profileVersion = resolvedLive.profile_version || null;
  let taxonomy = resolvedLive.taxonomy || null;

  if (targetProfileVersionId) {
    const pvRow = await db.prepare('SELECT * FROM mastery_profile_versions WHERE id = ?').get(targetProfileVersionId);
    if (!pvRow) fail(404, 'PROFILE_VERSION_NOT_FOUND', 'Không tìm thấy phiên bản Hồ sơ đánh giá đích.');
    if (!['PUBLISHED', 'RESEARCH'].includes(pvRow.status)) {
      fail(422, 'PROFILE_VERSION_NOT_PUBLISHED', 'Chỉ có thể nâng cấp lớp lên phiên bản Hồ sơ đánh giá đã phát hành.');
    }
    const profRow = await db.prepare('SELECT * FROM mastery_profiles WHERE id = ? AND deployment_key = ?').get(pvRow.profile_id, deploymentKey);
    const entCheck = await checkProfileEntitlementAllowed(db, { deploymentKey, tenantKey, profileRow: profRow });
    if (!entCheck.allowed) {
      fail(403, 'PROFILE_ENTITLEMENT_DENIED', 'Đơn vị không có quyền nâng cấp lên phiên bản Hồ sơ đánh giá này.');
    }
    profileId = profRow.id;
    profileVersion = parseProfileVersionRow(pvRow);
    const taxRow = await db.prepare('SELECT * FROM knowledge_taxonomies WHERE id = ?').get(pvRow.taxonomy_id);
    taxonomy = parseTaxonomyRow(taxRow);
  }

  const enabled = !resolvedLive.emergency_disabled && Boolean((resolvedLive.enabled || curSnapRow?.enabled) && profileId && profileVersion);
  const snapId = `clsnp_${crypto.randomBytes(5).toString('hex')}`;
  const now = nowIso();
  const maxNumRow = await db
    .prepare('SELECT MAX(snapshot_number) AS max_n FROM class_li_config_snapshots WHERE deployment_key = ? AND tenant_key = ? AND subject_class_id = ?')
    .get(deploymentKey, tenantKey, cls.id);
  const nextNum = Number(maxNumRow?.max_n || 0) + 1;
  const effectivePayload = {
    enabled_kc_stable_keys: targetProfileVersionId
      ? profileVersion?.included_kc_stable_keys || []
      : (resolvedLive.enabled_kc_stable_keys || []),
    evidence_sources: targetProfileVersionId
      ? profileVersion?.evidence_policy?.accepted_source_types || ['LESSON_QUIZ', 'VIDEO_QUIZ', 'ASSIGNMENT', 'EXAM']
      : (resolvedLive.evidence_sources || []),
    enable_diagnostic: resolvedLive.enable_diagnostic,
    enable_recommendations: resolvedLive.enable_recommendations,
    enable_student_view: resolvedLive.enable_student_view,
  };

  await tx(db, async () => {
    await db.prepare('UPDATE class_li_config_snapshots SET is_active = 0 WHERE deployment_key = ? AND tenant_key = ? AND subject_class_id = ?').run(deploymentKey, tenantKey, cls.id);
    await db
      .prepare(
        `INSERT INTO class_li_config_snapshots (
           id, deployment_key, tenant_key, subject_class_id, cohort_id, curriculum_id, curriculum_version_id,
           course_id, course_version_id, snapshot_number, is_active, enabled,
           profile_id, profile_version_id, taxonomy_id, taxonomy_version_label,
           effective_config_json, provenance_json, upgraded_from_snapshot_id, upgrade_reason, created_by, pinned_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        snapId,
        deploymentKey,
        tenantKey,
        cls.id,
        cls.cohort_id || null,
        curriculumId,
        cls.curriculum_version_id || null,
        cls.course_id,
        cls.course_version_id || null,
        nextNum,
        enabled ? 1 : 0,
        profileId,
        profileVersion?.id || null,
        taxonomy?.id || null,
        taxonomy?.version_label || null,
        JSON.stringify(effectivePayload),
        JSON.stringify(resolvedLive.provenance || {}),
        curSnapRow?.id || null,
        reason,
        actorId,
        now
      );
  });

  appCache.invalidatePrefix(db, 'li_cfg');
  const created = await db.prepare('SELECT * FROM class_li_config_snapshots WHERE id = ?').get(snapId);
  return parseSnapshotRow(created);
}
