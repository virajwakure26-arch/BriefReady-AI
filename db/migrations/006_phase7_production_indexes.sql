-- Phase 7: Production Deployment & Demo Isolation Migration (PostgreSQL)
-- Run after 001_initial_schema.sql .. 005_phase6_security_reliability.sql

-- 1. Track applied migration filenames idempotently
CREATE TABLE IF NOT EXISTS schema_migrations (
  filename TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Index demo/sample flag so hackathon demo resets never scan real client projects
CREATE INDEX IF NOT EXISTS idx_briefs_is_sample
  ON briefs(is_sample)
  WHERE is_sample = TRUE;

-- 3. Active non-trashed brief listing index for fast production dashboards
CREATE INDEX IF NOT EXISTS idx_briefs_active_updated
  ON briefs(updated_at DESC)
  WHERE trashed_at IS NULL;

-- 4. Guard against negative export sizes
ALTER TABLE document_exports
  DROP CONSTRAINT IF EXISTS document_exports_size_positive;

ALTER TABLE document_exports
  ADD CONSTRAINT document_exports_size_positive CHECK (size_bytes >= 0);
