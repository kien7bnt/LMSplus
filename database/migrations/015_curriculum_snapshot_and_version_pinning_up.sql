-- Migration 015 UP: Chuan hoa snapshot phien ban Khung chuong trinh, ghim Cohort & Lop mon, danh dau du lieu cu an toan
BEGIN;

ALTER TABLE curricula
  ADD COLUMN IF NOT EXISTS published_version_id TEXT NULL;
ALTER TABLE curricula
  ADD COLUMN IF NOT EXISTS draft_source_version_id TEXT NULL;

ALTER TABLE curriculum_versions
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'PUBLISHED';

ALTER TABLE program_cohorts
  ADD COLUMN IF NOT EXISTS curriculum_version_number INTEGER NULL;
ALTER TABLE program_cohorts
  ADD COLUMN IF NOT EXISTS curriculum_version_label TEXT NULL;
ALTER TABLE program_cohorts
  ADD COLUMN IF NOT EXISTS version_pin_status TEXT NOT NULL DEFAULT 'PINNED';

ALTER TABLE subject_classes
  ADD COLUMN IF NOT EXISTS curriculum_version_id TEXT NULL;
ALTER TABLE subject_classes
  ADD COLUMN IF NOT EXISTS version_pin_status TEXT NOT NULL DEFAULT 'PINNED';

CREATE INDEX IF NOT EXISTS idx_program_cohorts_curr_ver ON program_cohorts(curriculum_version_id);
CREATE INDEX IF NOT EXISTS idx_subject_classes_curr_ver ON subject_classes(curriculum_version_id);

-- Gắn cờ an toàn cho dữ liệu cũ chưa có snapshot phiên bản (không tự ý gán bừa phiên bản mới nhất)
UPDATE program_cohorts
SET version_pin_status = 'LEGACY_NEEDS_REVIEW'
WHERE curriculum_version_id IS NULL
  AND version_pin_status = 'PINNED';

UPDATE subject_classes
SET version_pin_status = CASE
  WHEN id = 'sc_toan5_5a1' THEN 'LEGACY_LIVE_STUDIO'
  ELSE 'LEGACY_NEEDS_REVIEW'
END
WHERE course_id IS NOT NULL
  AND course_version_id IS NULL
  AND version_pin_status = 'PINNED';

INSERT INTO schema_migrations (id, applied_at)
VALUES ('015_curriculum_snapshot_and_version_pinning', '2026-12-01T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

COMMIT;
