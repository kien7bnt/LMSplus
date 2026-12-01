-- Migration 019 UP: Chuẩn hóa thang đo độ khó câu hỏi về 1 thang 4 mức (EASY, MEDIUM, HARD, VERY_HARD)
BEGIN;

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
      CHECK (difficulty IS NULL OR difficulty IN ('EASY', 'MEDIUM', 'HARD', 'VERY_HARD'));
  END IF;
END $$;

INSERT INTO schema_migrations (id, applied_at)
VALUES ('019_question_difficulty_4_levels', '2026-12-01T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
