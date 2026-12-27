"""End-to-end benchmark for Kotoba AI Service (OCR, Translation, SudachiPy Analysis)."""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.services.analyzer import analyzer
from app.services.ocr import ocr_engine
from app.services.translator import translator

REF_IMAGE = Path(
    r"C:\Users\ADMIN\.gemini\antigravity\brain\1705eb46-4501-4dac-b5b3-0ca3f6519304\.user_uploaded\media_1798278934961_9fa4d0ad.jpg"
)

GROUND_TRUTH = (
    "ヤンさんのうちは町の中のべんりなところにあります。"
    "となりにパンやがあります。"
    "前ははなやで、はなやのとなりはさかなやです。"
    "近くにくすりやとにくやもあります。"
    "ゆうびんきょくとびょういんもあります。"
    "今日のゆうがた、ヤンさんの友だちがあそびに来ます。"
    "ヤンさんはとりにくのりょうりとさかなのりょうりを作ります。"
    "れいぞうこの中にとりにくとさかながありませんから、ヤンさんはこれから買いものにでかけます。"
    "それから、ゆうびんきょくへ行って、きってを買います。"
)


def levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        curr = [i]
        for j, cb in enumerate(b, 1):
            cost = 0 if ca == cb else 1
            curr.append(min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost))
        prev = curr
    return prev[-1]


def normalize_for_cer(s: str) -> str:
    return "".join(ch for ch in s if not ch.isspace())


def main() -> None:
    print("=== 1. OCR Benchmark ===")
    if REF_IMAGE.exists():
        import io
        from PIL import Image

        # If pointing at the full Kotoba UI screenshot, crop the textbook photo pane on the left
        img = Image.open(REF_IMAGE)
        if img.width > 1200 and img.height > 600 and "media_1798278934961" in REF_IMAGE.name:
            w, h = img.size
            img = img.crop((int(w * 0.04), int(h * 0.33), int(w * 0.47), int(h * 0.81)))
        buf = io.BytesIO()
        img.save(buf, format="PNG")

        t0 = time.perf_counter()
        res = ocr_engine.recognize(buf.getvalue())
        dt = time.perf_counter() - t0
        hyp_norm = normalize_for_cer(res["text"])
        ref_norm = normalize_for_cer(GROUND_TRUTH)
        dist = levenshtein(ref_norm, hyp_norm)
        cer = dist / max(1, len(ref_norm))
        print(f"Time: {dt:.2f}s | Confidence: {res['confidence']} | LowConfLines: {res['lowConfidenceCount']}")
        print(f"Edit distance: {dist} / {len(ref_norm)} | CER: {cer * 100:.2f}%")
        print(f"REF: {ref_norm}")
        print(f"HYP: {hyp_norm}")
        if res["warnings"]:
            print(f"Warnings: {res['warnings']}")
        print("Lines:")
        for ln in res["lines"]:
            print(f"  [{ln['confidence']:.3f}] {ln['text']}")
    else:
        print(f"Reference image not found: {REF_IMAGE}")

    print("\n=== 2. Translation Benchmark (ja-vi) ===")
    ja_samples = [
        "天気がいいから散歩しましょう。",
        "ヤンさんのうちは町の中のべんりなところにあります。",
        "となりにパンやがあります。",
        "前ははなやで、はなやのとなりはさかなやです。",
        "近くにくすりやとにくやもあります。",
        "ゆうびんきょくとびょういんもあります。",
        "今日のゆうがた、ヤンさんの友だちがあそびに来ます。",
        "ヤンさんはとりにくのりょうりとさかなのりょうりを作ります。",
        "れいぞうこの中にとりにくとさかながありませんから、ヤンさんはこれから買いものにでかけます。",
        "それから、ゆうびんきょくへ行って、きってを買います。",
    ]
    t0 = time.perf_counter()
    tr_batch = translator.translate_batch(ja_samples, "ja-vi")
    dt = time.perf_counter() - t0
    print(f"Batch time ({len(ja_samples)} sentences): {dt:.2f}s")
    for item in tr_batch:
        print(f"  JA: {item['source']}")
        print(f"  VI: {item['text']} (conf={item['confidence']})")

    print("\n=== 3. Translation Benchmark (vi-ja) ===")
    vi_samples = [
        "Vì hôm nay thời tiết đẹp nên chúng ta hãy đi dạo nhé.",
        "Cạnh nhà tôi có tiệm bánh mì.",
        "Tôi muốn học tiếng Nhật mỗi ngày.",
    ]
    for item in translator.translate_batch(vi_samples, "vi-ja"):
        print(f"  VI: {item['source']}")
        print(f"  JA: {item['text']} (conf={item['confidence']})")

    print("\n=== 4. Analysis Benchmark (SudachiPy + DB + NLLB) ===")
    t0 = time.perf_counter()
    analysis = analyzer.analyze(GROUND_TRUTH)
    dt = time.perf_counter() - t0
    print(f"Time: {dt:.2f}s | Sentences: {len(analysis['sentences'])} | Vocab: {len(analysis['vocabulary'])} | Grammar: {len(analysis['grammar'])}")
    print("Grammar matched:", [f"{g['title']} ({g['level']}) [{g['matchedText']}]" for g in analysis["grammar"]])
    print("Sample lemmatized verbs:")
    for s in analysis["sentences"]:
        for tok in s["tokens"]:
            if tok["pos"] == "Động từ" and tok["surface"] != tok["lemma"]:
                print(f"  {tok['surface']} -> {tok['lemma']} ({tok['reading']}) | meaning={tok['meaningVi']}")


if __name__ == "__main__":
    main()
