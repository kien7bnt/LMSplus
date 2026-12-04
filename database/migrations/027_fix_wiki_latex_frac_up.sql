-- Migration 027 UP: Repair corrupted ASCII form-feed (\f + rac) back to \frac in Wiki and text columns
BEGIN;

UPDATE course_wiki_pages
SET content_markdown = REPLACE(content_markdown, chr(12) || 'rac', $sql$\frac$sql$),
    summary = REPLACE(summary, chr(12) || 'rac', $sql$\frac$sql$)
WHERE content_markdown LIKE '%' || chr(12) || 'rac%'
   OR summary LIKE '%' || chr(12) || 'rac%';

UPDATE course_wiki_revisions
SET content_markdown = REPLACE(content_markdown, chr(12) || 'rac', $sql$\frac$sql$)
WHERE content_markdown LIKE '%' || chr(12) || 'rac%';

UPDATE question_bank_items
SET prompt = REPLACE(prompt, chr(12) || 'rac', $sql$\frac$sql$),
    explanation = REPLACE(explanation, chr(12) || 'rac', $sql$\frac$sql$)
WHERE prompt LIKE '%' || chr(12) || 'rac%'
   OR explanation LIKE '%' || chr(12) || 'rac%';

UPDATE assignment_bank_items
SET description = REPLACE(description, chr(12) || 'rac', $sql$\frac$sql$),
    instructions = REPLACE(instructions, chr(12) || 'rac', $sql$\frac$sql$)
WHERE description LIKE '%' || chr(12) || 'rac%'
   OR instructions LIKE '%' || chr(12) || 'rac%';

UPDATE class_assignments
SET instructions = REPLACE(instructions, chr(12) || 'rac', $sql$\frac$sql$)
WHERE instructions LIKE '%' || chr(12) || 'rac%';

INSERT INTO schema_migrations (id, applied_at)
VALUES ('027_fix_wiki_latex_frac', '2026-12-04T09:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
