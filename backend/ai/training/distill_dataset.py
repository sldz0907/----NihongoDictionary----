"""Optional Gemini Teacher distillation script to polish Kotoba JA<->VI pairs.

Usage (from Kotoba/backend/ai):
    .venv/Scripts/python.exe training/distill_dataset.py --limit 500 --batch-size 15

Reads GEMINI_API_KEY from environment or backend/ai/.env.local (never printed).
Outputs resumable JSONL to training/data/distilled_pairs.jsonl.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

AI_ROOT = Path(__file__).resolve().parent.parent
TRAINING_DIR = Path(__file__).resolve().parent
DATA_DIR = TRAINING_DIR / "data"
ENV_LOCAL_PATH = AI_ROOT / ".env.local"

if str(AI_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_ROOT))

from app.config import resolve_db_dsn

DEFAULT_MODELS = (
    "gemini-3.1-flash-lite",
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash",
    "gemma-4-26b-a4b-it",
)
_CJK_OR_KANA_RE = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff々]")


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


def _strip_fence(text: str) -> str:
    t = text.strip()
    if not t.startswith("```"):
        return t
    parts = t.splitlines()
    if len(parts) >= 2 and parts[-1].strip().startswith("```"):
        return "\n".join(parts[1:-1]).strip()
    return t


def _call_teacher(
    api_key: str,
    models: tuple[str, ...],
    cooldowns: dict[str, float],
    items: list[tuple[str, str]],
) -> tuple[list[str], str] | None:
    payload_pairs = [{"ja": ja, "draft_vi": vi} for ja, vi in items]
    prompt = (
        "You are refining a Japanese-Vietnamese parallel corpus for fine-tuning a dictionary model.\n"
        f"For each of the {len(items)} items below, produce a natural, accurate, idiomatic Vietnamese translation "
        "matching the Japanese meaning and register (resolve omitted subjects naturally when obvious, keep meaning faithful).\n"
        f"Return ONLY a valid JSON array of EXACTLY {len(items)} Vietnamese strings (no markdown, no explanations).\n\n"
        f"Input JSON:\n{json.dumps(payload_pairs, ensure_ascii=False)}"
    )
    body = json.dumps(
        {
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"temperature": 0.2, "maxOutputTokens": 4096},
        }
    ).encode("utf-8")

    for model in models:
        now = time.time()
        if cooldowns.get(model, 0) > now:
            continue
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        req = urllib.request.Request(
            url,
            data=body,
            method="POST",
            headers={
                "Content-Type": "application/json",
                "x-goog-api-key": api_key,
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            cooldowns[model] = now + (65 if exc.code == 429 else 45)
            continue
        except Exception:
            cooldowns[model] = now + 45
            continue

        parts = (
            data.get("candidates", [{}])[0]
            .get("content", {})
            .get("parts", [])
        )
        raw_text = "".join(
            p.get("text", "") for p in parts if not p.get("thought")
        )
        cleaned = _strip_fence(raw_text)
        start = cleaned.find("[")
        end = cleaned.rfind("]")
        if start < 0 or end <= start:
            continue
        try:
            arr = json.loads(cleaned[start : end + 1])
        except json.JSONDecodeError:
            continue
        if not isinstance(arr, list) or len(arr) != len(items):
            continue
        out = [str(x).strip() for x in arr]
        if any(not s or _CJK_OR_KANA_RE.search(s) for s in out):
            continue
        return out, model
    return None


def main() -> None:
    import psycopg

    parser = argparse.ArgumentParser(description="Distill natural JA->VI targets using Gemini Teacher")
    parser.add_argument("--limit", type=int, default=500)
    parser.add_argument("--batch-size", type=int, default=15)
    parser.add_argument("--sleep", type=float, default=1.2)
    parser.add_argument("--out", type=str, default=str(DATA_DIR / "distilled_pairs.jsonl"))
    args = parser.parse_args()

    _load_env_local(ENV_LOCAL_PATH)
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY not found in environment or backend/ai/.env.local")

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    done_ja: set[str] = set()
    if out_path.exists():
        for raw in out_path.read_text(encoding="utf-8").splitlines():
            if not raw.strip():
                continue
            try:
                obj = json.loads(raw)
                done_ja.add(obj["ja"].strip())
            except Exception:
                continue

    dsn = resolve_db_dsn()
    if not dsn:
        raise RuntimeError("Database DSN not found.")

    candidates: list[tuple[str, str]] = []
    with psycopg.connect(dsn, connect_timeout=15) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT japanese, vietnamese
                FROM dictionary.sense_examples
                WHERE japanese IS NOT NULL AND vietnamese IS NOT NULL
                ORDER BY id
                """
            )
            for ja, vi in cur.fetchall():
                ja_s = (ja or "").strip()
                vi_s = (vi or "").strip()
                if ja_s and vi_s and ja_s not in done_ja:
                    candidates.append((ja_s, vi_s))
                if len(candidates) >= args.limit:
                    break

    print(f"Already distilled: {len(done_ja)} | Pending this run: {len(candidates)}")
    if not candidates:
        return

    cooldowns: dict[str, float] = {}
    written = 0
    with out_path.open("a", encoding="utf-8") as fh:
        for start in range(0, len(candidates), args.batch_size):
            batch = candidates[start : start + args.batch_size]
            res = _call_teacher(api_key, DEFAULT_MODELS, cooldowns, batch)
            if res is None:
                print(f"Batch {start}..{start + len(batch)} skipped (all models unavailable/rate-limited).")
                time.sleep(max(args.sleep, 3.0))
                continue
            refined, model = res
            for (ja_s, draft_vi), new_vi in zip(batch, refined):
                fh.write(
                    json.dumps(
                        {"ja": ja_s, "vi": new_vi, "draft_vi": draft_vi, "teacher": model},
                        ensure_ascii=False,
                    )
                    + "\n"
                )
                written += 1
            fh.flush()
            print(f"[{written}/{len(candidates)}] refined via {model}")
            time.sleep(args.sleep)

    print(f"Done. Wrote {written} refined pairs to {out_path}")


if __name__ == "__main__":
    main()
