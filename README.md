# Kotoba — từ điển tiếng Nhật

Kotoba dùng React, ASP.NET Core và PostgreSQL. Có tra từ vựng, Hán tự, vẽ Kanji, tra ngữ pháp, dịch câu Nhật ↔ Việt, phân tích ảnh và bộ thẻ với lịch ôn SM-2.

Mở thư mục Kotoba trong VS Code, chạy:

```powershell
npm run dev:all
```

Mở http://localhost:5174. Máy mới cần `npm ci`, .NET/PostgreSQL và cấu hình theo [hướng dẫn backend](backend/README.md).

Docker đóng gói frontend, API và các mô hình tự huấn luyện trong một dịch vụ HTTPS. [Cấu hình triển khai và khởi tạo dữ liệu](docs/trien-khai.md).

## Cấu trúc dự án

- `src/app` chứa khung giao diện và điều hướng. `src/features` chứa các tính năng React, gồm `src/features/language` cho phân tích ảnh, dịch câu và ngữ pháp. `src/shared` và `src/styles` chứa phần dùng chung.
- `backend/src` chứa API, nghiệp vụ, kết nối PostgreSQL và công cụ nhập dữ liệu. `backend/tests` chứa kiểm thử .NET và server dùng khi kiểm thử trình duyệt.
- `backend/data` chứa công cụ tạo bộ dữ liệu, bản dịch đã rà, truy vấn kiểm kê và kiểm thử dữ liệu. Corpus đầy đủ và cơ sở dữ liệu nằm riêng ngoài mã nguồn.
- `scripts` chứa lệnh khởi động, tạo mẫu nét và các bài kiểm tra giao diện/nhận dạng. `public` chứa dữ liệu mẫu nét và giấy phép KanjiVG.
- `docs` chứa báo cáo, kế hoạch dùng thử và bằng chứng theo mốc. Xem [mục lục tài liệu](docs/README.md).

Mục từ, nghĩa và ví dụ chỉ dùng JMdict đầy đủ có ví dụ. KANJIDIC2 dùng cho thông tin chữ, KanjiVG dùng cho nhận dạng nét vẽ. Đã bỏ dữ liệu Yomitan, tài khoản mẫu và các màn học/ảnh bằng dữ liệu giả khỏi bản chạy.

Kotoba đã dịch thử nghĩa Anh của 3.000 mục từ JMdict bằng OPUS-MT chạy cục bộ. Các nghĩa đã rà soát có thể tra bằng tiếng Việt. Những nghĩa còn lại tiếp tục hiển thị bản tiếng Anh gốc. Xem [hồ sơ lô dịch thử](docs/viet-hoa-pilot.md).

Bộ thẻ hỗ trợ hai mặt, chuyển bộ và CSV. Ôn tập lưu lịch của từng thẻ, tổng lượt theo ngày và chống gửi đánh giá trùng.

Trong **Tra từ điển**, chọn **Ngữ pháp** hoặc **Dịch câu**. Mở **Phân tích ảnh** để chụp hoặc tải ảnh chữ in tiếng Nhật, nhận chữ, sửa văn bản rồi tra bản dịch, từ vựng và ngữ pháp. OCR và dịch dùng mô hình tự huấn luyện chạy trong trình duyệt. [Nguồn dữ liệu, số liệu kiểm thử và hướng dẫn huấn luyện lại](docs/mo-hinh-cuc-bo.md).

Xem [giải thích và nghiệm thu tuần 8–10](docs/tuan-08-10/README.md). Đã kiểm thử tự động và luồng trình duyệt; còn cần dùng thử với 3 người trước khi chốt toàn bộ tiêu chí nghiệm thu.

Xem [nghiệm thu theo kế hoạch đến tuần 7](docs/tuan-07/README.md) và [danh mục nguồn dữ liệu](backend/data/source-manifest.json).
