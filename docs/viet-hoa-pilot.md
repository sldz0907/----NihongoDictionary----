# Lô dịch thử Anh → Việt cho Kotoba

Ngày 23/11/2026, chọn 3.000 mục từ có đánh dấu thông dụng trong bản JMdict đang sử dụng. Thứ tự ưu tiên dựa trên mức `nf` và nhãn ưu tiên của JMdict. Số ví dụ và mã mục từ dùng để phân thứ tự khi đồng hạng. Các mục có 5.459 nghĩa đang hoạt động. Một mục có thể có nhiều nghĩa.

OPUS-MT chạy cục bộ qua CTranslate2 4.7.1 trên CPU INT8. Mỗi yêu cầu dịch chứa các diễn giải tiếng Anh thuộc cùng một nghĩa. Có 5.375 chuỗi đầu vào khác nhau. Pipeline lưu theo lô để tiếp tục từ cache. Tổng thời gian xử lý mô hình khoảng 3 phút trên máy phát triển, chưa tính thời gian tải và chuẩn bị. Kết quả áp dụng cho tốc độ chạy này, cần đo lại khi đổi máy hoặc mô hình.

- Mô hình [Helsinki-NLP/opus-mt-en-vi](https://huggingface.co/Helsinki-NLP/opus-mt-en-vi), revision `989c9fb9ec63987901022baf0182dcec3e149be6`. Đầu vào có mã đích `>>vie<<`.
- Nguồn mục từ JMdict examples JSON 3.6.2, ngày 16/11/2026, SHA-256 `205e1dd8e40207a223b0a5c8d2cbdf757993072948029294f9eddf7e14efc59f`. XML lấy nhãn ưu tiên có SHA-256 `b17179637038f280af493a0d3c640769ff83f99b2c88087fd83c832d2948b212`. Mã mục và mã nghĩa xuất phát từ dữ liệu JSON.
- Nghĩa Việt là bản chuyển ngữ dựa trên JMdict của EDRDG. Xem [giấy phép dữ liệu JMdict](https://www.edrdg.org/edrdg/licence.html).

## Kết quả và sử dụng

Mô hình tạo đủ 5.459 bản dịch nháp. Cột `can_ra` gợi ý kiểm tra các cụm ngắn, thuật ngữ hoặc đầu ra giống tiếng Anh. Ví dụ `interest` ở một nghĩa của 気 được dịch thành “lãi suất” trong lượt máy. Người rà cần xem mục tiếng Nhật, cách đọc và nghĩa Anh trước khi đánh dấu duyệt.

Đã đối chiếu từng dòng và chỉnh 47 nghĩa thuộc 41 mục để tra thử. Trên bản chạy, thử “trường học” → 学校 hoặc “thư viện” → 図書館. Nghĩa đã rà được xuất bản với mã `reviewed`. Bản tiếng Anh gốc vẫn dùng để đối chiếu. Các câu ví dụ giữ nguyên theo nguồn.

Tệp làm việc trên ổ D:

- `D:/Kotoba-local/vi-pilot-3000/results/ra-soat-anh-viet.csv` có từ, cách đọc, nghĩa Anh, nghĩa Việt và dấu hiệu cần rà. Có thể mở bằng Excel hoặc công cụ bảng tính hỗ trợ UTF-8.
- `D:/Kotoba-local/vi-pilot-3000/results/nhap-nghia-viet.csv` là kết quả máy theo dạng nhập PostgreSQL. `reviewed-sample.csv` ở thư mục cha chứa mẫu đã đối chiếu.
- `D:/Kotoba-local/vi-pilot-3000/results/manifest.json` ghi phiên bản mô hình và số lượng. `D:/Kotoba-local/backups/vi-pilot-3000/before-vi-pilot.dump` là bản sao trước khi nhập.

## Công bố các nghĩa đã rà tiếp theo

1. Trong CSV rà soát, chỉnh `vi_text`, đổi `status` của các nghĩa đã kiểm tra sang `reviewed` và lưu UTF-8. Giữ nguyên `entry_key`, `sense_key` và `fingerprint` để đối chiếu đúng với JMdict.
2. Cấu hình các biến PostgreSQL `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE` và cách xác thực như môi trường đang dùng. Có thể đặt `KOTOBA_PSQL` nếu `psql` chưa nằm trong PATH.
3. Chạy `node backend/data/translations/pilot-vi-db.mjs <tệp-csv>` để kiểm tra nguồn. Chạy cùng lệnh với `--publish-reviewed` để công bố các dòng đã rà. `--apply` lưu nháp. Nhập lại bỏ qua nghĩa đã có bản dịch được giữ trong database.

Công cụ đối chiếu dấu vân tay trước khi nhập. Nếu dựng lại dữ liệu JMdict bằng importer nguồn, dùng lại CSV của lô để tái nhập các bản dịch còn khớp dấu vân tay. Hệ thống yêu cầu rà lại khi cách viết, cách đọc hoặc định nghĩa nguồn thay đổi.

Trong `backend/data/translations`, `pilot-vi.py` chọn và dịch theo lô, `pilot-vi-export-reviewed.py` gắn mẫu đã rà với mã nghĩa và `pilot-vi-db.mjs` nhập PostgreSQL. Thư mục `reviewed` giữ các tệp nhỏ đã rà để đối chiếu.
