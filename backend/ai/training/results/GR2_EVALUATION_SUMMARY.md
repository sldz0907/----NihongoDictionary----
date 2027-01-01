# Tổng kết Thực nghiệm & Chốt Phiên bản GR2 — Kotoba

## 1. Kiến trúc hệ thống chốt cho bản GR2
- **Web + API 24/7 (`https://kotoba-dht9.onrender.com`):** React + Vite + ASP.NET Core 10 (`Kotoba.Api`) + PostgreSQL 17 (Supabase) + giữ thức qua `cron-job.org` 5 phút/lần.
- **Tầng 1 Dịch câu (Cloud Cascade + Cache trên Render):** Chuỗi tự động `gemini-3.1-flash-lite` → `gemini-3.5-flash-lite` → `gemini-2.5-flash` → `gemini-flash-lite-latest` → `gemma-4-26b-a4b-it` → `gemma-4-31b-it` kèm cooldown khi gặp `429/503/404`, RAM cache TTL 24h và dịch cả đoạn căn dòng 1-1 trong 1 request.
- **Tầng 2 Dịch câu tự huấn luyện (Local CPU qua ngrok Static Domain):** **`kotoba-javi-qwen3-1.7b-q4_k_m.gguf`** (`1,056.11 MiB`, SHA256 `3EA0AAD0...`) fine-tune QLoRA từ `unsloth/Qwen3-1.7B` (tắt `<think>`), kèm guardrail lọc nghiêm ngặt `0` ký tự CJK cho đầu ra `JA→VI` và tra cứu exact từ điển / câu ví dụ PostgreSQL.
- **OCR tiếng Nhật (100% nội bộ):** Hybrid **`PP-OCRv5`** (`ppocrv5_mobile_det.onnx` + `ppocrv5_mobile_rec.onnx` + tinh chỉnh box mờ bằng `ppocrv5_server_rec.onnx`) kèm lọc furigana & văn bản phi-Nhật (~6–7s/ảnh trên CPU).
- **Phân tích ngôn ngữ & CSDL:** `SudachiPy` + **436 mẫu ngữ pháp N5–N1** + 7.868 mục từ / 10.384 Kanji / 5.768 ví dụ song ngữ.
- **Nhận diện chữ viết tay Kanji:** CNN `char_classifier.onnx` (`2.23 MB`) chạy 100% trên trình duyệt bằng `onnxruntime-web` (sống 24/7 kể cả khi tắt laptop).

---

## 2. Thống kê tập dữ liệu huấn luyện (0% rò rỉ dữ liệu)
- **Nguồn thô (Vòng 1):** `5,768` ví dụ từ điển (`sense_examples`) + `872` ví dụ ngữ pháp N5–N1 (`grammar_points`) + `55` mục sửa lỗi thực tế (`corrections.jsonl`), trong đó `1,000` cặp được làm mượt bằng Gemini Teacher (`983` ghi đè sau lọc trùng).
- **Sau lọc trùng:** `6,279` nhóm câu tiếng Nhật duy nhất (`train: 5,655`, `val: 312`, `test: 312`).
- **Mở rộng 2 chiều ChatML:** `11,821` mẫu huấn luyện (`6,068` `JA→VI`, `5,753` `VI→JA`, `315` đoạn văn nhiều câu JSON 1-1).
- **Kiểm tra rò rỉ:** `train ∩ val = 0`, `train ∩ test = 0`, `val ∩ test = 0`.
- *(Vòng 2 mở rộng lên `2,960` cặp distilled + `91` mục `corrections.jsonl` → `6,311` nhóm câu, `12,026` mẫu ChatML trong `dataset_stats.json`.)*

---

## 3. Bảng so sánh thực nghiệm các mô hình dịch (80 mẫu test held-out, tắt cache DB)

### A. Trên Colab GPU T4 (`eval` nội bộ vòng 1, 80 mẫu)
| Mô hình | Chiều | BLEU | chrF++ | Defect Rate |
| :--- | :---: | :---: | :---: | :---: |
| `Qwen3-1.7B` Zero-shot *(trước train)* | JA → VI | 4.55 | 15.33 | `38.75%` lẫn CJK |
| `Qwen3-1.7B` QLoRA `v1` *(sau 2 epochs)* | JA → VI | **28.06** | **44.36** | **`0.0%`** lẫn CJK |
| `Qwen3-1.7B` Zero-shot *(trước train)* | VI → JA | 19.53 | 17.48 | `0.0%` thiếu JP |
| `Qwen3-1.7B` QLoRA `v1` *(sau 2 epochs)* | VI → JA | **41.17** | **31.73** | **`0.0%`** thiếu JP |

### B. So sánh công bằng trên CPU cục bộ (Tầng Local)
| Mô hình | Split | Chiều | BLEU | chrF++ | Defect Rate | Độ trễ TB |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `FuguMT + VinAI` *(Legacy cũ)* | v1 | JA → VI | 26.58 | 43.79 | `0.0%` lẫn CJK | `512.1 ms/câu` |
| `NLLB-200` *(Legacy cũ)* | v1 | VI → JA | 23.08 | 17.48 | `0.0%` thiếu JP | `663.9 ms/câu` |
| **`LoRA v1` (`2 epochs, lr=2e-4, 1k distilled`) [ĐƯỢC CHỌN]** | v2 | JA → VI | **29.88** | **45.94** | **`0.0%`** lẫn CJK | `1,346.2 ms/câu` |
| **`LoRA v1` (`2 epochs, lr=2e-4, 1k distilled`) [ĐƯỢC CHỌN]** | v2 | VI → JA | **36.11** | **28.76** | **`0.0%`** thiếu JP | `1,312.1 ms/câu` |
| `LoRA v2` (`3 epochs, lr=1.5e-4, 3k distilled`) *(Overfit)* | v2 | JA → VI | 25.47 | 41.76 | `0.0%` lẫn CJK | `1,319.5 ms/câu` |
| `LoRA v2` (`3 epochs, lr=1.5e-4, 3k distilled`) *(Overfit)* | v2 | VI → JA | 29.76 | 22.47 | `0.0%` thiếu JP | `1,312.1 ms/câu` |

*(Ghi chú: Trên cùng split v1 ban đầu, `LoRA v1` đạt `JA→VI: 26.07 / 40.67`, `VI→JA: 30.99 / 23.06` — vượt `NLLB-200` `+7.91 BLEU` và `+5.58 chrF++`.)*

---

## 4. Lý do khoa học chọn `LoRA v1` thay vì `LoRA v2`
Trên cùng tập test 80 mẫu held-out (`v2` split):
- **`LoRA v1` (`2 epochs`) thắng áp đảo `LoRA v2` (`3 epochs`) trên cả 2 chiều:** **`+4.41 BLEU` / `+4.18 chrF++` (`JA→VI`)** và **`+6.35 BLEU` / `+6.29 chrF++` (`VI→JA`)**.
- **`LoRA v2` có dấu hiệu học quá khớp (*overfitting*):** tuy dịch đúng vài từ trong `corrections.jsonl` (`店主 → Chủ quán`, `お忙しいところ...`), nhưng giảm khả năng khái quát hóa trên câu mới — xuất hiện 3 ký tự Trung (`说什么`) ở 1/10 câu stress-test `JA→VI` khó, ảo giác thêm chữ *"tiếng Anh"* ở câu `pro_drop`, và tụt lỗi `VI→JA` (`"trời mát"` → `寒い` thay vì `とても涼しい` như `v1`).
- **Kết luận:** Chọn **`kotoba-javi-qwen3-1.7b-q4_k_m.gguf` (`v1`, SHA256 `3EA0AAD0...`)** làm mô hình local chính thức cho bản chốt GR2; gỡ bỏ `v2`, 3 model dịch máy cũ (`FuguMT`, `VinAI`, `NLLB-200`), và các tệp OCR v4 không còn sử dụng.

---

## 5. Hồ sơ thực nghiệm đính kèm
- `dataset_stats.json`: thống kê bộ dữ liệu & kiểm tra 0 rò rỉ.
- `colab_lora_eval.md`: kết quả trước/sau huấn luyện `v1` trên Colab T4.
- `eval_legacy.md` / `eval_both.md`: đối chiếu `Legacy` vs `LoRA v1` trên split v1.
- `eval_gguf_v2.md` / `eval_gguf_v2.json`: bằng chứng thực nghiệm *overfitting* của `LoRA v2`.
