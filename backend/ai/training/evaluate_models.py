"""Evaluate Legacy (FuguMT+VinAI / NLLB-200) vs Fine-tuned Kotoba GGUF LoRA model.

Usage (from Kotoba/backend/ai):
    .venv/Scripts/python.exe training/evaluate_models.py --engine legacy --max-samples 80
    .venv/Scripts/python.exe training/evaluate_models.py --engine gguf --gguf-path models/kotoba-javi-gguf/kotoba-javi-qwen3-1.7b-q4_k_m.gguf
    .venv/Scripts/python.exe training/evaluate_models.py --engine both --max-samples 80
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from pathlib import Path
from typing import Any

import sacrebleu

AI_ROOT = Path(__file__).resolve().parent.parent
TRAINING_DIR = Path(__file__).resolve().parent
DATA_DIR = TRAINING_DIR / "data"
RESULTS_DIR = TRAINING_DIR / "results"
ENV_LOCAL_PATH = AI_ROOT / ".env.local"

if str(AI_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_ROOT))

_CJK_OR_KANA_RE = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff々]")

HARD_CASES_JA_VI = [
    ("pro_drop", "あまり気にせず話せる日本人として活用してください"),
    ("polite_notice", "ただし、お会計だけは忘れないでください。"),
    ("reading_yan", "ヤンさんのうちは町の中のべんりなところにあります。"),
    ("business", "お忙しいところ恐れ入りますが、ご確認のほどよろしくお願いいたします。"),
    ("medicine", "食後に1日3回、1錠ずつ水またはぬるま湯で服用してください。"),
]

HARD_CASES_VI_JA = [
    ("casual_invite", "Hôm nay trời mát quá, tối nay chúng ta đi ăn ramen gần ga nhé?"),
    ("apology_late", "Xin lỗi vì tàu điện bị trễ nên tôi sẽ đến muộn khoảng 15 phút."),
    ("student_app", "Ứng dụng từ điển này đọc được chữ tiếng Nhật trong ảnh rất tiện lợi."),
]

HARD_PASSAGE_JA = [
    "忘年会のお客様へ",
    "今年も一年、お疲れ様でした。",
    "辛かったことも、嫌な思い出も、来年まで持ち越さないでください。",
    "全部忘れて帰ってください。",
    "ただし、お会計だけは忘れないでください。",
    "去年、3人忘れました。",
    "おかげで私は、去年の嫌な思い出を今年まで持ち越しています。",
    "店主",
]


def _load_env_local(path: Path) -> None:
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip()
        if k and k not in os.environ:
            os.environ[k] = v


def _load_test_pairs(path: Path, max_samples: int) -> list[dict[str, str]]:
    rows = []
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line:
            continue
        rows.append(json.loads(line))
    if max_samples > 0 and len(rows) > max_samples:
        # Deterministic uniform sampling so small subsets cover the whole split
        step = len(rows) / max_samples
        rows = [rows[int(i * step)] for i in range(max_samples)]
    return rows


def _score_direction(
    hyps: list[str],
    refs: list[str],
    direction: str,
    elapsed_s: float,
) -> dict[str, Any]:
    tok = "char" if direction == "vi-ja" else "13a"
    bleu = sacrebleu.corpus_bleu(hyps, [refs], tokenize=tok)
    chrf = sacrebleu.corpus_chrf(hyps, [refs], word_order=2)
    n = max(len(hyps), 1)
    if direction == "ja-vi":
        defect_count = sum(1 for h in hyps if _CJK_OR_KANA_RE.search(h))
        defect_label = "cjk_leak_rate_pct"
    else:
        defect_count = sum(1 for h in hyps if not _CJK_OR_KANA_RE.search(h))
        defect_label = "missing_jp_rate_pct"
    return {
        "samples": len(hyps),
        "bleu": round(float(bleu.score), 2),
        "chrf_pp": round(float(chrf.score), 2),
        defect_label: round(100.0 * defect_count / n, 2),
        "total_time_s": round(elapsed_s, 2),
        "avg_latency_ms": round(1000.0 * elapsed_s / n, 1),
    }


def _run_engine_eval(
    engine_name: str,
    pairs: list[dict[str, str]],
    batch_size: int,
) -> dict[str, Any]:
    from app.services.translator import translator

    ja_inputs = [p["ja"] for p in pairs]
    vi_refs = [p["vi"] for p in pairs]
    vi_inputs = [p["vi"] for p in pairs]
    ja_refs = [p["ja"] for p in pairs]

    # Warmup single call so model load time is excluded from inference latency
    _ = translator.translate_batch(
        ["こんにちは。"],
        direction="ja-vi",
        use_db_cache=False,
        force_backend=engine_name,
    )
    _ = translator.translate_batch(
        ["Xin chào."],
        direction="vi-ja",
        use_db_cache=False,
        force_backend=engine_name,
    )

    # JA -> VI
    t0 = time.perf_counter()
    ja_vi_hyps: list[str] = []
    for i in range(0, len(ja_inputs), batch_size):
        chunk = ja_inputs[i : i + batch_size]
        res = translator.translate_batch(
            chunk,
            direction="ja-vi",
            use_db_cache=False,
            force_backend=engine_name,
        )
        ja_vi_hyps.extend(r["text"] for r in res)
    t_ja_vi = time.perf_counter() - t0
    metrics_ja_vi = _score_direction(ja_vi_hyps, vi_refs, "ja-vi", t_ja_vi)

    # VI -> JA
    t1 = time.perf_counter()
    vi_ja_hyps: list[str] = []
    for i in range(0, len(vi_inputs), batch_size):
        chunk = vi_inputs[i : i + batch_size]
        res = translator.translate_batch(
            chunk,
            direction="vi-ja",
            use_db_cache=False,
            force_backend=engine_name,
        )
        vi_ja_hyps.extend(r["text"] for r in res)
    t_vi_ja = time.perf_counter() - t1
    metrics_vi_ja = _score_direction(vi_ja_hyps, ja_refs, "vi-ja", t_vi_ja)

    # Qualitative hard cases
    hard_ja_vi = []
    for label, src in HARD_CASES_JA_VI:
        res = translator.translate_batch(
            [src], direction="ja-vi", use_db_cache=False, force_backend=engine_name
        )[0]
        hard_ja_vi.append({"label": label, "source": src, "output": res["text"], "method": res["method"]})

    hard_vi_ja = []
    for label, src in HARD_CASES_VI_JA:
        res = translator.translate_batch(
            [src], direction="vi-ja", use_db_cache=False, force_backend=engine_name
        )[0]
        hard_vi_ja.append({"label": label, "source": src, "output": res["text"], "method": res["method"]})

    t_p = time.perf_counter()
    passage_res = translator.translate_batch(
        HARD_PASSAGE_JA, direction="ja-vi", use_db_cache=False, force_backend=engine_name
    )
    passage_time_s = round(time.perf_counter() - t_p, 2)

    return {
        "engine": engine_name,
        "ja_vi": metrics_ja_vi,
        "vi_ja": metrics_vi_ja,
        "hard_ja_vi": hard_ja_vi,
        "hard_vi_ja": hard_vi_ja,
        "hard_passage": {
            "time_s": passage_time_s,
            "items": [
                {"source": src, "output": r["text"], "method": r["method"]}
                for src, r in zip(HARD_PASSAGE_JA, passage_res)
            ],
        },
        "sample_predictions_ja_vi": [
            {"ja": ja_inputs[i], "ref": vi_refs[i], "hyp": ja_vi_hyps[i]}
            for i in range(min(5, len(pairs)))
        ],
    }


def _to_markdown(reports: list[dict[str, Any]]) -> str:
    lines = [
        "# Kotoba Translation Evaluation Report",
        "",
        "## Quantitative Metrics (Held-out Test Split, DB Cache Bypassed)",
        "",
        "| Engine | Direction | Samples | BLEU | chrF++ | Defect Rate | Avg Latency |",
        "| :--- | :---: | :---: | :---: | :---: | :---: | :---: |",
    ]
    for r in reports:
        jv = r["ja_vi"]
        vj = r["vi_ja"]
        lines.append(
            f"| `{r['engine']}` | JA→VI | {jv['samples']} | **{jv['bleu']}** | **{jv['chrf_pp']}** | "
            f"{jv['cjk_leak_rate_pct']}% CJK leak | {jv['avg_latency_ms']} ms/sent |"
        )
        lines.append(
            f"| `{r['engine']}` | VI→JA | {vj['samples']} | **{vj['bleu']}** | **{vj['chrf_pp']}** | "
            f"{vj['missing_jp_rate_pct']}% no-JP | {vj['avg_latency_ms']} ms/sent |"
        )

    for r in reports:
        lines.extend(["", f"## Qualitative Hard Cases — `{r['engine']}`", ""])
        lines.append("### JA → VI")
        for item in r["hard_ja_vi"]:
            lines.append(f"- **`{item['label']}`** ({item['method']}): `{item['source']}` → {item['output']}")
        lines.append("")
        lines.append("### VI → JA")
        for item in r["hard_vi_ja"]:
            lines.append(f"- **`{item['label']}`** ({item['method']}): `{item['source']}` → {item['output']}")
        lines.append("")
        lines.append(f"### 8-Sentence Passage (`忘年会のお客様へ`, {r['hard_passage']['time_s']}s)")
        for idx, item in enumerate(r["hard_passage"]["items"], start=1):
            lines.append(f"{idx}. `{item['source']}` → {item['output']}")

    return "\n".join(lines) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(description="Benchmark Kotoba legacy vs fine-tuned GGUF translators")
    parser.add_argument("--engine", choices=("legacy", "gguf", "both"), default="legacy")
    parser.add_argument("--gguf-path", type=str, default=None)
    parser.add_argument("--test-file", type=str, default=str(DATA_DIR / "test_pairs.jsonl"))
    parser.add_argument("--max-samples", type=int, default=80)
    parser.add_argument("--batch-size", type=int, default=1)
    args = parser.parse_args()

    _load_env_local(ENV_LOCAL_PATH)
    if args.gguf_path:
        os.environ["KOTOBA_LLM_GGUF_PATH"] = str(Path(args.gguf_path).resolve())

    test_path = Path(args.test_file)
    if not test_path.exists():
        raise FileNotFoundError(f"Test split not found: {test_path}. Run build_dataset.py first.")

    pairs = _load_test_pairs(test_path, args.max_samples)
    engines = ["legacy", "gguf"] if args.engine == "both" else [args.engine]
    reports = [_run_engine_eval(eng, pairs, args.batch_size) for eng in engines]

    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    stem = f"eval_{args.engine}"
    json_path = RESULTS_DIR / f"{stem}.json"
    md_path = RESULTS_DIR / f"{stem}.md"

    payload = {"reports": reports} if len(reports) > 1 else reports[0]
    json_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    md_text = _to_markdown(reports)
    md_path.write_text(md_text, encoding="utf-8")
    print(md_text)
    print(f"Saved: {json_path} and {md_path}")


if __name__ == "__main__":
    main()
