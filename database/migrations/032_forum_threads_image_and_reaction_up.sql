-- Migration 032 UP: Add missing forum columns on PostgreSQL (`image_url` on threads, `reaction_type` on helpful)
-- Idempotent for repeated PostgreSQL 18 startup execution. Matches masterSchema.mjs for SQLite parity.
BEGIN;

ALTER TABLE teaching_forum_threads
  ADD COLUMN IF NOT EXISTS image_url TEXT NULL;

ALTER TABLE teaching_forum_helpful
  ADD COLUMN IF NOT EXISTS reaction_type TEXT NOT NULL DEFAULT 'LIKE';

INSERT INTO schema_migrations (id, applied_at)
VALUES ('032_forum_threads_image_and_reaction', CURRENT_TIMESTAMP::TEXT)
ON CONFLICT (id) DO NOTHING;

COMMIT;
