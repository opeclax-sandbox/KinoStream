# VITAMIN.LIVE

Mobile-first, video-on-demand (VOD) discovery and playback application.

## Product scope

- Public VOD home page, category browsing, search, saved videos and recently viewed items.
- Approved video catalog with cover-art metadata and protected playback URLs.
- Admin video upload, direct HLS/MP4 source validation, moderation, rights review and publication controls.
- Creator profile directory, separate from video playback and moderation.
- Telegram video-source connector for importing VOD records into the moderation queue.
- Account, session and age-verification gates.
- Responsive mobile interface.

## Architecture

- React, TypeScript and Vite for the client.
- Cloudflare Worker for same-origin API routing and protected catalog/playback proxying.
- Cloudflare D1 for application data and moderation state.
- Cloudflare Stream direct upload for VOD files; the upload token is configured as a Worker secret.
- Telegram connector imports video records only. New source records are restricted to the `library` ingest mode.
- Historical database migrations are retained. Existing historical records and schema are not deleted as part of the VOD-only conversion.

## Preview

- Active implementation branch: `remove/live-entirely`
- Stable Preview: https://kinostream-preview.sexxx.workers.dev
- Preview uses the dedicated `kinostream-preview-db` database.
- Preview deployments do not merge to `main` or deploy Production.

## API behavior

- Public catalog: `GET /api/video-catalog`
- Approved playback: `GET /api/video-sources/:id/playback`
- Telegram video moderation: `/api/telegram/media`
- Retired streaming endpoints return HTTP 404.
- Unapproved or unknown video IDs cannot obtain playback URLs.

## Verification

```bash
npm run test:worker
npm run test:ui
npm run lint
npm run build
```

The Preview deployment workflow also checks the public catalog, approved playback, retired endpoints and the mobile storefront with Playwright.
