# VITAMIN.LIVE

Mobile-first video discovery and live-channel product prototype, based on the VITAMIN.LIVE product strategy and wireframe.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:5d11f9df4a8e326b2590604661c6223c71f22b96a49041491d3fadc283c4b6c1 -->

## Product navigation

- **Discover:** HGXXX catalog, search, filters and saved items. Public VOD playback requires authorization from HGXXX; JSON files are directed to Admin for moderation.
- **Live:** M3U playlist loading and import, channel filters, HLS playback and free viewing of connected Creator Live rooms in Preview. Interactive vertical rooms remain a product direction.
- **Player:** HLS and MP4 playback in a dedicated tab, with VOD seeking, fullscreen and QR sharing. HLS quality selection is available when the stream exposes multiple levels. The player offers a stream URL for external playback when the browser cannot open it.
- **Creators:** verified creator discovery and Preview live studio.
- **Saved:** videos saved for later.
- **Profile:** account entry, saved content, privacy/device information and membership entry points.

<!-- /coderabbit-ai-generated:v1 -->

## Safety and compliance boundaries
- The age dialog is a self-declaration only. It is not age or identity verification.
- Do not expose sensitive previews before market-specific age verification is implemented.
- Creator data and badges shown in the UI are illustrative unless verified by a trusted backend.
- Checkout, payment collection, coin balances and coin issuance are disabled in Preview.
- Live chat, reactions, gifts and real-time creator rooms require a live-streaming and moderation backend.
- The Preview Worker supports email OTP and member sessions when its mail provider and session secret are configured. OAuth is not connected.
- Stripcash Hub remains a readiness surface; no Stripcash API connection is assumed.

## Monetization references (not activated)
- VIP: proposed 99,000–149,000 VND/month.
- Premium: proposed 249,000–399,000 VND/month.
- Coin packages: 29,000 / 59,000 / 149,000 / 299,000 / 599,000 VND.
- Coin conversion, taxes, fees, payout split and refund policy remain undecided. These are not live offers.

## Required production work
1. Market-specific age verification and content access policy.
2. Live room service, chat, reactions, gifts and live moderation.
3. Creator identity/consent/rights verification and creator dashboard.
4. Secure checkout, signed webhooks, idempotency, immutable ledger, reconciliation, refunds and chargeback handling.
5. Daily/monthly spending limits, anomaly alerts, self-exclusion and privacy-safe notifications.
6. Legal, app-store and payment-provider review for the launch market.

## Roadmap
1. Core platform: age checks, discovery, public live, profile/search, report/block/mute and basic ledger design.
2. Controlled monetization: membership, secure checkout, coin wallet, gifts, creator dashboard, spend controls and refund support.
3. Community and optimization: streaks, supporter badges, fan levels, creator analytics, recommendations, experiments and advanced moderation.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:5ea946140a7803f60d3583009ec8bd6694d2a8b9e55aa4de0ad3297146b38fe4 -->

<!-- coderabbit-ai-generated-section:v1:012322470c557f29ae5469ba1709646c0d962b397b25a464e8c6c669dc0d3da4 -->

## Pages and integration status

| Page | Current behavior |
| --- | --- |
| `/` | Public catalog, M3U channels, embedded playback and sharing. |
| `/admin.html` | Per-record HGXXX Preview moderation, pending source intake and authorized HTTPS stream preview. |
| `/auth.html` | [Preview email OTP sign-in](docs/vitamin-live-account-auth.md), when the Worker and its email provider are configured. |
| `/stripcash.html` | [Integration readiness](docs/stripcash-integration.md); no live Stripcash integration. |

Vite builds all four HTML entry points. The Preview Worker is implemented in `worker.ts`; `functions/` contains the admin session and moderation proxy handlers. These routes are separate from member email OTP. Admin signs in with the configured Preview password. The Worker session proxy handles source intake and per-record moderation, keeping the upstream token in Worker secrets. See the [Admin API integration notes](docs/ai-bot-admin-api-integration.md).

## Local development and validation

CI uses Node.js 22. Install the locked dependencies with `npm ci --legacy-peer-deps`, then run `npm run dev` for the app on port 3000. Run `npm run lint` for the TypeScript check or `npm run build` to generate `dist/`. Use `npm run preview` to serve the static build locally. A static build does not exercise deployed Worker routes or upstream APIs.

## Deployment
- Work is developed on `integration/kinostream-composed`.
- Preview Worker: https://kinostream-preview.opeclax-ai.workers.dev
- Production and DNS are intentionally unchanged.
- Technical identifiers and existing server secrets remain unchanged; secrets must stay server-side.

<!-- /coderabbit-ai-generated:v1 -->


## Telegram Video Source (Preview feature branch)

The multi-source Telegram ingest control plane is being developed on `feature/telegram-video-source`. It adds a mobile-first management page at `/telegram.html`, source/media/output APIs, and the D1 migration `0003_telegram_video_source.sql`.

See [Telegram Video Source architecture and activation checklist](docs/telegram-video-source.md). This is not a production integration: Telegram MTProto/FFmpeg connector runtime, streaming bridge provisioning, Preview migration and Preview deployment remain separate steps. Telegram sessions and RTMP credentials must stay in external secret stores. Public playback is gated on moderation approval, explicit rights authorization and successful media processing.
## Cloudflare Stream Live (Preview)

Creator live streaming is wired to Cloudflare Stream Live in Preview only.

Required Worker secrets/vars (never commit token values):
- `STREAM_API_TOKEN` — Cloudflare API token with Stream:Edit access.
- `STREAM_ACCOUNT_ID` — Cloudflare account ID containing the Stream product.

Creator start flow: `POST /api/creator/live/start` creates a Cloudflare Live Input only after an authenticated, age-verified, verified Creator starts a session. The response returns RTMPS ingest URL and Stream Key to that Creator only. The Live Studio can retrieve those same credentials for an existing room after reload. The public room feed polls provider connection state and exposes playback only after the input reports `connected`/`reconnected`. `POST /api/creator/live/end` disables the input and ends the room. `GET /api/creator/me` returns the authenticated Creator's current room status.

Cloudflare Stream usage may incur charges under the account's current plan. The Live Input uses automatic recording for HLS playback. Preview checks for duplicate active rooms before applying the one-room migration; see [Preview active room recovery](docs/preview-active-room-recovery.md). No Live Input is created during deployment; the first Creator start action creates one. Do not configure secrets or start a stream until account pricing and permissions are approved. Payments, wallet, coin issuance and Production remain disabled/unchanged.
