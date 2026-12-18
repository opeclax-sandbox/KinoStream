# Stripcash integration — KinoStream

## Current phase: UI scaffold only

The Stripcash Hub page is a navigation and readiness surface. It does not call Stripcash APIs and does not contain sample analytics or fabricated model records.

## Required access before live integration

- Extended Models API bearer token.
- Statistics API key.
- Aggregator/official Player access and current integration documentation.
- Written White-label approval, if the branded white-label product is enabled.

## Security boundary

Credentials must be stored as server-side deployment secrets and accessed only by server-side API routes. Never expose credentials through Vite `VITE_*` variables, browser JavaScript, localStorage, or client responses.

## Planned server-side modules

1. Models API adapter with privacy filtering and deleted/inactive model reconciliation.
2. Official Player adapter following the currently approved aggregator documentation; do not rely on legacy HLS URLs.
3. Read-only Statistics API adapter.
4. Campaign/creative configuration based only on documented endpoints and granted account capabilities.
5. White-label configuration gated by explicit approval.

## Preservation requirements

- Keep the existing KinoStream VOD catalog, M3U playlist workflow, player, and Admin approval queue unchanged.
- Do not auto-approve or publish Stripcash model records.
- Do not deploy to Production from this feature branch.
- Do not fabricate API endpoints, tokens, statistics, or connected states.

## Validation still required

Run `npm run lint`, the existing unit tests, and `npm run build` in CI/Preview after the code is committed. A successful UI scaffold build does not mean Stripcash is connected.
