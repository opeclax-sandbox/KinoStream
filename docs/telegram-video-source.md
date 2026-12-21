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
- VITAMIN.LIVE player integration: `src/App.tsx` loads approved Telegram VOD into Discover and approved Telegram Live sessions into the Live tab.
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
| GET | `/api/telegram/connector/sources` | Signed manifest of enabled sources for the connector |
| GET | `/api/telegram/connector/outputs` | Signed manifest of enabled output targets for the streaming bridge |
| GET | `/api/telegram/connector/outputs` | Signed manifest of enabled output targets for the stream bridge |
| POST | `/api/telegram/ingest/webhook` | Receive signed connector events |
| GET | `/api/public/telegram/media` | List only approved, rights-authorized, ready VOD |
| GET | `/api/public/telegram/live` | List active live sessions with playback URLs |

### Connector webhook contract

Headers:
- `x-ingest-timestamp`: Unix timestamp in seconds.
- `x-ingest-signature`: lowercase hex HMAC-SHA256 of `<timestamp>.<raw-request-body>`.

The timestamp window is five minutes. Events are idempotent by `eventId`.

For signed connector GET requests, use the same headers but sign `<timestamp>.GET.<request-path>`. For the ingest webhook POST, sign `<timestamp>.<exact-raw-request-body>`. Both signatures are lowercase hexadecimal HMAC-SHA256 using `TELEGRAM_INGEST_WEBHOOK_SECRET`.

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

Cloudflare Workers are the control plane, not the MTProto/FFmpeg media worker. The repository now contains source code for a persistent Python/Telethon + FFmpeg + R2 connector in `telegram-connector/`. It is not running or provisioned yet. It handles new Telegram video messages for the library pipeline. It does not implement Telegram live/group-call capture. The connector must run in a persistent Python container with:
1. Telegram API ID/hash and an authorized account session or bot token in secret storage.
2. Source polling/event subscriptions for each configured channel/group/account.
3. The included connector downloads new video messages, packages HLS with FFmpeg, uploads playlist/segments to R2 and calls the signed webhook.
4. A separate PyTgCalls/group-call capture adapter is still required for Telegram live/group-call inputs; it is not implemented by forwarding a Telegram message URL.
5. Cloudflare Stream Live or another RTMP ingest provider and its output fan-out bridge are still required for RTMP output.
6. Signed callback delivery to `/api/telegram/ingest/webhook` is implemented in the included connector.

A Telegram channel video post is a VOD source, not automatically a continuous live stream. Live relay is only active when the connector can supply a real-time media input from an authorized Telegram live/group-call session.

## Preview activation checklist

1. Review this feature branch and run CI.
2. Apply `0003_telegram_video_source.sql` only to the Preview D1 database after review.
3. Configure `TELEGRAM_INGEST_WEBHOOK_SECRET` as a Worker secret (32+ random characters).
4. Build and deploy only the Preview Worker after explicit approval.
5. Provision `telegram-connector/` with account sessions and R2 credentials; verify heartbeat, HLS upload and webhook signatures. Provision the separate live capture/streaming bridge before testing Live Relay.
6. Test one authorized Telegram source with a short test clip; verify HLS playback and rights/moderation gates.
7. Test live relay and RTMP output independently before enabling any public output.
8. Keep Production database, Worker, routes and DNS unchanged until separate approval.

## Important status

This branch implements the D1 control-plane schema, Worker API, mobile management page and the source code for the VOD connector runtime. It does **not** claim that Telegram is already connected, the connector container is running, Preview has been deployed, Telegram live/group-call capture is working, or RTMP destinations are provisioned.
