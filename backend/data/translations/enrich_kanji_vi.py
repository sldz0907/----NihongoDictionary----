"""Populate Vietnamese meanings (`dictionary.kanji.meanings_vi`) for Joyo and dictionary kanji.

Uses local NLLB-200 CT2 INT8 (en -> vi) in batches, prioritizing kanji that appear in
`dictionary.form_kanji` and `public/kanji-model/common_kanji.txt`.
"""

from __future__ import annotations

import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend" / "ai"))

from app.config import CPU_INTER_THREADS, CPU_INTRA_THREADS, NLLB_DIR, resolve_db_dsn


def clean_vi_meaning(text: str) -> str:
    t = text.strip().strip("\"'`.,;:")
    t = re.sub(r"\s{2,}", " ", t)
    if t and t[0].isalpha():
        t = t[0].lower() + t[1:]
    return t.strip()


def split_meanings(text: str) -> list[str]:
    parts = [clean_vi_meaning(p) for p in re.split(r"[;；,/]", text) if p.strip()]
    seen: set[str] = set()
    out: list[str] = []
    for p in parts:
        if not p or len(p) > 60:
            continue
        k = p.lower()
        if k in seen:
            continue
        seen.add(k)
        out.append(p)
    return out[:6]


def main() -> None:
    import ctranslate2
    import psycopg
    import sentencepiece as spm

    dsn = resolve_db_dsn()
    if not dsn:
        raise RuntimeError("Database DSN not configured.")

    common_file = ROOT / "public" / "kanji-model" / "common_kanji.txt"
    common_chars = set(common_file.read_text(encoding="utf-8").strip()) if common_file.exists() else set()

    with psycopg.connect(dsn) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT k.character, k.meanings_en,
                       EXISTS (SELECT 1 FROM dictionary.form_kanji fk WHERE fk.character = k.character) AS in_dict
                FROM dictionary.kanji k
                WHERE cardinality(k.meanings_vi) = 0
                  AND cardinality(k.meanings_en) > 0
                ORDER BY in_dict DESC, k.character
                """
            )
            all_rows = cur.fetchall()

    # Keep all kanji that appear in dictionary entries OR Joyo common_kanji.txt
    targets = [
        (ch, meanings_en)
        for ch, meanings_en, in_dict in all_rows
        if in_dict or ch in common_chars
    ]
    print(f"[kanji-vi] Found {len(targets)} target kanji needing Vietnamese meanings (out of {len(all_rows)} empty).")
    if not targets:
        return

    print(f"[kanji-vi] Loading NLLB-200 CT2 INT8 from {NLLB_DIR} ...")
    tr = ctranslate2.Translator(
        str(NLLB_DIR),
        device="cpu",
        compute_type="int8",
        intra_threads=CPU_INTRA_THREADS,
        inter_threads=CPU_INTER_THREADS,
    )
    sp = spm.SentencePieceProcessor(model_file=str(NLLB_DIR / "sentencepiece.bpe.model"))

    # Batch translate concise joined English glosses -> Vietnamese
    prompts = ["; ".join(ens[:4]) for _, ens in targets]
    batch_size = 64
    t0 = time.perf_counter()
    updates: list[tuple[list[str], str]] = []

    for start in range(0, len(prompts), batch_size):
        chunk = prompts[start : start + batch_size]
        encoded = [["eng_Latn"] + sp.encode(p, out_type=str) + ["</s>"] for p in chunk]
        prefix = [["vie_Latn"] for _ in chunk]
        results = tr.translate_batch(
            encoded,
            target_prefix=prefix,
            beam_size=2,
            max_decoding_length=48,
            max_batch_size=batch_size,
        )
        for (ch, ens), res in zip(targets[start : start + batch_size], results):
            hyp = [tok for tok in res.hypotheses[0] if tok not in ("vie_Latn", "</s>", "<s>", "<pad>")]
            decoded = sp.decode(hyp).strip()
            meanings = split_meanings(decoded)
            if not meanings and decoded:
                meanings = [clean_vi_meaning(decoded)]
            if meanings:
                updates.append((meanings, ch))
        done = min(start + batch_size, len(prompts))
        if done % 320 == 0 or done == len(prompts):
            print(f"[kanji-vi] Translated {done}/{len(prompts)} ({time.perf_counter() - t0:.1f}s)")

    with psycopg.connect(dsn) as conn:
        with conn.cursor() as cur:
            cur.executemany(
                "UPDATE dictionary.kanji SET meanings_vi = %s WHERE character = %s AND cardinality(meanings_vi) = 0",
                updates,
            )
            cur.execute("SELECT count(*) FROM dictionary.kanji WHERE cardinality(meanings_vi) > 0")
            total_with_vi = cur.fetchone()[0]
        conn.commit()

    print(f"[kanji-vi] Updated {len(updates)} rows. Total kanji with meanings_vi = {total_with_vi}.")


if __name__ == "__main__":
    main()
