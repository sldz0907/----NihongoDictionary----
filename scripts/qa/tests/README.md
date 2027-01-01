# Bộ Test Script Kotoba (theo từng chức năng)

Thư mục này chứa bộ kiểm thử tự động cho toàn bộ chức năng của Kotoba, gồm **1 bộ unit test chạy offline** và **7 kịch bản E2E Playwright** có báo cáo JSON riêng cho từng suite.

## Cách chạy

```powershell
# 1. Chạy unit test offline (không cần server, không cần Playwright)
npm run test:unit

# 2. Chạy từng chức năng E2E (cần server frontend/backend đang chạy + Playwright)
$env:KOTOBA_TEST_URL = "http://localhost:5174"
$env:KOTOBA_PLAYWRIGHT = "playwright"
npm run test:qa:dict
npm run test:qa:kanji
npm run test:qa:grammar
npm run test:qa:translate
npm run test:qa:ocr

# Các suite có đăng nhập & lưu bộ thẻ cần chạy với Kotoba.BrowserHost (mặc định http://localhost:5176)
$env:KOTOBA_TEST_URL = "http://localhost:5176"
npm run test:qa:study
npm run test:qa:auth

# 3. Chạy qua runner tổng hợp
node scripts/qa/tests/run-all.mjs
node scripts/qa/tests/run-all.mjs --only=unit,grammar,dict
node scripts/qa/tests/run-all.mjs --e2e
```

## Biến môi trường hỗ trợ
- `KOTOBA_TEST_URL`: URL gốc của ứng dụng (mặc định `5174` cho public, `5176` cho `study`/`auth` chạy với `Kotoba.BrowserHost`).
- `KOTOBA_PLAYWRIGHT`: đường dẫn hoặc tên package `playwright`.
- `KOTOBA_BROWSER`: đường dẫn trình duyệt Chromium tùy chọn.
- `KOTOBA_QA_DIR`: thư mục xuất báo cáo `report.json` và file tải về.
- `KOTOBA_HEADLESS=0`: mở cửa sổ trình duyệt để quan sát trực tiếp.

## Danh mục file & các test case

### `00-offline-unit.test.mjs` — Unit test offline (`node --test`)
| ID | Kịch bản kiểm thử |
| --- | --- |
| `TC-UNIT-01` | Đồng bộ `grammar-seed.json` & `grammar.json`, đủ 637 mẫu (N5:112, N4:126, N3:123, N2:118, N1:114, Kính ngữ:44), 0 trùng ID/title, slug ASCII, mọi regex `/gu` hợp lệ |
| `TC-UNIT-02` | `toRomajiKana()` chuyển romaji sang hiragana, bỏ qua tiếng Việt/Nhật/rỗng |
| `TC-UNIT-03` | `grammarHistory.js`: lưu, chống trùng, ưu tiên mới nhất, giới hạn 30 mục, chống JSON hỏng |
| `TC-UNIT-04` | `readRoute()`: định tuyến đầy đủ, redirect `/dictionary/kanji` → `search`, `/grammar/:slug` → `grammarDetail`, route lạ → `notfound` |
| `TC-UNIT-05` | Tìm kiếm & xếp hạng ngữ pháp offline: tiếng Nhật, romaji, tiếng Việt có/không dấu, lọc cấp độ |
| `TC-UNIT-06` | Ràng buộc validation đầu vào dịch câu (rỗng, quá 800 ký tự, sai ngôn ngữ) |

### `01-dictionary-vocab.cjs` — Tra từ vựng & chi tiết từ
| ID | Kịch bản kiểm thử |
| --- | --- |
| `TC-DICT-01` | Chỉ còn 3 tab (`Từ vựng`, `Ngữ pháp`, `Dịch câu`); `/dictionary/kanji` chuyển về `/dictionary` |
| `TC-DICT-02` | Trạng thái rỗng ban đầu của cả 2 chiều JA→VI và VI→JA |
| `TC-DICT-03` | Tra bằng romaji, Hiragana, Katakana, Kanji; autocomplete + phím `ArrowDown`/`Escape` + nút `Xóa` |
| `TC-DICT-04` | Tra VI→JA (`Ăn` → `食べる`), trạng thái không tìm thấy & nút `Mở dịch câu` |
| `TC-DICT-05` | Trang chi tiết `/words/:id`, bấm chữ Hán → `/kanji/:char`, quay lại giữ nguyên từ khóa |
| `TC-DICT-06` | Lịch sử tra từ khách: lưu, chống trùng, bền sau reload, xóa từng mục, xóa tất cả |
| `TC-DICT-07` | Giả lập API 503 hiển thị alert và nút `Thử lại` khôi phục kết quả |
| `TC-DICT-08` | Mobile 360px/390px không tràn ngang, chuyển tab `Kết quả`/`Lịch sử` |

### `02-kanji-draw.cjs` — Vẽ Kanji nhận dạng nét
| ID | Kịch bản kiểm thử |
| --- | --- |
| `TC-KANJI-01` | Mở modal `Vẽ Kanji` từ tab `Từ vựng`, kiểm tra `<canvas>` |
| `TC-KANJI-02` | Nhận dạng chữ `山` và `日` (kể cả vẽ ngược thứ tự nét) |
| `TC-KANJI-03` | `Xóa nét cuối`, `Làm lại nét`, `Xóa bảng` và hủy gợi ý cũ |
| `TC-KANJI-04` | Bấm từ gợi ý mở `/words/:id`, nút `Tra chữ 日` điền vào ô tra từ |
| `TC-KANJI-05` | Lỗi tải `char_classifier.onnx` → alert + `Thử lại nhận dạng` |
| `TC-KANJI-06` | Vẽ cảm ứng (touch) trên mobile 390px không cuộn trang, không tràn ngang |

### `03-grammar-lookup.cjs` — Tra ngữ pháp, chi tiết & lịch sử
| ID | Kịch bản kiểm thử |
| --- | --- |
| `TC-GRAM-01` | API `GET /api/v1/grammar` (tổng >= 637, phân trang) và `GET /api/v1/grammar/{slug}` (200/404) |
| `TC-GRAM-02` | Trạng thái rỗng có chip gợi ý, không đổ toàn bộ 637 mẫu |
| `TC-GRAM-03` | Tra bằng tiếng Nhật, romaji, tiếng Việt không dấu & có dấu |
| `TC-GRAM-04` | Lọc cấp độ `N5`–`N1`, `Kính ngữ` và phân trang `Trang sau`/`Trang trước` |
| `TC-GRAM-05` | Autocomplete `Gợi ý ngữ pháp` với `ArrowDown`/`Escape` |
| `TC-GRAM-06` | Trạng thái không tìm thấy + nút `Xem tất cả cấp độ` |
| `TC-GRAM-07` | Trang chi tiết `/grammar/:slug`, quay lại giữ nguyên bộ lọc & từ khóa |
| `TC-GRAM-08` | Lịch sử tra ngữ pháp: lưu, chống trùng, bền sau reload, xóa mục |
| `TC-GRAM-09` | Fallback dữ liệu cục bộ `grammar.json` khi API trả 503 |
| `TC-GRAM-10` | Mobile 360px không tràn ngang, chuyển tab `Kết quả`/`Lịch sử` |

### `04-translation.cjs` — Dịch câu 2 chiều
| ID | Kịch bản kiểm thử |
| --- | --- |
| `TC-TRANS-01` | Validation đầu vào: rỗng, sai ngôn ngữ theo chiều dịch |
| `TC-TRANS-02` | Chuyển chế độ `Tự động` / `Local` lưu vào `localStorage` |
| `TC-TRANS-03` | Dịch Nhật → Việt (câu thường & kính ngữ) |
| `TC-TRANS-04` | Dịch Việt → Nhật & nút `Dịch từ ảnh` sang `/analysis` |
| `TC-TRANS-05` | Hiển thị lỗi khi AI trả 503 |
| `TC-TRANS-06` | Mobile 360px không tràn ngang |

### `05-analysis-ocr.cjs` — Phân tích ảnh & OCR
| ID | Kịch bản kiểm thử |
| --- | --- |
| `TC-OCR-01` | Từ chối file không phải ảnh hợp lệ và ảnh trắng |
| `TC-OCR-02` | OCR ảnh in dọc kèm `Xoay 90°` & slider cắt viền |
| `TC-OCR-03` | Phát hiện ảnh song ngữ (giữ tiếng Nhật) & từ chối ảnh chỉ có Latin |
| `TC-OCR-04` | Chụp camera (dừng track sau chụp) & xử lý `NotAllowedError` |
| `TC-OCR-05` | Phân tích văn bản hiển thị token chip & popover có link `/grammar/:slug` |
| `TC-OCR-06` | Xử lý lỗi AI 503 & mobile 360px không tràn ngang |

### `06-study-flashcards.cjs` — Bộ thẻ, flashcard ngữ pháp & ôn tập SM-2
| ID | Kịch bản kiểm thử |
| --- | --- |
| `TC-STUDY-01` | Chặn khách chưa đăng nhập tại `/decks` & `/review` |
| `TC-STUDY-02` | Tạo bộ thẻ & chặn trùng tên (409) |
| `TC-STUDY-03` | Thêm thẻ thủ công (`Cách đọc / cấu trúc`), lật thẻ, bền sau reload |
| `TC-STUDY-04` | Lưu thẻ từ vựng từ `/words/:id`, nút `Từ gốc` |
| `TC-STUDY-05` | Lưu thẻ ngữ pháp từ `/grammar/:slug`, chặn trùng slug (409), nút `Ngữ pháp gốc` |
| `TC-STUDY-06` | Xuất CSV & nhập lại CSV bỏ qua thẻ trùng |
| `TC-STUDY-07` | Ôn tập SM-2: khóa nút trước khi lật, phím tắt `Space`/`1–4`, 4 mức đánh giá |
| `TC-STUDY-08` | Mobile 390px không tràn ngang trên `/decks` & `/review` |

### `07-account-auth-nav.cjs` — Đăng nhập, CSRF, tài khoản & điều hướng
| ID | Kịch bản kiểm thử |
| --- | --- |
| `TC-AUTH-01` | `/login` chỉ có đăng nhập Google thật (không có nút tài khoản mẫu) |
| `TC-AUTH-02` | Thiếu `X-CSRF-TOKEN` khi gọi API ghi `/api/v1/learning/*` bị trả 400 |
| `TC-AUTH-03` | `/account` hiển thị KPI, biểu đồ 7/30 ngày & đăng xuất |
| `TC-AUTH-04` | Sidebar, `document.title`, trang 404 (`Về tra từ`) & menu mobile 360px |
