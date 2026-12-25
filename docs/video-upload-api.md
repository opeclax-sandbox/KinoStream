# VITAMIN.LIVE — Video Upload API

**Status:** documents the deployed Preview contract and separately specifies the R2 object-storage extension.  
**Current upload provider:** Cloudflare Stream Direct Upload (TUS).  
**Maximum file size:** 10 GiB (10 × 1024³ bytes).  
**Authentication:** existing same-origin Admin session cookie. The browser must never receive the Cloudflare API token.

## 1. Current upload lifecycle

```text
Admin browser
  -> POST /api/admin/stream/direct-upload
  <- { uid, uploadURL, uploadProtocol: "tus" }
  -> TUS POST uploadURL (create upload resource)
  <- Location
  -> TUS PATCH Location (8 MiB chunks, Upload-Offset)
  -> GET /api/admin/stream/{uid}/status (poll)
  <- readyForPublication=true
  -> POST /api/admin/video-sources/import
  <- source_ids[0]
  -> Admin reviews rights and moderation status
  -> public catalog may expose metadata; playback remains separately authorized
```

The current browser implementation uses 8 MiB chunks and polls Stream status every five seconds, for up to 60 attempts. The source is imported only after Stream reports it is ready. Imported items begin in `pending_review`; they must not be treated as approved merely because upload or encoding succeeded.

## 2. Authentication and common response rules

- All current Admin endpoints require a valid Admin session. Use `credentials: "same-origin"`.
- Mutating requests must include the same-origin `Origin` header and JSON content type where applicable.
- Responses are JSON with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
- Never put `STREAM_API_TOKEN`, `ADMIN_TOKEN`, session secrets, or TUS upload credentials in logs, analytics, query strings, or client storage.
- Treat upload URLs as short-lived bearer capabilities: keep them in memory only and do not share them.

## 3. Endpoint: create a Stream direct-upload session

`POST /api/admin/stream/direct-upload`

Creates a Cloudflare Stream upload resource. This endpoint does not upload the bytes itself.

### Request

```http
POST /api/admin/stream/direct-upload
Content-Type: application/json
Cookie: __Host-vitamin_live_session=...
Origin: https://<same-origin-host>

{
  "filename": "sample-video.mp4",
  "fileSize": 734003200,
  "fileType": "video/mp4"
}
```

| Field | Type | Rules |
|---|---|---|
| filename | string | Required, 1–180 chars after trim; no slash, backslash or control chars |
| fileSize | integer | Required, 1–10 GiB inclusive |
| fileType | string | Optional; if supplied, MP4, QuickTime, WebM or Matroska |

### Success — HTTP 201

```json
{
  "ok": true,
  "uid": "32-character-stream-uid",
  "uploadURL": "https://upload.videodelivery.net/...",
  "filename": "sample-video.mp4",
  "fileSize": 734003200,
  "uploadProtocol": "tus",
  "provider": "cloudflare_stream"
}
```

The `uploadURL` is a secret capability. Do not persist it in a public record or expose it in application logs.

### Errors

| HTTP | error | Meaning |
|---:|---|---|
| 400 | invalid_json | Invalid JSON body |
| 400 | invalid_filename | Missing or unsafe filename |
| 400 | invalid_file_size | Size is outside 1 byte–10 GiB |
| 403 | forbidden_origin | Request is not same-origin |
| 401 | session error | Admin session is missing or invalid |
| 415 | unsupported_video_type | Unsupported supplied MIME type |
| 503 | stream_provider_not_configured | Stream account/token secrets unavailable |
| 502 | stream_provider_invalid_response | Provider returned malformed data |
| 502 | stream_direct_upload_unavailable | Provider could not create an upload session |

## 4. TUS upload protocol (provider endpoint)

The client uploads directly to the returned Cloudflare URL; bytes do not pass through the Worker.

1. Create the TUS resource with `POST {uploadURL}`, headers:
   - `Tus-Resumable: 1.0.0`
   - `Upload-Length: <fileSize>`
   - `Upload-Metadata: name <base64>,filetype <base64>`
2. Require a successful response and a `Location` header.
3. Upload sequential chunks with `PATCH {Location}`:
   - `Tus-Resumable: 1.0.0`
   - `Upload-Offset: <current byte offset>`
   - `Content-Type: application/offset+octet-stream`
   - Body: the next file slice (currently 8 MiB).
4. Read the returned `Upload-Offset`. It must be a safe integer and strictly greater than the previous offset. Never assume a chunk was accepted without checking the server offset.
5. On interruption, use the TUS protocol's offset/HEAD recovery against the same upload resource. Do not create a new upload automatically unless the old resource is unrecoverable.

Progress is `acceptedBytes / fileSize × 100`. A completed TUS transfer is not the same as a processed or publishable video.

## 5. Endpoint: check Stream processing status

`GET /api/admin/stream/{uid}/status`

The UID must be a 32-character hexadecimal Stream UID.

### Success — HTTP 200

```json
{
  "uid": "32-character-stream-uid",
  "state": "ready",
  "pctComplete": 100,
  "readyToStream": true,
  "readyForPublication": true,
  "errorReasonCode": null,
  "errorReasonText": null
}
```

`readyForPublication` is true only when the provider state is `ready`, `readyToStream` is true, and the reported percentage is absent or at least 100. It is a media-processing signal, not a rights/moderation approval.

### Errors

- 400 `invalid_stream_uid`
- 401 session error
- 503 `stream_provider_not_configured`
- 404 `stream_status_unavailable` when the provider reports not found
- 502 `stream_status_unavailable` or `stream_provider_invalid_response`

Recommended client behavior: poll every 5–10 seconds with bounded backoff; stop on `readyForPublication`, `state=error`, cancellation, or a configured timeout. Display the provider error safely without exposing credentials.

## 6. Endpoint: import the processed asset into the source catalog

`POST /api/admin/video-sources/import`

This endpoint is proxied by the Worker to the configured upstream AI Bot API. It requires the Admin session at the Worker; the upstream Admin token remains server-side.

### Request

```json
{
  "provider": "cloudflare_stream",
  "records": [{
    "external_id": "32-character-stream-uid",
    "title": "Video title",
    "description": "Description",
    "category": "cinema",
    "source_url": "https://videodelivery.net/<uid>/manifest/video.m3u8",
    "stream_url": "https://videodelivery.net/<uid>/manifest/video.m3u8",
    "stream_type": "HLS",
    "status": "pending",
    "rights_status": "pending_review",
    "publication_status": "pending_review",
    "metadata": {
      "stream_uid": "<uid>",
      "upload_filename": "sample-video.mp4",
      "publication_status": "pending_review",
      "rights_status": "pending_review"
    }
  }]
}
```

Provider must be one of the upstream allowlisted values (`hxx`, `hcclip`, `clipviet`, `kinostream`, `cloudflare_stream` only if enabled by the upstream deployment). The upstream implementation currently caps a batch at 500 records. HTTPS URLs are required. Unsafe records are rejected. Duplicate provider/external ID pairs are counted as duplicates.

### Success — HTTP 201

```json
{
  "ok": true,
  "inserted": 1,
  "duplicate_or_invalid": 0,
  "source_ids": ["source-id"]
}
```

New rows enter `pending_review`. Do not auto-approve an upload based on successful encoding.

### Important upstream compatibility note

The upstream importer inserts the record with `pending_review` regardless of a caller-supplied `status`. It validates provider, title and HTTPS URLs and rejects unsafe metadata. Verify that the deployed upstream allowlist includes `cloudflare_stream` before relying on this provider value.

## 7. Admin review endpoints

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:eb6d96e24d438cf79fd4c5c2264dc5eaed92b019009d71a8b53fb9aab4ae4a51 -->

### List source records

`GET /api/admin/video-sources`

Returns the upstream `{ ok, items, total }` through the authenticated Worker proxy. The proxy drops query parameters, so this route does not support server-side filtering or pagination. Filter the returned items locally; the response may cover only part of a large catalog. The Pages compatibility endpoint, `GET /api/admin/videos?status=approved`, supports status filtering and maps upstream `pending_review` to `pending`. Clients that use both endpoints should normalize these values.

<!-- /coderabbit-ai-generated:v1 -->

### Record manual rights attestation

`PATCH /api/admin/video-sources/{id}/rights`

The authenticated Admin must submit an explicit per-video attestation:

```json
{
  "reason": "Reviewed rights, adult age, consent and safety for this video.",
  "manual_attestation": {
    "distribution_rights": true,
    "adult_age": true,
    "informed_consent": true,
    "content_safety": true
  }
}
```

The Worker stamps the authenticated Admin identity, timestamp and audit ID. Browser-provided verification flags are not accepted as standalone proof. This is a human administrative attestation, not independent evidence verification.

### Review a source

`PATCH /api/admin/video-sources/{id}/review`

```json
{
  "action": "approve",
  "reason": "Reviewed rights, adult age, consent and safety for this video.",
  "manual_attestation": {
    "distribution_rights": true,
    "adult_age": true,
    "informed_consent": true,
    "content_safety": true
  }
}
```

Allowed actions: `approve`, `reject`, `request_changes`, `block`. A reason is required. Approval fails unless all four per-video manual checks are true. Incomplete videos remain pending and cannot enter the public VOD catalog.

### Read the moderation audit log

`GET /api/admin/video-sources/audit`

Returns the latest 100 moderation records from the isolated Preview D1 database, including source ID, action, reviewer ID, reason, attestation JSON, upstream HTTP status, outcome and timestamps. Every rights update and review action creates an audit row. A failed upstream request remains visible as a failed audit record; an interrupted completion update may remain marked pending.

## 8. Playback

`GET /api/video-sources/{id}/playback`

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:0f6aa1a7037d5061df1976c14843defd4b236834af2dd962c665a95b5fb2f0c3 -->

The public Worker proxies this endpoint. Upstream playback is returned only for approved, safe records with either a current server evidence attestation or a persisted manual Admin attestation and audit ID. Pending/rejected/blocked records must not receive a playback URL. The upstream returns HTTP 423 `playback_locked` for a locked item. The Worker returns HTTP 502 `playback_unavailable` in that case, so clients cannot distinguish a lock from other upstream failures using this response.

<!-- /coderabbit-ai-generated:v1 -->

## 9. R2 object-storage upload extension — proposed, not implemented

The current Stream endpoint above is not an R2 object-storage API. If VITAMIN.LIVE needs a durable original file in R2, add a separate upload-session service rather than reusing Stream's `uploadURL`.

### Proposed endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/admin/uploads` | Create an authenticated upload session and server-generated R2 object key |
| POST | `/api/admin/uploads/{id}/parts` | Request signed multipart-part URLs for bounded part numbers |
| POST | `/api/admin/uploads/{id}/complete` | Verify uploaded parts and finalize the multipart object |
| GET | `/api/admin/uploads/{id}` | Read upload/processing state |
| DELETE | `/api/admin/uploads/{id}` | Abort incomplete multipart upload and expire session |
| POST | `/api/admin/uploads/{id}/publish` | Enqueue media processing/catalog registration after validation |

### Proposed create request

```json
{
  "filename": "sample-video.mp4",
  "contentType": "video/mp4",
  "sizeBytes": 734003200,
  "checksumSha256": "<hex-sha256>"
}
```

The server must validate the 10 GiB cap, accepted media type, user quota, upload rate and checksum format. It generates an opaque key such as `originals/{yyyy}/{mm}/{random-id}`; never accept a caller-selected bucket or arbitrary object key.

### Proposed response

```json
{
  "uploadId": "upload-session-id",
  "objectKey": "originals/2026/12/random-id",
  "provider": "cloudflare_r2",
  "mode": "multipart",
  "partSizeBytes": 8388608,
  "expiresAt": "2026-12-23T12:00:00Z",
  "parts": [{ "partNumber": 1, "uploadUrl": "https://..." }]
}
```

For large files, issue short-lived presigned part URLs and upload directly from the client to R2. Keep R2 credentials and bucket names server-side. The complete endpoint must verify every expected part, total size, checksum where available, expiry and ownership before marking the object uploaded. Never trust client-reported completion alone.

### Proposed state machine

```text
created -> uploading -> uploaded -> queued -> processing
                                      |          |
                                      |          +-> ready -> catalog_pending_review
                                      |          +-> failed
                                      +-> expired / cancelled
```

Only a server-side processing job can transition to `ready`. Catalog import and Admin rights review remain separate. A pending or rejected record must never expose playback.

### Security and reliability requirements

- Authenticated session, same-origin/CSRF checks and per-user ownership checks.
- Opaque server-generated object keys; private bucket by default.
- Short-lived presigned URLs restricted to one key, part and method.
- Maximum 10 GiB; enforce total size again at completion.
- MIME sniffing and media probing after upload; do not trust filename/MIME alone.
- Checksum validation, idempotency key, duplicate detection and safe retries.
- Abort stale multipart uploads and garbage-collect orphan objects.
- Queue processing asynchronously; do not hold an HTTP request open during transcoding.
- Store job state and provider IDs; use retries with a dead-letter path.
- Keep original and derived playback objects private until policy checks pass.
- Audit upload, processing, rights review, approval and deletion events.
- Add retention and deletion workflows for rejected or abandoned media.

## 10. Idempotency and client retry rules

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:7cc11715df1b124b62f7d2ae8f54b9355c0c775419b6d0e34af550689bc2f809 -->

For the R2 extension, require an `Idempotency-Key` on create and complete. Repeating a request with the same key and same body must return the original result; a different body must return 409. For the current Stream flow, use the Stream UID as the external ID so upstream uniqueness can suppress duplicate catalog imports. If the import response is lost, retry the same catalog import with the existing Stream UID and provider. Upstream uniqueness prevents a second record for the same pair. The Worker list endpoint cannot search by provider or external ID. If the retry reports only `duplicate_or_invalid`, that count alone does not confirm that the first import succeeded; ask an upstream catalog administrator to verify the provider and Stream UID before creating another upload.

<!-- /coderabbit-ai-generated:v1 -->

## 11. Upload acceptance checklist

- Reject unauthenticated and cross-origin mutation requests.
- Reject zero-byte, over-10-GiB and unsupported media.
- Verify TUS offset progression and resume behavior.
- Verify upload completion does not imply processing completion.
- Verify Stream errors/timeouts never create a playable catalog item.
- Verify duplicate imports are idempotently handled.
- Verify every new upload starts pending review.
- Verify only approved records with current rights evidence can play.
- Verify R2 upload URLs cannot write to another user's object key.
- Verify expired sessions, incomplete multipart uploads and abandoned objects are cleaned up.
