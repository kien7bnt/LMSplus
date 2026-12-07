-- Migration 029 UP: Extend question_bank_items to 8 EDUcoremate types (ORDERING, MATCHING, QUESTION_GROUP) + media & group storage
BEGIN;

DO $$
DECLARE
  r RECORD;
BEGIN
  IF to_regclass('public.question_bank_items') IS NOT NULL THEN
    FOR r IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'question_bank_items'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) LIKE '%question_type%'
    LOOP
      EXECUTE format('ALTER TABLE question_bank_items DROP CONSTRAINT %I', r.conname);
    END LOOP;

    ALTER TABLE question_bank_items
      ADD CONSTRAINT question_bank_items_question_type_check
      CHECK (question_type IN (
        'SINGLE_CHOICE',
        'MULTIPLE_CHOICE',
        'TRUE_FALSE',
        'FILL_BLANK',
        'SHORT_ANSWER',
        'ORDERING',
        'MATCHING',
        'QUESTION_GROUP'
      ));
  END IF;
END $$;

ALTER TABLE question_bank_items ADD COLUMN IF NOT EXISTS media_url TEXT NULL;
ALTER TABLE question_bank_items ADD COLUMN IF NOT EXISTS media_type TEXT NULL;
ALTER TABLE question_bank_items ADD COLUMN IF NOT EXISTS media_items_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE question_bank_items ADD COLUMN IF NOT EXISTS child_questions_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE question_bank_items ADD COLUMN IF NOT EXISTS metadata_json TEXT NOT NULL DEFAULT '{}';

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

INSERT INTO schema_migrations (id, applied_at)
VALUES ('029_question_types_and_groups', '2026-12-07T09:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
