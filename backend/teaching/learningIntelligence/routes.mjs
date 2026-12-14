/**
 * Learning Intelligence Phase 1 — REST API Router (`/api/v1/teaching/*`).
 * Tuân thủ chặt chẽ RBAC, Department Data Scope, Deployment/Tenant Scope & zero keycode leak.
 */

import { fail, oneOf, text } from '../http.mjs';
import {
  assertDepartmentScope,
  canEditCourseDraft,
  canViewCourse,
  classCapabilities,
  classRole,
  hasLiPermission,
  isAdmin,
  isStudent,
  requireLiPermission,
  userDepartmentIds,
} from '../scope.mjs';
import { assertNoClientScopeSpoofing, resolveLiScope } from './scopeContext.mjs';
import {
  addOrUpdateTaxonomyComponent,
  cloneTaxonomyVersion,
  createProfile,
  createTaxonomy,
  createProfileDraftVersion,
  deleteTaxonomyComponent,
  duplicateProfile,
  getProfileDetail,
  getTaxonomyDetail,
  listProfiles,
  listTaxonomies,
  publishOrDeprecateProfileVersion,
  publishTaxonomy,
  updateProfileDraftVersion,
  updateProfileEntitlement,
  upsertKnowledgeRelation,
} from './taxonomyAndProfileService.mjs';
import {
  pinClassLiConfigSnapshot,
  resetConfigBinding,
  resolveEffectiveLiConfig,
  upsertConfigBinding,
} from './configResolver.mjs';
import {
  backfillUnmappedInteractions,
  bulkUpsertQuestionKnowledgeMappings,
  exportCourseKnowledgeMappings,
  getCourseMappingCoverage,
  getLessonKnowledgeMapping,
  getQuestionKnowledgeMapping,
  importCourseKnowledgeMappings,
  upsertLessonKnowledgeMapping,
  upsertQuestionKnowledgeMapping,
} from './knowledgeMappingService.mjs';
import {
  enqueueStudentReplayJob,
  getOutboxStatusSummary,
  leaseAndProcessOutboxJobs,
  retryDeadLetterJob,
} from './outboxService.mjs';
import { getCourseInteractionsSummary } from './interactionCollector.mjs';
import { listProvidersWithHealth } from './providerRegistry.mjs';
import { createModelVersion, listModelVersions, updateModelVersion } from './modelRegistryService.mjs';
import { routeModelForConfig } from './modelRouter.mjs';
import { loadProfileMetadata, rebuildStudentProfileMastery } from './masteryEngine.mjs';
import { getClassMasteryOverview, getStudentMasteryView, sanitizeMasteryViewForStudent, shadowEvaluateClassModel } from './aggregationService.mjs';
import { listRemoteAiArtifacts } from './providers/dktHttpProvider.mjs';
import {
  completePracticeSession,
  createOrResumePracticeSession,
  getPracticeSessionForStudent,
  getStudentLearningRecommendations,
  listStudentPracticeSessions,
  submitPracticeSessionAnswer,
} from './recommendationEngine.mjs';

export function registerLearningIntelligenceRoutes(route, { jwtSecret = null } = {}) {
  // 1. Taxonomies & Knowledge Components
  route('GET', '/learning-intelligence/taxonomies', async ({ db, user, query }) => {
    requireLiPermission(user, 'li.analytics.view');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    const items = await listTaxonomies(db, scope, {
      domainCode: query.get('domain_code') || '',
      includeArchived: query.get('include_archived') === '1',
    });
    return { items };
  });

  route('POST', '/learning-intelligence/taxonomies', async ({ db, user, body, query }) => {
    requireLiPermission(user, 'li.profiles.manage', 'Chỉ Quản trị viên được phân quyền mới được tạo danh mục kiến thức.');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return [201, await createTaxonomy(db, scope, user, body || {})];
  });

  route('GET', '/learning-intelligence/taxonomies/:id', async ({ db, user, params, query }) => {
    requireLiPermission(user, 'li.analytics.view');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    return await getTaxonomyDetail(db, scope, params.id);
  });

  route('POST', '/learning-intelligence/taxonomies/:id/versions', async ({ db, user, params, body, query }) => {
    requireLiPermission(user, 'li.profiles.manage');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return [201, await cloneTaxonomyVersion(db, scope, user, params.id, body || {})];
  });

  route('POST', '/learning-intelligence/taxonomies/:id/publish', async ({ db, user, params, query }) => {
    requireLiPermission(user, 'li.profiles.manage');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    return await publishTaxonomy(db, scope, params.id);
  });

  route('POST', '/learning-intelligence/taxonomies/:id/components', async ({ db, user, params, body, query }) => {
    requireLiPermission(user, 'li.profiles.manage');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return [201, await addOrUpdateTaxonomyComponent(db, scope, params.id, null, body || {})];
  });

  route('PATCH', '/learning-intelligence/taxonomies/:id/components/:kcId', async ({ db, user, params, body, query }) => {
    requireLiPermission(user, 'li.profiles.manage');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return await addOrUpdateTaxonomyComponent(db, scope, params.id, params.kcId, body || {});
  });

  route('DELETE', '/learning-intelligence/taxonomies/:id/components/:kcId', async ({ db, user, params, query }) => {
    requireLiPermission(user, 'li.profiles.manage');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    return await deleteTaxonomyComponent(db, scope, params.id, params.kcId);
  });

  route('POST', '/learning-intelligence/taxonomies/:id/relations', async ({ db, user, params, body, query }) => {
    requireLiPermission(user, 'li.profiles.manage');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return [201, await upsertKnowledgeRelation(db, scope, params.id, body || {})];
  });

  // 2. Mastery Profiles, Versions & Entitlements
  route('GET', '/learning-intelligence/profiles', async ({ db, user, query }) => {
    requireLiPermission(user, 'li.analytics.view');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    const items = await listProfiles(db, scope, {
      domainCode: query.get('domain_code') || '',
      includeArchived: query.get('include_archived') === '1',
    });
    return { items };
  });

  route('POST', '/learning-intelligence/profiles', async ({ db, user, body, query }) => {
    requireLiPermission(user, 'li.profiles.manage', 'Tài khoản của bạn chưa được cấp quyền tạo Hồ sơ đánh giá.');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return [201, await createProfile(db, scope, user, body || {})];
  });

  route('GET', '/learning-intelligence/profiles/:id', async ({ db, user, params, query }) => {
    requireLiPermission(user, 'li.analytics.view');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    return await getProfileDetail(db, scope, params.id);
  });

  route('POST', '/learning-intelligence/profiles/:id/duplicate', async ({ db, user, params, body, query }) => {
    requireLiPermission(user, 'li.profiles.manage');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return [201, await duplicateProfile(db, scope, user, params.id, body || {})];
  });

  route('POST', '/learning-intelligence/profiles/:id/versions', async ({ db, user, params, body, query }) => {
    requireLiPermission(user, 'li.profiles.manage');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return [201, await createProfileDraftVersion(db, scope, user, params.id, body || {})];
  });

  route('PUT', '/learning-intelligence/profile-versions/:verId', async ({ db, user, params, body, query }) => {
    requireLiPermission(user, 'li.profiles.manage');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return await updateProfileDraftVersion(db, scope, params.verId, body || {});
  });

  route('POST', '/learning-intelligence/profile-versions/:verId/publish', async ({ db, user, params, body, query }) => {
    requireLiPermission(user, 'li.profiles.manage');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return await publishOrDeprecateProfileVersion(db, scope, user, params.verId, 'PUBLISH', body || {});
  });

  route('POST', '/learning-intelligence/profile-versions/:verId/deprecate', async ({ db, user, params, body, query }) => {
    requireLiPermission(user, 'li.profiles.manage');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return await publishOrDeprecateProfileVersion(db, scope, user, params.verId, 'DEPRECATE', body || {});
  });

  route('PUT', '/learning-intelligence/profiles/:id/entitlements', async ({ db, user, params, body, query }) => {
    requireLiPermission(user, 'li.profiles.manage', 'Chỉ Quản trị hệ thống mới được phân phối quyền sử dụng Hồ sơ đánh giá.');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return await updateProfileEntitlement(db, scope, user, params.id, body || {});
  });

  // 3. Context-Aware Config Resolver & Class Snapshots
  route('GET', '/learning-intelligence/config/effective', async ({ db, user, query }) => {
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    const scopeType = query.get('scope_type') || 'COURSE';
    const scopeId = query.get('scope_id') || '';
    const curriculumId = query.get('curriculum_id') || (scopeType === 'CURRICULUM' ? scopeId : null);
    const courseId = query.get('course_id') || (scopeType === 'COURSE' ? scopeId : null);
    const classId = query.get('class_id') || (scopeType === 'CLASS' ? scopeId : null);

    if (classId) {
      const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(classId);
      if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
      const caps = await classCapabilities(db, user, cls);
      if (!caps.can_view) fail(403, 'CLASS_ACCESS_DENIED', 'Bạn không có quyền xem cấu hình lớp môn học này.');
    } else if (courseId) {
      const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
      if (!crs) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
      if (!await canViewCourse(db, user, crs)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền xem cấu hình môn học này.');
    } else if (curriculumId) {
      requireLiPermission(user, 'li.analytics.view');
      const cu = await db.prepare('SELECT department_id FROM curricula WHERE id = ?').get(curriculumId);
      if (!cu) fail(404, 'CURRICULUM_NOT_FOUND', 'Không tìm thấy khung chương trình.');
      if (!isAdmin(user)) assertDepartmentScope(user, cu.department_id);
    } else {
      requireLiPermission(user, 'li.analytics.view');
    }

    const eff = await resolveEffectiveLiConfig(db, {
      deploymentKey: scope.deploymentKey,
      tenantKey: scope.tenantKey,
      curriculumId,
      courseId,
      classId,
    });

    if (!hasLiPermission(user, 'li.analytics.view')) {
      return {
        enabled: Boolean(eff.enabled),
        student_visibility_enabled: Boolean(eff.student_visibility_enabled ?? eff.enable_student_view),
        enable_student_view: Boolean(eff.student_visibility_enabled ?? eff.enable_student_view),
        disabled_reason: eff.disabled_reason || null,
        disable_reason: eff.disable_reason || eff.disabled_reason || null,
        profile: eff.profile
          ? { id: eff.profile.id, code: eff.profile.code, name: eff.profile.name, domain_code: eff.profile.domain_code }
          : null,
        profile_version: eff.profile_version
          ? {
              id: eff.profile_version.id,
              version_label: eff.profile_version.version_label,
              display_config: eff.profile_version.display_config || {},
            }
          : null,
      };
    }

    return eff;
  });

  route('PUT', '/learning-intelligence/config/bindings', async ({ db, user, body, query }) => {
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    const scopeType = oneOf(body, 'scope_type', ['SYSTEM', 'TENANT', 'CURRICULUM', 'COURSE', 'CLASS'], { required: true });

    if (['SYSTEM', 'TENANT'].includes(scopeType)) {
      requireLiPermission(user, 'li.profiles.manage', 'Chỉ Quản trị hệ thống mới được sửa cấu hình Học tập thông minh toàn hệ thống.');
    } else {
      requireLiPermission(user, 'li.config.manage');
    }

    const scopeId = String(body?.scope_id || '').trim();
    if (scopeType === 'CURRICULUM') {
      const cu = await db.prepare('SELECT department_id FROM curricula WHERE id = ?').get(scopeId);
      if (!cu) fail(404, 'CURRICULUM_NOT_FOUND', 'Không tìm thấy khung chương trình.');
      if (!isAdmin(user)) assertDepartmentScope(user, cu.department_id);
    } else if (scopeType === 'COURSE') {
      const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(scopeId);
      if (!crs) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
      if (!await canEditCourseDraft(db, user, crs)) fail(403, 'LI_CONFIG_FORBIDDEN', 'Bạn không có quyền cấu hình môn học này.');
    } else if (scopeType === 'CLASS') {
      const cls = await db.prepare('SELECT department_id FROM subject_classes WHERE id = ?').get(scopeId);
      if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
      if (!isAdmin(user)) assertDepartmentScope(user, cls.department_id);
    }

    return await upsertConfigBinding(db, scope, user, body || {});
  });

  route('DELETE', '/learning-intelligence/config/bindings/:scopeType/:scopeId', async ({ db, user, params, query }) => {
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    const scopeType = oneOf({ scope_type: params.scopeType }, 'scope_type', ['SYSTEM', 'TENANT', 'CURRICULUM', 'COURSE', 'CLASS'], { required: true });
    if (['SYSTEM', 'TENANT'].includes(scopeType)) {
      requireLiPermission(user, 'li.profiles.manage');
    } else {
      requireLiPermission(user, 'li.config.manage');
    }
    const resolvedId = scopeType === 'SYSTEM' ? 'GLOBAL' : scopeType === 'TENANT' ? scope.tenantKey : params.scopeId;
    if (scopeType === 'CURRICULUM') {
      const cu = await db.prepare('SELECT department_id FROM curricula WHERE id = ?').get(resolvedId);
      if (!cu) fail(404, 'CURRICULUM_NOT_FOUND', 'Không tìm thấy khung chương trình.');
      if (!isAdmin(user)) assertDepartmentScope(user, cu.department_id);
    } else if (scopeType === 'COURSE') {
      const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(resolvedId);
      if (!crs) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
      if (!await canEditCourseDraft(db, user, crs)) fail(403, 'LI_CONFIG_FORBIDDEN', 'Bạn không có quyền khôi phục cấu hình môn học này.');
    } else if (scopeType === 'CLASS') {
      const cls = await db.prepare('SELECT department_id FROM subject_classes WHERE id = ?').get(resolvedId);
      if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
      if (!isAdmin(user)) assertDepartmentScope(user, cls.department_id);
    }
    return await resetConfigBinding(db, scope, scopeType, resolvedId, {
      curriculumId: query.get('curriculum_id') || null,
      courseId: scopeType === 'COURSE' ? resolvedId : query.get('course_id') || null,
      classId: scopeType === 'CLASS' ? resolvedId : query.get('class_id') || null,
    });
  });

  route('GET', '/courses/:courseId/learning-intelligence', async ({ db, user, params, query }) => {
    const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(params.courseId);
    if (!crs) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
    if (!await canViewCourse(db, user, crs)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền xem môn học này.');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);

    const effectiveConfig = await resolveEffectiveLiConfig(db, {
      deploymentKey: scope.deploymentKey,
      tenantKey: scope.tenantKey,
      curriculumId: query.get('curriculum_id') || null,
      courseId: crs.id,
    });
    const coverage = await getCourseMappingCoverage(db, scope, crs.id);
    const classes = await db
      .prepare(
        `SELECT sc.id, sc.code, sc.title, sc.status, sc.cohort_id,
                snap.id AS snapshot_id, snap.snapshot_number, snap.enabled AS snapshot_enabled,
                snap.profile_id AS snapshot_profile_id, snap.profile_version_id AS snapshot_profile_version_id,
                snap.pinned_at, mp.name AS snapshot_profile_name, mpv.version_label AS snapshot_version_label
         FROM subject_classes sc
         LEFT JOIN class_li_config_snapshots snap ON snap.subject_class_id = sc.id AND snap.is_active = 1
         LEFT JOIN mastery_profiles mp ON mp.id = snap.profile_id
         LEFT JOIN mastery_profile_versions mpv ON mpv.id = snap.profile_version_id
         WHERE sc.course_id = ? AND sc.status NOT IN ('ARCHIVED', 'CANCELLED')
         ORDER BY sc.code ASC`
      )
      .all(crs.id);
    const interactions = await getCourseInteractionsSummary(db, scope, crs.id);
    return { effective_config: effectiveConfig, coverage, classes, interactions };
  });

  route('GET', '/classes/:classId/learning-intelligence/snapshot', async ({ db, user, params, query }) => {
    requireLiPermission(user, 'li.analytics.view');
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.classId);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
    const caps = await classCapabilities(db, user, cls);
    if (!caps.can_view_roster) {
      fail(403, 'CLASS_ACCESS_DENIED', 'Bạn không thuộc lớp môn học này.');
    }
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    return await resolveEffectiveLiConfig(db, {
      deploymentKey: scope.deploymentKey,
      tenantKey: scope.tenantKey,
      courseId: cls.course_id,
      classId: cls.id,
    });
  });

  route('POST', '/classes/:classId/learning-intelligence/pin-snapshot', async ({ db, user, params, body, query }) => {
    requireLiPermission(user, 'li.config.manage');
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.classId);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
    if (!isAdmin(user)) assertDepartmentScope(user, cls.department_id);
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    const snap = await pinClassLiConfigSnapshot(db, {
      deploymentKey: scope.deploymentKey,
      tenantKey: scope.tenantKey,
      classId: cls.id,
      actorId: user.id,
      reason: text(body, 'reason', { max: 300 }) || 'MANUAL_PIN',
    });
    return { snapshot: snap };
  });

  route('POST', '/classes/:classId/learning-intelligence/upgrade-snapshot', async ({ db, user, params, body, query }) => {
    requireLiPermission(user, 'li.config.manage');
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.classId);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
    if (!isAdmin(user)) assertDepartmentScope(user, cls.department_id);
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    const targetVerId = text(body, 'target_profile_version_id', { max: 64 }) || null;
    const snap = await pinClassLiConfigSnapshot(db, {
      deploymentKey: scope.deploymentKey,
      tenantKey: scope.tenantKey,
      classId: cls.id,
      actorId: user.id,
      reason: text(body, 'reason', { max: 300 }) || 'CONTROLLED_VERSION_UPGRADE',
      targetProfileVersionId: targetVerId,
    });
    return { snapshot: snap };
  });

  // 4. Knowledge Mapping (Question single + QUESTION_GROUP + OFFICIAL + Lesson + Bulk + Backfill)
  route('GET', '/banks/questions/:id/knowledge-mapping', async ({ db, user, params, query }) => {
    const qRow = await db.prepare('SELECT * FROM question_bank_items WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!qRow) fail(404, 'QUESTION_NOT_FOUND', 'Không tìm thấy câu hỏi.');
    const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(qRow.course_id);
    if (!crs || !await canViewCourse(db, user, crs)) fail(403, 'BANK_ACCESS_DENIED', 'Bạn không có quyền xem câu hỏi này.');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    return await getQuestionKnowledgeMapping(db, scope, qRow);
  });

  route('PUT', '/banks/questions/:id/knowledge-mapping', async ({ db, user, params, body, query }) => {
    requireLiPermission(user, 'li.mapping.manage');
    const qRow = await db.prepare('SELECT * FROM question_bank_items WHERE id = ? AND deleted_at IS NULL').get(params.id);
    if (!qRow) fail(404, 'QUESTION_NOT_FOUND', 'Không tìm thấy câu hỏi.');
    const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(qRow.course_id);
    if (!crs || !await canEditCourseDraft(db, user, crs)) {
      fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền ánh xạ kiến thức cho câu hỏi trong môn học này.');
    }
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return await upsertQuestionKnowledgeMapping(db, scope, user, qRow, body || {});
  });

  route('POST', '/banks/questions/bulk-knowledge-mapping', async ({ db, user, body, query }) => {
    requireLiPermission(user, 'li.mapping.manage');
    const courseId = text(body, 'course_id', { required: true, max: 64, label: 'môn học' });
    const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
    if (!crs || !await canEditCourseDraft(db, user, crs)) {
      fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền ánh xạ hàng loạt trong môn học này.');
    }
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return await bulkUpsertQuestionKnowledgeMappings(db, scope, user, courseId, body || {});
  });

  route('GET', '/lessons/:lessonId/knowledge-mapping', async ({ db, user, params, query }) => {
    const les = await db
      .prepare('SELECT l.id, ch.course_id FROM lessons l JOIN chapters ch ON ch.id = l.chapter_id WHERE l.id = ?')
      .get(params.lessonId);
    if (!les) fail(404, 'LESSON_NOT_FOUND', 'Không tìm thấy bài học.');
    const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(les.course_id);
    if (!crs || !await canViewCourse(db, user, crs)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền xem bài học này.');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    return await getLessonKnowledgeMapping(db, scope, crs.id, les.id);
  });

  route('PUT', '/lessons/:lessonId/knowledge-mapping', async ({ db, user, params, body, query }) => {
    requireLiPermission(user, 'li.mapping.manage');
    const les = await db
      .prepare('SELECT l.id, ch.course_id FROM lessons l JOIN chapters ch ON ch.id = l.chapter_id WHERE l.id = ?')
      .get(params.lessonId);
    if (!les) fail(404, 'LESSON_NOT_FOUND', 'Không tìm thấy bài học.');
    const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(les.course_id);
    if (!crs || !await canEditCourseDraft(db, user, crs)) fail(403, 'CONTENT_EDIT_FORBIDDEN', 'Bạn không có quyền sửa ánh xạ kiến thức của bài học.');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return await upsertLessonKnowledgeMapping(db, scope, user, crs.id, les.id, body || {});
  });

  route('GET', '/courses/:courseId/knowledge-mappings/export', async ({ db, user, params, query }) => {
    requireLiPermission(user, 'li.mapping.manage');
    const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(params.courseId);
    if (!crs || !await canViewCourse(db, user, crs)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền xuất dữ liệu ánh xạ.');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    return await exportCourseKnowledgeMappings(db, scope, crs.id);
  });

  route('POST', '/courses/:courseId/knowledge-mappings/import', async ({ db, user, params, body, query }) => {
    requireLiPermission(user, 'li.mapping.manage');
    const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(params.courseId);
    if (!crs || !await canEditCourseDraft(db, user, crs)) fail(403, 'BANK_EDIT_FORBIDDEN', 'Bạn không có quyền nhập ánh xạ vào môn học này.');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return await importCourseKnowledgeMappings(db, scope, user, crs.id, body || {});
  });

  route('POST', '/courses/:courseId/learning-intelligence/backfill-unmapped', async ({ db, user, params, body, query }) => {
    requireLiPermission(user, 'li.config.manage');
    const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(params.courseId);
    if (!crs || !await canEditCourseDraft(db, user, crs)) fail(403, 'LI_CONFIG_FORBIDDEN', 'Bạn không có quyền backfill dữ liệu môn học này.');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return await backfillUnmappedInteractions(db, scope, user, {
      courseId: crs.id,
      classId: body?.class_id ? String(body.class_id) : null,
    });
  });

  route('GET', '/courses/:courseId/learning-intelligence/interactions-summary', async ({ db, user, params, query }) => {
    requireLiPermission(user, 'li.analytics.view');
    const crs = await db.prepare('SELECT * FROM courses WHERE id = ?').get(params.courseId);
    if (!crs || !await canViewCourse(db, user, crs)) fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền xem thống kê tương tác.');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    return await getCourseInteractionsSummary(db, scope, crs.id);
  });

  // 5. SQL Outbox Monitoring & Execution (Admin / Serverless Worker Trigger)
  route('GET', '/learning-intelligence/jobs/summary', async ({ db, user, query }) => {
    requireLiPermission(user, 'li.config.manage');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    return await getOutboxStatusSummary(db, scope);
  });

  route('POST', '/learning-intelligence/jobs/process', async ({ db, user, body, query }) => {
    requireLiPermission(user, 'li.config.manage');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return await leaseAndProcessOutboxJobs(db, scope, {
      batchSize: Number(body?.batch_size || 25),
      leaseMs: Number(body?.lease_ms || 30000),
    });
  });

  route('POST', '/learning-intelligence/jobs/:id/retry', async ({ db, user, params, query }) => {
    requireLiPermission(user, 'li.config.manage');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    return await retryDeadLetterJob(db, scope, params.id);
  });

  // 6. Phase 2 — Providers, Model Registry, Routing & Baseline Mastery Prediction
  route('GET', '/learning-intelligence/providers', async ({ db, user, query }) => {
    requireLiPermission(user, 'li.analytics.view');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    return { items: await listProvidersWithHealth() };
  });

  route('GET', '/learning-intelligence/ai-service/artifacts', async ({ db, user, query }) => {
    requireLiPermission(user, 'li.profiles.manage');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    return await listRemoteAiArtifacts();
  });

  route('POST', '/classes/:classId/learning-intelligence/shadow-evaluate', async ({ db, user, params, body, query }) => {
    if (!hasLiPermission(user, 'li.profiles.manage') && !hasLiPermission(user, 'li.config.manage')) {
      requireLiPermission(user, 'li.profiles.manage');
    }
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.classId);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
    const caps = await classCapabilities(db, user, cls);
    if (!caps.can_view_roster) {
      fail(403, 'CLASS_ACCESS_DENIED', 'Bạn không có quyền đối sánh mô hình trên lớp môn học này.');
    }
    const modelVersionId = text(body, 'model_version_id', { required: true, max: 64, label: 'phiên bản mô hình' });
    return await shadowEvaluateClassModel(db, scope, {
      classId: cls.id,
      modelVersionId,
    });
  });

  route('GET', '/learning-intelligence/models', async ({ db, user, query }) => {
    requireLiPermission(user, 'li.analytics.view');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    const items = await listModelVersions(db, scope, {
      profileId: query.get('profile_id') || '',
      providerCode: query.get('provider_code') || '',
      approvalStatus: query.get('approval_status') || '',
      includeArchived: query.get('include_archived') === '1',
    });
    return { items };
  });

  route('POST', '/learning-intelligence/models', async ({ db, user, body, query }) => {
    requireLiPermission(user, 'li.profiles.manage');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return [201, await createModelVersion(db, scope, user, body || {})];
  });

  route('PATCH', '/learning-intelligence/models/:id', async ({ db, user, params, body, query }) => {
    requireLiPermission(user, 'li.profiles.manage');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return await updateModelVersion(db, scope, user, params.id, body || {});
  });

  route('POST', '/learning-intelligence/models/route-preview', async ({ db, user, body, query }) => {
    requireLiPermission(user, 'li.analytics.view');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    let eff = null;
    if (body?.course_id || body?.class_id) {
      eff = await resolveEffectiveLiConfig(db, {
        deploymentKey: scope.deploymentKey,
        tenantKey: scope.tenantKey,
        curriculumId: body?.curriculum_id || null,
        courseId: body?.course_id || null,
        classId: body?.class_id || null,
      });
    } else if (body?.profile_id) {
      const meta = await loadProfileMetadata(db, scope, String(body.profile_id), body?.profile_version_id || null);
      if (!meta) fail(404, 'PROFILE_NOT_FOUND', 'Không tìm thấy Hồ sơ đánh giá.');
      eff = { profile: meta.profile, profile_version: meta.profileVersion, taxonomy: meta.taxonomy };
    } else {
      fail(422, 'CONTEXT_REQUIRED', 'Cần cung cấp hồ sơ đánh giá, môn học hoặc lớp học để kiểm tra định tuyến.');
    }
    const routeRes = await routeModelForConfig(db, scope, eff, {
      preferredProviderCode: body?.preferred_provider_code || null,
      targetModelVersionId: body?.target_model_version_id || null,
      requireProductionApproved: body?.require_production_approved !== false,
    });
    if (!routeRes) {
      return { compatible_model_found: false, selected: null, fallback_used: false, fallback_reason: 'NO_MATCHING_MODEL', routing_trace: [] };
    }
    return {
      compatible_model_found: Boolean(routeRes.selected),
      selected: routeRes.selected
        ? {
            provider_code: routeRes.selected.provider_code,
            model_version: routeRes.selected.model_version,
            compatibility: routeRes.selected.compatibility,
            health: routeRes.selected.health,
          }
        : null,
      fallback_used: routeRes.fallback_used,
      fallback_reason: routeRes.fallback_reason,
      requested_provider_code: routeRes.requested_provider_code,
      routing_trace: routeRes.routing_trace,
    };
  });

  const handleClassMasteryOverview = async ({ db, user, params, query }) => {
    requireLiPermission(user, 'li.analytics.view');
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.classId);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
    const caps = await classCapabilities(db, user, cls);
    if (!caps.can_view_roster) {
      fail(403, 'CLASS_ACCESS_DENIED', 'Bạn không có quyền xem dữ liệu năng lực học viên trong lớp này.');
    }
    return await getClassMasteryOverview(db, scope, {
      classId: cls.id,
      providerCode: query.get('provider') || null,
      modelVersionId: query.get('model_version_id') || null,
      evidenceScope: query.get('evidence_scope') || null,
      from: query.get('from') || null,
      to: query.get('to') || null,
    });
  };

  route('GET', '/classes/:classId/learning-intelligence/mastery', handleClassMasteryOverview);
  route('GET', '/classes/:classId/learning-intelligence/dashboard', handleClassMasteryOverview);

  route('GET', '/classes/:classId/learning-intelligence/students/:studentId/mastery', async ({ db, user, params, query }) => {
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.classId);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');

    const caps = await classCapabilities(db, user, cls);
    const canViewAsStaff = caps.can_view_roster && hasLiPermission(user, 'li.analytics.view');

    if (canViewAsStaff) {
      const enrolled = await db
        .prepare("SELECT 1 FROM class_enrollments WHERE subject_class_id = ? AND student_id = ? AND status IN ('ACTIVE','COMPLETED')")
        .get(cls.id, params.studentId);
      if (!enrolled) {
        fail(404, 'STUDENT_NOT_IN_CLASS', 'Học viên không nằm trong danh sách lớp môn học này.');
      }
      return await getStudentMasteryView(db, scope, {
        studentId: params.studentId,
        classId: cls.id,
        courseId: cls.course_id,
        providerCode: query.get('provider') || null,
        modelVersionId: query.get('model_version_id') || null,
        evidenceScope: query.get('evidence_scope') || null,
        from: query.get('from') || null,
        to: query.get('to') || null,
        includeTimeline: query.get('include_timeline') === '1',
        includeEvidence: query.get('include_evidence') === '1',
        kcFilter: query.get('kc_stable_key') || null,
        dimensionValue: query.get('dimension_value') || null,
      });
    }

    if (isStudent(user)) {
      if (user.id !== params.studentId) {
        fail(403, 'STUDENT_MASTERY_FORBIDDEN', 'Bạn chỉ được phép xem hồ sơ năng lực của chính mình.');
      }
      const enrolled = await db
        .prepare("SELECT 1 FROM class_enrollments WHERE subject_class_id = ? AND student_id = ? AND status IN ('ACTIVE','COMPLETED')")
        .get(cls.id, user.id);
      if (!enrolled) {
        fail(403, 'CLASS_ACCESS_DENIED', 'Bạn chưa ghi danh hợp lệ vào lớp môn học này.');
      }
      const eff = await resolveEffectiveLiConfig(db, {
        deploymentKey: scope.deploymentKey,
        tenantKey: scope.tenantKey,
        courseId: cls.course_id,
        classId: cls.id,
      });
      if (!eff.enabled || !(eff.student_visibility_enabled ?? eff.enable_student_view)) {
        fail(403, 'STUDENT_VIEW_DISABLED', 'Môn học hoặc lớp học này hiện chưa mở chế độ xem năng lực cho học viên.');
      }
      const view = await getStudentMasteryView(db, scope, {
        studentId: user.id,
        classId: cls.id,
        courseId: cls.course_id,
        evidenceScope: query.get('evidence_scope') || null,
        from: query.get('from') || null,
        to: query.get('to') || null,
        includeTimeline: query.get('include_timeline') !== '0',
        includeEvidence: false,
      });
      return sanitizeMasteryViewForStudent(view);
    }

    requireLiPermission(user, 'li.analytics.view');
    fail(403, 'CLASS_ACCESS_DENIED', 'Bạn không thuộc lớp môn học này.');
  });

  route('GET', '/learn/classes/:classId/mastery-summary', async ({ db, user, params, query }) => {
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.classId);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
    const enrolled = await db
      .prepare("SELECT 1 FROM class_enrollments WHERE subject_class_id = ? AND student_id = ? AND status IN ('ACTIVE','COMPLETED')")
      .get(cls.id, user.id);
    if (!enrolled) {
      fail(403, 'CLASS_ACCESS_DENIED', 'Bạn không thuộc danh sách học viên của lớp này.');
    }
    const eff = await resolveEffectiveLiConfig(db, {
      deploymentKey: scope.deploymentKey,
      tenantKey: scope.tenantKey,
      courseId: cls.course_id,
      classId: cls.id,
    });
    if (!eff.enabled) {
      return { enabled: false, student_view_enabled: false, disabled_reason: eff.disabled_reason || 'LEARNING_INTELLIGENCE_DISABLED' };
    }
    if (!(eff.student_visibility_enabled ?? eff.enable_student_view)) {
      if (query.get('silent') === '1') {
        return { enabled: false, student_view_enabled: false, disabled_reason: 'STUDENT_VIEW_DISABLED' };
      }
      fail(403, 'STUDENT_VIEW_DISABLED', 'Chức năng xem phân tích năng lực chưa được bật cho học viên.');
    }
    const view = await getStudentMasteryView(db, scope, {
      studentId: user.id,
      classId: cls.id,
      courseId: cls.course_id,
      evidenceScope: query.get('evidence_scope') || null,
      from: query.get('from') || null,
      to: query.get('to') || null,
      includeTimeline: query.get('include_timeline') !== '0',
      includeEvidence: false,
    });
    return sanitizeMasteryViewForStudent(view);
  });

  route('POST', '/classes/:classId/learning-intelligence/recompute', async ({ db, user, params, body, query }) => {
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    const cls = await db.prepare('SELECT * FROM subject_classes WHERE id = ?').get(params.classId);
    if (!cls) fail(404, 'CLASS_NOT_FOUND', 'Không tìm thấy lớp môn học.');
    const caps = await classCapabilities(db, user, cls);
    if (!hasLiPermission(user, 'li.config.manage') && !caps.can_manage_class) {
      fail(403, 'LI_PERMISSION_DENIED', 'Bạn không có quyền tính lại kết quả năng lực cho lớp này.');
    }
    if (!isAdmin(user) && !caps.can_manage_class) {
      assertDepartmentScope(user, cls.department_id);
    }

    const eff = await resolveEffectiveLiConfig(db, {
      deploymentKey: scope.deploymentKey,
      tenantKey: scope.tenantKey,
      courseId: cls.course_id,
      classId: cls.id,
    });
    if (!eff.enabled || !eff.profile || !eff.profile_version) {
      return { recomputed_students: 0, skipped: true, reason: eff.disabled_reason || 'LEARNING_INTELLIGENCE_DISABLED' };
    }

    const targetModelVersionId = body?.model_version_id ? String(body.model_version_id).trim() : null;
    if (targetModelVersionId) {
      const routed = await routeModelForConfig(db, scope, eff, {
        targetModelVersionId,
        requireProductionApproved: true,
      });
      if (!routed?.selected?.model_version || routed.selected.model_version.id !== targetModelVersionId) {
        fail(
          422,
          'MODEL_NOT_PRODUCTION_APPROVED',
          'Phiên bản mô hình chỉ định chưa đạt điều kiện sản xuất hoặc không thuộc Hồ sơ đánh giá của lớp.'
        );
      }
    }

    const targetStudentId = body?.student_id ? String(body.student_id).trim() : null;
    if (targetStudentId) {
      const enrolled = await db
        .prepare("SELECT 1 FROM class_enrollments WHERE subject_class_id = ? AND student_id = ? AND status IN ('ACTIVE','COMPLETED')")
        .get(cls.id, targetStudentId);
      if (!enrolled) {
        fail(404, 'STUDENT_NOT_IN_CLASS', 'Học viên không nằm trong danh sách lớp môn học này.');
      }
    }
    const studentIds = targetStudentId
      ? [targetStudentId]
      : (
          await db
            .prepare("SELECT student_id FROM class_enrollments WHERE subject_class_id = ? AND status IN ('ACTIVE','COMPLETED')")
            .all(cls.id)
        ).map((r) => r.student_id);

    const dktRoute = await routeModelForConfig(db, scope, eff, { preferredProviderCode: 'DKT', requireProductionApproved: true });
    const activeDktId =
      dktRoute?.selected?.provider_code === 'DKT' ? dktRoute.selected.model_version.id : null;

    let recomputed = 0;
    for (const sid of studentIds) {
      await enqueueStudentReplayJob(db, scope, {
        studentId: sid,
        profileId: eff.profile.id,
        profileVersionId: eff.profile_version.id,
        subjectClassId: cls.id,
        reason: text(body, 'reason', { max: 200 }) || 'MANUAL_RECOMPUTE',
      });
      const baseSeq = `${scope.deploymentKey}:${scope.tenantKey}:${sid}:${eff.profile.id}`;
      await leaseAndProcessOutboxJobs(db, scope, {
        batchSize: 50,
        sequenceKey: baseSeq,
      });
      if (activeDktId) {
        await leaseAndProcessOutboxJobs(db, scope, {
          batchSize: 20,
          sequenceKey: `${baseSeq}:dkt:${activeDktId}`,
        });
      }
      if (targetModelVersionId) {
        await rebuildStudentProfileMastery(db, scope, {
          studentId: sid,
          profileId: eff.profile.id,
          profileVersionId: eff.profile_version.id,
          modelVersionId: targetModelVersionId,
        });
      }
      recomputed += 1;
    }
    return { recomputed_students: recomputed, profile_id: eff.profile.id };
  });

  // 7. Phase 5 — Personalized Recommendations, Diagnostic Entry Check & Adaptive Practice
  route('GET', '/learn/classes/:classId/recommendations', async ({ db, user, params, query }) => {
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    return await getStudentLearningRecommendations(db, scope, {
      user,
      classId: params.classId,
      evidenceScope: query.get('evidence_scope') || 'CLASS',
      silent: query.get('silent') === '1',
    });
  });

  route('GET', '/learn/classes/:classId/practice-sessions', async ({ db, user, params, query }) => {
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    return await listStudentPracticeSessions(db, scope, {
      user,
      classId: params.classId,
      limit: Number(query.get('limit') || 15),
    });
  });

  route('POST', '/learn/classes/:classId/practice-sessions', async ({ db, user, params, body, query }) => {
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    const res = await createOrResumePracticeSession(db, scope, {
      user,
      classId: params.classId,
      body: body || {},
      jwtSecret,
    });
    return [res.created ? 201 : 200, res.session];
  });

  route('GET', '/learn/practice-sessions/:sessionId', async ({ db, user, params, query }) => {
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(null, query, scope);
    return await getPracticeSessionForStudent(db, scope, {
      user,
      sessionId: params.sessionId,
      jwtSecret,
    });
  });

  route('POST', '/learn/practice-sessions/:sessionId/submit', async ({ db, user, params, body, query }) => {
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return await submitPracticeSessionAnswer(db, scope, {
      user,
      sessionId: params.sessionId,
      body: body || {},
      jwtSecret,
    });
  });

  route('POST', '/learn/practice-sessions/:sessionId/complete', async ({ db, user, params, body, query }) => {
    const scope = await resolveLiScope(db, user);
    assertNoClientScopeSpoofing(body, query, scope);
    return await completePracticeSession(db, scope, {
      user,
      sessionId: params.sessionId,
      body: body || {},
      jwtSecret,
    });
  });
}
