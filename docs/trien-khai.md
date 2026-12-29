# Triển khai Kotoba

`Dockerfile` build React và ASP.NET Core 10, sau đó phục vụ giao diện, API và tệp mô hình từ cùng một địa chỉ. Container khởi động trực tiếp `Kotoba.Api.dll` để giảm thời gian cold start (công cụ migration vẫn được đóng gói tại `import/Kotoba.Import.dll` để chạy thủ công hoặc qua Render Pre-Deploy khi có migration mới). Dịch câu và phân tích ảnh có thể nối tới AI server chạy trên máy cá nhân qua tunnel (`npm run ai:tunnel`).

## Cấu hình dịch vụ

| Biến | Giá trị |
| --- | --- |
| `DATABASE_URL` | URL PostgreSQL của môi trường triển khai. Có thể dùng `ConnectionStrings__Kotoba` nếu đã có chuỗi kết nối Npgsql. |
| `Google__ClientId` | Client ID web ở Google Cloud dùng để xác minh đăng nhập. |
| `VITE_GOOGLE_CLIENT_ID` | Cùng Client ID, được truyền khi build frontend. |
| `DataProtection__KeyRingPath` | Đường dẫn có quyền ghi trên đĩa lưu trữ bền vững nếu cần duy trì phiên đăng nhập qua các lần thay container. |
| `AiService__BaseUrl` | URL công khai của AI backend (ví dụ Cloudflare Quick Tunnel khi chạy `npm run ai:tunnel` trên máy cá nhân). |
| `VITE_KOTOBA_SERVER_LANGUAGE` | Đặt `1` (hoặc `true`) khi build frontend để ưu tiên gọi dịch câu / OCR / phân tích qua backend API thay vì chỉ chạy cục bộ trên trình duyệt. |

Khi tạo web service trên Render, chọn Docker, đặt đường dẫn Dockerfile là `./Dockerfile` và đường dẫn kiểm tra là `/api/v1/health`. Dịch vụ dùng biến `PORT` của nền tảng. Khi có migration EF Core mới, chạy `dotnet import/Kotoba.Import.dll migrate` (qua Pre-Deploy command hoặc chạy trực tiếp bằng `DATABASE_URL`). Khai báo URL HTTPS của website trong **Authorized JavaScript origins** của Google OAuth Client. [Tài liệu Docker trên Render](https://render.com/docs/docker) · [Tài liệu Google Identity Services](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).

### Endpoint kiểm tra và giữ service luôn thức

- `GET` / `HEAD` `/api/v1/health`: kiểm tra nhanh kết nối & schema PostgreSQL (timeout 3 giây, không gọi `AiService` nên không bị chậm khi tunnel AI cá nhân đang tắt). Dùng cho Render Health Check và `UptimeRobot` / `cron-job.org`.
- `GET` / `HEAD` `/api/v1/ping`: liveness cực nhẹ không chạm DB hay AI. Dùng nếu muốn giữ container Render thức mà không đánh thức PostgreSQL.
- `GET` `/api/v1/health/ai`: kiểm tra riêng xem AI server (`AiService__BaseUrl`) có đang online hay không (timeout 3 giây, trả `{ "status": "ready" }` hoặc `{ "status": "unavailable" }`).

Do cron của GitHub Actions (`.github/workflows/keep-alive.yml`, đặt `*/5 * * * *`) có thể bị trễ vào giờ cao điểm, nên cấu hình thêm monitor bên ngoài (**cron-job.org** hoặc **UptimeRobot**, chu kỳ **5–10 phút**) ping `https://kotoba-dht9.onrender.com/api/v1/health` (hoặc `/api/v1/ping`). Khi chạy AI backend cá nhân bằng `npm run ai:tunnel` (`scripts/start-ai-tunnel.ps1`), script cũng tự động gửi `HEAD` tới `/api/v1/health` mỗi 5 phút để giữ Render luôn ấm.

## Cơ sở dữ liệu

Chuẩn bị một PostgreSQL riêng cho Kotoba. Sau khi migration thành công, nhập JMdict, KANJIDIC2 và các nghĩa tiếng Việt đã duyệt theo tài liệu backend. Tệp dữ liệu nguồn đầy đủ được lưu bên ngoài kho Git. [Các lệnh nhập dữ liệu](../backend/README.md).

Để nạp bảng ngữ pháp, cài `psycopg[binary]`, đặt `KOTOBA_DB_DSN` bằng chuỗi kết nối PostgreSQL của môi trường triển khai rồi chạy `python backend/data/grammar/seed_grammar.py` từ một bản checkout riêng. Script cập nhật hai tệp JSON ngữ pháp cùng lúc với việc nạp dữ liệu.

Sau khi có địa chỉ HTTPS, kiểm tra `/api/v1/health`, kết quả tra `日本` và `ăn`, rồi thử tải ảnh Nhật–Việt và dịch một câu ở hai chiều. Kiểm tra Google đăng nhập và lưu thẻ bằng tài khoản thử nghiệm.
