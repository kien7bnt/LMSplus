-- Rollback 033
DROP INDEX IF EXISTS idx_campuses_owner;
DROP INDEX IF EXISTS idx_campuses_dept;
ALTER TABLE campuses DROP COLUMN IF EXISTS created_by;
ALTER TABLE campuses DROP COLUMN IF EXISTS department_id;
