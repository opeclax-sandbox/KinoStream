# Telegram Video Source — Preview implementation

## Scope

This feature adds a multi-source Telegram control plane to VITAMIN.LIVE with two ingest modes:
- **Library:** discover Telegram video messages, normalize metadata, transcode to HLS/MP4 and place them in the moderated VOD catalog.
- **Live relay:** hand off a supported Telegram live input to a dedicated streaming bridge, which creates an HLS playback output and optional RTMP destinations.
- **Multiple sources:** channel, group, account and bot source records.
- **Outputs:** VITAMIN.LIVE public catalog/live APIs, external HLS/API consumers, and RTMP destinations managed by the streaming bridge.

## Current repository integration

- Worker: `worker.ts`
- API handlers: `functions/api/telegram/index.ts`
- D1 schema: `migrations/0003_telegram_video_source.sql`
- Existing Preview Worker: `kinostream-preview`
- Existing D1 binding: `vitamin-live-preview`
- Feature branch: `feature/telegram-video-source`

The feature branch adds the control-plane schema and authenticated APIs. It does not deploy the Worker or apply the migration to D1.

## API

Admin endpoints require the existing signed KinoStream admin session cookie and same-origin requests.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/telegram/sources` | List configured Telegram sources |
| POST | `/api/telegram/sources` | Register a source; starts disabled |
| PATCH | `/api/telegram/sources/:id` | Enable/disable a source or change ingest mode |
| GET | `/api/telegram/media` | List ingested media for moderation |
| PATCH | `/api/telegram/media/:id/review` | Set moderation and rights state |
| GET | `/api/telegram/live` | List live relay sessions |
| GET/POST | `/api/telegram/outputs` | List or register output targets |
| PATCH | `/api/telegram/outputs/:id` | Enable/disable an output |
| POST | `/api/telegram/ingest/webhook` | Receive signed connector events |
| GET | `/api/public/telegram/media` | List only approved, rights-authorized, ready VOD |
| GET | `/api/public/telegram/live` | List active live sessions with playback URLs |

### Connector webhook contract

Headers:
- `x-ingest-timestamp`: Unix timestamp in seconds.
- `x-ingest-signature`: lowercase hex HMAC-SHA256 of `<timestamp>.<raw-request-body>`.

The timestamp window is five minutes. Events are idempotent by `eventId`.

Supported events:
- `source.heartbeat`
- `source.error`
- `media.discovered`
- `media.ready`
- `live.started`
- `live.updated`
- `live.ended`

The connector sends only metadata and HTTPS playback URLs. It must not send Telegram login codes, API hashes, session strings, bot tokens, RTMP secrets or raw authorization headers.

## Security and rights controls

- Telegram MTProto sessions and bot tokens must live in the connector's secret store, never in D1 or browser storage.
- Sources are created disabled and must be explicitly enabled.
- Every discovered media item starts pending. It is not returned by public catalog APIs until moderation is approved, distribution rights are marked authorized, ingest is ready and a playback URL exists.
- Only HTTPS playback and thumbnail URLs are accepted.
- RTMP credentials are not stored in D1. The bridge provisions them in its secret store.
- Webhook signatures are time-bound and event IDs are deduplicated.
- Only content the connected Telegram account is authorized to access and redistribute may be ingested.

## Runtime boundary and remaining integration work

Cloudflare Workers are the control plane, not the MTProto/FFmpeg media worker. The current repository does not contain a running Telegram MTProto connector or a media-transcoding runtime. Those processes must run in a Node/Python container or compatible media worker with:
1. Telegram API ID/hash and an authorized account session or bot token in secret storage.
2. Source polling/event subscriptions for each configured channel/group/account.
3. Media download to temporary storage, FFmpeg HLS packaging, and upload to R2 or an equivalent object store.
4. A streaming adapter for Telegram live/group-call inputs. Telegram live/group-call capture is a separate adapter; it is not implemented by simply forwarding a Telegram message URL.
5. Cloudflare Stream Live or another RTMP ingest provider for RTMP output fan-out.
6. Signed callback delivery to `/api/telegram/ingest/webhook`.

A Telegram channel video post is a VOD source, not automatically a continuous live stream. Live relay is only active when the connector can supply a real-time media input from an authorized Telegram live/group-call session.

## Preview activation checklist

1. Review this feature branch and run CI.
2. Apply `0003_telegram_video_source.sql` only to the Preview D1 database after review.
3. Configure `TELEGRAM_INGEST_WEBHOOK_SECRET` as a Worker secret (32+ random characters).
4. Build and deploy only the Preview Worker after explicit approval.
5. Provision the external connector and streaming bridge; verify heartbeat and webhook signatures.
6. Test one authorized Telegram source with a short test clip; verify HLS playback and rights/moderation gates.
7. Test live relay and RTMP output independently before enabling any public output.
8. Keep Production database, Worker, routes and DNS unchanged until separate approval.

## Important status

This branch implements the D1 control-plane schema and Worker API contract. It does **not** claim that Telegram is already connected, video files are being downloaded/transcoded, live relay is running, RTMP destinations are provisioned, or Preview has been deployed.
