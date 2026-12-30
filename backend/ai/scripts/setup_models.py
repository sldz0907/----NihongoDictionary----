"""Download and verify local models for the Kotoba AI service.

Downloads:
1. NLLB-200-distilled-600M in CTranslate2 INT8 format (+ sentencepiece.bpe.model)
2. PaddleOCR ONNX Japanese recognition model + japan_dict.txt + detection/cls models
"""

from __future__ import annotations

import os
import shutil
import sys
import urllib.request
from pathlib import Path

from huggingface_hub import hf_hub_download, list_repo_files, snapshot_download

ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = ROOT / "models"
NLLB_DIR = MODELS_DIR / "nllb-200-ct2"
FUGUMT_JA2EN_DIR = MODELS_DIR / "fugumt-ja-en-ct2"
VINAI_EN2VI_DIR = MODELS_DIR / "vinai-en2vi-ct2"
OCR_DIR = MODELS_DIR / "ocr"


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
    yml_path = OCR_DIR / "ppocrv5_server_rec.yml"
    dict_path = OCR_DIR / "ppocrv5_dict.txt"
    if yml_path.exists() and not dict_path.exists():
        import yaml

        cfg = yaml.safe_load(yml_path.read_text(encoding="utf-8"))
        chars = cfg["PostProcess"]["character_dict"]
        dict_path.write_text("\n".join(str(c) for c in chars) + "\n", encoding="utf-8")
        print(f"[ocr-v5] Wrote {len(chars)} tokens to {dict_path.name}")
    return OCR_DIR


def ensure_fugumt_ja2en() -> Path:
    FUGUMT_JA2EN_DIR.mkdir(parents=True, exist_ok=True)
    if (FUGUMT_JA2EN_DIR / "model.bin").exists() and (FUGUMT_JA2EN_DIR / "source.spm").exists():
        print(f"[fugumt] Already present at {FUGUMT_JA2EN_DIR}")
        return FUGUMT_JA2EN_DIR

    for repo in ("pankotaro/fugumt-ja-en-ct2-int8", "craftwise/ct2-opus-mt-ja-en-int8"):
        try:
            print(f"[fugumt] Trying {repo} ...")
            snapshot_download(
                repo_id=repo,
                local_dir=str(FUGUMT_JA2EN_DIR),
                allow_patterns=[
                    "config.json",
                    "model.bin",
                    "*vocabulary*.json",
                    "*vocabulary*.txt",
                    "source.spm",
                    "target.spm",
                ],
            )
            if (FUGUMT_JA2EN_DIR / "model.bin").exists():
                print(f"[fugumt] Ready from {repo} -> {FUGUMT_JA2EN_DIR}")
                return FUGUMT_JA2EN_DIR
        except Exception as exc:
            print(f"[fugumt] Failed {repo}: {exc}")
    raise RuntimeError("Could not download a pre-converted ja-en CT2 INT8 model.")


def ensure_vinai_en2vi() -> Path:
    import tarfile

    VINAI_EN2VI_DIR.mkdir(parents=True, exist_ok=True)
    model_bin = VINAI_EN2VI_DIR / "model.bin"
    sp_model = VINAI_EN2VI_DIR / "sentencepiece.bpe.model"
    if model_bin.exists() and sp_model.exists():
        print(f"[vinai] Already present at {VINAI_EN2VI_DIR}")
        return VINAI_EN2VI_DIR

    # 1. Try pre-converted INT8 archive first
    downloaded = False
    try:
        print("[vinai] Trying handez911/vinai-translate-en2vi-ct2-int8 ...")
        arc = hf_hub_download(
            repo_id="handez911/vinai-translate-en2vi-ct2-int8",
            filename="vinai-translate-en2vi-ct2-int8.tar.gz",
        )
        with tarfile.open(arc, "r:gz") as tf:
            tf.extractall(VINAI_EN2VI_DIR)
        # Flatten single top-level folder if archive wraps files inside one directory
        if not (VINAI_EN2VI_DIR / "model.bin").exists():
            subdirs = [d for d in VINAI_EN2VI_DIR.iterdir() if d.is_dir()]
            if len(subdirs) == 1 and (subdirs[0] / "model.bin").exists():
                sub = subdirs[0]
                for item in sub.iterdir():
                    dest = VINAI_EN2VI_DIR / item.name
                    if dest.exists():
                        if dest.is_dir():
                            shutil.rmtree(dest)
                        else:
                            dest.unlink()
                    shutil.move(str(item), str(dest))
                sub.rmdir()
        if (VINAI_EN2VI_DIR / "model.bin").exists():
            downloaded = True
            print("[vinai] Extracted handez911/vinai-translate-en2vi-ct2-int8")
    except Exception as exc:
        print(f"[vinai] Failed handez911 INT8 archive: {exc}")

    # 2. Fallback to ducphudup/vinai-translate-ctranslate-16bit (en2vi/)
    if not downloaded:
        print("[vinai] Falling back to ducphudup/vinai-translate-ctranslate-16bit (en2vi/) ...")
        snapshot_download(
            repo_id="ducphudup/vinai-translate-ctranslate-16bit",
            local_dir=str(MODELS_DIR / "_vinai_tmp"),
            allow_patterns=["en2vi/*"],
        )
        src_dir = MODELS_DIR / "_vinai_tmp" / "en2vi"
        for item in src_dir.iterdir():
            dest = VINAI_EN2VI_DIR / item.name
            if dest.exists():
                if dest.is_dir():
                    shutil.rmtree(dest)
                else:
                    dest.unlink()
            shutil.move(str(item), str(dest))
        shutil.rmtree(MODELS_DIR / "_vinai_tmp", ignore_errors=True)
        downloaded = (VINAI_EN2VI_DIR / "model.bin").exists()

    if not downloaded:
        raise RuntimeError("Could not obtain VinAI en2vi CTranslate2 model.")

    # Ensure sentencepiece.bpe.model is present
    if not sp_model.exists():
        print("[vinai] Fetching sentencepiece.bpe.model from vinai/vinai-translate-en2vi-v2 ...")
        src_sp = hf_hub_download(
            repo_id="vinai/vinai-translate-en2vi-v2",
            filename="sentencepiece.bpe.model",
        )
        shutil.copy2(src_sp, sp_model)

    print(f"[vinai] Ready at {VINAI_EN2VI_DIR}:")
    for p in sorted(VINAI_EN2VI_DIR.iterdir()):
        if p.is_file():
            print(f"   - {p.name}: {p.stat().st_size / (1024 * 1024):.2f} MB")
    return VINAI_EN2VI_DIR


def ensure_nllb() -> Path:
    NLLB_DIR.mkdir(parents=True, exist_ok=True)
    model_bin = NLLB_DIR / "model.bin"
    sp_model = NLLB_DIR / "sentencepiece.bpe.model"
    has_vocab = (NLLB_DIR / "shared_vocabulary.txt").exists() or (
        NLLB_DIR / "source_vocabulary.txt"
    ).exists()

    if model_bin.exists() and sp_model.exists() and has_vocab:
        print(f"[nllb] Already present at {NLLB_DIR}")
        return NLLB_DIR

    candidate_repos = [
        "JustFrederik/nllb-200-distilled-600M-ct2-int8",
        "entai2965/nllb-200-distilled-600M-ctranslate2",
        "michaelfeil/ct2fast-nllb-200-distilled-600M",
    ]
    downloaded_repo = None
    for repo in candidate_repos:
        try:
            print(f"[nllb] Trying {repo} ...")
            files = list_repo_files(repo)
            if "model.bin" not in files:
                continue
            snapshot_download(
                repo_id=repo,
                local_dir=str(NLLB_DIR),
                allow_patterns=[
                    "model.bin",
                    "config.json",
                    "*vocabulary*.txt",
                    "*vocabulary*.json",
                    "sentencepiece.bpe.model",
                    "tokenizer.json",
                    "tokenizer_config.json",
                ],
            )
            downloaded_repo = repo
            break
        except Exception as exc:
            print(f"[nllb] Failed {repo}: {exc}")

    if not downloaded_repo:
        raise RuntimeError("Could not download a pre-converted NLLB-200 CT2 INT8 repo.")

    if not sp_model.exists():
        print("[nllb] Fetching sentencepiece.bpe.model from facebook/nllb-200-distilled-600M ...")
        src = hf_hub_download(
            repo_id="facebook/nllb-200-distilled-600M",
            filename="sentencepiece.bpe.model",
            local_dir=str(NLLB_DIR),
        )
        if Path(src) != sp_model:
            shutil.copy2(src, sp_model)

    print(f"[nllb] Ready from {downloaded_repo} -> {NLLB_DIR}")
    for p in sorted(NLLB_DIR.iterdir()):
        if p.is_file():
            print(f"   - {p.name}: {p.stat().st_size / (1024 * 1024):.2f} MB")
    return NLLB_DIR


def _download_url(url: str, dest: Path) -> bool:
    try:
        print(f"[ocr] Downloading {url} ...")
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=60) as resp, open(dest, "wb") as out:
            shutil.copyfileobj(resp, out)
        if dest.stat().st_size < 1024:
            dest.unlink(missing_ok=True)
            return False
        return True
    except Exception as exc:
        print(f"[ocr] Download failed ({url}): {exc}")
        dest.unlink(missing_ok=True)
        return False


def ensure_ocr() -> Path:
    OCR_DIR.mkdir(parents=True, exist_ok=True)
    det_path = OCR_DIR / "ch_PP-OCRv4_det_infer.onnx"
    cls_path = OCR_DIR / "ch_ppocr_mobile_v2.0_cls_infer.onnx"
    rec_path = OCR_DIR / "japan_rec.onnx"
    dict_path = OCR_DIR / "japan_dict.txt"

    # 1. Reuse det/cls from rapidocr_onnxruntime package if available
    try:
        import rapidocr_onnxruntime

        pkg_models = Path(rapidocr_onnxruntime.__file__).resolve().parent / "models"
        if not det_path.exists():
            src_det = pkg_models / "ch_PP-OCRv4_det_infer.onnx"
            if src_det.exists():
                shutil.copy2(src_det, det_path)
                print(f"[ocr] Copied det model from rapidocr package: {det_path.name}")
        if not cls_path.exists():
            src_cls = pkg_models / "ch_ppocr_mobile_v2.0_cls_infer.onnx"
            if src_cls.exists():
                shutil.copy2(src_cls, cls_path)
                print(f"[ocr] Copied cls model from rapidocr package: {cls_path.name}")
    except Exception as exc:
        print(f"[ocr] Could not copy rapidocr defaults: {exc}")

    # 2. Download Japanese PP-OCR ONNX recognition model + dict
    if not (rec_path.exists() and dict_path.exists()):
        hf_candidates = [
            # (repo_id, rec_filename, dict_filename)
            ("breezedeus/cnstd-ppocr-japan_PP-OCRv3_rec", "japan_PP-OCRv3_rec_infer.onnx", "japan_dict.txt"),
            ("monkt/paddleocr-onnx", "languages/japanese/rec.onnx", "languages/japanese/dict.txt"),
            ("SWHL/RapidOCR", "PP-OCRv4/rec/japan_PP-OCRv4_rec_infer.onnx", "PP-OCRv4/rec/japan_dict.txt"),
            ("SWHL/RapidOCR", "PP-OCRv3/rec/japan_PP-OCRv3_rec_infer.onnx", "PP-OCRv3/rec/japan_dict.txt"),
            ("deepghs/paddleocr", "rec/japan_PP-OCRv4_rec/model.onnx", "rec/japan_PP-OCRv4_rec/dict.txt"),
            ("deepghs/paddleocr", "rec/japan_PP-OCRv3_rec/model.onnx", "rec/japan_PP-OCRv3_rec/dict.txt"),
        ]
        found = False
        for repo, rec_file, dict_file in hf_candidates:
            try:
                print(f"[ocr] Checking HF repo {repo} ({rec_file}) ...")
                files = list_repo_files(repo)
                if rec_file in files and dict_file in files:
                    r = hf_hub_download(repo_id=repo, filename=rec_file)
                    d = hf_hub_download(repo_id=repo, filename=dict_file)
                    shutil.copy2(r, rec_path)
                    shutil.copy2(d, dict_path)
                    print(f"[ocr] Downloaded Japanese rec model & dict from {repo}")
                    found = True
                    break
            except Exception as exc:
                print(f"[ocr] Failed {repo}: {exc}")

        if not found:
            # Direct URL fallbacks for official PaddleOCR japan_dict.txt / RapidOCR ONNX
            dict_urls = [
                "https://raw.githubusercontent.com/PaddlePaddle/PaddleOCR/main/ppocr/utils/dict/japan_dict.txt",
                "https://raw.githubusercontent.com/PaddlePaddle/PaddleOCR/release/2.7/ppocr/utils/dict/japan_dict.txt",
            ]
            if not dict_path.exists():
                for u in dict_urls:
                    if _download_url(u, dict_path):
                        break
            rec_urls = [
                "https://huggingface.co/monkt/paddleocr-onnx/resolve/main/languages/japanese/rec.onnx",
                "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.4.0/onnx/PP-OCRv4/rec/japan_PP-OCRv4_rec_infer.onnx",
            ]
            if not rec_path.exists():
                for u in rec_urls:
                    if _download_url(u, rec_path):
                        break

    if not rec_path.exists() or not dict_path.exists():
        raise RuntimeError(
            "Failed to obtain Japanese PP-OCR ONNX recognition model and japan_dict.txt."
        )

    # Fallback download for det/cls if not copied from rapidocr package
    if not det_path.exists():
        _download_url(
            "https://huggingface.co/monkt/paddleocr-onnx/resolve/main/detection/v3/det.onnx",
            det_path,
        )
    if not cls_path.exists():
        _download_url(
            "https://huggingface.co/monkt/paddleocr-onnx/resolve/main/classification/cls.onnx",
            cls_path,
        )

    print(f"[ocr] Models ready at {OCR_DIR}:")
    for p in sorted(OCR_DIR.iterdir()):
        if p.is_file():
            print(f"   - {p.name}: {p.stat().st_size / (1024 * 1024):.2f} MB")
    return OCR_DIR


def verify_load() -> None:
    print("[verify] Checking CTranslate2 + SentencePiece ...")
    import ctranslate2
    import sentencepiece as spm

    tr = ctranslate2.Translator(str(NLLB_DIR), device="cpu", compute_type="int8", intra_threads=4)
    sp = spm.SentencePieceProcessor(model_file=str(NLLB_DIR / "sentencepiece.bpe.model"))
    src_tokens = ["jpn_Jpan"] + sp.encode("天気がいいから散歩しましょう。", out_type=str) + ["</s>"]
    res = tr.translate_batch([src_tokens], target_prefix=[["vie_Latn"]], beam_size=4, max_decoding_length=128)
    out = sp.decode(res[0].hypotheses[0][1:])
    print(f"[verify] NLLB ja->vi: {out}")

    print("[verify] Checking RapidOCR Japanese ...")
    from rapidocr_onnxruntime import RapidOCR

    kwargs = {
        "det_model_path": str(OCR_DIR / "ch_PP-OCRv4_det_infer.onnx"),
        "rec_model_path": str(OCR_DIR / "japan_rec.onnx"),
        "rec_keys_path": str(OCR_DIR / "japan_dict.txt"),
    }
    cls_p = OCR_DIR / "ch_ppocr_mobile_v2.0_cls_infer.onnx"
    if cls_p.exists():
        kwargs["cls_model_path"] = str(cls_p)
    ocr = RapidOCR(**kwargs)
    print(f"[verify] RapidOCR initialized successfully: {type(ocr).__name__}")

    print("[verify] Checking SudachiPy ...")
    from sudachipy import Dictionary, Tokenizer

    tk = Dictionary().create()
    ms = [m.surface() + "/" + m.dictionary_form() for m in tk.tokenize("天気がいいから散歩しましょう。", Tokenizer.SplitMode.C)]
    print(f"[verify] SudachiPy tokens: {ms}")


if __name__ == "__main__":
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    ensure_ppocrv5()
    ensure_fugumt_ja2en()
    ensure_nllb()
    ensure_vinai_en2vi()
    ensure_ocr()
    if "--no-verify" not in sys.argv:
        verify_load()
    print("[done] All models downloaded and verified.")
