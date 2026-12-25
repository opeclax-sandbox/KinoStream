-- Historical Telegram catalogue metadata only. No playback URL or approval is created.
ALTER TABLE telegram_media_items ADD COLUMN telegram_post_url TEXT;
ALTER TABLE telegram_media_items ADD COLUMN caption_text TEXT NOT NULL DEFAULT '';
ALTER TABLE telegram_media_items ADD COLUMN message_date TEXT;
ALTER TABLE telegram_media_items ADD COLUMN release_year INTEGER;

CREATE INDEX IF NOT EXISTS idx_telegram_media_message_date
  ON telegram_media_items(message_date DESC);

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
CREATE INDEX IF NOT EXISTS idx_telegram_history_assets_date
  ON telegram_history_assets(message_date DESC);
