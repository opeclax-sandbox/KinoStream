# Telegram historical catalogue import (Preview only)

## Scope

This change imports the publicly readable history snapshot of `@hcclip` into the KinoStream Telegram VOD review queue.

- 1,020 video-post references.
- 547 photo-post references retained separately as unassigned cover candidates.
- Captions, post dates, Telegram permalinks, and release years parsed from captions when present.
- Import is idempotent by Telegram message ID.
- Every new video record is created with `moderation_status=pending`, `rights_status=pending`, `ingest_status=discovered`, and no playback URL.
- Every photo candidate is retained as a Telegram post reference. The public Telegram connector did not provide original image bytes or direct image URLs for the sampled video posts, so no cover image is fabricated or automatically assigned.

## Admin flow

1. Sign in to the Preview admin.
2. Open Telegram Video Source.
3. Select **Nhập lịch sử @hcclip**.
4. The page loads the committed static manifest in batches of 50 and posts it to the authenticated history-import endpoint.
5. Video records appear in the pending review list. Photo references appear separately for later manual matching.

## API

- `POST /api/telegram/history/import` — authenticated, same-origin import endpoint; accepts at most 100 videos or 100 photo references per request.
- `GET /api/telegram/history/assets` — authenticated list of photo candidates.
- `GET /api/telegram/media` — authenticated Telegram VOD review queue.

The importer creates a disabled source record named `@hcclip` with connector reference `composio-public-readonly`. This is a catalogue snapshot source, not a running Telethon connector connection.

## Publication and rights boundary

Import never sets rights or moderation to approved, never creates a playback URL, and never publishes an item. Public listing continues to require approved moderation, authorized rights, ready ingest, and a non-null playback URL. Re-import updates metadata only and preserves existing moderation and rights decisions.

## Preview isolation

The work is isolated to branch `feat/telegram-history-import-preview-clean`, based on `preview/kinostream-vod-only`. The PR targets that Preview branch, not `main`. No Production deployment or D1 migration is performed by this change until the Preview deployment workflow is explicitly run.
