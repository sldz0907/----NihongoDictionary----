"""Parallel examples for modifiers and two-clause Japanese sentences."""

from itertools import product

from lesson_pairs import SUBJECTS, verb_forms


ACTIONS = (
    ("新しい本を一冊", "買う", "godan", "mua một quyển sách mới"),
    ("新しい本を", "買う", "godan", "mua sách mới"),
    ("古い本を", "売る", "godan", "bán sách cũ"),
    ("小さいかばんを", "買う", "godan", "mua một chiếc túi nhỏ"),
    ("青い傘を", "持っていく", "iku", "mang theo ô màu xanh"),
    ("日本語の本を", "読む", "godan", "đọc sách tiếng Nhật"),
    ("ベトナム語の本を", "読む", "godan", "đọc sách tiếng Việt"),
    ("新しいノートを", "使う", "godan", "dùng vở mới"),
    ("冷たい水を", "飲む", "godan", "uống nước lạnh"),
    ("温かいお茶を", "飲む", "godan", "uống trà nóng"),
    ("新鮮な野菜を", "買う", "godan", "mua rau tươi"),
    ("熱いスープを", "飲む", "godan", "ăn súp nóng"),
    ("辛い料理を", "食べる", "ichidan", "ăn món cay"),
    ("おいしいパンを", "食べる", "ichidan", "ăn bánh mì ngon"),
    ("図書館で勉強", "する", "suru", "học ở thư viện"),
    ("近くの店で", "働く", "godan", "làm việc ở cửa hàng gần đây"),
    ("京都の古いお寺を", "訪れる", "ichidan", "thăm một ngôi chùa cổ ở Kyoto"),
    ("海の写真を", "撮る", "godan", "chụp ảnh biển"),
    ("駅まで友達と", "歩く", "godan", "đi bộ cùng bạn đến ga"),
    ("大きい公園で", "走る", "godan", "chạy trong công viên lớn"),
    ("静かな部屋で", "休む", "godan", "nghỉ ngơi trong phòng yên tĩnh"),
    ("部屋の窓を", "開ける", "ichidan", "mở cửa sổ phòng"),
    ("二枚の切符を", "買う", "godan", "mua hai vé"),
    ("友達にメールを", "送る", "godan", "gửi email cho bạn"),
    ("日本語で質問", "する", "suru", "đặt câu hỏi bằng tiếng Nhật"),
    ("先生に漢字の読み方を", "聞く", "godan", "hỏi giáo viên cách đọc chữ Hán"),
)

TIMED_FORMS = (
    ("昨日", "hôm qua", "{stem}ました", "đã "),
    ("今朝", "sáng nay", "{stem}ました", "đã "),
    ("先週", "tuần trước", "{past}", "đã "),
    ("明日", "ngày mai", "{stem}ます", "sẽ "),
    ("来週", "tuần sau", "{stem}ます", "sẽ "),
    ("今日", "hôm nay", "{stem}ません", "không "),
    ("今", "bây giờ", "{te}います", "đang "),
    ("", "", "{stem}たいです", "muốn "),
    ("", "", "{stem}ました", "đã "),
    ("", "", "{te}います", "đang "),
)

CAUSES = (
    (("今日は暑い", "hôm nay trời nóng"), (
        ("冷たい水を飲みます", "tôi uống nước lạnh"),
        ("窓を開けます", "tôi mở cửa sổ"),
        ("家で休みます", "tôi nghỉ ở nhà"),
        ("冷たいお茶を買います", "tôi mua trà lạnh"),
    )),
    (("雨が降っている", "trời đang mưa"), (
        ("傘を持っていきます", "tôi mang ô theo"),
        ("家にいます", "tôi ở nhà"),
        ("外で遊びません", "tôi không chơi ở ngoài"),
    )),
    (("風が強い", "gió mạnh"), (
        ("窓を閉めます", "tôi đóng cửa sổ"),
        ("今日は外に出ません", "hôm nay tôi không ra ngoài"),
    )),
    (("時間がない", "tôi không có thời gian"), (
        ("タクシーで行きます", "tôi đi taxi"),
        ("後で話します", "tôi sẽ nói chuyện sau"),
        ("今は食べません", "bây giờ tôi không ăn"),
    )),
    (("この本は面白い", "cuốn sách này thú vị"), (
        ("もう一度読みたいです", "tôi muốn đọc lại một lần nữa"),
        ("友達に紹介します", "tôi giới thiệu cho bạn"),
    )),
    (("明日は試験がある", "ngày mai có bài thi"), (
        ("今夜は勉強します", "tối nay tôi sẽ học bài"),
        ("今日は早く寝ます", "hôm nay tôi sẽ đi ngủ sớm"),
        ("先生に質問します", "tôi hỏi giáo viên"),
    )),
    (("電車が遅れた", "tàu điện đến muộn"), (
        ("学校に遅刻しました", "tôi đến trường muộn"),
        ("友達を待たせました", "tôi đã khiến bạn phải chờ"),
    )),
    (("おなかがすいた", "tôi đói"), (
        ("パンを食べます", "tôi ăn bánh mì"),
        ("夕食を作ります", "tôi nấu bữa tối"),
    )),
)

ORDERED_ACTIONS = (
    ("歯を磨く", "godan", "đánh răng", "寝る", "ichidan", "đi ngủ"),
    ("手を洗う", "godan", "rửa tay", "ご飯を食べる", "ichidan", "ăn cơm"),
    ("宿題をする", "suru", "làm bài tập", "テレビを見る", "ichidan", "xem tivi"),
    ("朝ご飯を食べる", "ichidan", "ăn sáng", "学校に行く", "iku", "đi học"),
    ("お茶を飲む", "godan", "uống trà", "図書館に行く", "iku", "đến thư viện"),
    ("メールを確認する", "suru", "kiểm tra email", "会議に出る", "ichidan", "dự cuộc họp"),
    ("切符を買う", "godan", "mua vé", "電車に乗る", "godan", "lên tàu điện"),
    ("晩ご飯を作る", "godan", "nấu bữa tối", "窓を閉める", "ichidan", "đóng cửa sổ"),
    ("日本語を勉強する", "suru", "học tiếng Nhật", "友達に会う", "godan", "gặp bạn"),
)


def contextual_pairs():
    for (tail, verb, group, vi), (ja_subject, vi_subject), (ja_time, vi_time, predicate, aspect) in product(
            ACTIONS, SUBJECTS, TIMED_FORMS):
        forms = verb_forms(verb, group)
        ja_body = tail + predicate.format(**forms)
        vi_body = f"{vi_subject} {aspect}{vi}"
        if vi_time:
            yield f"{ja_subject}{ja_time}{ja_body}。", f"{vi_time.capitalize()} {vi_body}."
            yield f"{ja_time}、{ja_subject}{ja_body}。", f"{vi_body.capitalize()} {vi_time}."
        else:
            yield f"{ja_subject}{ja_body}。", f"{vi_body.capitalize()}."

    for (ja_cause, vi_cause), effects in CAUSES:
        for (ja_effect, vi_effect), suffix in product(effects, ("ので、", "から、", "ので", "から")):
            yield f"{ja_cause}{suffix}{ja_effect}。", f"Vì {vi_cause} nên {vi_effect}."
            yield f"{ja_cause}{suffix}{ja_effect}。", f"{vi_effect.capitalize()} vì {vi_cause}."

    for before, before_group, vi_before, after, after_group, vi_after in ORDERED_ACTIONS:
        before_forms, after_forms = verb_forms(before, before_group), verb_forms(after, after_group)
        for (ja_subject, vi_subject), (ja_time, vi_time, ending, aspect) in product(SUBJECTS, TIMED_FORMS[:5]):
            prefix = ja_subject + ja_time
            yield (f"{prefix}{after}前に、{ending.format(**before_forms)}。",
                   f"{vi_time.capitalize()} {vi_subject} {aspect}{vi_before} trước khi {vi_after}.")
            yield (f"{prefix}{before_forms['past']}後で、{ending.format(**after_forms)}。",
                   f"{vi_time.capitalize()} {vi_subject} {aspect}{vi_after} sau khi {vi_before}.")
