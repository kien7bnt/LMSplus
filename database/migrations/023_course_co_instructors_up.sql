-- Migration 023 UP: Add co_instructor_ids_json column to courses for multi-author support
ALTER TABLE courses
  ADD COLUMN IF NOT EXISTS co_instructor_ids_json TEXT NOT NULL DEFAULT '[]';
