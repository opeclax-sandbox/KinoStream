# VITAMIN.LIVE

Mobile-first video discovery and live-channel product prototype, based on the VITAMIN.LIVE product strategy and wireframe.

## Product navigation
- **Discover:** existing catalog, search, filters, saved items, JSON catalog import and HLS/MP4 playback.
- **Live:** existing M3U/HLS channel playback. The product direction is vertical 9:16 interactive rooms.
- **Creators:** creator discovery surface and sample wireframe profile.
- **Wallet:** reference coin packages and proposed membership tiers.
- **Profile:** account entry, saved content, privacy/device information and membership entry points.

## Safety and compliance boundaries
- The age dialog is a self-declaration only. It is not age or identity verification.
- Do not expose sensitive previews before market-specific age verification is implemented.
- Creator data and badges shown in the UI are illustrative unless verified by a trusted backend.
- The Wallet is a prototype. No checkout, payment collection, coin balance or coin issuance is connected.
- Live chat, reactions, gifts and real-time creator rooms require a live-streaming and moderation backend.
- Authentication screens are scaffolding unless server-side session/OAuth flows are separately implemented and verified.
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

## Deployment
- Work is developed on `integration/kinostream-composed`.
- Preview Worker: https://kinostream-preview.opeclax-ai.workers.dev
- Production and DNS are intentionally unchanged.
- Technical identifiers and existing server secrets remain unchanged; secrets must stay server-side.
