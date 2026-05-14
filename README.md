# Chat Message Translator

Extension Manifest V3 cho Chrome/Edge để dịch tin nhắn trên Discord Web và Telegram Web.

## Tính năng

- Version hiện tại: `1.3.9`.
- Bản quyền: `© DevTDV. All rights reserved.`
- Có icon riêng cho extension và toolbar.
- Chạy trên `discord.com/channels/*`, `canary.discord.com/channels/*`, `ptb.discord.com/channels/*`.
- Chạy trên Telegram Web tại `web.telegram.org`.
- Thêm nút `T` cạnh nội dung tin nhắn Discord/Telegram để dịch từng tin.
- Nút dịch của tin nhắn Discord thường hiển thị sát nội dung text, không chen dòng giữa text và ảnh đính kèm.
- Nút dịch của Discord embed/card hiển thị trong góc card, không rơi xuống dòng riêng.
- Kết quả dịch của Discord embed/card hiển thị inline dưới card, không dùng tab/popup bên phải.
- Discord embed/card không dùng bộ lọc cùng-ngôn-ngữ ở client vì card có thể trộn nhiều ngôn ngữ hoặc có selector ngôn ngữ.
- Hỗ trợ thêm text trong Discord embed/card của bot như title, mô tả, field, footer và chỉ gắn một nút dịch cho cả card.
- Không dịch trực tiếp nút bấm hoặc menu chọn của bot để tránh làm hỏng thao tác.
- Dịch cục bộ một số notice giao diện Discord phổ biến, ví dụ không có quyền gửi tin nhắn trong kênh.
- Có chế độ tự động dịch tin đang hiển thị và tin nhắn mới.
- Có khung `Dịch thủ công` ở đầu popup để nhập nội dung và dịch nhanh bằng provider/ngôn ngữ đang chọn.
- Dịch thủ công có nút đảo chiều để dịch ngược lại với setting hiện tại mà không đổi setting chính.
- Tự bỏ qua tin nhắn đã cùng ngôn ngữ với ngôn ngữ đích, ví dụ `vi -> vi`.
- Mặc định dịch sang Tiếng Việt, có thể đổi ngôn ngữ trong popup.
- Hỗ trợ 3 provider:
  - `Google public`: không cần key, dùng nhanh, có thể bị giới hạn nếu lạm dụng.
  - `LibreTranslate`: cấu hình endpoint/API key riêng trong Options.
  - `MyMemory`: cần chọn rõ ngôn ngữ gốc, không dùng `Tự nhận diện`.
- Nếu cấu hình LibreTranslate ở domain riêng, Chrome/Edge sẽ hỏi cấp thêm quyền cho domain đó khi bấm lưu trong Options.

## Cài đặt trên Chrome hoặc Edge

1. Mở `chrome://extensions` hoặc `edge://extensions`.
2. Bật `Developer mode`.
3. Chọn `Load unpacked`.
4. Trỏ tới thư mục:

```text
D:\Extensions\discord-telegram-translator-extension
```

5. Mở hoặc tải lại Discord Web tại `https://discord.com/channels/@me` hoặc Telegram Web tại `https://web.telegram.org`.

Sau khi sửa code extension, bấm `Reload` tại trang quản lý extension rồi tải lại tab Discord/Telegram.

## Cách dùng

- Bấm biểu tượng extension để chọn ngôn ngữ đích.
- Dán nội dung vào khung `Dịch thủ công` trong popup rồi bấm `Dịch ngay`, hoặc nhấn `Ctrl + Enter`.
- Bấm nút `⇄` trong khung `Dịch thủ công` nếu muốn đảo chiều dịch riêng cho nội dung nhập tay.
- Trong Discord Web hoặc Telegram Web, bấm nút `T` cạnh tin nhắn để hiện hoặc ẩn bản dịch.
- Bật `Tự động dịch tin đang hiển thị và tin mới` nếu muốn extension tự dịch các tin đang thấy trên màn hình và tiếp tục dịch các tin mới xuất hiện.
- Vào `Cấu hình provider` nếu muốn dùng LibreTranslate riêng hoặc MyMemory.

## Lưu ý quyền riêng tư

Nội dung tin nhắn được gửi tới provider dịch đã chọn. Nếu không muốn gửi dữ liệu qua endpoint public, hãy tự host LibreTranslate và cấu hình endpoint trong Options.

## Giới hạn hiện tại

- Chỉ hỗ trợ Discord Web và Telegram Web trong trình duyệt có cài extension.
- Không can thiệp vào Discord/Telegram desktop app nếu app đó không hỗ trợ load Chrome extension.
- DOM của Discord/Telegram thay đổi thường xuyên; nếu nút `T` không hiện, tải lại trang web hoặc bấm `Quét lại tab hiện tại` trong popup.
