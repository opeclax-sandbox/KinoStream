# VITAMIN.LIVE

Mobile-first video discovery and live-channel product prototype, based on the VITAMIN.LIVE product strategy and wireframe.

## Product navigation
- **Discover:** existing catalog, search, filters, saved items, the approved HGXXX catalog and HLS/MP4 playback.
- **Live:** existing M3U/HLS channel playback. The product direction is vertical 9:16 interactive rooms.
- **Player:** in-page HLS/MP4 playback, fullscreen and quality controls.
- **Creators:** verified creator discovery and Preview live studio.
- **Profile:** account entry, saved content, privacy/device information and membership entry points.

## Safety and compliance boundaries
- The age dialog is a self-declaration only. It is not age or identity verification.
- Do not expose sensitive previews before market-specific age verification is implemented.
- Creator data and badges shown in the UI are illustrative unless verified by a trusted backend.
- The Wallet is a prototype. No checkout, payment collection, coin balance or coin issuance is connected.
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

## Cloudflare Stream Live (Preview)

Creator live streaming is wired to Cloudflare Stream Live in Preview only.

Required Worker secrets/vars (never commit token values):
- `STREAM_API_TOKEN` — Cloudflare API token with Stream:Edit access.
- `STREAM_ACCOUNT_ID` — Cloudflare account ID containing the Stream product.

Creator start flow: `POST /api/creator/live/start` creates a Cloudflare Live Input only after an authenticated, age-verified, verified Creator starts a session. The response returns RTMPS ingest URL and Stream Key to that Creator only. The Live Studio can retrieve those same credentials for an existing room after reload. The public room feed polls provider connection state and exposes playback only after the input reports `connected`/`reconnected`. `POST /api/creator/live/end` disables the input and ends the room. `GET /api/creator/me` returns the authenticated Creator's current room status.

Cloudflare Stream usage may incur charges under the account's current plan. No Live Input is created during deployment; the first Creator start action creates one. Do not configure secrets or start a stream until account pricing and permissions are approved. Payments, wallet, coin issuance and Production remain disabled/unchanged.

## Deployment
- Work is developed on `integration/kinostream-composed`.
- Preview Worker: https://kinostream-preview.opeclax-ai.workers.dev
- Production and DNS are intentionally unchanged.
- Technical identifiers and existing server secrets remain unchanged; secrets must stay server-side.

## Local development and validation

Requirements: Node.js 22 is used by the Integration CI workflow. Use the lockfile and package manager expected by the command being run.

```bash
npm ci --legacy-peer-deps
npm run dev
npm run lint
npm run build
npm run preview
```

The dev server runs on port 3000. The Integration CI workflow at `.github/workflows/kinostream-integration-ci.yml` runs `npm ci --legacy-peer-deps`, `npm run lint`, and `npm run build`. Tests are present in `src/App.test.tsx` and under `src/utils/`; the current Integration CI workflow does not run a test command.

Cloudflare Preview build settings may use a separate build command. The repository's `wrangler.jsonc` declares static assets from `dist/` and SPA fallback behavior; it does not by itself configure production secrets or prove that all `functions/` routes are active in a given runtime.

### Catalog moderation and playback

The storefront reads the approved HGXXX catalog and requests playback from HGXXX. Submit JSON candidates for moderation in Admin; the storefront does not publish JSON imports. Use **Mẫu JSON** on the storefront to download a sample. See the [Admin API integration guide](docs/ai-bot-admin-api-integration.md) for details.
