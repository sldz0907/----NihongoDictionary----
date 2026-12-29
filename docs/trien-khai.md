# Triển khai Kotoba

`Dockerfile` build React và ASP.NET Core 10, sau đó phục vụ giao diện, API và tệp mô hình từ cùng một địa chỉ. Container khởi động trực tiếp `Kotoba.Api.dll` để giảm thời gian cold start (công cụ migration vẫn được đóng gói tại `import/Kotoba.Import.dll` để chạy thủ công hoặc qua Render Pre-Deploy khi có migration mới). Dịch câu và phân tích ảnh có thể nối tới AI server chạy trên máy cá nhân qua tunnel (`npm run ai:tunnel`).

## Cấu hình dịch vụ

| Biến | Giá trị |
| --- | --- |
| `DATABASE_URL` | URL PostgreSQL của môi trường triển khai. Có thể dùng `ConnectionStrings__Kotoba` nếu đã có chuỗi kết nối Npgsql. |
| `Google__ClientId` | Client ID web ở Google Cloud dùng để xác minh đăng nhập. |
| `VITE_GOOGLE_CLIENT_ID` | Cùng Client ID, được truyền khi build frontend. |
| `DataProtection__KeyRingPath` | Đường dẫn có quyền ghi trên đĩa lưu trữ bền vững nếu cần duy trì phiên đăng nhập qua các lần thay container. |
| `AiService__BaseUrl` | URL công khai của AI backend (khuyên dùng **ngrok Static Domain** cố định `https://<domain>.ngrok-free.app` khi chạy `npm run ai:tunnel` trên máy cá nhân; dán 1 lần duy nhất). |
| `VITE_KOTOBA_SERVER_LANGUAGE` | Đặt `1` (hoặc `true`) khi build frontend để ưu tiên gọi dịch câu / OCR / phân tích qua backend API thay vì chỉ chạy cục bộ trên trình duyệt. |

### Kết nối Render với AI cá nhân bằng ngrok Static Domain cố định (khuyên dùng)

1. Tạo tài khoản miễn phí tại [dashboard.ngrok.com](https://dashboard.ngrok.com/signup) → lấy **Your Authtoken** và tạo 1 tên miền cố định miễn phí tại **Domains → New Domain**.
2. Thêm 2 dòng vào `backend/ai/.env.local` (tệp cục bộ không đẩy lên Git):
   ```env
   NGROK_AUTHTOKEN=<your-authtoken>
   NGROK_DOMAIN=<ten-co-dinh>.ngrok-free.app
   ```
3. Đặt **`AiService__BaseUrl=https://<ten-co-dinh>.ngrok-free.app`** trên Render **1 lần duy nhất**. Backend ASP.NET Core tự gửi header `ngrok-skip-browser-warning: 1` nên không bao giờ hiện trang cảnh báo *Visit Site*.
4. Mỗi khi muốn bật AI cá nhân, chạy `npm run ai:tunnel` (nếu bỏ trống `NGROK_DOMAIN`, script tự rơi về Cloudflare Quick Tunnel).

**Tự động cập nhật khi sửa code:** mọi lệnh `git push origin main` sẽ tự deploy giao diện React + ASP.NET Core 10 lên Render; thay đổi trong `backend/ai/` có hiệu lực ngay khi khởi động lại `npm run ai:tunnel` mà không cần đổi URL.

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

## Tự host trọn bộ trên máy cá nhân (không dùng Render)

Nếu không muốn dùng Render hoặc bị giới hạn RAM miễn phí, chạy trọn bộ PostgreSQL + Python AI (`8001`) + React (`dist/` bật `VITE_KOTOBA_SERVER_LANGUAGE=1`) + ASP.NET Core 10 (`8080`) và mở ra HTTPS công khai qua Cloudflare Tunnel bằng 1 lệnh:

```powershell
npm run host:public
```

- Lệnh hỗ trợ `--skip-build` (dùng lại `dist/` và `Kotoba.Api.dll` đã build) và `--port <số cổng>` (mặc định `8080`).
- Mặc định dùng Cloudflare Quick Tunnel (cấp URL `https://*.trycloudflare.com` tạm thời). Nếu có tên miền riêng trên Cloudflare, đặt biến môi trường `CLOUDFLARED_TUNNEL_TOKEN` để dùng Named Tunnel với tên miền cố định.
- Lưu ý: tắt máy tính hoặc đóng cửa sổ lệnh sẽ tắt trang web công khai. Nếu muốn dùng Google Sign-In trên URL tạm, cần khai báo origin tương ứng trong **Authorized JavaScript origins** của Google OAuth Client.
