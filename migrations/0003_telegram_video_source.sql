PRAGMA foreign_keys = ON;

-- VOD-only Telegram source catalogue. Credentials stay in external secret storage.
CREATE TABLE IF NOT EXISTS telegram_sources (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK(source_type IN ('channel','group','account','bot')),
  telegram_peer_ref TEXT NOT NULL,
  connector_ref TEXT,
  ingest_mode TEXT NOT NULL DEFAULT 'library' CHECK(ingest_mode IN ('library')),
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
  telegram_post_url TEXT,
  caption_text TEXT NOT NULL DEFAULT '',
  message_date TEXT,
  release_year INTEGER,
  UNIQUE(source_id, telegram_message_ref)
);
CREATE INDEX IF NOT EXISTS idx_telegram_media_public ON telegram_media_items(moderation_status, rights_status, ingest_status, published_at);
CREATE INDEX IF NOT EXISTS idx_telegram_media_source ON telegram_media_items(source_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_telegram_media_message_date ON telegram_media_items(message_date DESC);

CREATE TABLE IF NOT EXISTS telegram_outputs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  output_type TEXT NOT NULL CHECK(output_type IN ('external_hls','external_api')),
  target_ref TEXT,
  status TEXT NOT NULL DEFAULT 'disabled' CHECK(status IN ('disabled','configured','active','error')),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_telegram_outputs_enabled ON telegram_outputs(enabled,status);

CREATE TABLE IF NOT EXISTS telegram_ingest_events (
  event_id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES telegram_sources(id),
  event_type TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  processed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS telegram_history_assets (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES telegram_sources(id),
  telegram_message_ref TEXT NOT NULL,
  telegram_post_url TEXT NOT NULL,
  asset_type TEXT NOT NULL DEFAULT 'photo' CHECK(asset_type IN ('photo')),
  caption_text TEXT NOT NULL DEFAULT '',
  message_date TEXT,
  thumbnail_url TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(source_id, telegram_message_ref)
);
CREATE INDEX IF NOT EXISTS idx_telegram_history_assets_date ON telegram_history_assets(message_date DESC);
