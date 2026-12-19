-- Resolve any preexisting duplicate active rooms through the creator workflow
-- before applying this migration; do not silently abandon provider inputs.
CREATE UNIQUE INDEX IF NOT EXISTS idx_live_rooms_one_active_per_creator
  ON live_rooms(creator_id) WHERE status IN ('scheduled','live');
