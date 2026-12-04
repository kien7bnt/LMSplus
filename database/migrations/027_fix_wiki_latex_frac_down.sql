-- Migration 027 DOWN: Revert migration marker (non-destructive; preserves repaired \frac text)
BEGIN;

DELETE FROM schema_migrations WHERE id = '027_fix_wiki_latex_frac';

COMMIT;
