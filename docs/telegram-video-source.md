# Telegram VOD Source — Preview implementation

## Scope

This control plane imports authorized Telegram video messages into the moderated VOD catalog.

- Multiple sources: channel, group, account and bot.
- Source mode is fixed to the video library.
- Video metadata, thumbnails and playback are ingested for moderation.
- Public VOD is exposed only after moderation approval, rights authorization, successful processing and a valid HTTPS playback URL.
- External HTTPS HLS/API output targets are supported.

Live relay, live-session ingestion, RTMP destinations, Creator Live Studio and public live APIs have been removed from the application. Their routes return `404 not_found`. Historical D1 tables, records and migrations are retained without deletion.

## Current repository integration

- Worker: `worker.ts`
- API handlers: `functions/api/telegram/index.ts`
- Telegram VOD source manager: `src/TelegramSourceApp.tsx`
- D1 schema: `migrations/0003_telegram_video_source.sql`
- Preview Worker: `kinostream-preview`
- Preview D1 binding: `vitamin-live-preview`

## API

Admin endpoints require the existing signed KinoStream admin session cookie and same-origin requests.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/telegram/sources` | List configured Telegram sources |
| POST | `/api/telegram/sources` | Register a video-library source; starts disabled |
| PATCH | `/api/telegram/sources/:id` | Enable/disable a source |
| GET | `/api/telegram/media` | List ingested media for moderation |
| PATCH | `/api/telegram/media/:id/review` | Set moderation and rights state |
| GET/POST | `/api/telegram/outputs` | List or register HTTPS output targets |
| PATCH | `/api/telegram/outputs/:id` | Enable/disable an output |
| GET | `/api/telegram/connector/sources` | Signed manifest of enabled video sources |
| GET | `/api/telegram/connector/outputs` | Signed manifest of enabled output targets |
| POST | `/api/telegram/ingest/webhook` | Receive signed connector events |
| GET | `/api/public/telegram/media` | List only approved, rights-authorized, ready VOD |

## Connector webhook contract

Headers:
- `x-ingest-timestamp`: Unix timestamp in seconds.
- `x-ingest-signature`: lowercase hex HMAC-SHA256 of `<timestamp>.<raw-request-body>`.

The timestamp window is five minutes. Events are idempotent by `eventId`.

Supported events:
- `source.heartbeat`
- `source.error`
- `media.discovered`
- `media.ready`

The connector sends only metadata and HTTPS playback URLs. It must not send Telegram login codes, API hashes, session strings, bot tokens or raw authorization headers.

## Security and rights controls

- Telegram MTProto sessions and bot tokens must live in the connector's secret store, never in D1 or browser storage.
- Sources are created disabled and must be explicitly enabled.
- Every discovered media item starts pending. It is not returned by public catalog APIs until moderation is approved, distribution rights are authorized, ingest is ready and a playback URL exists.
- Only HTTPS playback and thumbnail URLs are accepted.
- Webhook signatures are time-bound and event IDs are deduplicated.
- Only content the connected Telegram account is authorized to access and redistribute may be ingested.

## Runtime boundary

Cloudflare Workers are the control plane, not the MTProto/FFmpeg media worker. The persistent Python/Telethon + FFmpeg + R2 connector in `telegram-connector/` handles new Telegram video messages. It must run in a persistent container with Telegram credentials, R2 credentials and webhook secrets stored outside Git and D1.

The connector is not considered operational until its runtime is deployed, secrets are installed, a source is explicitly authorized and enabled, and a heartbeat plus a playable HLS test are verified.

## Preview safety

- Use the isolated Preview D1 and fixed Preview Worker URL.
- Production, DNS and existing database contents remain unchanged.
- Do not delete legacy creator/live tables or rows as part of this removal.
