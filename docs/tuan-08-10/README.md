# Kotoba — bộ thẻ, lịch ôn và nhắc học (tuần 8–10)

Mốc nghiệm thu 23/11/2026. Backend ASP.NET Core, frontend React/CSS, lưu PostgreSQL. Nội dung từ điển lấy từ JMdict, thông tin chữ và nét từ KANJIDIC2 và KanjiVG. Phần Việt hóa thử được ghi ở [hồ sơ riêng](../viet-hoa-pilot.md).

## 1. Người dùng làm được gì?

1. Đăng nhập Google, tạo/sửa/xóa bộ thẻ riêng.
2. Trong chi tiết từ, mở xem trước ở nghĩa cần học → sửa hai mặt → chọn/tạo bộ → lưu.
3. Tự tạo thẻ từ vựng hoặc ngữ pháp, sửa nội dung, chuyển bộ, xóa, lật thẻ bằng chuột/cảm ứng/bàn phím.
4. Xuất/nhập CSV UTF-8. CSV lỗi được báo và không nhập một phần; thẻ trùng được bỏ qua khi nhập.
5. Xem thẻ đến hạn, lật rồi chấm điểm 0–5. Xem số lượt ôn, lần đến hạn tiếp và lịch sử gần nhất.
6. Xem số ngày học liên tiếp trong tài khoản; số liệu tính từ lịch sử đánh giá.
7. Cài giờ nhắc/múi giờ/bật tắt. Có nhắc trong trang và đăng ký Web Push cho từng thiết bị.

Không dùng localStorage làm database học tập. Chỉ trạng thái tạm như đóng thông báo dùng sessionStorage. Mỗi API lấy chủ sở hữu từ cookie đăng nhập, không nhận userId do frontend cung cấp.

## 2. Luồng chính

```mermaid
flowchart LR
  A[Tra từ JMdict] --> B[Chọn nghĩa]
  B --> C[Xem và sửa hai mặt]
  C --> D[Chọn bộ thẻ]
  D --> E[Lưu thẻ và bản ghi nguồn]
  E --> F[Thẻ mới đến hạn ngay]
  F --> G[Lật thẻ và chấm 0–5]
  G --> H[Lưu lịch sử và lịch ôn mới]
  H --> I[Đến giờ nhắc: kiểm tra thẻ đến hạn]
  I --> J[Nhắc trong trang / Web Push]
```

```mermaid
sequenceDiagram
  actor U as Người học
  participant R as React
  participant A as ASP.NET API
  participant P as PostgreSQL
  U->>R: Lật thẻ, chọn điểm
  R->>A: POST review (điểm, phiên bản, requestId, CSRF)
  A->>P: Transaction + khóa theo tài khoản
  A->>P: Tìm requestId đã xử lý
  alt Gửi lại cùng thao tác
    P-->>A: Kết quả đã lưu
  else Thao tác mới
    A->>P: Kiểm tra chủ sở hữu, phiên bản, đến hạn
    A->>A: Tính lịch SM-2 điều chỉnh
    A->>P: Cập nhật lịch + phiên bản + lịch sử cùng transaction
  end
  A-->>R: Lịch mới
  R-->>U: Hiện thẻ tiếp theo
```

## 3. Các bảng mới

Migration: `backend/src/Kotoba.Infrastructure/Persistence/Migrations/Learning.cs`.

| Bảng trong schema study | Lưu gì |
| --- | --- |
| decks | Tên/mô tả/chủ sở hữu bộ thẻ |
| cards | Hai mặt, cách đọc, ví dụ, ID nghĩa gốc, bản ghi nguồn JSON, phiên bản |
| card_schedules | Lần lặp thành công, khoảng cách ngày, hệ số dễ, hạn ôn, cờ ôn lại |
| review_logs | Điểm, thời gian, ngày địa phương/múi giờ, lịch trước/sau, requestId |
| reminder_settings | Bật/tắt, phút trong ngày, múi giờ, lần kiểm tra kế tiếp |
| push_subscriptions | Đăng ký Web Push của thiết bị và tài khoản |
| push_keys | Khóa VAPID dùng chung; khóa riêng được mã hóa bằng ASP.NET Data Protection |
| reminder_runs | Một lần nhắc/tài khoản/ngày, số thẻ, trạng thái, số lần thử |
| push_deliveries | Thiết bị nào đã gửi thành công cho lần nhắc nào |

```mermaid
erDiagram
  NGUOI_DUNG ||--o{ BO_THE : so_huu
  BO_THE ||--o{ THE : chua
  NGHIA_JMDICT o|--o{ THE : tham_chieu
  THE ||--|| LICH_ON : co
  NGUOI_DUNG ||--o{ LICH_SU_ON : ghi_lai
  THE o|--o{ LICH_SU_ON : duoc_danh_gia
  NGUOI_DUNG ||--o| CAI_DAT_NHAC : cai_dat
  NGUOI_DUNG ||--o{ THIET_BI_PUSH : dang_ky
  NGUOI_DUNG ||--o{ LAN_NHAC : nhan
  LAN_NHAC ||--o{ LAN_GUI_THIET_BI : gom
  THIET_BI_PUSH ||--o{ LAN_GUI_THIET_BI : nhan
```

Khóa ngoại ghép `(user_id, deck_id)` và `(user_id, card_id)` ngăn thẻ/lịch bị gắn vào tài khoản khác. Tên bộ không trùng trong cùng tài khoản. Một nghĩa từ điển chỉ có một thẻ trong mỗi bộ; thẻ tự tạo xét trùng theo mặt trước/cách đọc/mặt sau. Xóa bộ xóa thẻ/lịch; lịch sử đánh giá giữ lại, cardId chuyển null. Xóa nguồn từ điển không xóa nội dung hai mặt đã lưu.

Giới hạn hiện tại: 100 bộ/tài khoản, 5.000 thẻ/bộ, 50 thẻ/lượt tải danh sách hoặc hàng đợi, tối đa 10 thiết bị push. Phân trang danh sách; hàng đợi tải tiếp sau khi xử lý hết lượt hiện tại.

## 4. Lịch ôn được tính thế nào?

Đây là **SM-2 có điều chỉnh**, không phải toàn bộ thuật toán của Anki hiện nay.

- Thẻ mới: repetitions=0, intervalDays=0, ease=2,5; đến hạn ngay.
- Điểm 0–2: chưa nhớ; repetitions về 0, khoảng ngày nền là 1, cờ learning bật; ôn lại sau đúng 10 phút.
- Điểm 3–5: nhớ được; lần thành công đầu cách 1 ngày, lần hai 6 ngày, sau đó `ceil(khoảng ngày cũ × ease cũ)`.
- Ease mới: `max(1,3; ease cũ + 0,1 − (5 − điểm) × (0,08 + (5 − điểm) × 0,02))`.
- Lịch theo ngày đến hạn lúc 04:00 theo múi giờ cài đặt; lưu thời điểm tuyệt đối trong timestamptz. Nếu chưa cài, dùng Asia/Ho_Chi_Minh.
- Điểm 3 không lặp lại ngay trong ngày như một số cách triển khai SM-2 khác. Khoảng ngày được chặn tối đa 36.500 để tránh tràn dữ liệu.
- Đổi múi giờ áp dụng cho lượt chấm tiếp và lịch nhắc mới; không tự viết lại hạn thẻ cũ.
- Streak đếm các ngày liên tục có ít nhất một lượt đánh giá, bắt đầu từ hôm nay hoặc hôm qua. Điểm quên cũng là một lượt học. Hiển thị tối đa 3.660 ngày gần nhất.

Ví dụ ở Việt Nam: chấm 4 lúc 20:00 ngày 23/11 → đến hạn 04:00 ngày 24/11. Quên lúc 20:00 → đến hạn 20:10 cùng ngày. Thời gian tính ở server, không lấy đồng hồ frontend.

Hai tab cùng chấm: phiên bản thẻ cũ bị từ chối 409. Mất mạng sau khi server đã lưu: gửi lại cùng requestId nhận lại kết quả cũ. Thay điểm hoặc thẻ nhưng tái dùng requestId bị từ chối. `revealed` là điều kiện giao diện/yêu cầu hợp lệ, không phải cách xác minh người học thực sự đã suy nghĩ câu trả lời.

Nguồn giải thuật: [mô tả SM-2 của SuperMemo](https://super-memory.org/english/ol/sm2.htm).

## 5. API

Tất cả dưới `/api/v1/learning`, yêu cầu đăng nhập. POST/PUT/DELETE yêu cầu CSRF. Dữ liệu cá nhân có Cache-Control no-store.

| Method | Đường dẫn | Công việc |
| --- | --- | --- |
| GET / POST | /decks | Danh sách / tạo bộ |
| PUT / DELETE | /decks/{id} | Sửa / xóa bộ |
| GET / POST | /decks/{id}/cards | Danh sách có page/size / tạo thẻ |
| PUT / DELETE | /cards/{id} | Sửa/chuyển bộ với version / xóa |
| GET | /decks/{id}/export | JSON chứa chuỗi CSV UTF-8 |
| POST | /decks/{id}/import | JSON `{csv}`; trả imported/skipped |
| GET | /due?deckId=… | Thẻ đến hạn, có thể lọc bộ |
| POST | /cards/{id}/review | `{grade,version,requestId,revealed}` |
| GET | /reviews | 100 lượt đánh giá gần nhất |
| GET | /stats | Tổng thẻ, đến hạn, lượt hôm nay, ngày học, streak |
| GET / PUT | /reminders | Đọc/lưu `{enabled,time,timeZone}` |
| GET | /reminders/history | 30 lần nhắc gần nhất |
| GET | /push/key | Public VAPID key, không trả khóa riêng |
| POST | /push/subscribe | Lưu endpoint + keys do PushManager cung cấp |
| POST | /push/unsubscribe | Xóa đăng ký endpoint của chính tài khoản |

Lỗi thường gặp: 400 dữ liệu/CSV/CSRF không hợp lệ, 401 chưa đăng nhập, 404 không có dữ liệu thuộc tài khoản, 409 trùng thẻ/bộ hoặc phiên bản thay đổi. Backend không gửi chi tiết exception/database cho trình duyệt.

CSV: `front,reading,back,example,translation,entryId,senseId`. Hai ID cuối cùng cùng trống hoặc cùng hợp lệ. Hỗ trợ dấu phẩy, ngoặc kép và xuống dòng trong ô; xuất BOM UTF-8, chống ô bị hiểu là công thức khi mở spreadsheet. Xuất nội dung và liên kết nguồn, không xuất tiến độ ôn; nhập thẻ mới đến hạn ngay. Tối đa 10 MB/5.000 dòng; nhập trong một transaction và bỏ qua bản trùng.

## 6. Nhắc học và triển khai

`ReminderJob` chạy mỗi 30 giây khi API hoạt động. Đến giờ, server kiểm tra có thẻ đến hạn hay không. Một tài khoản chỉ có một lần nhắc/ngày theo múi giờ cài đặt. Không có thẻ thì ghi skipped. Có thẻ thì tạo job bền vững trong PostgreSQL, gửi các thiết bị đã đăng ký. Mỗi thiết bị gửi thành công được ghi lại; thiết bị lỗi tạm được thử lại theo 2, 4, 8, 16 phút, tối đa 5 lần. Endpoint hết hạn 404/410 được xóa.

`sent` trong lịch sử nghĩa job đã được xử lý xong, không phải bằng chứng người dùng đã đọc. Không có thiết bị push vẫn có nhắc trong trang khi mở ứng dụng. Trình duyệt đang mở kiểm tra nhắc mỗi phút/khi quay lại tab, có Ôn ngay/Để sau. Tắt lịch nhắc dừng job pending; một yêu cầu đã gửi ra mạng trước lúc tắt không thể thu hồi.

Push dùng thư viện [web-push-csharp](https://github.com/web-push-libs/web-push-csharp) và `public/study-sw.js`. Nhấn Cho phép thông báo → trình duyệt xin quyền → tạo subscription → lưu theo tài khoản. Từ chối quyền không làm hỏng bộ thẻ/lịch ôn. Đăng xuất hủy đăng ký thiết bị hiện tại; lịch nhắc trên các thiết bị khác giữ nguyên.

VAPID tự tạo một lần và lưu ở database; không cần nhập khóa mỗi lần chạy. Khi triển khai cần cấu hình `Push:Subject` bằng mailto/email hoặc URL liên hệ thật, HTTPS cùng origin, backend chạy liên tục và kết nối được dịch vụ push. Bảo quản cả database **và kho khóa Data Protection**; mất kho khóa sẽ không giải mã được VAPID riêng. Nhiều instance cần chia sẻ kho khóa/application name. Trên máy Windows phát triển, kho mặc định được bảo vệ bằng DPAPI của tài khoản Windows.

Ứng dụng chỉ nhận endpoint HTTPS của FCM/Firefox/Apple/Windows Push; không cho backend gửi tùy ý vào địa chỉ người dùng nhập. Cần kiểm tra lại danh sách này nếu bổ sung trình duyệt mới.

Nhận khi đóng tab phụ thuộc trình duyệt/OS chạy nền. Tắt máy, tắt hoàn toàn browser hoặc tắt quyền nền có thể trì hoãn/mất nhắc. TTL hiện tại 1 giờ. Topic/tag giúp gộp thông báo; nếu tiến trình dừng ngay sau lúc dịch vụ push nhận nhưng trước lúc database ghi thành công thì vẫn có thể gửi lại. Không tuyên bố bảo đảm gửi chính xác một lần trong mọi sự cố.

## 7. File mã nguồn cần đọc

- `backend/src/Kotoba.Core/Learning`: cấu trúc dữ liệu, SM-2, xử lý ngày/múi giờ và CSV.
- `backend/src/Kotoba.Infrastructure/Learning`: thao tác PostgreSQL, cài nhắc, gửi push, tác vụ nền.
- `backend/src/Kotoba.Api/Features/Learning/LearningEndpoints.cs`: HTTP API, tài khoản, CSRF và mã lỗi.
- Các màn hình `DecksPage.jsx`, `ReviewPage.jsx`, `RemindersPage.jsx` và giao diện thẻ nằm trong `src/features/study`.
- `src/features/dictionary/DatabaseCardPreview.jsx` nối mục từ với thao tác xem trước và lưu thẻ.
- `src/features/study/learningApi.js` gọi server, `src/features/study/study.css` chứa kiểu hiển thị và `public/study-sw.js` nhận push nền.
- `backend/tests/Kotoba.Tests/Learning*.cs` và `scripts/qa/browser/check-learning.cjs` kiểm thử thuật toán, API và giao diện.

## 8. Kiểm chứng và phần cần người dùng thử

Kiểm thử tự động chạy trên PostgreSQL tạm, có bộ JMdict/KANJIDIC2 trích thật; Google validator giả chỉ nằm trong test. Không thêm tài khoản giả hoặc từ giả vào database sử dụng thật.

Đã kiểm tra: quyền hai tài khoản; CRUD/chuyển bộ; CSV Unicode/trùng/sai định dạng/rollback; bản ghi nguồn; lịch 1/6 ngày và ease floor; quên/đến hạn; ngày/múi giờ/DST; replay/hai request đồng thời/phiên bản cũ; nhắc có thẻ, không thẻ, retry, tắt, chống lặp ngày; public key bền vững; streak. Kết quả cuối xem `ket-qua-kiem-thu.txt` và file JSON/ảnh/video trong `evidence`.

Trình duyệt đã đi qua tạo/lưu/tải lại/lật/chấm điểm/lưu nhắc/thêm từ JMdict, bố cục 390px và service worker nhận **push tổng hợp qua công cụ kiểm thử**. Đây không phải xác nhận FCM gửi thành công trên thiết bị thật khi đóng tab.

Còn hai hoạt động nghiệm thu cần làm với người thật: (1) đăng ký Web Push thực trên thiết bị, đến giờ đóng tab rồi kiểm tra nhận/mở đúng màn ôn; (2) nhờ 3 người dùng thử theo `phieu-dung-thu.csv`. Chưa có kết quả người dùng thì không đánh dấu các mục này 100%. Danh sách 30 mẫu ngữ pháp để chuẩn bị giai đoạn sau ở `grammar-pham-vi.csv`; chưa triển khai nhận diện ngữ pháp/OCR trong đợt này.

## 9. Trình diễn cho giảng viên (5–7 phút)

1. Đăng nhập thật → tạo bộ “Từ mới”.
2. Tra một từ → mở xem trước thẻ theo nghĩa → sửa và lưu thẻ → tải lại để kiểm tra dữ liệu đã lưu.
3. Mở bộ, lật thẻ, sửa hoặc chuyển sang bộ khác; xuất CSV rồi nhập vào bộ mới.
4. Ôn: chưa lật chưa chấm được; chấm 4 → hiện lịch ngày mai; thẻ khác chấm 1 → 10 phút. Xem lịch sử/streak.
5. Cài giờ/múi giờ, bật nhắc và cấp quyền. Giải thích server chỉ nhắc khi có thẻ đến hạn; đưa bằng chứng kiểm thử, nói rõ giới hạn push trên thiết bị thật.

Sao lưu trước migration học tập trên máy hiện tại: `D:/Kotoba-local/backups/study-20261123/before-learning.dump`. Migration chỉ thêm schema study, không xóa dữ liệu từ điển hoặc tài khoản.
