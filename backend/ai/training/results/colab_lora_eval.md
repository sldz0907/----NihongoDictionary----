# Kotoba Qwen3-1.7B QLoRA Evaluation (Colab T4, Before vs After)

Results reported directly from `Kotoba_Qwen3_1_7B_LoRA_Colab.ipynb` on Google Colab T4 GPU (80 held-out test pairs from `test_pairs.jsonl`).

| Model | Direction | Samples | BLEU | chrF++ | Defect Rate |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `before_finetune_qwen3_1.7b` | JA→VI | 80 | **4.55** | **15.33** | 38.75% CJK leak |
| `before_finetune_qwen3_1.7b` | VI→JA | 80 | **19.53** | **17.48** | 0.0% no-JP |
| `after_lora_qwen3_1.7b` | JA→VI | 80 | **28.06** | **44.36** | **0.0% CJK leak** |
| `after_lora_qwen3_1.7b` | VI→JA | 80 | **41.17** | **31.73** | **0.0% no-JP** |

## Qualitative Hard Cases (After LoRA)
- **JA→VI**: `あまり気にせず話せる日本人として活用してください` → Xin hãy cứ xem tôi như một người Nhật mà bạn có thể thoải mái trò chuyện mà không cần suy nghĩ.
- **JA→VI**: `ただし、お会計だけは忘れないでください。` → Tuy nhiên, xin quý khách đừng quên thanh toán hóa đơn nhé.
- **JA→VI**: `ヤンさんのうちは町の中のべんりなところにあります。` → Nhà của anh Yan nằm ở vị trí thuận tiện trong thị trấn.
- **VI→JA**: `Hôm nay trời mát quá, tối nay chúng ta đi ăn ramen gần ga nhé?` → 今日はとても涼しいですね。今夜、駅の近くのラーメン屋へ食べに行きませんか。
- **VI→JA**: `Xin lỗi vì tàu điện bị trễ nên tôi sẽ đến muộn khoảng 15 phút.` → 電車が遅延しているため、15分ほど遅れます。
