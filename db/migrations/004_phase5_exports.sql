-- BriefReady Phase 5: Document Exports & Immutable Export History
-- Additive migration preserving all Phase 1-4 tables and triggers.

CREATE TABLE IF NOT EXISTS document_exports (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  project_title TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  version_id TEXT NOT NULL,
  document_type TEXT NOT NULL CHECK (document_type IN (
    'complete_brief',
    'requirements_only',
    'approval_report',
    'scope_change_report',
    'evidence_verification_report',
    'ai_trust_report'
  )),
  document_name TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('pdf', 'markdown', 'json', 'html')),
  sections JSONB NOT NULL DEFAULT '[]'::jsonb,
  exported_by TEXT NOT NULL,
  exported_by_role TEXT NOT NULL DEFAULT 'developer',
  exported_by_user_id TEXT NULL,
  exported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  mime_type TEXT NOT NULL,
  filename TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  content_hash TEXT NOT NULL,
  approval_status_at_export TEXT NOT NULL,
  approved_version_at_export INTEGER NULL,
  is_historical_version BOOLEAN NOT NULL DEFAULT FALSE,
  storage_key TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_document_exports_project_date
  ON document_exports (project_id, exported_at DESC);

CREATE INDEX IF NOT EXISTS idx_document_exports_version
  ON document_exports (project_id, version_number);

-- Enforce immutability on exported document records (append-only history)
CREATE OR REPLACE FUNCTION prevent_document_export_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Export history records are immutable and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_immutable_document_exports ON document_exports;
CREATE TRIGGER trg_immutable_document_exports
  BEFORE UPDATE OR DELETE ON document_exports
  FOR EACH ROW EXECUTE FUNCTION prevent_document_export_mutation();
