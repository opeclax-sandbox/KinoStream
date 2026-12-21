# Telegram Connector Runtime

This container is the external Telegram/FFmpeg media worker. It is intentionally separate from Cloudflare Workers because MTProto sessions, long-running subscriptions, media downloads and FFmpeg packaging are not suitable for the request/response Worker runtime.

## Implemented

- Multiple Telegram account sessions keyed by `connector_ref`.
- Polls the signed Preview source manifest.
- Subscribes to new messages in configured channels/groups/accounts.
- Downloads video messages, packages HLS with FFmpeg, uploads playlists/segments to Cloudflare R2 through the S3-compatible API.
- Sends signed `media.ready`, `source.heartbeat` and `source.error` callbacks.
- Does not store Telegram sessions in D1 or send them to the Worker.

## Run

1. Create an authorized Telegram API application and obtain API ID/hash.
2. Create a Telethon StringSession for each authorized account and put the session strings in `TELEGRAM_ACCOUNTS_JSON` in the runtime secret manager.
3. Configure the same 32+ character `TELEGRAM_INGEST_WEBHOOK_SECRET` as a Worker secret and a runtime secret.
4. Create an R2 bucket and scoped S3 credentials. Configure its public/custom HTTPS base URL.
5. Build and run this container in a persistent container runtime. Do not run it in the Cloudflare request Worker.
6. Add Telegram sources in the VITAMIN.LIVE Admin page, select the matching connector account key, then enable the source.
7. Confirm a heartbeat, send a short authorized test video to the source, and verify the HLS manifest and segments.

## Live relay

The library pipeline is implemented here. A Telegram live/group-call source requires a dedicated group-call capture adapter (for example, a PyTgCalls-based process) that can supply a continuous media input to the streaming bridge. This container does not pretend that a Telegram video post is a live feed and does not mark a live session as active by itself. The bridge must emit signed `live.started`, `live.updated` and `live.ended` events after it has a real media input and HLS playback URL.

## Safety

Only subscribe to sources the account is authorized to access. Obtain redistribution rights before public output. HLS objects are uploaded to the configured R2 bucket; use a private bucket and signed playback delivery if the content should not be public. Never commit `.env`, session strings, Telegram API credentials, R2 keys or webhook secrets.


## Preview environment wiring

The isolated Cloudflare Pages Preview project uses the D1 binding `DB` and the R2 binding `MEDIA_BUCKET`. Its preview D1 database is `vitamin-live-preview`; its dedicated object bucket is `kinostream-preview-media`. Production deployments remain disabled.

Configure the persistent connector runtime with these variables in its secret manager (not in Git):

- `VITAMIN_API_BASE`: the deployed Pages Preview URL.
- `TELEGRAM_INGEST_WEBHOOK_SECRET`: a newly generated random secret of at least 32 characters; set the same value as a Pages Preview secret.
- `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`: Telegram application credentials.
- `TELEGRAM_ACCOUNTS_JSON`: account-keyed Telethon sessions. Use a newly created StringSession only; never reuse an exposed session.
- `R2_BUCKET`: `kinostream-preview-media`.
- `R2_ENDPOINT_URL`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`: scoped R2 S3 credentials.
- `R2_PUBLIC_BASE_URL`: HTTPS media origin reachable by the player. Prefer private delivery or signed playback URLs where redistribution is not intended.

The R2 bucket and D1 tables are provisioned for Preview. The connector is not considered live until its runtime is deployed, secrets are installed, a source is explicitly authorized and enabled, and a heartbeat plus a playable HLS test are verified.

Preview deployment validation is intentionally isolated from the production branch; verify the Pages build and API health before provisioning connector secrets.

The Pages Preview R2 binding uses the bucket's default jurisdiction; do not hard-code a jurisdiction value in the Pages binding.
