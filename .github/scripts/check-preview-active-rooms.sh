#!/usr/bin/env bash
set -euo pipefail

query_preview() {
  npx --yes wrangler@4 d1 execute kinostream-preview-db --remote --json --command "$1"
}

schema=$(query_preview "SELECT COUNT(*) AS room_table_count FROM sqlite_master WHERE type='table' AND name='live_rooms'")
table_count=$(jq -er '
  if length == 1 and .[0].success == true and (.[0].results | length) == 1
     and (.[0].results[0].room_table_count == 0 or .[0].results[0].room_table_count == 1)
  then .[0].results[0].room_table_count
  else error("Could not verify the Preview D1 live_rooms schema")
  end' <<< "$schema")
if [[ "$table_count" == 0 ]]; then
  echo "Preview live_rooms table does not exist yet; no rooms to reconcile."
  exit 0
fi

rooms=$(query_preview "
  SELECT COUNT(*) AS duplicate_creators
  FROM (
    SELECT creator_id
    FROM live_rooms
    WHERE status IN ('scheduled','live')
    GROUP BY creator_id HAVING COUNT(*) > 1
  )")
duplicates=$(jq -er '
  if length == 1 and .[0].success == true and (.[0].results | length) == 1
     and (.[0].results[0].duplicate_creators | type) == "number"
     and .[0].results[0].duplicate_creators >= 0
  then .[0].results[0].duplicate_creators
  else error("Could not verify the Preview D1 active-room count")
  end' <<< "$rooms")
if [[ "$duplicates" != 0 ]]; then
  echo "::error::Preview rollout stopped: $duplicates creator(s) have duplicate active rooms. Follow docs/preview-active-room-recovery.md before retrying."
  exit 1
fi

echo "Preview D1 has no duplicate active rooms."
