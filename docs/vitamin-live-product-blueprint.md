# VITAMIN.LIVE — Product blueprint

Source: `assets/VITAMIN.LIVE — Chiến lược sản phẩm & Wireframe.pptx`

## Vision
A discreet, safe, premium 18+ entertainment platform with preference-led discovery, real-time live streaming and a verified creator directory.

## Navigation
1. Discover: personalized feed, search, interest filters and blurred previews until age checks pass.
2. Live: vertical 9:16 rooms, chat, reactions, gifts and live safety.
3. Actors / Idols: creator search by name, tag and topic; verified badge and online state.
4. Wallet: coin balance, top-ups, gifts and transaction history.
5. Profile: membership, privacy, devices and sessions.

## Creator profile
Shared profile frame for creators and viewers with role-based data: avatar, online state, username, verified badge, bio, videos, followers, likes, follow/share, saved collections and LIVE / Replay / VIP / Premium states. Gamification includes check-ins, 3/7/30-day streaks, supporter badges, fan levels and weekly leaderboard.

## Membership (experimental prices, not active)
- Free: public live, basic follow/comment, limited saves/replay, advertising; no VIP/Premium rooms.
- VIP: proposed 99,000–149,000 VND/month; no ads, private VIP rooms, comment badge, priority entry, proposed coin discount and early replay.
- Premium: proposed 249,000–399,000 VND/month; VIP benefits plus Premium rooms, prominent badge, enhanced gifts, priority support and creator-enabled events.

## Coin economy
Purchase coins → send live gifts → append ledger event and show animation → allocate creator/platform revenue transparently. Reference packages: 29k, 59k, 149k, 299k and 599k VND. Coin conversion, fees, tax and payout split must be decided before activation.

## Payment workflow
Select package → transparent checkout summary → confirmation (second confirmation for large/unusual purchases) → supported secure payment/3DS → idempotent webhook by transaction ID → immutable ledger → receipt/history → pending/failed/timeout remains uncredited with retry/support.

Required controls: idempotency keys, audit log, duplicate-credit prevention, reconciliation, chargeback handling, daily/monthly spend limits, anomaly alerts and strict support/admin permissions.

## Refunds and safety
- Refund eligibility for unconsumed packages/membership, clear technical errors, duplicate charges and mistaken purchases according to local law and published terms.
- Used coins/access are case-by-case with ticket, transaction reference, SLA and escalation.
- Market-specific age verification; report/block/mute; live moderation; no coercive gifting or unlawful transactions.
- Spending limits, anomaly warnings, self-exclusion and coin top-up lock.
- No sensitive preview in notifications; hide sensitive content in app switcher.
- Transparent creator revenue share, tax and fees.
- Legal, app-store and payment-provider review required before monetization.

## Roadmap
1. Core platform: age checks, discovery, public live, profile/search, report/block/mute and basic ledger.
2. Controlled monetization: Free/VIP/Premium, secure checkout, coin wallet, gifts, creator dashboard, spend controls and refund support.
3. Community and optimization: gamification, events/fan levels, creator analytics, recommendations, experiments, advanced moderation and retention.

## Build gates
Confirm market-specific age verification, payment provider/fees/tax, creator payout and moderation before activating paid features.
