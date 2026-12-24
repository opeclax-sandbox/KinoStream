CREATE TABLE IF NOT EXISTS admin_review_audit (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  action TEXT NOT NULL,
  reviewer_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  attestation_json TEXT NOT NULL DEFAULT '{}',
  outcome TEXT NOT NULL CHECK(outcome IN ('pending','succeeded','failed')),
  upstream_status INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_admin_review_audit_created
  ON admin_review_audit(created_at DESC);
