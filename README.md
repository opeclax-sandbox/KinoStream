# KinoStream — Nền tảng phát video trực tuyến & Truyền hình M3U

**KinoStream** là ứng dụng web phát video trực tuyến và truyền hình IPTV xây dựng bằng **React**, **TypeScript**, **Vite**, **Tailwind CSS** và **hls.js**. Giao diện tối giản với các ô video và nút bấm vuông góc cạnh, bố cục lưới **2 ô video mỗi hàng** tối ưu cho cả máy tính lẫn điện thoại, đi kèm trang quản trị nguồn phát riêng tại `/admin.html`.

---

## 1. Cấu trúc thư mục dự án

Tại **thư mục gốc (`/`)** luôn có sẵn tệp `index.html` cùng tệp `admin.html` theo cấu trúc Multi-Page App (MPA) của Vite:

```text
.
├── index.html                  # Trang chính của KinoStream (thư mục gốc)
├── admin.html                  # Trang quản trị phê duyệt nguồn & phát URL trực tiếp
├── package.json                # Khai báo thư viện và các lệnh build/dev/lint
├── tsconfig.json               # Cấu hình TypeScript
├── vite.config.ts              # Cấu hình Vite MPA (xuất cả index.html & admin.html)
├── README.md                   # Tài liệu hướng dẫn chi tiết dự án
├── public/
│   └── assets/aistudio/
│       └── playlist_cd52d4d2.m3u   # Danh sách kênh M3U mặc định tích hợp sẵn
└── src/
    ├── main.tsx                # Điểm khởi chạy của trang chính (index.html)
    ├── admin.tsx               # Điểm khởi chạy của trang quản trị (admin.html)
    ├── App.tsx                 # Giao diện người dùng chính, điều hướng tab & bộ lọc
    ├── AdminApp.tsx            # Giao diện quản trị: duyệt nguồn & phát URL trực tiếp
    ├── index.css               # Tailwind CSS và hiệu ứng chuyển động mượt mà
    ├── components/
    │   ├── HeroCarousel.tsx    # Khu vực tiêu điểm nổi bật có chuyển slide
    │   ├── MediaCard.tsx       # Thẻ video VOD vuông góc cạnh (2 ô/hàng)
    │   ├── LiveChannelCard.tsx # Thẻ kênh truyền hình trực tiếp M3U
    │   ├── VideoPlayerModal.tsx# Trình phát HLS/MP4 hỗ trợ phóng to toàn màn hình
    │   └── DragShareFloat.tsx  # Tiện ích chia sẻ mã QR có thể kéo thả & tải SVG
    └── utils/
        ├── mediaCatalog.ts     # Dữ liệu mẫu, định dạng thời lượng, tìm kiếm & sắp xếp
        ├── m3uParser.ts        # Bộ phân tích cú pháp #EXTM3U và nhóm kênh
        ├── jsonCatalogParser.ts# Bộ nhập danh mục JSON hợp lệ & kiểm tra an toàn
        ├── adminSources.ts     # Logic kiểm duyệt nguồn, xác thực URL trực tiếp
        └── *.test.ts           # Bộ kiểm thử đơn vị (node:test)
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

### Mẫu danh sách kênh M3U (`#EXTM3U`)
```m3u
#EXTM3U
#EXTINF:-1 tvg-logo="https://example.com/logo.png" group-title="Thể thao",Kênh Thể Thao HD
https://example.com/live/channel.m3u8
```

---

## 5. Lưu ý kỹ thuật khi phát luồng trực tuyến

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
