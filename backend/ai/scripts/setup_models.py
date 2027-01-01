"""Download and verify local models for the Kotoba GR2 AI service.

1. Hybrid PP-OCRv5 ONNX models (`ppocrv5_mobile_det`, `ppocrv5_mobile_rec`,
   `ppocrv5_server_rec`, `ppocrv5_dict.txt`).
2. Checks presence of the fine-tuned `Qwen3-1.7B` QLoRA GGUF translation model
   under `backend/ai/models/kotoba-javi-gguf/`.
"""

from __future__ import annotations

import shutil
import sys
from pathlib import Path

from huggingface_hub import hf_hub_download

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.config import KOTOBA_LLM_GGUF_DIR, OCR_DIR, resolve_gguf_model_path


def ensure_ppocrv5() -> Path:
    OCR_DIR.mkdir(parents=True, exist_ok=True)
    targets = [
        ("PaddlePaddle/PP-OCRv5_mobile_det_onnx", "inference.onnx", OCR_DIR / "ppocrv5_mobile_det.onnx"),
        ("PaddlePaddle/PP-OCRv5_mobile_rec_onnx", "inference.onnx", OCR_DIR / "ppocrv5_mobile_rec.onnx"),
        ("PaddlePaddle/PP-OCRv5_server_rec_onnx", "inference.onnx", OCR_DIR / "ppocrv5_server_rec.onnx"),
        ("PaddlePaddle/PP-OCRv5_server_rec_onnx", "inference.yml", OCR_DIR / "ppocrv5_server_rec.yml"),
    ]
    for repo, remote, dest in targets:
        if not dest.exists():
            print(f"[ocr-v5] Downloading {repo}/{remote} ...")
            cached = hf_hub_download(repo_id=repo, filename=remote)
            shutil.copy2(cached, dest)
        else:
            print(f"[ocr-v5] Present: {dest.name}")

    yml_path = OCR_DIR / "ppocrv5_server_rec.yml"
    dict_path = OCR_DIR / "ppocrv5_dict.txt"
    if yml_path.exists() and not dict_path.exists():
        import yaml

        cfg = yaml.safe_load(yml_path.read_text(encoding="utf-8"))
        chars = cfg["PostProcess"]["character_dict"]
        dict_path.write_text("\n".join(str(c) for c in chars) + "\n", encoding="utf-8")
        print(f"[ocr-v5] Wrote {len(chars)} tokens to {dict_path.name}")
    return OCR_DIR


def check_gguf_model() -> None:
    KOTOBA_LLM_GGUF_DIR.mkdir(parents=True, exist_ok=True)
    model_path = resolve_gguf_model_path()
    if model_path is None:
        print(
            f"[translator] No .gguf model found in {KOTOBA_LLM_GGUF_DIR}. "
            "Train with training/Kotoba_Qwen3_1_7B_LoRA_Colab.ipynb and place "
            "kotoba-javi-qwen3-1.7b-q4_k_m.gguf there."
        )
        return
    size_mb = round(model_path.stat().st_size / (1024 * 1024), 2)
    print(f"[translator] Active GGUF model: {model_path.name} ({size_mb} MiB)")


def main() -> None:
    ensure_ppocrv5()
    check_gguf_model()


if __name__ == "__main__":
    main()
