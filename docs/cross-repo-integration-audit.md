# Cross-repository integration audit — KinoStream Preview

**Target:** `opeclax-sandbox/KinoStream`, branch `fix/vod-catalog-approval-status-duplicate`.  
**Scope:** VOD catalog ingestion, moderation, public catalog, playback, and Preview deployment. This document records reusable contracts found in sibling repositories; it does not authorize copying secrets, media, provider credentials, or unlicensed assets.

## Sources inspected

- `zskbot/clipviet.live`: `docs/ARCHITECTURE.md`, `docs/API-PROVIDERS-V1.md`, `docs/ADMIN-VIDEO-API.md`, `docs/VIDEO-PROVIDER-DISCOVERY.md`, `docs/VIDEO-EMBED-SECURITY.md`, `docs/preview-provider-rights-checks.md`.
- `zskbot/clipviet`: shared provider, catalog, and admin documentation.
- `opeclax-sandbox/HC.Clip`: `docs/hxx-catalog-sync.md`, `docs/provider-adapters.md`, `docs/backend-setup.md`.
- `opeclax-sandbox/hxx.clipviet.live`: `docs/upstream-clipviet-live-integration.md`, `docs/video-rights-and-playback.md`, `docs/external-mp4-hls-player.md`, `docs/hxx-automatic-sitemap-import.md`.
- `opeclax-sandbox/Openxxx`: `docs/architecture.md`, `docs/ingestion-and-transcoding.md`, `docs/rights-and-security.md`, `openapi/openapi.yaml`.

## Gaps found in KinoStream

1. **Import schema mismatch:** KinoStream's JSON importer previously required a playback URL and one of five exact categories. That rejects metadata-only rows and common AppleCMS/HXX fields such as `vod_id`, `vod_name`, `vod_pic`, `vod_content`, `type_name`, `external_id`, and nested `data.items`.
2. **Metadata and playback were coupled at import:** a missing stream URL caused the entire record to be discarded, even though the other repositories distinguish catalog metadata from playback authorization.
3. **Provider contracts were not documented in the importer:** ClipViet uses paginated AppleCMS category/detail contracts; HC.Clip uses stable external IDs and resumable batches; HXX imports sitemap metadata separately from playback.
4. **Security contract needs to remain explicit:** HTTPS, exact host allowlists, redirect/SSRF controls, and provider health are technical controls; none of them proves redistribution rights. Metadata visibility and playable-stream approval are separate states.
5. **Managed ingestion is not ready to activate:** Openxxx documents an intended queue/FFmpeg/private-R2 pipeline, but explicitly states managed ingestion is not implemented and no infrastructure is provisioned. KinoStream must not claim that pipeline exists.

## Implemented in this Preview branch

- The Admin JSON importer now accepts common envelope forms: arrays, `items`, `videos`, `catalog`, `results`, `list`, `records`, `data`, and nested `data.items/videos/results`.
- It maps common AppleCMS/HXX field aliases for title, ID, description, category, poster, duration, provider and playback URL.
- A row with a title but no real HTTPS media URL can enter the pending metadata queue. The importer stores an empty playback URL; it never manufactures a media URL.
- Real HTTPS posters are preserved. Non-HTTPS media/poster values are not promoted into playable or display media fields.
- Every imported record remains `pending`; this does not approve distribution rights, age, consent, or safety.
- Unknown category labels are retained as metadata context but mapped to the existing general catalog category so the record is not silently dropped.

## Required next integrations

| Capability | Reusable source contract | KinoStream status |
|---|---|---|
| Provider registry + status | ClipViet Provider API v1 | Not yet wired as a first-class provider registry |
| AppleCMS pagination | ClipViet `ac=list` and `ac=detail` with provider-specific pagination | Not yet wired as a scheduled upstream sync |
| Resumable imports | HC.Clip stable external IDs, cursor, bounded batches | Not yet implemented in KinoStream importer |
| Sitemap metadata import | HXX sitemap batch/dedup contract | Not yet implemented |
| Playback grant | Openxxx bearer-authenticated, short-lived playback contract | Existing KinoStream Worker proxy remains tied to AI Bot API |
| Managed ingest/transcode | Openxxx queue + external FFmpeg + private R2 | Design only; not implemented |
| Admin review | HC.Clip per-item review and audit model | KinoStream retains its own authenticated review API and manual attestations |

## Safety and release rules

- Never copy API tokens, cookies, signing keys, private Telegram file IDs, or provider secrets from sibling repositories.
- Never scrape private playback URLs, bypass DRM/login/geo restrictions, or treat a reachable URL as a distribution license.
- Metadata-only rows remain non-playable until an authorized playback source is separately verified.
- Preserve per-video rights, adult-age, consent, and content-safety review. Do not bulk-approve rows merely because a provider is configured.
- Do not deploy to Production, change DNS, or alter the Production Worker from this Preview integration.
- Do not copy code from repositories whose applicable license is unclear. Prefer reimplementing documented contracts and tests.

## Validation

Run `npm run lint`, `npm run test:worker`, `npm run test:ui`, and `npm run build`. Then verify the actual Preview admin interaction, public catalog, and playback separately; green unit tests alone do not prove a real provider is configured or a video can play.
