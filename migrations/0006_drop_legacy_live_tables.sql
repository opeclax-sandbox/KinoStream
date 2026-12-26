-- Legacy Live tables are empty and no longer used by the VOD-only Preview.
-- Drop dependent tables first; retain user/account and creator profile data.
DROP TABLE IF EXISTS telegram_live_sessions;
DROP TABLE IF EXISTS live_events;
DROP TABLE IF EXISTS live_rooms;
