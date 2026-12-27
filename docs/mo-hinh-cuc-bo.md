# Nhận chữ và dịch trên thiết bị

Mở Kotoba bằng `npm run dev:all`. Các mô hình ONNX tự huấn luyện nằm trong `public/language`. Trình duyệt tải tệp mô hình từ máy chủ Kotoba và chạy chúng trong Web Worker. Ảnh và văn bản nhập trong hai màn hình này được giữ trong bộ nhớ của tab khi xử lý.

Nếu đã cài dịch vụ thử nghiệm trong `backend/ai` và muốn thử riêng dịch vụ này, đặt `VITE_KOTOBA_SERVER_LANGUAGE=1` trước khi chạy Vite. Cấu hình mặc định dùng mô hình tự huấn luyện trong trình duyệt.

## Sử dụng

1. Mở **Phân tích ảnh** ở menu. Chọn **Chụp ảnh** hoặc **Tải ảnh**. Camera trình duyệt cần localhost hoặc HTTPS và quyền camera. Ảnh JPEG, PNG và WebP được giới hạn ở 10 MB và 20 megapixel.
2. Xoay ảnh nếu cần và dùng **Cắt lề ảnh** để bỏ nền thừa. Bấm **Nhận chữ**. Với ảnh Nhật–Việt, Kotoba lọc phần chữ Latin theo vùng và ghép các dòng Nhật bị xuống hàng thành câu. Đối chiếu văn bản với ảnh và sửa trực tiếp trong ô văn bản.
3. Bấm **Phân tích văn bản** để xem từng câu Nhật bên cạnh bản dịch, cùng từ vựng và mẫu ngữ pháp được phát hiện. Có thể nhập văn bản trong ô này ngay cả khi chưa chọn ảnh.
4. Trong **Tra từ điển**, tab **Dịch câu** nhận câu tiếng Nhật hoặc tiếng Việt. Chọn chiều dịch trước, rồi bấm **Dịch**. Tab **Ngữ pháp** hỗ trợ tra mẫu N5–N4 và kính ngữ theo chữ Nhật, nghĩa tiếng Việt hoặc nhóm.

OCR hỗ trợ chữ in theo dòng ngang, gồm cả trường hợp chữ Nhật và chữ Việt nằm cạnh nhau. Ảnh viết tay, văn bản dọc và bố cục phức tạp vẫn dễ nhận sai. Phần chỉnh tay giúp sửa chữ bị nhận nhầm. Tab dịch nhận tối đa 800 ký tự và 20 câu mỗi lượt. Phân tích ảnh nhận tối đa 2.400 ký tự và 80 câu tiếng Nhật. Mô hình phù hợp nhất với câu ngắn trong phạm vi học tập và sinh hoạt. Nếu chỉ dịch được một số vế, Kotoba hiển thị riêng những vế đó. Bản dịch có thể bỏ sót chi tiết, đặc biệt với câu dài, tên riêng và văn bản chuyên ngành.

## Mô hình và dữ liệu

| Thành phần | Dữ liệu và cách học |
| --- | --- |
| OCR | Mạng tích chập của Kotoba được huấn luyện tiếp trên 25.341 mẫu ký tự, bổ sung phông sách giáo khoa, cỡ chữ nhỏ và chữ có dấu tiếng Việt. Bộ tách dòng giảm ảnh hưởng của furigana. Bộ chọn ký tự dùng điểm mô hình và tần suất cụm hai hoặc ba ký tự trong kho câu. |
| Phân loại hệ chữ | Một mạng riêng được huấn luyện từ đầu trên 14.000 vùng ảnh tạo từ câu Nhật, Việt và vùng trung tính. Nó cung cấp điểm cho từng phần của dòng để giữ phần tiếng Nhật khi ảnh có nhiều ngôn ngữ. |
| Dịch | Mạng encoder–decoder GRU có attention và bộ từ con BPE học từ đầu. Cùng bộ trọng số dịch hai chiều nhờ mã chiều dịch trong đầu vào. Bản cập nhật tiếp tục huấn luyện checkpoint hiện có với 23.843 cặp câu, gồm dữ liệu mới và dữ liệu được lấy lại từ các tập cũ. |
| Ví dụ, từ vựng và ngữ pháp | Các câu biên soạn được gắn nhãn **Câu ví dụ trong Kotoba** khi đối chiếu được nguyên câu. Kotoba cũng kết hợp mô hình với các mẫu nguyên nhân, xin phép và thời tiết. Chỉ mục từ vựng cục bộ lấy từ JMdict và bao gồm một số dạng chia động từ. Tra và phát hiện ngữ pháp dùng `src/features/language/grammar.json`. |

Nguồn câu song ngữ

- ALT Parallel Corpus 20191206, bản dịch của NICT, giấy phép CC BY 4.0. Dữ liệu nguồn là các bài English Wikinews được ghi trong `URL.txt`, phát hành theo CC BY 2.5. Dùng phân chia theo bài báo của NICT. Tham khảo Hammam Riza và cộng sự, *Introduction of the Asian Language Treebank*, Oriental COCOSDA 2016. [Trang nguồn ALT](https://www2.nict.go.jp/astrec-att/member/mutiyama/ALT/)
- Tatoeba, các cặp có liên kết trực tiếp giữa tiếng Nhật và tiếng Việt, cùng cặp nối qua một câu tiếng Anh có liên kết duy nhất ở mỗi ngôn ngữ. Các bản ghi dùng giấy phép CC BY 2.0 France. [Trang tải dữ liệu Tatoeba](https://tatoeba.org/en/downloads) · [Danh sách ID câu và tác giả](../public/language/tatoeba-attribution.tsv)
- MASSIVE 1.0 của Amazon, ghép các câu Nhật và Việt theo cùng ID bản địa hóa, giữ cách chia tập của bộ dữ liệu và lọc ví dụ có thông tin khác nhau. [Nguồn MASSIVE và giấy phép CC BY 4.0](https://github.com/alexa/massive/blob/main/NOTICE.md)
- TALPCo, bộ câu sinh hoạt song song của Tokyo University of Foreign Studies. Các câu Nhật và Việt được ghép theo ID. [Nguồn TALPCo và giấy phép CC BY 4.0](https://github.com/matbahasa/TALPCo)
- Các cặp câu Kotoba biên soạn trong `backend/language/lesson-sentences.tsv`, ví dụ trong kho ngữ pháp và các cụm song ngữ trong `backend/language/lesson_pairs.py` và `backend/language/context_pairs.py`. Dữ liệu xin phép trong `backend/language/polite-clauses.json` dùng cho dịch theo mẫu tại chỗ và cho lần huấn luyện tiếp theo.
- Chỉ mục từ vựng trong trình duyệt gồm 6.500 mục JMdict thường dùng. Mục có bản Việt hóa đã rà hiển thị nghĩa tiếng Việt. Các mục còn lại dùng nghĩa gốc tiếng Anh của JMdict. [Nguồn và giấy phép dữ liệu từ điển](../backend/data/source-manifest.json)

## Kiểm thử

Các tập dev/test được giữ riêng và loại trùng theo chuỗi nguồn ở cả hai chiều. Bảng dưới dùng ChrF trung bình trên từng câu, đo độ tương đồng chuỗi ký tự giữa bản dịch từ mô hình và câu tham chiếu, theo thang 0–100.

| Tập kiểm thử | Số câu mỗi chiều | Nhật → Việt | Việt → Nhật |
| --- | ---: | ---: | ---: |
| Câu luyện tập kết hợp chủ ngữ và dạng động từ | 450 | 99,44 | 97,64 |
| Câu luyện tập có bổ nghĩa hoặc hai vế | 240 | 98,78 | 96,60 |
| Tatoeba | 300 | 24,94 | 14,25 |
| TALPCo | 160 | 30,70 | 19,65 |
| MASSIVE | 600 | 31,35 | 20,75 |
| Tin tức ALT | 883 | 18,70 | 8,20 |

Chênh lệch giữa các tập cho thấy mô hình học tốt các cấu trúc đã được biên soạn và còn yếu với hội thoại, tin tức tự do. [Số liệu dịch và mã kiểm tra tệp nguồn](../public/language/translation-evaluation.json).

OCR đạt 87,5% trên từng ký tự Nhật và ký hiệu ở các phông kiểm định. Bộ phân loại hệ chữ đạt 97,8% với vùng chữ Nhật và 98,0% với vùng chữ Latin trên ảnh tạo riêng để kiểm định. Kết quả với ảnh nguyên dòng phụ thuộc ánh sáng, độ nét và bước tách ký tự. Kiểm thử Playwright gồm ảnh có cả Nhật và Việt, ảnh chỉ có chữ Latin, ghép câu Nhật bị ngắt dòng, xoay và cắt ảnh, camera giả lập, sửa OCR, dịch hai chiều và tra ngữ pháp ở kích thước di động. [Số liệu OCR](../public/language/ocr.json) · [Số liệu phân loại hệ chữ](../public/language/script-detector.json) · [Kịch bản kiểm thử](../scripts/qa/browser/check-language.cjs).

## Tự huấn luyện lại

Chạy từ thư mục gốc bằng Python 3.12. Có thể dùng môi trường ảo riêng trong `.kotoba-dev`. Bước tải dữ liệu và cài thư viện cần mạng. Huấn luyện và suy luận chạy cục bộ. Dịch có thể dùng CUDA nếu bản PyTorch đã cài hỗ trợ GPU.

```powershell
python -m pip install -r backend/language/requirements.txt
python backend/language/fetch_corpus.py --expanded
python backend/language/train_ocr.py --output .kotoba-dev/language/base-ocr
python backend/language/train_photo_ocr.py --base .kotoba-dev/language/base-ocr --output .kotoba-dev/language/photo-ocr-output
python backend/language/train_script_detector.py --source .kotoba-dev/language --output .kotoba-dev/language/photo-ocr-output
python backend/language/train_translation.py --epochs 7 --schedule-epochs 14 --output .kotoba-dev/language/base-output
python backend/language/train_translation.py --resume-from .kotoba-dev/language/translation --contextual --replay-limit 10000 --epochs 4 --work .kotoba-dev/language/context-training --output .kotoba-dev/language/context-output
python backend/language/train_translation.py --resume-from .kotoba-dev/language/context-training --contextual --expanded --replay-limit 7600 --batch 112 --epochs 5 --work .kotoba-dev/language/expanded-training --output .kotoba-dev/language/expanded-output
python backend/language/build_vocabulary.py D:/Kotoba-local/sources/jmdict-examples-20261116/jmdict-examples-eng-3.6.2.json
```

Script OCR tìm các phông Windows ghi trong `train_ocr.py`. Có thể dùng nhiều `--train-font` và `--test-font` để chỉ định tệp khác. Trọng số học từ hình ký tự được render. Khi huấn luyện dịch, truyền `--extra du-lieu.tsv` để bổ sung cặp câu. Tệp UTF-8 có hai cột `câu Nhật<TAB>câu Việt`, mỗi dòng một cặp và không cần hàng tiêu đề. Có thể thêm tùy chọn `--extra` nhiều lần. Giữ bản tải trong `.kotoba-dev/language` nếu muốn tái lập chính xác, vì Tatoeba cập nhật bộ xuất định kỳ.

Dùng `--output` để xuất vào thư mục riêng khi thử mô hình mới. Sau khi kiểm thử, sao chép từng bộ tệp ONNX, cấu hình, dữ liệu và ghi công cùng phiên bản vào `public/language`. Bộ dịch cũng xuất bảng tần suất ký tự `ocr-context.json` để OCR dùng khi chọn giữa các chữ dễ nhầm. Build lại frontend khi triển khai.
