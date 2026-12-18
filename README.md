<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:30ae7b6920601bc60af43d0fe7ae3c1c367efa215fd26aecd2ab2e310d5f325d -->

# KinoStream

KinoStream is a mobile-first video and live-channel web app built with React 19, TypeScript, Vite 8, Tailwind CSS 4, and hls.js. The repository currently contains four HTML pages: the main catalog, Admin, Auth, and Stripcash Hub. The production build emits the catalog, Admin, and Stripcash Hub.

> **Implementation status:** the public catalog and M3U player are client-side features; Admin moderation calls the HGXXX Preview API directly; the Auth page is a UI scaffold; server-side session and admin-proxy handlers exist in `functions/` but are not yet wired into the Admin/Auth screens; Stripcash is a UI scaffold only. Do not interpret the presence of server handlers or screens as proof of a live integration.

## Pages

| Page | Entry point | Current behavior |
| --- | --- | --- |
| `/` ( `index.html` ) | `src/main.tsx` → `src/App.tsx` | VOD discovery, search/filter/sort, saved/recent items, JSON catalog import, M3U live channels, HLS/MP4 playback, QR sharing. |
| `/admin.html` | `src/admin.tsx` → `src/AdminApp.tsx` | HTTPS stream preview, JSON/M3U candidate import, and per-record HGXXX Preview moderation. |
| `/auth.html` | `src/auth.tsx` → `src/AuthApp.tsx` | Login form and Google/GitHub/forgot-password UI. These actions currently show informational notices; the screen does not submit credentials to the session endpoints or perform OAuth. |
| `/stripcash.html` | `src/stripcash.tsx` → `src/StripcashApp.tsx` | Integration readiness dashboard only. No Stripcash API calls, live models, statistics, or player integration. |

## Repository layout

```text
.
├── index.html
├── admin.html
├── auth.html
├── stripcash.html
├── package.json
├── package-lock.json
├── bun.lock
├── tsconfig.json
├── vite.config.ts
├── wrangler.jsonc
├── functions/
│   ├── _lib/session.ts
│   └── api/
│       ├── session.ts
│       ├── session/login.ts
│       ├── session/logout.ts
│       └── admin/videos.ts
│           └── [id]/status.ts
├── docs/
│   ├── ai-bot-admin-api-integration.md
│   └── stripcash-integration.md
├── public/assets/aistudio/
│   ├── playlist_cd52d4d2.m3u
│   └── hxx-catalog-pending_faf29029.json
└── src/
    ├── App.tsx
    ├── AdminApp.tsx
    ├── AuthApp.tsx
    ├── StripcashApp.tsx
    ├── main.tsx
    ├── admin.tsx
    ├── auth.tsx
    ├── stripcash.tsx
    ├── index.css
    ├── components/
    └── utils/
```

Vite's multi-page build inputs are configured in `vite.config.ts` for `index.html`, `admin.html`, and `stripcash.html`. The Auth HTML entry is present in the repository, but it is **not currently listed** in the Vite `build.rollupOptions.input`; therefore, do not assume `auth.html` is emitted in `dist/` until that build configuration is updated and verified.

## Main catalog and live channels

- VOD content is assembled from the in-code `MEDIA_CATALOG` and optional user-imported JSON items.
- Saved items, recent items, and custom catalog data use browser `localStorage`; they are device/browser-origin local, not shared server records.
- The default M3U playlist is loaded from `public/assets/aistudio/playlist_cd52d4d2.m3u`. Users can also import an M3U file or paste playlist text.
- The player supports HLS through hls.js and browser-native supported media formats. CORS, mixed-content, and third-party stream restrictions remain outside the app's control.
- JSON catalog import applies the validation rules in `src/utils/jsonCatalogParser.ts`. Review the parser before changing acceptance rules.

## Admin and authentication boundaries

The Admin dashboard imports, lists, and moderates sources through the HGXXX Preview API. It saves the operator-provided Preview token in browser `localStorage` after confirmation and reloads the queue from the API. Approval requires rights evidence for each record. The dashboard does not publish moderation changes into the public catalog through browser storage.

The repository also contains server-side handlers under `functions/api/`:
- `GET /api/session` checks whether a signed session cookie is present.
- `POST /api/session/login` validates the configured admin password and issues an HttpOnly session cookie.
- `POST /api/session/logout` clears the session cookie.
- `GET /api/admin/videos` proxies an authenticated list request to the configured ai-bot API.
- `PATCH /api/admin/videos/:id/status` proxies a per-record approve/reject request.

These handlers require server-side environment values: `KINOSTREAM_ADMIN_PASSWORD`, `KINOSTREAM_SESSION_SECRET` (at least 32 characters), `AI_BOT_API_BASE` (HTTPS), and `ADMIN_TOKEN`. Never place these values in browser code, `VITE_*` variables, or committed files. The handlers use the session helper in `functions/_lib/session.ts`. Their presence in source does not prove that the current deployment runtime exposes them or that the UI calls them.

The Auth page currently does not call these routes. It is a presentation scaffold and must not be described as working email/password or OAuth authentication.

See [Admin API integration status](docs/ai-bot-admin-api-integration.md).

## Stripcash boundary

Stripcash Hub is linked from Admin and shows integration readiness only. It reports that credentials and access are not configured and does not fetch real model, player, campaign, or statistics data. Live integration requires approved access and server-side secret handling. See [Stripcash integration status](docs/stripcash-integration.md).

## Local development and validation

Requirements: Node.js 22 is used by the Integration CI workflow. Use the lockfile and package manager expected by the command being run.

```bash
npm ci --legacy-peer-deps
npm run dev
npm run lint
npm run build
npm run preview
```

The dev server runs on port 3000. The Integration CI workflow at `.github/workflows/kinostream-integration-ci.yml` runs `npm ci --legacy-peer-deps`, `npm run lint`, and `npm run build`. Tests are present in `src/App.test.tsx` and under `src/utils/`; the current Integration CI workflow does not run a test command.

Cloudflare Preview build settings may use a separate build command. The repository's `wrangler.jsonc` declares static assets from `dist/` and SPA fallback behavior; it does not by itself configure production secrets or prove that all `functions/` routes are active in a given runtime.

## Safety and change constraints

- Keep new catalog records pending until a human review; do not silently auto-approve imported content.
- Do not change existing catalog, M3U, player, moderation, or playback permissions as part of documentation-only work.
- Keep credentials server-side and out of Git history and browser bundles.
- Do not treat UI placeholders, localStorage changes, sample data, or a successful static build as proof of a live backend integration.
- Do not deploy this feature branch to Production or change DNS as part of Preview validation.

<!-- /coderabbit-ai-generated:v1 -->
