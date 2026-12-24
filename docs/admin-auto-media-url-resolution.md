# Automatic poster and playback URL resolution

KinoStream Admin resolves media URLs while loading the moderation queue.

## Poster URL
- Prefer an existing HTTPS thumbnail, poster, cover, or image URL from the source record or its metadata.
- If no poster URL exists, derive the official Cloudflare Stream thumbnail URL from a valid Stream UID.
- The Admin card previews the resolved poster and blocks approval if the image fails to load.

## Playback URL
- Prefer an existing HTTPS stream, playback, manifest, source, or nested source URL.
- For records explicitly identified as Cloudflare Stream, derive the HLS manifest URL from a valid Stream UID.
- Do not infer a playback host for unknown providers or untrusted hosts.

## Persistence
When an administrator approves one or more videos, the Admin saves the resolved HTTPS poster and playback URLs to the source record before recording rights attestation and review. The Worker validates both URLs and records the changed fields in its audit log.

URL resolution does not verify ownership, distribution rights, age, consent, or content safety. Those checks remain explicit human review requirements; unresolved or incomplete records stay pending.
