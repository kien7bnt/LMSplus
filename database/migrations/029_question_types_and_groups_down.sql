-- Migration 029 DOWN: Revert extended question types & media columns/table
BEGIN;

DROP TABLE IF EXISTS question_media_files;

ALTER TABLE question_bank_items DROP COLUMN IF EXISTS metadata_json;
ALTER TABLE question_bank_items DROP COLUMN IF EXISTS child_questions_json;
ALTER TABLE question_bank_items DROP COLUMN IF EXISTS media_items_json;
ALTER TABLE question_bank_items DROP COLUMN IF EXISTS media_type;
ALTER TABLE question_bank_items DROP COLUMN IF EXISTS media_url;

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

    DELETE FROM question_bank_items
    WHERE question_type NOT IN ('SINGLE_CHOICE','MULTIPLE_CHOICE','TRUE_FALSE','FILL_BLANK','SHORT_ANSWER');

    ALTER TABLE question_bank_items
      ADD CONSTRAINT question_bank_items_question_type_check
      CHECK (question_type IN (
        'SINGLE_CHOICE',
        'MULTIPLE_CHOICE',
        'TRUE_FALSE',
        'FILL_BLANK',
        'SHORT_ANSWER'
      ));
  END IF;
END $$;

DELETE FROM schema_migrations WHERE id = '029_question_types_and_groups';

COMMIT;
