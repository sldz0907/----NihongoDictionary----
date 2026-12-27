# Triển khai Kotoba

`Dockerfile` build React và ASP.NET Core 10, sau đó phục vụ giao diện, API và tệp mô hình từ cùng một địa chỉ. Container chạy migration trước khi mở cổng HTTP. Trình duyệt dùng các mô hình ONNX trong `public/language` để nhận dạng ảnh và dịch câu.

## Cấu hình dịch vụ

| Biến | Giá trị |
| --- | --- |
| `DATABASE_URL` | URL PostgreSQL của môi trường triển khai. Có thể dùng `ConnectionStrings__Kotoba` nếu đã có chuỗi kết nối Npgsql. |
| `Google__ClientId` | Client ID web ở Google Cloud dùng để xác minh đăng nhập. |
| `VITE_GOOGLE_CLIENT_ID` | Cùng Client ID, được truyền khi build frontend. |
| `DataProtection__KeyRingPath` | Đường dẫn có quyền ghi trên đĩa lưu trữ bền vững nếu cần duy trì phiên đăng nhập qua các lần thay container. |

Khi tạo web service trên Render, chọn Docker, đặt đường dẫn Dockerfile là `./Dockerfile` và đường dẫn kiểm tra là `/api/v1/health`. Dịch vụ dùng biến `PORT` của nền tảng. Khai báo URL HTTPS của website trong **Authorized JavaScript origins** của Google OAuth Client. [Tài liệu Docker trên Render](https://render.com/docs/docker) · [Tài liệu Google Identity Services](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).

## Cơ sở dữ liệu

Chuẩn bị một PostgreSQL riêng cho Kotoba. Sau khi migration thành công, nhập JMdict, KANJIDIC2 và các nghĩa tiếng Việt đã duyệt theo tài liệu backend. Tệp dữ liệu nguồn đầy đủ được lưu bên ngoài kho Git. [Các lệnh nhập dữ liệu](../backend/README.md).

Để nạp bảng ngữ pháp, cài `psycopg[binary]`, đặt `KOTOBA_DB_DSN` bằng chuỗi kết nối PostgreSQL của môi trường triển khai rồi chạy `python backend/data/grammar/seed_grammar.py` từ một bản checkout riêng. Script cập nhật hai tệp JSON ngữ pháp cùng lúc với việc nạp dữ liệu.

Sau khi có địa chỉ HTTPS, kiểm tra `/api/v1/health`, kết quả tra `日本` và `ăn`, rồi thử tải ảnh Nhật–Việt và dịch một câu ở hai chiều. Kiểm tra Google đăng nhập và lưu thẻ bằng tài khoản thử nghiệm.
