"""Seed comprehensive JLPT N5-N3 grammar points into PostgreSQL and sync grammar.json.

Preserves all 31 existing entries in src/features/language/grammar.json and adds
~105 essential N5, N4, N3, and polite/keigo patterns with SudachiPy lemma rules
and regex matchers.
"""

from __future__ import annotations

import json
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend" / "ai"))

from app.config import resolve_db_dsn

FRONTEND_GRAMMAR = ROOT / "src" / "features" / "language" / "grammar.json"
SEED_JSON = ROOT / "backend" / "data" / "grammar" / "grammar-seed.json"

EXISTING_LEMMA_RULES = {
    "masu": "aux:ます",
    "tai": "aux:たい",
    "kara": "kara_reason",
    "te-iru": "te_iru",
}

# Curated JLPT N5, N4, N3, and Kính ngữ grammar patterns
EXTRA_GRAMMAR = [
    # --- N5 Core Particles & Basic Structures ---
    {
        "id": "wa-topic",
        "level": "N5",
        "title": "〜は",
        "meaning": "Trợ từ chủ đề (về..., thì...)",
        "structure": "Danh từ + は + vị ngữ",
        "note": "Đánh dấu chủ đề câu. Khi làm trợ từ, は được đọc là wa.",
        "pattern": "(?<!で|に|て|へ|か)は(?![。！？!?、]|い$)",
        "lemmaRule": "particle:は",
        "examples": [
            ["私の名前はアンです。", "Tên tôi là An."],
            ["ヤンさんのうちは町のなかにあります。", "Nhà của Yang ở trong thị trấn."]
        ]
    },
    {
        "id": "ga-subject",
        "level": "N5",
        "title": "〜が",
        "meaning": "Trợ từ chủ ngữ",
        "structure": "Danh từ + が + vị ngữ",
        "note": "Nhấn mạnh chủ ngữ, giới thiệu thông tin mới hoặc dùng với động từ/tính từ chỉ sự tồn tại, sở thích, năng lực.",
        "pattern": "が(?=[^。！？!?])",
        "lemmaRule": "particle:が",
        "examples": [
            ["パンやがあります。", "Có tiệm bánh mì."],
            ["雨が降っています。", "Trời đang mưa."]
        ]
    },
    {
        "id": "wo-object",
        "level": "N5",
        "title": "〜を",
        "meaning": "Trợ từ tân ngữ trực tiếp",
        "structure": "Danh từ + を + ngoại động từ",
        "note": "Đánh dấu đối tượng chịu tác động của hành động. Đọc là o.",
        "pattern": "を(?=[^。！？!?])",
        "lemmaRule": "particle:を",
        "examples": [
            ["りょうりを作ります。", "Tôi nấu ăn."],
            ["きってを買います。", "Tôi mua tem."]
        ]
    },
    {
        "id": "no-possession",
        "level": "N5",
        "title": "〜の",
        "meaning": "Của, bổ nghĩa danh từ",
        "structure": "Danh từ 1 + の + Danh từ 2",
        "note": "Biểu thị sở hữu, vị trí, thuộc tính hoặc mối quan hệ giữa hai danh từ.",
        "pattern": "(?:[\u3040-\u30ff\u4e00-\u9fff])の(?:[\u3040-\u30ff\u4e00-\u9fff])",
        "lemmaRule": "no_join",
        "examples": [
            ["町の中のべんりなところ", "Nơi tiện lợi trong thị trấn."],
            ["ヤンさんの友だち", "Bạn của Yang."]
        ]
    },
    {
        "id": "ni-aru",
        "level": "N5",
        "title": "〜にある / 〜にあります",
        "meaning": "Có ở, nằm ở (đồ vật, địa điểm)",
        "structure": "Địa điểm + に + ある / あります",
        "note": "Dùng cho đồ vật, tòa nhà, cây cối không tự di chuyển. Người và động vật dùng いる.",
        "pattern": "に[^。！？!?]{0,12}(?:ある|あります|あった|ありました|ない|ありません)",
        "lemmaRule": "ni_aru",
        "examples": [
            ["となりにパンやがあります。", "Bên cạnh có tiệm bánh mì."],
            ["机の上に本があります。", "Trên bàn có quyển sách."]
        ]
    },
    {
        "id": "ni-iru",
        "level": "N5",
        "title": "〜にいる / 〜にいます",
        "meaning": "Có ở (người, động vật)",
        "structure": "Địa điểm + に + いる / います",
        "note": "Dùng cho sự tồn tại của người và động vật.",
        "pattern": "に[^。！？!?]{0,12}(?:いる|います|いた|いました|いない|いません)",
        "lemmaRule": "ni_iru",
        "examples": [
            ["教室に学生がいます。", "Trong lớp học có học sinh."],
            ["庭に猫がいます。", "Ngoài vườn có con mèo."]
        ]
    },
    {
        "id": "ga-aru",
        "level": "N5",
        "title": "〜がある / 〜があります",
        "meaning": "Có (đồ vật, sự việc)",
        "structure": "Danh từ + が + ある / あります",
        "note": "Biểu thị sự tồn tại hoặc sở hữu. Phủ định lịch sự là がありません.",
        "pattern": "が(?:ある|あります|ない|ありません|あった|ありました)",
        "lemmaRule": "ga_aru",
        "examples": [
            ["近くに病院があります。", "Gần đây có bệnh viện."],
            ["時間があまりありません。", "Tôi không có nhiều thời gian."]
        ]
    },
    {
        "id": "to-and",
        "level": "N5",
        "title": "〜と〜",
        "meaning": "Và, cùng với",
        "structure": "Danh từ 1 + と + Danh từ 2",
        "note": "Liệt kê đầy đủ các danh từ, hoặc chỉ người cùng thực hiện hành động.",
        "pattern": "(?<=[\u3040-\u30ff\u4e00-\u9fff])と(?=[\u3040-\u30ff\u4e00-\u9fff])",
        "lemmaRule": "particle:と",
        "examples": [
            ["くすりやとにくやもあります。", "Cũng có hiệu thuốc và cửa hàng thịt."],
            ["友だちと映画を見ます。", "Tôi xem phim cùng bạn."]
        ]
    },
    {
        "id": "mo-also",
        "level": "N5",
        "title": "〜も",
        "meaning": "Cũng",
        "structure": "Danh từ + も",
        "note": "Thay thế cho は, が, を khi nêu thêm đối tượng có cùng tính chất hoặc hành động.",
        "pattern": "(?<=[\u3040-\u30ff\u4e00-\u9fff])も(?=[あ-んぁ-ゖ一-龥、。！？]|$)",
        "lemmaRule": "particle:も",
        "examples": [
            ["ゆうびんきょくとびょういんもあります。", "Cũng có bưu điện và bệnh viện."],
            ["私も学生です。", "Tôi cũng là học sinh."]
        ]
    },
    {
        "id": "he-iku",
        "level": "N5",
        "title": "〜へ行く / 〜へ来る",
        "meaning": "Đi đến / đến (hướng di chuyển)",
        "structure": "Địa điểm + へ / に + 行く・来る・帰る",
        "note": "Trợ từ へ (đọc là e) nhấn mạnh hướng di chuyển tới địa điểm.",
        "pattern": "[へに](?:行|い|来|き|帰|かえ)(?:く|きます|って|った|る)",
        "lemmaRule": "he_iku",
        "examples": [
            ["ゆうびんきょくへ行きます。", "Tôi đi đến bưu điện."],
            ["友だちがうちへ来ます。", "Bạn tôi sẽ đến nhà."]
        ]
    },
    {
        "id": "ni-purpose",
        "level": "N5",
        "title": "〜に行く / 〜に来る",
        "meaning": "Đi / đến để làm gì",
        "structure": "Động từ thể ます bỏ ます / danh từ hành động + に + 行く・来る",
        "note": "Biểu thị mục đích của việc di chuyển.",
        "pattern": "に(?:行|い|来|き|帰|かえ)(?:く|きます|き|った|って|る)",
        "lemmaRule": "",
        "examples": [
            ["友だちがあそびに来ます。", "Bạn tôi sẽ đến chơi."],
            ["買いものに行きます。", "Tôi đi mua sắm."]
        ]
    },
    {
        "id": "de-place",
        "level": "N5",
        "title": "〜で (địa điểm / phương tiện)",
        "meaning": "Tại (nơi diễn ra hành động), bằng (phương tiện)",
        "structure": "Danh từ + で + động từ",
        "note": "Dùng で cho nơi xảy ra hành động, phương tiện giao thông hoặc công cụ thực hiện.",
        "pattern": "で(?=[^。！？!?])",
        "lemmaRule": "particle:で",
        "examples": [
            ["図書館で勉強します。", "Tôi học ở thư viện."],
            ["バスで会社へ行きます。", "Tôi đi công ty bằng xe buýt."]
        ]
    },
    {
        "id": "te-form",
        "level": "N5",
        "title": "〜て形",
        "meaning": "Liên kết hành động, trạng thái (và, rồi)",
        "structure": "Động từ thể て + mệnh đề tiếp theo",
        "note": "Dùng để nối liên tiếp các hành động theo thứ tự thời gian, hoặc làm nền cho các mẫu 〜てください, 〜ている, 〜てもいい.",
        "pattern": "(?:って|いて|いで|して|んで|べて|めて|れて|きて|ぎて)、",
        "lemmaRule": "te_form",
        "examples": [
            ["ゆうびんきょくへ行って、きってを買います。", "Tôi đi tới bưu điện rồi mua tem."],
            ["朝ご飯を食べて、学校へ行きます。", "Tôi ăn sáng rồi đi học."]
        ]
    },
    {
        "id": "mashou",
        "level": "N5",
        "title": "〜ましょう / 〜ましょうか",
        "meaning": "Hãy cùng làm..., tôi làm giúp nhé?",
        "structure": "Thân động từ thể ます + ましょう(か)",
        "note": "〜ましょう dùng để rủ rê cùng làm; 〜ましょうか dùng để đề nghị giúp đỡ hoặc gợi ý.",
        "pattern": "ましょう(?:か)?",
        "lemmaRule": "mashou",
        "examples": [
            ["天気がいいから散歩しましょう。", "Vì trời đẹp nên chúng ta hãy đi dạo nhé."],
            ["荷物を持ちましょうか。", "Tôi xách hành lý giúp bạn nhé?"]
        ]
    },
    {
        "id": "masenka",
        "level": "N5",
        "title": "〜ませんか",
        "meaning": "Cùng làm... nhé? (lời mời lịch sự)",
        "structure": "Thân động từ thể ます + ませんか",
        "note": "Cách mời lịch sự hơn 〜ましょう, tôn trọng sự lựa chọn của người nghe.",
        "pattern": "ませんか(?=$|[。！？!?、，,\\s」』])",
        "lemmaRule": "",
        "examples": [
            ["いっしょにお茶を飲みませんか。", "Bạn có muốn uống trà cùng tôi không?"],
            ["週末に映画を見ませんか。", "Cuối tuần đi xem phim nhé?"]
        ]
    },
    {
        "id": "deshita",
        "level": "N5",
        "title": "〜でした",
        "meaning": "Đã là (quá khứ lịch sự)",
        "structure": "Danh từ / tính từ な + でした",
        "note": "Quá khứ lịch sự của です. Phủ định quá khứ là ではありませんでした / じゃありませんでした.",
        "pattern": "でした(?:か|ね|よ)?(?=$|[。！？!?、，,])",
        "lemmaRule": "",
        "examples": [
            ["昨日は雨でした。", "Hôm qua trời mưa."],
            ["テストはかんたんでした。", "Bài kiểm tra đã rất dễ."]
        ]
    },
    {
        "id": "na-adjective",
        "level": "N5",
        "title": "Tính từ な + Danh từ",
        "meaning": "Tính từ đuôi な bổ nghĩa danh từ",
        "structure": "Tính từ な + な + Danh từ",
        "note": "Khi đứng trước danh từ, tính từ な phải thêm な (ví dụ: べんりなところ, きれいな部屋).",
        "pattern": "(?:べんり|便利|きれい|しずか|静か|にぎやか|ゆうめい|有名|げんき|元気|すき|好き|きらい|嫌い|じょうず|上手|へた|下手|ひま|暇|だいじょうぶ|大丈夫|しんせつ|親切|たいせつ|大切|かんたん|簡単|ていねい|丁寧)な",
        "lemmaRule": "",
        "examples": [
            ["べんりなところにあります。", "Ở một nơi tiện lợi."],
            ["しずかなカフェで話します。", "Tôi nói chuyện ở quán cà phê yên tĩnh."]
        ]
    },
    {
        "id": "kara-made",
        "level": "N5",
        "title": "〜から〜まで",
        "meaning": "Từ ... đến ...",
        "structure": "Thời gian/địa điểm + から + Thời gian/địa điểm + まで",
        "note": "Diễn tả phạm vi thời gian hoặc khoảng cách không gian.",
        "pattern": "から[^。！？!?]{1,20}まで",
        "lemmaRule": "",
        "examples": [
            ["9時から5時まで働きます。", "Tôi làm việc từ 9 giờ đến 5 giờ."],
            ["ここから駅まで歩きます。", "Tôi đi bộ từ đây tới nhà ga."]
        ]
    },
    {
        "id": "ya-nado",
        "level": "N5",
        "title": "〜や〜(など)",
        "meaning": "Như là ... và ... (liệt kê không đầy đủ)",
        "structure": "Danh từ 1 + や + Danh từ 2 (+ など)",
        "note": "Khác với と, や chỉ nêu một vài ví dụ tiêu biểu trong nhiều thứ.",
        "pattern": "や[^。！？!?]{1,20}など",
        "lemmaRule": "",
        "examples": [
            ["机の上に本やペンなどがあります。", "Trên bàn có sách, bút và các thứ khác."],
            ["りんごやバナナを買いました。", "Tôi đã mua táo, chuối..."]
        ]
    },
    {
        "id": "ka-choice",
        "level": "N5",
        "title": "〜か〜",
        "meaning": "Hoặc, hay là",
        "structure": "Danh từ 1 + か + Danh từ 2",
        "note": "Biểu thị sự lựa chọn giữa các đối tượng.",
        "pattern": "",
        "lemmaRule": "particle:か",
        "examples": [
            ["コーヒーか紅茶を飲みます。", "Tôi uống cà phê hoặc hồng trà."],
            ["土曜日か日曜日に行きます。", "Tôi sẽ đi vào thứ bảy hoặc chủ nhật."]
        ]
    },
    {
        "id": "ga-but-n5",
        "level": "N5",
        "title": "〜が、〜",
        "meaning": "Nhưng, tuy nhiên",
        "structure": "Mệnh đề 1 + が、+ Mệnh đề 2",
        "note": "Nối hai mệnh đề tương phản hoặc mở đầu câu lịch sự.",
        "pattern": "(?:です|ます|ました|ません|でした)が[、，,]",
        "lemmaRule": "",
        "examples": [
            ["日本語は難しいですが、おもしろいです。", "Tiếng Nhật khó nhưng thú vị."],
            ["すみませんが、駅はどこですか。", "Xin lỗi nhưng nhà ga ở đâu ạ?"]
        ]
    },
    {
        "id": "demo-however",
        "level": "N5",
        "title": "でも",
        "meaning": "Nhưng, tuy vậy",
        "structure": "Câu 1。でも、Câu 2。",
        "note": "Đứng đầu câu sau để nêu ý trái ngược với câu trước.",
        "pattern": "(?:^|[。！？!?\\s])でも[、，,]",
        "lemmaRule": "",
        "examples": [
            ["この店は高いです。でも、おいしいです。", "Quán này đắt. Nhưng rất ngon."],
            ["雨でした。でも、出かけました。", "Trời mưa. Nhưng tôi vẫn ra ngoài."]
        ]
    },
    {
        "id": "dakara",
        "level": "N5",
        "title": "だから / ですから",
        "meaning": "Vì vậy, cho nên",
        "structure": "Nguyên nhân。だから、kết quả。",
        "note": "Liên từ nối hai câu mang quan hệ nguyên nhân – kết quả. ですから lịch sự hơn.",
        "pattern": "(?:だから|ですから)[、，,]",
        "lemmaRule": "",
        "examples": [
            ["今日は寒いです。だから、コートを着ます。", "Hôm nay lạnh. Vì vậy tôi mặc áo khoác."],
            ["熱があります。ですから、休みます。", "Tôi bị sốt. Vì vậy tôi xin nghỉ."]
        ]
    },
    {
        "id": "sorekara",
        "level": "N5",
        "title": "それから",
        "meaning": "Sau đó, ngoài ra",
        "structure": "Câu 1。それから、Câu 2。",
        "note": "Dùng để kể tiếp hành động xảy ra sau đó hoặc bổ sung thông tin.",
        "pattern": "それから",
        "lemmaRule": "",
        "examples": [
            ["買いものにでかけます。それから、きってを買います。", "Tôi đi mua sắm. Sau đó tôi mua tem."],
            ["朝ごはんを食べました。それから、勉強しました。", "Tôi đã ăn sáng. Sau đó tôi học bài."]
        ]
    },
    {
        "id": "dake",
        "level": "N5",
        "title": "〜だけ",
        "meaning": "Chỉ",
        "structure": "Danh từ / số lượng + だけ",
        "note": "Giới hạn số lượng hoặc phạm vi.",
        "pattern": "(?<=[\u3040-\u30ff\u4e00-\u9fff0-9０-９])だけ",
        "lemmaRule": "particle:だけ",
        "examples": [
            ["一つだけ買いました。", "Tôi chỉ mua một cái."],
            ["少しだけ日本語がわかります。", "Tôi chỉ hiểu một chút tiếng Nhật."]
        ]
    },
    {
        "id": "suki-kirai",
        "level": "N5",
        "title": "〜が好き / 〜が嫌い",
        "meaning": "Thích / ghét",
        "structure": "Danh từ + が + 好き(だ) / 嫌い(だ)",
        "note": "Đối tượng của cảm xúc đi với trợ từ が, không phải を.",
        "pattern": "が(?:好|す)き|が(?:嫌|きら)い",
        "lemmaRule": "",
        "examples": [
            ["日本のりょうりが好きです。", "Tôi thích món ăn Nhật Bản."],
            ["辛い食べ物が嫌いです。", "Tôi ghét đồ ăn cay."]
        ]
    },
    {
        "id": "jouzu-heta",
        "level": "N5",
        "title": "〜が上手 / 〜が下手",
        "meaning": "Giỏi / kém về việc gì",
        "structure": "Danh từ + が + 上手(だ) / 下手(だ)",
        "note": "Đối tượng năng lực đi với trợ từ が. Với bản thân thường dùng 得意/苦手 thay cho 上手.",
        "pattern": "が(?:上手|じょうず|下手|へた|得意|とくい|苦手|にがて)",
        "lemmaRule": "",
        "examples": [
            ["田中さんはピアノが上手です。", "Anh Tanaka chơi piano giỏi."],
            ["私は絵が下手です。", "Tôi vẽ kém."]
        ]
    },
    {
        "id": "ga-hoshii",
        "level": "N5",
        "title": "〜が欲しい",
        "meaning": "Muốn có (một vật gì đó)",
        "structure": "Danh từ + が + 欲しい(です)",
        "note": "Dùng cho mong muốn sở hữu đồ vật. Mong muốn hành động dùng 〜たい.",
        "pattern": "が(?:欲|ほ)しい",
        "lemmaRule": "",
        "examples": [
            ["新しいパソコンが欲しいです。", "Tôi muốn có máy tính mới."],
            ["静かな時間が欲しい。", "Tôi muốn có thời gian yên tĩnh."]
        ]
    },
    {
        "id": "yori-hou",
        "level": "N5",
        "title": "AはBより〜 / AよりBのほうが〜",
        "meaning": "So sánh hơn (A hơn B)",
        "structure": "A は B より + tính từ / B より A のほうが + tính từ",
        "note": "Dùng để so sánh hai đối tượng.",
        "pattern": "より[^。！？!?]{1,25}(?:ほう|方)が",
        "lemmaRule": "",
        "examples": [
            ["夏より冬のほうが好きです。", "Tôi thích mùa đông hơn mùa hè."],
            ["バスより電車のほうが早いです。", "Tàu điện nhanh hơn xe buýt."]
        ]
    },
    {
        "id": "ichiban",
        "level": "N5",
        "title": "〜の中で〜が一番〜",
        "meaning": "Nhất trong số...",
        "structure": "Phạm vi + の中で + Đối tượng + が + 一番 + tính từ",
        "note": "So sánh nhất trong một phạm vi hoặc nhóm.",
        "pattern": "(?:一番|いちばん)",
        "lemmaRule": "",
        "examples": [
            ["季節の中で春が一番好きです。", "Trong các mùa tôi thích mùa xuân nhất."],
            ["クラスでアンさんが一番背が高いです。", "Trong lớp An cao nhất."]
        ]
    },
    {
        "id": "naru",
        "level": "N5",
        "title": "〜になる / 〜くなる",
        "meaning": "Trở nên, trở thành",
        "structure": "Danh từ / tính từ な + になる; Tính từ い bỏ い + くなる",
        "note": "Biểu thị sự thay đổi trạng thái.",
        "pattern": "(?:に|く)(?:な(?:る|ります|った|りました|らない))",
        "lemmaRule": "",
        "examples": [
            ["春になって、暖かくなりました。", "Sang xuân trời trở nên ấm áp hơn."],
            ["将来、先生になりたいです。", "Tương lai tôi muốn trở thành giáo viên."]
        ]
    },
    {
        "id": "ni-suru-n5",
        "level": "N5",
        "title": "〜にする",
        "meaning": "Chọn, quyết định chọn",
        "structure": "Danh từ + にする / にします",
        "note": "Thường dùng khi gọi món ăn hoặc quyết định lựa chọn.",
        "pattern": "に(?:する|します|した|しました)",
        "lemmaRule": "",
        "examples": [
            ["コーヒーにします。", "Tôi chọn cà phê."],
            ["会議は明日にします。", "Cuộc họp sẽ dời sang ngày mai."]
        ]
    },
    {
        "id": "nakute-mo-n5",
        "level": "N5",
        "title": "〜かどうかわかりません",
        "meaning": "Không biết có... hay không",
        "structure": "Mệnh đề thể thường + かどうか",
        "note": "Lồng câu hỏi có/không vào trong câu lớn hơn.",
        "pattern": "かどうか",
        "lemmaRule": "",
        "examples": [
            ["明日雨が降るかどうかわかりません。", "Tôi không biết ngày mai trời có mưa không."],
            ["行くかどうかまだ決めていません。", "Tôi vẫn chưa quyết định có đi hay không."]
        ]
    },
    {
        "id": "deshou",
        "level": "N5",
        "title": "〜でしょう / 〜だろう",
        "meaning": "Chắc là, có lẽ là",
        "structure": "Mệnh đề thể thường + でしょう (danh từ/tính từ な bỏ だ)",
        "note": "Phỏng đoán dựa trên căn cứ. Với ngữ điệu lên giọng còn dùng để xác nhận.",
        "pattern": "(?:でしょう|だろう)(?:か)?(?=$|[。！？!?])",
        "lemmaRule": "",
        "examples": [
            ["明日は晴れるでしょう。", "Ngày mai chắc trời sẽ nắng."],
            ["これは便利でしょう。", "Cái này chắc tiện lắm nhỉ."]
        ]
    },
    {
        "id": "koto-nominalizer",
        "level": "N5",
        "title": "〜こと / 〜の (danh từ hóa)",
        "meaning": "Việc làm gì...",
        "structure": "Động từ thể từ điển + こと / の",
        "note": "Biến một cụm động từ thành danh từ để làm chủ ngữ hoặc tân ngữ.",
        "pattern": "(?:趣味は|しゅみは)[^。！？!?]{1,25}ことです",
        "lemmaRule": "",
        "examples": [
            ["私の趣味は本を読むことです。", "Sở thích của tôi là đọc sách."],
            ["日本語を話すのは楽しいです。", "Nói tiếng Nhật thật vui."]
        ]
    },
    {
        "id": "ne-yo",
        "level": "N5",
        "title": "〜ね / 〜よ",
        "meaning": "Nhỉ, nhé (ね) / đấy, nhé (よ)",
        "structure": "Cuối câu + ね / よ",
        "note": "ね tìm kiếm sự đồng tình; よ nhấn mạnh thông tin mới cho người nghe.",
        "pattern": "(?:です|ます|ました|でした|ない|いい)[ねよ](?=$|[。！？!?])",
        "lemmaRule": "",
        "examples": [
            ["今日はいい天気ですね。", "Hôm nay thời tiết đẹp nhỉ."],
            ["このパンはおいしいですよ。", "Bánh mì này ngon lắm đấy."]
        ]
    },
    {
        "id": "amari-nai",
        "level": "N5",
        "title": "あまり〜ない",
        "meaning": "Không ... lắm",
        "structure": "あまり + động từ/tính từ phủ định",
        "note": "Giảm nhẹ mức độ phủ định.",
        "pattern": "あまり[^。！？!?]{1,20}(?:ない|ません|なかった|ませんでした)",
        "lemmaRule": "",
        "examples": [
            ["今日はあまり寒くないです。", "Hôm nay không lạnh lắm."],
            ["テレビをあまり見ません。", "Tôi không xem tivi nhiều lắm."]
        ]
    },
    {
        "id": "zenzen-nai",
        "level": "N5",
        "title": "ぜんぜん〜ない",
        "meaning": "Hoàn toàn không",
        "structure": "ぜんぜん + động từ/tính từ phủ định",
        "note": "Phủ định hoàn toàn mức độ.",
        "pattern": "(?:ぜんぜん|全然)[^。！？!?]{1,20}(?:ない|ません|なかった|ませんでした)",
        "lemmaRule": "",
        "examples": [
            ["ぜんぜんわかりません。", "Tôi hoàn toàn không hiểu."],
            ["昨日は全然寝られませんでした。", "Hôm qua tôi hoàn toàn không ngủ được."]
        ]
    },
    {
        "id": "mou-mashita",
        "level": "N5",
        "title": "もう〜ました",
        "meaning": "Đã ... rồi",
        "structure": "もう + động từ quá khứ",
        "note": "Biểu thị hành động đã hoàn thành tính đến hiện tại.",
        "pattern": "もう[^。！？!?]{1,20}(?:ました|た)",
        "lemmaRule": "",
        "examples": [
            ["もう昼ご飯を食べました。", "Tôi đã ăn trưa rồi."],
            ["宿題はもう終わりましたか。", "Bạn đã làm xong bài tập chưa?"]
        ]
    },
    {
        "id": "mada-teimasen",
        "level": "N5",
        "title": "まだ〜ていません",
        "meaning": "Vẫn chưa",
        "structure": "まだ + động từ thể て + いません",
        "note": "Trạng thái hành động chưa xảy ra hoặc chưa hoàn thành.",
        "pattern": "まだ[^。！？!?]{1,25}[てで]い(?:ません|ない)",
        "lemmaRule": "",
        "examples": [
            ["まだ食べていません。", "Tôi vẫn chưa ăn."],
            ["レポートはまだ終わっていません。", "Báo cáo vẫn chưa xong."]
        ]
    },
    {
        "id": "mo-nai-n5",
        "level": "N5",
        "title": "〜も〜ない (phủ định toàn bộ)",
        "meaning": "Cũng không..., chẳng... nào",
        "structure": "Từ để hỏi (何/誰/どこ) + も + phủ định",
        "note": "何も...ない (không có gì), 誰も...ない (không ai), どこも...ない (không đâu cả).",
        "pattern": "(?:何|なに|誰|だれ|どこ)も[^。！？!?]{1,20}(?:ない|ません)",
        "lemmaRule": "",
        "examples": [
            ["何も食べませんでした。", "Tôi đã không ăn gì cả."],
            ["日曜日はどこも行きません。", "Chủ nhật tôi không đi đâu cả."]
        ]
    },
    {
        "id": "ikaga-desuka",
        "level": "N5",
        "title": "〜はいかがですか",
        "meaning": "...thì sao ạ? (lời mời lịch sự)",
        "structure": "Danh từ + はいかがですか",
        "note": "Cách hỏi ý kiến hoặc mời lịch sự hơn 〜はどうですか.",
        "pattern": "いかがですか",
        "lemmaRule": "",
        "examples": [
            ["お茶はいかがですか。", "Bạn dùng trà nhé?"],
            ["新しい仕事はいかがですか。", "Công việc mới thế nào ạ?"]
        ]
    },
    {
        "id": "donna",
        "level": "N5",
        "title": "どんな + Danh từ",
        "meaning": "...như thế nào, loại nào",
        "structure": "どんな + Danh từ",
        "note": "Hỏi tính chất hoặc loại của danh từ.",
        "pattern": "どんな",
        "lemmaRule": "",
        "examples": [
            ["どんな食べ物が好きですか。", "Bạn thích loại đồ ăn nào?"],
            ["京都はどんな町ですか。", "Kyoto là thành phố như thế nào?"]
        ]
    },
    {
        "id": "toki",
        "level": "N5",
        "title": "〜とき / 〜時",
        "meaning": "Khi, lúc",
        "structure": "Động từ / tính từ / danh từ + の + とき",
        "note": "Thể từ điển + とき là lúc sắp làm hoặc đang làm; thể た + とき là sau khi làm xong.",
        "pattern": "(?:[うくぐすつぬぶむるたがない]|の)(?:とき|時)",
        "lemmaRule": "",
        "examples": [
            ["日本へ行くとき、カメラを買いました。", "Khi đi Nhật, tôi đã mua máy ảnh."],
            ["ひまなとき、本を読みます。", "Lúc rảnh tôi đọc sách."]
        ]
    },
    {
        "id": "kata",
        "level": "N5",
        "title": "〜方 (かた)",
        "meaning": "Cách làm gì",
        "structure": "Thân động từ thể ます + 方",
        "note": "Biến động từ thành danh từ chỉ phương pháp thực hiện.",
        "pattern": "(?:読み|書き|使い|作り|行き|食べ|見|話し|学び)方",
        "lemmaRule": "",
        "examples": [
            ["この漢字の読み方を教えてください。", "Hãy chỉ cho tôi cách đọc chữ Hán này."],
            ["すしの作り方がわかりません。", "Tôi không biết cách làm sushi."]
        ]
    },

    # --- N4 Essential Grammar ---
    {
        "id": "te-miru",
        "level": "N4",
        "title": "〜てみる",
        "meaning": "Thử làm gì",
        "structure": "Động từ thể て + みる",
        "note": "Diễn tả hành động thử nghiệm để xem kết quả.",
        "pattern": "[てで](?:み|見)(?:る|ます|た|ました|て|ない)",
        "lemmaRule": "te_miru",
        "examples": [
            ["日本のりょうりを作ってみました。", "Tôi đã thử nấu món Nhật."],
            ["この靴をはいてみてもいいですか。", "Tôi thử đi đôi giày này được không?"]
        ]
    },
    {
        "id": "te-shimau",
        "level": "N4",
        "title": "〜てしまう",
        "meaning": "Lỡ làm mất, làm xong hẳn",
        "structure": "Động từ thể て + しまう (khẩu ngữ: 〜ちゃう / 〜じゃう)",
        "note": "Vừa mang nghĩa hoàn tất hành động vừa thường hàm ý nuối tiếc.",
        "pattern": "[てで]しま(?:う|います|った|いました|って)|[ちじ]ゃ(?:う|った|います)",
        "lemmaRule": "",
        "examples": [
            ["財布を忘れてしまいました。", "Tôi lỡ quên ví mất rồi."],
            ["本を全部読んでしまいました。", "Tôi đã đọc hết cả quyển sách."]
        ]
    },
    {
        "id": "te-oku",
        "level": "N4",
        "title": "〜ておく",
        "meaning": "Làm sẵn, chuẩn bị trước",
        "structure": "Động từ thể て + おく (khẩu ngữ: 〜とく)",
        "note": "Chuẩn bị trước cho một mục đích ở tương lai hoặc giữ nguyên trạng thái.",
        "pattern": "[てで]お(?:く|きます|いた|きました|いて)|[とど]く",
        "lemmaRule": "",
        "examples": [
            ["旅行の前にホテルを予約しておきます。", "Tôi đặt trước khách sạn trước chuyến du lịch."],
            ["窓を開けておいてください。", "Hãy để mở cửa sổ nhé."]
        ]
    },
    {
        "id": "te-aru",
        "level": "N4",
        "title": "〜てある",
        "meaning": "Có sẵn, được làm sẵn (kết quả có chủ đích)",
        "structure": "Danh từ + が + ngoại động từ thể て + ある",
        "note": "Nhấn mạnh trạng thái kết quả do ai đó cố ý thực hiện từ trước.",
        "pattern": "[てで]あ(?:る|ります|った|りました)",
        "lemmaRule": "",
        "examples": [
            ["壁にカレンダーが掛けてあります。", "Trên tường có treo sẵn lịch."],
            ["机の上に資料が置いてあります。", "Trên bàn có đặt sẵn tài liệu."]
        ]
    },
    {
        "id": "te-iku-kuru",
        "level": "N4",
        "title": "〜ていく / 〜てくる",
        "meaning": "Tiếp tục thay đổi (dần đi / dần đến)",
        "structure": "Động từ thể て + いく / くる",
        "note": "〜てくる diễn tả thay đổi từ quá khứ đến hiện tại; 〜ていく từ hiện tại sang tương lai.",
        "pattern": "[てで](?:い|行|く|来)(?:く|くる|きます|きた|きました|って)",
        "lemmaRule": "te_iku_kuru",
        "examples": [
            ["だんだん暖かくなってきました。", "Trời đã dần trở nên ấm áp."],
            ["これからも日本語を勉強していきます。", "Từ giờ tôi vẫn sẽ tiếp tục học tiếng Nhật."]
        ]
    },
    {
        "id": "te-ageru-kureru-morau",
        "level": "N4",
        "title": "〜てあげる / 〜てくれる / 〜てもらう",
        "meaning": "Làm giúp / được ai làm giúp",
        "structure": "Động từ thể て + あげる・くれる・もらう",
        "note": "Diễn tả hành vi cho – nhận ân huệ: あげる (tôi làm cho người khác), くれる (người khác làm cho tôi), もらう (tôi nhờ/được ai làm cho).",
        "pattern": "[てで](?:あげ|くれ|もら)(?:る|ます|た|ました|て)",
        "lemmaRule": "",
        "examples": [
            ["友だちが日本語を教えてくれました。", "Bạn tôi đã dạy tiếng Nhật cho tôi."],
            ["母に料理を作ってもらいました。", "Tôi được mẹ nấu cơm cho."]
        ]
    },
    {
        "id": "te-sumimasen",
        "level": "N4",
        "title": "〜てすみません / 〜てありがとうございます",
        "meaning": "Xin lỗi / cảm ơn vì đã...",
        "structure": "Động từ / tính từ thể て + すみません・ありがとう",
        "note": "Thể て nêu lý do cho lời xin lỗi, cảm ơn hoặc cảm xúc.",
        "pattern": "[てで](?:すみません|ごめんなさい|ありがとう|うれしい|かなしい|よかった)",
        "lemmaRule": "",
        "examples": [
            ["遅れてすみません。", "Xin lỗi vì tôi đến muộn."],
            ["来てくれてありがとう。", "Cảm ơn vì bạn đã đến."]
        ]
    },
    {
        "id": "tara-cond",
        "level": "N4",
        "title": "〜たら",
        "meaning": "Nếu, sau khi",
        "structure": "Động từ / tính từ thể た + ら",
        "note": "Câu điều kiện linh hoạt nhất trong tiếng Nhật, dùng được cả với câu mệnh lệnh, rủ rê hoặc kể việc đã xảy ra.",
        "pattern": "[ただ]ら[、，,]",
        "lemmaRule": "",
        "examples": [
            ["雨が降ったら、家にいます。", "Nếu trời mưa tôi sẽ ở nhà."],
            ["家に着いたら、連絡してください。", "Khi về đến nhà hãy liên lạc nhé."]
        ]
    },
    {
        "id": "ba-cond",
        "level": "N4",
        "title": "〜ば",
        "meaning": "Nếu ... thì ...",
        "structure": "Động từ đổi đuôi う→えば; Tính từ い→ければ",
        "note": "Nhấn mạnh điều kiện cần thiết để xảy ra kết quả.",
        "pattern": "(?:[えけげせてねべめれ]ば|ければ)[、，,]",
        "lemmaRule": "",
        "examples": [
            ["安ければ買います。", "Nếu rẻ thì tôi sẽ mua."],
            ["練習すれば上手になります。", "Nếu luyện tập thì sẽ giỏi lên."]
        ]
    },
    {
        "id": "nara-cond",
        "level": "N4",
        "title": "〜なら",
        "meaning": "Nếu là..., nếu nói về...",
        "structure": "Danh từ / mệnh đề thể thường + なら",
        "note": "Đưa ra lời khuyên hoặc phản hồi dựa trên thông tin người nghe vừa nêu.",
        "pattern": "なら[、，,]",
        "lemmaRule": "",
        "examples": [
            ["京都へ行くなら、春がいいですよ。", "Nếu đi Kyoto thì mùa xuân đẹp lắm."],
            ["時間があるなら、手伝ってください。", "Nếu có thời gian thì giúp tôi nhé."]
        ]
    },
    {
        "id": "temo-even-if",
        "level": "N4",
        "title": "〜ても / 〜でも",
        "meaning": "Dù ... đi nữa cũng ...",
        "structure": "Động từ thể て + も / tính từ い→くても / danh từ + でも",
        "note": "Diễn tả điều kiện giả định nghịch đảo.",
        "pattern": "(?:ても|でも|くても)[^。！？!?]{1,30}",
        "lemmaRule": "",
        "examples": [
            ["雨が降っても出かけます。", "Dù trời mưa tôi vẫn ra ngoài."],
            ["安くても買いません。", "Dù rẻ tôi cũng không mua."]
        ]
    },
    {
        "id": "sugiru",
        "level": "N4",
        "title": "〜すぎる",
        "meaning": "Quá ... (vượt mức bình thường)",
        "structure": "Thân động từ thể ます / gốc tính từ + すぎる",
        "note": "Thường mang sắc thái vượt quá giới hạn tốt.",
        "pattern": "すぎ(?:る|ます|た|ました|て|ない)",
        "lemmaRule": "",
        "examples": [
            ["昨日食べすぎました。", "Hôm qua tôi đã ăn quá nhiều."],
            ["この部屋は広すぎます。", "Phòng này rộng quá."]
        ]
    },
    {
        "id": "yasui-nikui",
        "level": "N4",
        "title": "〜やすい / 〜にくい",
        "meaning": "Dễ làm / khó làm",
        "structure": "Thân động từ thể ます + やすい / にくい",
        "note": "Sau khi ghép trở thành tính từ đuôi い.",
        "pattern": "(?:やすい|にくい|やすく|にくく|やすかった|にくかった)",
        "lemmaRule": "",
        "examples": [
            ["このペンは書きやすいです。", "Cây bút này dễ viết."],
            ["この説明は分かりにくいです。", "Giải thích này khó hiểu."]
        ]
    },
    {
        "id": "koto-ni-suru",
        "level": "N4",
        "title": "〜ことにする",
        "meaning": "Quyết định làm gì (chủ quan)",
        "structure": "Động từ thể từ điển / thể ない + ことにする",
        "note": "Diễn tả quyết định cá nhân. Dạng 〜ことにしている là thói quen tự đặt ra.",
        "pattern": "ことに(?:する|します|した|しました|している|しています)",
        "lemmaRule": "",
        "examples": [
            ["毎日運動することにしました。", "Tôi đã quyết định tập thể dục mỗi ngày."],
            ["夜遅く食べないようにしています。", "Tôi đang cố gắng không ăn khuya."]
        ]
    },
    {
        "id": "koto-ni-naru",
        "level": "N4",
        "title": "〜ことになる",
        "meaning": "Được quyết định là (khách quan)",
        "structure": "Động từ thể từ điển / thể ない + ことになる",
        "note": "Quyết định đến từ hoàn cảnh, công ty hoặc quy định bên ngoài.",
        "pattern": "ことに(?:なる|なります|なった|なりました)",
        "lemmaRule": "",
        "examples": [
            ["来月東京へ転勤することになりました。", "Tôi được quyết định chuyển công tác tới Tokyo tháng sau."],
            ["ここで会議をすることになった。", "Cuộc họp đã được định là tổ chức ở đây."]
        ]
    },
    {
        "id": "you-ni-naru",
        "level": "N4",
        "title": "〜ようになる",
        "meaning": "Trở nên có thể / bắt đầu thành thói quen",
        "structure": "Động từ thể từ điển / thể khả năng / ない + ようになる",
        "note": "Chỉ sự thay đổi năng lực hoặc thói quen theo thời gian.",
        "pattern": "ように(?:なる|なります|なった|なりました)",
        "lemmaRule": "",
        "examples": [
            ["日本語が話せるようになりました。", "Tôi đã trở nên nói được tiếng Nhật."],
            ["毎日新聞を読むようになった。", "Tôi đã bắt đầu đọc báo mỗi ngày."]
        ]
    },
    {
        "id": "you-ni-suru",
        "level": "N4",
        "title": "〜ようにする",
        "meaning": "Cố gắng làm / chú ý để làm gì",
        "structure": "Động từ thể từ điển / thể ない + ようにする",
        "note": "Nhấn mạnh nỗ lực duy trì một thói quen hoặc hành vi tốt.",
        "pattern": "ように(?:する|します|した|しました|している|してください)",
        "lemmaRule": "",
        "examples": [
            ["野菜をたくさん食べるようにしています。", "Tôi đang cố gắng ăn nhiều rau."],
            ["遅れないようにしてください。", "Hãy cố gắng đừng đến muộn nhé."]
        ]
    },
    {
        "id": "tame-ni",
        "level": "N4",
        "title": "〜ために",
        "meaning": "Để (mục đích), vì (nguyên nhân)",
        "structure": "Động từ thể từ điển / danh từ + の + ために",
        "note": "Chủ ngữ hai vế thường giống nhau khi diễn tả mục đích có chủ đích.",
        "pattern": "ために",
        "lemmaRule": "",
        "examples": [
            ["日本へ行くために貯金しています。", "Tôi đang tiết kiệm tiền để đi Nhật."],
            ["家族のために一生懸命働きます。", "Tôi làm việc chăm chỉ vì gia đình."]
        ]
    },
    {
        "id": "you-ni-purpose",
        "level": "N4",
        "title": "〜ように (để đạt được)",
        "meaning": "Để mà (mục đích khách quan)",
        "structure": "Động từ khả năng / ない + ように",
        "note": "Khác với ために, ように thường đi với động từ khả năng, tự động từ hoặc phủ định.",
        "pattern": "(?:ない|できる|わかる|聞こえる|見える|忘れない)ように",
        "lemmaRule": "",
        "examples": [
            ["聞こえるように大きな声で話してください。", "Hãy nói to để mọi người nghe được."],
            ["忘れないようにメモします。", "Tôi ghi chú lại để không quên."]
        ]
    },
    {
        "id": "kamo-shirenai",
        "level": "N4",
        "title": "〜かもしれない",
        "meaning": "Có lẽ, có thể là",
        "structure": "Mệnh đề thể thường + かもしれない",
        "note": "Mức độ chắc chắn thấp hơn でしょう (khoảng 50%).",
        "pattern": "かもしれ(?:ない|ません|なかった)",
        "lemmaRule": "",
        "examples": [
            ["今日は雨が降るかもしれません。", "Hôm nay có thể trời sẽ mưa."],
            ["電車が遅れるかもしれません。", "Tàu có thể sẽ đến muộn."]
        ]
    },
    {
        "id": "hazu",
        "level": "N4",
        "title": "〜はずだ",
        "meaning": "Chắc chắn là, theo lý là",
        "structure": "Mệnh đề thể thường / danh từ の / tính từ な + はずだ",
        "note": "Suy luận có căn cứ logic hoặc dựa trên lịch trình.",
        "pattern": "はず(?:だ|です|がない|がありません|だった)",
        "lemmaRule": "",
        "examples": [
            ["彼はもう駅に着いているはずです。", "Theo lý anh ấy hẳn đã đến ga rồi."],
            ["こんな簡単な問題、できないはずがない。", "Bài dễ thế này không thể nào không làm được."]
        ]
    },
    {
        "id": "sou-da-hearsay",
        "level": "N4",
        "title": "〜そうだ (nghe nói)",
        "meaning": "Nghe nói rằng",
        "structure": "Mệnh đề thể thường + そうだ / そうです",
        "note": "Truyền đạt lại thông tin từ nguồn khác (không thể tự ý thay đổi nội dung).",
        "pattern": "(?:だ|る|た|ない|い)そう(?:だ|です)",
        "lemmaRule": "",
        "examples": [
            ["天気予報によると、明日は雨だそうです。", "Theo dự báo thời tiết, nghe nói ngày mai trời mưa."],
            ["あの店はおいしいそうです。", "Nghe nói quán kia ngon lắm."]
        ]
    },
    {
        "id": "sou-da-looks",
        "level": "N4",
        "title": "〜そうだ (trông có vẻ)",
        "meaning": "Trông có vẻ, sắp...",
        "structure": "Thân động từ / gốc tính từ + そうだ",
        "note": "Diễn tả cảm nhận trực quan ngay lúc nhìn thấy. Ngoại lệ: いい → よさそう, ない → なさそう.",
        "pattern": "(?:おいし|たのし|うれし|かなし|よさ|なさ|降り|落ち|割れ|でき)そう(?:だ|です|な)",
        "lemmaRule": "",
        "examples": [
            ["このケーキはおいしそうですね。", "Cái bánh này trông ngon quá nhỉ."],
            ["今にも雨が降りそうです。", "Trời trông như sắp mưa ngay bây giờ."]
        ]
    },
    {
        "id": "you-da-mitai",
        "level": "N4",
        "title": "〜ようだ / 〜みたいだ",
        "meaning": "Hình như, giống như",
        "structure": "Mệnh đề thể thường / danh từ の + ようだ (khẩu ngữ: みたいだ)",
        "note": "Diễn tả sự phỏng đoán dựa trên cảm giác/chứng cứ hoặc ví von.",
        "pattern": "(?:よう|みたい)(?:だ|です|な|に)",
        "lemmaRule": "",
        "examples": [
            ["外は寒いようです。", "Bên ngoài hình như lạnh."],
            ["彼は子どものように笑います。", "Anh ấy cười như trẻ con."]
        ]
    },
    {
        "id": "rashii",
        "level": "N4",
        "title": "〜らしい",
        "meaning": "Nghe nói, có vẻ đúng chất",
        "structure": "Mệnh đề thể thường / danh từ + らしい",
        "note": "Phỏng đoán dựa trên thông tin gián tiếp hoặc miêu tả đặc trưng tiêu biểu.",
        "pattern": "らし(?:い|く|かった)",
        "lemmaRule": "",
        "examples": [
            ["鈴木さんは来月結婚するらしいです。", "Nghe nói anh Suzuki tháng sau sẽ kết hôn."],
            ["今日は春らしい天気ですね。", "Hôm nay đúng là thời tiết mùa xuân nhỉ."]
        ]
    },
    {
        "id": "shi",
        "level": "N4",
        "title": "〜し、〜し",
        "meaning": "Vừa... lại vừa... (liệt kê lý do/đặc điểm)",
        "structure": "Mệnh đề thể thường + し、Mệnh đề thể thường + し",
        "note": "Dùng để nêu nhiều lý do hoặc nhiều ưu/nhược điểm cùng chiều.",
        "pattern": "し[、，,][^。！？!?]{1,40}し",
        "lemmaRule": "",
        "examples": [
            ["この店は安いし、おいしいし、便利です。", "Quán này vừa rẻ, vừa ngon, lại tiện lợi."],
            ["雨も降っているし、寒いし、家にいます。", "Trời vừa mưa vừa lạnh nên tôi ở nhà."]
        ]
    },
    {
        "id": "bakari",
        "level": "N4",
        "title": "〜たばかり / 〜ばかり",
        "meaning": "Vừa mới làm / toàn là, chỉ toàn",
        "structure": "Động từ thể た + ばかり; Danh từ + ばかり",
        "note": "〜たばかり nhấn mạnh cảm giác sự việc mới xảy ra cách đây chưa lâu.",
        "pattern": "ばかり",
        "lemmaRule": "",
        "examples": [
            ["さっき昼ご飯を食べたばかりです。", "Tôi vừa mới ăn trưa lúc nãy xong."],
            ["彼はゲームばかりしています。", "Anh ấy toàn chơi game."]
        ]
    },
    {
        "id": "tokoro-aspect",
        "level": "N4",
        "title": "〜ところだ",
        "meaning": "Sắp sửa / đang / vừa mới làm",
        "structure": "Vる / Vている / Vた + ところだ",
        "note": "Phân biệt thời điểm hành động: sắp bắt đầu (る), đang diễn ra (ている), vừa kết thúc (た).",
        "pattern": "(?:る|ている|てい|た)ところ(?:だ|です)",
        "lemmaRule": "",
        "examples": [
            ["今から出かけるところです。", "Tôi sắp sửa ra ngoài ngay bây giờ."],
            ["今、駅に着いたところです。", "Tôi vừa mới đến nhà ga."]
        ]
    },
    {
        "id": "hajimeru-owaru-tsuzukeru",
        "level": "N4",
        "title": "〜はじめる / 〜おわる / 〜つづける",
        "meaning": "Bắt đầu / kết thúc / tiếp tục làm gì",
        "structure": "Thân động từ thể ます + 始める / 終わる / 続ける",
        "note": "Động từ ghép diễn tả giai đoạn của hành động.",
        "pattern": "(?:始め|はじめ|終わ|おわ|続け|つづけ)(?:る|ます|た|ました|て)",
        "lemmaRule": "",
        "examples": [
            ["雨が降り始めました。", "Trời bắt đầu mưa."],
            ["日本語を勉強し続けています。", "Tôi vẫn tiếp tục học tiếng Nhật."]
        ]
    },
    {
        "id": "saseru-rareru-passive",
        "level": "N4",
        "title": "Thể bị động (〜られる / 〜れる)",
        "meaning": "Bị, được (làm gì)",
        "structure": "Nhóm 1: う→あれる; Nhóm 2: る→られる; する→される",
        "note": "Diễn tả chủ ngữ chịu tác động từ hành động của người khác.",
        "pattern": "(?:かれ|がれ|され|たれ|なれ|ばれ|まれ|られ|われ)(?:る|ます|た|ました|て)",
        "lemmaRule": "",
        "examples": [
            ["先生にほめられました。", "Tôi được thầy giáo khen."],
            ["弟にケーキを食べられました。", "Tôi bị em trai ăn mất cái bánh."]
        ]
    },
    {
        "id": "hitsuyou-ga-aru",
        "level": "N4",
        "title": "〜必要がある",
        "meaning": "Cần phải làm gì",
        "structure": "Động từ thể từ điển / danh từ の + 必要がある",
        "note": "Cách diễn đạt trang trọng hơn 〜なければならない.",
        "pattern": "必要が(?:ある|あります|ない|ありません)",
        "lemmaRule": "",
        "examples": [
            ["もっと練習する必要があります。", "Cần phải luyện tập thêm."],
            ["心配する必要はありません。", "Không cần phải lo lắng đâu."]
        ]
    },
    {
        "id": "aida-ni",
        "level": "N4",
        "title": "〜間 / 〜間に",
        "meaning": "Trong suốt / trong lúc",
        "structure": "Vている / danh từ の + 間(に)",
        "note": "間 dùng cho hành động kéo dài suốt khoảng thời gian; 間に cho hành động xảy ra một lần trong lúc đó.",
        "pattern": "(?:間|あいだ)に?",
        "lemmaRule": "",
        "examples": [
            ["子どもが寝ている間に掃除します。", "Tôi dọn dẹp trong lúc con đang ngủ."],
            ["夏休みの間、田舎にいました。", "Suốt kỳ nghỉ hè tôi ở quê."]
        ]
    },
    {
        "id": "ka-mo-nai-n4",
        "level": "N4",
        "title": "〜てもかまわない",
        "meaning": "Không sao đâu, làm cũng được",
        "structure": "Động từ thể て + もかまわない",
        "note": "Tương đương 〜てもいい nhưng lịch sự hơn.",
        "pattern": "[てで]もかまわ(?:ない|ません)",
        "lemmaRule": "",
        "examples": [
            ["明日でもいい、遅れてもかまいません。", "Ngày mai cũng được, trễ một chút không sao."],
            ["ここで待ってもかまいませんか。", "Tôi chờ ở đây được không ạ?"]
        ]
    },
    {
        "id": "ni-chigainai",
        "level": "N4",
        "title": "〜に違いない",
        "meaning": "Chắc chắn là, không sai đâu",
        "structure": "Mệnh đề thể thường + に違いない",
        "note": "Khẳng định mạnh mẽ dựa trên suy luận chủ quan.",
        "pattern": "に違いない|にちがいない",
        "lemmaRule": "",
        "examples": [
            ["犯人は彼に違いありません。", "Chắc chắn thủ phạm là anh ta."],
            ["これは間違いに違いない。", "Chắc chắn đây là nhầm lẫn."]
        ]
    },
    {
        "id": "shika-nai",
        "level": "N4",
        "title": "〜しか〜ない",
        "meaning": "Chỉ (nhấn mạnh ít ỏi)",
        "structure": "Danh từ / số lượng + しか + phủ định",
        "note": "Luôn đi kèm phủ định ở cuối câu, mang sắc thái thiếu thốn hơn だけ.",
        "pattern": "しか[^。！？!?]{1,25}(?:ない|ません|なかった|ませんでした)",
        "lemmaRule": "",
        "examples": [
            ["五分しかありません。", "Chỉ còn có 5 phút thôi."],
            ["私はひらがなしか読めません。", "Tôi chỉ đọc được mỗi Hiragana."]
        ]
    },
    {
        "id": "noni-purpose",
        "level": "N4",
        "title": "〜のに (để dùng vào việc gì)",
        "meaning": "Để, dùng vào việc...",
        "structure": "Động từ thể từ điển + のに + 使う・便利・必要...",
        "note": "Khác với nghĩa 'mặc dù', khi đi trước tính từ/động từ đánh giá thì のに chỉ mục đích sử dụng.",
        "pattern": "のに(?:便利|べんり|役立|使|必要|いい|時間がかかる)",
        "lemmaRule": "",
        "examples": [
            ["この辞書は漢字を調べるのに便利です。", "Cuốn từ điển này tiện để tra Kanji."],
            ["ここへ来るのに二時間かかりました。", "Đến đây mất 2 tiếng đồng hồ."]
        ]
    },
    {
        "id": "to-cond",
        "level": "N4",
        "title": "〜と (điều kiện tự nhiên)",
        "meaning": "Hễ ... là ..., cứ ... thì ...",
        "structure": "Động từ thể từ điển / ない + と + kết quả tất yếu",
        "note": "Diễn tả kết quả tự nhiên, máy móc hoặc thói quen; vế sau không dùng mệnh lệnh hay rủ rê.",
        "pattern": "(?:る|ない|い)と[、，,][^。！？!?]{1,30}",
        "lemmaRule": "",
        "examples": [
            ["春になると、桜が咲きます。", "Hễ sang xuân là hoa anh đào nở."],
            ["このボタンを押すと、お湯が出ます。", "Ấn nút này thì nước nóng sẽ chảy ra."]
        ]
    },
    {
        "id": "ku-na-suru",
        "level": "N4",
        "title": "〜くする / 〜にする",
        "meaning": "Làm cho trở nên...",
        "structure": "Tính từ い→くする / Tính từ な・danh từ→にする",
        "note": "Biểu thị hành động chủ động thay đổi trạng thái của sự vật.",
        "pattern": "(?:大きく|小さく|高く|安く|早く|遅く|明るく|暗く|静かに|きれいに)し(?:ます|て|た|たい|る)",
        "lemmaRule": "",
        "examples": [
            ["音を小さくしてください。", "Hãy vặn nhỏ âm lượng xuống."],
            ["部屋をきれいにしました。", "Tôi đã dọn phòng cho sạch sẽ."]
        ]
    },
    {
        "id": "ta-mama",
        "level": "N4",
        "title": "〜たまま",
        "meaning": "Cứ để nguyên trạng thái...",
        "structure": "Động từ thể た / ない / danh từ の + まま",
        "note": "Hành động chính xảy ra trong khi giữ nguyên trạng thái trước đó.",
        "pattern": "(?:た|ない|の)まま",
        "lemmaRule": "",
        "examples": [
            ["電気をつけたまま寝てしまいました。", "Tôi lỡ ngủ quên khi vẫn để đèn sáng."],
            ["靴をはいたまま入らないでください。", "Xin đừng đi nguyên giày vào trong."]
        ]
    },
    {
        "id": "naru-hodo",
        "level": "N4",
        "title": "〜ほど / 〜ほど〜ない",
        "meaning": "Đến mức..., không ... bằng ...",
        "structure": "Danh từ / động từ + ほど",
        "note": "Biểu thị mức độ cao hoặc so sánh không bằng.",
        "pattern": "ほど",
        "lemmaRule": "",
        "examples": [
            ["今年は去年ほど暑くないです。", "Năm nay không nóng bằng năm ngoái."],
            ["泣きたいほど嬉しかったです。", "Tôi vui đến mức muốn khóc."]
        ]
    },
    {
        "id": "n-desu",
        "level": "N4",
        "title": "〜んです / 〜のです",
        "meaning": "Là vì..., thực ra là... (giải thích / nhấn mạnh)",
        "structure": "Mệnh đề thể thường + んです / のです (N/Aな + な)",
        "note": "Dùng để giải thích lý do, hỏi thêm chi tiết hoặc tạo sự thân mật trong hội thoại.",
        "pattern": "(?:んです|のです|んだ|のだ)(?:か|ね|よ|が)?(?=$|[。！？!?、，,])",
        "lemmaRule": "",
        "examples": [
            ["頭が痛いんです。", "Thực ra là tôi bị đau đầu."],
            ["どうしたんですか。", "Có chuyện gì thế?"]
        ]
    },
    {
        "id": "tatoeba",
        "level": "N4",
        "title": "〜と言われている",
        "meaning": "Được nói là, người ta cho rằng",
        "structure": "Mệnh đề thể thường + と言われている",
        "note": "Dùng khi nêu quan niệm chung hoặc thông tin phổ biến.",
        "pattern": "と(?:言|い)われ(?:てい|ている|ます|る)",
        "lemmaRule": "",
        "examples": [
            ["朝ご飯は大切だと言われています。", "Người ta nói rằng bữa sáng rất quan trọng."],
            ["この神社は有名だと言われています。", "Ngôi đền này được cho là rất nổi tiếng."]
        ]
    },

    # --- N3 Essential Grammar ---
    {
        "id": "okage-de",
        "level": "N3",
        "title": "〜おかげで",
        "meaning": "Nhờ có... (kết quả tốt)",
        "structure": "Mệnh đề thể thường / danh từ の / tính từ な + おかげで",
        "note": "Nêu nguyên nhân dẫn đến kết quả tích cực, mang sắc thái biết ơn.",
        "pattern": "おかげで|おかげだ",
        "lemmaRule": "",
        "examples": [
            ["先生のおかげで合格できました。", "Nhờ có thầy giáo nên tôi đã thi đỗ."],
            ["薬を飲んだおかげでよくなりました。", "Nhờ uống thuốc nên tôi đã khỏe hơn."]
        ]
    },
    {
        "id": "sei-de",
        "level": "N3",
        "title": "〜せいで",
        "meaning": "Tại vì, do... (kết quả xấu)",
        "structure": "Mệnh đề thể thường / danh từ の / tính từ な + せいで",
        "note": "Ngược với おかげで, dùng khi đổ lỗi cho nguyên nhân gây ra hậu quả không tốt.",
        "pattern": "せいで|せいだ",
        "lemmaRule": "",
        "examples": [
            ["雨のせいで試合が中止になった。", "Tại trời mưa nên trận đấu bị hủy."],
            ["寝不足のせいで頭が重い。", "Do thiếu ngủ nên đầu nặng trĩu."]
        ]
    },
    {
        "id": "wake-dewa-nai",
        "level": "N3",
        "title": "〜わけではない",
        "meaning": "Không hẳn là, không có nghĩa là",
        "structure": "Mệnh đề thể thường + わけではない",
        "note": "Phủ định một phần để tránh hiểu nhầm.",
        "pattern": "わけ(?:ではない|ではありません|じゃない)",
        "lemmaRule": "",
        "examples": [
            ["日本料理が嫌いなわけではありません。", "Không hẳn là tôi ghét món Nhật đâu."],
            ["いつでも暇なわけではない。", "Không phải lúc nào tôi cũng rảnh."]
        ]
    },
    {
        "id": "wake-da",
        "level": "N3",
        "title": "〜わけだ",
        "meaning": "Thảo nào, hèn gì, tức là",
        "structure": "Mệnh đề thể thường + わけだ",
        "note": "Hiển nhiên rút ra kết luận sau khi hiểu nguyên nhân.",
        "pattern": "わけ(?:だ|です)",
        "lemmaRule": "",
        "examples": [
            ["10年も住んでいるなら、日本語が上手なわけだ。", "Ở tận 10 năm rồi thì thảo nào tiếng Nhật giỏi thế."],
            ["つまり、明日は休みというわけですね。", "Nói tóm lại, ngày mai là ngày nghỉ phải không ạ."]
        ]
    },
    {
        "id": "wake-niwa-ikanai",
        "level": "N3",
        "title": "〜わけにはいかない",
        "meaning": "Không thể (vì lý do đạo đức, hoàn cảnh)",
        "structure": "Động từ thể từ điển + わけにはいかない",
        "note": "Dù muốn nhưng hoàn cảnh xã hội hoặc trách nhiệm không cho phép làm.",
        "pattern": "わけにはいか(?:ない|ません)",
        "lemmaRule": "",
        "examples": [
            ["明日試験があるから、休むわけにはいかない。", "Vì mai thi nên tôi không thể nghỉ được."],
            ["約束したので、行かないわけにはいかない。", "Đã hứa rồi nên không thể không đi."]
        ]
    },
    {
        "id": "ni-totte",
        "level": "N3",
        "title": "〜にとって",
        "meaning": "Đối với (quan điểm, lập trường)",
        "structure": "Danh từ + にとって(は/も)",
        "note": "Nêu đối tượng đánh giá trước tính từ hoặc nhận xét.",
        "pattern": "にとって",
        "lemmaRule": "",
        "examples": [
            ["私にとって家族が一番大切です。", "Đối với tôi gia đình là quan trọng nhất."],
            ["外国人にとって漢字は難しい。", "Đối với người nước ngoài chữ Hán rất khó."]
        ]
    },
    {
        "id": "ni-tsuite",
        "level": "N3",
        "title": "〜について",
        "meaning": "Về (chủ đề, nội dung)",
        "structure": "Danh từ + について",
        "note": "Nêu chủ đề của việc nói, viết, nghĩ, tìm hiểu.",
        "pattern": "について",
        "lemmaRule": "",
        "examples": [
            ["日本の文化について調べています。", "Tôi đang tìm hiểu về văn hóa Nhật Bản."],
            ["この問題について話し合いましょう。", "Hãy thảo luận về vấn đề này."]
        ]
    },
    {
        "id": "ni-taishite",
        "level": "N3",
        "title": "〜に対して",
        "meaning": "Đối với / ngược lại với",
        "structure": "Danh từ + に対して",
        "note": "Chỉ thái độ hướng tới ai đó hoặc sự tương phản giữa hai vế.",
        "pattern": "に対し(?:て|た|する)",
        "lemmaRule": "",
        "examples": [
            ["お客様に対して丁寧に話します。", "Tôi nói chuyện lịch sự với khách hàng."],
            ["兄が活発なのに対して、弟は静かだ。", "Trái ngược với anh trai năng động, em trai khá trầm tính."]
        ]
    },
    {
        "id": "ni-yotte",
        "level": "N3",
        "title": "〜によって / 〜による",
        "meaning": "Bởi, tùy theo, bằng phương thức",
        "structure": "Danh từ + によって / による + N",
        "note": "Rất đa dụng: chỉ tác nhân bị động, nguyên nhân, phương pháp hoặc sự khác biệt tùy đối tượng.",
        "pattern": "によ(?:って|り|る|れば)",
        "lemmaRule": "",
        "examples": [
            ["国によって習慣が違います。", "Tùy theo quốc gia mà phong tục khác nhau."],
            ["台風による被害が大きかった。", "Thiệt hại do bão rất lớn."]
        ]
    },
    {
        "id": "to-shite",
        "level": "N3",
        "title": "〜として",
        "meaning": "Với tư cách là, như là",
        "structure": "Danh từ + として",
        "note": "Chỉ vai trò, chức danh hoặc vị thế.",
        "pattern": "として",
        "lemmaRule": "",
        "examples": [
            ["留学生として日本に来ました。", "Tôi đến Nhật với tư cách du học sinh."],
            ["ここは観光地として有名です。", "Nơi đây nổi tiếng là điểm du lịch."]
        ]
    },
    {
        "id": "ni-kawatte",
        "level": "N3",
        "title": "〜代わりに",
        "meaning": "Thay vì, thay cho, bù lại",
        "structure": "Danh từ の / động từ thể từ điển + 代わりに",
        "note": "Dùng cho sự thay thế hoặc đánh đổi hai mặt.",
        "pattern": "代わりに|かわりに",
        "lemmaRule": "",
        "examples": [
            ["砂糖の代わりにはちみつを使います。", "Tôi dùng mật ong thay cho đường."],
            ["この部屋は狭い代わりに家賃が安い。", "Phòng này nhỏ nhưng bù lại tiền thuê rẻ."]
        ]
    },
    {
        "id": "koto-ga-aru-sometimes",
        "level": "N3",
        "title": "〜ことがある (thỉnh thoảng)",
        "meaning": "Thỉnh thoảng có lúc...",
        "structure": "Động từ thể từ điển / ない + ことがある",
        "note": "Khác với 〜たことがある (đã từng), dạng từ điển chỉ thói quen không thường xuyên.",
        "pattern": "(?:る|ない)ことが(?:ある|あります)",
        "lemmaRule": "",
        "examples": [
            ["たまに朝ご飯を食べないことがあります。", "Thỉnh thoảng tôi có hôm không ăn sáng."],
            ["週末に散歩することがある。", "Cuối tuần thỉnh thoảng tôi đi dạo."]
        ]
    },
    {
        "id": "uchi-ni",
        "level": "N3",
        "title": "〜うちに",
        "meaning": "Trong lúc (còn chưa thay đổi)",
        "structure": "Động từ / tính từ / danh từ の + うちに",
        "note": "Khuyên làm việc gì trước khi trạng thái hiện tại thay đổi.",
        "pattern": "うちに",
        "lemmaRule": "",
        "examples": [
            ["熱いうちに食べてください。", "Hãy ăn khi còn nóng nhé."],
            ["若いうちにいろいろ経験したいです。", "Tôi muốn trải nghiệm nhiều điều khi còn trẻ."]
        ]
    },
    {
        "id": "ppanashi",
        "level": "N3",
        "title": "〜っぱなし",
        "meaning": "Cứ để mặc như thế (không xử lý)",
        "structure": "Thân động từ thể ます + っぱなし",
        "note": "Thường mang sắc thái phê phán nhẹ.",
        "pattern": "っぱなし",
        "lemmaRule": "",
        "examples": [
            ["ドアを開けっぱなしにしないで。", "Đừng cứ để cửa mở toang thế."],
            ["ずっと立ちっぱなしで疲れた。", "Đứng mãi không nghỉ nên tôi mệt rồi."]
        ]
    },
    {
        "id": "gachi",
        "level": "N3",
        "title": "〜がち",
        "meaning": "Hay, dễ bị (xu hướng xấu)",
        "structure": "Thân động từ thể ます / danh từ + がち",
        "note": "Miêu tả khuynh hướng tiêu cực dễ lặp lại.",
        "pattern": "がち(?:だ|です|な|に)",
        "lemmaRule": "",
        "examples": [
            ["最近は曇りがちです。", "Gần đây trời hay âm u."],
            ["私は忘れがちなのでメモします。", "Tôi hay quên nên phải ghi chú."]
        ]
    },
    {
        "id": "kake",
        "level": "N3",
        "title": "〜かける / 〜かけの",
        "meaning": "Làm dở dang, sắp sửa",
        "structure": "Thân động từ thể ます + かける / かけの + danh từ",
        "note": "Chỉ hành động đang làm nửa chừng hoặc sắp xảy ra.",
        "pattern": "(?:読み|食べ|飲み|書き|言い|やり)かけ",
        "lemmaRule": "",
        "examples": [
            ["読みかけの本が机にあります。", "Trên bàn có quyển sách đang đọc dở."],
            ["何か言いかけてやめた。", "Anh ấy định nói gì đó rồi thôi."]
        ]
    },
    {
        "id": "kiri",
        "level": "N3",
        "title": "〜きり",
        "meaning": "Chỉ (có mỗi), từ lần đó đến giờ",
        "structure": "Danh từ / động từ thể た + きり",
        "note": "Diễn tả giới hạn hoặc trạng thái giữ nguyên sau một hành động.",
        "pattern": "きり(?=$|[。！？!?、，,])",
        "lemmaRule": "",
        "examples": [
            ["彼とは去年会ったきりです。", "Từ lần gặp năm ngoái đến giờ tôi chưa gặp lại anh ấy."],
            ["二人きりで話したい。", "Tôi muốn nói chuyện riêng hai người."]
        ]
    },
    {
        "id": "tatoe-temo",
        "level": "N3",
        "title": "たとえ〜ても",
        "meaning": "Cho dù ... đi chăng nữa cũng ...",
        "structure": "たとえ + Vても / Aくても / Nでも",
        "note": "Nhấn mạnh giả định cực đoan không làm thay đổi kết quả.",
        "pattern": "たとえ[^。！？!?]{1,35}(?:ても|でも|くても)",
        "lemmaRule": "",
        "examples": [
            ["たとえ失敗しても、あきらめません。", "Cho dù có thất bại tôi cũng không bỏ cuộc."],
            ["たとえ雨が降っても行きます。", "Dù trời có mưa tôi vẫn đi."]
        ]
    },
    {
        "id": "beki",
        "level": "N3",
        "title": "〜べきだ",
        "meaning": "Nên, phải (nghĩa vụ đạo đức, lý trí)",
        "structure": "Động từ thể từ điển + べきだ (する → するべき / すべき)",
        "note": "Trang trọng hơn 〜たほうがいい.",
        "pattern": "べき(?:だ|です|ではない|じゃない)",
        "lemmaRule": "",
        "examples": [
            ["約束は守るべきです。", "Nên giữ lời hứa."],
            ["もっと早く相談すべきだった。", "Đáng lẽ tôi nên bàn bạc sớm hơn."]
        ]
    },
    {
        "id": "zaru-wo-enai",
        "level": "N3",
        "title": "〜ざるを得ない",
        "meaning": "Đành phải, buộc phải",
        "structure": "Động từ thể ない bỏ ない + ざるを得ない (する→せざるを得ない)",
        "note": "Làm điều không mong muốn vì hoàn cảnh bắt buộc.",
        "pattern": "ざるを得(?:ない|ません)",
        "lemmaRule": "",
        "examples": [
            ["台風なので計画を変更せざるを得ない。", "Vì có bão nên đành phải thay đổi kế hoạch."],
            ["行かざるを得ない状況です。", "Tình huống buộc phải đi."]
        ]
    },
    {
        "id": "naide-irarenai",
        "level": "N3",
        "title": "〜ずに / 〜ないでは",
        "meaning": "Mà không làm...",
        "structure": "Động từ thể ない bỏ ない + ずに (する → せずに)",
        "note": "Trang trọng hơn 〜ないで.",
        "pattern": "(?:せ|行か|食べ|見|言わ|聞か|寝)ずに",
        "lemmaRule": "",
        "examples": [
            ["朝ご飯を食べずに出かけました。", "Tôi ra ngoài mà chưa ăn sáng."],
            ["辞書を使わずに読みました。", "Tôi đọc mà không dùng từ điển."]
        ]
    },
    {
        "id": "shidai",
        "level": "N3",
        "title": "〜次第",
        "meaning": "Ngay sau khi / tùy thuộc vào",
        "structure": "Thân động từ thể ます + 次第; Danh từ + 次第だ",
        "note": "Trang trọng, thường dùng trong công việc và thông báo.",
        "pattern": "次第(?:です|だ|、|連絡|お知ら)?",
        "lemmaRule": "",
        "examples": [
            ["結果が分かり次第、連絡します。", "Ngay khi biết kết quả tôi sẽ liên lạc."],
            ["成功するかどうかは努力次第です。", "Thành công hay không tùy vào nỗ lực."]
        ]
    },
    {
        "id": "toori",
        "level": "N3",
        "title": "〜とおり(に) / 〜どおり(に)",
        "meaning": "Đúng theo, như là",
        "structure": "Động từ thể từ điển / た / danh từ の + とおり",
        "note": "Làm đúng theo hướng dẫn, kế hoạch hoặc dự đoán.",
        "pattern": "(?:とおり|どおり|通り)(?:に|だ|です)?",
        "lemmaRule": "",
        "examples": [
            ["説明書のとおりに組み立てました。", "Tôi đã lắp ráp đúng theo sách hướng dẫn."],
            ["計画どおりに進んでいます。", "Mọi việc đang tiến triển đúng kế hoạch."]
        ]
    },
    {
        "id": "nagara-mo",
        "level": "N3",
        "title": "〜ながらも",
        "meaning": "Mặc dù ... nhưng vẫn ...",
        "structure": "Động từ / tính từ / danh từ + ながらも",
        "note": "Diễn tả sự tương phản nhẹ nhàng, văn viết.",
        "pattern": "ながらも",
        "lemmaRule": "",
        "examples": [
            ["狭いながらも、住みやすい部屋です。", "Tuy chật nhưng là căn phòng dễ ở."],
            ["忙しいながらも、毎日運動している。", "Tuy bận nhưng tôi vẫn tập thể dục mỗi ngày."]
        ]
    },
    {
        "id": "mono-da",
        "level": "N3",
        "title": "〜ものだ / 〜ものではない",
        "meaning": "Vốn dĩ là, thường là / không nên",
        "structure": "Mệnh đề thể thường + ものだ",
        "note": "Nêu chân lý chung, cảm thán hoặc lời khuyên đạo đức.",
        "pattern": "もの(?:だ|です|ではない|じゃない)",
        "lemmaRule": "",
        "examples": [
            ["時間が経つのは早いものですね。", "Thời gian trôi thật nhanh nhỉ."],
            ["人の悪口を言うものではありません。", "Không nên nói xấu người khác."]
        ]
    },
    {
        "id": "koto-wa-nai",
        "level": "N3",
        "title": "〜ことはない",
        "meaning": "Không cần phải...",
        "structure": "Động từ thể từ điển + ことはない",
        "note": "An ủi hoặc khuyên người nghe không cần bận tâm quá.",
        "pattern": "ことは(?:ない|ありません)",
        "lemmaRule": "",
        "examples": [
            ["そんなに心配することはありません。", "Không cần phải lo lắng đến thế đâu."],
            ["急ぐことはないよ。", "Không cần vội đâu."]
        ]
    },
    {
        "id": "muke-you",
        "level": "N3",
        "title": "〜向け / 〜向き",
        "meaning": "Dành cho (đối tượng) / phù hợp với",
        "structure": "Danh từ + 向け / 向き",
        "note": "向け nhấn mạnh thiết kế nhắm tới đối tượng; 向き nhấn mạnh tính phù hợp tự nhiên.",
        "pattern": "(?:向け|向き)(?:の|だ|です|に)?",
        "lemmaRule": "",
        "examples": [
            ["これは初心者向けの教材です。", "Đây là tài liệu dành cho người mới bắt đầu."],
            ["この服は夏向きです。", "Trang phục này hợp mặc mùa hè."]
        ]
    },
    {
        "id": "ippo-de",
        "level": "N3",
        "title": "〜一方で",
        "meaning": "Mặt khác, trong khi đó",
        "structure": "Mệnh đề thể thường + 一方で",
        "note": "So sánh hai mặt song song hoặc tương phản của một vấn đề.",
        "pattern": "一方で",
        "lemmaRule": "",
        "examples": [
            ["都会は便利な一方で、家賃が高い。", "Thành phố tiện lợi nhưng mặt khác tiền thuê nhà đắt."],
            ["仕事が忙しい一方で、やりがいがある。", "Công việc bận rộn nhưng đổi lại rất đáng làm."]
        ]
    },
    {
        "id": "keigo-gozaimasu",
        "level": "Kính ngữ",
        "title": "〜でございます",
        "meaning": "Là, có (lịch sự trang trọng)",
        "structure": "Danh từ + でございます",
        "note": "Dạng lịch sự cao hơn です, thường nghe trong cửa hàng, khách sạn, thông báo.",
        "pattern": "でございます",
        "lemmaRule": "",
        "examples": [
            ["こちらがご案内でございます。", "Đây là bảng hướng dẫn ạ."],
            ["ただいま準備中でございます。", "Hiện tại chúng tôi đang chuẩn bị ạ."]
        ]
    },
    {
        "id": "keigo-itasu",
        "level": "Kính ngữ",
        "title": "お〜する / お〜いたす",
        "meaning": "Khiêm nhường ngữ (tôi xin... cho quý vị)",
        "structure": "お + thân động từ thể ます + する / いたす",
        "note": "Hạ thấp hành động của bản thân để tôn trọng người nghe.",
        "pattern": "お[\u3040-\u30ff\u4e00-\u9fff]{1,6}(?:いたし|し)(?:ます|ました|ましょう)",
        "lemmaRule": "",
        "examples": [
            ["荷物を私がお持ちします。", "Để tôi xách hành lý giúp anh/chị ạ."],
            ["後ほどご連絡いたします。", "Tôi xin liên lạc lại sau ạ."]
        ]
    },
    {
        "id": "keigo-ni-naru",
        "level": "Kính ngữ",
        "title": "お〜になる",
        "meaning": "Tôn kính ngữ (quý vị làm...)",
        "structure": "お + thân động từ thể ます + になる",
        "note": "Dùng để nói lịch sự về hành động của người trên hoặc khách hàng.",
        "pattern": "お[\u3040-\u30ff\u4e00-\u9fff]{1,6}にな(?:る|ります|った|られました)",
        "lemmaRule": "",
        "examples": [
            ["社長はもうお帰りになりました。", "Giám đốc đã về rồi ạ."],
            ["こちらの席におかけになってください。", "Xin mời quý khách ngồi ghế này ạ."]
        ]
    },
]


def _strip_vi(text: str) -> str:
    nfd = unicodedata.normalize("NFD", text)
    stripped = "".join(c for c in nfd if unicodedata.category(c) != "Mn")
    return stripped.lower().replace("đ", "d").replace("~", "").replace("〜", "").replace("～", "").strip()


def _title_key(level: str, title: str) -> tuple[str, str]:
    cleaned = title.lower()
    for ch in ("~", "〜", "～", " ", "\t", "\u3000"):
        cleaned = cleaned.replace(ch, "")
    return (level, cleaned)


def _is_ascii_slug(slug: str) -> bool:
    return all(ord(c) < 128 for c in slug)


def build_seed() -> list[dict]:
    from extra_grammar_catalog import EXTRA_CATALOG
    from extra_grammar_n1_plus import EXTRA_GRAMMAR_N1_PLUS
    from extra_grammar_diverse import EXTRA_GRAMMAR_DIVERSE

    existing = json.loads(FRONTEND_GRAMMAR.read_text(encoding="utf-8"))
    by_id: dict[str, dict] = {}
    items: list[dict] = []

    for entry in existing:
        item = dict(entry)
        item["lemmaRule"] = EXISTING_LEMMA_RULES.get(item["id"], item.get("lemmaRule", ""))
        by_id[item["id"]] = item
        items.append(item)

    for entry in [*EXTRA_GRAMMAR, *EXTRA_CATALOG, *EXTRA_GRAMMAR_N1_PLUS, *EXTRA_GRAMMAR_DIVERSE]:
        item = dict(entry)
        item.setdefault("lemmaRule", "")
        if entry["id"] in by_id:
            idx = next(i for i, x in enumerate(items) if x["id"] == entry["id"])
            items[idx] = item
        else:
            items.append(item)
        by_id[entry["id"]] = item

    # Fix variable-width lookbehind in pre-existing 'nagara' so Python `re` and JS `/u` both accept it.
    for item in items:
        if item.get("id") == "nagara" and item.get("pattern") == r"(?<!残念|我|昔|僭越|勝手|失礼)ながら(?=[^。！？!?\n])":
            item["pattern"] = r"(?<!残念)(?<!我)(?<!昔)(?<!僭越)(?<!勝手)(?<!失礼)ながら(?=[^。！？!?\n])"

    # Deduplicate exact (level, normalized title) duplicates while preserving
    # canonical/original slugs and preferring ASCII slugs over non-ASCII ones.
    deduped: list[dict] = []
    seen_titles: dict[tuple[str, str], int] = {}
    for item in items:
        key = _title_key(item["level"], item["title"])
        if key not in seen_titles:
            seen_titles[key] = len(deduped)
            deduped.append(item)
        else:
            existing_idx = seen_titles[key]
            existing_item = deduped[existing_idx]
            if not _is_ascii_slug(existing_item["id"]) and _is_ascii_slug(item["id"]):
                deduped[existing_idx] = item

    return deduped


def main() -> None:
    items = build_seed()
    SEED_JSON.parent.mkdir(parents=True, exist_ok=True)
    SEED_JSON.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")
    # Sync frontend offline fallback (without lemmaRule bloat or keep it clean)
    frontend_items = [
        {k: v for k, v in it.items() if k != "lemmaRule"} for it in items
    ]
    FRONTEND_GRAMMAR.write_text(
        json.dumps(frontend_items, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"Wrote {len(items)} grammar points to {SEED_JSON} and {FRONTEND_GRAMMAR}")

    # Seed into PostgreSQL
    dsn = resolve_db_dsn()
    if not dsn:
        print("No DB DSN found; skipping PostgreSQL seed.")
        return

    import psycopg

    with psycopg.connect(dsn) as conn:
        with conn.cursor() as cur:
            for idx, it in enumerate(items):
                search_raw = " ".join(
                    [
                        it["title"],
                        it["meaning"],
                        it["structure"],
                        it.get("note", ""),
                        " ".join(x for pair in it.get("examples", []) for x in pair),
                    ]
                )
                search_text = _strip_vi(search_raw)
                cur.execute(
                    """
                    INSERT INTO dictionary.grammar_points
                        (slug, level, title, meaning, structure, note, pattern, lemma_rule, examples, sort_order, search_text)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s)
                    ON CONFLICT (slug) DO UPDATE SET
                        level = EXCLUDED.level,
                        title = EXCLUDED.title,
                        meaning = EXCLUDED.meaning,
                        structure = EXCLUDED.structure,
                        note = EXCLUDED.note,
                        pattern = EXCLUDED.pattern,
                        lemma_rule = EXCLUDED.lemma_rule,
                        examples = EXCLUDED.examples,
                        sort_order = EXCLUDED.sort_order,
                        search_text = EXCLUDED.search_text
                    """,
                    (
                        it["id"],
                        it["level"],
                        it["title"],
                        it["meaning"],
                        it["structure"],
                        it.get("note", ""),
                        it.get("pattern", ""),
                        it.get("lemmaRule", ""),
                        json.dumps(it.get("examples", []), ensure_ascii=False),
                        idx,
                        search_text,
                    ),
                )
            cur.execute(
                "DELETE FROM dictionary.grammar_points WHERE slug <> ALL(%s)",
                ([it["id"] for it in items],),
            )
        conn.commit()
    print(f"Seeded {len(items)} grammar points into dictionary.grammar_points.")


if __name__ == "__main__":
    main()
