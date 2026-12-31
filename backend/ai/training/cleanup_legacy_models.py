"""Safely remove legacy pre-trained MT models after verifying fine-tuned GGUF.

Dry-run by default. Pass --apply to actually delete the legacy model directories.

Usage (from Kotoba/backend/ai):
    .venv/Scripts/python.exe training/cleanup_legacy_models.py
    .venv/Scripts/python.exe training/cleanup_legacy_models.py --apply
"""

from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

AI_ROOT = Path(__file__).resolve().parent.parent
if str(AI_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_ROOT))

from app.config import (
    FUGUMT_JA2EN_DIR,
    NLLB_DIR,
    VINAI_EN2VI_DIR,
    resolve_gguf_model_path,
)

LEGACY_DIRS = (
    ("FuguMT ja-en CT2", FUGUMT_JA2EN_DIR),
    ("VinAI en-vi CT2", VINAI_EN2VI_DIR),
    ("NLLB-200 CT2", NLLB_DIR),
)


def _dir_size_mb(path: Path) -> float:
    if not path.exists():
        return 0.0
    total = sum(f.stat().st_size for f in path.rglob("*") if f.is_file())
    return round(total / (1024 * 1024), 2)


def main() -> None:
    parser = argparse.ArgumentParser(description="Clean up legacy CTranslate2 MT models")
    parser.add_argument("--apply", action="store_true", help="Actually delete directories")
    args = parser.parse_args()

    gguf_path = resolve_gguf_model_path()
    if gguf_path is None:
        print(
            "ABORT: No fine-tuned .gguf model found in backend/ai/models/kotoba-javi-gguf/. "
            "Place and verify your trained GGUF model before removing legacy models."
        )
        sys.exit(1)

    print(f"Found active fine-tuned GGUF: {gguf_path} ({round(gguf_path.stat().st_size / (1024 * 1024), 2)} MB)")
    total_mb = 0.0
    for label, path in LEGACY_DIRS:
        size_mb = _dir_size_mb(path)
        exists = path.exists()
        status = f"{size_mb} MB" if exists else "not present"
        print(f"  - {label}: {path} [{status}]")
        if exists:
            total_mb += size_mb
            if args.apply:
                shutil.rmtree(path)
                print(f"    -> DELETED")

    if args.apply:
        print(f"Done. Reclaimed {round(total_mb, 2)} MB.")
    else:
        print(f"Dry-run only. Would reclaim {round(total_mb, 2)} MB. Re-run with --apply to delete.")


if __name__ == "__main__":
    main()
