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

---

## 2. Các tính năng chính

### Trang chính (`/index.html`)
- **Tiêu điểm nổi bật (Hero Carousel)**: Trình chiếu nội dung chọn lọc, hỗ trợ chuyển slide mượt mà, nút phát nhanh và đánh dấu lưu.
- **Lưới 2 ô video mỗi hàng**: Hiển thị đồng nhất 2 cột trên mọi kích thước màn hình với thiết kế vuông góc cạnh (`rounded-none`).
- **Tìm kiếm, lọc & sắp xếp**: Lọc theo danh mục (`Tất cả`, `Điện ảnh`, `Tài liệu`, `Âm nhạc`, `Thể thao`, `Văn hóa`), sắp xếp theo mức nổi bật, lượt xem hoặc thời lượng.
- **Đã xem gần đây & Đã lưu**: Lưu tự động vào `localStorage` để truy cập lại nhanh chóng.
- **Nạp danh mục JSON cục bộ**: Cho phép nhập tệp `.json` hợp lệ (chỉ nhận mục đã duyệt bản quyền và an toàn nội dung) hoặc tải về **Mẫu JSON** chuẩn.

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

### Trang quản trị (`/admin.html`)
- Đăng nhập bằng mật khẩu quản trị được cấu hình riêng trong Cloudflare Pages Preview secrets.
- Phiên đăng nhập dùng cookie `HttpOnly; Secure; SameSite=Strict`; mật khẩu và token backend không được lưu trong `localStorage` hoặc gửi vào bundle trình duyệt.
- Cloudflare Pages Functions xác thực phiên và proxy các yêu cầu tới `ai-bot` bằng secret `ADMIN_TOKEN`.
- Danh sách và trạng thái kiểm duyệt được đọc từ API backend; không dùng `localStorage` làm nguồn dữ liệu video.
- Chỉ duyệt hoặc từ chối từng video sau xác nhận. Không có chức năng duyệt hàng loạt.
- Chức năng nhập video mới chưa bật trong giai đoạn này vì backend moderation API hiện chỉ hỗ trợ đọc danh sách và cập nhật trạng thái. Video mới tiếp tục ở trạng thái chờ duyệt qua luồng ingest hiện có.

---

## 3. Hướng dẫn cài đặt và chạy dự án

### Yêu cầu môi trường
- **Node.js** phiên bản `18.x` trở lên (khuyến nghị `20.x` hoặc `22.x`)
- **npm** đi kèm Node.js

### Các bước khởi chạy cục bộ

1. **Cài đặt thư viện phụ thuộc**:
   ```bash
   npm install
   ```

2. **Chạy máy chủ phát triển (Development Server)**:
   ```bash
   npm run dev
   ```
   Sau khi khởi động, mở trình duyệt tại:
   - Trang chính: `http://localhost:3000/`
   - Trang quản trị: `http://localhost:3000/admin.html`

3. **Kiểm tra kiểu dữ liệu TypeScript**:
   ```bash
   npm run lint
   ```

4. **Chạy kiểm thử đơn vị (Unit Tests)**:
   ```bash
   npx --yes tsx --test src/utils/adminSources.test.ts src/utils/jsonCatalogParser.test.ts src/utils/m3uParser.test.ts src/utils/mediaCatalog.test.ts
   ```

5. **Biên dịch bản phát hành (Production Build)**:
   ```bash
   npm run build
   ```
   Kết quả được xuất ra thư mục `dist/` bao gồm đầy đủ `dist/index.html` và `dist/admin.html`. Có thể xem thử bản build bằng lệnh:
   ```bash
   npm run preview
   ```

---

## 4. Định dạng tệp tích hợp chuẩn

### Mẫu tệp JSON danh mục video
```json
{
  "catalog": "KinoStream Safe Catalog",
  "items": [
    {
      "id": "sample-sunset-harbor",
      "title": "Hoàng Hôn Cảng Biển Miền Trung",
      "subtitle": "Tài liệu ngắn · Ghi hình 4K HDR",
      "description": "Nhịp sống ngư dân và những con tàu trở về bến cảng lúc chiều tà.",
      "category": "documentary",
      "durationSec": 1240,
      "views": 18500,
      "year": 2026,
      "resolution": "1080p",
      "director": "Minh Nhật",
      "rights_status": "approved",
      "publication_status": "published",
      "playback_url": "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8"
    }
  ]
}
```
> **Lưu ý**: Trang chủ chỉ nhập trực tiếp các mục có `rights_status: "approved"` (hoặc `cleared`/`licensed`) và `publication_status: "published"` (hoặc `public`/`active`). Các mục hợp lệ đang ở trạng thái chờ duyệt có thể nạp vào trang `/admin.html` để kiểm duyệt thủ công.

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

- **CORS & Mixed Content**: Một số máy chủ luồng phát từ bên thứ ba không bật tiêu đề CORS cho trình duyệt hoặc sử dụng giao thức `http://` trên trang `https://`. Khi gặp trường hợp này, trình phát sẽ thông báo rõ và cung cấp nút **Sao chép URL luồng** để mở bằng phần mềm phát ngoài như VLC hoặc IINA.
- **Định dạng `.ts` thô**: Trình duyệt web hiện đại chỉ giải mã trực tiếp HLS (`.m3u8`) hoặc `.mp4`/`.webm`/`.mov`; các luồng MPEG-TS (`.ts` đơn lẻ) cần mở qua trình phát IPTV chuyên dụng.
- **Đồng bộ dữ liệu cục bộ**: Dữ liệu danh sách đã lưu, lịch sử xem, hàng đợi phê duyệt quản trị và danh mục đã duyệt được lưu trong `localStorage` của trình duyệt (`kinostream_*_v1`), giúp trang chủ `/` và `/admin.html` đồng bộ tức thì trên cùng nguồn gốc tên miền.


## 6. Cloudflare Preview — Admin API proxy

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
