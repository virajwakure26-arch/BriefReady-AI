-- BriefReady PostgreSQL Migration 001 (Optional Self-Hosted Deployment)
-- Note: By default, BriefReady runs zero-config with atomic local JSON persistence (server/store.ts).
-- Apply this schema when deploying BriefReady against a self-hosted PostgreSQL database.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS briefs (
  id TEXT PRIMARY KEY,
  owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  analysis_mode TEXT NOT NULL,
  model_used TEXT NOT NULL,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  approval_status TEXT NOT NULL DEFAULT 'draft',
  approved_version_number INTEGER,
  payload JSONB NOT NULL,
  last_client_feedback_at TIMESTAMPTZ,
  trashed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_briefs_owner_id ON briefs(owner_id);
CREATE INDEX IF NOT EXISTS idx_briefs_updated_at ON briefs(updated_at DESC);

CREATE TABLE IF NOT EXISTS review_links (
  id TEXT PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  token_preview TEXT NOT NULL,
  label TEXT NOT NULL,
  client_name TEXT NOT NULL DEFAULT '',
  client_email TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  last_accessed_at TIMESTAMPTZ,
  used_for_approval_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_review_links_brief_id ON review_links(brief_id);

CREATE TABLE IF NOT EXISTS verified_approvals (
  id TEXT PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  review_link_id TEXT NOT NULL REFERENCES review_links(id) ON DELETE RESTRICT,
  client_name TEXT NOT NULL,
  client_email TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  version_number INTEGER NOT NULL,
  verified_by_token BOOLEAN NOT NULL DEFAULT TRUE,
  approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  brief_title TEXT NOT NULL,
  type TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  message TEXT NOT NULL,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at DESC);
