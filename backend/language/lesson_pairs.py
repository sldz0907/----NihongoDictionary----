"""Generate parallel classroom, travel and daily-life examples from bilingual phrases."""

from itertools import product


# Japanese complement, plain verb, conjugation class, Vietnamese verb phrase.
ACTIONS = (
    ("学校に", "行く", "iku", "đi học"),
    ("学校へ", "行く", "iku", "đến trường"),
    ("図書館に", "行く", "iku", "đến thư viện"),
    ("駅まで", "歩く", "godan", "đi bộ đến ga"),
    ("会社に", "行く", "iku", "đến công ty"),
    ("家に", "帰る", "godan", "về nhà"),
    ("電車で会社に", "行く", "iku", "đi tàu điện đến công ty"),
    ("バスで学校に", "行く", "iku", "đi xe buýt đến trường"),
    ("ここで", "待つ", "godan", "chờ ở đây"),
    ("駅で友達を", "待つ", "godan", "chờ bạn ở nhà ga"),
    ("公園で", "散歩する", "suru", "đi dạo trong công viên"),
    ("公園で", "走る", "godan", "chạy trong công viên"),
    ("スーパーで野菜を", "買う", "godan", "mua rau ở siêu thị"),
    ("本を", "買う", "godan", "mua sách"),
    ("切符を", "買う", "godan", "mua vé"),
    ("本を", "読む", "godan", "đọc sách"),
    ("新聞を", "読む", "godan", "đọc báo"),
    ("図書館で本を", "読む", "godan", "đọc sách ở thư viện"),
    ("映画を", "見る", "ichidan", "xem phim"),
    ("テレビを", "見る", "ichidan", "xem tivi"),
    ("音楽を", "聞く", "godan", "nghe nhạc"),
    ("日本語を", "話す", "godan", "nói tiếng Nhật"),
    ("ゆっくり", "話す", "godan", "nói chậm"),
    ("日本語を", "勉強する", "suru", "học tiếng Nhật"),
    ("フランス語を", "勉強する", "suru", "học tiếng Pháp"),
    ("部屋で", "勉強する", "suru", "học trong phòng"),
    ("漢字を", "書く", "godan", "viết chữ Hán"),
    ("名前を", "書く", "godan", "viết tên"),
    ("手紙を", "書く", "godan", "viết thư"),
    ("メールを", "送る", "godan", "gửi email"),
    ("宿題を", "する", "suru", "làm bài tập"),
    ("部屋を", "掃除する", "suru", "dọn phòng"),
    ("窓を", "開ける", "ichidan", "mở cửa sổ"),
    ("ドアを", "閉める", "ichidan", "đóng cửa"),
    ("", "働く", "godan", "làm việc"),
    ("早く", "起きる", "ichidan", "dậy sớm"),
    ("早く", "寝る", "ichidan", "đi ngủ sớm"),
    ("お茶を", "飲む", "godan", "uống trà"),
    ("水を", "飲む", "godan", "uống nước"),
    ("コーヒーを", "飲む", "godan", "uống cà phê"),
    ("牛乳を", "飲む", "godan", "uống sữa"),
    ("薬を", "飲む", "godan", "uống thuốc"),
    ("パンを", "食べる", "ichidan", "ăn bánh mì"),
    ("朝ご飯を", "食べる", "ichidan", "ăn sáng"),
    ("寿司を", "食べる", "ichidan", "ăn sushi"),
    ("りんごを", "食べる", "ichidan", "ăn táo"),
    ("夕食を", "作る", "godan", "nấu bữa tối"),
    ("料理を", "する", "suru", "nấu ăn"),
    ("友達に", "会う", "godan", "gặp bạn"),
    ("家族と", "話す", "godan", "nói chuyện với gia đình"),
    ("子供と", "遊ぶ", "godan", "chơi với trẻ em"),
    ("サッカーを", "する", "suru", "chơi bóng đá"),
    ("写真を", "撮る", "godan", "chụp ảnh"),
    ("荷物を", "置く", "godan", "đặt hành lý xuống"),
    ("電車に", "乗る", "godan", "lên tàu điện"),
    ("次の駅で", "降りる", "ichidan", "xuống ở ga tiếp theo"),
    ("日本に", "行く", "iku", "đi Nhật Bản"),
    ("京都を", "訪れる", "ichidan", "đến thăm Kyoto"),
    ("大阪へ", "旅行する", "suru", "đi du lịch Osaka"),
    ("ここに", "来る", "kuru", "đến đây"),
)

SUBJECTS = (("私は", "tôi"), ("彼は", "anh ấy"), ("彼女は", "cô ấy"),
            ("私たちは", "chúng tôi"), ("弟は", "em trai tôi"),
            ("妹は", "em gái tôi"), ("友達は", "bạn tôi"), ("", "tôi"))
TIMES = (
    ("", "", "any"), ("今", "bây giờ", "now"), ("今日", "hôm nay", "now"),
    ("昨日", "hôm qua", "past"), ("先週", "tuần trước", "past"),
    ("今朝", "sáng nay", "past"), ("去年", "năm ngoái", "past"),
    ("明日", "ngày mai", "future"), ("今夜", "tối nay", "future"),
    ("来週", "tuần sau", "future"), ("来月", "tháng sau", "future"),
    ("毎日", "mỗi ngày", "habit"), ("毎朝", "mỗi sáng", "habit"),
    ("毎晩", "mỗi tối", "habit"), ("週末に", "vào cuối tuần", "habit"),
)

GODAN = {
    "う": ("い", "わ", "って"), "く": ("き", "か", "いて"),
    "ぐ": ("ぎ", "が", "いで"), "す": ("し", "さ", "して"),
    "つ": ("ち", "た", "って"), "ぬ": ("に", "な", "んで"),
    "ぶ": ("び", "ば", "んで"), "む": ("み", "ま", "んで"),
    "る": ("り", "ら", "って"),
}


def verb_forms(verb, group):
    root = verb[:-1]
    if group in ("godan", "iku"):
        stem, negative, te = GODAN[verb[-1]]
        stem, negative, te = root + stem, root + negative, root + te
        if group == "iku":
            te = root + "って"
    elif group == "suru":
        stem = negative = verb[:-2] + "し"
        te = stem + "て"
    elif group == "kuru":
        stem, negative, te = "来", "来", "来て"
    else:
        stem = negative = root
        te = root + "て"
    past = te[:-1] + ("だ" if te.endswith("で") else "た")
    return dict(stem=stem, negative=negative, te=te, past=past, plain=verb)


# Japanese inflection, Vietnamese predicate, compatible time phrases.
PREDICATES = (
    ("{stem}ます", "{verb}", ("any", "habit", "now")),
    ("{stem}ます", "sẽ {verb}", ("future",)),
    ("{stem}ません", "không {verb}", ("any", "habit", "now", "future")),
    ("{stem}ました", "đã {verb}", ("any", "past")),
    ("{stem}ませんでした", "đã không {verb}", ("past",)),
    ("{te}います", "đang {verb}", ("any", "now")),
    ("{stem}たいです", "muốn {verb}", ("any", "now", "future")),
    ("{stem}たくないです", "không muốn {verb}", ("any", "now", "future")),
    ("{past}ことがあります", "đã từng {verb}", ("any",)),
    ("{past}ことがありません", "chưa từng {verb}", ("any",)),
    ("{negative}なければなりません", "phải {verb}", ("any", "now", "future")),
    ("{negative}なくてもいいです", "không cần {verb}", ("any", "now", "future")),
    ("{plain}つもりです", "định {verb}", ("any", "future")),
    ("{plain}予定です", "có kế hoạch {verb}", ("any", "future")),
    ("{plain}ことができます", "có thể {verb}", ("any",)),
)
REQUESTS = (
    ("{te}ください。", "Vui lòng {verb}."),
    ("{negative}ないでください。", "Xin đừng {verb}."),
    ("{te}もいいですか。", "Tôi có thể {verb} được không?"),
    ("{te}はいけません。", "Không được {verb}."),
    ("{past}ほうがいいです。", "Bạn nên {verb}."),
    ("{negative}ないほうがいいです。", "Bạn không nên {verb}."),
    ("{stem}ますか。", "Bạn có {verb} không?"),
)


def lesson_pairs():
    for complement, verb, group, vi in ACTIONS:
        forms = verb_forms(verb, group)
        for (j_subject, v_subject), (j_time, v_time, period), (j_pred, v_pred, periods) in product(
                SUBJECTS, TIMES, PREDICATES):
            if period not in periods:
                continue
            vi_body = v_subject + " " + v_pred.format(verb=vi)
            if v_time:
                vi_body = (vi_body + " " + v_time if period == "habit" else v_time + " " + vi_body)
            yield j_subject + j_time + complement + j_pred.format(**forms) + "。", vi_body.capitalize() + "."
        for j_pred, v_pred in REQUESTS:
            yield complement + j_pred.format(**forms), v_pred.format(verb=vi)

    yield from reference_lesson_pairs()


def reference_lesson_pairs():
    places = (("駅", "nhà ga"), ("トイレ", "nhà vệ sinh"), ("郵便局", "bưu điện"),
              ("図書館", "thư viện"), ("病院", "bệnh viện"), ("ホテル", "khách sạn"),
              ("コンビニ", "cửa hàng tiện lợi"), ("銀行", "ngân hàng"), ("入口", "lối vào"))
    items = (("本", "quyển sách"), ("かばん", "chiếc túi"), ("傘", "cái ô"),
             ("お茶", "trà"), ("時計", "đồng hồ"), ("切符", "vé"), ("靴", "giày"))
    for ja, vi in places:
        yield f"{ja}はどこですか。", f"{vi.capitalize()} ở đâu?"
        yield f"近くに{ja}がありますか。", f"Gần đây có {vi} không?"
        yield f"{ja}までどうやって行きますか。", f"Đi đến {vi} bằng cách nào?"
        yield f"{ja}は何時に開きますか。", f"{vi.capitalize()} mở cửa lúc mấy giờ?"
    for ja, vi in items:
        yield f"この{ja}はいくらですか。", f"{vi.capitalize()} này bao nhiêu tiền?"
        yield f"この{ja}をください。", f"Cho tôi {vi} này."
        yield f"これは私の{ja}です。", f"Đây là {vi} của tôi."

    for ja, vi in (
        ("おはようございます。", "Chào buổi sáng."),
        ("こんにちは。", "Xin chào."),
        ("こんばんは。", "Chào buổi tối."),
        ("ありがとうございます。", "Xin cảm ơn."),
        ("どういたしまして。", "Không có gì."),
        ("はじめまして。", "Rất vui được gặp bạn."),
        ("お元気ですか。", "Bạn có khỏe không?"),
        ("はい、元気です。", "Vâng, tôi khỏe."),
        ("もう一度言ってください。", "Vui lòng nói lại một lần nữa."),
        ("すみませんが、道を教えてください。", "Xin lỗi, vui lòng chỉ đường cho tôi."),
        ("よくわかりません。", "Tôi không hiểu rõ lắm."),
        ("日本語が少しわかります。", "Tôi hiểu một chút tiếng Nhật."),
        ("私はベトナムから来ました。", "Tôi đến từ Việt Nam."),
        ("お会計をお願いします。", "Vui lòng tính tiền."),
        ("カードで払えますか。", "Tôi có thể trả bằng thẻ không?"),
        ("メニューを見せてください。", "Vui lòng cho tôi xem thực đơn."),
        ("アレルギーがあります。", "Tôi bị dị ứng."),
        ("席を予約したいです。", "Tôi muốn đặt chỗ."),
        ("今日は天気がいいです。", "Hôm nay thời tiết đẹp."),
        ("雨が降っています。", "Trời đang mưa."),
        ("少し休みましょう。", "Chúng ta nghỉ một chút nhé."),
        ("助けてくれてありがとう。", "Cảm ơn bạn đã giúp tôi."),
        ("もうすぐ着きます。", "Tôi sắp đến nơi rồi."),
        ("どんな本が好きですか。", "Bạn thích loại sách nào?"),
    ):
        yield ja, vi
