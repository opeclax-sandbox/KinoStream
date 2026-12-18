# ai-bot admin API client — Preview integration

## Current limitation

The current Admin screen persists source records and moderation state in browser `localStorage`. This is device-local state and is not a shared source of truth. This branch reserves the integration boundary; it does not yet replace the current UI or make API calls.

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
