# Backend Kotoba

ASP.NET Core/.NET 10, PostgreSQL và React. Mục từ dùng JMdict, thông tin chữ dùng KANJIDIC2 và mẫu nét dùng KanjiVG. Xem [nghiệm thu đến tuần 7](../docs/tuan-07/README.md) và [danh mục nguồn dữ liệu](data/source-manifest.json).

## Chạy dự án trên máy hiện tại

Mở terminal ở thư mục Kotoba chứa package.json:

```powershell
npm run dev:all
```

Mở http://localhost:5174. Lệnh dùng lại Google Client ID và connection string đã lưu trong .NET User Secrets, khởi động PostgreSQL cục bộ khi cần. Ctrl+C dừng các tiến trình frontend/backend do lệnh mở. PostgreSQL vẫn tiếp tục chạy.

## Cài mới

Cần Node.js, .NET 10 và PostgreSQL. Có thể dùng compose.yaml và backend/.env dựa trên .env.example, điền mật khẩu riêng. Chạy npm ci ở thư mục gốc để cài frontend. Các lệnh dưới giả định terminal đang ở thư mục gốc Kotoba.

```powershell
docker compose --env-file backend/.env -f backend/compose.yaml up -d --wait
$pgPassword = (Get-Content backend/.env | Where-Object { $_ -like 'POSTGRES_PASSWORD=*' }) -replace '^POSTGRES_PASSWORD=', ''
$env:ConnectionStrings__Kotoba = "Host=127.0.0.1;Port=55432;Database=kotoba;Username=kotoba;Password=$pgPassword"
dotnet run --project backend/src/Kotoba.Import -- migrate
```

Tải nguồn theo URL trong source-manifest.json, giải nén và kiểm tra SHA256 trước khi build. Bản JMdict đầy đủ đang dùng có 219.127 mục và có ví dụ. Không dùng file common-only cũ để thay bản đầy đủ.

```powershell
node --max-old-space-size=6144 backend/data/corpus/dictionary-pipeline.mjs build D:/Kotoba-local/sources/jmdict-examples-20261116/jmdict-examples-eng-3.6.2.json D:/Kotoba-local/corpus-jmdict-only
node backend/data/corpus/build-kanji-corpus.mjs D:/Kotoba-local/sources/kanjidic2-en-3.6.2.json D:/Kotoba-local/kanji-source.json
dotnet run --project backend/src/Kotoba.Import -- import D:/Kotoba-local/kanji-source.json
node backend/data/corpus/import-directory.mjs D:/Kotoba-local/corpus-jmdict-only
```

Các đường dẫn D:/Kotoba-local là vị trí dữ liệu trên máy hiện tại; khi cài máy khác, dùng thư mục do bạn chọn. Importer đọc ConnectionStrings__Kotoba của terminal. Khi dùng SDK portable, đặt DOTNET_EXE thành đường dẫn dotnet.exe.

Mục từ nhập trước, quan hệ nhập sau. Mỗi lô có transaction và checksum. Sau lỗi, chạy lại import-directory để tiếp tục; không xóa import_runs hoặc registry.json. Manifest kiểm tra checksum từng file trước khi nhập. Không build/dịch/import đồng thời vào cùng một thư mục trạng thái.

Lệnh import một tệp hỗ trợ --dry-run để kiểm tra và hoàn tác lô đó. Khi kiểm tra toàn bộ trên database mới, dùng database staging riêng; dry-run từng lô không giữ đích cho các lô quan hệ tiếp theo. Việc nhập bị dừng không làm database chứa nửa một lô.

## Nguồn và Việt hóa

Dữ liệu từ/nghĩa/ví dụ chỉ lấy từ JMdict examples bản 3.6.2 ngày 16/11/2026. Giữ ent_seq, từng sense, cách viết/cách đọc, giới hạn áp dụng, nhãn ngữ cảnh và provenance ví dụ. KANJIDIC2 ngày 09/11/2026 chứa On/Kun/Hán–Việt và số nét. KanjiVG r20250816 cung cấp 2.136 mẫu nét. Các bản nguồn không đóng gói vào git; manifest và mã chuyển đổi được lưu trong repo.

Lô dịch thử dùng OPUS-MT chạy cục bộ cho 3.000 mục JMdict. Tra cứu hiển thị nghĩa Việt đã rà hoặc nghĩa Anh gốc. Chiều Việt → Nhật tìm theo các nghĩa đã công bố trong PostgreSQL. Xem [hồ sơ lô dịch thử](../docs/viet-hoa-pilot.md) để biết cách rà và nhập bổ sung.

JMdict xref được ghi là từ liên quan; ant là trái nghĩa khi đích được phân giải chắc chắn. Không suy ra đồng nghĩa. Ví dụ Nhật–Anh đi kèm JMdict có nguồn Tatoeba; không tự tạo câu và không tự gắn bản dịch Việt.

Ghi công và giấy phép: https://www.edrdg.org/edrdg/licence.html, https://www.edrdg.org/wiki/index.php/Tanaka_Corpus, https://tatoeba.org/en/terms_of_use. Mẫu nét có thông tin tại public/kanji-strokes.LICENSE.md.

## Database và API

| Thành phần | Trách nhiệm |
| --- | --- |
| Kotoba.Api | HTTP, xác thực, CSRF, lỗi chuẩn |
| Kotoba.Core | Hợp đồng dữ liệu, chuẩn hóa và preview |
| Kotoba.Infrastructure | SQL tra cứu, migration, import và tài khoản |
| Kotoba.Import | CLI migrate/import |
| Kotoba.Tests | Database tạm và tập nhỏ trích từ nguồn thật |

Schema dictionary gồm sources, import_runs, entries, entry_forms, form_readings, entry_senses, sense_forms, sense_glosses, sense_examples, kanji, form_kanji, sense_relations. Schema auth gồm users, external_logins và lookup_history. published_senses chỉ công bố mục JMdict hoạt động. Bản nguồn gốc của nghĩa được lưu trong entry_senses.source_payload.

| Phương thức | Đường dẫn dưới /api/v1 | Tác dụng |
| --- | --- | --- |
| GET | /health | Kiểm tra database |
| GET | /auth/csrf | Token CSRF |
| POST | /auth/google | Xác minh Google ID token, cấp cookie |
| GET | /me | Hồ sơ đăng nhập |
| POST | /auth/logout | Đăng xuất, cần CSRF |
| GET | /entries?q=日本&direction=ja-vi&page=1&pageSize=10 | Tra từ tiếng Nhật hoặc dùng `vi-ja` để tìm theo nghĩa Việt đã công bố |
| GET | /entries/{id} | Chi tiết từng nghĩa/cách đọc/ví dụ/quan hệ/Kanji |
| GET | /entries/{id}/senses/{senseId}/card-preview | Hai mặt thẻ; nhận writtenFormId, readingFormId, exampleId |
| GET | /kanji/{character} | Chi tiết chữ và một số từ chứa chữ |
| GET | /history | 30 mục gần nhất của tài khoản |
| POST | /history/{entryId} | Ghi lần mở, cần CSRF |
| DELETE | /history?entryId={id} | Xóa một mục, cần CSRF |
| DELETE | /history | Xóa lịch sử tài khoản, cần CSRF |

Preview chưa lưu thẻ; bộ thẻ thật là tuần 8. Khách dùng lịch sử trình duyệt riêng, người đăng nhập dùng database. Đường dẫn trực tiếp cũng ghi lịch sử sau khi tải được chi tiết. Client không được quyết định user_id của lịch sử.

## Bộ thẻ và lịch ôn (tuần 8–10)

Đã thêm migration `20261123000300_Learning`, schema `study` và API `/api/v1/learning`. Xem [báo cáo giải thích](../docs/tuan-08-10/README.md) cho bảng dữ liệu, luồng, công thức lịch ôn, API, giới hạn và bằng chứng kiểm thử. Chạy migration như hướng dẫn phía trên trước khi chạy phiên bản mới trên database cũ. Health check kiểm tra cả schema học tập.


Kiểm thử học tập gồm `LearningUnitTests.cs`, `LearningApiTests.cs` và `scripts/qa/browser/check-learning.cjs`. Bài trình duyệt dùng server kiểm thử riêng `backend/tests/Kotoba.BrowserHost`, PostgreSQL tạm và cổng HTTPS 5190. Khởi động host bằng `dotnet run --project backend/tests/Kotoba.BrowserHost -- <đường dẫn tuyệt đối tới backend/src/Kotoba.Api>`, chạy Vite cổng 5176 với `KOTOBA_API_URL=https://localhost:5190`, rồi chạy `node scripts/qa/browser/check-learning.cjs`. Cần `KOTOBA_TEST_CONNECTION` có tên cơ sở dữ liệu bắt đầu bằng `kotoba_test`, quyền CREATEDB, chứng chỉ HTTPS phát triển và Playwright. Ghi video cần thêm ffmpeg của Playwright.

## Cấu hình Google login

Tạo OAuth Client loại Web trong Google Cloud, khai báo Authorized JavaScript origins đúng http://localhost:5174. Đặt Client ID công khai vào VITE_GOOGLE_CLIENT_ID trong .env.local cạnh package.json, và Google:ClientId trong .NET User Secrets của Kotoba.Api. ConnectionStrings:Kotoba cũng lưu ở User Secrets để không cần gán lại mỗi lần mở terminal. Không cần Client Secret cho luồng Google Identity Services đang dùng.

```powershell
dotnet user-secrets set "Google:ClientId" "YOUR_CLIENT_ID" --project backend/src/Kotoba.Api
dotnet user-secrets set "ConnectionStrings:Kotoba" "$env:ConnectionStrings__Kotoba" --project backend/src/Kotoba.Api
```

Dùng dotnet dev-certs https khi máy mới cần chứng chỉ phát triển. API chạy https://localhost:7043, Vite proxy /api về API này. Khi triển khai cần HTTPS cùng origin và chứng chỉ hợp lệ.

## Kiểm thử

```powershell
npm run format:check
npm run build
node --test backend/data/tests/*.test.mjs
node scripts/qa/check-kanji-image.mjs D:/Kotoba-local/qa-source-only/kanji-image.json
node scripts/qa/browser/check-kanji-image.cjs
npm run test:ui
dotnet test backend/Kotoba.sln
```

Đặt KOTOBA_TEST_CONNECTION tới database có tên bắt đầu kotoba_test và tài khoản có CREATEDB. Test tự tạo/xóa các database tạm riêng; dữ liệu từ điển trong Fixtures là trích từ JMdict và KANJIDIC2 thật. Xác minh Google được thay bằng validator dành riêng cho test, không dùng trong bản chạy.

Kiểm thử trình duyệt cần Playwright và Chromium hoặc Edge. Có thể đặt `KOTOBA_PLAYWRIGHT`, `KOTOBA_BROWSER`, `KOTOBA_TEST_URL` và `KOTOBA_QA_DIR` theo máy. Đặt `KOTOBA_QA_EXPECT_VI=1` để yêu cầu ca tra `Ăn` trả về nghĩa tiếng Việt đã công bố trên cơ sở dữ liệu đang chạy. `npm run format:check` dùng Prettier.

Bài 30 mẫu nhận dạng dùng hình biến đổi từ KanjiVG, đo top-5/thời gian để kiểm tra hồi quy. Không phải đánh giá độ chính xác chữ viết tay độc lập. Chuột và cảm ứng được kiểm tra qua trình duyệt; vẫn cần dùng thử trên thiết bị thật với người dùng.

## Chuyển từ bộ cũ và sao lưu

Máy hiện tại giữ bản sao trước lần chuyển sang JMdict tại `D:/Kotoba-local/backups/source-only-20261123/database-before.dump`. Quy trình cài mới ở trên chỉ cần migration và nhập bộ dữ liệu đã chọn.

Khi cần phục hồi, pg_restore vào database mới, kiểm tra rồi đổi connection string và mã nguồn tương ứng. Không ghi đè database đang dùng.

## Bảng vẽ nhận dạng từ ảnh và gợi ý từ

Bản mới dùng Canvas 800×800 làm ảnh đầu vào; đường kẻ hướng dẫn là nền CSS nên không đi vào ảnh nhận dạng. Tọa độ nét chỉ phục vụ vẽ lại, undo/redo. Bộ nhận dạng nhận RGBA của toàn bộ chữ, không nhận số nét hoặc thứ tự nét.

Worker cắt vùng có mực, chuẩn hóa kích thước, lập bản đồ khoảng cách rồi so khớp hai chiều với ảnh mẫu 2.136 chữ KanjiVG. Dừng bút 400 ms sẽ chạy nhận dạng; tối đa 8 ứng viên. Chọn một chữ để xem tối đa 6 từ JMdict có nghĩa Anh gốc; bấm từ mở chi tiết, bấm Tra chữ mở danh sách kết quả. Từ gợi ý được nhóm theo dạng viết để tránh lặp nhiều cách đọc.

Đây là so khớp ảnh với mẫu, chưa phải mô hình được huấn luyện trên tập chữ viết tay độc lập. Các chữ tương tự hoặc nét quá khác mẫu vẫn có thể nhận sai. Không cần khóa API, không gửi ảnh nét viết tới dịch vụ ngoài và không phát sinh phí OCR. Chạy trong Web Worker để tính toán không chặn luồng vẽ.

Kiểm thử gồm 30 ảnh tổng hợp (top-5 đạt 30/30 trong lần hồi quy), đảo thứ tự và hướng nét, hai hình vẽ hình học độc lập, gợi ý từ JMdict, hoàn tác, xóa bảng, mở từ, bố cục điện thoại và thử lại khi tải mẫu lỗi. Các điểm số ở đây đo hồi quy với ảnh tổng hợp.
