# Telegram historical catalogue import (Preview only)

## Scope

This imports the publicly readable history snapshot of `@hcclip` into the KinoStream Telegram VOD review queue.

- 1,020 video-post references.
- 547 photo-post references retained separately as unassigned cover candidates.
- Captions, post dates, Telegram permalinks, and release years parsed from captions when present.
- Idempotent by Telegram message ID.
- New video records remain `moderation_status=pending`, `rights_status=pending`, `ingest_status=discovered`, with no playback URL.
- Photo candidates are Telegram post references only. The public connector did not provide original image bytes or direct image URLs for the sampled video posts, so no cover is fabricated or auto-assigned.

## Admin flow

1. Sign in to the Preview admin.
2. Open Telegram Video Source.
3. Select **Nhập lịch sử @hcclip**.
4. The page loads the committed manifest and posts it in batches of 50.
5. Video records appear in the pending queue. Photo references appear separately for manual matching.

## API

- `POST /api/telegram/history/import` — authenticated, same-origin; max 100 videos or 100 photo references per request.
- `GET /api/telegram/history/assets` — authenticated photo-candidate list.
- `GET /api/telegram/media` — authenticated VOD review queue.

The importer creates a disabled `@hcclip` source with connector reference `composio-public-readonly`. It is a static snapshot, not a live Telethon connection.

## Publication and rights

Import never approves rights or moderation, never creates playback URLs, and never publishes content. Public listing still requires approved moderation, authorized rights, ready ingest, and a non-null playback URL. Re-import updates metadata only and preserves moderation/rights decisions.

## Current Preview state

The migration has been applied to the isolated `kinostream-preview-db`. The Preview database currently contains 1,020 unique video records and 547 unique photo candidates for `@hcclip`. All 1,020 videos are pending moderation, pending rights, discovered, and have no playback URL; no record currently meets the public publication conditions. All 547 photo candidates have Telegram permalinks but no direct image URL or image bytes.

The import button remains available for an idempotent re-import from the admin page. It sends batches of 100 with a short pause between requests.

## Isolation

Feature branch: `feat/telegram-history-import-preview-v2`. Base: `fix/vod-only-catalog-integrity-preview`. No changes to `main` and no Production deployment. The Preview D1 migration and metadata import affect only `kinostream-preview-db`.

## Preview-only restoration status

- The isolated Preview database is `kinostream-preview-db`; `main` and Production remain unchanged.
- The VOD-only migration set retains member authentication and admin review audit tables, but excludes creator/live-room/live-event and Telegram live-session migrations.
- Historical Telegram references remain private and pending: 1,020 video posts and 547 photo-post references. No playback URLs or cover assets are synthesized.
- The active deployment is gated on Preview build, Worker tests, and VOD playback verification.
