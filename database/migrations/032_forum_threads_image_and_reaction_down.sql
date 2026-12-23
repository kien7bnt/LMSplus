-- Migration 032 DOWN: Revert forum `image_url` and `reaction_type` columns
BEGIN;

ALTER TABLE teaching_forum_helpful DROP COLUMN IF EXISTS reaction_type;
ALTER TABLE teaching_forum_threads DROP COLUMN IF EXISTS image_url;

DELETE FROM schema_migrations WHERE id = '032_forum_threads_image_and_reaction';

COMMIT;
