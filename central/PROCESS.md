# Quy trình đồng bộ dữ liệu media về nhánh trung tâm

Nhánh trung tâm: integration/kinostream-media-central

## Mục tiêu
- Tập trung bản ghi nguồn video từ upstream admin API.
- Xuất metadata 1.020 video Telegram và các tham chiếu bài đăng ảnh từ Preview D1.
- Lập chỉ mục URL poster/thumbnail HTTPS và kiểm tra HTTP + MIME để phân biệt ảnh thật với URL lỗi hoặc URL không phải ảnh.
- Giữ nguyên trạng thái quyền, kiểm duyệt và xuất bản; không tự công khai dữ liệu mới.

## Cách chạy
GitHub Actions → KinoStream Central Media Sync → Run workflow.
Workflow cũng chạy tự động mỗi ngày.

## Dữ liệu được lưu
- central/catalog/video-sources.json
- central/catalog/telegram_sources.json
- central/catalog/telegram_media_items.json
- central/catalog/telegram_history_assets.json
- central/media/poster-index.json
- central/INVENTORY.json

## Giới hạn quan trọng
Nhánh Git lưu metadata, URL nguồn và chỉ mục ảnh đã xác minh, không lưu các tệp video/ảnh nhị phân dung lượng lớn. Video và ảnh gốc vẫn nằm ở kho lưu trữ/host nguồn. Các tham chiếu ảnh Telegram không đồng nghĩa với tệp ảnh đã tải về. Nếu muốn chuyển cả bytes của media, cần một bước riêng đưa tệp vào Cloudflare R2 hoặc kho media được cấp quyền, sau đó ghi URL mới vào manifest.

Workflow chỉ đọc upstream API và Preview D1, chỉ ghi vào nhánh trung tâm. Không deploy Worker, không thay đổi main, không thay đổi Production, không thay đổi public catalog.
