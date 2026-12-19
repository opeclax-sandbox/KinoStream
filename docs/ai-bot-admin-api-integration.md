<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:34615af5c10a4c27c58391027032723229cb2041b7d6912ef9ac8f1adc2407d8 -->

# ai-bot Admin API integration — implementation status

## Status summary

The repository contains server-side session and admin-proxy handlers, but the current Admin and Auth React screens are **not connected to them**. The Admin screen calls the HGXXX Preview API directly using an operator-provided bearer token. After confirmation, it stores that token in browser `localStorage` and loads moderation records from the API. The Auth screen displays a form and informational notices; it does not submit to the session endpoints.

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
- `src/AdminApp.tsx` does not use the server admin-proxy routes. It requires per-record review with rights evidence for approval.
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
