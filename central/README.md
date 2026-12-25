# KinoStream central media inventory

This branch is the central source-of-truth snapshot for media metadata. Run the KinoStream Central Media Sync workflow manually or wait for its daily schedule.

- catalog/video-sources.json: sanitized source-catalog rows from the upstream admin API.
- catalog/telegram_media_items.json: Telegram video metadata from Preview D1.
- catalog/telegram_history_assets.json: Telegram photo-post references; these are not downloaded image files.
- media/poster-index.json: HTTPS poster/image URLs with HTTP and MIME verification results.
- INVENTORY.json: counts and verification summary.

The workflow never changes main, Production, the public catalog, moderation status, or publication status. Telegram rows remain pending unless a separate authorized review workflow changes them. Video and image binaries stay in their original storage; this branch tracks source records and verified real-image references, not large binary media files.
