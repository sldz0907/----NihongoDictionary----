# Kotoba — từ điển tiếng Nhật

Kotoba dùng React, ASP.NET Core và PostgreSQL. Có tra từ vựng, Hán tự, vẽ Kanji, tra ngữ pháp, dịch câu Nhật ↔ Việt, phân tích ảnh và bộ thẻ với lịch ôn SM-2.

Mở thư mục Kotoba trong VS Code, chạy:

```powershell
npm run dev:all
```

Mở http://localhost:5174. Máy mới cần `npm ci`, .NET/PostgreSQL và cấu hình theo [hướng dẫn backend](backend/README.md).

Docker đóng gói frontend React và ASP.NET Core 10 API trên Render; dịch câu, phân tích câu và nhận dạng ảnh kết nối tới AI server Python (`backend/ai/`) chạy trên máy cá nhân qua **ngrok Static Domain** cố định. [Cấu hình triển khai và khởi tạo dữ liệu](docs/trien-khai.md).

## Cấu trúc dự án

- `src/app` chứa khung giao diện và điều hướng. `src/features` chứa các tính năng React, gồm `src/features/language` cho phân tích ảnh, dịch câu và ngữ pháp. `src/shared` và `src/styles` chứa phần dùng chung.
- `backend/src` chứa API, nghiệp vụ, kết nối PostgreSQL và công cụ nhập dữ liệu. `backend/tests` chứa kiểm thử .NET và server dùng khi kiểm thử trình duyệt.
- `backend/data` chứa công cụ tạo bộ dữ liệu, bản dịch đã rà, truy vấn kiểm kê và kiểm thử dữ liệu. Corpus đầy đủ và cơ sở dữ liệu nằm riêng ngoài mã nguồn.
- `scripts` chứa lệnh khởi động (`dev.mjs`), tunnel AI (`start-ai-tunnel.ps1`) và các bài kiểm tra giao diện. `public` chứa mô hình CNN nhận dạng chữ Hán viết tay (`public/kanji-model/`).
- `docs` chứa báo cáo, kế hoạch dùng thử và bằng chứng theo mốc. Xem [mục lục tài liệu](docs/README.md).

Mục từ, nghĩa và ví dụ chỉ dùng JMdict đầy đủ có ví dụ. KANJIDIC2 dùng cho thông tin chữ; nhận dạng Kanji vẽ tay dùng mô hình CNN ONNX (`public/kanji-model/`). Đã bỏ dữ liệu Yomitan, tài khoản mẫu, mô hình OCR/dịch cũ chạy trên trình duyệt và các màn học/ảnh bằng dữ liệu giả khỏi bản chạy.

Kotoba đã dịch thử nghĩa Anh của 3.000 mục từ JMdict bằng OPUS-MT chạy cục bộ. Các nghĩa đã rà soát có thể tra bằng tiếng Việt. Những nghĩa còn lại tiếp tục hiển thị bản tiếng Anh gốc. Xem [hồ sơ lô dịch thử](docs/viet-hoa-pilot.md).

Bộ thẻ hỗ trợ hai mặt, chuyển bộ và CSV. Ôn tập lưu lịch của từng thẻ, tổng lượt theo ngày và chống gửi đánh giá trùng.

Trong **Tra từ điển**, chọn **Ngữ pháp** hoặc **Dịch câu**. Mở **Phân tích ảnh** để chụp hoặc tải ảnh chữ in tiếng Nhật, nhận chữ (RapidOCR), sửa văn bản rồi tra bản dịch (`FuguMT + VinAI Translate`), tách từ (`SudachiPy`) và ngữ pháp tương tác trực tiếp qua AI backend (`backend/ai/`).

Xem [giải thích và nghiệm thu tuần 8–10](docs/tuan-08-10/README.md). Đã kiểm thử tự động và luồng trình duyệt; còn cần dùng thử với 3 người trước khi chốt toàn bộ tiêu chí nghiệm thu.

Xem [nghiệm thu theo kế hoạch đến tuần 7](docs/tuan-07/README.md) và [danh mục nguồn dữ liệu](backend/data/source-manifest.json).
