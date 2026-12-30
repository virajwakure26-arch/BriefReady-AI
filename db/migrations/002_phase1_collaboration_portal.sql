-- BriefReady Phase 1: Real Client Collaboration Portal Migration
-- Additive migration on top of 001_initial_schema.sql (PostgreSQL 14+)

CREATE TABLE IF NOT EXISTS client_feedback (
  id TEXT PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('item', 'deliverable', 'change')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'rejected', 'clarification_requested', 'change_suggested')),
  comment TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  suggested_wording TEXT NOT NULL DEFAULT '',
  client_name TEXT NOT NULL DEFAULT '',
  developer_resolution TEXT NOT NULL DEFAULT 'pending' CHECK (developer_resolution IN ('pending', 'accepted', 'rejected', 'responded')),
  developer_response TEXT NOT NULL DEFAULT '',
  developer_resolved_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (brief_id, target_id)
);

CREATE INDEX IF NOT EXISTS idx_client_feedback_brief ON client_feedback(brief_id);

CREATE TABLE IF NOT EXISTS client_comments (
  id TEXT PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  author_role TEXT NOT NULL CHECK (author_role IN ('client', 'developer')),
  author_name TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_client_comments_target ON client_comments(brief_id, target_id, created_at);

CREATE TABLE IF NOT EXISTS approval_records (
  id TEXT PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  version_id TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  review_link_id TEXT NOT NULL REFERENCES review_links(id),
  review_token_preview TEXT NOT NULL DEFAULT '',
  client_name TEXT NOT NULL,
  client_email TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  unresolved_count_at_approval INTEGER NOT NULL DEFAULT 0,
  approval_status TEXT NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('approved')),
  verified_by_token BOOLEAN NOT NULL DEFAULT TRUE,
  approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Idempotency guarantee: same review link cannot duplicate approval for the same version
  UNIQUE (review_link_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_approval_records_brief ON approval_records(brief_id, approved_at DESC);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  title TEXT NOT NULL,
  source TEXT NOT NULL,
  actor TEXT NOT NULL,
  requirement_affected TEXT NOT NULL DEFAULT '',
  before_text TEXT,
  after_text TEXT,
  approval_status TEXT NOT NULL DEFAULT '',
  version_number INTEGER,
  change_request_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_events_brief ON audit_events(brief_id, created_at DESC);
