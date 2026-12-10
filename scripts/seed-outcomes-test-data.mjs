#!/usr/bin/env node
/**
 * LMSPLUS — Chuẩn hóa & Khởi tạo Bộ Dữ liệu Kiểm thử Đầy đủ cho Tính năng Chuẩn đầu ra (Đào tạo ngắn hạn).
 *
 * Script chạy an toàn, idempotent trên cả SQLite (`database/lmsplus_elearning.sqlite`) và PostgreSQL 18 (`LMSPLUS_DB_CLIENT=postgres`):
 *  - Bảo toàn toàn bộ Thời khóa biểu, Phòng trực tuyến, Điểm danh, Nhật ký, Giờ giảng, Diễn đàn, Wiki hiện có.
 *  - Chuẩn hóa toàn bộ `course_clos` của 5 môn (WEB201, BE202, PY101, GENAI102, ENG301) sang mã CĐR01..03,
 *    gắn đầy đủ nhóm chuẩn đầu ra, phương thức đánh giá (SCORE / INSTRUCTOR), ngưỡng đạt, bắt buộc đạt & phiên bản snapshot.
 *  - Chuẩn hóa toàn bộ `curriculum_plos` của 3 khung CT sang CĐR01..04 (ALL / ANY) + bật điều kiện hoàn thành `require_mandatory_outcomes`.
 *  - Liên kết chuẩn đầu ra với Câu hỏi, Bài tập & Đề kiểm tra; bổ sung bài thi/bài tập lớp & lượt làm/chấm điểm thực tế cho mọi lớp.
 *  - Đồng bộ `cohort_outcome_configs` cho 3 Khóa học & tính kết quả đa trạng thái (Đạt, Chưa đạt, 0 điểm, Chờ chấm, Chưa đủ dữ liệu, Chưa đánh giá).
 */

import crypto from 'node:crypto';
import { initSchemaAndSeed, invokeApi, db } from '../backend/server_fallback.mjs';
import { tx } from '../backend/teaching/http.mjs';
import { syncSourceOutcomeLinks } from '../backend/teaching/outcomeLinks.mjs';
import { snapshotCohortOutcomeConfig } from '../backend/teaching/curriculumLifecycleService.mjs';
import {
  evaluateAndSyncClassOutcomes,
  computeCohortOutcomesSummaryAndMatrix,
} from '../backend/teaching/outcomeEvaluator.mjs';

const IS_PG = (process.env.LMSPLUS_DB_CLIENT || '').toLowerCase() === 'postgres';
const T = '/api/v1/teaching';
const now = new Date().toISOString();

await initSchemaAndSeed(false);

const api = async (method, url, who, body) => await invokeApi(method, `${T}${url}`, who, body);
const login = async (identifier) => {
  const r = await invokeApi('POST', '/api/v1/elearning/auth/login', {}, { identifier, password: '123456' });
  if (r.status !== 200) throw new Error(`Login failed for ${identifier}: ${JSON.stringify(r.body)}`);
  return { authorization: `Bearer ${r.body.data.access_token}` };
};

const safeJson = (val, fallback) => {
  if (!val) return fallback;
  if (typeof val === 'object') return val;
  try { return JSON.parse(val); } catch { return fallback; }
};

try {
  console.log('======================================================================');
  console.log(` LMSPLUS — CẬP NHẬT DỮ LIỆU CHUẨN ĐẦU RA ĐỂ TEST (${IS_PG ? 'PostgreSQL 18' : 'SQLite'})`);
  console.log('======================================================================');

  const ADMIN = await login('admin@lmsplus.edu.vn');
  const STAFF = await login('giaovu@lmsplus.edu.vn');
  const GV_HA = await login('thuha.gv@lmsplus.edu.vn');     // WEB201
  const GV_KHOA = await login('vankhoa.gv@lmsplus.edu.vn'); // PY101, GENAI102
  const GV_NGOC = await login('baongoc.gv@lmsplus.edu.vn'); // ENG301
  const GV_NAM = await login('hoangnam.gv@lmsplus.edu.vn'); // BE202

  const studentAuthCache = new Map();
  const getStudentAuth = async (email) => {
    if (!studentAuthCache.has(email)) studentAuthCache.set(email, await login(email));
    return studentAuthCache.get(email);
  };

  // Load lookup tables
  const allCourses = await db.prepare('SELECT * FROM courses').all();
  const courseByCode = new Map(allCourses.map((c) => [c.code, c]));
  const allCurrs = await db.prepare('SELECT * FROM curricula').all();
  const currByCode = new Map(allCurrs.map((c) => [c.code, c]));
  const allCohorts = await db.prepare('SELECT * FROM program_cohorts').all();
  const cohortByCode = new Map(allCohorts.map((c) => [c.code, c]));
  const allClasses = await db.prepare('SELECT * FROM subject_classes').all();
  const classByCode = new Map(allClasses.map((c) => [c.code, c]));
  const users = await db.prepare('SELECT id, code, email, full_name FROM users').all();
  const userByCode = new Map(users.map((u) => [u.code, u]));

  const ADMIN_ID = userByCode.get('AD00001')?.id || '99999999-9999-9999-9999-999999999999';
  const linkSource = (courseId, sourceType, sourceId, outcomeIds) =>
    syncSourceOutcomeLinks(db, { courseId, sourceType, sourceId, outcomeIds, actorId: ADMIN_ID });

  // -------------------------------------------------------------------------
  // 1. CHUẨN HÓA ĐỊNH NGHĨA CHUẨN ĐẦU RA CỦA TẤT CẢ 5 MÔN HỌC & SNAPSHOTS
  // -------------------------------------------------------------------------
  const courseSpecs = {
    WEB201: [
      { oldCodes: ['CLO1', 'CĐR01'], code: 'CĐR01', title: 'Kiến trúc Component & Hooks', description: 'Phân rã giao diện theo Component, nắm vững vòng đời render và React Hooks.', group_id: 'ogr_knowledge', eval_method: 'SCORE', pass_threshold_pct: 60, is_required: 1, sort_order: 10 },
      { oldCodes: ['CLO2', 'CĐR02'], code: 'CĐR02', title: 'TypeScript & Tích hợp API', description: 'Định kiểu Props/State/Response chặt chẽ bằng TypeScript và xử lý bất đồng bộ an toàn.', group_id: 'ogr_skills', eval_method: 'SCORE', pass_threshold_pct: 60, is_required: 1, sort_order: 20 },
      { oldCodes: ['CLO3', 'CĐR03'], code: 'CĐR03', title: 'Tối ưu Hiệu năng & Testing', description: 'Đo lường re-render, tối ưu bundle và hoàn thiện luồng kiểm thử nghiệp vụ.', group_id: 'ogr_competency', eval_method: 'INSTRUCTOR', pass_threshold_pct: null, is_required: 1, sort_order: 30 },
    ],
    BE202: [
      { oldCodes: ['CLO1', 'CĐR01'], code: 'CĐR01', title: 'Thiết kế Schema & PostgreSQL Index', description: 'Viết migration UP/DOWN an toàn, đánh composite index và phân tích EXPLAIN ANALYZE.', group_id: 'ogr_knowledge', eval_method: 'SCORE', pass_threshold_pct: 70, is_required: 1, sort_order: 10 },
      { oldCodes: ['CLO2', 'CĐR02'], code: 'CĐR02', title: 'Bảo mật JWT, RBAC & Data Scope', description: 'Triển khai phân quyền theo vai trò và cô lập phạm vi dữ liệu từng đơn vị.', group_id: 'ogr_skills', eval_method: 'SCORE', pass_threshold_pct: 70, is_required: 1, sort_order: 20 },
      { oldCodes: ['CLO3', 'CĐR03'], code: 'CĐR03', title: 'Transaction, Cache & Hiệu năng', description: 'Áp dụng giao dịch nguyên tử (ACID) và chiến lược vô hiệu hóa cache chính xác.', group_id: 'ogr_competency', eval_method: 'INSTRUCTOR', pass_threshold_pct: null, is_required: 0, sort_order: 30 },
    ],
    PY101: [
      { oldCodes: ['CLO1', 'CĐR01'], code: 'CĐR01', title: 'Cấu trúc dữ liệu Python chuẩn hóa', description: 'Sử dụng List/Dict/Comprehension và xử lý ngoại lệ rõ ràng.', group_id: 'ogr_knowledge', eval_method: 'SCORE', pass_threshold_pct: 70, is_required: 1, sort_order: 10 },
      { oldCodes: ['CLO2', 'CĐR02'], code: 'CĐR02', title: 'Làm sạch & Thống kê với Pandas', description: 'Đọc CSV/Excel, xử lý giá trị thiếu và tổng hợp Pivot Table.', group_id: 'ogr_skills', eval_method: 'SCORE', pass_threshold_pct: 65, is_required: 1, sort_order: 20 },
      { oldCodes: ['CLO3', 'CĐR03'], code: 'CĐR03', title: 'Trực quan hóa & Thuyết minh dữ liệu', description: 'Trình bày phát hiện từ tập dữ liệu bằng biểu đồ và báo cáo ngắn gọn.', group_id: 'ogr_competency', eval_method: 'INSTRUCTOR', pass_threshold_pct: null, is_required: 1, sort_order: 30 },
    ],
    GENAI102: [
      { oldCodes: ['CLO1', 'CĐR01'], code: 'CĐR01', title: 'Kỹ thuật Prompting & RAG', description: 'Viết prompt có ràng buộc schema JSON và kết hợp ngữ cảnh tài liệu nội bộ.', group_id: 'ogr_skills', eval_method: 'SCORE', pass_threshold_pct: 70, is_required: 1, sort_order: 10 },
      { oldCodes: ['CLO2', 'CĐR02'], code: 'CĐR02', title: 'Đánh giá Hallucination & An toàn AI', description: 'Kiểm định độ chính xác và phòng ngừa rò rỉ dữ liệu nhạy cảm.', group_id: 'ogr_attitude', eval_method: 'INSTRUCTOR', pass_threshold_pct: null, is_required: 1, sort_order: 20 },
    ],
    ENG301: [
      { oldCodes: ['CLO1', 'CĐR01'], code: 'CĐR01', title: 'Đọc hiểu đặc tả RFC & Tài liệu API', description: 'Tóm tắt chính xác yêu cầu kỹ thuật từ tài liệu tiếng Anh gốc.', group_id: 'ogr_knowledge', eval_method: 'SCORE', pass_threshold_pct: 70, is_required: 1, sort_order: 10 },
      { oldCodes: ['CLO2', 'CĐR02'], code: 'CĐR02', title: 'Trình bày giải pháp trong Scrum Team', description: 'Thuyết trình tiến độ, vấn đề nghẽn và phản biện lịch sự bằng tiếng Anh.', group_id: 'ogr_competency', eval_method: 'INSTRUCTOR', pass_threshold_pct: null, is_required: 0, sort_order: 20 },
    ],
  };

  // Canonical draft outcome lookup: canonicalOutcomeByCourseCode[courseCode][CĐRxx] = row
  const canonicalOutcomeByCourseCode = {};

  await tx(db, async () => {
    for (const [cCode, defs] of Object.entries(courseSpecs)) {
      const crs = courseByCode.get(cCode);
      if (!crs) continue;
      canonicalOutcomeByCourseCode[cCode] = {};

      // A. Draft rows (course_version_id IS NULL)
      const draftRows = await db
        .prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id IS NULL')
        .all(crs.id);

      for (const def of defs) {
        let row = draftRows.find((r) => r.code === def.code || def.oldCodes.includes(r.code));
        const levelLabel = def.eval_method === 'SCORE' ? `Đạt >= ${def.pass_threshold_pct}%` : 'Giảng viên đánh giá';
        if (row) {
          await db
            .prepare(
              `UPDATE course_clos
               SET code = ?, title = ?, description = ?, group_id = ?, eval_method = ?,
                   pass_threshold_pct = ?, is_required = ?, status = 'ACTIVE', sort_order = ?,
                   assessment_level = ?, updated_at = ?
               WHERE id = ?`
            )
            .run(def.code, def.title, def.description, def.group_id, def.eval_method, def.pass_threshold_pct, def.is_required, def.sort_order, levelLabel, now, row.id);
          row = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(row.id);
        } else {
          const newId = `clo_seed_${cCode.toLowerCase()}_${def.code.replace(/[^0-9]/g, '')}`;
          await db
            .prepare(
              `INSERT INTO course_clos (
                 id, course_id, course_version_id, source_clo_id, code, title, description,
                 group_id, eval_method, pass_threshold_pct, is_required, status,
                 bloom_level, assessment_level, sort_order, created_at, updated_at
               ) VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', '', ?, ?, ?, ?)`
            )
            .run(newId, crs.id, def.code, def.title, def.description, def.group_id, def.eval_method, def.pass_threshold_pct, def.is_required, levelLabel, def.sort_order, now, now);
          row = await db.prepare('SELECT * FROM course_clos WHERE id = ?').get(newId);
        }
        canonicalOutcomeByCourseCode[cCode][def.code] = row;
      }

      // Sync courses metadata & outcomes_json
      await db
        .prepare('UPDATE courses SET outcome_seq_counter = ?, outcomes_json = ?, updated_at = ? WHERE id = ?')
        .run(defs.length, JSON.stringify(defs.map((d) => ({ code: d.code, text: d.title }))), now, crs.id);

      // B. Synchronize existing published course_versions & snapshot rows
      const vers = await db.prepare('SELECT * FROM course_versions WHERE course_id = ?').all(crs.id);
      for (const ver of vers) {
        const verClos = await db.prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id = ?').all(crs.id, ver.id);
        for (const def of defs) {
          const draft = canonicalOutcomeByCourseCode[cCode][def.code];
          const levelLabel = def.eval_method === 'SCORE' ? `Đạt >= ${def.pass_threshold_pct}%` : 'Giảng viên đánh giá';
          let vRow = verClos.find((r) => r.source_clo_id === draft.id || r.code === def.code || def.oldCodes.includes(r.code));
          if (vRow) {
            await db
              .prepare(
                `UPDATE course_clos
                 SET source_clo_id = ?, code = ?, title = ?, description = ?, group_id = ?, eval_method = ?,
                     pass_threshold_pct = ?, is_required = ?, status = 'ACTIVE', sort_order = ?,
                     assessment_level = ?, updated_at = ?
                 WHERE id = ?`
              )
              .run(draft.id, def.code, def.title, def.description, def.group_id, def.eval_method, def.pass_threshold_pct, def.is_required, def.sort_order, levelLabel, now, vRow.id);
          } else {
            const snapCloId = `clo_v_${ver.id.slice(-6)}_${def.code.replace(/[^0-9]/g, '')}`;
            await db
              .prepare(
                `INSERT INTO course_clos (
                   id, course_id, course_version_id, source_clo_id, code, title, description,
                   group_id, eval_method, pass_threshold_pct, is_required, status,
                   bloom_level, assessment_level, sort_order, created_at, updated_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', '', ?, ?, ?, ?)`
              )
              .run(snapCloId, crs.id, ver.id, draft.id, def.code, def.title, def.description, def.group_id, def.eval_method, def.pass_threshold_pct, def.is_required, levelLabel, def.sort_order, now, now);
          }
        }
        const updatedVerClos = await db.prepare('SELECT * FROM course_clos WHERE course_id = ? AND course_version_id = ? ORDER BY sort_order, code').all(crs.id, ver.id);
        const snap = safeJson(ver.snapshot_json, {});
        snap.clos = updatedVerClos.map((c) => ({
          id: c.id,
          source_clo_id: c.source_clo_id || c.id,
          code: c.code,
          title: c.title,
          description: c.description,
          group_id: c.group_id,
          eval_method: c.eval_method,
          pass_threshold_pct: c.pass_threshold_pct,
          is_required: Boolean(c.is_required),
          status: c.status || 'ACTIVE',
          sort_order: Number(c.sort_order || 10),
        }));
        await db.prepare('UPDATE course_versions SET snapshot_json = ? WHERE id = ?').run(JSON.stringify(snap), ver.id);
      }
    }

    // -----------------------------------------------------------------------
    // 2. CHUẨN HÓA CHUẨN ĐẦU RA KHUNG CHƯƠNG TRÌNH & LIÊN KẾT MÔN HỌC
    // -----------------------------------------------------------------------
    const curriculumSpecs = {
      'CT-FULLSTACK-2026': {
        require_mandatory_outcomes: true,
        outcomes: [
          { oldCodes: ['PLO1', 'CĐR01'], code: 'CĐR01', title: 'Thiết kế & Xây dựng Frontend SPA Chuẩn mực', description: 'Làm chủ React, TypeScript và tối ưu hiệu năng trải nghiệm người dùng.', group_id: 'ogr_skills', aggregation_rule: 'ALL', is_required: 1, sort_order: 10, links: [['WEB201', 'CĐR01'], ['WEB201', 'CĐR02']] },
          { oldCodes: ['PLO2', 'CĐR02'], code: 'CĐR02', title: 'Kiến trúc API Bảo mật & Quản trị Dữ liệu', description: 'Thiết kế hệ thống backend Node.js/PostgreSQL chịu tải và phân quyền chặt chẽ.', group_id: 'ogr_skills', aggregation_rule: 'ALL', is_required: 1, sort_order: 20, links: [['BE202', 'CĐR01'], ['BE202', 'CĐR02']] },
          { oldCodes: ['PLO3', 'CĐR03'], code: 'CĐR03', title: 'Năng lực Đọc hiểu & Làm việc Nhóm Kỹ thuật', description: 'Giao tiếp Scrum, review code và trình bày tài liệu chuyên môn (môn tự chọn).', group_id: 'ogr_attitude', aggregation_rule: 'ANY', is_required: 0, sort_order: 30, links: [['ENG301', 'CĐR01'], ['ENG301', 'CĐR02']] },
          { oldCodes: ['PLO4', 'CĐR04'], code: 'CĐR04', title: 'Tư duy Kiểm thử & Đảm bảo Chất lượng Phần mềm', description: 'Chủ động rà soát biên lỗi, tối ưu hiệu năng frontend hoặc giao dịch backend.', group_id: 'ogr_competency', aggregation_rule: 'ANY', is_required: 1, sort_order: 40, links: [['WEB201', 'CĐR03'], ['BE202', 'CĐR03']] },
        ],
      },
      'CT-DATA-AI-2026': {
        require_mandatory_outcomes: true,
        outcomes: [
          { oldCodes: ['PLO1', 'CĐR01'], code: 'CĐR01', title: 'Làm sạch, Phân tích & Trực quan hóa Dữ liệu Python', description: 'Xử lý tập dữ liệu thực tế bằng Pandas và thống kê chuẩn.', group_id: 'ogr_skills', aggregation_rule: 'ALL', is_required: 1, sort_order: 10, links: [['PY101', 'CĐR01'], ['PY101', 'CĐR02']] },
          { oldCodes: ['PLO2', 'CĐR02'], code: 'CĐR02', title: 'Thiết kế Hệ thống Prompt & RAG An toàn', description: 'Triển khai quy trình AI Tạo sinh kiểm soát được sai lệch thông tin.', group_id: 'ogr_competency', aggregation_rule: 'ALL', is_required: 1, sort_order: 20, links: [['GENAI102', 'CĐR01'], ['GENAI102', 'CĐR02']] },
          { oldCodes: ['PLO3', 'CĐR03'], code: 'CĐR03', title: 'Trình bày Báo cáo & Đọc hiểu Tài liệu Kỹ thuật', description: 'Thuyết minh kết quả phân tích hoặc đọc hiểu tài liệu tiếng Anh chuyên ngành.', group_id: 'ogr_attitude', aggregation_rule: 'ANY', is_required: 1, sort_order: 30, links: [['PY101', 'CĐR03'], ['ENG301', 'CĐR01']] },
        ],
      },
      'CT-DEVOPS-DRAFT': {
        require_mandatory_outcomes: false,
        outcomes: [
          { oldCodes: ['PLO1', 'CĐR01'], code: 'CĐR01', title: 'Làm chủ Kiến trúc Dữ liệu & Bảo mật Backend', description: 'Nắm vững chuẩn hóa CSDL PostgreSQL và bảo mật RBAC trước khi triển khai CI/CD.', group_id: 'ogr_competency', aggregation_rule: 'ALL', is_required: 1, sort_order: 10, links: [['BE202', 'CĐR01'], ['BE202', 'CĐR02']] },
        ],
      },
    };

    for (const [currCode, spec] of Object.entries(curriculumSpecs)) {
      const curr = currByCode.get(currCode);
      if (!curr) continue;

      const grad = safeJson(curr.graduation_criteria_json, {});
      grad.require_mandatory_outcomes = spec.require_mandatory_outcomes;
      await db
        .prepare('UPDATE curricula SET program_outcome_seq_counter = ?, graduation_criteria_json = ?, updated_at = ? WHERE id = ?')
        .run(spec.outcomes.length, JSON.stringify(grad), now, curr.id);

      const draftPlos = await db
        .prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id IS NULL')
        .all(curr.id);
      const poDraftMap = {};

      for (const poDef of spec.outcomes) {
        let poRow = draftPlos.find((p) => p.code === poDef.code || poDef.oldCodes.includes(p.code));
        if (poRow) {
          await db
            .prepare(
              `UPDATE curriculum_plos
               SET code = ?, title = ?, description = ?, group_id = ?, aggregation_rule = ?,
                   is_required = ?, status = 'ACTIVE', sort_order = ?, updated_at = ?
               WHERE id = ?`
            )
            .run(poDef.code, poDef.title, poDef.description, poDef.group_id, poDef.aggregation_rule, poDef.is_required, poDef.sort_order, now, poRow.id);
          poRow = await db.prepare('SELECT * FROM curriculum_plos WHERE id = ?').get(poRow.id);
        } else {
          const newPoId = `plo_seed_${curr.id.slice(-6)}_${poDef.code.replace(/[^0-9]/g, '')}`;
          await db
            .prepare(
              `INSERT INTO curriculum_plos (
                 id, curriculum_id, curriculum_version_id, source_plo_id, code, title, description,
                 group_id, aggregation_rule, is_required, status, sort_order, created_at, updated_at
               ) VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`
            )
            .run(newPoId, curr.id, poDef.code, poDef.title, poDef.description, poDef.group_id, poDef.aggregation_rule, poDef.is_required, poDef.sort_order, now, now);
          poRow = await db.prepare('SELECT * FROM curriculum_plos WHERE id = ?').get(newPoId);
        }
        poDraftMap[poDef.code] = poRow;
      }

      // Rebuild draft mappings cleanly pointing to the active/published version outcome matching computePloCloMatrixState
      await db.prepare('DELETE FROM plo_clo_mappings WHERE curriculum_id = ? AND curriculum_version_id IS NULL').run(curr.id);
      for (const poDef of spec.outcomes) {
        const poRow = poDraftMap[poDef.code];
        for (const [courseCode, coCode] of poDef.links) {
          const crs = courseByCode.get(courseCode);
          const draftCo = canonicalOutcomeByCourseCode[courseCode]?.[coCode];
          if (!crs || !draftCo) continue;
          const targetCoVerId = crs.published_version_id || null;
          const pubCo = targetCoVerId
            ? await db.prepare('SELECT id FROM course_clos WHERE course_id = ? AND course_version_id = ? AND (source_clo_id = ? OR code = ?) LIMIT 1').get(crs.id, targetCoVerId, draftCo.id, coCode)
            : null;
          const cloRefId = pubCo?.id || draftCo.id;
          const cloVerId = pubCo ? targetCoVerId : null;
          await db
            .prepare(
              `INSERT INTO plo_clo_mappings (
                 id, curriculum_id, curriculum_version_id, plo_id, course_id, course_version_id, clo_id,
                 mapping_level, contribution_weight, evidence, assessment_method, created_at, updated_at
               ) VALUES (?, ?, NULL, ?, ?, ?, ?, 'R', NULL, '', '', ?, ?)`
            )
            .run(`pcm_${crypto.randomBytes(5).toString('hex')}`, curr.id, poRow.id, crs.id, cloVerId, cloRefId, now, now);
        }
      }

      // Sync curriculum_versions snapshots + snapshot PLOs
      const kVers = await db.prepare('SELECT * FROM curriculum_versions WHERE curriculum_id = ?').all(curr.id);
      for (const kv of kVers) {
        const kvPlos = await db.prepare('SELECT * FROM curriculum_plos WHERE curriculum_id = ? AND curriculum_version_id = ?').all(curr.id, kv.id);
        const snapPoMap = {};
        for (const poDef of spec.outcomes) {
          const draft = poDraftMap[poDef.code];
          let vp = kvPlos.find((p) => p.source_plo_id === draft.id || p.code === poDef.code || poDef.oldCodes.includes(p.code));
          if (vp) {
            await db
              .prepare(
                `UPDATE curriculum_plos
                 SET source_plo_id = ?, code = ?, title = ?, description = ?, group_id = ?, aggregation_rule = ?,
                     is_required = ?, status = 'ACTIVE', sort_order = ?, updated_at = ?
                 WHERE id = ?`
              )
              .run(draft.id, poDef.code, poDef.title, poDef.description, poDef.group_id, poDef.aggregation_rule, poDef.is_required, poDef.sort_order, now, vp.id);
            vp = await db.prepare('SELECT * FROM curriculum_plos WHERE id = ?').get(vp.id);
          } else {
            const snapPoId = `plo_kv_${kv.id.slice(-5)}_${poDef.code.replace(/[^0-9]/g, '')}`;
            await db
              .prepare(
                `INSERT INTO curriculum_plos (
                   id, curriculum_id, curriculum_version_id, source_plo_id, code, title, description,
                   group_id, aggregation_rule, is_required, status, sort_order, created_at, updated_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`
              )
              .run(snapPoId, curr.id, kv.id, draft.id, poDef.code, poDef.title, poDef.description, poDef.group_id, poDef.aggregation_rule, poDef.is_required, poDef.sort_order, now, now);
            vp = await db.prepare('SELECT * FROM curriculum_plos WHERE id = ?').get(snapPoId);
          }
          snapPoMap[poDef.code] = vp;
        }

        const kSnap = safeJson(kv.snapshot_json, {});
        const subjVerByCourseId = new Map((Array.isArray(kSnap.subjects) ? kSnap.subjects : []).map((sb) => [sb.course_id, sb.course_version_id]));
        await db.prepare('DELETE FROM plo_clo_mappings WHERE curriculum_id = ? AND curriculum_version_id = ?').run(curr.id, kv.id);
        const newSnapMaps = [];
        for (const poDef of spec.outcomes) {
          const vp = snapPoMap[poDef.code];
          for (const [courseCode, coCode] of poDef.links) {
            const crs = courseByCode.get(courseCode);
            const draftCo = canonicalOutcomeByCourseCode[courseCode]?.[coCode];
            if (!crs || !draftCo) continue;
            const targetCoVerId = subjVerByCourseId.get(crs.id) || crs.published_version_id || null;
            const snapCo = targetCoVerId
              ? await db.prepare('SELECT id FROM course_clos WHERE course_id = ? AND course_version_id = ? AND (source_clo_id = ? OR code = ?) LIMIT 1').get(crs.id, targetCoVerId, draftCo.id, coCode)
              : null;
            const cloRefId = snapCo?.id || draftCo.id;
            const mapId = `pcm_${crypto.randomBytes(5).toString('hex')}`;
            await db
              .prepare(
                `INSERT INTO plo_clo_mappings (
                   id, curriculum_id, curriculum_version_id, plo_id, course_id, course_version_id, clo_id,
                   mapping_level, contribution_weight, evidence, assessment_method, created_at, updated_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, 'R', NULL, '', '', ?, ?)`
              )
              .run(mapId, curr.id, kv.id, vp.id, crs.id, targetCoVerId, cloRefId, now, now);
            newSnapMaps.push({
              id: mapId,
              plo_id: vp.id,
              course_id: crs.id,
              course_version_id: targetCoVerId,
              clo_id: cloRefId,
              mapping_level: 'R',
            });
          }
        }
        kSnap.graduation_criteria = grad;
        kSnap.plos = spec.outcomes.map((poDef) => {
          const vp = snapPoMap[poDef.code];
          return {
            id: vp.id,
            source_plo_id: vp.source_plo_id || vp.id,
            code: vp.code,
            title: vp.title,
            description: vp.description,
            group_id: vp.group_id,
            aggregation_rule: vp.aggregation_rule,
            is_required: Boolean(vp.is_required),
            status: 'ACTIVE',
            sort_order: vp.sort_order,
          };
        });
        kSnap.plo_clo_mappings = newSnapMaps;
        if (Array.isArray(kSnap.subjects)) {
          for (const subj of kSnap.subjects) {
            const crs = allCourses.find((c) => c.id === subj.course_id);
            if (!crs) continue;
            const cVer = crs.published_version_id
              ? await db.prepare('SELECT snapshot_json FROM course_versions WHERE id = ?').get(crs.published_version_id)
              : null;
            const cSnap = safeJson(cVer?.snapshot_json, null);
            if (cSnap?.clos) subj.clos = cSnap.clos;
          }
        }
        await db.prepare('UPDATE curriculum_versions SET snapshot_json = ? WHERE id = ?').run(JSON.stringify(kSnap), kv.id);
      }
    }

    // -----------------------------------------------------------------------
    // 3. LIÊN KẾT HỌC LIỆU SẴN CÓ CỦA WEB201, BE202, ENG301, PY101
    // -----------------------------------------------------------------------
    const web = courseByCode.get('WEB201');
    const webO1 = canonicalOutcomeByCourseCode.WEB201.CĐR01.id;
    const webO2 = canonicalOutcomeByCourseCode.WEB201.CĐR02.id;
    for (const qId of ['qb_2043db187b', 'qb_c0ce313e53', 'qb_ffbc682fcd', 'qb_6527738461', 'qb_f0e3a01744']) {
      await linkSource(web.id, 'QUESTION', qId, [webO1]);
    }
    for (const qId of ['qb_509441b214', 'qb_8297dff0de', 'qb_5f07b3529a', 'qb_68d292c195', 'qb_6540bbf171', 'qb_981507d76e', 'qb_b4105bbf71']) {
      await linkSource(web.id, 'QUESTION', qId, [webO2]);
    }
    // Liên kết đồng thời Đề giữa kỳ WEB201 vào CĐR01 -> thể hiện tự động ưu tiên câu hỏi tránh cộng trùng!
    if (await db.prepare('SELECT 1 FROM class_exams WHERE id = ?').get('ex_3fee44ac18')) {
      await linkSource(web.id, 'CLASS_EXAM', 'ex_3fee44ac18', [webO1]);
    }
    if (await db.prepare('SELECT 1 FROM class_assignments WHERE id = ?').get('ca_690f8c4104')) {
      await linkSource(web.id, 'CLASS_ASSIGNMENT', 'ca_690f8c4104', [webO1]);
    }
    if (await db.prepare('SELECT 1 FROM class_assignments WHERE id = ?').get('ca_38efff6ed7')) {
      await linkSource(web.id, 'CLASS_ASSIGNMENT', 'ca_38efff6ed7', [webO2]);
    }

    const be = courseByCode.get('BE202');
    await linkSource(be.id, 'QUESTION', 'qb_a2d4c89092', [canonicalOutcomeByCourseCode.BE202.CĐR01.id]);
    await linkSource(be.id, 'QUESTION', 'qb_d202057392', [canonicalOutcomeByCourseCode.BE202.CĐR02.id]);

    const eng = courseByCode.get('ENG301');
    await linkSource(eng.id, 'QUESTION', 'qb_4960d689a2', [canonicalOutcomeByCourseCode.ENG301.CĐR01.id]);

    const py = courseByCode.get('PY101');
    await linkSource(py.id, 'QUESTION', 'qb_7bcafa8a3e', [canonicalOutcomeByCourseCode.PY101.CĐR02.id]);
  });

  // -------------------------------------------------------------------------
  // 4. BỔ SUNG CÂU HỎI, BÀI KIỂM TRA, BÀI TẬP & BÀI LÀM ĐA TRẠNG THÁI (IDEMPOTENT)
  // -------------------------------------------------------------------------
  async function ensureBankQuestion({ courseCode, prompt, points, difficulty, options, outcomeId, actor }) {
    const crs = courseByCode.get(courseCode);
    const existing = await db.prepare('SELECT id, asset_id FROM question_bank_items WHERE course_id = ? AND prompt = ?').get(crs.id, prompt);
    if (existing) {
      await linkSource(crs.id, 'QUESTION', existing.id, [outcomeId]);
      if (existing.asset_id) {
        await db.prepare("UPDATE resource_assets SET workflow_status = 'OFFICIAL' WHERE id = ?").run(existing.asset_id);
        await db.prepare("UPDATE question_bank_items SET workflow_status = 'OFFICIAL' WHERE id = ?").run(existing.id);
      }
      return existing.id;
    }
    const les = await db
      .prepare('SELECT l.id FROM lessons l JOIN chapters ch ON ch.id = l.chapter_id WHERE ch.course_id = ? ORDER BY ch.sort_order, l.sort_order LIMIT 1')
      .get(crs.id);
    const res = await api('POST', '/banks/questions', actor, {
      course_id: crs.id,
      lesson_id: les.id,
      node_level: 'LESSON',
      bank_scope: 'EXAM_BANK',
      question_type: 'SINGLE_CHOICE',
      prompt,
      points,
      difficulty,
      options,
      outcome_ids: [outcomeId],
    });
    if (res.status !== 201) throw new Error(`Create bank question failed (${courseCode}): ${JSON.stringify(res.body)}`);
    const created = res.body.data;
    // Publish directly to OFFICIAL for class exam usage
    if (created.asset_id) {
      await db.prepare("UPDATE resource_assets SET workflow_status = 'OFFICIAL' WHERE id = ?").run(created.asset_id);
      await db.prepare("UPDATE question_bank_items SET workflow_status = 'OFFICIAL' WHERE id = ?").run(created.id);
    }
    return created.id;
  }

  async function ensureClassExam({ classCode, title, bankQuestionIds, outcomeIds = [], actor }) {
    const cls = classByCode.get(classCode);
    const existing = await db.prepare('SELECT id FROM class_exams WHERE subject_class_id = ? AND title = ?').get(cls.id, title);
    if (existing) {
      if (outcomeIds.length > 0) {
        await linkSource(cls.course_id, 'CLASS_EXAM', existing.id, outcomeIds);
      }
      return existing.id;
    }
    const r = await api('POST', `/classes/${cls.id}/exams`, actor, {
      title,
      description: 'Bài kiểm tra chuẩn hóa phục vụ đánh giá chuẩn đầu ra.',
      time_limit_minutes: 25,
      max_attempts: 2,
      scoring_policy: 'HIGHEST',
      status: 'PUBLISHED',
      bank_question_ids: bankQuestionIds,
      outcome_ids: outcomeIds,
    });
    if (r.status !== 201) throw new Error(`Create class exam failed (${classCode}): ${JSON.stringify(r.body)}`);
    return r.body.data.id;
  }

  async function ensureClassAssignment({ classCode, title, instructions, maxScore = 10, outcomeId, actor }) {
    const cls = classByCode.get(classCode);
    const existing = await db.prepare('SELECT id FROM class_assignments WHERE subject_class_id = ? AND title = ?').get(cls.id, title);
    if (existing) {
      await linkSource(cls.course_id, 'CLASS_ASSIGNMENT', existing.id, [outcomeId]);
      return existing.id;
    }
    const r = await api('POST', `/classes/${cls.id}/assignments`, actor, {
      title,
      instructions,
      submission_type: 'TEXT',
      max_score: maxScore,
      open_at: new Date(Date.now() - 86400000 * 7).toISOString(),
      status: 'PUBLISHED',
      outcome_ids: [outcomeId],
    });
    if (r.status !== 201) throw new Error(`Create class assignment failed (${classCode}): ${JSON.stringify(r.body)}`);
    return r.body.data.id;
  }

  async function ensureExamAttempt({ examId, studentCode, desiredRightBankQIds, actorStudent }) {
    const st = userByCode.get(studentCode);
    if (!st) return;
    const prev = await db.prepare('SELECT id FROM class_exam_attempts WHERE exam_id = ? AND student_id = ? AND submitted_at IS NOT NULL').get(examId, st.id);
    if (prev) return;
    const started = await api('POST', `/learn/exams/${examId}/start`, actorStudent);
    if (started.status !== 201 && started.status !== 200) return;
    const qs = started.body.data.attempt.questions || [];
    const answers = {};
    for (const q of qs) {
      const bankRow = await db.prepare('SELECT options_json FROM question_bank_items WHERE id = ?').get(q.bank_question_id);
      const opts = safeJson(bankRow?.options_json, []);
      const shouldRight = desiredRightBankQIds.includes(q.bank_question_id);
      const picked = opts.find((o) => Boolean(o.is_correct) === shouldRight) || opts[0];
      if (picked) answers[q.id] = { selected_option_id: picked.id };
    }
    await api('POST', `/learn/exam-attempts/${started.body.data.attempt.id}/submit`, actorStudent, { answers });
  }

  async function ensureAssignSubmission({ assignId, studentCode, textAnswer, gradeScore = null, actorStudent, actorGrader }) {
    const st = userByCode.get(studentCode);
    if (!st) return;
    let sub = await db.prepare('SELECT * FROM class_assignment_submissions WHERE class_assignment_id = ? AND student_id = ? ORDER BY attempt_number DESC LIMIT 1').get(assignId, st.id);
    if (!sub) {
      const r = await api('POST', `/learn/assignments/${assignId}/submit`, actorStudent, { submission_text: textAnswer });
      if (r.status !== 200 && r.status !== 201) {
        throw new Error(`Submit assignment ${assignId} failed for ${studentCode}: HTTP ${r.status} ${JSON.stringify(r.body)}`);
      }
      sub = r.body.data;
    }
    if (gradeScore !== null && (sub.status !== 'GRADED' || Number(sub.score ?? -1) !== Number(gradeScore))) {
      const gr = await api('POST', `/assignment-submissions/${sub.id}/grade`, actorGrader, {
        status: 'GRADED',
        score: gradeScore,
        teacher_feedback: gradeScore >= 7 ? 'Hoàn thành tốt yêu cầu kỹ thuật.' : 'Cần bổ sung và rà soát lại phần cốt lõi.',
      });
      if (gr.status !== 200 && gr.status !== 201) {
        throw new Error(`Grade assignment ${sub.id} failed for ${studentCode}: HTTP ${gr.status} ${JSON.stringify(gr.body)}`);
      }
    }
  }

  // --- Môn BE202 (FS-K26-01-BE202) ---
  const qbBeSchema = await ensureBankQuestion({
    courseCode: 'BE202',
    prompt: 'Trong PostgreSQL, lệnh nào dùng để kiểm tra kế hoạch thực thi thực tế kèm thời gian chạy của một truy vấn SELECT?',
    points: 2,
    difficulty: 'EASY',
    options: [
      { id: 'a', text: 'EXPLAIN ANALYZE SELECT ...', is_correct: true },
      { id: 'b', text: 'SHOW PROFILE SELECT ...', is_correct: false },
    ],
    outcomeId: canonicalOutcomeByCourseCode.BE202.CĐR01.id,
    actor: GV_NAM,
  });
  const qbBeIdx = await ensureBankQuestion({
    courseCode: 'BE202',
    prompt: 'Khi truy vấn WHERE status = ? AND created_at >= ?, thứ tự cột Composite Index nào tối ưu nhất?',
    points: 2,
    difficulty: 'MEDIUM',
    options: [
      { id: 'a', text: '(status, created_at) — cột equality trước, range sau', is_correct: true },
      { id: 'b', text: '(created_at, status)', is_correct: false },
    ],
    outcomeId: canonicalOutcomeByCourseCode.BE202.CĐR01.id,
    actor: GV_NAM,
  });
  const exBe01 = await ensureClassExam({
    classCode: 'FS-K26-01-BE202',
    title: 'Kiểm tra Thực hành Schema & PostgreSQL Index',
    bankQuestionIds: [qbBeSchema, qbBeIdx], // tổng 4đ -> BE202.CĐR01
    outcomeIds: [],
    actor: GV_NAM,
  });
  const caBe02 = await ensureClassAssignment({
    classCode: 'FS-K26-01-BE202',
    title: 'Bài tập Phân quyền JWT, RBAC & Data Scope',
    instructions: 'Thiết kế middleware kiểm tra quyền RBAC và scope đơn vị cho endpoint /cohorts/:id.',
    maxScore: 10,
    outcomeId: canonicalOutcomeByCourseCode.BE202.CĐR02.id,
    actor: GV_NAM,
  });

  await ensureExamAttempt({ examId: exBe01, studentCode: 'HV2601', desiredRightBankQIds: [qbBeSchema, qbBeIdx], actorStudent: await getStudentAuth('minhanh.hs@lmsplus.edu.vn') }); // 4/4 Đạt
  await ensureExamAttempt({ examId: exBe01, studentCode: 'HV2602', desiredRightBankQIds: [], actorStudent: await getStudentAuth('giabao.hv@lmsplus.edu.vn') }); // 0/4 -> test 0đ Chưa đạt!
  await ensureExamAttempt({ examId: exBe01, studentCode: 'HV2604', desiredRightBankQIds: [qbBeSchema, qbBeIdx], actorStudent: await getStudentAuth('anhkhoa.hv@lmsplus.edu.vn') }); // 4/4 Đạt
  await ensureExamAttempt({ examId: exBe01, studentCode: 'HV2605', desiredRightBankQIds: [qbBeSchema], actorStudent: await getStudentAuth('baongoc.hv@lmsplus.edu.vn') }); // 2/4 = 50% Chưa đạt

  await ensureAssignSubmission({ assignId: caBe02, studentCode: 'HV2601', textAnswer: 'Middleware enforce RBAC + department scope đầy đủ.', gradeScore: 8.5, actorStudent: await getStudentAuth('minhanh.hs@lmsplus.edu.vn'), actorGrader: GV_NAM });
  await ensureAssignSubmission({ assignId: caBe02, studentCode: 'HV2602', textAnswer: 'Cài đặt JWT verification + RBAC role checks.', gradeScore: 7.5, actorStudent: await getStudentAuth('giabao.hv@lmsplus.edu.vn'), actorGrader: GV_NAM });
  await ensureAssignSubmission({ assignId: caBe02, studentCode: 'HV2603', textAnswer: 'Đã hoàn thiện code RBAC, chờ giảng viên chấm.', gradeScore: null, actorStudent: await getStudentAuth('ngochan.hv@lmsplus.edu.vn'), actorGrader: GV_NAM }); // SUBMITTED chờ chấm
  await ensureAssignSubmission({ assignId: caBe02, studentCode: 'HV2604', textAnswer: 'Áp dụng scoped queries toàn bộ teaching endpoints.', gradeScore: 9.0, actorStudent: await getStudentAuth('anhkhoa.hv@lmsplus.edu.vn'), actorGrader: GV_NAM });

  // --- Môn WEB201 bổ sung dữ liệu HV2604, HV2605, HV2606 trên bài đã có ---
  await ensureExamAttempt({ examId: 'ex_3fee44ac18', studentCode: 'HV2604', desiredRightBankQIds: ['qb_ffbc682fcd', 'qb_6527738461', 'qb_f0e3a01744', 'qb_5f07b3529a', 'qb_6540bbf171'], actorStudent: await getStudentAuth('anhkhoa.hv@lmsplus.edu.vn') });
  // Chấm bổ sung các câu tự luận/sắp xếp/nhiều lựa chọn trong bài thi giữa kỳ cho HV2604 để HV2604 đạt trọn vẹn 4/4 CĐR toàn khóa FS-K26-01
  const hv2604Row = userByCode.get('HV2604');
  const att2604Web = hv2604Row
    ? await db.prepare("SELECT id, item_grades_json FROM class_exam_attempts WHERE exam_id = 'ex_3fee44ac18' AND student_id = ?").get(hv2604Row.id)
    : null;
  if (att2604Web) {
    const qWebEx = await db.prepare("SELECT id, bank_question_id, points FROM class_exam_questions WHERE exam_id = 'ex_3fee44ac18'").all();
    const curIg = safeJson(att2604Web.item_grades_json, {});
    const targetBankIds = new Set(['qb_6527738461', 'qb_f0e3a01744', 'qb_6540bbf171', 'qb_981507d76e', 'qb_b4105bbf71']);
    const itemScoresPatch = {};
    for (const qEx of qWebEx) {
      if (targetBankIds.has(qEx.bank_question_id) && Number(curIg[qEx.id]?.earned_points || 0) < Number(qEx.points || 1)) {
        itemScoresPatch[qEx.id] = { earned_points: Number(qEx.points || 1), feedback: 'Phân tích tối ưu hóa & cấu trúc chuẩn xác.' };
      }
    }
    if (Object.keys(itemScoresPatch).length > 0) {
      const gr = await api('POST', `/exam-attempts/${att2604Web.id}/grade`, GV_HA, {
        item_scores: itemScoresPatch,
        teacher_feedback: 'Hoàn thành xuất sắc bài thi giữa kỳ WEB201.',
      });
      if (gr.status !== 200 && gr.status !== 201) {
        throw new Error(`Grade exam attempt ${att2604Web.id} failed: HTTP ${gr.status} ${JSON.stringify(gr.body)}`);
      }
    }
  }
  await ensureExamAttempt({ examId: 'ex_3fee44ac18', studentCode: 'HV2605', desiredRightBankQIds: ['qb_ffbc682fcd'], actorStudent: await getStudentAuth('baongoc.hv@lmsplus.edu.vn') });
  await ensureExamAttempt({ examId: 'ex_3fee44ac18', studentCode: 'HV2606', desiredRightBankQIds: [], actorStudent: await getStudentAuth('minhkhang.hv@lmsplus.edu.vn') }); // 0đ!
  await ensureAssignSubmission({ assignId: 'ca_690f8c4104', studentCode: 'HV2604', textAnswer: 'Hooks & Strict TS solution.', gradeScore: 9.0, actorStudent: await getStudentAuth('anhkhoa.hv@lmsplus.edu.vn'), actorGrader: GV_HA });
  await ensureAssignSubmission({ assignId: 'ca_38efff6ed7', studentCode: 'HV2604', textAnswer: 'Đồ án hoàn chỉnh React + TS.', gradeScore: 9.0, actorStudent: await getStudentAuth('anhkhoa.hv@lmsplus.edu.vn'), actorGrader: GV_HA });
  await ensureAssignSubmission({ assignId: 'ca_690f8c4104', studentCode: 'HV2605', textAnswer: 'Bài làm Hooks.', gradeScore: 4.0, actorStudent: await getStudentAuth('baongoc.hv@lmsplus.edu.vn'), actorGrader: GV_HA });
  await ensureAssignSubmission({ assignId: 'ca_38efff6ed7', studentCode: 'HV2605', textAnswer: 'Đồ án chưa xong.', gradeScore: 4.5, actorStudent: await getStudentAuth('baongoc.hv@lmsplus.edu.vn'), actorGrader: GV_HA });
  await ensureAssignSubmission({ assignId: 'ca_690f8c4104', studentCode: 'HV2606', textAnswer: 'Nộp nhầm file trống.', gradeScore: 0, actorStudent: await getStudentAuth('minhkhang.hv@lmsplus.edu.vn'), actorGrader: GV_HA });

  // --- Môn ENG301 (FS-K26-01-ENG301 & AI-K26-01-ENG301) ---
  const qbEng1 = await ensureBankQuestion({
    courseCode: 'ENG301',
    prompt: 'In HTTP specifications (RFC 9110), what does status code 409 Conflict indicate?',
    points: 2,
    difficulty: 'EASY',
    options: [
      { id: 'a', text: 'The request conflicts with the current state of the target resource', is_correct: true },
      { id: 'b', text: 'The client has not provided authentication credentials', is_correct: false },
    ],
    outcomeId: canonicalOutcomeByCourseCode.ENG301.CĐR01.id,
    actor: GV_NGOC,
  });
  const qbEng2 = await ensureBankQuestion({
    courseCode: 'ENG301',
    prompt: 'Which phrase professionally flags a technical blocker during a Sprint Standup?',
    points: 2,
    difficulty: 'EASY',
    options: [
      { id: 'a', text: 'I am currently blocked by the API schema freeze and need review today', is_correct: true },
      { id: 'b', text: 'Nothing works and it is someone else fault', is_correct: false },
    ],
    outcomeId: canonicalOutcomeByCourseCode.ENG301.CĐR01.id,
    actor: GV_NGOC,
  });
  const exEngFs = await ensureClassExam({
    classCode: 'FS-K26-01-ENG301',
    title: 'Đánh giá Đọc hiểu RFC & Giao tiếp Scrum',
    bankQuestionIds: [qbEng1, qbEng2],
    actor: GV_NGOC,
  });
  const exEngAi = await ensureClassExam({
    classCode: 'AI-K26-01-ENG301',
    title: 'Đánh giá Đọc hiểu RFC & Giao tiếp Scrum',
    bankQuestionIds: [qbEng1, qbEng2],
    actor: GV_NGOC,
  });
  // Lưu ý: giữ HV2601 chưa làm exEngFs để CĐR03 tùy chọn (Tự chọn) vẫn ở trạng thái Chưa đánh giá nhưng vẫn đạt tốt nghiệp!
  await ensureExamAttempt({ examId: exEngFs, studentCode: 'HV2604', desiredRightBankQIds: [qbEng1, qbEng2], actorStudent: await getStudentAuth('anhkhoa.hv@lmsplus.edu.vn') });
  await ensureExamAttempt({ examId: exEngAi, studentCode: 'HV2609', desiredRightBankQIds: [qbEng1, qbEng2], actorStudent: await getStudentAuth('khanhlinh.hv@lmsplus.edu.vn') });
  await ensureExamAttempt({ examId: exEngAi, studentCode: 'HV2611', desiredRightBankQIds: [qbEng1, qbEng2], actorStudent: await getStudentAuth('maiphuong.hv@lmsplus.edu.vn') });
  await ensureExamAttempt({ examId: exEngAi, studentCode: 'HV2612', desiredRightBankQIds: [], actorStudent: await getStudentAuth('quocbao.hv@lmsplus.edu.vn') });

  // --- Môn PY101 (AI-K26-01-PY101) ---
  const qbPy1 = await ensureBankQuestion({
    courseCode: 'PY101',
    prompt: 'Kiểu dữ liệu nào trong Python duy trì khóa duy nhất với độ phức tạp tra cứu trung bình O(1)?',
    points: 3,
    difficulty: 'EASY',
    options: [
      { id: 'a', text: 'dict / set (hash table)', is_correct: true },
      { id: 'b', text: 'list (tìm kiếm tuyến tính)', is_correct: false },
    ],
    outcomeId: canonicalOutcomeByCourseCode.PY101.CĐR01.id,
    actor: GV_KHOA,
  });
  const qbPy2 = await ensureBankQuestion({
    courseCode: 'PY101',
    prompt: 'Cấu trúc `[x * 2 for x in nums if x > 0]` trong Python được gọi là gì?',
    points: 2,
    difficulty: 'EASY',
    options: [
      { id: 'a', text: 'List comprehension có điều kiện lọc', is_correct: true },
      { id: 'b', text: 'Decorator pattern', is_correct: false },
    ],
    outcomeId: canonicalOutcomeByCourseCode.PY101.CĐR01.id,
    actor: GV_KHOA,
  });
  const qbPy3 = await ensureBankQuestion({
    courseCode: 'PY101',
    prompt: 'Để loại bỏ các dòng có giá trị NaN ở cột `score` trong Pandas DataFrame, ta dùng phương thức nào?',
    points: 2,
    difficulty: 'MEDIUM',
    options: [
      { id: 'a', text: "df.dropna(subset=['score'])", is_correct: true },
      { id: 'b', text: "df.fillna(axis=1)", is_correct: false },
    ],
    outcomeId: canonicalOutcomeByCourseCode.PY101.CĐR02.id,
    actor: GV_KHOA,
  });
  const qbPy4 = await ensureBankQuestion({
    courseCode: 'PY101',
    prompt: 'Hàm nào của Pandas tổng hợp dữ liệu dạng bảng chéo theo nhóm dòng và cột?',
    points: 1,
    difficulty: 'EASY',
    options: [
      { id: 'a', text: 'df.pivot_table(...)', is_correct: true },
      { id: 'b', text: 'df.sort_index(...)', is_correct: false },
    ],
    outcomeId: canonicalOutcomeByCourseCode.PY101.CĐR02.id,
    actor: GV_KHOA,
  });

  const exPy01 = await ensureClassExam({
    classCode: 'AI-K26-01-PY101',
    title: 'Kiểm tra Python Cấu trúc dữ liệu & Pandas',
    bankQuestionIds: [qbPy1, qbPy2, qbPy3, qbPy4], // qbPy1+2 -> CĐR01 (5đ); qbPy3+4 -> CĐR02 (3đ)
    actor: GV_KHOA,
  });
  const caPy02 = await ensureClassAssignment({
    classCode: 'AI-K26-01-PY101',
    title: 'Bài tập Làm sạch & Pivot Dữ liệu Giao dịch Pandas',
    instructions: 'Nạp file CSV, xử lý giá trị thiếu và tính tổng hợp doanh thu theo nhóm sản phẩm.',
    maxScore: 10,
    outcomeId: canonicalOutcomeByCourseCode.PY101.CĐR02.id,
    actor: GV_KHOA,
  });

  await ensureExamAttempt({ examId: exPy01, studentCode: 'HV2609', desiredRightBankQIds: [qbPy1, qbPy2, qbPy3, qbPy4], actorStudent: await getStudentAuth('khanhlinh.hv@lmsplus.edu.vn') });
  await ensureExamAttempt({ examId: exPy01, studentCode: 'HV2610', desiredRightBankQIds: [qbPy1, qbPy2, qbPy3], actorStudent: await getStudentAuth('ducanh.hv@lmsplus.edu.vn') }); // 5/5=100% Đạt CĐR01, 2/3 CĐR02 + 7.5/10 Asg = 73% Đạt!
  await ensureExamAttempt({ examId: exPy01, studentCode: 'HV2611', desiredRightBankQIds: [qbPy1, qbPy2, qbPy4], actorStudent: await getStudentAuth('maiphuong.hv@lmsplus.edu.vn') });
  await ensureExamAttempt({ examId: exPy01, studentCode: 'HV2612', desiredRightBankQIds: [qbPy3, qbPy4], actorStudent: await getStudentAuth('quocbao.hv@lmsplus.edu.vn') }); // 0/5 CĐR01!
  await ensureExamAttempt({ examId: exPy01, studentCode: 'HV2613', desiredRightBankQIds: [qbPy1, qbPy2, qbPy4], actorStudent: await getStudentAuth('hamy.hv@lmsplus.edu.vn') });

  await ensureAssignSubmission({ assignId: caPy02, studentCode: 'HV2609', textAnswer: 'Pivot Table hoàn chỉnh, xử lý NaN sạch sẽ.', gradeScore: 9.0, actorStudent: await getStudentAuth('khanhlinh.hv@lmsplus.edu.vn'), actorGrader: GV_KHOA });
  await ensureAssignSubmission({ assignId: caPy02, studentCode: 'HV2610', textAnswer: 'Chuẩn hóa dữ liệu bằng groupby & merge.', gradeScore: 7.5, actorStudent: await getStudentAuth('ducanh.hv@lmsplus.edu.vn'), actorGrader: GV_KHOA });
  await ensureAssignSubmission({ assignId: caPy02, studentCode: 'HV2611', textAnswer: 'Chưa xử lý hết dòng thiếu ở bước lọc.', gradeScore: 5.0, actorStudent: await getStudentAuth('maiphuong.hv@lmsplus.edu.vn'), actorGrader: GV_KHOA });
  await ensureAssignSubmission({ assignId: caPy02, studentCode: 'HV2612', textAnswer: 'Pivot đúng công thức.', gradeScore: 8.0, actorStudent: await getStudentAuth('quocbao.hv@lmsplus.edu.vn'), actorGrader: GV_KHOA });
  await ensureAssignSubmission({ assignId: caPy02, studentCode: 'HV2613', textAnswer: 'Em đã nộp bài tập Pandas, chờ thầy chấm ạ.', gradeScore: null, actorStudent: await getStudentAuth('hamy.hv@lmsplus.edu.vn'), actorGrader: GV_KHOA });

  // --- Môn GENAI102 (AI-K26-01-GENAI102) ---
  const qbAi1 = await ensureBankQuestion({
    courseCode: 'GENAI102',
    prompt: 'Trong kiến trúc RAG, bước Chunking với kích thước vừa phải và overlap giúp cải thiện điều gì?',
    points: 2,
    difficulty: 'MEDIUM',
    options: [
      { id: 'a', text: 'Giữ nguyên ngữ cảnh liên kết giữa hai đoạn ranh giới khi truy xuất vector', is_correct: true },
      { id: 'b', text: 'Tăng kích thước tham số của mô hình LLM gốc', is_correct: false },
    ],
    outcomeId: canonicalOutcomeByCourseCode.GENAI102.CĐR01.id,
    actor: GV_KHOA,
  });
  const qbAi2 = await ensureBankQuestion({
    courseCode: 'GENAI102',
    prompt: 'Tham số nào giúp ép mô hình chỉ trả về cấu trúc JSON đúng schema định sẵn?',
    points: 2,
    difficulty: 'EASY',
    options: [
      { id: 'a', text: 'Structured Outputs / response_format JSON schema', is_correct: true },
      { id: 'b', text: 'Tăng temperature lên 1.8', is_correct: false },
    ],
    outcomeId: canonicalOutcomeByCourseCode.GENAI102.CĐR01.id,
    actor: GV_KHOA,
  });
  const exAi01 = await ensureClassExam({
    classCode: 'AI-K26-01-GENAI102',
    title: 'Kiểm tra Kỹ thuật Prompting & RAG',
    bankQuestionIds: [qbAi1, qbAi2],
    actor: GV_KHOA,
  });
  const caAi02 = await ensureClassAssignment({
    classCode: 'AI-K26-01-GENAI102',
    title: 'Bài tập Thiết kế System Prompt & RAG Pipeline',
    instructions: 'Viết system prompt chống bịa thông tin và trích xuất JSON hợp lệ.',
    maxScore: 10,
    outcomeId: canonicalOutcomeByCourseCode.GENAI102.CĐR01.id,
    actor: GV_KHOA,
  });
  await ensureExamAttempt({ examId: exAi01, studentCode: 'HV2609', desiredRightBankQIds: [qbAi1, qbAi2], actorStudent: await getStudentAuth('khanhlinh.hv@lmsplus.edu.vn') });
  await ensureExamAttempt({ examId: exAi01, studentCode: 'HV2610', desiredRightBankQIds: [qbAi1, qbAi2], actorStudent: await getStudentAuth('ducanh.hv@lmsplus.edu.vn') });
  await ensureExamAttempt({ examId: exAi01, studentCode: 'HV2611', desiredRightBankQIds: [qbAi1, qbAi2], actorStudent: await getStudentAuth('maiphuong.hv@lmsplus.edu.vn') });
  await ensureExamAttempt({ examId: exAi01, studentCode: 'HV2612', desiredRightBankQIds: [], actorStudent: await getStudentAuth('quocbao.hv@lmsplus.edu.vn') });
  await ensureExamAttempt({ examId: exAi01, studentCode: 'HV2613', desiredRightBankQIds: [qbAi1], actorStudent: await getStudentAuth('hamy.hv@lmsplus.edu.vn') });

  await ensureAssignSubmission({ assignId: caAi02, studentCode: 'HV2609', textAnswer: 'Prompt ràng buộc citation + JSON schema.', gradeScore: 9.0, actorStudent: await getStudentAuth('khanhlinh.hv@lmsplus.edu.vn'), actorGrader: GV_KHOA });
  await ensureAssignSubmission({ assignId: caAi02, studentCode: 'HV2610', textAnswer: 'RAG + grounding prompt đầy đủ.', gradeScore: 8.0, actorStudent: await getStudentAuth('ducanh.hv@lmsplus.edu.vn'), actorGrader: GV_KHOA });
  await ensureAssignSubmission({ assignId: caAi02, studentCode: 'HV2611', textAnswer: 'RAG pipeline khá tốt.', gradeScore: 8.5, actorStudent: await getStudentAuth('maiphuong.hv@lmsplus.edu.vn'), actorGrader: GV_KHOA });
  await ensureAssignSubmission({ assignId: caAi02, studentCode: 'HV2612', textAnswer: 'Thiếu kiểm soát ngữ cảnh.', gradeScore: 5.0, actorStudent: await getStudentAuth('quocbao.hv@lmsplus.edu.vn'), actorGrader: GV_KHOA });
  await ensureAssignSubmission({ assignId: caAi02, studentCode: 'HV2613', textAnswer: 'Đáp ứng tốt.', gradeScore: 8.0, actorStudent: await getStudentAuth('hamy.hv@lmsplus.edu.vn'), actorGrader: GV_KHOA });

  // -------------------------------------------------------------------------
  // 5. ĐỒNG BỘ SNAPSHOT KHÓA HỌC (`cohort_outcome_configs`), ĐÁNH GIÁ THỦ CÔNG & TÍNH LẠI TẤT CẢ LỚP
  // -------------------------------------------------------------------------
  await tx(db, async () => {
    for (const coh of allCohorts) {
      await snapshotCohortOutcomeConfig(db, coh.id, coh.curriculum_id, coh.curriculum_version_id || null);
    }
  });

  // Đánh giá thủ công (INSTRUCTOR) cho các CĐR thực hành/năng lực (chỉ seed khi chưa đánh giá hoặc lần đầu)
  const manualEvalPlan = [
    {
      classCode: 'FS-K26-01-WEB201',
      outcomeId: canonicalOutcomeByCourseCode.WEB201.CĐR03.id,
      actor: GV_HA,
      rows: [
        { st: 'HV2601', status: 'PASSED', comment: 'Tối ưu tốt React.memo và kiểm thử luồng component đạt chuẩn.' },
        { st: 'HV2602', status: 'FAILED', comment: 'Cần khắc phục re-render dư và bổ sung unit test.' },
        { st: 'HV2604', status: 'PASSED', comment: 'Code sạch, hiệu năng render mượt.' },
        { st: 'HV2605', status: 'PASSED', comment: 'Đạt yêu cầu review trực tiếp trên lớp.' },
      ],
    },
    {
      classCode: 'FS-K26-01-BE202',
      outcomeId: canonicalOutcomeByCourseCode.BE202.CĐR03.id,
      actor: GV_NAM,
      rows: [
        { st: 'HV2601', status: 'PASSED', comment: 'Áp dụng transaction nguyên tử và kiểm tra race condition chính xác.' },
        { st: 'HV2604', status: 'PASSED', comment: 'Triển khai lock và rollback nhất quán.' },
      ],
    },
    {
      classCode: 'FS-K26-01-ENG301',
      outcomeId: canonicalOutcomeByCourseCode.ENG301.CĐR02.id,
      actor: GV_NGOC,
      rows: [
        { st: 'HV2604', status: 'PASSED', comment: 'Trình bày Daily Standup rõ ràng, phát âm chuẩn.' },
      ],
    },
    {
      classCode: 'AI-K26-01-PY101',
      outcomeId: canonicalOutcomeByCourseCode.PY101.CĐR03.id,
      actor: GV_KHOA,
      rows: [
        { st: 'HV2609', status: 'PASSED', comment: 'Biểu đồ trực quan và phân tích insight thuyết phục.' },
        { st: 'HV2610', status: 'PASSED', comment: 'Trình bày rõ xu hướng dữ liệu khách hàng.' },
        { st: 'HV2612', status: 'FAILED', comment: 'Thiếu phần đối chiếu số liệu mẫu khi thuyết minh.' },
      ],
    },
    {
      classCode: 'AI-K26-01-GENAI102',
      outcomeId: canonicalOutcomeByCourseCode.GENAI102.CĐR02.id,
      actor: GV_KHOA,
      rows: [
        { st: 'HV2609', status: 'PASSED', comment: 'Phát hiện và giảm hallucination rất tốt.' },
        { st: 'HV2610', status: 'PASSED', comment: 'Đạt đầy đủ tiêu chí an toàn dữ liệu RAG.' },
        { st: 'HV2612', status: 'FAILED', comment: 'Chưa cấu hình guard chống prompt injection.' },
      ],
    },
    {
      classCode: 'AI-K26-01-ENG301',
      outcomeId: canonicalOutcomeByCourseCode.ENG301.CĐR02.id,
      actor: GV_NGOC,
      rows: [
        { st: 'HV2609', status: 'PASSED', comment: 'Thuyết trình báo cáo phân tích bằng tiếng Anh trôi chảy.' },
      ],
    },
  ];

  // Recalculate auto outcomes first on all active classes
  const actorObj = { id: ADMIN_ID, full_name: 'Quản trị Hệ thống' };
  for (const cls of allClasses.filter((c) => c.status === 'ACTIVE')) {
    await evaluateAndSyncClassOutcomes(db, cls, { actor: actorObj, reason: 'Đồng bộ dữ liệu chuẩn đầu ra để kiểm thử' });
  }

  for (const plan of manualEvalPlan) {
    const cls = classByCode.get(plan.classCode);
    if (!cls) continue;
    for (const item of plan.rows) {
      const st = userByCode.get(item.st);
      if (!st) continue;
      await api('POST', `/classes/${cls.id}/outcomes/evaluate`, plan.actor, {
        student_id: st.id,
        outcome_id: plan.outcomeId,
        manual_status: item.status,
        instructor_comment: item.comment,
      });
    }
    await evaluateAndSyncClassOutcomes(db, cls, { actor: actorObj, reason: 'Hoàn tất tổng hợp chuẩn đầu ra kiểm thử' });
  }

  // Báo cáo tổng hợp cuối cùng để xác minh số liệu
  const cohortSummaries = [];
  for (const cCode of ['FS-K26-01', 'AI-K26-01']) {
    const coh = cohortByCode.get(cCode);
    if (!coh) continue;
    const rep = await computeCohortOutcomesSummaryAndMatrix(db, coh);
    cohortSummaries.push({
      cohort: cCode,
      summary: rep.summary,
      students: rep.students.map((s) => ({
        code: s.student_code,
        name: s.full_name,
        passed: `${s.passed_count}/${s.total_outcomes}`,
        mandatory_status: s.mandatory_status,
        cells: Object.fromEntries(rep.program_outcomes.map((po) => [po.code, s.cells[po.id]?.status])),
      })),
    });
  }

  console.log(JSON.stringify(cohortSummaries, null, 2));
  console.log('======================================================================');
  console.log(' HOÀN TẤT CHUẨN HÓA DỮ LIỆU CHUẨN ĐẦU RA ĐỂ TEST!');
  console.log('======================================================================');
} finally {
  await db.close();
}
