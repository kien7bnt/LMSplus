/**
 * LMSPLUS Training Lifecycle Schema (SQLite Runtime) — Môn học (1.1), Khung chương trình (1.2),
 * Khởi tạo Khóa học (1.3), Thời khóa biểu 6 Ràng buộc (2.1), và Thống kê & Chốt Giờ dạy (2.2).
 *
 * Nguyên tắc: 100% Additive (CREATE TABLE IF NOT EXISTS / ADD COLUMN), bảo toàn toàn bộ dữ liệu cũ.
 */

import { sqlPersonnelRolesPredicate } from './scope.mjs';

export const TRAINING_LIFECYCLE_SEED_MARKER = 'training_lifecycle_seed_v1';

async function columnNames(db, table) {
  return await db.columnNames(table);
}

async function addColumn(db, table, column, definition) {
  await db.addColumn(table, column, definition);
}

async function hasTable(db, tableName) {
  if (db.isPg) {
    const row = await db.prepare('SELECT to_regclass(?) AS tbl').get(`public.${tableName}`);
    return Boolean(row?.tbl);
  }
  return Boolean(
    await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(tableName)
  );
}

export async function ensureTrainingLifecycleSchema(db) {
  if (db.isPg) return;
  // 1.1 Môn học (courses, lessons, learning_resources, assignment_bank_items)
  await addColumn(db, 'courses', 'outcomes_json', "TEXT NOT NULL DEFAULT '[]'");
  await addColumn(db, 'courses', 'reference_tuition_fee', 'REAL NOT NULL DEFAULT 0');
  await addColumn(db, 'courses', 'theory_periods', 'INTEGER NOT NULL DEFAULT 15');
  await addColumn(db, 'courses', 'practice_periods', 'INTEGER NOT NULL DEFAULT 15');
  await addColumn(db, 'courses', 'self_study_periods', 'INTEGER NOT NULL DEFAULT 15');
  await addColumn(db, 'courses', 'minutes_per_period', 'INTEGER NOT NULL DEFAULT 45');
  await addColumn(db, 'courses', 'required_room_type', "TEXT NOT NULL DEFAULT 'THEORY_ROOM'");
  await addColumn(db, 'courses', 'grading_scale', 'REAL NOT NULL DEFAULT 10');
  await addColumn(db, 'courses', 'pass_score', 'REAL NOT NULL DEFAULT 5');
  await addColumn(
    db,
    'courses',
    'exam_conditions_json',
    `TEXT NOT NULL DEFAULT '{"min_attendance_pct":70,"require_all_mandatory_assignments":true}'`
  );
  await addColumn(db, 'courses', 'lifecycle_status', "TEXT NOT NULL DEFAULT 'PUBLISHED'");
  await addColumn(db, 'courses', 'version_code', "TEXT NOT NULL DEFAULT 'v2026.1'");

  await addColumn(db, 'lessons', 'theory_periods', 'REAL NOT NULL DEFAULT 1');
  await addColumn(db, 'lessons', 'practice_periods', 'REAL NOT NULL DEFAULT 0');
  await addColumn(db, 'lessons', 'self_study_periods', 'REAL NOT NULL DEFAULT 0');

  await addColumn(db, 'learning_resources', 'usage_type', "TEXT NOT NULL DEFAULT 'MANDATORY'");
  await addColumn(db, 'learning_resources', 'tags_json', "TEXT NOT NULL DEFAULT '[]'");
  await addColumn(db, 'assignment_bank_items', 'due_at', 'TEXT NULL');
  await addColumn(db, 'assignment_bank_items', 'relative_due_days', 'INTEGER NULL');
  await addColumn(db, 'assignment_bank_items', 'is_mandatory', 'INTEGER NOT NULL DEFAULT 1');

  // 1.2 Khung chương trình (curricula, curriculum_subjects)
  await addColumn(db, 'curricula', 'program_type', "TEXT NOT NULL DEFAULT 'INSTRUCTOR_LED'");
  await addColumn(db, 'curricula', 'delivery_mode', "TEXT NOT NULL DEFAULT 'HYBRID'");
  await addColumn(db, 'curricula', 'standard_duration_months', 'REAL NOT NULL DEFAULT 6');
  await addColumn(db, 'curricula', 'standard_duration_text', "TEXT NOT NULL DEFAULT '6 tháng'");
  await addColumn(db, 'curricula', 'target_audience', "TEXT NOT NULL DEFAULT ''");
  await addColumn(db, 'curricula', 'entry_requirements', "TEXT NOT NULL DEFAULT ''");
  await addColumn(db, 'curricula', 'auto_tuition_fee', 'REAL NOT NULL DEFAULT 0');
  await addColumn(db, 'curricula', 'final_tuition_fee', 'REAL NOT NULL DEFAULT 0');
  await addColumn(db, 'curricula', 'is_tuition_overridden', 'INTEGER NOT NULL DEFAULT 0');
  await addColumn(
    db,
    'curricula',
    'graduation_criteria_json',
    `TEXT NOT NULL DEFAULT '{"pass_all_mandatory":true,"min_electives_passed":0,"min_avg_score":5,"min_attendance_pct":80,"extra_requirements":[],"certificate_template_code":"CERT-STD-2026"}'`
  );
  await addColumn(db, 'curricula', 'lifecycle_status', "TEXT NOT NULL DEFAULT 'PUBLISHED'");
  await addColumn(db, 'curricula', 'published_version_id', 'TEXT NULL');
  await addColumn(db, 'curricula', 'draft_source_version_id', 'TEXT NULL');

  await addColumn(db, 'curriculum_subjects', 'stage_id', 'TEXT NULL');
  await addColumn(db, 'curriculum_subjects', 'prerequisite_course_ids_json', "TEXT NOT NULL DEFAULT '[]'");

  // 1.3 Khởi tạo Khóa học / Lớp học
  await addColumn(db, 'program_cohorts', 'curriculum_version_id', 'TEXT NULL');
  await addColumn(db, 'program_cohorts', 'curriculum_version_number', 'INTEGER NULL');
  await addColumn(db, 'program_cohorts', 'curriculum_version_label', 'TEXT NULL');
  await addColumn(db, 'program_cohorts', 'version_pin_status', "TEXT NOT NULL DEFAULT 'PINNED'");
  await addColumn(db, 'program_cohorts', 'tuition_fee_snapshot', 'REAL NOT NULL DEFAULT 0');

  await addColumn(db, 'subject_classes', 'curriculum_version_id', 'TEXT NULL');
  await addColumn(db, 'subject_classes', 'version_pin_status', "TEXT NOT NULL DEFAULT 'PINNED'");
  await addColumn(db, 'subject_classes', 'required_room_type', "TEXT NOT NULL DEFAULT 'THEORY_ROOM'");
  await addColumn(db, 'subject_classes', 'assessment_components_json', "TEXT NOT NULL DEFAULT '[]'");
  await addColumn(db, 'subject_classes', 'planned_periods', 'REAL NOT NULL DEFAULT 30');

  await addColumn(db, 'class_assignments', 'relative_due_days', 'INTEGER NULL');
  await addColumn(db, 'class_assignments', 'anchor_lesson_id', 'TEXT NULL');
  await addColumn(db, 'class_assignments', 'is_mandatory', 'INTEGER NOT NULL DEFAULT 1');
  await addColumn(db, 'class_assignments', 'open_at', 'TEXT NULL');

  // 2.1 & 2.2 Mở rộng bảng sessions hiện hữu
  await addColumn(db, 'sessions', 'campus_id', 'TEXT NULL');
  await addColumn(db, 'sessions', 'classroom_id', 'TEXT NULL');
  await addColumn(db, 'sessions', 'shift_code', 'TEXT NULL');
  await addColumn(db, 'sessions', 'schedule_state', "TEXT NOT NULL DEFAULT 'PUBLISHED'");
  await addColumn(db, 'sessions', 'planned_periods', 'REAL NOT NULL DEFAULT 2');
  await addColumn(db, 'sessions', 'actual_periods', 'REAL NULL');
  await addColumn(db, 'classrooms', 'floor', "TEXT DEFAULT ''");
  await addColumn(db, 'sessions', 'hour_category', "TEXT NOT NULL DEFAULT 'THEORY'");
  await addColumn(db, 'sessions', 'merged_group_code', 'TEXT NULL');
  await addColumn(db, 'sessions', 'session_kind', "TEXT NOT NULL DEFAULT 'REGULAR'");
  await addColumn(db, 'sessions', 'rescheduled_from_session_id', 'TEXT NULL');
  await addColumn(db, 'sessions', 'actual_instructor_id', 'TEXT NULL');
  await addColumn(db, 'sessions', 'substitute_reason', 'TEXT NULL');
  await addColumn(db, 'sessions', 'timesheet_locked_id', 'TEXT NULL');

  await db.exec(`
    CREATE INDEX IF NOT EXISTS idx_program_cohorts_curr_ver ON program_cohorts(curriculum_version_id);
    CREATE INDEX IF NOT EXISTS idx_subject_classes_curr_ver ON subject_classes(curriculum_version_id);
  `);
  await db.prepare(
    `UPDATE program_cohorts SET version_pin_status = 'LEGACY_NEEDS_REVIEW'
     WHERE curriculum_version_id IS NULL AND version_pin_status = 'PINNED'`
  ).run();
  await db.prepare(
    `UPDATE subject_classes SET version_pin_status = CASE WHEN id = 'sc_toan5_5a1' THEN 'LEGACY_LIVE_STUDIO' ELSE 'LEGACY_NEEDS_REVIEW' END
     WHERE course_id IS NOT NULL AND course_version_id IS NULL AND version_pin_status = 'PINNED'`
  ).run();

  // Tạo các bảng con & danh mục chuyên biệt
  await db.exec(`
    CREATE TABLE IF NOT EXISTS course_prerequisites (
      id TEXT PRIMARY KEY,
      course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      prerequisite_course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      note TEXT,
      created_at TEXT NOT NULL,
      CONSTRAINT uq_course_prereq UNIQUE (course_id, prerequisite_course_id)
    );
    CREATE INDEX IF NOT EXISTS idx_course_prereq_crs ON course_prerequisites(course_id);

    CREATE TABLE IF NOT EXISTS course_assessment_components (
      id TEXT PRIMARY KEY,
      course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      weight_pct REAL NOT NULL,
      source_type TEXT NOT NULL CHECK (source_type IN ('ATTENDANCE','ASSIGNMENT','EXAM','EXAM_MATRIX','MANUAL')),
      source_config_json TEXT NOT NULL DEFAULT '{}',
      is_mandatory INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 10,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_course_assess_crs ON course_assessment_components(course_id, sort_order);

    CREATE TABLE IF NOT EXISTS curriculum_stages (
      id TEXT PRIMARY KEY,
      curriculum_id TEXT NOT NULL REFERENCES curricula(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      stage_type TEXT NOT NULL DEFAULT 'SEMESTER' CHECK (stage_type IN ('SEMESTER','PHASE','CUSTOM')),
      sort_order INTEGER NOT NULL DEFAULT 10,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_curr_stages_curr ON curriculum_stages(curriculum_id, sort_order);

    CREATE TABLE IF NOT EXISTS curriculum_service_fees (
      id TEXT PRIMARY KEY,
      curriculum_id TEXT NOT NULL REFERENCES curricula(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      is_mandatory INTEGER NOT NULL DEFAULT 1,
      note TEXT,
      sort_order INTEGER NOT NULL DEFAULT 10,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_curr_fees_curr ON curriculum_service_fees(curriculum_id, sort_order);

    CREATE TABLE IF NOT EXISTS session_plan_items (
      id TEXT PRIMARY KEY,
      scope_type TEXT NOT NULL DEFAULT 'COURSE' CHECK (scope_type IN ('COURSE','CURRICULUM_SUBJECT')),
      course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      curriculum_id TEXT NULL REFERENCES curricula(id) ON DELETE CASCADE,
      curriculum_subject_id TEXT NULL,
      session_order INTEGER NOT NULL,
      title TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 90,
      periods_count REAL NOT NULL DEFAULT 2,
      delivery_mode TEXT NOT NULL DEFAULT 'OFFLINE',
      required_room_type TEXT NOT NULL DEFAULT 'THEORY_ROOM',
      lesson_ids_json TEXT NOT NULL DEFAULT '[]',
      note TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_session_plan_lookup ON session_plan_items(scope_type, course_id, curriculum_id, session_order);

    CREATE TABLE IF NOT EXISTS curriculum_versions (
      id TEXT PRIMARY KEY,
      curriculum_id TEXT NOT NULL REFERENCES curricula(id) ON DELETE CASCADE,
      version_number INTEGER NOT NULL,
      version_label TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      changelog_note TEXT,
      published_by TEXT,
      published_by_name TEXT,
      published_at TEXT NOT NULL,
      CONSTRAINT uq_curr_ver_num UNIQUE (curriculum_id, version_number)
    );
    CREATE INDEX IF NOT EXISTS idx_curr_versions_curr ON curriculum_versions(curriculum_id, version_number DESC);

    CREATE TABLE IF NOT EXISTS certificate_templates (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      issuer_name TEXT NOT NULL DEFAULT 'Trung tâm Đào tạo LMSPLUS',
      description TEXT,
      status TEXT NOT NULL DEFAULT 'ACTIVE'
    );

    CREATE TABLE IF NOT EXISTS campuses (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      address TEXT,
      open_time TEXT NOT NULL DEFAULT '07:00',
      close_time TEXT NOT NULL DEFAULT '21:30',
      travel_buffers_json TEXT NOT NULL DEFAULT '{}',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS classrooms (
      id TEXT PRIMARY KEY,
      campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      floor TEXT DEFAULT '',
      room_type TEXT NOT NULL DEFAULT 'THEORY_ROOM' CHECK (room_type IN ('THEORY_ROOM','COMPUTER_LAB','ONLINE')),
      capacity INTEGER NOT NULL DEFAULT 40,
      equipment_note TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_classrooms_campus ON classrooms(campus_id, room_type);

    CREATE TABLE IF NOT EXISTS shift_presets (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      periods_count REAL NOT NULL DEFAULT 2,
      sort_order INTEGER NOT NULL DEFAULT 10
    );

    CREATE TABLE IF NOT EXISTS academic_holidays (
      id TEXT PRIMARY KEY,
      campus_id TEXT NULL REFERENCES campuses(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      is_recurring_yearly INTEGER NOT NULL DEFAULT 0,
      note TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_holidays_dates ON academic_holidays(start_date, end_date);

    CREATE TABLE IF NOT EXISTS instructor_availabilities (
      id TEXT PRIMARY KEY,
      instructor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rule_type TEXT NOT NULL DEFAULT 'WEEKLY' CHECK (rule_type IN ('WEEKLY','DATE')),
      weekday INTEGER NULL,
      specific_date TEXT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'BUSY' CHECK (status IN ('AVAILABLE','BUSY')),
      note TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_instr_avail_user ON instructor_availabilities(instructor_id, rule_type);

    CREATE TABLE IF NOT EXISTS session_lessons (
      session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
      lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
      sort_order INTEGER NOT NULL DEFAULT 10,
      PRIMARY KEY (session_id, lesson_id)
    );

    CREATE TABLE IF NOT EXISTS instructor_quotas (
      id TEXT PRIMARY KEY,
      instructor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      period_key TEXT NOT NULL,
      standard_periods REAL NOT NULL DEFAULT 40,
      standard_hours REAL NOT NULL DEFAULT 30,
      note TEXT,
      updated_at TEXT NOT NULL,
      CONSTRAINT uq_instr_quota_period UNIQUE (instructor_id, period_key)
    );

    CREATE TABLE IF NOT EXISTS teaching_timesheets (
      id TEXT PRIMARY KEY,
      period_month TEXT NOT NULL,
      instructor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      instructor_name TEXT NOT NULL DEFAULT '',
      department_id TEXT,
      total_sessions INTEGER NOT NULL DEFAULT 0,
      regular_sessions INTEGER NOT NULL DEFAULT 0,
      substitute_sessions INTEGER NOT NULL DEFAULT 0,
      makeup_sessions INTEGER NOT NULL DEFAULT 0,
      cancelled_sessions INTEGER NOT NULL DEFAULT 0,
      theory_periods REAL NOT NULL DEFAULT 0,
      practice_periods REAL NOT NULL DEFAULT 0,
      online_periods REAL NOT NULL DEFAULT 0,
      total_periods REAL NOT NULL DEFAULT 0,
      total_hours REAL NOT NULL DEFAULT 0,
      quota_hours REAL NOT NULL DEFAULT 30,
      overtime_hours REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING_TEACHER'
        CHECK (status IN ('DRAFT','PENDING_TEACHER','DISPUTED','TEACHER_CONFIRMED','APPROVED','LOCKED')),
      teacher_note TEXT,
      review_note TEXT,
      teacher_confirmed_at TEXT,
      approved_by TEXT,
      approved_by_name TEXT,
      approved_at TEXT,
      locked_by TEXT,
      locked_by_name TEXT,
      locked_at TEXT,
      finance_batch_code TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      CONSTRAINT uq_timesheet_period_instr UNIQUE (period_month, instructor_id)
    );
    CREATE INDEX IF NOT EXISTS idx_timesheets_period ON teaching_timesheets(period_month, status);

    CREATE TABLE IF NOT EXISTS teaching_timesheet_items (
      id TEXT PRIMARY KEY,
      timesheet_id TEXT NOT NULL REFERENCES teaching_timesheets(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL,
      subject_class_id TEXT NOT NULL,
      class_code TEXT NOT NULL,
      course_code TEXT,
      course_title TEXT,
      session_title TEXT NOT NULL,
      session_date TEXT NOT NULL,
      start_at TEXT NOT NULL,
      end_at TEXT NOT NULL,
      hour_category TEXT NOT NULL DEFAULT 'THEORY',
      role_kind TEXT NOT NULL DEFAULT 'PRIMARY',
      periods REAL NOT NULL DEFAULT 0,
      hours REAL NOT NULL DEFAULT 0
    );
  `);
  await addColumn(db, 'curriculum_versions', 'status', "TEXT NOT NULL DEFAULT 'PUBLISHED'");
  await addColumn(db, 'courses', 'published_version_id', 'TEXT NULL');
  await addColumn(db, 'courses', 'draft_source_version_id', 'TEXT NULL');

  // Phase 2 — Chuẩn hóa Tổ chức Khoa/Bộ môn, Chủ quản Môn học, CLO/PLO & Ma trận PLO–CLO
  await db.exec(`
    CREATE TABLE IF NOT EXISTS department_memberships (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
      membership_type TEXT NOT NULL DEFAULT 'CONCURRENT' CHECK (membership_type IN ('PRIMARY', 'CONCURRENT')),
      position_title TEXT NOT NULL DEFAULT '',
      position_code TEXT NULL,
      effective_from TEXT NULL,
      effective_to TEXT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      assigned_by TEXT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_dept_memberships_dept ON department_memberships(department_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_dept_memberships_user ON department_memberships(user_id, is_active);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_dept_membership_active_pair
      ON department_memberships(user_id, department_id) WHERE is_active = 1;
    CREATE UNIQUE INDEX IF NOT EXISTS uq_dept_membership_primary_user
      ON department_memberships(user_id) WHERE membership_type = 'PRIMARY' AND is_active = 1;

    CREATE TABLE IF NOT EXISTS course_department_relations (
      id TEXT PRIMARY KEY,
      course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
      relation_type TEXT NOT NULL CHECK (relation_type IN ('OWNER', 'CO_TEACHING', 'CONSUMER')),
      effective_from TEXT NULL,
      effective_to TEXT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      note TEXT NOT NULL DEFAULT '',
      created_by TEXT NULL,
      approved_by TEXT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_course_dept_rel_dept
      ON course_department_relations(department_id, is_active, relation_type);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_course_dept_single_owner
      ON course_department_relations(course_id) WHERE relation_type = 'OWNER' AND is_active = 1;
    CREATE UNIQUE INDEX IF NOT EXISTS uq_course_dept_active_pair
      ON course_department_relations(course_id, department_id, relation_type) WHERE is_active = 1;

    CREATE TABLE IF NOT EXISTS course_ownership_transfers (
      id TEXT PRIMARY KEY,
      course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      from_department_id TEXT NULL REFERENCES departments(id) ON DELETE SET NULL,
      to_department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
      effective_date TEXT NOT NULL,
      keep_previous_as_co_teaching INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'COMPLETED')),
      requested_by TEXT NULL,
      requested_by_name TEXT NULL,
      approved_by TEXT NULL,
      approved_by_name TEXT NULL,
      approved_at TEXT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_course_transfers_crs ON course_ownership_transfers(course_id, created_at);

    CREATE TABLE IF NOT EXISTS course_clos (
      id TEXT PRIMARY KEY,
      course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      course_version_id TEXT NULL REFERENCES course_versions(id) ON DELETE CASCADE,
      source_clo_id TEXT NULL,
      code TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL,
      bloom_level TEXT NULL,
      assessment_level TEXT NOT NULL DEFAULT '',
      evidence TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 10,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_course_clos_crs_ver ON course_clos(course_id, course_version_id, sort_order);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_course_clos_draft_code
      ON course_clos(course_id, UPPER(code)) WHERE course_version_id IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS uq_course_clos_ver_code
      ON course_clos(course_version_id, UPPER(code)) WHERE course_version_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS curriculum_plos (
      id TEXT PRIMARY KEY,
      curriculum_id TEXT NOT NULL REFERENCES curricula(id) ON DELETE CASCADE,
      curriculum_version_id TEXT NULL REFERENCES curriculum_versions(id) ON DELETE CASCADE,
      source_plo_id TEXT NULL,
      code TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL,
      assessment_level TEXT NOT NULL DEFAULT '',
      evidence TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 10,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_curriculum_plos_curr_ver
      ON curriculum_plos(curriculum_id, curriculum_version_id, sort_order);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_curriculum_plos_draft_code
      ON curriculum_plos(curriculum_id, UPPER(code)) WHERE curriculum_version_id IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS uq_curriculum_plos_ver_code
      ON curriculum_plos(curriculum_version_id, UPPER(code)) WHERE curriculum_version_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS plo_clo_mappings (
      id TEXT PRIMARY KEY,
      curriculum_id TEXT NOT NULL REFERENCES curricula(id) ON DELETE CASCADE,
      curriculum_version_id TEXT NULL REFERENCES curriculum_versions(id) ON DELETE CASCADE,
      plo_id TEXT NOT NULL REFERENCES curriculum_plos(id) ON DELETE CASCADE,
      course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      course_version_id TEXT NULL REFERENCES course_versions(id) ON DELETE SET NULL,
      clo_id TEXT NOT NULL REFERENCES course_clos(id) ON DELETE CASCADE,
      mapping_level TEXT NOT NULL CHECK (mapping_level IN ('I', 'R', 'M')),
      contribution_weight REAL NULL,
      evidence TEXT NOT NULL DEFAULT '',
      assessment_method TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_plo_clo_curr_ver ON plo_clo_mappings(curriculum_id, curriculum_version_id);
    CREATE INDEX IF NOT EXISTS idx_plo_clo_plo ON plo_clo_mappings(plo_id);
    CREATE INDEX IF NOT EXISTS idx_plo_clo_clo ON plo_clo_mappings(clo_id);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_plo_clo_draft
      ON plo_clo_mappings(curriculum_id, plo_id, clo_id) WHERE curriculum_version_id IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS uq_plo_clo_ver
      ON plo_clo_mappings(curriculum_version_id, plo_id, clo_id) WHERE curriculum_version_id IS NOT NULL;

    -- 8. Phase 3: Teaching Bank vs Exam Bank, Asset Core Độc Lập, Liên kết N:N & Workflow Engine
    CREATE TABLE IF NOT EXISTS workflow_configs (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      bank_scope TEXT NOT NULL CHECK (bank_scope IN ('TEACHING_BANK', 'EXAM_BANK')),
      asset_kind TEXT NOT NULL DEFAULT 'ALL',
      department_id TEXT NULL REFERENCES departments(id) ON DELETE SET NULL,
      required_levels INTEGER NOT NULL DEFAULT 1 CHECK (required_levels IN (1, 2, 3)),
      level_roles_json TEXT NOT NULL DEFAULT '[]',
      require_official_release INTEGER NOT NULL DEFAULT 1,
      enforce_official_for_exam INTEGER NOT NULL DEFAULT 1,
      allow_self_approve INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wf_configs_scope ON workflow_configs(bank_scope, asset_kind, is_active);

    CREATE TABLE IF NOT EXISTS resource_assets (
      id TEXT PRIMARY KEY,
      asset_code TEXT NOT NULL,
      bank_scope TEXT NOT NULL DEFAULT 'TEACHING_BANK' CHECK (bank_scope IN ('TEACHING_BANK', 'EXAM_BANK')),
      asset_kind TEXT NOT NULL CHECK (asset_kind IN (
        'RESOURCE', 'VIDEO', 'PDF', 'FILE', 'LINK',
        'PRACTICE_QUESTION', 'EXAM_QUESTION', 'ASSIGNMENT', 'QUIZ',
        'EXAM_MATRIX', 'EXAM_PAPER_SET'
      )),
      course_id TEXT NULL REFERENCES courses(id) ON DELETE SET NULL,
      department_id TEXT NULL REFERENCES departments(id) ON DELETE SET NULL,
      owner_user_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      legacy_table TEXT NULL,
      legacy_id TEXT NULL,
      source_asset_id TEXT NULL,
      source_version_id TEXT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      clo_id TEXT NULL,
      bloom_level TEXT NULL CHECK (bloom_level IS NULL OR bloom_level IN ('REMEMBER', 'UNDERSTAND', 'APPLY', 'ANALYZE', 'EVALUATE', 'CREATE')),
      difficulty TEXT NULL CHECK (difficulty IS NULL OR difficulty IN ('EASY', 'MEDIUM', 'HARD', 'VERY_HARD')),
      tags_json TEXT NOT NULL DEFAULT '[]',
      current_version_number INTEGER NOT NULL DEFAULT 1,
      latest_version_id TEXT NULL,
      official_version_id TEXT NULL,
      workflow_status TEXT NOT NULL DEFAULT 'DRAFT'
        CHECK (workflow_status IN ('DRAFT', 'REVIEW', 'APPROVED', 'OFFICIAL', 'REJECTED', 'ARCHIVED')),
      workflow_config_id TEXT NULL REFERENCES workflow_configs(id) ON DELETE SET NULL,
      current_approval_level INTEGER NOT NULL DEFAULT 0,
      required_approval_levels INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NULL,
      approved_by TEXT NULL,
      official_published_by TEXT NULL,
      submitted_at TEXT NULL,
      approved_at TEXT NULL,
      official_published_at TEXT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_resource_assets_scope ON resource_assets(bank_scope, asset_kind, workflow_status, deleted_at);
    CREATE INDEX IF NOT EXISTS idx_resource_assets_course ON resource_assets(course_id, bank_scope, deleted_at);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_resource_assets_legacy
      ON resource_assets(legacy_table, legacy_id) WHERE legacy_table IS NOT NULL AND legacy_id IS NOT NULL;
  `);

  if (db.dialect === 'postgres') {
    await db.exec(`
      DO $$
      DECLARE
        r RECORD;
      BEGIN
        IF to_regclass('public.resource_assets') IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conrelid = 'resource_assets'::regclass
            AND contype = 'c'
            AND pg_get_constraintdef(oid) LIKE '%VERY_HARD%'
        ) THEN
          FOR r IN
            SELECT conname
            FROM pg_constraint
            WHERE conrelid = 'resource_assets'::regclass
              AND contype = 'c'
              AND pg_get_constraintdef(oid) LIKE '%difficulty%'
          LOOP
            EXECUTE format('ALTER TABLE resource_assets DROP CONSTRAINT %I', r.conname);
          END LOOP;
          ALTER TABLE resource_assets
            ADD CONSTRAINT resource_assets_difficulty_check
            CHECK (difficulty IS NULL OR difficulty IN ('EASY', 'MEDIUM', 'HARD', 'VERY_HARD'));
        END IF;
      END $$;
    `);
  }

  await db.exec(`

    CREATE TABLE IF NOT EXISTS resource_asset_versions (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL REFERENCES resource_assets(id) ON DELETE CASCADE,
      version_number INTEGER NOT NULL,
      version_label TEXT NOT NULL,
      content_snapshot_json TEXT NOT NULL DEFAULT '{}',
      change_note TEXT NOT NULL DEFAULT '',
      workflow_status TEXT NOT NULL DEFAULT 'DRAFT',
      created_by TEXT NULL,
      created_by_name TEXT NULL,
      created_at TEXT NOT NULL,
      CONSTRAINT uq_resource_asset_ver UNIQUE (asset_id, version_number)
    );
    CREATE INDEX IF NOT EXISTS idx_asset_versions_asset ON resource_asset_versions(asset_id, version_number);

    CREATE TABLE IF NOT EXISTS lesson_resource_links (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL REFERENCES resource_assets(id) ON DELETE CASCADE,
      asset_version_id TEXT NULL REFERENCES resource_asset_versions(id) ON DELETE SET NULL,
      course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
      share_mode TEXT NOT NULL DEFAULT 'LINK_USE' CHECK (share_mode IN ('LINK_USE', 'INDEPENDENT_COPY', 'CO_AUTHOR')),
      resource_role TEXT NOT NULL DEFAULT 'LEARNING_MATERIAL'
        CHECK (resource_role IN ('PRIMARY', 'LEARNING_MATERIAL', 'REFERENCE', 'PRACTICE', 'ASSIGNMENT', 'ASSESSMENT')),
      usage_type TEXT NOT NULL DEFAULT 'MANDATORY' CHECK (usage_type IN ('MANDATORY', 'REFERENCE')),
      sort_order INTEGER NOT NULL DEFAULT 10,
      linked_by TEXT NULL,
      linked_by_name TEXT NULL,
      linked_at TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS idx_lesson_res_links_lesson ON lesson_resource_links(lesson_id, is_active, sort_order);
    CREATE INDEX IF NOT EXISTS idx_lesson_res_links_asset ON lesson_resource_links(asset_id, is_active);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_lesson_asset_active
      ON lesson_resource_links(lesson_id, asset_id) WHERE is_active = 1;

    CREATE TABLE IF NOT EXISTS resource_permissions (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL REFERENCES resource_assets(id) ON DELETE CASCADE,
      subject_type TEXT NOT NULL CHECK (subject_type IN ('USER', 'DEPARTMENT')),
      subject_id TEXT NOT NULL,
      permission_role TEXT NOT NULL CHECK (permission_role IN ('OWNER', 'CO_AUTHOR', 'CONTRIBUTOR', 'CONSUMER', 'APPROVER')),
      share_mode TEXT NOT NULL DEFAULT 'LINK_USE' CHECK (share_mode IN ('LINK_USE', 'INDEPENDENT_COPY', 'CO_AUTHOR')),
      granted_by TEXT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_res_perms_asset ON resource_permissions(asset_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_res_perms_subject ON resource_permissions(subject_type, subject_id, is_active);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_res_perm_active
      ON resource_permissions(asset_id, subject_type, subject_id, permission_role) WHERE is_active = 1;

    CREATE TABLE IF NOT EXISTS resource_workflow_logs (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL REFERENCES resource_assets(id) ON DELETE CASCADE,
      asset_version_number INTEGER NOT NULL DEFAULT 1,
      from_status TEXT NOT NULL,
      to_status TEXT NOT NULL,
      action TEXT NOT NULL,
      approval_level INTEGER NOT NULL DEFAULT 0,
      comment TEXT NOT NULL DEFAULT '',
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL DEFAULT '',
      actor_roles_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_res_wf_logs_asset ON resource_workflow_logs(asset_id, created_at);

    CREATE TABLE IF NOT EXISTS exam_blueprints (
      id TEXT PRIMARY KEY,
      asset_id TEXT NULL REFERENCES resource_assets(id) ON DELETE CASCADE,
      course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      duration_minutes INTEGER NOT NULL DEFAULT 45,
      total_questions INTEGER NOT NULL DEFAULT 0,
      total_points REAL NOT NULL DEFAULT 10,
      rules_json TEXT NOT NULL DEFAULT '[]',
      workflow_status TEXT NOT NULL DEFAULT 'DRAFT'
        CHECK (workflow_status IN ('DRAFT', 'REVIEW', 'APPROVED', 'OFFICIAL', 'REJECTED', 'ARCHIVED')),
      created_by TEXT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_exam_blueprints_course ON exam_blueprints(course_id, workflow_status, deleted_at);

    CREATE TABLE IF NOT EXISTS exam_paper_sets (
      id TEXT PRIMARY KEY,
      asset_id TEXT NULL REFERENCES resource_assets(id) ON DELETE SET NULL,
      course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      bank_scope TEXT NOT NULL DEFAULT 'EXAM_BANK' CHECK (bank_scope IN ('TEACHING_BANK', 'EXAM_BANK')),
      blueprint_id TEXT NULL REFERENCES exam_blueprints(id) ON DELETE SET NULL,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      duration_minutes INTEGER NOT NULL DEFAULT 45,
      pass_score_pct REAL NOT NULL DEFAULT 50,
      shuffle_questions INTEGER NOT NULL DEFAULT 1,
      total_questions INTEGER NOT NULL DEFAULT 0,
      total_points REAL NOT NULL DEFAULT 0,
      workflow_status TEXT NOT NULL DEFAULT 'DRAFT'
        CHECK (workflow_status IN ('DRAFT', 'REVIEW', 'APPROVED', 'OFFICIAL', 'REJECTED', 'ARCHIVED')),
      created_by TEXT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_exam_paper_sets_course ON exam_paper_sets(course_id, bank_scope, workflow_status, deleted_at);

    CREATE TABLE IF NOT EXISTS exam_paper_set_questions (
      id TEXT PRIMARY KEY,
      paper_set_id TEXT NOT NULL REFERENCES exam_paper_sets(id) ON DELETE CASCADE,
      bank_question_id TEXT NOT NULL REFERENCES question_bank_items(id) ON DELETE RESTRICT,
      question_snapshot_json TEXT NOT NULL DEFAULT '{}',
      points REAL NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 10,
      CONSTRAINT uq_paper_set_question UNIQUE (paper_set_id, bank_question_id)
    );
    CREATE INDEX IF NOT EXISTS idx_paper_set_questions_set ON exam_paper_set_questions(paper_set_id, sort_order);

    CREATE TABLE IF NOT EXISTS course_exam_templates (
      id TEXT PRIMARY KEY,
      course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      scope_type TEXT NOT NULL DEFAULT 'LESSON' CHECK (scope_type IN ('COURSE', 'TOPIC', 'CHAPTER', 'LESSON')),
      topic_id TEXT NULL,
      chapter_id TEXT NULL,
      lesson_id TEXT NULL,
      paper_set_id TEXT NULL REFERENCES exam_paper_sets(id) ON DELETE SET NULL,
      blueprint_id TEXT NULL REFERENCES exam_blueprints(id) ON DELETE SET NULL,
      question_ids_json TEXT NOT NULL DEFAULT '[]',
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      time_limit_minutes INTEGER NOT NULL DEFAULT 30,
      max_attempts INTEGER NOT NULL DEFAULT 1,
      shuffle_questions INTEGER NOT NULL DEFAULT 1,
      scoring_policy TEXT NOT NULL DEFAULT 'HIGHEST' CHECK (scoring_policy IN ('HIGHEST', 'LATEST', 'AVERAGE')),
      pass_score_pct REAL NOT NULL DEFAULT 50,
      is_mandatory INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 10,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
      created_by TEXT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_course_exam_templates_course ON course_exam_templates(course_id, lesson_id, status, deleted_at);

    CREATE TABLE IF NOT EXISTS exam_paper_variants (
      id TEXT PRIMARY KEY,
      paper_set_id TEXT NOT NULL REFERENCES exam_paper_sets(id) ON DELETE CASCADE,
      variant_code TEXT NOT NULL,
      seed TEXT NOT NULL,
      question_order_json TEXT NOT NULL DEFAULT '[]',
      option_shuffles_json TEXT NOT NULL DEFAULT '{}',
      total_questions INTEGER NOT NULL DEFAULT 0,
      total_points REAL NOT NULL DEFAULT 0,
      created_by TEXT NULL,
      created_at TEXT NOT NULL,
      CONSTRAINT uq_paper_set_variant_code UNIQUE (paper_set_id, variant_code)
    );
    CREATE INDEX IF NOT EXISTS idx_exam_paper_variants_set ON exam_paper_variants(paper_set_id, variant_code);
  `);

  await addColumn(db, 'class_exams', 'source_template_id', 'TEXT NULL');
  await addColumn(db, 'class_exams', 'paper_set_id', 'TEXT NULL');
  await addColumn(db, 'class_exams', 'blueprint_id', 'TEXT NULL');
  await addColumn(db, 'class_exams', 'is_randomized_pool', 'INTEGER NOT NULL DEFAULT 0');
  await addColumn(db, 'class_exams', 'questions_per_attempt', 'INTEGER NULL');
  await addColumn(db, 'class_exams', 'max_question_overlap', 'REAL NOT NULL DEFAULT 0.5');
  await addColumn(db, 'class_exams', 'shuffle_options', 'INTEGER NOT NULL DEFAULT 1');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_class_exams_source_tpl ON class_exams(subject_class_id, source_template_id)');

  await addColumn(db, 'class_exam_attempts', 'variant_code', 'TEXT NULL');
  await addColumn(db, 'class_exam_attempts', 'option_shuffles_json', "TEXT NOT NULL DEFAULT '{}'");
  await addColumn(db, 'exam_blueprints', 'matrix_config_json', "TEXT NOT NULL DEFAULT '{}'");
  await addColumn(db, 'course_exam_templates', 'bank_scope', "TEXT NOT NULL DEFAULT 'EXAM_BANK'");
  await db.exec('CREATE INDEX IF NOT EXISTS idx_course_exam_templates_scope ON course_exam_templates(course_id, bank_scope, status, deleted_at)');

  await addColumn(db, 'subject_classes', 'class_origin', "TEXT NOT NULL DEFAULT 'COHORT_LINKED'");
  await addColumn(db, 'subject_classes', 'standalone_reason', "TEXT NOT NULL DEFAULT ''");
  await db.prepare(
    `UPDATE subject_classes
     SET class_origin = CASE WHEN cohort_id IS NOT NULL AND TRIM(cohort_id) <> '' THEN 'COHORT_LINKED' ELSE 'STANDALONE' END
     WHERE class_origin = 'COHORT_LINKED' AND (cohort_id IS NULL OR TRIM(cohort_id) = '')`
  ).run();

  if (db.dialect === 'postgres') {
    await db.exec(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'assignment_bank_items'
            AND column_name = 'lesson_id' AND is_nullable = 'NO'
        ) THEN
          ALTER TABLE assignment_bank_items ALTER COLUMN lesson_id DROP NOT NULL;
        END IF;
      END $$;
    `);
  }

  await addColumn(db, 'question_bank_items', 'bank_scope', "TEXT NOT NULL DEFAULT 'TEACHING_BANK'");
  await addColumn(db, 'question_bank_items', 'asset_id', 'TEXT NULL');
  await addColumn(db, 'question_bank_items', 'workflow_status', "TEXT NOT NULL DEFAULT 'OFFICIAL'");
  await addColumn(db, 'question_bank_items', 'clo_id', 'TEXT NULL');
  await addColumn(db, 'question_bank_items', 'bloom_level', 'TEXT NULL');
  await addColumn(db, 'question_bank_items', 'current_version', 'INTEGER NOT NULL DEFAULT 1');
  await addColumn(db, 'question_bank_items', 'usage_count', 'INTEGER NOT NULL DEFAULT 0');
  await addColumn(db, 'question_bank_items', 'response_count', 'INTEGER NOT NULL DEFAULT 0');
  await addColumn(db, 'question_bank_items', 'correct_count', 'INTEGER NOT NULL DEFAULT 0');
  await addColumn(db, 'question_bank_items', 'actual_difficulty', 'REAL NULL');
  await addColumn(db, 'question_bank_items', 'last_calibrated_at', 'TEXT NULL');
  await addColumn(db, 'question_bank_items', 'media_url', 'TEXT NULL');
  await addColumn(db, 'question_bank_items', 'media_type', 'TEXT NULL');
  await addColumn(db, 'question_bank_items', 'media_items_json', "TEXT NOT NULL DEFAULT '[]'");
  await addColumn(db, 'question_bank_items', 'child_questions_json', "TEXT NOT NULL DEFAULT '[]'");
  await addColumn(db, 'question_bank_items', 'metadata_json', "TEXT NOT NULL DEFAULT '{}'");

  const qbTblRow = db.sqlite.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'question_bank_items'").get();
  if (qbTblRow && !String(qbTblRow.sql || '').includes('QUESTION_GROUP')) {
    const existingCols = await columnNames(db, 'question_bank_items');
    const targetCols = [
      'id', 'course_id', 'topic_id', 'chapter_id', 'lesson_id', 'subject', 'question_type',
      'prompt', 'options_json', 'answer_key_json', 'points', 'explanation', 'correct_feedback',
      'wrong_feedback', 'difficulty', 'tags_json', 'bank_scope', 'asset_id', 'workflow_status',
      'clo_id', 'bloom_level', 'current_version', 'usage_count', 'response_count', 'correct_count',
      'actual_difficulty', 'last_calibrated_at', 'media_url', 'media_type', 'media_items_json',
      'child_questions_json', 'metadata_json', 'created_by', 'created_at', 'updated_at', 'deleted_at',
    ];
    const copyCols = targetCols.filter((c) => existingCols.includes(c));
    db.sqlite.exec('PRAGMA foreign_keys = OFF');
    try {
      db.sqlite.exec(`
        BEGIN;
        DROP TABLE IF EXISTS question_bank_items__new;
        CREATE TABLE question_bank_items__new (
          id TEXT PRIMARY KEY,
          course_id TEXT NULL REFERENCES courses(id) ON DELETE CASCADE,
          topic_id TEXT NULL,
          chapter_id TEXT NULL,
          lesson_id TEXT NULL,
          subject TEXT,
          question_type TEXT NOT NULL
            CHECK (question_type IN ('SINGLE_CHOICE','MULTIPLE_CHOICE','TRUE_FALSE','FILL_BLANK','SHORT_ANSWER','ORDERING','MATCHING','QUESTION_GROUP')),
          prompt TEXT NOT NULL,
          options_json TEXT NOT NULL DEFAULT '[]',
          answer_key_json TEXT NOT NULL DEFAULT '{}',
          points REAL NOT NULL DEFAULT 1,
          explanation TEXT,
          correct_feedback TEXT,
          wrong_feedback TEXT,
          difficulty TEXT NOT NULL DEFAULT 'MEDIUM',
          tags_json TEXT NOT NULL DEFAULT '[]',
          bank_scope TEXT NOT NULL DEFAULT 'TEACHING_BANK',
          asset_id TEXT NULL,
          workflow_status TEXT NOT NULL DEFAULT 'OFFICIAL',
          clo_id TEXT NULL,
          bloom_level TEXT NULL,
          current_version INTEGER NOT NULL DEFAULT 1,
          usage_count INTEGER NOT NULL DEFAULT 0,
          response_count INTEGER NOT NULL DEFAULT 0,
          correct_count INTEGER NOT NULL DEFAULT 0,
          actual_difficulty REAL NULL,
          last_calibrated_at TEXT NULL,
          media_url TEXT NULL,
          media_type TEXT NULL,
          media_items_json TEXT NOT NULL DEFAULT '[]',
          child_questions_json TEXT NOT NULL DEFAULT '[]',
          metadata_json TEXT NOT NULL DEFAULT '{}',
          created_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );
        INSERT INTO question_bank_items__new (${copyCols.join(', ')})
        SELECT ${copyCols.join(', ')} FROM question_bank_items;
        DROP TABLE question_bank_items;
        ALTER TABLE question_bank_items__new RENAME TO question_bank_items;
        CREATE INDEX IF NOT EXISTS idx_question_bank_course ON question_bank_items(course_id, deleted_at);
        COMMIT;
      `);
    } catch (err) {
      try { db.sqlite.exec('ROLLBACK'); } catch { /* ignore */ }
      throw err;
    } finally {
      db.sqlite.exec('PRAGMA foreign_keys = ON');
    }
  }

  await db.exec(`
    CREATE TABLE IF NOT EXISTS question_media_files (
      id TEXT PRIMARY KEY,
      course_id TEXT NULL REFERENCES courses(id) ON DELETE CASCADE,
      owner_user_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      media_type TEXT NOT NULL CHECK (media_type IN ('image', 'audio', 'video')),
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size_bytes INTEGER NOT NULL,
      storage_provider TEXT NOT NULL DEFAULT 'LOCAL_DISK',
      storage_key TEXT NOT NULL,
      checksum_sha256 TEXT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_question_media_course ON question_media_files(course_id);
  `);

  await addColumn(db, 'assignment_bank_items', 'bank_scope', "TEXT NOT NULL DEFAULT 'TEACHING_BANK'");
  await addColumn(db, 'assignment_bank_items', 'asset_id', 'TEXT NULL');
  await addColumn(db, 'assignment_bank_items', 'workflow_status', "TEXT NOT NULL DEFAULT 'OFFICIAL'");
  await addColumn(db, 'assignment_bank_items', 'clo_id', 'TEXT NULL');
  await addColumn(db, 'assignment_bank_items', 'current_version', 'INTEGER NOT NULL DEFAULT 1');

  await addColumn(db, 'learning_resources', 'bank_scope', "TEXT NOT NULL DEFAULT 'TEACHING_BANK'");
  await addColumn(db, 'learning_resources', 'asset_id', 'TEXT NULL');
  await addColumn(db, 'learning_resources', 'workflow_status', "TEXT NOT NULL DEFAULT 'OFFICIAL'");
  await addColumn(db, 'learning_resources', 'current_version', 'INTEGER NOT NULL DEFAULT 1');

  await ensureShortTermOutcomesSchema(db);
  await seedDefaultWorkflowConfigs(db);
  await backfillAssetCoreFromLegacy(db);

  // Safe idempotent backfill for pre-existing local SQLite databases
  const hasDepts = await hasTable(db, 'departments');
  if (hasDepts) {
    const personnelPredicate = sqlPersonnelRolesPredicate('u');
    await db.prepare(
      `INSERT INTO department_memberships (
         id, user_id, department_id, membership_type, position_title, effective_from, is_active, created_at, updated_at
       )
       SELECT
         'dm_' || u.id || '_' || u.department_id,
         u.id,
         u.department_id,
         'PRIMARY',
         CASE
           WHEN u.roles_json LIKE '%HEAD_OF_DEPARTMENT%' THEN 'Trưởng bộ môn'
           WHEN u.roles_json LIKE '%ACADEMIC_STAFF%' THEN 'Giáo vụ đơn vị'
           WHEN u.roles_json LIKE '%INSTRUCTOR%' THEN 'Giảng viên'
           WHEN u.roles_json LIKE '%TEACHING_ASSISTANT%' OR u.roles_json LIKE '%ASSISTANT%' THEN 'Trợ giảng'
           ELSE ''
         END,
         '2026-09-01',
         CASE WHEN COALESCE(u.is_active, 1) = 1 THEN 1 ELSE 0 END,
         '2026-09-01T00:00:00Z',
         '2026-09-01T00:00:00Z'
       FROM users u
       JOIN departments d ON d.id = u.department_id
       WHERE u.department_id IS NOT NULL AND u.department_id <> ''
         AND ${personnelPredicate}
         AND NOT EXISTS (
           SELECT 1 FROM department_memberships dm WHERE dm.user_id = u.id AND dm.department_id = u.department_id AND dm.is_active = 1
         )
         AND NOT EXISTS (
           SELECT 1 FROM department_memberships dm2 WHERE dm2.user_id = u.id AND dm2.membership_type = 'PRIMARY' AND dm2.is_active = 1
         )
       ON CONFLICT DO NOTHING`
    ).run();

    // Không xóa dữ liệu, chỉ tắt cờ hiệu lực cho bản ghi nhân sự đơn vị trước đây bị backfill nhầm từ học viên/vai trò ngoài cán bộ & giáo viên
    await db.prepare(
      `UPDATE department_memberships
       SET is_active = 0, updated_at = ?
       WHERE is_active = 1
         AND user_id IN (
           SELECT u.id FROM users u
           WHERE NOT ${personnelPredicate}
         )`
    ).run(new Date().toISOString());

    await db.prepare(
      `INSERT INTO course_department_relations (
         id, course_id, department_id, relation_type, effective_from, is_active, note, created_at, updated_at
       )
       SELECT
         'cdr_owner_' || c.id,
         c.id,
         c.department_id,
         'OWNER',
         COALESCE(c.created_at, '2026-09-01T00:00:00Z'),
         1,
         'Đồng bộ chủ quản từ dữ liệu hiện hữu',
         COALESCE(c.created_at, '2026-09-01T00:00:00Z'),
         COALESCE(c.updated_at, '2026-09-01T00:00:00Z')
       FROM courses c
       JOIN departments d ON d.id = c.department_id
       WHERE c.department_id IS NOT NULL AND c.department_id <> ''
         AND NOT EXISTS (
           SELECT 1 FROM course_department_relations cdr WHERE cdr.course_id = c.id AND cdr.relation_type = 'OWNER' AND cdr.is_active = 1
         )
       ON CONFLICT DO NOTHING`
    ).run();
  }

  await db.prepare(
    `UPDATE courses SET published_version_id = (
       SELECT cv.id FROM course_versions cv
       WHERE cv.course_id = courses.id AND cv.status = 'PUBLISHED'
       ORDER BY cv.version_number DESC LIMIT 1
     ) WHERE published_version_id IS NULL`
  ).run();

  // Backfill course_clos (draft scope) from outcomes_json where empty
  const coursesWithOutcomes = await db.prepare("SELECT id, outcomes_json, created_at, updated_at FROM courses WHERE outcomes_json IS NOT NULL AND outcomes_json <> '[]'").all();
  for (const cRow of coursesWithOutcomes) {
    const hasClo = await db.prepare('SELECT 1 FROM course_clos WHERE course_id = ? LIMIT 1').get(cRow.id);
    if (hasClo) continue;
    let parsed = [];
    try { parsed = JSON.parse(cRow.outcomes_json || '[]'); } catch { parsed = []; }
    if (!Array.isArray(parsed) || parsed.length === 0) continue;
    const seenCodes = new Set();
    for (let i = 0; i < parsed.length; i++) {
      const o = parsed[i];
      const rawCode = String(typeof o === 'string' ? `CLO${i + 1}` : (o?.code || `CLO${i + 1}`)).trim().toUpperCase().slice(0, 32) || `CLO${i + 1}`;
      if (seenCodes.has(rawCode)) continue;
      seenCodes.add(rawCode);
      const desc = String(typeof o === 'string' ? o : (o?.description || o?.text || '')).trim();
      if (!desc) continue;
      const nowC = cRow.updated_at || cRow.created_at || '2026-09-01T00:00:00Z';
      await db.prepare(
        `INSERT INTO course_clos (id, course_id, course_version_id, source_clo_id, code, title, description, bloom_level, assessment_level, evidence, sort_order, created_at, updated_at)
         VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`
      ).run(
        `clo_${cRow.id.slice(0, 12)}_${rawCode.toLowerCase()}`,
        cRow.id,
        rawCode,
        String(typeof o === 'object' && o?.title ? o.title : rawCode).trim().slice(0, 160),
        desc,
        typeof o === 'object' && o?.bloom_level ? String(o.bloom_level).slice(0, 40) : null,
        typeof o === 'object' && o?.assessment_level ? String(o.assessment_level).slice(0, 80) : '',
        typeof o === 'object' && o?.evidence ? String(o.evidence).slice(0, 500) : '',
        (i + 1) * 10,
        nowC,
        nowC
      );
    }
  }
}

export async function seedDefaultWorkflowConfigs(db) {
  await db.prepare(
    `INSERT INTO workflow_configs (
       id, code, name, bank_scope, asset_kind, department_id, required_levels, level_roles_json,
       require_official_release, enforce_official_for_exam, allow_self_approve, is_active, created_at, updated_at
     ) VALUES
       (
         'wf_teaching_default',
         'WF_TEACHING_DEFAULT',
         'Quy trình Duyệt Học liệu Giảng dạy (1 cấp + Công bố)',
         'TEACHING_BANK',
         'ALL',
         NULL,
         1,
         '[{"level":1,"label":"Trưởng bộ môn / Phòng Đào tạo duyệt chuyên môn","roles":["HEAD_OF_DEPARTMENT","ACADEMIC_STAFF","ADMIN","SUPER_ADMIN"]}]',
         1, 0, 0, 1, '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z'
       ),
       (
         'wf_exam_strict',
         'WF_EXAM_STRICT',
         'Quy trình Thẩm định & Niêm phong Kho Đề thi (2 cấp + Công bố Chính thức)',
         'EXAM_BANK',
         'ALL',
         NULL,
         2,
         '[{"level":1,"label":"Trưởng bộ môn thẩm định chuyên môn & CLO","roles":["HEAD_OF_DEPARTMENT","ADMIN","SUPER_ADMIN"]},{"level":2,"label":"Phòng Đào tạo / Khảo thí duyệt đưa vào Kho thi","roles":["ACADEMIC_STAFF","ADMIN","SUPER_ADMIN"]}]',
         1, 1, 0, 1, '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z'
       )
     ON CONFLICT DO NOTHING`
  ).run();
}

export async function backfillAssetCoreFromLegacy(db) {
  const hasQb = await hasTable(db, 'question_bank_items');
  if (hasQb) {
    await db.prepare(
      `INSERT INTO resource_assets (
         id, asset_code, bank_scope, asset_kind, course_id, department_id, owner_user_id,
         legacy_table, legacy_id, title, description, clo_id, bloom_level, difficulty, tags_json,
         current_version_number, workflow_status, workflow_config_id, current_approval_level, required_approval_levels,
         created_by, created_at, updated_at, official_published_at
       )
       SELECT
         'ast_qb_' || qb.id,
         'QB-' || SUBSTR(UPPER(qb.id), 1, 24),
         COALESCE(qb.bank_scope, 'TEACHING_BANK'),
         CASE WHEN COALESCE(qb.bank_scope, 'TEACHING_BANK') = 'EXAM_BANK' THEN 'EXAM_QUESTION' ELSE 'PRACTICE_QUESTION' END,
         c.id,
         d.id,
         ou.id,
         'question_bank_items',
         qb.id,
         SUBSTR(COALESCE(qb.prompt, 'Câu hỏi ngân hàng'), 1, 180),
         COALESCE(qb.explanation, ''),
         qb.clo_id,
         qb.bloom_level,
         CASE WHEN qb.difficulty IN ('EASY', 'MEDIUM', 'HARD', 'VERY_HARD') THEN qb.difficulty ELSE 'MEDIUM' END,
         COALESCE(qb.tags_json, '[]'),
         COALESCE(qb.current_version, 1),
         COALESCE(qb.workflow_status, 'OFFICIAL'),
         CASE WHEN COALESCE(qb.bank_scope, 'TEACHING_BANK') = 'EXAM_BANK' THEN 'wf_exam_strict' ELSE 'wf_teaching_default' END,
         CASE WHEN COALESCE(qb.workflow_status, 'OFFICIAL') IN ('APPROVED', 'OFFICIAL') THEN (CASE WHEN COALESCE(qb.bank_scope, 'TEACHING_BANK') = 'EXAM_BANK' THEN 2 ELSE 1 END) ELSE 0 END,
         CASE WHEN COALESCE(qb.bank_scope, 'TEACHING_BANK') = 'EXAM_BANK' THEN 2 ELSE 1 END,
         qb.created_by,
         COALESCE(qb.created_at, '2026-09-01T00:00:00Z'),
         COALESCE(qb.updated_at, '2026-09-01T00:00:00Z'),
         CASE WHEN COALESCE(qb.workflow_status, 'OFFICIAL') = 'OFFICIAL' THEN COALESCE(qb.updated_at, '2026-09-01T00:00:00Z') ELSE NULL END
       FROM question_bank_items qb
       LEFT JOIN courses c ON c.id = qb.course_id
       LEFT JOIN departments d ON d.id = c.department_id
       LEFT JOIN users ou ON ou.id = qb.created_by
       WHERE qb.deleted_at IS NULL
       ON CONFLICT DO NOTHING`
    ).run();

    await db.prepare(
      `UPDATE question_bank_items SET asset_id = 'ast_qb_' || id WHERE asset_id IS NULL AND deleted_at IS NULL`
    ).run();
  }

  const hasAb = await hasTable(db, 'assignment_bank_items');
  if (hasAb) {
    await db.prepare(
      `INSERT INTO resource_assets (
         id, asset_code, bank_scope, asset_kind, course_id, department_id, owner_user_id,
         legacy_table, legacy_id, title, description, clo_id, tags_json,
         current_version_number, workflow_status, workflow_config_id, current_approval_level, required_approval_levels,
         created_by, created_at, updated_at, official_published_at
       )
       SELECT
         'ast_ab_' || ab.id,
         'AB-' || SUBSTR(UPPER(ab.id), 1, 24),
         COALESCE(ab.bank_scope, 'TEACHING_BANK'),
         'ASSIGNMENT',
         c.id,
         d.id,
         ou.id,
         'assignment_bank_items',
         ab.id,
         ab.title,
         COALESCE(ab.description, ''),
         ab.clo_id,
         COALESCE(ab.tags_json, '[]'),
         COALESCE(ab.current_version, 1),
         COALESCE(ab.workflow_status, 'OFFICIAL'),
         'wf_teaching_default',
         1, 1,
         ab.created_by,
         COALESCE(ab.created_at, '2026-09-01T00:00:00Z'),
         COALESCE(ab.updated_at, '2026-09-01T00:00:00Z'),
         COALESCE(ab.updated_at, '2026-09-01T00:00:00Z')
       FROM assignment_bank_items ab
       LEFT JOIN courses c ON c.id = ab.course_id
       LEFT JOIN departments d ON d.id = c.department_id
       LEFT JOIN users ou ON ou.id = ab.created_by
       WHERE ab.deleted_at IS NULL
       ON CONFLICT DO NOTHING`
    ).run();

    await db.prepare(
      `UPDATE assignment_bank_items SET asset_id = 'ast_ab_' || id WHERE asset_id IS NULL AND deleted_at IS NULL`
    ).run();
  }

  const hasLr = await hasTable(db, 'learning_resources');
  if (hasLr) {
    await db.prepare(
      `INSERT INTO resource_assets (
         id, asset_code, bank_scope, asset_kind, course_id, department_id, owner_user_id,
         legacy_table, legacy_id, title, description, tags_json,
         current_version_number, workflow_status, workflow_config_id, current_approval_level, required_approval_levels,
         created_by, created_at, updated_at, official_published_at
       )
       SELECT
         'ast_res_' || lr.id,
         'RES-' || SUBSTR(UPPER(lr.id), 1, 10),
         COALESCE(lr.bank_scope, 'TEACHING_BANK'),
         CASE WHEN lr.resource_type IN ('VIDEO','PDF','FILE','LINK') THEN lr.resource_type ELSE 'RESOURCE' END,
         c.id,
         d.id,
         ou.id,
         'learning_resources',
         lr.id,
         lr.title,
         COALESCE(lr.description, ''),
         COALESCE(lr.tags_json, '[]'),
         COALESCE(lr.current_version, 1),
         COALESCE(lr.workflow_status, 'OFFICIAL'),
         'wf_teaching_default',
         1, 1,
         lr.created_by,
         COALESCE(lr.created_at, '2026-09-01T00:00:00Z'),
         COALESCE(lr.updated_at, '2026-09-01T00:00:00Z'),
         COALESCE(lr.updated_at, '2026-09-01T00:00:00Z')
       FROM learning_resources lr
       LEFT JOIN courses c ON c.id = lr.course_id
       LEFT JOIN departments d ON d.id = c.department_id
       LEFT JOIN users ou ON ou.id = lr.created_by
       WHERE lr.class_id IS NULL AND lr.deleted_at IS NULL
       ON CONFLICT DO NOTHING`
    ).run();

    await db.prepare(
      `UPDATE learning_resources SET asset_id = 'ast_res_' || id WHERE asset_id IS NULL AND class_id IS NULL AND deleted_at IS NULL`
    ).run();
  }

  // Ensure every resource_asset has at least v1 version BEFORE inserting lesson_resource_links!
  await db.prepare(
    `INSERT INTO resource_asset_versions (
       id, asset_id, version_number, version_label, change_note, workflow_status, created_by, created_at
     )
     SELECT 'av_' || ra.id || '_v1', ra.id, 1, 'v1', 'Khởi tạo phiên bản chuẩn từ dữ liệu hiện hữu', ra.workflow_status, ra.created_by, ra.created_at
     FROM resource_assets ra
     WHERE 1 = 1
     ON CONFLICT DO NOTHING`
  ).run();

  await db.prepare(
    `UPDATE resource_assets
     SET latest_version_id = COALESCE(latest_version_id, 'av_' || id || '_v1'),
         official_version_id = CASE WHEN workflow_status = 'OFFICIAL' THEN COALESCE(official_version_id, 'av_' || id || '_v1') ELSE official_version_id END
     WHERE latest_version_id IS NULL OR (workflow_status = 'OFFICIAL' AND official_version_id IS NULL)`
  ).run();

  if (hasQb) {
    await db.prepare(
      `INSERT INTO lesson_resource_links (
         id, asset_id, asset_version_id, course_id, lesson_id, share_mode, resource_role, usage_type, sort_order, linked_by, linked_at, is_active
       )
       SELECT 'lrl_qb_' || qb.id, ra.id, av.id, c.id, l.id,
              'LINK_USE', CASE WHEN COALESCE(qb.bank_scope, 'TEACHING_BANK') = 'EXAM_BANK' THEN 'ASSESSMENT' ELSE 'PRACTICE' END,
              'MANDATORY', 10, qb.created_by, COALESCE(qb.created_at, '2026-09-01T00:00:00Z'), 1
       FROM question_bank_items qb
       JOIN resource_assets ra ON ra.id = 'ast_qb_' || qb.id
       JOIN resource_asset_versions av ON av.id = 'av_ast_qb_' || qb.id || '_v1'
       JOIN courses c ON c.id = qb.course_id
       JOIN lessons l ON l.id = qb.lesson_id
       WHERE qb.deleted_at IS NULL
       ON CONFLICT DO NOTHING`
    ).run();
  }

  if (hasAb) {
    await db.prepare(
      `INSERT INTO lesson_resource_links (
         id, asset_id, asset_version_id, course_id, lesson_id, share_mode, resource_role, usage_type, sort_order, linked_by, linked_at, is_active
       )
       SELECT 'lrl_ab_' || ab.id, ra.id, av.id, c.id, l.id,
              'LINK_USE', 'ASSIGNMENT', CASE WHEN COALESCE(ab.is_mandatory, 1) = 1 THEN 'MANDATORY' ELSE 'REFERENCE' END,
              20, ab.created_by, COALESCE(ab.created_at, '2026-09-01T00:00:00Z'), 1
       FROM assignment_bank_items ab
       JOIN resource_assets ra ON ra.id = 'ast_ab_' || ab.id
       JOIN resource_asset_versions av ON av.id = 'av_ast_ab_' || ab.id || '_v1'
       JOIN courses c ON c.id = ab.course_id
       JOIN lessons l ON l.id = ab.lesson_id
       WHERE ab.deleted_at IS NULL
       ON CONFLICT DO NOTHING`
    ).run();
  }

  if (hasLr) {
    await db.prepare(
      `INSERT INTO lesson_resource_links (
         id, asset_id, asset_version_id, course_id, lesson_id, share_mode, resource_role, usage_type, sort_order, linked_by, linked_at, is_active
       )
       SELECT 'lrl_res_' || lr.id, ra.id, av.id, c.id, l.id,
              'LINK_USE', 'LEARNING_MATERIAL', COALESCE(lr.usage_type, 'MANDATORY'),
              10, lr.created_by, COALESCE(lr.created_at, '2026-09-01T00:00:00Z'), 1
       FROM learning_resources lr
       JOIN resource_assets ra ON ra.id = 'ast_res_' || lr.id
       JOIN resource_asset_versions av ON av.id = 'av_ast_res_' || lr.id || '_v1'
       JOIN courses c ON c.id = lr.course_id
       JOIN lessons l ON l.id = lr.lesson_id
       WHERE lr.class_id IS NULL AND lr.deleted_at IS NULL
       ON CONFLICT DO NOTHING`
    ).run();
  }

  await db.prepare(
    `INSERT INTO resource_permissions (
       id, asset_id, subject_type, subject_id, permission_role, share_mode, granted_by, is_active, created_at, updated_at
     )
     SELECT 'rp_own_' || ra.id, ra.id, 'USER', ra.owner_user_id, 'OWNER', 'LINK_USE', ra.owner_user_id, 1, ra.created_at, ra.updated_at
     FROM resource_assets ra
     JOIN users u ON u.id = ra.owner_user_id
     WHERE ra.owner_user_id IS NOT NULL AND ra.owner_user_id <> ''
     ON CONFLICT DO NOTHING`
  ).run();
}

/**
 * Migration 030 (SQLite runtime parity): Bảng & cột Chuẩn đầu ra trung tâm đào tạo ngắn hạn.
 * Tuyệt đối KHÔNG tự áp đặt pass_threshold_pct = 70 hay is_required = 1 lên dữ liệu course_clos / curriculum_plos cũ.
 */
async function ensureShortTermOutcomesSchema(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS outcome_groups (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 10,
      is_active INTEGER NOT NULL DEFAULT 1,
      department_id TEXT NULL REFERENCES departments(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_outcome_groups_code ON outcome_groups(UPPER(code));
    CREATE INDEX IF NOT EXISTS idx_outcome_groups_active ON outcome_groups(is_active, sort_order);

    CREATE TABLE IF NOT EXISTS outcome_assessment_links (
      id TEXT PRIMARY KEY,
      course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      course_version_id TEXT NULL REFERENCES course_versions(id) ON DELETE CASCADE,
      outcome_id TEXT NOT NULL REFERENCES course_clos(id) ON DELETE CASCADE,
      source_type TEXT NOT NULL CHECK (source_type IN ('QUESTION', 'ASSIGNMENT', 'EXAM', 'COMPONENT', 'CLASS_ASSIGNMENT', 'CLASS_EXAM')),
      source_id TEXT NOT NULL,
      created_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_outcome_assessment_link
      ON outcome_assessment_links(outcome_id, source_type, source_id);
    CREATE INDEX IF NOT EXISTS idx_oal_course_outcome
      ON outcome_assessment_links(course_id, outcome_id);
    CREATE INDEX IF NOT EXISTS idx_oal_source
      ON outcome_assessment_links(source_type, source_id);

    CREATE TABLE IF NOT EXISTS cohort_outcome_configs (
      id TEXT PRIMARY KEY,
      cohort_id TEXT NOT NULL UNIQUE REFERENCES program_cohorts(id) ON DELETE CASCADE,
      source_curriculum_version_id TEXT NULL REFERENCES curriculum_versions(id) ON DELETE SET NULL,
      program_outcomes_json TEXT NOT NULL DEFAULT '[]',
      subject_outcomes_json TEXT NOT NULL DEFAULT '[]',
      program_subject_links_json TEXT NOT NULL DEFAULT '[]',
      assessment_links_json TEXT NOT NULL DEFAULT '[]',
      synced_at TEXT NOT NULL,
      synced_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_course_outcome_results (
      id TEXT PRIMARY KEY,
      subject_class_id TEXT NOT NULL REFERENCES subject_classes(id) ON DELETE CASCADE,
      cohort_id TEXT NULL REFERENCES program_cohorts(id) ON DELETE SET NULL,
      course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      outcome_id TEXT NOT NULL,
      eval_method TEXT NOT NULL CHECK (eval_method IN ('SCORE', 'INSTRUCTOR')),
      pass_threshold_pct REAL NULL,
      is_required INTEGER NOT NULL DEFAULT 1 CHECK (is_required IN (0, 1)),
      status TEXT NOT NULL DEFAULT 'NOT_EVALUATED'
        CHECK (status IN ('NOT_EVALUATED', 'INSUFFICIENT_DATA', 'PASSED', 'FAILED')),
      computed_pct REAL NULL,
      earned_points REAL NULL,
      max_points REAL NULL,
      manual_status TEXT NULL CHECK (manual_status IS NULL OR manual_status IN ('NOT_EVALUATED', 'PASSED', 'FAILED')),
      instructor_comment TEXT NOT NULL DEFAULT '',
      evidence_url TEXT NOT NULL DEFAULT '',
      evidence_name TEXT NOT NULL DEFAULT '',
      breakdown_json TEXT NOT NULL DEFAULT '[]',
      config_warning TEXT NULL,
      is_finalized INTEGER NOT NULL DEFAULT 0 CHECK (is_finalized IN (0, 1)),
      finalized_status TEXT NULL CHECK (finalized_status IS NULL OR finalized_status IN ('NOT_EVALUATED', 'INSUFFICIENT_DATA', 'PASSED', 'FAILED')),
      finalized_pct REAL NULL,
      has_source_drift INTEGER NOT NULL DEFAULT 0 CHECK (has_source_drift IN (0, 1)),
      drift_detail_json TEXT NULL,
      evaluated_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      evaluated_by_name TEXT NULL,
      evaluated_at TEXT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_student_class_outcome
      ON student_course_outcome_results(subject_class_id, student_id, outcome_id);
    CREATE INDEX IF NOT EXISTS idx_scor_cohort_student
      ON student_course_outcome_results(cohort_id, student_id);
    CREATE INDEX IF NOT EXISTS idx_scor_class
      ON student_course_outcome_results(subject_class_id);

    CREATE TABLE IF NOT EXISTS class_outcome_locks (
      subject_class_id TEXT PRIMARY KEY REFERENCES subject_classes(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'FINALIZED')),
      finalized_at TEXT NULL,
      finalized_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      finalized_by_name TEXT NULL,
      reopen_reason TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS outcome_evaluation_logs (
      id TEXT PRIMARY KEY,
      subject_class_id TEXT NOT NULL REFERENCES subject_classes(id) ON DELETE CASCADE,
      cohort_id TEXT NULL REFERENCES program_cohorts(id) ON DELETE SET NULL,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      outcome_id TEXT NOT NULL,
      action TEXT NOT NULL,
      previous_status TEXT NULL,
      new_status TEXT NOT NULL,
      previous_pct REAL NULL,
      new_pct REAL NULL,
      reason TEXT NOT NULL DEFAULT '',
      actor_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      actor_name TEXT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_oel_class_created
      ON outcome_evaluation_logs(subject_class_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_oel_student_outcome
      ON outcome_evaluation_logs(subject_class_id, student_id, outcome_id, created_at DESC);
  `);

  await addColumn(db, 'course_clos', 'group_id', 'TEXT NULL REFERENCES outcome_groups(id) ON DELETE SET NULL');
  await addColumn(db, 'course_clos', 'eval_method', "TEXT NULL CHECK (eval_method IS NULL OR eval_method IN ('SCORE', 'INSTRUCTOR'))");
  await addColumn(db, 'course_clos', 'pass_threshold_pct', 'REAL NULL CHECK (pass_threshold_pct IS NULL OR (pass_threshold_pct >= 0 AND pass_threshold_pct <= 100))');
  await addColumn(db, 'course_clos', 'is_required', 'INTEGER NULL CHECK (is_required IS NULL OR is_required IN (0, 1))');
  await addColumn(db, 'course_clos', 'status', "TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE'))");

  await addColumn(db, 'curriculum_plos', 'group_id', 'TEXT NULL REFERENCES outcome_groups(id) ON DELETE SET NULL');
  await addColumn(db, 'curriculum_plos', 'aggregation_rule', "TEXT NULL CHECK (aggregation_rule IS NULL OR aggregation_rule IN ('ALL', 'ANY'))");
  await addColumn(db, 'curriculum_plos', 'is_required', 'INTEGER NULL CHECK (is_required IS NULL OR is_required IN (0, 1))');
  await addColumn(db, 'curriculum_plos', 'status', "TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE'))");

  await addColumn(db, 'courses', 'outcome_seq_counter', 'INTEGER NOT NULL DEFAULT 0');
  await addColumn(db, 'curricula', 'program_outcome_seq_counter', 'INTEGER NOT NULL DEFAULT 0');

  await db.prepare(
    `INSERT INTO outcome_groups (id, code, name, description, sort_order, is_active, department_id, created_at, updated_at)
     VALUES
       ('ogr_knowledge', 'KIEN_THUC', 'Kiến thức', 'Nhóm chuẩn đầu ra về kiến thức chuyên môn', 10, 1, NULL, '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z'),
       ('ogr_skills', 'KY_NANG', 'Kỹ năng', 'Nhóm chuẩn đầu ra về kỹ năng thực hành & ứng dụng', 20, 1, NULL, '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z'),
       ('ogr_attitude', 'THAI_DO', 'Thái độ', 'Nhóm chuẩn đầu ra về thái độ, tác phong & đạo đức nghề nghiệp', 30, 1, NULL, '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z'),
       ('ogr_competency', 'NANG_LUC', 'Năng lực', 'Nhóm chuẩn đầu ra về năng lực tự chủ & giải quyết vấn đề', 40, 1, NULL, '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z')
     ON CONFLICT (id) DO NOTHING`
  ).run();

  // Safe counter backfill for existing courses & curricula (highest numeric suffix OR count)
  const cloRows = await db.prepare('SELECT course_id, course_version_id, code FROM course_clos').all();
  const maxByCourse = new Map();
  const cntByCourse = new Map();
  for (const r of cloRows) {
    if (!r.course_version_id) cntByCourse.set(r.course_id, (cntByCourse.get(r.course_id) || 0) + 1);
    const m = String(r.code || '').match(/(\d+)$/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n)) maxByCourse.set(r.course_id, Math.max(maxByCourse.get(r.course_id) || 0, n));
    }
  }
  const coursesToSync = await db.prepare('SELECT id, outcome_seq_counter FROM courses').all();
  for (const c of coursesToSync) {
    const target = Math.max(Number(c.outcome_seq_counter || 0), maxByCourse.get(c.id) || 0, cntByCourse.get(c.id) || 0);
    if (target > Number(c.outcome_seq_counter || 0)) {
      await db.prepare('UPDATE courses SET outcome_seq_counter = ? WHERE id = ?').run(target, c.id);
    }
  }

  const ploRows = await db.prepare('SELECT curriculum_id, curriculum_version_id, code FROM curriculum_plos').all();
  const maxByCurr = new Map();
  const cntByCurr = new Map();
  for (const r of ploRows) {
    if (!r.curriculum_version_id) cntByCurr.set(r.curriculum_id, (cntByCurr.get(r.curriculum_id) || 0) + 1);
    const m = String(r.code || '').match(/(\d+)$/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n)) maxByCurr.set(r.curriculum_id, Math.max(maxByCurr.get(r.curriculum_id) || 0, n));
    }
  }
  const currsToSync = await db.prepare('SELECT id, program_outcome_seq_counter FROM curricula').all();
  for (const cu of currsToSync) {
    const target = Math.max(Number(cu.program_outcome_seq_counter || 0), maxByCurr.get(cu.id) || 0, cntByCurr.get(cu.id) || 0);
    if (target > Number(cu.program_outcome_seq_counter || 0)) {
      await db.prepare('UPDATE curricula SET program_outcome_seq_counter = ? WHERE id = ?').run(target, cu.id);
    }
  }

  // Backfill legacy clo_id on questions & assignments into outcome_assessment_links (only valid course_clos FK targets)
  if (await hasTable(db, 'question_bank_items')) {
    await db.prepare(
      `INSERT INTO outcome_assessment_links (id, course_id, course_version_id, outcome_id, source_type, source_id, created_by, created_at)
       SELECT 'oal_qb_' || qb.id, qb.course_id, NULL, qb.clo_id, 'QUESTION', qb.id, qb.created_by, COALESCE(qb.updated_at, qb.created_at, '2026-09-01T00:00:00Z')
       FROM question_bank_items qb
       JOIN course_clos cc ON cc.id = qb.clo_id
       WHERE qb.clo_id IS NOT NULL AND qb.clo_id <> '' AND qb.course_id IS NOT NULL AND qb.deleted_at IS NULL
       ON CONFLICT DO NOTHING`
    ).run();
  }
  if (await hasTable(db, 'assignment_bank_items')) {
    await db.prepare(
      `INSERT INTO outcome_assessment_links (id, course_id, course_version_id, outcome_id, source_type, source_id, created_by, created_at)
       SELECT 'oal_ab_' || ab.id, ab.course_id, NULL, ab.clo_id, 'ASSIGNMENT', ab.id, ab.created_by, COALESCE(ab.updated_at, ab.created_at, '2026-09-01T00:00:00Z')
       FROM assignment_bank_items ab
       JOIN course_clos cc ON cc.id = ab.clo_id
       WHERE ab.clo_id IS NOT NULL AND ab.clo_id <> '' AND ab.course_id IS NOT NULL AND ab.deleted_at IS NULL
       ON CONFLICT DO NOTHING`
    ).run();
  }

  await ensureLearningIntelligenceSchema(db);
}

export async function ensureLearningIntelligenceSchema(db) {
  if (db.isPg) return;
  await db.exec(`
    CREATE TABLE IF NOT EXISTS knowledge_taxonomies (
      id TEXT PRIMARY KEY,
      deployment_key TEXT NOT NULL DEFAULT 'default',
      tenant_key TEXT NOT NULL DEFAULT 'default',
      code TEXT NOT NULL,
      version_number INTEGER NOT NULL DEFAULT 1,
      version_label TEXT NOT NULL DEFAULT '1.0',
      domain_code TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      taxonomy_kind TEXT NOT NULL DEFAULT 'SYSTEM' CHECK (taxonomy_kind IN ('SYSTEM', 'CUSTOM')),
      status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'DEPRECATED', 'ARCHIVED')),
      previous_taxonomy_id TEXT NULL REFERENCES knowledge_taxonomies(id) ON DELETE SET NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      published_at TEXT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_knowledge_taxonomies_ver
      ON knowledge_taxonomies(deployment_key, tenant_key, code, version_label);
    CREATE INDEX IF NOT EXISTS idx_knowledge_taxonomies_domain
      ON knowledge_taxonomies(deployment_key, tenant_key, domain_code, status);

    CREATE TABLE IF NOT EXISTS knowledge_components (
      id TEXT PRIMARY KEY,
      taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE CASCADE,
      stable_key TEXT NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      display_name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      parent_id TEXT NULL REFERENCES knowledge_components(id) ON DELETE SET NULL,
      kc_kind TEXT NOT NULL DEFAULT 'SKILL' CHECK (kc_kind IN ('GROUP', 'THEORY', 'SKILL', 'PRACTICAL', 'APPLICATION')),
      level_depth INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 10,
      is_assessable INTEGER NOT NULL DEFAULT 1 CHECK (is_assessable IN (0, 1)),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_kc_taxonomy_stable
      ON knowledge_components(taxonomy_id, stable_key);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_kc_taxonomy_code
      ON knowledge_components(taxonomy_id, code);
    CREATE INDEX IF NOT EXISTS idx_kc_taxonomy_parent
      ON knowledge_components(taxonomy_id, parent_id, sort_order);

    CREATE TABLE IF NOT EXISTS knowledge_relations (
      id TEXT PRIMARY KEY,
      taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE CASCADE,
      from_kc_id TEXT NOT NULL REFERENCES knowledge_components(id) ON DELETE CASCADE,
      relation_type TEXT NOT NULL CHECK (relation_type IN ('PREREQUISITE', 'RELATED', 'EQUIVALENT', 'PART_OF', 'SUPPORTS_OUTCOME')),
      to_kc_id TEXT NULL REFERENCES knowledge_components(id) ON DELETE CASCADE,
      target_outcome_id TEXT NULL REFERENCES course_clos(id) ON DELETE CASCADE,
      weight REAL NOT NULL DEFAULT 1,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_krel_from
      ON knowledge_relations(taxonomy_id, from_kc_id);
    CREATE INDEX IF NOT EXISTS idx_krel_outcome
      ON knowledge_relations(target_outcome_id);

    CREATE TABLE IF NOT EXISTS mastery_profiles (
      id TEXT PRIMARY KEY,
      deployment_key TEXT NOT NULL DEFAULT 'default',
      owner_tenant_key TEXT NOT NULL DEFAULT 'default',
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      domain_code TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      profile_kind TEXT NOT NULL DEFAULT 'SYSTEM' CHECK (profile_kind IN ('SYSTEM', 'CUSTOM')),
      distribution_scope TEXT NOT NULL DEFAULT 'ALL_TENANTS' CHECK (distribution_scope IN ('ALL_TENANTS', 'ENTITLED_ONLY', 'OWNER_ONLY')),
      status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'RESEARCH', 'PUBLISHED', 'DEPRECATED', 'ARCHIVED')),
      latest_version_id TEXT NULL,
      published_version_id TEXT NULL,
      created_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_mastery_profiles_code
      ON mastery_profiles(deployment_key, owner_tenant_key, code);
    CREATE INDEX IF NOT EXISTS idx_mastery_profiles_domain
      ON mastery_profiles(deployment_key, domain_code, status);

    CREATE TABLE IF NOT EXISTS mastery_profile_versions (
      id TEXT PRIMARY KEY,
      profile_id TEXT NOT NULL REFERENCES mastery_profiles(id) ON DELETE CASCADE,
      version_number INTEGER NOT NULL DEFAULT 1,
      version_label TEXT NOT NULL DEFAULT '1.0',
      status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'RESEARCH', 'PUBLISHED', 'DEPRECATED', 'ARCHIVED')),
      taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE RESTRICT,
      taxonomy_version_label TEXT NOT NULL DEFAULT '1.0',
      included_kc_stable_keys_json TEXT NOT NULL DEFAULT '[]',
      dimensions_schema_json TEXT NOT NULL DEFAULT '[]',
      evidence_policy_json TEXT NOT NULL DEFAULT '{}',
      mastery_policy_json TEXT NOT NULL DEFAULT '{}',
      aggregation_policy_json TEXT NOT NULL DEFAULT '{}',
      recommendation_policy_json TEXT NOT NULL DEFAULT '{}',
      display_config_json TEXT NOT NULL DEFAULT '{}',
      compatible_providers_json TEXT NOT NULL DEFAULT '["EVIDENCE","BKT"]',
      default_provider_code TEXT NOT NULL DEFAULT 'BKT',
      changelog_note TEXT NOT NULL DEFAULT '',
      published_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      published_at TEXT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_mpv_num
      ON mastery_profile_versions(profile_id, version_number);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_mpv_label
      ON mastery_profile_versions(profile_id, version_label);

    CREATE TABLE IF NOT EXISTS mastery_profile_entitlements (
      id TEXT PRIMARY KEY,
      deployment_key TEXT NOT NULL DEFAULT 'default',
      tenant_key TEXT NOT NULL DEFAULT 'default',
      profile_id TEXT NOT NULL REFERENCES mastery_profiles(id) ON DELETE CASCADE,
      entitlement_status TEXT NOT NULL DEFAULT 'GRANTED' CHECK (entitlement_status IN ('GRANTED', 'SUSPENDED', 'REVOKED')),
      allow_custom_policy_override INTEGER NOT NULL DEFAULT 1 CHECK (allow_custom_policy_override IN (0, 1)),
      notes TEXT NOT NULL DEFAULT '',
      granted_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_mpe_tenant_profile
      ON mastery_profile_entitlements(deployment_key, tenant_key, profile_id);

    CREATE TABLE IF NOT EXISTS mastery_config_bindings (
      id TEXT PRIMARY KEY,
      deployment_key TEXT NOT NULL DEFAULT 'default',
      tenant_key TEXT NOT NULL DEFAULT 'default',
      scope_type TEXT NOT NULL CHECK (scope_type IN ('SYSTEM', 'TENANT', 'CURRICULUM', 'COURSE', 'CLASS')),
      scope_id TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'INHERIT' CHECK (mode IN ('INHERIT', 'CUSTOM', 'DISABLED')),
      enabled INTEGER NULL CHECK (enabled IS NULL OR enabled IN (0, 1)),
      emergency_disabled INTEGER NOT NULL DEFAULT 0 CHECK (emergency_disabled IN (0, 1)),
      mandatory_locks_json TEXT NOT NULL DEFAULT '{}',
      profile_id TEXT NULL REFERENCES mastery_profiles(id) ON DELETE SET NULL,
      profile_version_id TEXT NULL REFERENCES mastery_profile_versions(id) ON DELETE SET NULL,
      enabled_kc_stable_keys_json TEXT NOT NULL DEFAULT '[]',
      evidence_sources_json TEXT NOT NULL DEFAULT '[]',
      enable_diagnostic INTEGER NULL CHECK (enable_diagnostic IS NULL OR enable_diagnostic IN (0, 1)),
      enable_recommendations INTEGER NULL CHECK (enable_recommendations IS NULL OR enable_recommendations IN (0, 1)),
      enable_student_view INTEGER NULL CHECK (enable_student_view IS NULL OR enable_student_view IN (0, 1)),
      updated_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_mcb_scope
      ON mastery_config_bindings(deployment_key, tenant_key, scope_type, scope_id);
    CREATE INDEX IF NOT EXISTS idx_mcb_profile
      ON mastery_config_bindings(profile_id, profile_version_id);

    CREATE TABLE IF NOT EXISTS class_li_config_snapshots (
      id TEXT PRIMARY KEY,
      deployment_key TEXT NOT NULL DEFAULT 'default',
      tenant_key TEXT NOT NULL DEFAULT 'default',
      subject_class_id TEXT NOT NULL REFERENCES subject_classes(id) ON DELETE CASCADE,
      cohort_id TEXT NULL,
      curriculum_id TEXT NULL,
      curriculum_version_id TEXT NULL,
      course_id TEXT NOT NULL,
      course_version_id TEXT NULL,
      snapshot_number INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
      profile_id TEXT NULL REFERENCES mastery_profiles(id) ON DELETE SET NULL,
      profile_version_id TEXT NULL REFERENCES mastery_profile_versions(id) ON DELETE SET NULL,
      taxonomy_id TEXT NULL REFERENCES knowledge_taxonomies(id) ON DELETE SET NULL,
      taxonomy_version_label TEXT NULL,
      effective_config_json TEXT NOT NULL DEFAULT '{}',
      provenance_json TEXT NOT NULL DEFAULT '{}',
      upgraded_from_snapshot_id TEXT NULL REFERENCES class_li_config_snapshots(id) ON DELETE SET NULL,
      upgrade_reason TEXT NOT NULL DEFAULT '',
      created_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      pinned_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_class_li_snap_num
      ON class_li_config_snapshots(subject_class_id, snapshot_number);
    CREATE INDEX IF NOT EXISTS idx_class_li_snap_active
      ON class_li_config_snapshots(subject_class_id, is_active);

    CREATE TABLE IF NOT EXISTS knowledge_mappings (
      id TEXT PRIMARY KEY,
      deployment_key TEXT NOT NULL DEFAULT 'default',
      tenant_key TEXT NOT NULL DEFAULT 'default',
      course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      profile_id TEXT NOT NULL REFERENCES mastery_profiles(id) ON DELETE CASCADE,
      profile_version_id TEXT NOT NULL REFERENCES mastery_profile_versions(id) ON DELETE CASCADE,
      taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK (target_type IN ('QUESTION', 'QUESTION_CHILD', 'LESSON')),
      target_id TEXT NOT NULL,
      child_question_id TEXT NOT NULL DEFAULT '',
      target_content_version INTEGER NOT NULL DEFAULT 1,
      primary_kc_id TEXT NOT NULL REFERENCES knowledge_components(id) ON DELETE RESTRICT,
      primary_kc_stable_key TEXT NOT NULL,
      related_kc_ids_json TEXT NOT NULL DEFAULT '[]',
      related_kc_stable_keys_json TEXT NOT NULL DEFAULT '[]',
      dimensions_json TEXT NOT NULL DEFAULT '{}',
      mapping_version INTEGER NOT NULL DEFAULT 1,
      mapping_source TEXT NOT NULL DEFAULT 'MANUAL' CHECK (mapping_source IN ('MANUAL', 'BULK', 'IMPORT', 'CLONE')),
      confirmation_status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (confirmation_status IN ('CONFIRMED', 'UNCONFIRMED')),
      confirmed_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      confirmed_at TEXT NULL,
      created_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_km_target
      ON knowledge_mappings(deployment_key, tenant_key, course_id, profile_version_id, target_type, target_id, child_question_id);
    CREATE INDEX IF NOT EXISTS idx_km_course_target
      ON knowledge_mappings(course_id, target_type, target_id);
    CREATE INDEX IF NOT EXISTS idx_km_primary_kc
      ON knowledge_mappings(primary_kc_id);

    CREATE TABLE IF NOT EXISTS learning_interactions (
      id TEXT PRIMARY KEY,
      schema_version INTEGER NOT NULL DEFAULT 1,
      deployment_key TEXT NOT NULL DEFAULT 'default',
      tenant_key TEXT NOT NULL DEFAULT 'default',
      idempotency_key TEXT NOT NULL UNIQUE,
      root_interaction_id TEXT NOT NULL,
      supersedes_interaction_id TEXT NULL,
      superseded_by_interaction_id TEXT NULL,
      grading_revision INTEGER NOT NULL DEFAULT 1,
      is_effective_revision INTEGER NOT NULL DEFAULT 1 CHECK (is_effective_revision IN (0, 1)),
      revision_reason TEXT NOT NULL DEFAULT '',
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      department_id TEXT NULL,
      cohort_id TEXT NULL,
      curriculum_id TEXT NULL,
      curriculum_version_id TEXT NULL,
      course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      course_version_id TEXT NULL,
      subject_class_id TEXT NULL REFERENCES subject_classes(id) ON DELETE SET NULL,
      class_config_snapshot_id TEXT NULL REFERENCES class_li_config_snapshots(id) ON DELETE SET NULL,
      profile_id TEXT NOT NULL REFERENCES mastery_profiles(id) ON DELETE RESTRICT,
      profile_version_id TEXT NOT NULL REFERENCES mastery_profile_versions(id) ON DELETE RESTRICT,
      taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE RESTRICT,
      source_type TEXT NOT NULL CHECK (source_type IN ('LESSON_QUIZ', 'VIDEO_QUIZ', 'ASSIGNMENT', 'EXAM', 'DIAGNOSTIC', 'ADAPTIVE_PRACTICE', 'INSTRUCTOR_OBSERVATION')),
      assessment_id TEXT NOT NULL,
      attempt_id TEXT NOT NULL,
      attempt_number INTEGER NOT NULL DEFAULT 1,
      question_id TEXT NOT NULL,
      bank_question_id TEXT NULL,
      question_version INTEGER NULL,
      bundle_id TEXT NULL,
      child_question_id TEXT NULL,
      content_snapshot_id TEXT NULL,
      mapping_status TEXT NOT NULL DEFAULT 'MAPPED' CHECK (mapping_status IN ('MAPPED', 'UNMAPPED')),
      primary_kc_id TEXT NULL REFERENCES knowledge_components(id) ON DELETE SET NULL,
      primary_kc_stable_key TEXT NULL,
      related_kc_ids_json TEXT NOT NULL DEFAULT '[]',
      mapping_version INTEGER NULL,
      mapping_snapshot_json TEXT NOT NULL DEFAULT '{}',
      dimensions_json TEXT NOT NULL DEFAULT '{}',
      evidence_type TEXT NOT NULL DEFAULT 'BINARY' CHECK (evidence_type IN ('BINARY', 'SCORE', 'RUBRIC', 'OBSERVATION', 'PRACTICAL', 'PERFORMANCE')),
      response_status TEXT NOT NULL DEFAULT 'ANSWERED' CHECK (response_status IN ('ANSWERED', 'SKIPPED')),
      grading_status TEXT NOT NULL DEFAULT 'GRADED' CHECK (grading_status IN ('GRADED', 'UNGRADED', 'INVALIDATED', 'SUPERSEDED')),
      policy_eligibility TEXT NOT NULL DEFAULT 'ELIGIBLE' CHECK (policy_eligibility IN (
        'ELIGIBLE',
        'EXCLUDED_UNGRADED',
        'EXCLUDED_SKIPPED',
        'EXCLUDED_UNMAPPED',
        'EXCLUDED_REVEALED',
        'EXCLUDED_RETRY',
        'EXCLUDED_HINT',
        'EXCLUDED_SOURCE',
        'SUPERSEDED',
        'INVALIDATED'
      )),
      is_correct INTEGER NULL CHECK (is_correct IS NULL OR is_correct IN (0, 1)),
      earned_points REAL NULL,
      max_points REAL NULL,
      rubric_results_json TEXT NULL,
      difficulty TEXT NULL,
      bloom_level TEXT NULL,
      response_time_ms INTEGER NULL,
      answer_revealed INTEGER NOT NULL DEFAULT 0 CHECK (answer_revealed IN (0, 1)),
      hint_count INTEGER NULL,
      sequence_index INTEGER NULL,
      sequence_source TEXT NOT NULL DEFAULT 'REALTIME_SUBMIT' CHECK (sequence_source IN ('REALTIME_SUBMIT', 'QUIZ_ITEM_ORDER', 'EXAM_QUESTION_ORDER', 'ASSIGNMENT_ITEM_ORDER')),
      data_origin TEXT NOT NULL DEFAULT 'LIVE' CHECK (data_origin IN ('LIVE', 'SYNTHETIC', 'RESEARCH')),
      occurred_at TEXT NOT NULL,
      recorded_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_li_student_profile
      ON learning_interactions(deployment_key, tenant_key, student_id, profile_id, is_effective_revision, occurred_at);
    CREATE INDEX IF NOT EXISTS idx_li_class_attempt
      ON learning_interactions(subject_class_id, source_type, assessment_id, attempt_id);
    CREATE INDEX IF NOT EXISTS idx_li_course_unmapped
      ON learning_interactions(course_id, mapping_status, bank_question_id);
    CREATE INDEX IF NOT EXISTS idx_li_root_rev
      ON learning_interactions(root_interaction_id, grading_revision);

    CREATE TABLE IF NOT EXISTS mastery_processing_jobs (
      id TEXT PRIMARY KEY,
      deployment_key TEXT NOT NULL DEFAULT 'default',
      tenant_key TEXT NOT NULL DEFAULT 'default',
      idempotency_key TEXT NOT NULL UNIQUE,
      job_type TEXT NOT NULL CHECK (job_type IN ('INTERACTION_CAPTURED', 'REVISION_INVALIDATION', 'REPLAY_STUDENT', 'BACKFILL_APPLIED')),
      sequence_key TEXT NOT NULL,
      student_id TEXT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject_class_id TEXT NULL,
      profile_id TEXT NULL REFERENCES mastery_profiles(id) ON DELETE CASCADE,
      profile_version_id TEXT NULL,
      interaction_id TEXT NULL REFERENCES learning_interactions(id) ON DELETE CASCADE,
      payload_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'LEASED', 'COMPLETED', 'RETRY_WAIT', 'DEAD_LETTER')),
      lease_owner TEXT NULL,
      leased_until TEXT NULL,
      attempt_count INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      next_run_at TEXT NOT NULL,
      last_error_code TEXT NULL,
      last_error_message TEXT NULL,
      processed_at TEXT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_mpj_status_next
      ON mastery_processing_jobs(deployment_key, tenant_key, status, next_run_at);
    CREATE INDEX IF NOT EXISTS idx_mpj_seq_fifo
      ON mastery_processing_jobs(sequence_key, created_at, id);

    CREATE TABLE IF NOT EXISTS mastery_model_versions (
      id TEXT PRIMARY KEY,
      deployment_key TEXT NOT NULL DEFAULT 'default',
      owner_tenant_key TEXT NOT NULL DEFAULT 'default',
      provider_code TEXT NOT NULL CHECK (provider_code IN ('EVIDENCE', 'BKT', 'DKT', 'EXTERNAL')),
      model_code TEXT NOT NULL,
      version_number INTEGER NOT NULL DEFAULT 1,
      version_label TEXT NOT NULL DEFAULT '1.0',
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      profile_id TEXT NOT NULL REFERENCES mastery_profiles(id) ON DELETE CASCADE,
      compatible_profile_version_ids_json TEXT NOT NULL DEFAULT '[]',
      taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE RESTRICT,
      supported_kc_stable_keys_json TEXT NOT NULL DEFAULT '[]',
      supported_evidence_types_json TEXT NOT NULL DEFAULT '["BINARY"]',
      output_metric_type TEXT NOT NULL CHECK (output_metric_type IN ('MASTERY_PROBABILITY', 'OBSERVED_SCORE', 'PREDICTED_CORRECTNESS', 'RUBRIC_LEVEL')),
      parameters_json TEXT NOT NULL DEFAULT '{}',
      is_calibrated INTEGER NOT NULL DEFAULT 0 CHECK (is_calibrated IN (0, 1)),
      approval_status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (approval_status IN ('DRAFT', 'RESEARCH', 'APPROVED', 'DEPRECATED', 'ARCHIVED')),
      license_scope TEXT NOT NULL DEFAULT 'INTERNAL_PROPRIETARY' CHECK (license_scope IN ('INTERNAL_PROPRIETARY', 'RESEARCH_NON_COMMERCIAL', 'COMMERCIAL_APPROVED')),
      allow_production INTEGER NOT NULL DEFAULT 0 CHECK (allow_production IN (0, 1)),
      is_default_for_profile INTEGER NOT NULL DEFAULT 0 CHECK (is_default_for_profile IN (0, 1)),
      artifact_uri TEXT NULL,
      evaluation_summary_json TEXT NOT NULL DEFAULT '{}',
      created_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      approved_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      approved_at TEXT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_mmv_code_ver
      ON mastery_model_versions(deployment_key, owner_tenant_key, profile_id, provider_code, model_code, version_label);
    CREATE INDEX IF NOT EXISTS idx_mmv_profile_status
      ON mastery_model_versions(deployment_key, profile_id, provider_code, approval_status, allow_production);

    CREATE TABLE IF NOT EXISTS student_model_states (
      id TEXT PRIMARY KEY,
      deployment_key TEXT NOT NULL DEFAULT 'default',
      tenant_key TEXT NOT NULL DEFAULT 'default',
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      profile_id TEXT NOT NULL REFERENCES mastery_profiles(id) ON DELETE CASCADE,
      profile_version_id TEXT NOT NULL REFERENCES mastery_profile_versions(id) ON DELETE RESTRICT,
      taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE RESTRICT,
      provider_code TEXT NOT NULL,
      model_version_id TEXT NOT NULL REFERENCES mastery_model_versions(id) ON DELETE CASCADE,
      state_json TEXT NOT NULL DEFAULT '{}',
      dimension_stats_json TEXT NOT NULL DEFAULT '{}',
      processed_interactions_count INTEGER NOT NULL DEFAULT 0,
      eligible_interactions_count INTEGER NOT NULL DEFAULT 0,
      last_interaction_id TEXT NULL REFERENCES learning_interactions(id) ON DELETE SET NULL,
      last_occurred_at TEXT NULL,
      needs_replay INTEGER NOT NULL DEFAULT 0 CHECK (needs_replay IN (0, 1)),
      last_replayed_at TEXT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_sms_student_model
      ON student_model_states(deployment_key, tenant_key, student_id, profile_id, model_version_id);
    CREATE INDEX IF NOT EXISTS idx_sms_profile
      ON student_model_states(deployment_key, tenant_key, profile_id, needs_replay);

    CREATE TABLE IF NOT EXISTS student_mastery_states (
      id TEXT PRIMARY KEY,
      deployment_key TEXT NOT NULL DEFAULT 'default',
      tenant_key TEXT NOT NULL DEFAULT 'default',
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      profile_id TEXT NOT NULL REFERENCES mastery_profiles(id) ON DELETE CASCADE,
      profile_version_id TEXT NOT NULL REFERENCES mastery_profile_versions(id) ON DELETE RESTRICT,
      taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE RESTRICT,
      kc_id TEXT NOT NULL REFERENCES knowledge_components(id) ON DELETE CASCADE,
      kc_stable_key TEXT NOT NULL,
      provider_code TEXT NOT NULL,
      model_version_id TEXT NOT NULL REFERENCES mastery_model_versions(id) ON DELETE CASCADE,
      metric_type TEXT NOT NULL CHECK (metric_type IN ('MASTERY_PROBABILITY', 'OBSERVED_SCORE', 'PREDICTED_CORRECTNESS', 'RUBRIC_LEVEL')),
      metric_value REAL NULL,
      prediction_status TEXT NOT NULL DEFAULT 'NO_EVIDENCE' CHECK (prediction_status IN ('NO_EVIDENCE', 'PRELIMINARY', 'CONFIDENT')),
      mastery_level_code TEXT NOT NULL DEFAULT 'INSUFFICIENT_DATA' CHECK (mastery_level_code IN ('INSUFFICIENT_DATA', 'NOT_MASTERED', 'DEVELOPING', 'BASIC', 'PROFICIENT', 'ADVANCED')),
      preliminary_level_code TEXT NULL,
      eligible_evidence_count INTEGER NOT NULL DEFAULT 0,
      correct_evidence_count INTEGER NOT NULL DEFAULT 0,
      total_interactions_count INTEGER NOT NULL DEFAULT 0,
      observed_score_ratio REAL NULL,
      secondary_diagnostics_json TEXT NOT NULL DEFAULT '{}',
      last_interaction_id TEXT NULL REFERENCES learning_interactions(id) ON DELETE SET NULL,
      last_subject_class_id TEXT NULL REFERENCES subject_classes(id) ON DELETE SET NULL,
      last_occurred_at TEXT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_smast_student_kc_model
      ON student_mastery_states(deployment_key, tenant_key, student_id, profile_id, model_version_id, kc_stable_key);
    CREATE INDEX IF NOT EXISTS idx_smast_profile_kc
      ON student_mastery_states(deployment_key, tenant_key, profile_id, provider_code, kc_stable_key);
    CREATE INDEX IF NOT EXISTS idx_smast_last_class
      ON student_mastery_states(last_subject_class_id, student_id);

    CREATE TABLE IF NOT EXISTS adaptive_practice_sessions (
      id TEXT PRIMARY KEY,
      deployment_key TEXT NOT NULL DEFAULT 'default',
      tenant_key TEXT NOT NULL DEFAULT 'default',
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject_class_id TEXT NOT NULL REFERENCES subject_classes(id) ON DELETE CASCADE,
      course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      class_config_snapshot_id TEXT NULL REFERENCES class_li_config_snapshots(id) ON DELETE SET NULL,
      profile_id TEXT NOT NULL REFERENCES mastery_profiles(id) ON DELETE RESTRICT,
      profile_version_id TEXT NOT NULL REFERENCES mastery_profile_versions(id) ON DELETE RESTRICT,
      taxonomy_id TEXT NOT NULL REFERENCES knowledge_taxonomies(id) ON DELETE RESTRICT,
      session_kind TEXT NOT NULL CHECK (session_kind IN ('DIAGNOSTIC', 'PRACTICE')),
      status TEXT NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS', 'COMPLETED', 'ABANDONED')),
      title TEXT NOT NULL,
      target_kc_stable_keys_json TEXT NOT NULL DEFAULT '[]',
      target_dimension_json TEXT NOT NULL DEFAULT '{}',
      difficulty_strategy TEXT NOT NULL DEFAULT 'TARGET_ZONE',
      total_items INTEGER NOT NULL DEFAULT 0,
      answered_items INTEGER NOT NULL DEFAULT 0,
      correct_items INTEGER NOT NULL DEFAULT 0,
      earned_points REAL NOT NULL DEFAULT 0,
      max_points REAL NOT NULL DEFAULT 0,
      baseline_summary_json TEXT NOT NULL DEFAULT '{}',
      result_summary_json TEXT NOT NULL DEFAULT '{}',
      started_at TEXT NOT NULL,
      completed_at TEXT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_aps_student_class
      ON adaptive_practice_sessions(deployment_key, tenant_key, student_id, subject_class_id, session_kind, status, started_at);
    CREATE INDEX IF NOT EXISTS idx_aps_class_status
      ON adaptive_practice_sessions(subject_class_id, session_kind, status);

    CREATE TABLE IF NOT EXISTS adaptive_practice_session_items (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES adaptive_practice_sessions(id) ON DELETE CASCADE,
      item_order INTEGER NOT NULL,
      bank_question_id TEXT NOT NULL,
      question_version INTEGER NOT NULL DEFAULT 1,
      question_type TEXT NOT NULL,
      difficulty TEXT NULL,
      primary_kc_id TEXT NULL REFERENCES knowledge_components(id) ON DELETE SET NULL,
      primary_kc_stable_key TEXT NULL,
      dimensions_json TEXT NOT NULL DEFAULT '{}',
      selection_reason TEXT NOT NULL DEFAULT '',
      target_difficulty TEXT NULL,
      prior_answer_revealed INTEGER NOT NULL DEFAULT 0 CHECK (prior_answer_revealed IN (0, 1)),
      question_snapshot_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SUBMITTED', 'SKIPPED')),
      response_json TEXT NULL,
      grade_json TEXT NULL,
      is_correct INTEGER NULL CHECK (is_correct IS NULL OR is_correct IN (0, 1)),
      earned_points REAL NULL,
      max_points REAL NOT NULL DEFAULT 1,
      response_time_ms INTEGER NULL,
      answer_revealed INTEGER NOT NULL DEFAULT 0 CHECK (answer_revealed IN (0, 1)),
      submitted_at TEXT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_apsi_session_order
      ON adaptive_practice_session_items(session_id, item_order);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_apsi_session_bank_q
      ON adaptive_practice_session_items(session_id, bank_question_id);
    CREATE INDEX IF NOT EXISTS idx_apsi_bank_q
      ON adaptive_practice_session_items(bank_question_id, answer_revealed);
  `);
}

export async function clearTrainingLifecycleData(db) {
  await db.exec(`
    DELETE FROM adaptive_practice_session_items;
    DELETE FROM adaptive_practice_sessions;
    DELETE FROM student_mastery_states;
    DELETE FROM student_model_states;
    DELETE FROM mastery_model_versions;
    DELETE FROM mastery_processing_jobs;
    DELETE FROM learning_interactions;
    DELETE FROM knowledge_mappings;
    DELETE FROM class_li_config_snapshots;
    DELETE FROM mastery_config_bindings;
    DELETE FROM mastery_profile_entitlements;
    DELETE FROM mastery_profile_versions;
    DELETE FROM mastery_profiles;
    DELETE FROM knowledge_relations;
    DELETE FROM knowledge_components;
    DELETE FROM knowledge_taxonomies;
    DELETE FROM outcome_evaluation_logs;
    DELETE FROM class_outcome_locks;
    DELETE FROM student_course_outcome_results;
    DELETE FROM cohort_outcome_configs;
    DELETE FROM outcome_assessment_links;
    DELETE FROM course_exam_templates;
    DELETE FROM exam_paper_set_questions;
    DELETE FROM exam_paper_sets;
    DELETE FROM exam_blueprints;
    DELETE FROM resource_workflow_logs;
    DELETE FROM resource_permissions;
    DELETE FROM lesson_resource_links;
    DELETE FROM resource_asset_versions;
    DELETE FROM resource_assets;
    DELETE FROM workflow_configs;
    DELETE FROM plo_clo_mappings;
    DELETE FROM curriculum_plos;
    DELETE FROM course_clos;
    DELETE FROM course_ownership_transfers;
    DELETE FROM course_department_relations;
    DELETE FROM department_memberships;
    DELETE FROM teaching_timesheet_items;
    DELETE FROM teaching_timesheets;
    DELETE FROM instructor_quotas;
    DELETE FROM session_lessons;
    DELETE FROM instructor_availabilities;
    DELETE FROM academic_holidays;
    DELETE FROM shift_presets;
    DELETE FROM classrooms;
    DELETE FROM campuses;
    DELETE FROM certificate_templates;
    DELETE FROM curriculum_versions;
    DELETE FROM session_plan_items;
    DELETE FROM curriculum_service_fees;
    DELETE FROM curriculum_stages;
    DELETE FROM course_assessment_components;
    DELETE FROM course_prerequisites;
    DELETE FROM app_meta WHERE key = '${TRAINING_LIFECYCLE_SEED_MARKER}';
  `);
}

export async function ensureStarterExamTemplates(db) {
  const markerKey = 'exam_templates_starter_v1';
  const already = await db.prepare('SELECT 1 FROM app_meta WHERE key = ?').get(markerKey);
  if (already) return;

  const now = new Date().toISOString();
  try {
    // Khắc phục nhãn mô tả seed chứa mã kỹ thuật OFFICIAL
    await db.prepare(
      `UPDATE exam_blueprints
       SET description = 'Phân bổ câu hỏi thi từ Kho Đề thi (yêu cầu câu hỏi đạt trạng thái Chính thức).'
       WHERE id = 'bp_toan5_gk' AND description LIKE '%OFFICIAL%'`
    ).run();

    const activeCount = Number(
      (await db.prepare("SELECT COUNT(*) n FROM course_exam_templates WHERE COALESCE(status, 'ACTIVE') <> 'ARCHIVED' AND deleted_at IS NULL").get())?.n || 0
    );
    if (activeCount === 0) {
      const toan = await db.prepare("SELECT id FROM courses WHERE id = 'crs_toan5' LIMIT 1").get();
      const tv = await db.prepare("SELECT id FROM courses WHERE id = 'crs_tv5' LIMIT 1").get();
      const staff = await db.prepare("SELECT id FROM users WHERE roles_json LIKE '%ADMIN%' OR roles_json LIKE '%INSTRUCTOR%' LIMIT 1").get();
      const actorId = staff?.id || null;

      if (toan) {
        const toanLeaf = await db
          .prepare(
            `SELECT l.id AS lesson_id, ch.id AS chapter_id, ch.topic_id
             FROM lessons l JOIN chapters ch ON ch.id = l.chapter_id
             WHERE ch.course_id = ? ORDER BY ch.sort_order, l.sort_order LIMIT 1`
          )
          .get(toan.id);
        const toanTeachQs = await db
          .prepare(
            `SELECT id FROM question_bank_items
             WHERE course_id = ? AND COALESCE(bank_scope, 'TEACHING_BANK') = 'TEACHING_BANK' AND deleted_at IS NULL
             ORDER BY created_at LIMIT 3`
          )
          .all(toan.id);
        if (toanTeachQs.length > 0) {
          await db.prepare(
            `INSERT INTO course_exam_templates (
               id, course_id, bank_scope, scope_type, topic_id, chapter_id, lesson_id,
               paper_set_id, blueprint_id, question_ids_json,
               title, description, time_limit_minutes, max_attempts, shuffle_questions, scoring_policy, pass_score_pct,
               is_mandatory, sort_order, status, created_by, created_at, updated_at
             ) VALUES (
               'cet_seed_toan5_quick', ?, 'TEACHING_BANK', ?, ?, ?, ?,
               NULL, NULL, ?,
               'Bài kiểm tra nhanh: Ôn tập Phân số & Số thập phân',
               'Kiểm tra luyện tập nhanh gắn theo bài học mở đầu Toán lớp 5 (Kho Giảng dạy).',
               15, 3, 1, 'HIGHEST', 60, 1, 10, 'ACTIVE', ?, ?, ?
             ) ON CONFLICT DO NOTHING`
          ).run(
            toan.id,
            toanLeaf ? 'LESSON' : 'COURSE',
            toanLeaf?.topic_id || null,
            toanLeaf?.chapter_id || null,
            toanLeaf?.lesson_id || null,
            JSON.stringify(toanTeachQs.map((q) => q.id)),
            actorId,
            now,
            now
          );
        }

        const bpExists = await db.prepare("SELECT id FROM exam_blueprints WHERE id = 'bp_toan5_gk' AND deleted_at IS NULL").get();
        if (bpExists) {
          await db.prepare(
            `INSERT INTO course_exam_templates (
               id, course_id, bank_scope, scope_type, topic_id, chapter_id, lesson_id,
               paper_set_id, blueprint_id, question_ids_json,
               title, description, time_limit_minutes, max_attempts, shuffle_questions, scoring_policy, pass_score_pct,
               is_mandatory, sort_order, status, created_by, created_at, updated_at
             ) VALUES (
               'cet_seed_toan5_midterm', ?, 'EXAM_BANK', 'COURSE', NULL, NULL, NULL,
               NULL, 'bp_toan5_gk', '[]',
               'Đề kiểm tra Giữa kỳ chuẩn Toán 5',
               'Đề khảo thí chuẩn gắn Ma trận đề Kiểm tra Giữa kỳ Toán 5 để kế thừa tự động vào Lớp môn học.',
               45, 1, 1, 'HIGHEST', 50, 1, 10, 'ACTIVE', ?, ?, ?
             ) ON CONFLICT DO NOTHING`
          ).run(toan.id, actorId, now, now);
        }
      }

      if (tv) {
        const tvTeachQs = await db
          .prepare(
            `SELECT id, topic_id, chapter_id, lesson_id FROM question_bank_items
             WHERE course_id = ? AND COALESCE(bank_scope, 'TEACHING_BANK') = 'TEACHING_BANK' AND deleted_at IS NULL
             ORDER BY created_at LIMIT 2`
          )
          .all(tv.id);
        if (tvTeachQs.length > 0) {
          await db.prepare(
            `INSERT INTO course_exam_templates (
               id, course_id, bank_scope, scope_type, topic_id, chapter_id, lesson_id,
               paper_set_id, blueprint_id, question_ids_json,
               title, description, time_limit_minutes, max_attempts, shuffle_questions, scoring_policy, pass_score_pct,
               is_mandatory, sort_order, status, created_by, created_at, updated_at
             ) VALUES (
               'cet_seed_tv5_quick', ?, 'TEACHING_BANK', ?, ?, ?, ?,
               NULL, NULL, ?,
               'Phiếu kiểm tra Từ đồng nghĩa',
               'Bài luyện tập nhận diện từ đồng nghĩa hoàn toàn và không hoàn toàn (Kho Giảng dạy).',
               10, 3, 1, 'HIGHEST', 60, 0, 20, 'ACTIVE', ?, ?, ?
             ) ON CONFLICT DO NOTHING`
          ).run(
            tv.id,
            tvTeachQs[0]?.lesson_id ? 'LESSON' : 'COURSE',
            tvTeachQs[0]?.topic_id || null,
            tvTeachQs[0]?.chapter_id || null,
            tvTeachQs[0]?.lesson_id || null,
            JSON.stringify(tvTeachQs.map((q) => q.id)),
            actorId,
            now,
            now
          );
        }
      }
    }
    await db.prepare(`INSERT INTO app_meta (key, value) VALUES (?, '1') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`).run(markerKey);
  } catch { /* ignore if optional tables absent in early unit suite */ }
}

export async function seedTrainingLifecycleStarterData(db) {
  await ensureTrainingLifecycleSchema(db);
  const done = await db.prepare(`SELECT 1 FROM app_meta WHERE key = '${TRAINING_LIFECYCLE_SEED_MARKER}'`).get();
  if (done) {
    await ensureStarterExamTemplates(db);
    return;
  }

  const now = new Date().toISOString();
  await db.tx(async () => {
    await seedDefaultWorkflowConfigs(db);
    // 1. Mẫu chứng chỉ / biểu mẫu (1.2.5)
    await db.prepare(
      `INSERT INTO certificate_templates (id, code, title, issuer_name, description, status)
       VALUES
       ('cert_std_2026', 'CERT-STD-2026', 'Chứng chỉ Hoàn thành Chương trình Chuẩn', 'Học viện LMSPLUS', 'Mẫu chứng nhận chuẩn cho học viên đạt đủ điều kiện tốt nghiệp khung chương trình.', 'ACTIVE'),
       ('cert_hon_2026', 'CERT-HON-2026', 'Chứng nhận Tốt nghiệp Xuất sắc', 'Học viện LMSPLUS', 'Mẫu chứng nhận danh dự dành cho học viên đạt điểm TB >= 8.5 và chuyên cần >= 90%.', 'ACTIVE') ON CONFLICT DO NOTHING`
    ).run();

    // 2. Cơ sở, Phòng học, Ca chuẩn & Ngày nghỉ lễ (2.1)
    await db.prepare(
      `INSERT INTO campuses (id, code, name, address, open_time, close_time, travel_buffers_json, is_active, created_at)
       VALUES
       ('cp_cs1', 'CS1-CG', 'Cơ sở 1 — Cầu Giấy', 'Số 18 Duy Tân, Cầu Giấy, Hà Nội', '07:00', '21:30', '{"cp_cs2":30}', 1, ?),
       ('cp_cs2', 'CS2-DD', 'Cơ sở 2 — Đống Đa', 'Số 45 Thái Hà, Đống Đa, Hà Nội', '07:00', '21:30', '{"cp_cs1":30}', 1, ?) ON CONFLICT DO NOTHING`
    ).run(now, now);

    await db.prepare(
      `INSERT INTO classrooms (id, campus_id, code, name, room_type, capacity, equipment_note, is_active, created_at)
       VALUES
       ('rm_5a1', 'cp_cs1', 'P5A1-B', 'Phòng 5A1 – Dãy B', 'THEORY_ROOM', 42, 'Máy chiếu Laser, bảng từ đôi, âm thanh phòng học', 1, ?),
       ('rm_5a2', 'cp_cs1', 'P5A2-B', 'Phòng 5A2 – Dãy B', 'THEORY_ROOM', 42, 'Máy chiếu chuẩn, điều hòa trung tâm', 1, ?),
       ('rm_lab201', 'cp_cs1', 'LAB-201', 'Phòng Máy tính 201', 'COMPUTER_LAB', 35, '36 PC cấu hình cao, mạng LAN Gigabit', 1, ?),
       ('rm_cs2_301', 'cp_cs2', 'P301-CS2', 'Phòng 301 – Cơ sở Đống Đa', 'THEORY_ROOM', 30, 'Màn hình tương tác thông minh 75 inch', 1, ?),
       ('rm_online', 'cp_cs1', 'ONLINE-ZOOM', 'Không gian Trực tuyến (Zoom/Meet)', 'ONLINE', 500, 'Phòng học trực tuyến không giới hạn chỗ vật lý', 1, ?) ON CONFLICT DO NOTHING`
    ).run(now, now, now, now, now);

    await db.prepare(
      `INSERT INTO shift_presets (id, code, title, start_time, end_time, periods_count, sort_order)
       VALUES
       ('sh_s1', 'CA1', 'Ca 1 Sáng (07:30 – 09:00)', '07:30', '09:00', 2, 10),
       ('sh_s2', 'CA2', 'Ca 2 Sáng (09:15 – 10:45)', '09:15', '10:45', 2, 20),
       ('sh_c1', 'CA3', 'Ca Chiều (14:00 – 15:30)', '14:00', '15:30', 2, 30),
       ('sh_t1', 'CA4', 'Ca Tối (18:30 – 20:30)', '18:30', '20:30', 2.5, 40) ON CONFLICT DO NOTHING`
    ).run();

    const year = new Date().getUTCFullYear();
    await db.prepare(
      `INSERT INTO academic_holidays (id, campus_id, title, start_date, end_date, is_recurring_yearly, note, created_at)
       VALUES
       ('hol_2011', NULL, 'Kỷ niệm Ngày Nhà giáo Việt Nam 20/11', '${year}-11-20', '${year}-11-20', 1, 'Nghỉ lễ toàn hệ thống trung tâm', ?),
       ('hol_newyear', NULL, 'Nghỉ Tết Dương lịch', '${year + 1}-01-01', '${year + 1}-01-01', 1, 'Nghỉ lễ theo quy định Nhà nước', ?) ON CONFLICT DO NOTHING`
    ).run(now, now);

    // 3. Môn học chuẩn hóa (1.1): Chuẩn đầu ra, học phí tham khảo, thời lượng & Đầu điểm 100%
    const toan = await db.prepare("SELECT * FROM courses WHERE id = 'crs_toan5' OR code = 'TOAN5-2026' LIMIT 1").get();
    const tv = await db.prepare("SELECT * FROM courses WHERE id = 'crs_tv5' OR code = 'TV5-K5' LIMIT 1").get();
    if (toan) {
      await db.prepare(
        `UPDATE courses SET
           outcomes_json = ?,
           reference_tuition_fee = 2400000,
           theory_periods = 24,
           practice_periods = 21,
           self_study_periods = 15,
           minutes_per_period = 45,
           required_room_type = 'THEORY_ROOM',
           grading_scale = 10,
           pass_score = 5.0,
           lifecycle_status = 'PUBLISHED',
           version_code = 'v2026.1'
         WHERE id = ?`
      ).run(
        JSON.stringify([
          { code: 'CLO1', text: 'Nhận diện, rút gọn và thực hiện thành thạo bốn phép tính với phân số và số thập phân.' },
          { code: 'CLO2', text: 'Giải quyết các bài toán thực tế về tỉ số phần trăm, chuyển động đều.' },
          { code: 'CLO3', text: 'Tính đúng chu vi, diện tích và thể tích các hình học phẳng & không gian cơ bản.' },
        ]),
        toan.id
      );

      const hasComp = await db.prepare('SELECT 1 FROM course_assessment_components WHERE course_id = ? LIMIT 1').get(toan.id);
      if (!hasComp) {
        const ins = db.prepare(
          `INSERT INTO course_assessment_components (id, course_id, code, title, weight_pct, source_type, source_config_json, is_mandatory, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        await ins.run('cac_toan_att', toan.id, 'CC', 'Chuyên cần', 10, 'ATTENDANCE', '{}', 1, 10, now, now);
        await ins.run('cac_toan_asg', toan.id, 'BT', 'Bài tập định kỳ', 30, 'ASSIGNMENT', '{}', 1, 20, now, now);
        await ins.run('cac_toan_mid', toan.id, 'GK', 'Kiểm tra giữa môn', 20, 'EXAM', '{}', 1, 30, now, now);
        await ins.run('cac_toan_fin', toan.id, 'CK', 'Đánh giá cuối môn', 40, 'EXAM_MATRIX', '{}', 1, 40, now, now);
      }

      // Chia buổi học mặc định 1 buổi = 1 bài học cho môn Toán 5 (1.2.4)
      const existingPlans = await db.prepare("SELECT 1 FROM session_plan_items WHERE scope_type = 'COURSE' AND course_id = ? LIMIT 1").get(toan.id);
      if (!existingPlans) {
        const lessons = await db
          .prepare(
            `SELECT l.id, l.title, l.duration_minutes FROM lessons l JOIN chapters ch ON ch.id = l.chapter_id
             WHERE ch.course_id = ? AND ch.status <> 'ARCHIVED' AND l.publish_status <> 'ARCHIVED'
             ORDER BY ch.sort_order, l.sort_order`
          )
          .all(toan.id);
        for (const [idx, l] of (lessons).entries()) {
          const mins = Math.max(45, Number(l.duration_minutes || 90));
          const periods = Math.round((mins / 45) * 10) / 10;
          await db.prepare(
            `INSERT INTO session_plan_items (id, scope_type, course_id, session_order, title, duration_minutes, periods_count, delivery_mode, required_room_type, lesson_ids_json, note, updated_at)
             VALUES (?, 'COURSE', ?, ?, ?, ?, ?, 'OFFLINE', 'THEORY_ROOM', ?, 'Phân bổ chuẩn 1 buổi = 1 bài học', ?)`
          ).run(`spi_toan_${idx + 1}`, toan.id, idx + 1, `Buổi ${idx + 1}: ${l.title}`, mins, periods, JSON.stringify([l.id]), now);
        }
      }
    }

    if (tv) {
      await db.prepare(
        `UPDATE courses SET
           outcomes_json = ?,
           reference_tuition_fee = 1800000,
           theory_periods = 20,
           practice_periods = 15,
           self_study_periods = 10,
           minutes_per_period = 45,
           required_room_type = 'THEORY_ROOM',
           lifecycle_status = 'PUBLISHED',
           version_code = 'v2026.1'
         WHERE id = ?`
      ).run(
        JSON.stringify([
          { code: 'CLO1', text: 'Đọc hiểu văn bản nghệ thuật, nghị luận ngắn và mở rộng vốn từ theo chủ điểm.' },
          { code: 'CLO2', text: 'Sử dụng đúng từ đồng nghĩa, câu ghép và viết đoạn văn miêu tả giàu hình ảnh.' },
        ]),
        tv.id
      );
    }

    // 4. Khung chương trình chuẩn (1.2): Giai đoạn, Dịch vụ kèm theo & Học phí, Phiên bản v2026.1
    const curr = await db.prepare("SELECT * FROM curricula WHERE id = 'curr_tieuhoc_k5' LIMIT 1").get();
    if (curr) {
      await db.prepare(
        `INSERT INTO curriculum_stages (id, curriculum_id, code, title, stage_type, sort_order, created_at)
         VALUES
         ('stg_k5_hk1', ?, 'GD1-NENTANG', 'Giai đoạn 1 — Nền tảng Trọng tâm (Học kỳ 1)', 'PHASE', 10, ?),
         ('stg_k5_hk2', ?, 'GD2-CHUYENSAU', 'Giai đoạn 2 — Vận dụng & Tổng ôn (Học kỳ 2)', 'PHASE', 20, ?) ON CONFLICT DO NOTHING`
      ).run(curr.id, now, curr.id, now);

      await db.prepare(`UPDATE curriculum_subjects SET stage_id = 'stg_k5_hk1' WHERE curriculum_id = ? AND stage_id IS NULL`).run(curr.id);

      await db.prepare(
        `INSERT INTO curriculum_service_fees (id, curriculum_id, code, title, amount, is_mandatory, note, sort_order, created_at)
         VALUES
         ('fee_k5_mat', ?, 'HOC-LIEU', 'Phí bộ học liệu in màu & tài khoản thực hành số', 350000, 1, 'Thu 1 lần đầu khóa', 10, ?),
         ('fee_k5_cert', ?, 'CHUNG-NHAN', 'Lệ phí thi cuối khóa & cấp chứng nhận hoàn thành', 150000, 1, 'Áp dụng cuối khóa', 20, ?) ON CONFLICT DO NOTHING`
      ).run(curr.id, now, curr.id, now);

      const subjFee = (toan ? 2400000 : 0) + (tv ? 1800000 : 0);
      const totalFee = subjFee + 500000;
      await db.prepare(
        `UPDATE curricula SET
           program_type = 'INSTRUCTOR_LED',
           delivery_mode = 'HYBRID',
           standard_duration_months = 9,
           standard_duration_text = '9 tháng (1 năm học)',
           target_audience = 'Học sinh khối 5 chuẩn bị chuyển cấp THCS',
           entry_requirements = 'Hoàn thành chương trình lớp 4 hoặc đạt bài kiểm tra đầu vào >= 5.0',
           auto_tuition_fee = ?,
           final_tuition_fee = ?,
           lifecycle_status = 'PUBLISHED',
           version = 'v2026.1'
         WHERE id = ?`
      ).run(totalFee, totalFee, curr.id);

      const fullSubjectsSnap = [];
      if (toan) {
        const toanCv = await db.prepare("SELECT id, version_number, version_label FROM course_versions WHERE course_id = ? AND status = 'PUBLISHED' ORDER BY version_number DESC LIMIT 1").get(toan.id);
        fullSubjectsSnap.push({
          id: 'cs_k5_toan',
          course_id: toan.id,
          course_code: toan.code,
          course_title: toan.title,
          course_version_id: toanCv?.id || null,
          course_version_number: toanCv?.version_number || null,
          course_version_label: toanCv?.version_label || 'v2026.1',
          stage_id: 'stg_k5_hk1',
          semester_order: 1,
          sort_order: 10,
          planned_periods: 70,
          planned_hours: 45,
          minutes_per_period: 45,
          reference_tuition_fee: 2400000,
          required_room_type: 'THEORY_ROOM',
          is_mandatory: true,
          prerequisite_course_ids: [],
          assessment_components: await db.prepare('SELECT id, code, title, weight_pct, source_type, is_mandatory, sort_order FROM course_assessment_components WHERE course_id = ? ORDER BY sort_order').all(toan.id),
          session_plans: await db.prepare("SELECT session_order, title, duration_minutes, periods_count, delivery_mode, required_room_type, lesson_ids_json FROM session_plan_items WHERE scope_type = 'COURSE' AND course_id = ? ORDER BY session_order").all(toan.id),
        });
      }
      if (tv) {
        const tvCv = await db.prepare("SELECT id, version_number, version_label FROM course_versions WHERE course_id = ? AND status = 'PUBLISHED' ORDER BY version_number DESC LIMIT 1").get(tv.id);
        fullSubjectsSnap.push({
          id: 'cs_k5_tv',
          course_id: tv.id,
          course_code: tv.code,
          course_title: tv.title,
          course_version_id: tvCv?.id || null,
          course_version_number: tvCv?.version_number || null,
          course_version_label: tvCv?.version_label || 'v1.0',
          stage_id: 'stg_k5_hk1',
          semester_order: 1,
          sort_order: 20,
          planned_periods: 60,
          planned_hours: 40,
          minutes_per_period: 45,
          reference_tuition_fee: 1800000,
          required_room_type: 'THEORY_ROOM',
          is_mandatory: true,
          prerequisite_course_ids: [],
          assessment_components: [],
          session_plans: [],
        });
      }

      await db.prepare(
        `INSERT INTO curriculum_versions (id, curriculum_id, version_number, version_label, status, snapshot_json, changelog_note, published_by_name, published_at)
         VALUES ('cver_k5_v1', ?, 1, 'v2026.1', 'PUBLISHED', ?, 'Ban hành Khung chương trình chuẩn năm học 2026–2027', 'Quản trị Hệ thống', ?) ON CONFLICT DO NOTHING`
      ).run(
        curr.id,
        JSON.stringify({
          schema_version: '2.0',
          version_label: 'v2026.1',
          curriculum: {
            id: curr.id,
            code: curr.code,
            title: curr.title,
            description: curr.description || '',
            effective_date: curr.effective_date || null,
            department_id: curr.department_id || null,
            program_type: 'INSTRUCTOR_LED',
            delivery_mode: 'HYBRID',
            standard_duration_months: 9,
            standard_duration_text: '9 tháng (1 năm học)',
            target_audience: 'Học sinh khối 5 chuẩn bị chuyển cấp THCS',
            entry_requirements: 'Hoàn thành chương trình lớp 4 hoặc đạt bài kiểm tra đầu vào >= 5.0',
          },
          program_type: 'INSTRUCTOR_LED',
          delivery_mode: 'HYBRID',
          standard_duration_months: 9,
          standard_duration_text: '9 tháng (1 năm học)',
          stages: [
            { id: 'stg_k5_hk1', code: 'GD1-NENTANG', title: 'Giai đoạn 1 — Nền tảng Trọng tâm (Học kỳ 1)', stage_type: 'PHASE', sort_order: 10 },
            { id: 'stg_k5_hk2', code: 'GD2-CHUYENSAU', title: 'Giai đoạn 2 — Vận dụng & Tổng ôn (Học kỳ 2)', stage_type: 'PHASE', sort_order: 20 },
          ],
          service_fees: [
            { id: 'fee_k5_mat', code: 'HOC-LIEU', title: 'Phí bộ học liệu in màu & tài khoản thực hành số', amount: 350000, is_mandatory: 1 },
            { id: 'fee_k5_cert', code: 'CHUNG-NHAN', title: 'Lệ phí thi cuối khóa & cấp chứng nhận hoàn thành', amount: 150000, is_mandatory: 1 },
          ],
          auto_tuition_fee: totalFee,
          final_tuition_fee: totalFee,
          is_tuition_overridden: false,
          graduation_criteria: JSON.parse(curr.graduation_criteria_json || '{}'),
          subjects: fullSubjectsSnap,
        }),
        now
      );
      await db.prepare("UPDATE curricula SET published_version_id = 'cver_k5_v1' WHERE id = ? AND published_version_id IS NULL").run(curr.id);

      // 4b. Seed starter CLOs, PLOs & ma trận PLO-CLO cho CT Tiểu học Khối 5
      if (toan) {
        await db.prepare(
          `INSERT INTO course_clos (id, course_id, course_version_id, source_clo_id, code, title, description, bloom_level, assessment_level, evidence, sort_order, created_at, updated_at)
           VALUES
           ('clo_toan5_1', ?, NULL, NULL, 'CLO1', 'Số học Phân số & Thập phân', 'Nhận diện, rút gọn và thực hiện thành thạo bốn phép tính với phân số và số thập phân.', 'APPLY', 'Đạt >= 70% bài kiểm tra định kỳ', 'Bài tập tuần 1–4 & Kiểm tra giữa kỳ', 10, ?, ?),
           ('clo_toan5_2', ?, NULL, NULL, 'CLO2', 'Giải toán Thực tế & Chuyển động', 'Giải quyết các bài toán thực tế về tỉ số phần trăm, chuyển động đều.', 'ANALYZE', 'Đạt >= 70% bài tập tình huống', 'Phiếu bài tập vận dụng & Dự án thực hành', 20, ?, ?),
           ('clo_toan5_3', ?, NULL, NULL, 'CLO3', 'Hình học Phẳng & Không gian', 'Tính đúng chu vi, diện tích và thể tích các hình học phẳng & không gian cơ bản.', 'APPLY', 'Đạt >= 65% câu hỏi hình học cuối kỳ', 'Bài thi cuối môn', 30, ?, ?)
           ON CONFLICT DO NOTHING`
        ).run(toan.id, now, now, toan.id, now, now, toan.id, now, now);
      }
      if (tv) {
        await db.prepare(
          `INSERT INTO course_clos (id, course_id, course_version_id, source_clo_id, code, title, description, bloom_level, assessment_level, evidence, sort_order, created_at, updated_at)
           VALUES
           ('clo_tv5_1', ?, NULL, NULL, 'CLO1', 'Đọc hiểu văn bản', 'Đọc hiểu văn bản nghệ thuật, nghị luận ngắn và mở rộng vốn từ theo chủ điểm.', 'UNDERSTAND', 'Đạt >= 70% câu hỏi đọc hiểu', 'Bài luyện đọc & Kiểm tra giữa kỳ', 10, ?, ?),
           ('clo_tv5_2', ?, NULL, NULL, 'CLO2', 'Viết đoạn văn miêu tả', 'Sử dụng đúng từ đồng nghĩa, câu ghép và viết đoạn văn miêu tả giàu hình ảnh.', 'CREATE', 'Rubric bài viết >= 6.5/10', 'Bài tập viết đoạn văn', 20, ?, ?)
           ON CONFLICT DO NOTHING`
        ).run(tv.id, now, now, tv.id, now, now);
      }

      await db.prepare(
        `INSERT INTO curriculum_plos (id, curriculum_id, curriculum_version_id, source_plo_id, code, title, description, assessment_level, evidence, sort_order, created_at, updated_at)
         VALUES
         ('plo_k5_1', ?, NULL, NULL, 'PLO1', 'Tư duy Số học & Mô hình hóa', 'Vận dụng thành thạo phép tính phân số, số thập phân và tư duy đại lượng giải quyết bài toán thực tiễn.', 'Mastered', 'Bài kiểm tra tổng hợp Toán 5', 10, ?, ?),
         ('plo_k5_2', ?, NULL, NULL, 'PLO2', 'Tư duy Không gian & Đo lường', 'Phân tích hình dạng và tính toán chính xác chu vi, diện tích, thể tích hình học cơ bản.', 'Reinforced', 'Bài thực hành đo lường & đề thi cuối môn', 20, ?, ?),
         ('plo_k5_3', ?, NULL, NULL, 'PLO3', 'Năng lực Đọc hiểu & Diễn đạt Tiếng Việt', 'Đọc hiểu văn bản đa thể loại và tạo lập đoạn văn mạch lạc, giàu biểu cảm.', 'Mastered', 'Rubric bài viết & đánh giá giữa kỳ', 30, ?, ?),
         ('plo_k5_v1_1', ?, 'cver_k5_v1', 'plo_k5_1', 'PLO1', 'Tư duy Số học & Mô hình hóa', 'Vận dụng thành thạo phép tính phân số, số thập phân và tư duy đại lượng giải quyết bài toán thực tiễn.', 'Mastered', 'Bài kiểm tra tổng hợp Toán 5', 10, ?, ?),
         ('plo_k5_v1_2', ?, 'cver_k5_v1', 'plo_k5_2', 'PLO2', 'Tư duy Không gian & Đo lường', 'Phân tích hình dạng và tính toán chính xác chu vi, diện tích, thể tích hình học cơ bản.', 'Reinforced', 'Bài thực hành đo lường & đề thi cuối môn', 20, ?, ?),
         ('plo_k5_v1_3', ?, 'cver_k5_v1', 'plo_k5_3', 'PLO3', 'Năng lực Đọc hiểu & Diễn đạt Tiếng Việt', 'Đọc hiểu văn bản đa thể loại và tạo lập đoạn văn mạch lạc, giàu biểu cảm.', 'Mastered', 'Rubric bài viết & đánh giá giữa kỳ', 30, ?, ?)
         ON CONFLICT DO NOTHING`
      ).run(curr.id, now, now, curr.id, now, now, curr.id, now, now, curr.id, now, now, curr.id, now, now, curr.id, now, now);

      if (toan) {
        const toanCloRows = await db.prepare('SELECT id, code FROM course_clos WHERE course_id = ? AND course_version_id IS NULL').all(toan.id);
        const byCode = Object.fromEntries(toanCloRows.map((r) => [String(r.code).toUpperCase(), r.id]));
        const c1 = byCode.CLO1;
        const c2 = byCode.CLO2;
        const c3 = byCode.CLO3;
        if (c1) {
          await db.prepare(
            `INSERT INTO plo_clo_mappings (id, curriculum_id, curriculum_version_id, plo_id, course_id, course_version_id, clo_id, mapping_level, contribution_weight, evidence, assessment_method, created_at, updated_at)
             VALUES ('pcm_k5_1', ?, NULL, 'plo_k5_1', ?, 'cv_toan5_v1', ?, 'I', 50, 'Bài kiểm tra tuần 2', 'Trắc nghiệm & Tự luận', ?, ?),
                    ('pcm_k5_v1_1', ?, 'cver_k5_v1', 'plo_k5_v1_1', ?, 'cv_toan5_v1', ?, 'I', 50, 'Bài kiểm tra tuần 2', 'Trắc nghiệm & Tự luận', ?, ?) ON CONFLICT DO NOTHING`
          ).run(curr.id, toan.id, c1, now, now, curr.id, toan.id, c1, now, now);
        }
        if (c2) {
          await db.prepare(
            `INSERT INTO plo_clo_mappings (id, curriculum_id, curriculum_version_id, plo_id, course_id, course_version_id, clo_id, mapping_level, contribution_weight, evidence, assessment_method, created_at, updated_at)
             VALUES ('pcm_k5_2', ?, NULL, 'plo_k5_1', ?, 'cv_toan5_v1', ?, 'M', 50, 'Bài tập tình huống tỉ số %', 'Bài tập trực tiếp + Thi giữa kỳ', ?, ?),
                    ('pcm_k5_v1_2', ?, 'cver_k5_v1', 'plo_k5_v1_1', ?, 'cv_toan5_v1', ?, 'M', 50, 'Bài tập tình huống tỉ số %', 'Bài tập trực tiếp + Thi giữa kỳ', ?, ?) ON CONFLICT DO NOTHING`
          ).run(curr.id, toan.id, c2, now, now, curr.id, toan.id, c2, now, now);
        }
        if (c3) {
          await db.prepare(
            `INSERT INTO plo_clo_mappings (id, curriculum_id, curriculum_version_id, plo_id, course_id, course_version_id, clo_id, mapping_level, contribution_weight, evidence, assessment_method, created_at, updated_at)
             VALUES ('pcm_k5_3', ?, NULL, 'plo_k5_2', ?, 'cv_toan5_v1', ?, 'R', 100, 'Đề thi cuối môn phần Hình học', 'Thi cuối môn', ?, ?),
                    ('pcm_k5_v1_3', ?, 'cver_k5_v1', 'plo_k5_v1_2', ?, 'cv_toan5_v1', ?, 'R', 100, 'Đề thi cuối môn phần Hình học', 'Thi cuối môn', ?, ?) ON CONFLICT DO NOTHING`
          ).run(curr.id, toan.id, c3, now, now, curr.id, toan.id, c3, now, now);
        }
      }
      if (tv) {
        const tvCloRows = await db.prepare('SELECT id, code FROM course_clos WHERE course_id = ? AND course_version_id IS NULL').all(tv.id);
        const byCode = Object.fromEntries(tvCloRows.map((r) => [String(r.code).toUpperCase(), r.id]));
        const t1 = byCode.CLO1;
        const t2 = byCode.CLO2;
        if (t1) {
          await db.prepare(
            `INSERT INTO plo_clo_mappings (id, curriculum_id, curriculum_version_id, plo_id, course_id, course_version_id, clo_id, mapping_level, contribution_weight, evidence, assessment_method, created_at, updated_at)
             VALUES ('pcm_k5_4', ?, NULL, 'plo_k5_3', ?, NULL, ?, 'R', 50, 'Bài đọc hiểu theo chủ điểm', 'Kiểm tra viết', ?, ?),
                    ('pcm_k5_v1_4', ?, 'cver_k5_v1', 'plo_k5_v1_3', ?, NULL, ?, 'R', 50, 'Bài đọc hiểu theo chủ điểm', 'Kiểm tra viết', ?, ?) ON CONFLICT DO NOTHING`
          ).run(curr.id, tv.id, t1, now, now, curr.id, tv.id, t1, now, now);
        }
        if (t2) {
          await db.prepare(
            `INSERT INTO plo_clo_mappings (id, curriculum_id, curriculum_version_id, plo_id, course_id, course_version_id, clo_id, mapping_level, contribution_weight, evidence, assessment_method, created_at, updated_at)
             VALUES ('pcm_k5_5', ?, NULL, 'plo_k5_3', ?, NULL, ?, 'M', 50, 'Bài tập viết đoạn miêu tả', 'Rubric đánh giá bài viết', ?, ?),
                    ('pcm_k5_v1_5', ?, 'cver_k5_v1', 'plo_k5_v1_3', ?, NULL, ?, 'M', 50, 'Bài tập viết đoạn miêu tả', 'Rubric đánh giá bài viết', ?, ?) ON CONFLICT DO NOTHING`
          ).run(curr.id, tv.id, t2, now, now, curr.id, tv.id, t2, now, now);
        }
      }
    }

    // 5. Gắn phòng học & giảng viên thực tế cho các buổi học mẫu + Định mức giờ giảng (2.1 & 2.2)
    await db.prepare(
      `UPDATE sessions SET
         campus_id = COALESCE(campus_id, 'cp_cs1'),
         classroom_id = COALESCE(classroom_id, CASE WHEN delivery_mode = 'ONLINE' THEN 'rm_online' ELSE 'rm_5a1' END),
         actual_instructor_id = COALESCE(actual_instructor_id, scheduled_instructor_id),
         actual_instructor_name = COALESCE(NULLIF(actual_instructor_name, ''), scheduled_instructor_name),
         planned_periods = COALESCE(planned_periods, 2),
         hour_category = CASE WHEN delivery_mode = 'ONLINE' THEN 'ONLINE' ELSE 'THEORY' END
       WHERE campus_id IS NULL OR actual_instructor_id IS NULL`
    ).run();

    const curMonth = new Date().toISOString().slice(0, 7);
    const instructors = await db.prepare(`SELECT id, full_name FROM users WHERE roles_json LIKE '%INSTRUCTOR%'`).all();
    for (const gv of instructors) {
      await db.prepare(
        `INSERT INTO instructor_quotas (id, instructor_id, period_key, standard_periods, standard_hours, note, updated_at)
         VALUES (?, ?, ?, 40, 30, 'Định mức chuẩn giảng viên cơ hữu theo tháng', ?) ON CONFLICT DO NOTHING`
      ).run(`qta_${gv.id.slice(0, 8)}_${curMonth}`, gv.id, curMonth, now);
    }

    if (instructors[0]) {
      await db.prepare(
        `INSERT INTO instructor_availabilities (id, instructor_id, rule_type, weekday, start_time, end_time, status, note, created_at)
         VALUES ('iav_gv1_sun', ?, 'WEEKLY', 0, '07:00', '17:00', 'BUSY', 'Lịch bận họp chuyên môn Chủ nhật', ?) ON CONFLICT DO NOTHING`
      ).run(instructors[0].id, now);
    }

    // 6. Phase 3 Starter Data: Exam Bank Questions (OFFICIAL / APPROVED / REVIEW) & Exam Blueprint
    if (toan) {
      const toanClos = await db.prepare('SELECT id, code FROM course_clos WHERE course_id = ? AND course_version_id IS NULL').all(toan.id);
      const cloByCode = Object.fromEntries(toanClos.map((c) => [String(c.code).toUpperCase(), c.id]));
      const gvToanId = toan.instructor_id || instructors[0]?.id || null;

      const seedExamQuestions = [
        {
          id: 'qb_exam_toan5_1',
          clo_id: cloByCode.CLO1 || null,
          bloom_level: null,
          difficulty: 'EASY',
          workflow_status: 'OFFICIAL',
          prompt: '[Đề thi chuẩn] Kết quả của phép tính 3/4 + 5/8 viết dưới dạng phân số tối giản là bao nhiêu?',
          options: [
            { id: 'a', text: '11/8', is_correct: true },
            { id: 'b', text: '8/12', is_correct: false },
            { id: 'c', text: '15/32', is_correct: false },
          ],
        },
        {
          id: 'qb_exam_toan5_2',
          clo_id: cloByCode.CLO2 || null,
          bloom_level: null,
          difficulty: 'MEDIUM',
          workflow_status: 'OFFICIAL',
          prompt: '[Đề thi chuẩn] Một xe máy đi với vận tốc 42 km/giờ trong 2 giờ 30 phút. Quãng đường đi được là bao nhiêu km?',
          options: [
            { id: 'a', text: '105 km', is_correct: true },
            { id: 'b', text: '84 km', is_correct: false },
            { id: 'c', text: '96.6 km', is_correct: false },
          ],
        },
        {
          id: 'qb_exam_toan5_3_approved',
          clo_id: cloByCode.CLO3 || null,
          bloom_level: null,
          difficulty: 'HARD',
          workflow_status: 'APPROVED',
          prompt: '[Chờ niêm phong] Tính diện tích xung quanh hình hộp chữ nhật dài 8 cm, rộng 5 cm, cao 4 cm.',
          options: [
            { id: 'a', text: '104 cm²', is_correct: true },
            { id: 'b', text: '160 cm²', is_correct: false },
            { id: 'c', text: '52 cm²', is_correct: false },
          ],
        },
      ];

      for (const eq of seedExamQuestions) {
        await db.prepare(
          `INSERT INTO question_bank_items (
             id, course_id, subject, question_type, prompt, options_json, answer_key_json, points,
             difficulty, tags_json, bank_scope, asset_id, workflow_status, clo_id, bloom_level, current_version,
             created_by, created_at, updated_at
           ) VALUES (?, ?, ?, 'SINGLE_CHOICE', ?, ?, '{}', 2, ?, '["Đề thi chuẩn"]', 'EXAM_BANK', ?, ?, ?, ?, 1, ?, ?, ?) ON CONFLICT DO NOTHING`
        ).run(
          eq.id, toan.id, toan.subject || 'Toán học', eq.prompt, JSON.stringify(eq.options),
          eq.difficulty, `ast_qb_${eq.id}`, eq.workflow_status, eq.clo_id, eq.bloom_level,
          gvToanId, now, now
        );
      }

      const bpAssetId = 'ast_bp_toan5_gk';
      await db.prepare(
        `INSERT INTO resource_assets (
           id, asset_code, bank_scope, asset_kind, course_id, department_id, owner_user_id,
           legacy_table, legacy_id, title, description, tags_json, current_version_number,
           workflow_status, workflow_config_id, current_approval_level, required_approval_levels,
           created_by, approved_at, official_published_at, created_at, updated_at
         ) VALUES (?, 'MT-TOAN5-GK', 'EXAM_BANK', 'EXAM_MATRIX', ?, ?, ?, 'exam_blueprints', 'bp_toan5_gk',
                   'Ma trận đề Kiểm tra Giữa kỳ Toán 5',
                   'Phân bổ câu hỏi thi chuẩn theo CLO1 (Nhận diện & Phép tính) và CLO2 (Giải toán Thực tế).',
                   '["Khảo thí","Giữa kỳ"]', 1, 'OFFICIAL', 'wf_exam_strict', 2, 2, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`
      ).run(bpAssetId, toan.id, toan.department_id || null, gvToanId, gvToanId, now, now, now, now);

      await db.prepare(
        `INSERT INTO exam_blueprints (
           id, asset_id, course_id, code, title, description, duration_minutes, total_questions, total_points, rules_json,
           workflow_status, created_by, created_at, updated_at
         ) VALUES (
           'bp_toan5_gk', ?, ?, 'MT-TOAN5-GK', 'Ma trận đề Kiểm tra Giữa kỳ Toán 5',
           'Phân bổ câu hỏi thi từ Kho Đề thi (yêu cầu câu hỏi đạt trạng thái Chính thức).',
           45, 2, 4, ?, 'OFFICIAL', ?, ?, ?
         ) ON CONFLICT DO NOTHING`
      ).run(
        bpAssetId,
        toan.id,
        JSON.stringify([
          { clo_id: cloByCode.CLO1 || null, bloom_level: null, difficulty: 'EASY', question_count: 1, points_per_question: 2 },
          { clo_id: cloByCode.CLO2 || null, bloom_level: null, difficulty: 'MEDIUM', question_count: 1, points_per_question: 2 },
        ]),
        gvToanId,
        now,
        now
      );
    }

    await backfillAssetCoreFromLegacy(db);
    await ensureStarterExamTemplates(db);
    await db.prepare(`INSERT INTO app_meta (key, value) VALUES (?, '1') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`).run(TRAINING_LIFECYCLE_SEED_MARKER);
  });
}
