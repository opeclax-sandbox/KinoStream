# ai-bot admin API client — Preview integration

## Current limitation

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:64a8b042c0acc1379ea73510923a16b8043355928e904aa41474613a71c477b9 -->

The Admin screen uses the Preview Worker session and the HGXXX source moderation API. Hosting only the static build does not provide these Worker routes.

<!-- /coderabbit-ai-generated:v1 -->

## Target architecture

- `ai-bot` Worker owns the shared D1 video records and moderation state.
- KinoStream Admin reads and updates records through the authenticated `ai-bot` admin API.
- Browser storage may retain harmless UI preferences only; it must not be authoritative for source records or approval state.
- No direct browser connection to D1 or R2.

## API client requirements

- Configure the Preview API base URL through a build-time public setting; reject missing or malformed values.
- Never embed `ADMIN_TOKEN`, Cloudflare credentials, Telegram bot tokens, or other secrets in the frontend bundle.
- Authentication must be provided by a protected Preview session/proxy. Do not save bearer credentials in `localStorage`.
- Use typed response models and bounded pagination.
- Treat network errors, 401, 403, 404, and 5xx responses distinctly. The UI must never display success until the server confirms the write.
- Moderation actions apply to one record at a time only. No bulk-approve action.
- Keep all imported/new sources pending until a human approves each record.
- Keep deletion separate from moderation and require an explicit confirmation.

## Planned screens

- Overview: counts returned by the server, not browser-derived counts.
- Queue: pending, approved, and rejected filters with server pagination.
- Record detail: source metadata, validation result, and playback status.
- Actions: approve or reject one record, with server read-back after success.

## Non-goals in this phase

- No Production deployment or DNS changes.
- No automatic ingestion, auto-approval, or bulk state transitions.
- No deletion or migration of existing records.
- No change to playback permissions until the backend contract and regression tests are verified.
- No inclusion of the retired `admin-dashboard` repository.

## Acceptance gates

1. Backend API contract and additive migration are implemented and reviewed in `ai-bot`.
2. Preview-only API tests pass, including authorization and per-record state transitions.
3. KinoStream API client and UI tests pass.
4. A Preview smoke test proves cross-device state consistency without exposing credentials.
5. Existing catalog and playback behavior remains unchanged for existing approved records.
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:34615af5c10a4c27c58391027032723229cb2041b7d6912ef9ac8f1adc2407d8 -->

# ai-bot Admin API integration — implementation status

## Status summary

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:f0e9dd864bae9a3b647700c9908b5a9ba0039e4f742e61791babb4f0843fc002 -->

The Admin screen signs in through the Worker admin session routes. The Worker uses `ADMIN_TOKEN` for source listing, import, rights updates, and review. Admin removes saved tokens from older releases and restores the session using its cookie. The separate Auth screen does not use the Admin session endpoints.

<!-- /coderabbit-ai-generated:v1 -->

Accordingly, this is a **partial server-side foundation**, not a completed end-to-end Admin API integration.

## Implemented in this repository

| Source | Current responsibility |
| --- | --- |
| `functions/_lib/session.ts` | HMAC-signed session payload, cookie parsing/validation, same-origin helper, session cookie creation/clearing, environment validation. |
| `functions/api/session.ts` | `GET /api/session`: reports configured/authenticated state. |
| `functions/api/session/login.ts` | `POST /api/session/login`: same-origin check, password validation, issues an HttpOnly Secure SameSite=Strict cookie. |
| `functions/api/session/logout.ts` | `POST /api/session/logout`: same-origin check and clears the session cookie. |
| `functions/api/admin/videos.ts` | `GET /api/admin/videos`: requires a valid session and proxies a filtered list request to the upstream ai-bot API. |
| `functions/api/admin/videos/[id]/status.ts` | `PATCH /api/admin/videos/:id/status`: requires a session, same-origin request, and an approved/rejected status before proxying upstream. |

Required server-side environment values:
- `KINOSTREAM_ADMIN_PASSWORD`
- `KINOSTREAM_SESSION_SECRET` (minimum 32 characters)
- `AI_BOT_API_BASE` (HTTPS URL)
- `ADMIN_TOKEN`

Do not expose or commit these secrets. Do not pass them to Vite client variables or browser storage.

## Not yet implemented / not verified

- `src/AuthApp.tsx` does not call `/api/session`, `/api/session/login`, or `/api/session/logout`; email/password, Google, GitHub, and password recovery controls are UI-only.
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:2160fa5f0f14c363f8bafdb7cc9c2e804748768fb68c1f4ea469336b31e63217 -->

- `src/AdminApp.tsx` uses the Worker source moderation proxy and continues to require rights evidence for per-record approval.

<!-- /coderabbit-ai-generated:v1 -->
- No end-to-end proof currently establishes that the `functions/` handlers are deployed and active on the selected Cloudflare Worker Preview runtime.
- No cross-device consistency, upstream authorization, session expiry, or server read-back acceptance test has been established.

## API behavior represented by the handlers

- `GET /api/session`: returns configured/authenticated status; returns 503 when required environment configuration is invalid.
- `POST /api/session/login`: requires a matching Origin and a JSON `password`; invalid credentials return 401, missing configuration returns 503, success sets an HttpOnly session cookie.
- `POST /api/session/logout`: requires same-origin and clears the cookie.
- `GET /api/admin/videos?status=pending|approved|rejected|all`: requires a valid session, maps pending to the upstream `pending_review` value, and proxies to `/api/admin/video-sources`.
- `PATCH /api/admin/videos/:id/status`: requires a valid session and accepts only `approved` or `rejected`.

These are source-level descriptions. Runtime behavior and upstream API compatibility still require Preview tests.

## Next integration steps

1. Verify that the Preview runtime actually serves the `functions/api` routes; do not infer this from a successful Vite static build.
2. Connect Auth UI to session status/login/logout and reflect server responses without storing bearer credentials in the browser.
3. Extend the proxy to cover the Admin import and rights operations, then move Admin API calls behind the proxy.
4. Add API contract tests for 401/403/404/5xx, invalid payloads, upstream errors, and successful read-back.
5. Verify cross-device state consistency on Preview.
6. Preserve current playback behavior and existing catalog records throughout the integration.

## Non-goals for this phase

- No Production deployment or DNS changes.
- No automatic ingestion or approval.
- No deletion or migration of existing records.
- No change to playback permissions.
- No claim that authentication or shared moderation is complete until the UI and runtime tests pass.

<!-- /coderabbit-ai-generated:v1 -->
