<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:30ae7b6920601bc60af43d0fe7ae3c1c367efa215fd26aecd2ab2e310d5f325d -->

# VITAMIN.LIVE

Mobile-first video discovery and live-channel product prototype, based on the VITAMIN.LIVE product strategy and wireframe.

## Product navigation
- **Discover:** existing catalog, search, filters, saved items, the approved HGXXX catalog and HLS/MP4 playback. Submit JSON candidates through Admin for moderation.
- **Player:** embedded playback with fullscreen, HLS quality selection and VOD seeking.
- **Live:** M3U/HLS channels and connected creator rooms. The product direction is vertical 9:16 interactive rooms.
- **Creators:** creator discovery surface and sample wireframe profile.
- **Wallet:** reference coin packages and proposed membership tiers.
- **Profile:** account entry, saved content, privacy/device information and membership entry points.

## Safety and compliance boundaries
- The age dialog is a self-declaration only. It is not age or identity verification.
- Do not expose sensitive previews before market-specific age verification is implemented.
- Creator data and badges shown in the UI are illustrative unless verified by a trusted backend.
- The Wallet is a prototype. No checkout, payment collection, coin balance or coin issuance is connected.
- Live chat, reactions, gifts and real-time creator rooms require a live-streaming and moderation backend.
- Authentication screens are scaffolding unless server-side session/OAuth flows are separately implemented and verified.
- Stripcash Hub remains a readiness surface; no Stripcash API connection is assumed.

## Monetization references (not activated)
- VIP: proposed 99,000–149,000 VND/month.
- Premium: proposed 249,000–399,000 VND/month.
- Coin packages: 29,000 / 59,000 / 149,000 / 299,000 / 599,000 VND.
- Coin conversion, taxes, fees, payout split and refund policy remain undecided. These are not live offers.

## Required production work
1. Market-specific age verification and content access policy.
2. Live room service, chat, reactions, gifts and live moderation.
3. Creator identity/consent/rights verification and creator dashboard.
4. Secure checkout, signed webhooks, idempotency, immutable ledger, reconciliation, refunds and chargeback handling.
5. Daily/monthly spending limits, anomaly alerts, self-exclusion and privacy-safe notifications.
6. Legal, app-store and payment-provider review for the launch market.

## Roadmap
1. Core platform: age checks, discovery, public live, profile/search, report/block/mute and basic ledger design.
2. Controlled monetization: membership, secure checkout, coin wallet, gifts, creator dashboard, spend controls and refund support.
3. Community and optimization: streaks, supporter badges, fan levels, creator analytics, recommendations, experiments and advanced moderation.

## Cloudflare Stream Live (Preview)

Creator live streaming is wired to Cloudflare Stream Live in Preview only.

Required Worker secrets/vars (never commit token values):
- `STREAM_API_TOKEN` — Cloudflare API token with Stream:Edit access.
- `STREAM_ACCOUNT_ID` — Cloudflare account ID containing the Stream product.

Creator start flow: `POST /api/creator/live/start` creates a Cloudflare Live Input only after an authenticated, age-verified, verified Creator starts a session. The response returns RTMPS ingest URL and Stream Key to that Creator only. The public room feed polls provider connection state and exposes playback only after the input reports `connected`/`reconnected`. `POST /api/creator/live/end` disables the input and ends the room. `GET /api/creator/me` returns the authenticated Creator's current room status.

Cloudflare Stream usage may incur charges under the account's current plan. No Live Input is created during deployment; the first Creator start action creates one. Do not configure secrets or start a stream until account pricing and permissions are approved. Payments, wallet, coin issuance and Production remain disabled/unchanged.

## Deployment
- Work is developed on `integration/kinostream-composed`.
- Preview Worker: https://kinostream-preview.opeclax-ai.workers.dev
- Production and DNS are intentionally unchanged.
- Technical identifiers and existing server secrets remain unchanged; secrets must stay server-side.

## Pages

| Page | Entry point | Current behavior |
| --- | --- | --- |
| `/` ( `index.html` ) | `src/main.tsx` → `src/App.tsx` | VOD discovery, search/filter/sort, saved/recent items, HGXXX catalog, M3U channels, creator live rooms, embedded HLS/MP4 playback, QR sharing. |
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

## Playback and sharing

### Truyền hình trực tiếp M3U
- Tự động tải danh sách kênh từ `public/assets/aistudio/playlist_cd52d4d2.m3u`.
- Lọc theo nhóm kênh, tìm kiếm theo tên kênh, bật/tắt chế độ **Chỉ kênh HTTPS**.
- Hỗ trợ **Nạp tệp M3U** từ máy hoặc **Dán M3U** trực tiếp bằng đoạn văn bản `#EXTM3U`.

### Trình phát video & Chế độ phóng to toàn màn hình
- Giải mã luồng **HLS (`.m3u8`)** bằng `hls.js` và phát trực tiếp tệp **`.mp4`, `.webm`, `.mov`**.
- **Chế độ phóng to toàn màn hình**: Nhấn nút **Phóng to** (hoặc phím `F`) để mở rộng khung phát toàn bộ màn hình; nhấn **Thu nhỏ** (hoặc phím `Esc`) để quay lại cửa sổ trình phát.
- Xử lý rõ ràng các luồng bị hạn chế CORS/HTTP hoặc định dạng `.ts` kèm nút **Sao chép URL luồng** để mở bằng trình phát ngoài (VLC, IINA).

### Tiện ích chia sẻ mã QR (`#drag-share-float`)
- Hiển thị nổi phía trên trình phát khi nhấn **Mã QR** trên thanh đầu trang hoặc **Chia sẻ** trong trình phát.
- Cho phép kéo thả dọc, sao chép liên kết chia sẻ hoặc **Lưu mã** dưới dạng ảnh `.svg`.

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

## Cloudflare Preview — Admin API proxy

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:9745991287ad6a90e7360687ce248cee7eb8707321450590f96f9cb75b16788c -->

Admin signs in with the configured Preview admin password and uses the Worker session proxy for HGXXX source moderation. The upstream token remains in Worker secrets. The separate Auth screen does not use the Admin session.

<!-- /coderabbit-ai-generated:v1 -->

Cloudflare Pages Functions được đặt trong thư mục `functions/` và chạy cùng origin với trang quản trị. Cấu hình các biến sau trong **Cloudflare Pages → Settings → Variables and Secrets → Preview** (không đặt secret có tiền tố `VITE_`):

| Tên | Loại | Mục đích |
|---|---|---|
| `KINOSTREAM_ADMIN_PASSWORD` | Secret | Mật khẩu đăng nhập trang quản trị Preview |
| `KINOSTREAM_SESSION_SECRET` | Secret | Khóa ký cookie phiên, tối thiểu 32 ký tự ngẫu nhiên |
| `ADMIN_TOKEN` | Secret | Bearer token backend của ai-bot |
| `AI_BOT_API_BASE` | Variable | URL HTTPS của ai-bot Preview Worker |

Endpoints cùng origin:
- `POST /api/session/login`
- `GET /api/session`
- `POST /api/session/logout`
- `GET /api/admin/videos?status=pending|approved|rejected|all&limit=50&offset=0`
- `PATCH /api/admin/videos/:id/status` với body `{"status":"approved"|"rejected"}`

Cookie phiên được ký HMAC và đặt `HttpOnly`, `Secure`, `SameSite=Strict`, thời hạn 8 giờ. Proxy chỉ chuyển tiếp các route kiểm duyệt được cho phép và giữ `ADMIN_TOKEN` ở phía máy chủ. Không cấu hình secrets trong client build hoặc repository.

Chỉ bật các secrets trên môi trường Preview. Không triển khai Production hoặc thay đổi DNS trong giai đoạn này.
