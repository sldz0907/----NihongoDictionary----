"""Build clean, leak-free bidirectional JA<->VI ChatML dataset for Kotoba QLoRA.

Usage (from Kotoba/backend/ai):
    .venv/Scripts/python.exe training/build_dataset.py
    .venv/Scripts/python.exe training/build_dataset.py --distilled training/data/distilled_pairs.jsonl
"""

from __future__ import annotations

import argparse
import json
import os
import random
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

AI_ROOT = Path(__file__).resolve().parent.parent
TRAINING_DIR = Path(__file__).resolve().parent
DATA_DIR = TRAINING_DIR / "data"
RESULTS_DIR = TRAINING_DIR / "results"
CORRECTIONS_PATH = TRAINING_DIR / "corrections.jsonl"
ENV_LOCAL_PATH = AI_ROOT / ".env.local"

if str(AI_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_ROOT))
if str(TRAINING_DIR) not in sys.path:
    sys.path.insert(0, str(TRAINING_DIR))

from app.config import resolve_db_dsn
from prompts import build_chat_messages

_JP_RE = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff々]")
_CJK_OR_KANA_RE = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff々]")
_LATIN_RE = re.compile(r"[A-Za-zÀ-ỹà-ỹĐđ]")
_WS_RE = re.compile(r"\s+")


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


def _norm_text(s: str) -> str:
    return _WS_RE.sub(" ", unicodedata.normalize("NFC", s or "")).strip()


def _ja_key(s: str) -> str:
    return _norm_text(s).rstrip("。！？!?. ")


def _validate_pair(ja: str, vi: str) -> str | None:
    if not ja or not vi:
        return "empty"
    if len(ja) < 2 or len(ja) > 300:
        return "ja_len"
    if len(vi) < 2 or len(vi) > 600:
        return "vi_len"
    if not _JP_RE.search(ja):
        return "no_jp"
    if not _LATIN_RE.search(vi):
        return "no_latin"
    if _CJK_OR_KANA_RE.search(vi):
        return "cjk_in_vi"
    ratio = len(vi) / max(len(ja), 1)
    if ratio < 0.2 or ratio > 12.0:
        return "length_ratio"
    return None


def _load_db_pairs() -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    import psycopg

    dsn = resolve_db_dsn()
    if not dsn:
        raise RuntimeError(
            "Database DSN not found. Ensure KOTOBA_DB_DSN is set in backend/ai/.env.local."
        )
    sense_rows: list[dict[str, str]] = []
    grammar_rows: list[dict[str, str]] = []
    with psycopg.connect(dsn, connect_timeout=15) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT japanese, vietnamese
                FROM dictionary.sense_examples
                WHERE japanese IS NOT NULL AND vietnamese IS NOT NULL
                """
            )
            for ja, vi in cur.fetchall():
                sense_rows.append(
                    {"ja": _norm_text(ja), "vi": _norm_text(vi), "source": "sense_examples"}
                )

            cur.execute(
                """
                SELECT slug, level, examples
                FROM dictionary.grammar_points
                WHERE examples IS NOT NULL
                """
            )
            for slug, level, examples in cur.fetchall():
                if isinstance(examples, str):
                    try:
                        examples = json.loads(examples)
                    except json.JSONDecodeError:
                        continue
                if not isinstance(examples, list):
                    continue
                for item in examples:
                    if isinstance(item, list) and len(item) >= 2:
                        ja = _norm_text(str(item[0]))
                        vi = _norm_text(str(item[1]))
                        grammar_rows.append(
                            {
                                "ja": ja,
                                "vi": vi,
                                "source": "grammar_points",
                                "meta": f"{level}:{slug}",
                            }
                        )
    return sense_rows, grammar_rows


def _load_corrections(path: Path) -> tuple[list[dict[str, str]], list[dict[str, Any]]]:
    singles: list[dict[str, str]] = []
    passages: list[dict[str, Any]] = []
    if not path.exists():
        return singles, passages
    for line_no, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        obj = json.loads(line)
        kind = obj.get("type", "single")
        if kind == "passage":
            ja_s = [_norm_text(x) for x in obj.get("ja_sentences", [])]
            vi_s = [_norm_text(x) for x in obj.get("vi_sentences", [])]
            if len(ja_s) >= 2 and len(ja_s) == len(vi_s):
                passages.append(
                    {
                        "ja_sentences": ja_s,
                        "vi_sentences": vi_s,
                        "source": obj.get("source", "corrections"),
                    }
                )
        else:
            singles.append(
                {
                    "ja": _norm_text(obj.get("ja", "")),
                    "vi": _norm_text(obj.get("vi", "")),
                    "source": obj.get("source", "corrections"),
                }
            )
    return singles, passages


def _load_distilled(path: Path | None) -> dict[str, dict[str, str]]:
    if not path or not path.exists():
        return {}
    mapping: dict[str, dict[str, str]] = {}
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line:
            continue
        obj = json.loads(line)
        ja = _norm_text(obj.get("ja", ""))
        vi = _norm_text(obj.get("vi", ""))
        if not _validate_pair(ja, vi):
            mapping[_ja_key(ja)] = {"ja": ja, "vi": vi, "source": "distilled"}
    return mapping


def _write_jsonl(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as fh:
        for row in rows:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")


def _expand_pair(ja: str, vi: str, source: str) -> list[dict[str, Any]]:
    return [
        {
            "messages": build_chat_messages(ja, direction="ja-vi", target=vi),
            "direction": "ja-vi",
            "task_type": "single",
            "source": source,
        },
        {
            "messages": build_chat_messages(vi, direction="vi-ja", target=ja),
            "direction": "vi-ja",
            "task_type": "single",
            "source": source,
        },
    ]


def _expand_passage(
    ja_sentences: list[str],
    vi_sentences: list[str],
    source: str,
) -> dict[str, Any]:
    return {
        "messages": build_chat_messages(
            ja_sentences,
            direction="ja-vi",
            target=vi_sentences,
            passage=True,
        ),
        "direction": "ja-vi",
        "task_type": "passage",
        "source": source,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Build leak-free Kotoba JA<->VI QLoRA dataset")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--val-ratio", type=float, default=0.05)
    parser.add_argument("--test-ratio", type=float, default=0.05)
    parser.add_argument("--synthetic-passages", type=int, default=300)
    parser.add_argument("--correction-repeat", type=int, default=3)
    parser.add_argument("--distilled", type=str, default=None)
    parser.add_argument("--out-dir", type=str, default=str(DATA_DIR))
    args = parser.parse_args()

    _load_env_local(ENV_LOCAL_PATH)
    rng = random.Random(args.seed)
    out_dir = Path(args.out_dir)

    sense_rows, grammar_rows = _load_db_pairs()
    correction_singles, correction_passages = _load_corrections(CORRECTIONS_PATH)
    distilled_path = Path(args.distilled) if args.distilled else (out_dir / "distilled_pairs.jsonl")
    distilled_map = _load_distilled(distilled_path if distilled_path.exists() else None)

    raw_counts = {
        "sense_examples": len(sense_rows),
        "grammar_points": len(grammar_rows),
        "corrections_single": len(correction_singles),
        "corrections_passage": len(correction_passages),
        "distilled_overrides": len(distilled_map),
    }

    dropped = Counter()
    dedup_seen: set[tuple[str, str]] = set()
    source_priority = {"corrections": 3, "distilled": 2, "grammar_points": 1, "sense_examples": 0}
    grouped_by_ja: dict[str, list[dict[str, str]]] = defaultdict(list)

    # Process corrections last or by priority so corrections win duplicate (ja, vi)
    all_raw = sense_rows + grammar_rows + correction_singles
    for row in all_raw:
        ja = row["ja"]
        vi = row["vi"]
        src = row["source"]

        # Apply Teacher distillation override only for non-correction rows
        key = _ja_key(ja)
        if src != "corrections" and key in distilled_map:
            ja = distilled_map[key]["ja"]
            vi = distilled_map[key]["vi"]
            src = "distilled"

        reason = _validate_pair(ja, vi)
        if reason:
            dropped[reason] += 1
            continue

        dedup_key = (ja, vi)
        if dedup_key in dedup_seen:
            dropped["duplicate"] += 1
            continue
        dedup_seen.add(dedup_key)

        grouped_by_ja[key].append({"ja": ja, "vi": vi, "source": src})

    # Keep highest-priority record per ja_key (avoid duplicate source sentences across splits)
    # Corrections single entries are explicitly pinned to train + test? NO: zero leakage!
    # Keep ALL pairs from curated passages pinned to TRAIN so passage-eval stays strictly documented.
    passage_ja_keys = {
        _ja_key(s)
        for p in correction_passages
        for s in p["ja_sentences"]
    }

    pinned_train_groups: list[dict[str, str]] = []
    splittable_by_source: dict[str, list[dict[str, str]]] = defaultdict(list)

    for key, candidates in grouped_by_ja.items():
        candidates.sort(key=lambda r: source_priority.get(r["source"], 0), reverse=True)
        best = candidates[0]
        if best["source"] == "corrections" or key in passage_ja_keys:
            pinned_train_groups.append(best)
        else:
            splittable_by_source[best["source"]].append(best)

    train_base: list[dict[str, str]] = list(pinned_train_groups)
    val_base: list[dict[str, str]] = []
    test_base: list[dict[str, str]] = []

    for src, items in sorted(splittable_by_source.items()):
        rng.shuffle(items)
        n = len(items)
        n_test = max(1, round(n * args.test_ratio))
        n_val = max(1, round(n * args.val_ratio))
        test_base.extend(items[:n_test])
        val_base.extend(items[n_test : n_test + n_val])
        train_base.extend(items[n_test + n_val :])

    # Verify ZERO ja_key leakage across train / val / test
    train_keys = {_ja_key(r["ja"]) for r in train_base}
    val_keys = {_ja_key(r["ja"]) for r in val_base}
    test_keys = {_ja_key(r["ja"]) for r in test_base}
    assert not (train_keys & test_keys), "Data leakage detected: train ∩ test != ∅"
    assert not (train_keys & val_keys), "Data leakage detected: train ∩ val != ∅"
    assert not (val_keys & test_keys), "Data leakage detected: val ∩ test != ∅"

    # Build final ChatML splits
    train_rows: list[dict[str, Any]] = []
    for r in train_base:
        repeat = args.correction_repeat if r["source"] == "corrections" else 1
        for _ in range(repeat):
            train_rows.extend(_expand_pair(r["ja"], r["vi"], r["source"]))

    # Curated passages (upweighted in train only)
    passage_train_count = 0
    for p in correction_passages:
        if all(_validate_pair(j, v) is None for j, v in zip(p["ja_sentences"], p["vi_sentences"])):
            for _ in range(args.correction_repeat):
                train_rows.append(_expand_passage(p["ja_sentences"], p["vi_sentences"], p["source"]))
                passage_train_count += 1

    # Synthetic multi-sentence aligned JSON-array passages built STRICTLY from train_base
    synth_pool = [r for r in train_base if 5 <= len(r["ja"]) <= 80]
    rng.shuffle(synth_pool)
    synth_created = 0
    cursor = 0
    for _ in range(args.synthetic_passages):
        chunk_len = rng.randint(2, 4)
        if cursor + chunk_len > len(synth_pool):
            rng.shuffle(synth_pool)
            cursor = 0
        chunk = synth_pool[cursor : cursor + chunk_len]
        cursor += chunk_len
        if len(chunk) < 2:
            break
        train_rows.append(
            _expand_passage(
                [c["ja"] for c in chunk],
                [c["vi"] for c in chunk],
                "synthetic_passage",
            )
        )
        synth_created += 1

    rng.shuffle(train_rows)

    val_rows: list[dict[str, Any]] = []
    for r in val_base:
        val_rows.extend(_expand_pair(r["ja"], r["vi"], r["source"]))

    test_rows: list[dict[str, Any]] = []
    for r in test_base:
        test_rows.extend(_expand_pair(r["ja"], r["vi"], r["source"]))

    test_pairs = [
        {"ja": r["ja"], "vi": r["vi"], "source": r["source"]}
        for r in test_base
    ]

    _write_jsonl(out_dir / "train.jsonl", train_rows)
    _write_jsonl(out_dir / "val.jsonl", val_rows)
    _write_jsonl(out_dir / "test.jsonl", test_rows)
    _write_jsonl(out_dir / "test_pairs.jsonl", test_pairs)

    stats = {
        "seed": args.seed,
        "raw_counts": raw_counts,
        "dropped_counts": dict(dropped),
        "unique_ja_groups": len(grouped_by_ja),
        "base_pairs": {
            "train": len(train_base),
            "val": len(val_base),
            "test": len(test_base),
            "total": len(train_base) + len(val_base) + len(test_base),
        },
        "chatml_examples": {
            "train": len(train_rows),
            "val": len(val_rows),
            "test": len(test_rows),
            "train_directions": dict(Counter(r["direction"] for r in train_rows)),
            "train_task_types": dict(Counter(r["task_type"] for r in train_rows)),
            "curated_passage_examples": passage_train_count,
            "synthetic_passage_examples": synth_created,
        },
        "source_breakdown": {
            "train": dict(Counter(r["source"] for r in train_base)),
            "val": dict(Counter(r["source"] for r in val_base)),
            "test": dict(Counter(r["source"] for r in test_base)),
        },
        "leakage_check": {
            "train_val_overlap": len(train_keys & val_keys),
            "train_test_overlap": len(train_keys & test_keys),
            "val_test_overlap": len(val_keys & test_keys),
        },
    }

    _write_jsonl(out_dir / "dataset_stats.jsonl", [stats])
    (out_dir / "dataset_stats.json").write_text(
        json.dumps(stats, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    (RESULTS_DIR / "dataset_stats.json").write_text(
        json.dumps(stats, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    print(json.dumps(stats, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
