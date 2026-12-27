# Kotoba — nghiệm thu đến bảng vẽ Kanji

Căn cứ bảng `Cong viec` và `Ke hoach tuan` trong Google Sheet do người dùng cung cấp ngày 23/11/2026. Phạm vi phát triển dừng ở W07-5. Các yêu cầu về nghĩa tiếng Việt được hoãn theo chỉ dẫn mới; không gọi Google hay AI để dịch trong đợt này.

## Thay đổi dữ liệu

- Mục từ, cách viết, cách đọc, từng nghĩa, xref, ant và ví dụ chỉ lấy từ JMdict.
- Chọn bản đầy đủ có ví dụ `3.6.2+20261116213322`, ngày dữ liệu 16/11/2026, `commonOnly=false`.
- KANJIDIC2 dùng cho âm On/Kun/Hán–Việt, số nét và nghĩa Anh của chữ. KanjiVG dùng cho mẫu nét. Hai phần này được người dùng đồng ý giữ riêng vì JMdict không có chúng.
- Loại kho Yomitan, 6 mục prototype, các nghĩa Việt và ví dụ tự soạn khỏi database hoạt động. Giữ tài khoản và ID mục JMdict cũ khi có thể. File nguồn cũ và mã mẫu được giữ trong bản sao lưu ở ngoài repo.
- Xóa chế độ prototype, tài khoản mẫu, dữ liệu bộ thẻ/ôn/ảnh giả và các file nhập Yomitan khỏi bản chạy. Các chức năng sau tuần 7 sẽ được phát triển với dữ liệu thật ở giai đoạn sau.

## Kiểm kê sau nhập hoàn chỉnh

Đã kiểm tra trực tiếp PostgreSQL sau khi nhập đủ 878/878 lô của manifest (thiếu 0 lô):

| Nội dung | Số lượng |
| --- | ---: |
| Mục từ JMdict | 219.127 |
| Nghĩa đang hoạt động | 254.115 |
| Nghĩa cũ giữ inactive để bảo toàn ID | 32 |
| Diễn giải tiếng Anh | 444.534 |
| Diễn giải tiếng Việt | 0 |
| Ví dụ Nhật–Anh | 32.441 |
| Quan hệ xref đã phân giải | 33.678 |
| Quan hệ ant đã phân giải | 1.017 |
| Quan hệ đồng nghĩa/gần nghĩa tự soạn | 0 |
| Chữ KANJIDIC2 | 10.384 |
| Chữ có âm Hán–Việt | 9.761 |
| Mẫu KanjiVG dùng cho nhận dạng | 2.136 |

Có 61 cảnh báo nguồn trong manifest: một sense có giới hạn áp dụng mâu thuẫn được giữ inactive; 60 dạng viết chưa có cách đọc tương ứng được giữ để tra soát. 3.527 tham chiếu chưa phân giải chắc chắn không được tạo liên kết giả.

Đã chạy thành công 8 ca backend trên database tạm, 2 bộ test Node, format:check, build và bài kiểm tra browser. 30/30 hình tổng hợp có đúng chữ trong top-5, trung bình khoảng 3,29 ms trên lần chạy đã ghi; kết quả này chỉ là hồi quy thuật toán với mẫu biến đổi, không đại diện độ chính xác người dùng thật. Ảnh/log trong D:/Kotoba-local/qa-source-only.

## Đối chiếu kế hoạch

| ID | Đầu việc | Kết quả / giới hạn |
| --- | --- | --- |
| W01-1…W01-4 | Thiết kế, kiến trúc, mô hình, API | Tài liệu thiết kế đã có ở bộ docs dự án; hợp đồng API và nguồn hiện hành được cập nhật trong README, source-manifest.json. |
| W01-5 | Duyệt thiết kế với GVHD | Người dùng thực hiện với giảng viên. Không tự ghi đã hoàn thành. |
| W02-1…W03-5 | UI/UX, màn hình và kiểm thử | Giữ giao diện React/CSS, điều hướng và responsive cho phạm vi thật. Các màn học/ảnh bằng mock trước đây được đưa ra khỏi bản chạy theo yêu cầu mới. Dùng thử với 2–3 người thật vẫn cần thực hiện. |
| W04-1…W04-3 | Database, backend, tài khoản | PostgreSQL, migration, API ASP.NET, Google login/logout, cookie, CSRF và lịch sử theo tài khoản. Có kiểm thử cách ly giữa hai tài khoản. |
| W04-4 | Importer và seed | Dùng dữ liệu nguồn thật thay seed mẫu. Nhập theo lô, checksum và transaction, có thể chạy tiếp sau lỗi. Chỉ tiêu 50 mục Việt hoãn vì chưa Việt hóa. |
| W04-5 | Tái lập database | Kiểm thử tạo database tạm từ migration và nhập dữ liệu trích từ nguồn thật; có bản sao trước chuyển nguồn. |
| W05-1…W05-2 | Hiragana và Kanji | Tra theo cách đọc/dạng viết, chuẩn hóa Katakana/Unicode, chính xác trước, tiếp theo tiền tố và chứa chuỗi; có phân trang. |
| W05-3 | Nghĩa Việt → Nhật | Giữ API và ô tra; giao diện thông báo chưa có dữ liệu Việt. Hoãn nghiệm thu chất lượng đến bước dịch. |
| W05-4…W05-5 | Kết nối UI và kiểm thử | Dữ liệu PostgreSQL thật, debounce, hủy truy vấn cũ, tải/rỗng/lỗi/thử lại; nghĩa Anh gốc được hiển thị rõ. |
| W06-1 | Nghĩa theo sense | Hiển thị từng nghĩa, POS, giới hạn dạng viết/cách đọc, ví dụ cùng sense. |
| W06-2 | Chữ Hán trong từ | Mỗi chữ mở trang riêng. Âm Hán–Việt theo từng chữ, On/Kun/số nét có nguồn, trường thiếu không tự điền. |
| W06-3 | Đồng nghĩa và ví dụ | Ví dụ Nhật–Anh lấy từ bản JMdict examples. xref ghi từ liên quan, ant ghi trái nghĩa; không tự suy ra đồng nghĩa. Chỉ tiêu 20 nhóm đồng nghĩa và ví dụ Việt không được tuyên bố đã đạt. |
| W06-4 | Preview thẻ | Hai mặt lấy đúng nghĩa/dạng viết/ví dụ đã chọn. Chưa lưu bộ thẻ — thuộc tuần 8. Chỉ tiêu 300 mục Việt đã rà hoãn. |
| W06-5 | Kiểm thử chi tiết | Đa nghĩa, kana-only, nguồn thiếu dữ liệu, preview chọn sai ví dụ bị từ chối, lịch sử sau reload, nguồn và bản dịch. |
| W07-1 | Chọn bộ nhận dạng | Nhận dạng ảnh Canvas bằng bản đồ khoảng cách với 2.136 ảnh mẫu KanjiVG; xử lý trong Worker. Không dùng số/thứ tự nét làm điều kiện lọc. Không gọi API có phí hay tự train. |
| W07-2 | Canvas | Chuột/cảm ứng, pointer capture, chặn cuộn ở vùng vẽ, tọa độ chuẩn hóa, xóa nét cuối/xóa bảng. Theo dõi pointer để tránh trộn nét khi có nhiều ngón. |
| W07-3 | Ứng viên | Tự cập nhật sau 400 ms dừng bút, tối đa 8 chữ từ ảnh bảng vẽ; tải mẫu có timeout, báo lỗi/không phù hợp và thử lại. |
| W07-4 | Nối từ điển | Chọn chữ để hiện tối đa 6 từ JMdict; bấm từ mở chi tiết hoặc Tra chữ để xem kết quả. |
| W07-5 | Đánh giá | Có log 30 hình biến đổi từ mẫu và bài kiểm thử chuột/cảm ứng giả lập. Đây là kiểm thử hồi quy, chưa phải đánh giá độ chính xác trên chữ viết tay độc lập của người thật. |

## Kiểm thử có thể chạy lại

```powershell
npm run format:check
npm run build
node --test backend/data/tests/*.test.mjs
node scripts/qa/check-kanji-image.mjs D:/Kotoba-local/qa-source-only/kanji-image.json
node scripts/qa/browser/check-kanji-image.cjs
npm run test:ui
dotnet test backend/Kotoba.sln
```

Playwright/Chromium hoặc Edge cần được cài cho kiểm thử browser. Có thể đặt `KOTOBA_PLAYWRIGHT`, `KOTOBA_BROWSER`, `KOTOBA_TEST_URL`, `KOTOBA_QA_DIR`. Máy cục bộ đang lưu ảnh/log ở `D:/Kotoba-local/qa-source-only`. Khi ổ C thiếu chỗ, đặt `TEMP` và `TMP` của terminal kiểm thử sang `D:/Kotoba-local/test-temp`.

Backend test nhận `KOTOBA_TEST_CONNECTION` trỏ tới database có tên bắt đầu `kotoba_test` và tài khoản có CREATEDB. Mỗi bộ test tạo database tạm có tên ngẫu nhiên, chạy migration/nhập dữ liệu thật đã trích, rồi xóa đúng database tạm đó. Trình xác minh Google được thay thế chỉ trong test; ứng dụng thật vẫn xác minh Google ID token.

## Điều kiện phải nói rõ khi demo

- Nghĩa hiện là tiếng Anh. Chưa hoàn thành từ điển Việt–Nhật về mặt nội dung.
- Các ví dụ có tiếng Nhật và tiếng Anh; không thêm bản dịch Việt giả.
- Không khẳng định xref là đồng nghĩa. Các quan hệ chưa phân giải được được giữ trong metadata và báo cáo số lượng.
- Nhận dạng mới so khớp ảnh và không phụ thuộc số/thứ tự nét; vẫn chỉ hỗ trợ 2.136 mẫu và có thể sai khi hình viết khác mẫu. 30/30 trên mẫu tổng hợp không có nghĩa là chính xác 100% với chữ viết tay của người dùng.
- Chưa triển khai lưu thẻ/SRS/nhắc học/OCR/NLP thật; những phần đó nằm sau tuần 7.
- Giao tiếp với GVHD và nghiên cứu người dùng thật không thể được thay bằng test tự động.

## Khôi phục

Trước khi chuyển nguồn, database được sao lưu tại `D:/Kotoba-local/backups/source-only-20261123/database-before.dump`. Mã UI, dữ liệu và kiểm thử cũ được sao lưu trong cùng thư mục. Khi cần khôi phục, dùng `pg_restore` vào database mới, kiểm tra rồi đổi connection string cùng phiên bản mã tương ứng.
