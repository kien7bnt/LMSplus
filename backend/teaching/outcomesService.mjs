/**
 * LMSPLUS Phase 2 — Chuẩn hóa Chuẩn đầu ra (CLO, PLO), Ma trận PLO–CLO theo phiên bản & Báo cáo độ phủ.
 */

import crypto from 'node:crypto';
import { fail, nowIso, oneOf, text, tx } from './http.mjs';
import {
  canApproveDepartmentAcademic,
  canManageCourse,
  canViewCourse,
  isAdmin,
  isHeadOfDepartment,
  isInstructor,
  isStaff,
  safeJson,
  sameDept,
} from './scope.mjs';
import {
  assertCourseEditable,
  assertCurriculumEditable,
  createCourseDraftFromPublished,
  getEffectiveCourseLifecycle,
  getEffectiveCurriculumLifecycle,
  requireApprovePermission,
  syncCourseClosFromArray,
} from './curriculumLifecycleService.mjs';

const VALID_BLOOM_LEVELS = ['REMEMBER', 'UNDERSTAND', 'APPLY', 'ANALYZE', 'EVALUATE', 'CREATE'];
const VALID_MAPPING_LEVELS = ['I', 'R', 'M'];

async function requireCourseRow(db, id) {
  const c = await db.prepare('SELECT * FROM courses WHERE id = ?').get(id);
  if (!c) fail(404, 'COURSE_NOT_FOUND', 'Không tìm thấy môn học.');
  return c;
}

async function requireCurriculumRow(db, id) {
  const c = await db.prepare('SELECT * FROM curricula WHERE id = ?').get(id);
  if (!c) fail(404, 'CURRICULUM_NOT_FOUND', 'Không tìm thấy khung chương trình.');
  return c;
}

function assertCurriculumViewScope(user, curr) {
  if (!isAdmin(user) && !isStaff(user) && !isHeadOfDepartment(user) && !isInstructor(user)) {
    fail(403, 'PROGRAM_ACCESS_DENIED', 'Bạn không có quyền truy cập khung chương trình.');
  }
  if (!isAdmin(user) && !sameDept(user, curr.department_id)) {
    fail(403, 'OUT_OF_SCOPE', 'Bạn không có quyền truy cập khung chương trình ngoài đơn vị phụ trách.');
  }
}

export async function computePloCloMatrixState(db, curr, versionId = null) {
  let versionRow = null;
  if (versionId) {
    versionRow = await db
      .prepare('SELECT * FROM curriculum_versions WHERE id = ? AND curriculum_id = ?')
      .get(versionId, curr.id);
    if (!versionRow) fail(404, 'CURRICULUM_VERSION_NOT_FOUND', 'Không tìm thấy phiên bản khung chương trình.');
  }

  const versions = await db
    .prepare('SELECT id, version_number, version_label, status, published_at FROM curriculum_versions WHERE curriculum_id = ? ORDER BY version_number DESC')
    .all(curr.id);

  let plos = [];
  let subjects = [];
  let mappings = [];

  if (versionRow) {
    const snap = safeJson(versionRow.snapshot_json, {});
    const tablePlos = await db
      .prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id = ? ORDER BY sort_order, code')
      .all(curr.id, versionRow.id);
    plos = tablePlos.length > 0 ? tablePlos : (Array.isArray(snap.plos) ? snap.plos : []);

    const tableMaps = await db
      .prepare('SELECT * FROM plo_clo_mappings WHERE curriculum_id = ? AND curriculum_version_id = ?')
      .all(curr.id, versionRow.id);
    mappings = tableMaps.length > 0 ? tableMaps : (Array.isArray(snap.plo_clo_mappings) ? snap.plo_clo_mappings : []);

    const snapSubjects = Array.isArray(snap.subjects) ? snap.subjects : [];
    for (const s of snapSubjects) {
      let subjectClos = [];
      let cvHasNonEmptyClos = false;
      if (s.course_version_id) {
        subjectClos = await db
          .prepare('SELECT * FROM course_clos WHERE course_version_id = ? ORDER BY sort_order, code')
          .all(s.course_version_id);
        if (subjectClos.length === 0) {
          const cv = await db.prepare('SELECT snapshot_json FROM course_versions WHERE id = ?').get(s.course_version_id);
          const cvSnap = safeJson(cv?.snapshot_json, {});
          if (Array.isArray(cvSnap.clos) && cvSnap.clos.length > 0) {
            cvHasNonEmptyClos = true;
            subjectClos = cvSnap.clos;
          }
        }
      }
      if (subjectClos.length === 0 && !cvHasNonEmptyClos) {
        const mappedCloIdsForCourse = [...new Set(mappings.filter((m) => m.course_id === s.course_id && m.clo_id).map((m) => m.clo_id))];
        if (mappedCloIdsForCourse.length > 0 || !s.course_version_id) {
          const legacyClos = await db
            .prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code')
            .all(s.course_id);
          if (legacyClos.length > 0) subjectClos = legacyClos;
        }
      }
      if (subjectClos.length === 0 && Array.isArray(s.outcomes)) {
        subjectClos = s.outcomes.map((o, i) => ({
          id: o.id || `snap_clo_${s.course_id}_${i + 1}`,
          course_id: s.course_id,
          course_version_id: s.course_version_id || null,
          code: o.code || `CLO${i + 1}`,
          title: o.title || o.code || `CLO${i + 1}`,
          description: o.description || o.text || '',
        }));
      }
      subjects.push({
        course_id: s.course_id,
        course_code: s.course_code || s.code,
        course_title: s.course_title || s.title,
        course_version_id: s.course_version_id || null,
        course_version_number: s.course_version_number || null,
        course_version_label: s.course_version_label || null,
        clos: subjectClos,
      });
    }
  } else {
    plos = await db
      .prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id IS NULL ORDER BY sort_order, code')
      .all(curr.id);

    const subRows = await db
      .prepare(
        `SELECT cs.course_id, cs.semester_order, cs.sort_order, cs.is_mandatory,
                c.code AS course_code, c.title AS course_title, c.published_version_id, c.version_code
         FROM curriculum_subjects cs
         JOIN courses c ON c.id = cs.course_id
         WHERE cs.curriculum_id = ?
         ORDER BY cs.semester_order, cs.sort_order, cs.id`
      )
      .all(curr.id);

    for (const s of subRows) {
      let targetVer = null;
      if (s.published_version_id) {
        targetVer = await db
          .prepare("SELECT id, version_number, version_label FROM course_versions WHERE id = ? AND status = 'PUBLISHED'")
          .get(s.published_version_id);
      }
      if (!targetVer) {
        targetVer = await db
          .prepare("SELECT id, version_number, version_label FROM course_versions WHERE course_id = ? AND status = 'PUBLISHED' ORDER BY version_number DESC LIMIT 1")
          .get(s.course_id);
      }

      // Ở bản nháp khung: cho phép ghép theo CLO của phiên bản môn đã ban hành (nếu có) và/hoặc CLO nháp hiện tại
      let clos = targetVer
        ? await db.prepare('SELECT * FROM course_clos WHERE course_version_id = ? ORDER BY sort_order, code').all(targetVer.id)
        : [];
      let resolvedVer = targetVer;
      if (clos.length === 0) {
        clos = await db.prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code').all(s.course_id);
        if (clos.length > 0 && !targetVer) resolvedVer = null;
      }
      subjects.push({
        course_id: s.course_id,
        course_code: s.course_code,
        course_title: s.course_title,
        course_version_id: resolvedVer?.id || null,
        course_version_number: resolvedVer?.version_number || null,
        course_version_label: resolvedVer?.version_label || s.version_code || null,
        clos,
      });
    }

    mappings = await db
      .prepare('SELECT * FROM plo_clo_mappings WHERE curriculum_id = ? AND curriculum_version_id IS NULL')
      .all(curr.id);
  }

  return { versionRow, versions, plos, subjects, mappings };
}

/** Tổng hợp chuẩn đầu ra PLO, CLO môn học, ma trận đóng góp I/R/M và báo cáo độ phủ. */
export async function buildPloCloCoverageReport(db, curr, versionId = null) {
  const { versionRow, versions, plos, subjects, mappings } = await computePloCloMatrixState(db, curr, versionId);

  const cloMeta = new Map();
  const cloMetaByCode = new Map();
  for (const s of subjects) {
    for (const cl of s.clos || []) {
      const enriched = {
        ...cl,
        course_id: s.course_id,
        course_code: s.course_code,
        course_title: s.course_title,
        course_version_id: s.course_version_id,
        course_version_label: s.course_version_label,
      };
      cloMeta.set(cl.id, enriched);
      if (cl.code) cloMetaByCode.set(`${s.course_id}:${String(cl.code).toUpperCase()}`, enriched);
    }
  }

  const levelCountsTotal = { I: 0, R: 0, M: 0 };
  const mappedCloIds = new Set();
  const ploReport = plos.map((p) => {
    const myMaps = mappings.filter((m) => m.plo_id === p.id);
    const lvlCounts = { I: 0, R: 0, M: 0 };
    const courseIds = new Set();
    let weightSum = 0;
    const items = myMaps.map((m) => {
      if (lvlCounts[m.mapping_level] !== undefined) {
        lvlCounts[m.mapping_level]++;
        levelCountsTotal[m.mapping_level]++;
      }
      const meta =
        cloMeta.get(m.clo_id) ||
        (m.clo_code ? cloMetaByCode.get(`${m.course_id}:${String(m.clo_code).toUpperCase()}`) : null);
      if (meta?.id) mappedCloIds.add(meta.id);
      if (m.clo_id) mappedCloIds.add(m.clo_id);
      courseIds.add(m.course_id);
      if (m.contribution_weight !== null && m.contribution_weight !== undefined) {
        weightSum += Number(m.contribution_weight);
      }
      return {
        id: m.id,
        clo_id: meta?.id || m.clo_id,
        clo_code: meta?.code || m.clo_code || '',
        clo_description: meta?.description || '',
        course_id: m.course_id,
        course_code: meta?.course_code || '',
        course_title: meta?.course_title || '',
        course_version_id: m.course_version_id || meta?.course_version_id || null,
        mapping_level: m.mapping_level,
        contribution_weight: m.contribution_weight !== null && m.contribution_weight !== undefined ? Number(m.contribution_weight) : null,
        evidence: m.evidence || '',
        assessment_method: m.assessment_method || '',
      };
    });

    return {
      plo_id: p.id,
      code: p.code,
      title: p.title || p.code,
      description: p.description,
      assessment_level: p.assessment_level || '',
      evidence: p.evidence || '',
      is_covered: myMaps.length > 0,
      has_mastered: lvlCounts.M > 0,
      mapped_clos_count: myMaps.length,
      courses_count: courseIds.size,
      level_counts: lvlCounts,
      total_contribution_weight: Math.round(weightSum * 100) / 100,
      mappings: items,
    };
  });

  const uncoveredPlos = ploReport.filter((p) => !p.is_covered);
  const plosWithoutMastered = ploReport.filter((p) => !p.has_mastered);

  const allClos = [];
  const courseReport = subjects.map((s) => {
    const clos = s.clos || [];
    const linked = clos.filter((c) => mappedCloIds.has(c.id));
    const unlinked = clos.filter((c) => !mappedCloIds.has(c.id));
    for (const c of clos) allClos.push({ ...c, course_id: s.course_id, course_code: s.course_code, course_title: s.course_title });
    const crsMaps = mappings.filter((m) => m.course_id === s.course_id);
    return {
      course_id: s.course_id,
      course_code: s.course_code,
      course_title: s.course_title,
      course_version_id: s.course_version_id,
      course_version_label: s.course_version_label,
      total_clos: clos.length,
      mapped_clos: linked.length,
      unlinked_clos: unlinked.length,
      mappings_count: crsMaps.length,
      unlinked_clo_items: unlinked.map((u) => ({ id: u.id, code: u.code, description: u.description })),
    };
  });

  const unlinkedClos = allClos.filter((c) => !mappedCloIds.has(c.id)).map((c) => ({
    id: c.id,
    code: c.code,
    description: c.description,
    course_id: c.course_id,
    course_code: c.course_code,
    course_title: c.course_title,
  }));

  const coveredPlosCount = ploReport.filter((p) => p.is_covered).length;
  return {
    curriculum_id: curr.id,
    scope_version_id: versionRow?.id || null,
    versionRow,
    versions,
    plos,
    subjects,
    mappings,
    summary: {
      total_plos: ploReport.length,
      covered_plos: coveredPlosCount,
      uncovered_plos: uncoveredPlos.length,
      mastered_plos: ploReport.filter((p) => p.has_mastered).length,
      coverage_pct: ploReport.length > 0 ? Math.round((coveredPlosCount / ploReport.length) * 100) : 0,
      total_clos: allClos.length,
      mapped_clos: allClos.length - unlinkedClos.length,
      unlinked_clos: unlinkedClos.length,
      total_mappings: mappings.length,
      level_counts: levelCountsTotal,
    },
    plo_report: ploReport,
    uncovered_plos: uncoveredPlos,
    plos_without_mastered: plosWithoutMastered,
    course_report: courseReport,
    unlinked_clos: unlinkedClos,
  };
}

export function registerOutcomesAndMatrixRoutes(route) {
  // =========================================================================
  // 1. CHUẨN ĐẦU RA MÔN HỌC (CLO) — THUỘC PHIÊN BẢN MÔN HỌC
  // =========================================================================

  route('GET', '/courses/:id/clos', async ({ db, user, params, url }) => {
    const course = await requireCourseRow(db, params.id);
    if (!await canViewCourse(db, user, course)) {
      fail(403, 'COURSE_ACCESS_DENIED', 'Bạn không có quyền xem chuẩn đầu ra môn học này.');
    }
    const versionId = (url.searchParams.get('version_id') || '').trim() || null;
    if (versionId) {
      const ver = await db.prepare('SELECT id, version_number, version_label, status, published_at FROM course_versions WHERE id = ? AND course_id = ?').get(versionId, course.id);
      if (!ver) fail(404, 'VERSION_NOT_FOUND', 'Không tìm thấy phiên bản môn học.');
      let items = await db.prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id = ? ORDER BY sort_order, code').all(course.id, ver.id);
      if (items.length === 0) {
        const verFull = await db.prepare('SELECT snapshot_json FROM course_versions WHERE id = ?').get(ver.id);
        const snap = safeJson(verFull?.snapshot_json, {});
        items = Array.isArray(snap.clos) ? snap.clos : [];
      }
      const versions = await db.prepare('SELECT id, version_number, version_label, status, published_at FROM course_versions WHERE course_id = ? ORDER BY version_number DESC').all(course.id);
      return {
        course: {
          id: course.id,
          code: course.code,
          title: course.title,
          lifecycle_status: getEffectiveCourseLifecycle(course),
          version_code: course.version_code || 'v2026.1',
          published_version_id: course.published_version_id || null,
        },
        scope_version_id: ver.id,
        version: ver,
        is_editable: false,
        items,
        versions,
      };
    }

    let items = await db
      .prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code')
      .all(course.id);
    if (items.length === 0) {
      const legacy = safeJson(course.outcomes_json, []);
      if (Array.isArray(legacy) && legacy.length > 0) {
        items = await syncCourseClosFromArray(db, course.id, legacy);
      }
    }
    const versions = await db.prepare('SELECT id, version_number, version_label, status, published_at FROM course_versions WHERE course_id = ? ORDER BY version_number DESC').all(course.id);
    const eff = getEffectiveCourseLifecycle(course);

    return {
      course: {
        id: course.id,
        code: course.code,
        title: course.title,
        lifecycle_status: eff,
        version_code: course.version_code || 'v2026.1',
        published_version_id: course.published_version_id || null,
      },
      scope_version_id: null,
      version: null,
      is_editable: canManageCourse(db, user, course) && eff === 'DRAFT',
      items,
      versions,
    };
  });

  route('POST', '/courses/:id/clos', async ({ db, user, body, params }) => {
    const course = await requireCourseRow(db, params.id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền thêm chuẩn đầu ra CLO.');
    if (getEffectiveCourseLifecycle(course) === 'PUBLISHED' && body.fork_new_version === true) {
      await createCourseDraftFromPublished(db, course, user);
    } else {
      assertCourseEditable(course, 'thêm chuẩn đầu ra CLO');
    }

    const existing = await db.prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code').all(course.id);
    const code = (body.code ? text(body, 'code', { required: true, max: 32, label: 'mã CLO' }) : `CLO${existing.length + 1}`).toUpperCase();
    if (existing.some((r) => String(r.code || '').toUpperCase() === code)) {
      fail(409, 'DUPLICATE', `Mã chuẩn đầu ra "${code}" đã tồn tại trong bản nháp môn học.`);
    }
    const description = text(body, 'description', { max: 1500, label: 'mô tả CLO' }) || text(body, 'text', { required: true, max: 1500, label: 'mô tả CLO' });
    const title = text(body, 'title', { max: 160, label: 'tên CLO' }) || code;
    const bloomLevel = body.bloom_level ? oneOf(body, 'bloom_level', VALID_BLOOM_LEVELS, { required: true, label: 'mức độ nhận thức' }) : null;
    const assessmentLevel = text(body, 'assessment_level', { max: 120, label: 'mức độ đánh giá' }) || '';
    const evidence = text(body, 'evidence', { max: 500, label: 'minh chứng' }) || '';
    const sortOrder = Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : (existing.length + 1) * 10;

    const id = `clo_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();
    await tx(db, async () => {
      await db
        .prepare(
          `INSERT INTO course_clos (id, course_id, course_version_id, source_clo_id, code, title, description, bloom_level, assessment_level, evidence, sort_order, created_at, updated_at)
           VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, course.id, code, title, description, bloomLevel, assessmentLevel, evidence, sortOrder, now, now);
      const nextList = await db.prepare('SELECT code, description FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code').all(course.id);
      await db.prepare('UPDATE courses SET outcomes_json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(nextList.map((x) => ({ code: x.code, text: x.description }))), now, course.id);
    });

    return [201, await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(id)];
  });

  route('PATCH', '/clos/:cloId', async ({ db, user, body, params }) => {
    const clo = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(params.cloId);
    if (!clo) fail(404, 'CLO_NOT_FOUND', 'Không tìm thấy chuẩn đầu ra CLO.');
    if (clo.course_version_id) {
      fail(409, 'VERSION_SNAPSHOT_IMMUTABLE', 'CLO thuộc phiên bản môn học đã phát hành là bất biến, không thể chỉnh sửa.');
    }
    const course = await requireCourseRow(db, clo.course_id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền chỉnh sửa CLO.');
    assertCourseEditable(course, 'chỉnh sửa chuẩn đầu ra CLO');

    const updates = {};
    if ('code' in body) {
      const nextCode = text(body, 'code', { required: true, max: 32, label: 'mã CLO' }).toUpperCase();
      const dup = await db
        .prepare('SELECT id FROM course_clos WHERE course_id = ? AND course_version_id IS NULL AND UPPER(code) = UPPER(?) AND id <> ?')
        .get(course.id, nextCode, clo.id);
      if (dup) fail(409, 'DUPLICATE', `Mã "${nextCode}" đã tồn tại.`);
      updates.code = nextCode;
    }
    if ('title' in body) updates.title = text(body, 'title', { max: 160, label: 'tên CLO' }) || (updates.code || clo.code);
    if ('description' in body || 'text' in body) {
      updates.description = text(body, 'description', { max: 1500, label: 'mô tả CLO' }) || text(body, 'text', { required: true, max: 1500, label: 'mô tả CLO' });
    }
    if ('bloom_level' in body) updates.bloom_level = body.bloom_level ? oneOf(body, 'bloom_level', VALID_BLOOM_LEVELS, { required: true, label: 'mức độ nhận thức' }) : null;
    if ('assessment_level' in body) updates.assessment_level = text(body, 'assessment_level', { max: 120, label: 'mức độ đánh giá' }) || '';
    if ('evidence' in body) updates.evidence = text(body, 'evidence', { max: 500, label: 'minh chứng' }) || '';
    if ('sort_order' in body && Number.isFinite(Number(body.sort_order))) updates.sort_order = Number(body.sort_order);

    const keys = Object.keys(updates);
    if (keys.length > 0) {
      const now = nowIso();
      await tx(db, async () => {
        await db
          .prepare(`UPDATE course_clos SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
          .run(...keys.map((k) => updates[k]), now, clo.id);
        const nextList = await db.prepare('SELECT code, description FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code').all(course.id);
        await db.prepare('UPDATE courses SET outcomes_json = ?, updated_at = ? WHERE id = ?')
          .run(JSON.stringify(nextList.map((x) => ({ code: x.code, text: x.description }))), now, course.id);
      });
    }
    return await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(clo.id);
  });

  route('DELETE', '/clos/:cloId', async ({ db, user, params }) => {
    const clo = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(params.cloId);
    if (!clo) fail(404, 'CLO_NOT_FOUND', 'Không tìm thấy chuẩn đầu ra CLO.');
    if (clo.course_version_id) {
      fail(409, 'VERSION_SNAPSHOT_IMMUTABLE', 'CLO thuộc phiên bản môn học đã phát hành là bất biến, không thể xóa.');
    }
    const course = await requireCourseRow(db, clo.course_id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền xóa CLO.');
    assertCourseEditable(course, 'xóa chuẩn đầu ra CLO');

    const now = nowIso();
    await tx(db, async () => {
      await db.prepare('DELETE FROM plo_clo_mappings WHERE clo_id = ? AND curriculum_version_id IS NULL').run(clo.id);
      await db.prepare('DELETE FROM course_clos WHERE id = ? AND course_version_id IS NULL').run(clo.id);
      const nextList = await db.prepare('SELECT code, description FROM course_clos WHERE course_id = ? AND course_version_id IS NULL ORDER BY sort_order, code').all(course.id);
      await db.prepare('UPDATE courses SET outcomes_json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(nextList.map((x) => ({ code: x.code, text: x.description }))), now, course.id);
    });
    return { deleted_id: clo.id };
  });

  route('PUT', '/courses/:id/clos', async ({ db, user, body, params }) => {
    const course = await requireCourseRow(db, params.id);
    if (!canManageCourse(db, user, course)) fail(403, 'COURSE_MANAGE_FORBIDDEN', 'Bạn không có quyền cập nhật danh sách CLO.');
    if (getEffectiveCourseLifecycle(course) === 'PUBLISHED' && body.fork_new_version === true) {
      await createCourseDraftFromPublished(db, course, user);
    } else {
      assertCourseEditable(course, 'cập nhật danh sách CLO');
    }
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const items = await tx(db, async () => await syncCourseClosFromArray(db, course.id, rawItems));
    return { course_id: course.id, items };
  });

  // =========================================================================
  // 2. CHUẨN ĐẦU RA CHƯƠNG TRÌNH (PLO) — THUỘC PHIÊN BẢN KHUNG CT
  // =========================================================================

  route('GET', '/curricula/:id/plos', async ({ db, user, params, url }) => {
    const curr = await requireCurriculumRow(db, params.id);
    assertCurriculumViewScope(user, curr);
    const versionId = (url.searchParams.get('version_id') || '').trim() || null;
    const versions = await db
      .prepare('SELECT id, version_number, version_label, status, published_at FROM curriculum_versions WHERE curriculum_id = ? ORDER BY version_number DESC')
      .all(curr.id);

    if (versionId) {
      const ver = await db.prepare('SELECT * FROM curriculum_versions WHERE id = ? AND curriculum_id = ?').get(versionId, curr.id);
      if (!ver) fail(404, 'CURRICULUM_VERSION_NOT_FOUND', 'Không tìm thấy phiên bản khung chương trình.');
      let items = await db
        .prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id = ? ORDER BY sort_order, code')
        .all(curr.id, ver.id);
      if (items.length === 0) {
        const snap = safeJson(ver.snapshot_json, {});
        items = Array.isArray(snap.plos) ? snap.plos : [];
      }
      return {
        curriculum: {
          id: curr.id,
          code: curr.code,
          title: curr.title,
          lifecycle_status: getEffectiveCurriculumLifecycle(curr),
          version: curr.version,
        },
        scope_version_id: ver.id,
        is_editable: false,
        items,
        versions,
      };
    }

    const items = await db
      .prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id IS NULL ORDER BY sort_order, code')
      .all(curr.id);
    const eff = getEffectiveCurriculumLifecycle(curr);
    const canManage = isAdmin(user) || ((isStaff(user) || isHeadOfDepartment(user)) && sameDept(user, curr.department_id));

    return {
      curriculum: {
        id: curr.id,
        code: curr.code,
        title: curr.title,
        lifecycle_status: eff,
        version: curr.version,
      },
      scope_version_id: null,
      is_editable: canManage && eff === 'DRAFT',
      items,
      versions,
    };
  });

  route('POST', '/curricula/:id/plos', async ({ db, user, body, params }) => {
    const curr = await requireCurriculumRow(db, params.id);
    requireApprovePermission(user, curr.department_id);
    assertCurriculumEditable(curr, 'thêm chuẩn đầu ra PLO');

    const existing = await db
      .prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id IS NULL ORDER BY sort_order, code')
      .all(curr.id);
    const code = (body.code ? text(body, 'code', { required: true, max: 32, label: 'mã PLO' }) : `PLO${existing.length + 1}`).toUpperCase();
    if (existing.some((r) => String(r.code || '').toUpperCase() === code)) {
      fail(409, 'DUPLICATE', `Mã chuẩn đầu ra chương trình "${code}" đã tồn tại.`);
    }
    const description = text(body, 'description', { required: true, min: 3, max: 1500, label: 'mô tả PLO' });
    const title = text(body, 'title', { max: 160, label: 'tên PLO' }) || code;
    const assessmentLevel = text(body, 'assessment_level', { max: 120, label: 'mức độ đánh giá' }) || '';
    const evidence = text(body, 'evidence', { max: 500, label: 'minh chứng' }) || '';
    const sortOrder = Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : (existing.length + 1) * 10;
    const id = `plo_${crypto.randomBytes(5).toString('hex')}`;
    const now = nowIso();

    await db
      .prepare(
        `INSERT INTO curriculum_plos (id, curriculum_id, curriculum_version_id, source_plo_id, code, title, description, assessment_level, evidence, sort_order, created_at, updated_at)
         VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, curr.id, code, title, description, assessmentLevel, evidence, sortOrder, now, now);

    return [201, await db.prepare('SELECT * FROM curriculum_plos WHERE id = ?').get(id)];
  });

  route('PATCH', '/plos/:ploId', async ({ db, user, body, params }) => {
    const plo = await db.prepare('SELECT * FROM curriculum_plos WHERE id = ?').get(params.ploId);
    if (!plo) fail(404, 'PLO_NOT_FOUND', 'Không tìm thấy chuẩn đầu ra PLO.');
    if (plo.curriculum_version_id) {
      fail(409, 'VERSION_SNAPSHOT_IMMUTABLE', 'PLO thuộc phiên bản Khung chương trình đã ban hành là bất biến.');
    }
    const curr = await requireCurriculumRow(db, plo.curriculum_id);
    requireApprovePermission(user, curr.department_id);
    assertCurriculumEditable(curr, 'chỉnh sửa chuẩn đầu ra PLO');

    const updates = {};
    if ('code' in body) {
      const nextCode = text(body, 'code', { required: true, max: 32, label: 'mã PLO' }).toUpperCase();
      const dup = await db
        .prepare('SELECT id FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id IS NULL AND UPPER(code) = UPPER(?) AND id <> ?')
        .get(curr.id, nextCode, plo.id);
      if (dup) fail(409, 'DUPLICATE', `Mã "${nextCode}" đã tồn tại trong khung chương trình.`);
      updates.code = nextCode;
    }
    if ('title' in body) updates.title = text(body, 'title', { max: 160, label: 'tên PLO' }) || (updates.code || plo.code);
    if ('description' in body) updates.description = text(body, 'description', { required: true, min: 3, max: 1500, label: 'mô tả PLO' });
    if ('assessment_level' in body) updates.assessment_level = text(body, 'assessment_level', { max: 120, label: 'mức độ đánh giá' }) || '';
    if ('evidence' in body) updates.evidence = text(body, 'evidence', { max: 500, label: 'minh chứng' }) || '';
    if ('sort_order' in body && Number.isFinite(Number(body.sort_order))) updates.sort_order = Number(body.sort_order);

    const keys = Object.keys(updates);
    if (keys.length > 0) {
      await db
        .prepare(`UPDATE curriculum_plos SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
        .run(...keys.map((k) => updates[k]), nowIso(), plo.id);
    }
    return await db.prepare('SELECT * FROM curriculum_plos WHERE id = ?').get(plo.id);
  });

  route('DELETE', '/plos/:ploId', async ({ db, user, params }) => {
    const plo = await db.prepare('SELECT * FROM curriculum_plos WHERE id = ?').get(params.ploId);
    if (!plo) fail(404, 'PLO_NOT_FOUND', 'Không tìm thấy chuẩn đầu ra PLO.');
    if (plo.curriculum_version_id) {
      fail(409, 'VERSION_SNAPSHOT_IMMUTABLE', 'PLO thuộc phiên bản Khung chương trình đã ban hành là bất biến.');
    }
    const curr = await requireCurriculumRow(db, plo.curriculum_id);
    requireApprovePermission(user, curr.department_id);
    assertCurriculumEditable(curr, 'xóa chuẩn đầu ra PLO');

    await tx(db, async () => {
      await db.prepare('DELETE FROM plo_clo_mappings WHERE plo_id = ? AND curriculum_version_id IS NULL').run(plo.id);
      await db.prepare('DELETE FROM curriculum_plos WHERE id = ? AND curriculum_version_id IS NULL').run(plo.id);
    });
    return { deleted_id: plo.id };
  });

  // =========================================================================
  // 3. MA TRẬN PLO – CLO THEO PHIÊN BẢN & BÁO CÁO ĐỘ PHỦ CHUẨN ĐẦU RA
  // =========================================================================

  route('GET', '/curricula/:id/plo-clo-matrix', async ({ db, user, params, url }) => {
    const curr = await requireCurriculumRow(db, params.id);
    assertCurriculumViewScope(user, curr);
    const versionId = (url.searchParams.get('version_id') || '').trim() || null;
    const { versionRow, versions, plos, subjects, mappings } = await computePloCloMatrixState(db, curr, versionId);
    const eff = getEffectiveCurriculumLifecycle(curr);
    const canManage = isAdmin(user) || ((isStaff(user) || isHeadOfDepartment(user)) && sameDept(user, curr.department_id));

    return {
      curriculum: {
        id: curr.id,
        code: curr.code,
        title: curr.title,
        lifecycle_status: eff,
        version: curr.version,
      },
      scope_version_id: versionRow?.id || null,
      version: versionRow ? { id: versionRow.id, version_number: versionRow.version_number, version_label: versionRow.version_label, published_at: versionRow.published_at } : null,
      is_editable: !versionRow && canManage && eff === 'DRAFT',
      plos,
      subjects,
      mappings,
      versions,
    };
  });

  route('PUT', '/curricula/:id/plo-clo-matrix', async ({ db, user, body, params }) => {
    const curr = await requireCurriculumRow(db, params.id);
    requireApprovePermission(user, curr.department_id);
    assertCurriculumEditable(curr, 'cập nhật ma trận PLO–CLO');

    const rawMappings = Array.isArray(body.mappings) ? body.mappings : [];
    const draftPloIds = new Set(
      (await db.prepare('SELECT id FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id IS NULL').all(curr.id)).map((r) => r.id)
    );
    const subjectCourseIds = new Set(
      (await db.prepare('SELECT course_id FROM curriculum_subjects WHERE curriculum_id = ?').all(curr.id)).map((r) => r.course_id)
    );

    const validated = [];
    const seenPairs = new Set();
    for (const m of rawMappings) {
      const ploId = text(m || {}, 'plo_id', { required: true, max: 64, label: 'PLO' });
      const cloId = text(m || {}, 'clo_id', { required: true, max: 64, label: 'CLO' });
      if (!draftPloIds.has(ploId)) {
        fail(422, 'INVALID_PLO_REFERENCE', `PLO (${ploId}) không thuộc bản nháp Khung chương trình này.`);
      }
      const cloRow = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(cloId);
      if (!cloRow) fail(404, 'CLO_NOT_FOUND', `Không tìm thấy CLO (${cloId}).`);
      if (!subjectCourseIds.has(cloRow.course_id)) {
        fail(422, 'COURSE_NOT_IN_CURRICULUM', `CLO "${cloRow.code}" thuộc môn học chưa được đưa vào Khung chương trình này.`);
      }

      let courseVersionId = m?.course_version_id ? String(m.course_version_id).trim() : (cloRow.course_version_id || null);
      if (courseVersionId) {
        const cv = await db.prepare("SELECT id, course_id, status FROM course_versions WHERE id = ? AND course_id = ?").get(courseVersionId, cloRow.course_id);
        if (!cv || cv.status !== 'PUBLISHED') {
          fail(422, 'INVALID_COURSE_VERSION_REFERENCE', `Phiên bản môn học (${courseVersionId}) không khớp hoặc chưa phát hành.`);
        }
        if (cloRow.course_version_id && cloRow.course_version_id !== cv.id) {
          fail(422, 'CLO_VERSION_MISMATCH', `CLO (${cloId}) không thuộc phiên bản môn học (${cv.id}).`);
        }
      }

      const level = oneOf(m || {}, 'mapping_level', VALID_MAPPING_LEVELS, { required: true, label: 'mức đóng góp (I/R/M)' });
      const rawWeight = m?.contribution_weight;
      let weight = null;
      if (rawWeight !== null && rawWeight !== undefined && rawWeight !== '') {
        const wNum = Number(rawWeight);
        if (Number.isNaN(wNum) || wNum < 0 || wNum > 100) {
          fail(422, 'VALIDATION_ERROR', 'Trọng số đóng góp phải trong khoảng 0–100%.');
        }
        weight = Math.round(wNum * 100) / 100;
      }

      const pairKey = `${ploId}:${cloId}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      validated.push({
        plo_id: ploId,
        course_id: cloRow.course_id,
        course_version_id: courseVersionId,
        clo_id: cloRow.id,
        mapping_level: level,
        contribution_weight: weight,
        evidence: String(m?.evidence || '').trim().slice(0, 500),
        assessment_method: String(m?.assessment_method || '').trim().slice(0, 200),
      });
    }

    const now = nowIso();
    await tx(db, async () => {
      await db.prepare('DELETE FROM plo_clo_mappings WHERE curriculum_id = ? AND curriculum_version_id IS NULL').run(curr.id);
      for (const v of validated) {
        await db
          .prepare(
            `INSERT INTO plo_clo_mappings (
               id, curriculum_id, curriculum_version_id, plo_id, course_id, course_version_id, clo_id,
               mapping_level, contribution_weight, evidence, assessment_method, created_at, updated_at
             ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            `pcm_${crypto.randomBytes(5).toString('hex')}`,
            curr.id,
            v.plo_id,
            v.course_id,
            v.course_version_id,
            v.clo_id,
            v.mapping_level,
            v.contribution_weight,
            v.evidence,
            v.assessment_method,
            now,
            now
          );
      }
    });

    return {
      curriculum_id: curr.id,
      mappings_count: validated.length,
      mappings: await db.prepare('SELECT * FROM plo_clo_mappings WHERE curriculum_id = ? AND curriculum_version_id IS NULL').all(curr.id),
    };
  });

  route('GET', '/curricula/:id/plo-clo-coverage', async ({ db, user, params, url }) => {
    const curr = await requireCurriculumRow(db, params.id);
    assertCurriculumViewScope(user, curr);
    const versionId = (url.searchParams.get('version_id') || '').trim() || null;
    const report = await buildPloCloCoverageReport(db, curr, versionId);
    return {
      curriculum_id: report.curriculum_id,
      scope_version_id: report.scope_version_id,
      versions: report.versions,
      summary: report.summary,
      plo_report: report.plo_report,
      uncovered_plos: report.uncovered_plos,
      plos_without_mastered: report.plos_without_mastered,
      course_report: report.course_report,
      unlinked_clos: report.unlinked_clos,
    };
  });
}
