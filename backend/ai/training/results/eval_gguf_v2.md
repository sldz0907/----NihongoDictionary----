# Kotoba Translation Evaluation Report

## Quantitative Metrics (Held-out Test Split, DB Cache Bypassed)

| Engine | Direction | Samples | BLEU | chrF++ | Defect Rate | Avg Latency |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `gguf` | JA→VI | 80 | **25.47** | **41.76** | 0.0% CJK leak | 1319.5 ms/sent |
| `gguf` | VI→JA | 80 | **29.76** | **22.47** | 0.0% no-JP | 1312.1 ms/sent |

## Qualitative Hard Cases — `gguf`

### JA → VI
- **`pro_drop`** (kotoba-javi-lora-gguf): `あまり気にせず話せる日本人として活用してください` → Hãy cứ thoải mái trò chuyện như một người Nhật mà tôi không cần quan tâm đến tiếng Anh của bạn nhé.
- **`polite_notice`** (kotoba-javi-lora-gguf): `ただし、お会計だけは忘れないでください。` → Tuy nhiên, xin quý khách đừng quên thanh toán hóa đơn nhé.
- **`reading_yan`** (kotoba-javi-lora-gguf): `ヤンさんのうちは町の中のべんりなところにあります。` → Nhà của anh Yan nằm ở một vị trí thuận tiện trong thị trấn.
- **`business`** (kotoba-javi-lora-gguf): `お忙しいところ恐れ入りますが、ご確認のほどよろしくお願いいたします。` → Xin lỗi vì làm phiền lúc anh/chị đang bận, nhờ anh/chị kiểm tra giúp ạ.
- **`medicine`** (kotoba-javi-lora-gguf): `食後に1日3回、1錠ずつ水またはぬるま湯で服用してください。` → Uống sau bữa ăn, ngày 3 lần, mỗi lần 1 viên với nước hoặc nước ấm.

### VI → JA
- **`casual_invite`** (kotoba-javi-lora-gguf): `Hôm nay trời mát quá, tối nay chúng ta đi ăn ramen gần ga nhé?` → 今日は寒いですね。今夜、駅の近くのラーメンに行きませんか？
- **`apology_late`** (kotoba-javi-lora-gguf): `Xin lỗi vì tàu điện bị trễ nên tôi sẽ đến muộn khoảng 15 phút.` → ごめんね、電車が遅れましたから、15分ほど遅れます。
- **`student_app`** (kotoba-javi-lora-gguf): `Ứng dụng từ điển này đọc được chữ tiếng Nhật trong ảnh rất tiện lợi.` → この辞書アプリは写しの日本語を読み取って、意味や使い方を教えてくれます。

### 8-Sentence Passage (`忘年会のお客様へ`, 11.56s)
1. `忘年会のお客様へ` → Kính gửi quý khách tham dự tiệc tất niên
2. `今年も一年、お疲れ様でした。` → Cuộc sống năm nay của quý khách đã vất vả nhiều rồi.
3. `辛かったことも、嫌な思い出も、来年まで持ち越さないでください。` → Những chuyện khó khăn hay những kỷ niệm không vui, xin quý khách đừng mang sang năm mới.
4. `全部忘れて帰ってください。` → Hãy quên hết tất cả rồi về nhé.
5. `ただし、お会計だけは忘れないでください。` → Tuy nhiên, quý khách đừng quên thanh toán hóa đơn nhé.
6. `去年、3人忘れました。` → Năm ngoái đã có 3 vị khách quên mất mình đấy.
7. `おかげで私は、去年の嫌な思い出を今年まで持ち越しています。` → Nhờ vậy mà tôi vẫn đang phải mang theo những kỷ niệm không vui của năm ngoái sang tận năm nay đây.
8. `店主` → Chủ quán
