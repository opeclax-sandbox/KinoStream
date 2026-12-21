-- Add an explicit playback endpoint for rooms whose provider permits public viewing.
-- The value stays NULL until a compliant streaming provider issues a playback URL.
ALTER TABLE live_rooms ADD COLUMN playback_url TEXT;
