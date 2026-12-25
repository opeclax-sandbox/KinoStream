# Quy trình đồng bộ dữ liệu media về nhánh trung tâm

Nhánh trung tâm: integration/kinostream-media-central

## Mục tiêu
- Tập trung bản ghi nguồn video từ upstream admin API.
- Xuất metadata video Telegram và tham chiếu bài đăng ảnh từ Preview D1.
- Lập chỉ mục URL poster/thumbnail HTTPS và kiểm tra HTTP + MIME để phân biệt ảnh thật với URL lỗi hoặc URL không phải ảnh.
- Giữ nguyên trạng thái quyền, kiểm duyệt và xuất bản; không tự công khai dữ liệu mới.

## Dữ liệu được lưu
- central/catalog/video-sources.json
- central/catalog/telegram_sources.json
- central/catalog/telegram_media_items.json
- central/catalog/telegram_history_assets.json
- central/media/poster-index.json
- central/INVENTORY.json

## Kích hoạt
- Push thay đổi workflow vào nhánh trung tâm sẽ kích hoạt đồng bộ.
- Workflow có cấu hình workflow_dispatch và lịch hằng ngày; GitHub chỉ kích hoạt thủ công/theo lịch khi workflow cũng tồn tại trên nhánh mặc định. Hiện tại chưa đưa workflow vào main nên hai cơ chế đó chưa được coi là đang hoạt động.
- Các commit chỉ thay đổi thư mục central/ không kích hoạt lại workflow, tránh vòng lặp tự chạy.

## Đối soát số lượng nguồn\nWorkflow ghi lại tổng số API báo cáo, số dòng thô theo trang, số ID trùng và số dòng thiếu ID vào `central/catalog/video-source-sync-diagnostics.json`. Không tự thêm bản ghi giả để ép số lượng lên 560; chỉ bổ sung bản ghi khi xác định được ID và dữ liệu gốc.\n\n`central/media/poster-audit.json` liệt kê các URL không vượt qua kiểm tra HTTP/MIME. URL lỗi không được thay bằng ảnh của video khác.\n\n## Giới hạn quan trọng
Nhánh Git lưu metadata, URL nguồn và chỉ mục ảnh đã xác minh, không lưu các tệp video/ảnh nhị phân dung lượng lớn. Video và ảnh gốc vẫn nằm ở kho lưu trữ/host nguồn. Các tham chiếu ảnh Telegram không đồng nghĩa với tệp ảnh đã tải về. Nếu muốn chuyển cả bytes của media, cần một bước riêng đưa tệp vào Cloudflare R2 hoặc kho media được cấp quyền, sau đó ghi URL mới vào manifest.

Workflow chỉ đọc upstream API và Preview D1, chỉ ghi vào nhánh trung tâm. Không deploy Worker, không thay đổi main, không thay đổi Production, không thay đổi public catalog.


## Xuất ảnh bìa an toàn

- `central/media/poster-index.json` giữ toàn bộ URL gốc cùng kết quả kiểm tra, kể cả URL lỗi để phục vụ điều tra.
- `central/media/verified-posters.json` chỉ chứa URL trả HTTP thành công và MIME `image/*`.
- `central/catalog/video-sources-display.json` là bản dành cho giao diện; chỉ trường ảnh bị lỗi mới bị đặt `null`. Không thay ảnh lỗi bằng ảnh của video khác.
- `central/catalog/video-sources.json` vẫn giữ dữ liệu nguồn nguyên bản để không mất thông tin và có thể khôi phục khi nhà cung cấp sửa URL.

## Đối soát mốc 560

API quản trị hiện báo `total=558`, trả 558 dòng thô, 558 ID duy nhất, không ID trùng và không thiếu ID. Vì vậy không có hai bản ghi bị rơi trong quá trình phân trang của lần đồng bộ này. Chênh lệch 2 là giữa mốc tham chiếu 560 trước đây và tổng thực tế của API hiện tại. Chỉ có thể xác định hai bản ghi cụ thể khi có danh sách ID 560 gốc hoặc nguồn dữ liệu lịch sử có thẩm quyền; workflow không tự tạo hai bản ghi thay thế.
