# Kotoba Translation Evaluation Report

## Quantitative Metrics (Held-out Test Split, DB Cache Bypassed)

| Engine | Direction | Samples | BLEU | chrF++ | Defect Rate | Avg Latency |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `legacy` | JA→VI | 80 | **32.75** | **48.04** | 0.0% CJK leak | 558.9 ms/sent |
| `legacy` | VI→JA | 80 | **18.65** | **14.6** | 0.0% no-JP | 716.7 ms/sent |

## Qualitative Hard Cases — `legacy`

### JA → VI
- **`pro_drop`** (fugumt-vinai): `あまり気にせず話せる日本人として活用してください` → Hãy sử dụng nó như một người Nhật có thể nói mà không phải lo lắng quá nhiều
- **`polite_notice`** (fugumt-vinai): `ただし、お会計だけは忘れないでください。` → Tuy nhiên, xin đừng quên hóa đơn.
- **`reading_yan`** (fugumt-vinai): `ヤンさんのうちは町の中のべんりなところにあります。` → Ngôi nhà của Yan nằm ở vị trí thuận tiện trong thị trấn.
- **`business`** (fugumt-vinai): `お忙しいところ恐れ入りますが、ご確認のほどよろしくお願いいたします。` → Tôi e là anh sẽ bận, nhưng cảm ơn anh đã xác nhận.
- **`medicine`** (fugumt-vinai): `食後に1日3回、1錠ずつ水またはぬるま湯で服用してください。` → Uống ba lần một ngày sau khi ăn, mỗi lần một viên trong nước hoặc nước ấm.

### VI → JA
- **`casual_invite`** (nllb-200-ct2): `Hôm nay trời mát quá, tối nay chúng ta đi ăn ramen gần ga nhé?` → 今日は寒いので 駅近くのラーメンを食べましょうか?
- **`apology_late`** (nllb-200-ct2): `Xin lỗi vì tàu điện bị trễ nên tôi sẽ đến muộn khoảng 15 phút.` → 電車が遅れてるので15分遅れてきます。
- **`student_app`** (nllb-200-ct2): `Ứng dụng từ điển này đọc được chữ tiếng Nhật trong ảnh rất tiện lợi.` → この辞書アプリは写真の日本語の文字を読むのに便利です。

### 8-Sentence Passage (`忘年会のお客様へ`, 2.84s)
1. `忘年会のお客様へ` → Kính gửi quý khách hàng của Bữa tiệc cuối năm
2. `今年も一年、お疲れ様でした。` → Cảm ơn bạn đã làm việc chăm chỉ trong năm nay.
3. `辛かったことも、嫌な思い出も、来年まで持ち越さないでください。` → Đừng mang theo bất kỳ khó khăn hoặc ký ức tồi tệ nào cho đến năm sau.
4. `全部忘れて帰ってください。` → Xin hãy quên mọi thứ và về nhà đi.
5. `ただし、お会計だけは忘れないでください。` → Tuy nhiên, xin đừng quên hóa đơn.
6. `去年、3人忘れました。` → Năm ngoái tôi quên mất ba người.
7. `おかげで私は、去年の嫌な思い出を今年まで持ち越しています。` → Nhờ điều này, tôi đã mang theo những ký ức xấu của năm ngoái cho đến năm nay.
8. `店主` → chủ cửa hàng
