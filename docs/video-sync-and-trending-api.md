# VITAMIN.LIVE — Automatic Video Sync & Trending API

**Status:** existing catalog endpoints are documented as implemented; sync-run and trending endpoints below are proposed contracts and are not yet implemented.  
**Upstream source:** AI Bot video-source API, accessed by the KinoStream Worker with server-side Admin credentials.

## 1. Architecture

```text
Approved source adapters / import jobs
          |
          v
AI Bot source registry (video_sources)
          |
          +--> Admin source list / import / review / rights
          |
          v
KinoStream Worker (same-origin proxy)
          |
          +--> public catalog metadata
          +--> playback authorization proxy
          |
          v
VITAMIN.LIVE mobile feed

View events -> analytics/event store -> aggregation job
                                 -> trending score -> /api/video-trending
```

Do not expose the upstream Admin token to browsers. Keep synchronization and ranking server-side. Imported sources enter the review queue; synchronization does not bypass rights, age, consent or moderation checks.

## 2. Existing upstream endpoints

### 2.1 List Admin source records

`GET {AI_BOT_API_BASE}/api/admin/video-sources`

Authentication: `Authorization: Bearer {ADMIN_TOKEN}`.

Query parameters:
- `status`: optional source status filter (for example `pending_review`, `approved`, `rejected`, `blocked`).
- `provider`: optional allowlisted provider.
- `limit`: integer clamped to 1–500; default 500.
- `offset`: integer clamped to 0–1,000,000; default 0.

Response:

```json
{
  "items": [{
    "id": "source-id",
    "provider": "hxx",
    "external_id": "external-source-id",
    "title": "Video title",
    "thumbnail_url": "https://cdn.example/cover.jpg",
    "source_url": "https://cdn.example/video.m3u8",
    "stream_url": "https://cdn.example/video.m3u8",
    "stream_type": "HLS",
    "status": "pending_review",
    "metadata_json": "{}"
  }],
  "total": 560,
  "limit": 500,
  "offset": 0
}
```

The exact item fields depend on the source schema. The total is the number matching the supplied filters. Consumers must paginate using `offset += limit` until all rows have been read; deduplicate by source ID and by provider/external ID where available.

### 2.2 Import source records

`POST {AI_BOT_API_BASE}/api/admin/video-sources/import`

Request:

```json
{
  "provider": "hxx",
  "records": [{
    "external_id": "upstream-id",
    "title": "Video title",
    "description": "Description",
    "category": "cinema",
    "thumbnail_url": "https://cdn.example/cover.jpg",
    "source_url": "https://cdn.example/video.m3u8",
    "stream_url": "https://cdn.example/video.m3u8",
    "stream_type": "HLS",
    "metadata": { "source": "partner-feed" }
  }]
}
```

- Provider must be allowlisted: `hxx`, `hcclip`, `clipviet`, `kinostream`.
- Maximum 500 records per request.
- Title is required; URLs, when supplied, must use HTTPS.
- Unsafe metadata is rejected.
- New records are inserted as `pending_review`.
- A unique provider/external ID collision increments `duplicate_or_invalid`.

Response:

```json
{
  "ok": true,
  "inserted": 1,
  "duplicate_or_invalid": 0,
  "source_ids": ["source-id"]
}
```

### 2.3 Public catalog

`GET {AI_BOT_API_BASE}/api/video-catalog`

Returns approved records only when the latest rights record confirms distribution rights, age verification and consent, has evidence references, a reviewer and a future expiry. The current upstream SQL query has a 200-row result limit. The Worker public proxy currently reads the Admin catalog, filters rejected/blocked/removed records and maps safe catalog metadata; it does not expose playback URLs.

### 2.4 Playback

`GET {AI_BOT_API_BASE}/api/video-sources/{id}/playback`

Returns playback data only when the source is approved, safe and has current verified rights. Pending, rejected, blocked or ineligible records return `423 playback_locked`.

## 3. Existing KinoStream Worker endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/video-catalog` | Public catalog metadata proxy |
| GET | `/api/video-sources/{id}/playback` | Separately authorized playback proxy |
| GET | `/api/admin/video-sources` | Admin source list; Admin session required |
| POST | `/api/admin/video-sources/import` | Import records through authenticated proxy |
| PATCH | `/api/admin/video-sources/{id}/rights` | Save rights evidence |
| PATCH | `/api/admin/video-sources/{id}/review` | Approve/reject/block/request changes |

The Worker keeps upstream credentials server-side. Public catalog items may contain pending metadata, but the playback endpoint remains locked until the upstream approval and rights checks pass.

## 4. Proposed automatic sync-run API (not implemented)

These endpoints are the recommended next interface for scheduled and operator-triggered synchronization. Do not call them until implementation and tests are complete.

### 4.1 Start a sync run

`POST /api/admin/video-sync/runs`

Admin session required; same-origin mutation.

```json
{
  "provider": "hxx",
  "mode": "incremental",
  "dryRun": false,
  "cursor": null,
  "limit": 500
}
```

Allowed `mode`: `incremental` or `full`. `limit` must be clamped to 1–500. A source adapter is selected from a server-side allowlist; never accept an arbitrary fetch URL from the request.

Response — HTTP 202:

```json
{
  "runId": "sync-run-id",
  "status": "queued",
  "provider": "hxx",
  "mode": "incremental",
  "createdAt": "2026-12-23T05:00:00Z"
}
```

### 4.2 Read sync-run status

`GET /api/admin/video-sync/runs/{runId}`

```json
{
  "runId": "sync-run-id",
  "provider": "hxx",
  "status": "completed",
  "startedAt": "2026-12-23T05:00:00Z",
  "finishedAt": "2026-12-23T05:00:18Z",
  "counts": {
    "scanned": 560,
    "inserted": 12,
    "updated": 31,
    "unchanged": 510,
    "duplicates": 7,
    "invalid": 0,
    "failed": 0
  },
  "nextCursor": null
}
```

Allowed states: `queued`, `running`, `completed`, `partial`, `failed`, `cancelled`.

### 4.3 List recent runs

`GET /api/admin/video-sync/runs?provider=hxx&limit=20`

Returns newest run summaries, bounded to 100 rows.

### 4.4 Sync rules

- Stable identity: `provider + external_id`; use a canonical content fingerprint only as a secondary duplicate signal.
- Use incremental cursors or updated-at watermarks; support bounded full reconciliation.
- Never overwrite Admin decisions, rights evidence or moderation state during metadata refresh.
- Metadata changes must be audited; keep old and new values for material fields.
- New source records are pending review. Sync does not approve.
- Use bounded concurrency, timeouts, retry with exponential backoff and jitter, and dead-letter records for permanent failures.
- Enforce HTTPS, host allowlists, redirect restrictions, DNS/IP SSRF defenses and response-size limits for every remote source.
- Persist checkpoints only after a page is committed; resume safely after Worker/job restarts.
- Make every page idempotent and avoid duplicate catalog inserts.
- Do not log source credentials, playback URLs with embedded tokens, personal data or full request payloads.
- Provide operator cancellation and a dry-run mode.

## 5. Proposed view-event and trending APIs (not implemented)

The current catalog adapter sets `views: 0`; there is no trustworthy view-count pipeline yet. Implement first-party event collection before surfacing “hot” rankings.

### 5.1 Record a view event

`POST /api/analytics/video-events`

Public endpoint with abuse controls; no Admin token.

```json
{
  "eventId": "client-generated-uuid",
  "videoId": "approved-source-id",
  "event": "qualified_view",
  "sessionId": "ephemeral-session-id",
  "positionSeconds": 18,
  "durationSeconds": 120
}
```

Allowed event types should include `impression`, `play_start`, `qualified_view`, `watch_25`, `watch_50`, `watch_95`, `complete`, `like`, `share`, `save`. Do not count every impression as a view. Define a qualified view threshold (recommended initial rule: playback reaches 10 seconds or 20% of duration, whichever comes first, with a minimum of 3 seconds) and deduplicate repeated events by event ID and a server-side session/video window.

Response:

```json
{ "accepted": true, "eventId": "client-generated-uuid" }
```

The server must validate that the video is approved and playable, cap event rates, reject impossible watch positions and prevent client-supplied view totals.

### 5.2 Get trending videos

`GET /api/video-trending?window=24h&limit=20&category=all`

Proposed public response:

```json
{
  "window": "24h",
  "generatedAt": "2026-12-23T05:00:00Z",
  "items": [{
    "videoId": "approved-source-id",
    "title": "Video title",
    "thumbnailUrl": "https://cdn.example/cover.jpg",
    "views": 18240,
    "qualifiedViews": 12400,
    "watchTimeSeconds": 846000,
    "trendScore": 91.4,
    "rank": 1
  }]
}
```

Only approved, safe, rights-valid videos may appear. Pending/rejected/blocked items must never enter public trending responses.

## 6. Recommended trending score

Use a time-windowed score, not raw lifetime views. A first implementation can combine:

- Qualified views in the selected window (log-scaled to reduce domination by very large titles).
- Unique viewers, deduplicated by privacy-preserving ephemeral identifiers.
- Average watch-time ratio and completion rate.
- Engagement rate (likes, shares, saves) with anti-spam weighting.
- Recency decay so older viral items do not remain permanently at the top.
- A confidence floor to avoid ranking a video from a handful of events.

Example conceptual formula:

```text
trendScore =
  0.45 * normalized(log1p(qualifiedViews))
+ 0.20 * normalized(uniqueViewerRate)
+ 0.20 * normalized(watchCompletionRate)
+ 0.15 * normalized(validEngagementRate)
then apply recency decay and fraud/abuse penalties
```

Normalize within the selected window and category. Publish the score version and window in analytics/admin output. Keep raw metrics and ranking output separate so weights can be tuned without rewriting source records.

## 7. Scheduled sync and trending jobs

Recommended job cadence after implementation:

| Job | Initial cadence | Work |
|---|---:|---|
| Incremental source sync | Every 15–30 minutes | Fetch changed source metadata, dedupe, import |
| Full reconciliation | Daily | Compare source registry totals and detect missing/removed records |
| View aggregation | Every 5 minutes | Aggregate deduplicated events |
| Trending materialization | Every 10–15 minutes | Recompute 1h, 24h and 7d rankings |
| Cleanup | Daily | Expire upload sessions, old event partitions and abandoned jobs |

Use Cloudflare Cron Triggers or a queue-backed scheduler. Jobs must be idempotent, checkpointed, observable and safe to retry. Cadences are proposed defaults, not current deployed schedules.

## 8. Operational metrics and alerts

Track:
- Sync run duration, pages scanned, inserted/updated/duplicate/invalid/failed counts.
- Age of last successful sync per provider.
- Catalog count by moderation status and rights eligibility.
- Playback lock/error rate and provider availability.
- Upload processing duration and failure rate.
- Qualified views, unique viewers, watch-time ratio, completion and event rejection rate.
- Trending freshness and ranking diversity.

Alert on repeated sync failures, stale source feeds, sharp view-event anomalies, a sudden rise in invalid sources, missing cover assets and playback errors.

## 9. Delivery phases

1. **Source sync:** persist sync-run state, source adapters, cursor/checkpoint, dedupe and Admin run history.
2. **Upload storage:** implement R2 multipart upload sessions, checksums, processing queue and cleanup.
3. **View analytics:** collect qualified view/watch events with dedupe and abuse limits.
4. **Trending:** materialize rankings and expose the read-only trending endpoint.
5. **Mobile UX:** add “Nổi bật” feed section only after metrics are verified; keep the existing feed stable and respect the paused Live requirement.
6. **Validation:** contract tests, Worker integration tests, mobile E2E, load tests and Preview verification before any Production promotion.

