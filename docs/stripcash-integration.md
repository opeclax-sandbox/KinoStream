# Stripcash integration — KinoStream

## Current phase: UI scaffold only

The `/stripcash.html` entry point loads `src/stripcash.tsx` and `src/StripcashApp.tsx`. It is a navigation and readiness dashboard. It does not call Stripcash APIs and does not contain live model records, real analytics, player sessions, or connected account state.

The page currently displays access/readiness placeholders for Models API, Statistics API, Official Player, and White-label. These labels are informational UI state, not results returned by Stripcash.

## Required access before live integration

- Extended Models API bearer token.
- Statistics API key.
- Aggregator/official Player access and current integration documentation.
- Written White-label approval, if the branded white-label product is enabled.

## Security boundary

Credentials must be stored as server-side deployment secrets and accessed only by server-side API routes. Never expose credentials through Vite `VITE_*` variables, browser JavaScript, `localStorage`, committed files, or client responses.

## Planned server-side modules

1. Models API adapter with privacy filtering and deleted/inactive model reconciliation.
2. Official Player adapter following the currently approved aggregator documentation; do not rely on legacy HLS URLs.
3. Read-only Statistics API adapter.
4. Campaign/creative configuration based only on documented endpoints and granted account capabilities.
5. White-label configuration gated by explicit approval.

No live adapter or API connection is currently implemented in this repository.

## Preservation requirements

- Keep the existing KinoStream VOD catalog, M3U playlist workflow, player, and Admin approval queue unchanged.
- Do not auto-approve or publish Stripcash model records.
- Do not deploy to Production from this feature branch.
- Do not fabricate API endpoints, tokens, statistics, sample models, or connected states.

## Validation still required

Run `npm ci --legacy-peer-deps`, `npm run lint`, and `npm run build` in CI/Preview after code changes. A successful static UI build does not mean Stripcash is connected. Test the page route itself in Preview and verify that no credentials or fabricated live data appear in the browser bundle.
