-- BriefReady Phase 4: Advanced Version History, Document Comparison & Immutable Audit Timeline
-- Additive migration on top of 001_initial_schema.sql and 002_phase1_collaboration_portal.sql (PostgreSQL 14+)

-- 1. Extend brief_versions with full Phase 4 lineage, hashing, actor roles, and snapshots
ALTER TABLE IF EXISTS brief_versions
  ADD COLUMN IF NOT EXISTS version_id TEXT,
  ADD COLUMN IF NOT EXISTS actor_role TEXT NOT NULL DEFAULT 'developer'
    CHECK (actor_role IN ('developer', 'client', 'ai_system', 'verification_system')),
  ADD COLUMN IF NOT EXISTS previous_version_id TEXT,
  ADD COLUMN IF NOT EXISTS previous_version_number INTEGER,
  ADD COLUMN IF NOT EXISTS restored_from_version_number INTEGER,
  ADD COLUMN IF NOT EXISTS content_hash TEXT,
  ADD COLUMN IF NOT EXISTS deliverables_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS sections_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS approval_status_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS approved_version_snapshot INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS idx_brief_versions_unique_hash
  ON brief_versions(brief_id, content_hash)
  WHERE content_hash IS NOT NULL AND restored_from_version_number IS NULL;

-- 2. Extend audit_events with strict event types, verified actor roles, and linked entities
ALTER TABLE IF EXISTS audit_events
  ADD COLUMN IF NOT EXISTS event_type TEXT NOT NULL DEFAULT 'brief_version_created',
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS actor_role TEXT NOT NULL DEFAULT 'developer'
    CHECK (actor_role IN ('developer', 'client', 'ai_system', 'verification_system')),
  ADD COLUMN IF NOT EXISTS actor_verified BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS version_id TEXT,
  ADD COLUMN IF NOT EXISTS requirement_id TEXT,
  ADD COLUMN IF NOT EXISTS immutable BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS dedup_key TEXT;

CREATE INDEX IF NOT EXISTS idx_audit_events_filters
  ON audit_events(brief_id, event_type, actor_role, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_events_requirement
  ON audit_events(brief_id, requirement_id)
  WHERE requirement_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_audit_events_scope_change
  ON audit_events(brief_id, change_request_id)
  WHERE change_request_id IS NOT NULL;

-- 3. Prevent UPDATE or DELETE on historical audit_events at the database trigger level
CREATE OR REPLACE FUNCTION reject_audit_event_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_events records are append-only and immutable';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_events_no_update ON audit_events;
CREATE TRIGGER trg_audit_events_no_update
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW
  EXECUTE FUNCTION reject_audit_event_mutation();
