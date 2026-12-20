PRAGMA foreign_keys = ON;

-- Telegram Video Source control plane. Telegram credentials and MTProto session
-- material are deliberately kept in the external connector secret store.
CREATE TABLE IF NOT EXISTS telegram_sources (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK(source_type IN ('channel','group','account','bot')),
  telegram_peer_ref TEXT NOT NULL,
  connector_ref TEXT,
  ingest_mode TEXT NOT NULL DEFAULT 'both' CHECK(ingest_mode IN ('library','live','both')),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','connected','degraded','disabled','revoked')),
  last_seen_at TEXT,
  last_error_code TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(source_type, telegram_peer_ref)
);
CREATE INDEX IF NOT EXISTS idx_telegram_sources_status ON telegram_sources(status, enabled);

CREATE TABLE IF NOT EXISTS telegram_media_items (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES telegram_sources(id),
  telegram_message_ref TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  mime_type TEXT,
  duration_seconds INTEGER,
  file_size_bytes INTEGER,
  thumbnail_url TEXT,
  playback_url TEXT,
  playback_type TEXT CHECK(playback_type IN ('hls','mp4','dash')),
  rights_status TEXT NOT NULL DEFAULT 'pending' CHECK(rights_status IN ('pending','authorized','rejected','expired')),
  moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK(moderation_status IN ('pending','approved','blocked')),
  ingest_status TEXT NOT NULL DEFAULT 'discovered' CHECK(ingest_status IN ('discovered','queued','processing','ready','failed')),
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(source_id, telegram_message_ref)
);
CREATE INDEX IF NOT EXISTS idx_telegram_media_public ON telegram_media_items(moderation_status, rights_status, ingest_status, published_at);
CREATE INDEX IF NOT EXISTS idx_telegram_media_source ON telegram_media_items(source_id, created_at DESC);

CREATE TABLE IF NOT EXISTS telegram_live_sessions (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES telegram_sources(id),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'created' CHECK(status IN ('created','connecting','live','ended','failed')),
  moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK(moderation_status IN ('pending','approved','blocked')),
  rights_status TEXT NOT NULL DEFAULT 'pending' CHECK(rights_status IN ('pending','authorized','rejected','expired')),
  ingest_ref TEXT,
  playback_url TEXT,
  playback_type TEXT CHECK(playback_type IN ('hls','dash')),
  started_at TEXT,
  ended_at TEXT,
  last_error_code TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_telegram_live_status ON telegram_live_sessions(status, created_at DESC);

CREATE TABLE IF NOT EXISTS telegram_outputs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  output_type TEXT NOT NULL CHECK(output_type IN ('vitamin_live','external_hls','external_api','rtmp')),
  target_ref TEXT,
  status TEXT NOT NULL DEFAULT 'disabled' CHECK(status IN ('disabled','configured','active','error')),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_telegram_outputs_enabled ON telegram_outputs(enabled, status);

CREATE TABLE IF NOT EXISTS telegram_ingest_events (
  event_id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES telegram_sources(id),
  event_type TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  processed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
