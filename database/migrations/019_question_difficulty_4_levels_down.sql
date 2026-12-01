-- Migration 019 DOWN: Hoàn nguyên thang độ khó câu hỏi về 3 mức (EASY, MEDIUM, HARD)
BEGIN;

UPDATE question_bank_items
SET difficulty = 'HARD'
WHERE difficulty = 'VERY_HARD';

UPDATE resource_assets
SET difficulty = 'HARD'
WHERE difficulty = 'VERY_HARD';

DO $$
DECLARE
  r RECORD;
BEGIN
  IF to_regclass('public.resource_assets') IS NOT NULL THEN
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
      CHECK (difficulty IS NULL OR difficulty IN ('EASY', 'MEDIUM', 'HARD'));
  END IF;
END $$;

DELETE FROM schema_migrations WHERE id = '019_question_difficulty_4_levels';

COMMIT;
