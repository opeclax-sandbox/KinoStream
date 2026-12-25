# VITAMIN.LIVE

Mobile-first, video-only discovery and playback application.

## Product scope

- **Home:** approved video cards in a two-column 6:9 layout, 15 positions per page and page selection from 1–1,000.
- **Video:** searchable, filterable VOD catalog with saved items.
- **Discover:** video categories, source libraries and collections.
- **Player:** authorized HLS/MP4 playback, VOD seeking, fullscreen and QR sharing.
- **Admin:** protected, per-video moderation and approval.

Live streaming, live channels, M3U playlists, Creator Live Studio, public creator live rooms and Telegram Live relay are not part of this application. Their API routes are disabled. Existing historical D1 records and migrations are retained and are not deleted.

## Safety and compliance boundaries

- The age dialog is a self-declaration only. It is not age or identity verification.
- Do not expose sensitive previews before market-specific age verification is implemented.
- Checkout, payment collection, coin balances and coin issuance are disabled in Preview.
- Public VOD playback requires moderation approval, rights authorization and a verified playback source.
- Telegram MTProto sessions and connector credentials must stay in external secret storage.

## Pages

| Page | Purpose |
| --- | --- |
| `/` | Video-only storefront |
| `/admin.html` | Protected video moderation console |
| `/telegram.html` | Telegram VOD source and media moderation |
| `/stripcash.html` | Integration readiness only |

## Telegram VOD ingestion

The Telegram source manager accepts video-library sources only. It does not create or moderate live sessions. The connector downloads authorized video messages, packages HLS with FFmpeg, uploads media to R2 and sends signed media-ready callbacks.

See [Telegram VOD source architecture](docs/telegram-video-source.md).

## Local development and validation

CI uses Node.js 22. Install locked dependencies with `npm ci --legacy-peer-deps`, then run `npm run dev`. Run `npm run lint` for TypeScript checks, `npm run test:ui` for storefront/player tests, `npm run test:worker` for Worker tests, or `npm run build` to generate `dist/`.

A static build does not exercise deployed Worker routes or upstream APIs.

## HXX VOD API integration

- Set the Cloudflare Worker variable `HXX_VIDEO_API_BASE` to the public HTTPS base URL of the deployed HXX Video Catalog API.
- When configured, the Worker reads `GET /api/videos?page=...&limit=...` and `GET /api/videos/:id/playback` from HXX. It converts only approved MP4/HLS player descriptors into the existing same-origin player contract.
- The current native player does not support iframe embeds, so iframe-only records are omitted from the KinoStream catalog rather than shown as broken cards.
- HXX must have its server-side `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` configured before its catalog can return records. Keep those credentials only in Vercel server-side environment variables; never copy them into KinoStream or browser code.
- The HXX import job remains paused until source authorization, performer age and consent are reviewed. Sitemap URLs are not playback sources.

## Deployment

- Preview Worker: https://kinostream-preview.sexxx.workers.dev
- Preview uses its isolated D1 database and fixed URL.
- Production and DNS remain unchanged unless separately approved.
