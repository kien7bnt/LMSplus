/**
 * LMSPLUS Personal Teaching Schema (SQLite + PostgreSQL idempotent runtime bootstrap).
 * - Chỉ bổ sung bảng/cột mới (additive), bảo toàn 100% dữ liệu tổ chức hiện hữu.
 * - Trên SQLite: nới ràng buộc NOT NULL cho `lessons.chapter_id` và các cột lịch của `sessions`
 *   chỉ khi bảng cũ vẫn đang khóa NOT NULL (rebuild an toàn trong transaction).
 */

import { DEFAULT_TENANT_ID } from '../teaching/scope.mjs';

let _ensured = false;

export function resetPersonalSchemaCache() {
  _ensured = false;
}

function relaxSqliteLessonsIfNeeded(db) {
  if (db.isPg || !db.sqlite) return;
  const info = db.sqlite.prepare('PRAGMA table_info(lessons)').all();
  if (info.length === 0) return;
  const chapterCol = info.find((c) => c.name === 'chapter_id');
  if (!chapterCol || Number(chapterCol.notnull) === 0) return;

  const existingIndexes = db.sqlite
    .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'lessons' AND sql IS NOT NULL")
    .all();
  const cols = info.map((c) => c.name);
  const colDefs = info.map((c) => {
    const type = c.type || 'TEXT';
    const isPk = Number(c.pk) > 0;
    const nn = c.name === 'chapter_id' ? '' : (Number(c.notnull) ? ' NOT NULL' : '');
    const dflt = c.dflt_value !== null && c.dflt_value !== undefined ? ` DEFAULT ${c.dflt_value}` : '';
    const pk = isPk ? ' PRIMARY KEY' : '';
    const fk = c.name === 'chapter_id' ? ' REFERENCES chapters(id) ON DELETE CASCADE' : '';
    return `"${c.name}" ${type}${pk}${nn}${dflt}${fk}`;
  });
  const colList = cols.map((c) => `"${c}"`).join(', ');

  db.sqlite.exec('PRAGMA foreign_keys = OFF');
  try {
    db.sqlite.exec('BEGIN');
    db.sqlite.exec('DROP TABLE IF EXISTS lessons__pt_new');
    db.sqlite.exec(`CREATE TABLE lessons__pt_new (${colDefs.join(', ')})`);
    db.sqlite.exec(`INSERT INTO lessons__pt_new (${colList}) SELECT ${colList} FROM lessons`);
    db.sqlite.exec('DROP TABLE lessons');
    db.sqlite.exec('ALTER TABLE lessons__pt_new RENAME TO lessons');
    for (const idx of existingIndexes) {
      db.sqlite.exec(idx.sql);
    }
    db.sqlite.exec('COMMIT');
  } catch (err) {
    try { db.sqlite.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  } finally {
    db.sqlite.exec('PRAGMA foreign_keys = ON');
  }
}

const SESSIONS_NULLABLE_COLS = new Set([
  'subject_class_id',
  'scheduled_start_at',
  'scheduled_end_at',
  'confirmation_deadline_at',
  'actual_start_at',
  'actual_end_at',
]);

function relaxSqliteSessionsIfNeeded(db) {
  if (db.isPg || !db.sqlite) return;
  const info = db.sqlite.prepare('PRAGMA table_info(sessions)').all();
  if (info.length === 0) return;
  const needsRelax = info.some((c) => SESSIONS_NULLABLE_COLS.has(c.name) && Number(c.notnull) === 1);
  if (!needsRelax) return;

  const existingIndexes = db.sqlite
    .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'sessions' AND sql IS NOT NULL")
    .all();
  const cols = info.map((c) => c.name);
  const colDefs = info.map((c) => {
    const type = c.type || 'TEXT';
    const isPk = Number(c.pk) > 0;
    const nn = SESSIONS_NULLABLE_COLS.has(c.name) ? '' : (Number(c.notnull) ? ' NOT NULL' : '');
    const dflt = c.dflt_value !== null && c.dflt_value !== undefined ? ` DEFAULT ${c.dflt_value}` : '';
    const pk = isPk ? ' PRIMARY KEY' : '';
    return `"${c.name}" ${type}${pk}${nn}${dflt}`;
  });
  const colList = cols.map((c) => `"${c}"`).join(', ');

  db.sqlite.exec('PRAGMA foreign_keys = OFF');
  try {
    db.sqlite.exec('BEGIN');
    db.sqlite.exec('DROP TABLE IF EXISTS sessions__pt_new');
    db.sqlite.exec(`CREATE TABLE sessions__pt_new (${colDefs.join(', ')})`);
    db.sqlite.exec(`INSERT INTO sessions__pt_new (${colList}) SELECT ${colList} FROM sessions`);
    db.sqlite.exec('DROP TABLE sessions');
    db.sqlite.exec('ALTER TABLE sessions__pt_new RENAME TO sessions');
    for (const idx of existingIndexes) {
      db.sqlite.exec(idx.sql);
    }
    db.sqlite.exec('COMMIT');
  } catch (err) {
    try { db.sqlite.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  } finally {
    db.sqlite.exec('PRAGMA foreign_keys = ON');
  }
}

export async function ensurePersonalTeachingSchema(db, { force = false } = {}) {
  if (_ensured && !force) return;

  // 1. Tạo bảng mới (tương thích SQLite & PostgreSQL)
  await db.exec(`
    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      workspace_type TEXT NOT NULL CHECK (workspace_type IN ('PERSONAL','TEAM','ORGANIZATION')),
      name TEXT NOT NULL,
      slug TEXT,
      owner_user_id TEXT NULL,
      tenant_id TEXT NULL,
      settings_json TEXT NOT NULL DEFAULT '{}',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_workspaces_owner ON workspaces(owner_user_id, workspace_type, is_active);
    CREATE INDEX IF NOT EXISTS idx_workspaces_tenant ON workspaces(tenant_id, workspace_type);

    CREATE TABLE IF NOT EXISTS workspace_members (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      member_role TEXT NOT NULL DEFAULT 'MEMBER' CHECK (member_role IN ('OWNER','ADMIN','TEACHER','ASSISTANT','MEMBER')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      CONSTRAINT uq_workspace_member UNIQUE (workspace_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_workspace_members_user ON workspace_members(user_id, is_active);

    CREATE TABLE IF NOT EXISTS lesson_folders (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      parent_id TEXT NULL,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 10,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lesson_folders_ws ON lesson_folders(workspace_id, sort_order);

    CREATE TABLE IF NOT EXISTS lesson_collections (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lesson_collection_items (
      collection_id TEXT NOT NULL REFERENCES lesson_collections(id) ON DELETE CASCADE,
      lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
      sort_order INTEGER NOT NULL DEFAULT 10,
      added_at TEXT NOT NULL,
      PRIMARY KEY (collection_id, lesson_id)
    );

    CREATE TABLE IF NOT EXISTS lesson_shares (
      id TEXT PRIMARY KEY,
      lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK (target_type IN ('USER','WORKSPACE','GROUP','PUBLIC_LINK')),
      target_id TEXT NULL,
      permission TEXT NOT NULL DEFAULT 'VIEW' CHECK (permission IN ('VIEW','USE','EDIT')),
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lesson_shares_lesson ON lesson_shares(lesson_id);

    CREATE TABLE IF NOT EXISTS teacher_student_relationships (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      student_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      display_name TEXT NOT NULL,
      email TEXT NULL,
      phone TEXT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      private_notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ARCHIVED')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_tsr_ws_teacher ON teacher_student_relationships(workspace_id, teacher_id, status);
    CREATE INDEX IF NOT EXISTS idx_tsr_student ON teacher_student_relationships(student_id);

    CREATE TABLE IF NOT EXISTS student_groups (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      avatar_color TEXT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ARCHIVED')),
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_student_groups_ws ON student_groups(workspace_id, status);

    CREATE TABLE IF NOT EXISTS student_group_members (
      id TEXT PRIMARY KEY,
      group_id TEXT NOT NULL REFERENCES student_groups(id) ON DELETE CASCADE,
      relationship_id TEXT NULL REFERENCES teacher_student_relationships(id) ON DELETE SET NULL,
      user_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      member_key TEXT NOT NULL,
      display_name TEXT NOT NULL,
      email TEXT NULL,
      joined_at TEXT NOT NULL,
      CONSTRAINT uq_student_group_member UNIQUE (group_id, member_key)
    );

    CREATE TABLE IF NOT EXISTS session_content_items (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
      item_type TEXT NOT NULL CHECK (item_type IN ('LESSON','QUIZ','ASSIGNMENT','EXAM','VIDEO','DOCUMENT','LINK','NOTE','ACTIVITY')),
      lesson_id TEXT NULL REFERENCES lessons(id) ON DELETE SET NULL,
      lesson_version_number INTEGER NULL,
      title TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 15,
      sort_order INTEGER NOT NULL DEFAULT 10,
      teaching_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (teaching_status IN ('PENDING','IN_PROGRESS','COMPLETED','SKIPPED','DEFERRED')),
      visibility_status TEXT NOT NULL DEFAULT 'HIDDEN' CHECK (visibility_status IN ('HIDDEN','OPEN','CLOSED')),
      custom_blocks_override_json TEXT NULL,
      teacher_note TEXT NOT NULL DEFAULT '',
      content_json TEXT NOT NULL DEFAULT '{}',
      moved_from_session_id TEXT NULL,
      created_by TEXT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sci_session_order ON session_content_items(session_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_sci_lesson ON session_content_items(lesson_id);

    CREATE TABLE IF NOT EXISTS session_participants (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
      user_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      guest_id TEXT NULL,
      participant_key TEXT NOT NULL,
      display_name TEXT NOT NULL,
      participant_role TEXT NOT NULL DEFAULT 'STUDENT' CHECK (participant_role IN ('HOST','CO_TEACHER','STUDENT','GUEST')),
      join_method TEXT NOT NULL DEFAULT 'DIRECT' CHECK (join_method IN ('DIRECT','CODE','QR','LINK','INVITE')),
      status TEXT NOT NULL DEFAULT 'APPROVED' CHECK (status IN ('PENDING','APPROVED','REJECTED','REMOVED','LEFT')),
      attendance_status TEXT NOT NULL DEFAULT 'NOT_MARKED' CHECK (attendance_status IN ('NOT_MARKED','PRESENT','LATE','ABSENT','EXCUSED')),
      is_online INTEGER NOT NULL DEFAULT 0,
      joined_at TEXT NULL,
      last_seen_at TEXT NULL,
      left_at TEXT NULL,
      linked_user_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      CONSTRAINT uq_session_participant_key UNIQUE (session_id, participant_key)
    );
    CREATE INDEX IF NOT EXISTS idx_sp_session_status ON session_participants(session_id, status);
    CREATE INDEX IF NOT EXISTS idx_sp_user ON session_participants(user_id);

    CREATE TABLE IF NOT EXISTS session_invitations (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
      invite_token TEXT NOT NULL UNIQUE,
      target_email TEXT NULL,
      target_user_id TEXT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','USED','REVOKED')),
      expires_at TEXT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS session_content_progress (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
      content_item_id TEXT NOT NULL REFERENCES session_content_items(id) ON DELETE CASCADE,
      lesson_id TEXT NULL REFERENCES lessons(id) ON DELETE SET NULL,
      lesson_version_number INTEGER NULL,
      participant_key TEXT NOT NULL,
      user_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
      guest_id TEXT NULL,
      status TEXT NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS','COMPLETED')),
      score REAL NULL,
      max_score REAL NULL,
      correct_count INTEGER NOT NULL DEFAULT 0,
      total_count INTEGER NOT NULL DEFAULT 0,
      answers_json TEXT NOT NULL DEFAULT '{}',
      time_spent_sec INTEGER NOT NULL DEFAULT 0,
      attempt_number INTEGER NOT NULL DEFAULT 1,
      started_at TEXT NOT NULL,
      completed_at TEXT NULL,
      updated_at TEXT NOT NULL,
      CONSTRAINT uq_scp_attempt UNIQUE (session_id, content_item_id, participant_key, attempt_number)
    );
    CREATE INDEX IF NOT EXISTS idx_scp_session_item ON session_content_progress(session_id, content_item_id);
    CREATE INDEX IF NOT EXISTS idx_scp_user_lesson ON session_content_progress(user_id, lesson_id);

    CREATE TABLE IF NOT EXISTS session_notes (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
      author_id TEXT NOT NULL,
      student_id TEXT NULL,
      note_type TEXT NOT NULL DEFAULT 'PRIVATE_TEACHER' CHECK (note_type IN ('PRIVATE_TEACHER','SHARED_SUMMARY')),
      body TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_session_notes_session ON session_notes(session_id, note_type);

    CREATE TABLE IF NOT EXISTS learning_activities (
      id TEXT PRIMARY KEY,
      idempotency_key TEXT UNIQUE,
      workspace_id TEXT NULL,
      session_id TEXT NULL,
      content_item_id TEXT NULL,
      subject_class_id TEXT NULL,
      lesson_id TEXT NULL,
      lesson_version_number INTEGER NULL,
      student_group_id TEXT NULL,
      user_id TEXT NULL,
      guest_id TEXT NULL,
      participant_key TEXT NOT NULL,
      subject_tag TEXT NULL,
      skill_tag TEXT NULL,
      topic_tag TEXT NULL,
      activity_type TEXT NOT NULL,
      question_ref TEXT NULL,
      is_correct INTEGER NULL,
      score REAL NULL,
      max_score REAL NULL,
      time_spent_sec INTEGER NOT NULL DEFAULT 0,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      occurred_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_la_ws_skill ON learning_activities(workspace_id, skill_tag, occurred_at);
    CREATE INDEX IF NOT EXISTS idx_la_user ON learning_activities(user_id, occurred_at);
    CREATE INDEX IF NOT EXISTS idx_la_lesson_ver ON learning_activities(lesson_id, lesson_version_number);
    CREATE INDEX IF NOT EXISTS idx_la_session ON learning_activities(session_id);

    CREATE TABLE IF NOT EXISTS direct_assignments (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK (target_type IN ('STUDENT','GROUP','SESSION')),
      target_id TEXT NOT NULL,
      lesson_id TEXT NULL REFERENCES lessons(id) ON DELETE SET NULL,
      lesson_version_number INTEGER NULL,
      title TEXT NOT NULL,
      instructions TEXT NOT NULL DEFAULT '',
      due_at TEXT NULL,
      access_policy TEXT NOT NULL DEFAULT 'UNTIL_REVOKED' CHECK (access_policy IN ('SESSION_ONLY','AFTER_SESSION','UNTIL_DATE','UNTIL_REVOKED')),
      access_until TEXT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','COMPLETED','ARCHIVED')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_da_ws_target ON direct_assignments(workspace_id, target_type, target_id);
  `);

  // 2. Nới NOT NULL cho SQLite cũ & bổ sung cột mở rộng trên PostgreSQL/SQLite
  if (!db.isPg) {
    relaxSqliteLessonsIfNeeded(db);
    relaxSqliteSessionsIfNeeded(db);
  } else {
    try { await db.exec('ALTER TABLE lessons ALTER COLUMN chapter_id DROP NOT NULL'); } catch { /* already nullable */ }
    for (const col of SESSIONS_NULLABLE_COLS) {
      try { await db.exec(`ALTER TABLE sessions ALTER COLUMN ${col} DROP NOT NULL`); } catch { /* already nullable */ }
    }
  }

  await db.addColumn('lessons', 'workspace_id', 'TEXT NULL');
  await db.addColumn('lessons', 'owner_user_id', 'TEXT NULL');
  await db.addColumn('lessons', 'is_standalone', 'INTEGER NOT NULL DEFAULT 0');
  await db.addColumn('lessons', 'folder_id', 'TEXT NULL');
  await db.addColumn('lessons', 'subject_label', 'TEXT NULL');
  await db.addColumn('lessons', 'topic_label', 'TEXT NULL');
  await db.addColumn('lessons', 'level_label', 'TEXT NULL');
  await db.addColumn('lessons', 'skills_json', "TEXT NOT NULL DEFAULT '[]'");
  await db.addColumn('lessons', 'tags_json', "TEXT NOT NULL DEFAULT '[]'");
  await db.addColumn('lessons', 'thumbnail_url', 'TEXT NULL');
  await db.addColumn('lessons', 'instructor_notes', 'TEXT NULL');
  await db.addColumn('lessons', 'is_favorite', 'INTEGER NOT NULL DEFAULT 0');
  await db.addColumn('lessons', 'usage_count', 'INTEGER NOT NULL DEFAULT 0');
  await db.addColumn('lessons', 'archived_at', 'TEXT NULL');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_lessons_workspace ON lessons(workspace_id, is_standalone, archived_at)');

  await db.addColumn('sessions', 'workspace_id', 'TEXT NULL');
  await db.addColumn('sessions', 'owner_user_id', 'TEXT NULL');
  await db.addColumn('sessions', 'context_type', "TEXT NOT NULL DEFAULT 'CLASS'");
  await db.addColumn('sessions', 'audience_type', "TEXT NOT NULL DEFAULT 'GROUP'");
  await db.addColumn('sessions', 'lifecycle_status', 'TEXT NULL');
  await db.addColumn('sessions', 'student_group_id', 'TEXT NULL');
  await db.addColumn('sessions', 'join_code', 'TEXT NULL');
  await db.addColumn('sessions', 'join_policy', "TEXT NOT NULL DEFAULT 'CODE_REQUIRED'");
  await db.addColumn('sessions', 'allow_guest', 'INTEGER NOT NULL DEFAULT 1');
  await db.addColumn('sessions', 'is_locked', 'INTEGER NOT NULL DEFAULT 0');
  await db.addColumn('sessions', 'post_session_access', "TEXT NOT NULL DEFAULT 'AFTER_SESSION'");
  await db.addColumn('sessions', 'post_session_access_until', 'TEXT NULL');
  await db.addColumn('sessions', 'duration_minutes', 'INTEGER NOT NULL DEFAULT 60');
  await db.addColumn('sessions', 'active_content_item_id', 'TEXT NULL');
  await db.addColumn('sessions', 'meeting_url', 'TEXT NULL');
  await db.addColumn('sessions', 'notes', 'TEXT NULL');
  await db.addColumn('sessions', 'source_session_id', 'TEXT NULL');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_workspace_state ON sessions(workspace_id, context_type, lifecycle_status)');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_join_code ON sessions(join_code)');

  // Personal independent teacher flag & personal subjects/classes ownership
  await db.addColumn('users', 'is_personal_teacher', 'INTEGER NOT NULL DEFAULT 0');
  await db.addColumn('courses', 'workspace_id', 'TEXT NULL');
  await db.addColumn('courses', 'owner_user_id', 'TEXT NULL');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_courses_workspace ON courses(workspace_id, owner_user_id)');
  await db.addColumn('subject_classes', 'workspace_id', 'TEXT NULL');
  await db.addColumn('subject_classes', 'owner_user_id', 'TEXT NULL');
  await db.addColumn('subject_classes', 'student_group_id', 'TEXT NULL');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_subject_classes_workspace ON subject_classes(workspace_id, owner_user_id)');

  // 3. Backfill idempotent ORGANIZATION workspace từ tenants hiện hữu
  const tenants = await db.prepare('SELECT id, code, name, is_active, created_at, updated_at FROM tenants').all().catch(() => []);
  const now = new Date().toISOString();
  for (const t of tenants) {
    const wsId = `ws_org_${t.id || DEFAULT_TENANT_ID}`;
    await db
      .prepare(
        `INSERT INTO workspaces (id, workspace_type, name, slug, owner_user_id, tenant_id, settings_json, is_active, created_at, updated_at)
         VALUES (?, 'ORGANIZATION', ?, ?, NULL, ?, '{}', ?, ?, ?)
         ON CONFLICT (id) DO NOTHING`
      )
      .run(wsId, t.name || t.code || 'Trung tâm Đào tạo', String(t.code || '').toLowerCase(), t.id, Number(t.is_active ?? 1), t.created_at || now, t.updated_at || now);
  }

  _ensured = true;
}
