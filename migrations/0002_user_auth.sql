ALTER TABLE app_users ADD COLUMN email_verified_at TEXT;
CREATE TABLE IF NOT EXISTS auth_challenges (
 id TEXT PRIMARY KEY,email_normalized TEXT NOT NULL,code_hash TEXT NOT NULL,request_ip_hash TEXT NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0),expires_at TEXT NOT NULL,consumed_at TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_auth_challenges_email_created ON auth_challenges(email_normalized,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_challenges_ip_created ON auth_challenges(request_ip_hash,created_at DESC);
CREATE TABLE IF NOT EXISTS user_sessions (
 token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES app_users(id),expires_at TEXT NOT NULL,revoked_at TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id,expires_at);
