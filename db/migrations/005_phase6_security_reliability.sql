-- Phase 6: Security, RBAC, Sessions & Reliability Migration (PostgreSQL)
-- Run after 001_initial_schema.sql .. 004_phase5_exports.sql

-- 1. Role-based access control on developer/admin accounts (least privilege default)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS role VARCHAR(20) NOT NULL DEFAULT 'developer';

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_role_check;

ALTER TABLE users
  ADD CONSTRAINT users_role_check CHECK (role IN ('developer', 'admin'));

-- 2. Persistent server-side session tokens (SHA-256 hash only — never raw tokens)
CREATE TABLE IF NOT EXISTS user_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON user_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_at ON user_sessions(expires_at) WHERE revoked_at IS NULL;

-- 3. Composite performance & pagination indexes
CREATE INDEX IF NOT EXISTS idx_briefs_owner_updated_at
  ON briefs(owner_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_events_project_timestamp
  ON audit_events(project_id, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_audit_events_actor_role
  ON audit_events(project_id, actor_role, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_document_exports_project_exported_at
  ON document_exports(project_id, exported_at DESC);

CREATE INDEX IF NOT EXISTS idx_review_links_active_lookup
  ON review_links(token_hash)
  WHERE revoked_at IS NULL;

-- 4. Data integrity constraints
ALTER TABLE briefs
  ADD CONSTRAINT briefs_title_non_empty CHECK (LENGTH(TRIM(title)) > 0);
