# VITAMIN.LIVE Preview backend foundation

This migration and API surface are for the isolated Preview Worker only.

## Provisioned Preview data store
- Cloudflare D1: `vitamin-live-preview`
- Region hint: APAC
- Database ID is stored in `wrangler.jsonc`; no credentials are committed.
- Schema includes users, age-verification provider references, creator profiles, 9:16 live rooms, live events, memberships, wallet accounts, immutable wallet ledger, payment intents/webhook idempotency and moderation reports.
- The wallet ledger has database triggers that reject UPDATE and DELETE.

## Preview API
- `GET /api/platform/status`: schema and capability status.
- `GET /api/public/creators`: verified creator profiles only.
- `GET /api/public/live-rooms`: live rooms for verified creators only.
- `POST /api/age-verification/start`: fails closed until a compliant age/identity provider is configured.
- `POST /api/payments/*` and `POST /api/wallet/checkout`: disabled; no checkout, coin issue or membership purchase is possible.

## Explicitly not enabled
- Self-declaration is not verification; no identity document or date of birth is collected by this schema.
- The live-room schema is metadata only. No video ingest, transcoding, playback token, WebSocket chat, reactions or gifts are active.
- Creator records are not trusted or auto-verified. The public API only exposes profiles with a verified state.
- No user authentication provider is configured. Existing signed cookie session is the admin session only.
- Payment provider, signed webhook verification, reconciliation, refunds, chargebacks and payouts remain unconfigured. No money movement is possible.
- Proposed prices in the product deck are not sale prices.

## Apply / verify
The D1 schema was provisioned directly in the Preview database on 2026-12-19. The checked-in migration is retained as the reproducible schema source. Do not apply it to Production. Verify the binding with `GET /api/platform/status` after Preview deployment.
