# KinoStream source import audit — 51fuli Csn + recruitment workbook

Date: 2026-12-25
Target: Preview branch only (`feat/free-live-video-preview`)
Safety: audit/quarantine only. Nothing in this report is approved for public playback.

## Inputs reviewed

- `nguon-video-51fuli-Csn.csv` — 107 rows.
- `nguon-video-51fuli-Csn.txt` — describes 107 unique destination URLs; the source page's API had 0/221 direct `mv_m3u8` values.
- `最新原创岗位合集.xlsx` — 344 spreadsheet rows. The first rows show recruitment records (job titles, headcount, salary range, job descriptions, hiring team), not a VOD catalogue.

## Findings

### 51fuli source list

The TXT's crawl summary reports:
- 107 unique URLs.
- 1 URL that appears to be a direct MP4; 106 are landing pages, redirects, app-download pages, game pages, or other intermediary destinations.
- 0 discovered HLS `.m3u8` links.

The CSV itself contains many entries labelled as gambling, dating/chat, livestream, adult content, and games. Some labels/descriptions explicitly refer to incest, coercion/rape, voyeuristic/hidden-camera material, and other non-consensual themes. The single MP4 is linked from a page titled as an adult game and has no supplied evidence of distribution rights, performer age verification, or consent.

**Decision:** do not import any of these URLs into the public VOD catalogue or player. Keep them out of the public site and do not auto-follow redirects or scrape their media. The one MP4 is also not eligible for publication without independent rights, age, and consent evidence.

### Recruitment workbook

The workbook is a staffing/recruitment dataset, not a video catalogue. It contains job descriptions, headcount, compensation, and hiring information. It must not be parsed as video records or displayed as film cards.

**Decision:** do not import the workbook into the VOD catalogue. If the project later needs an internal staffing module, that should be a separate, access-controlled feature with a distinct schema and explicit approval.

## Import gate required before any future VOD ingestion

Every candidate must have:
1. A direct HTTPS MP4/HLS media URL (not a landing page or redirect).
2. Verifiable distribution/licensing rights.
3. Verified adult status for all performers.
4. Documented consent for recording and distribution.
5. A safe title/description and no indicators of coercion, exploitation, hidden-camera capture, incest, or sexual violence.
6. A working playback check and a legitimate poster/thumbnail source.

Missing evidence means `pending_review`; unsafe indicators mean `rejected`. Neither state may appear on the public homepage or be playable.

## Deployment boundary

This audit is committed on a feature branch based on `feat/free-live-video-preview`. It does not modify `main`, Production configuration, or production data. No deployment has been triggered by this audit alone.
