from __future__ import annotations

import json
import os
import re
from pathlib import Path

AI_ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = AI_ROOT / "models"
NLLB_DIR = Path(os.getenv("KOTOBA_NLLB_DIR", str(MODELS_DIR / "nllb-200-ct2")))
FUGUMT_JA2EN_DIR = Path(
    os.getenv("KOTOBA_FUGUMT_JA2EN_DIR", str(MODELS_DIR / "fugumt-ja-en-ct2"))
)
VINAI_EN2VI_DIR = Path(
    os.getenv("KOTOBA_VINAI_EN2VI_DIR", str(MODELS_DIR / "vinai-en2vi-ct2"))
)
OCR_DIR = Path(os.getenv("KOTOBA_OCR_DIR", str(MODELS_DIR / "ocr")))
OCR_V5_DET = OCR_DIR / "ppocrv5_mobile_det.onnx"
OCR_V5_REC_MOBILE = OCR_DIR / "ppocrv5_mobile_rec.onnx"
OCR_V5_REC_SERVER = OCR_DIR / "ppocrv5_server_rec.onnx"
OCR_V5_DICT = OCR_DIR / "ppocrv5_dict.txt"

KOTOBA_LLM_GGUF_DIR = Path(
    os.getenv("KOTOBA_LLM_GGUF_DIR", str(MODELS_DIR / "kotoba-javi-gguf"))
)
TRANSLATOR_BACKEND = os.getenv("KOTOBA_TRANSLATOR_BACKEND", "auto").strip().lower()


def resolve_gguf_model_path() -> Path | None:
    """Return explicit KOTOBA_LLM_GGUF_PATH or newest *.gguf in KOTOBA_LLM_GGUF_DIR."""
    explicit = os.getenv("KOTOBA_LLM_GGUF_PATH", "").strip()
    if explicit:
        p = Path(explicit)
        if p.is_file():
            return p
    if not KOTOBA_LLM_GGUF_DIR.exists():
        return None
    candidates = sorted(
        (p for p in KOTOBA_LLM_GGUF_DIR.glob("*.gguf") if p.is_file()),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    return candidates[0] if candidates else None

CPU_INTRA_THREADS = int(os.getenv("KOTOBA_CPU_INTRA_THREADS", "4"))
CPU_INTER_THREADS = int(os.getenv("KOTOBA_CPU_INTER_THREADS", "1"))

HOST = os.getenv("KOTOBA_AI_HOST", "127.0.0.1")
PORT = int(os.getenv("KOTOBA_AI_PORT", "8001"))

ALLOWED_ORIGINS = [
    o.strip()
    for o in os.getenv(
        "KOTOBA_AI_ALLOWED_ORIGINS",
        "http://localhost:5174,http://127.0.0.1:5174,https://localhost:7043",
    ).split(",")
    if o.strip()
]


def _parse_dotnet_conn_string(conn_str: str) -> str:
    """Convert a Npgsql key=value connection string to libpq/psycopg DSN."""
    parts = {}
    for chunk in conn_str.split(";"):
        if "=" not in chunk:
            continue
        k, v = chunk.split("=", 1)
        parts[k.strip().lower()] = v.strip()
    host = parts.get("host", "127.0.0.1")
    port = parts.get("port", "55432")
    db = parts.get("database", "kotoba")
    user = parts.get("username") or parts.get("user id") or "kotoba"
    password = parts.get("password", "")
    return f"host={host} port={port} dbname={db} user={user} password={password}"


def _read_user_secrets_dsn() -> str | None:
    """Read ConnectionStrings:Kotoba from .NET User Secrets if present."""
    appdata = os.getenv("APPDATA")
    if not appdata:
        return None
    secrets_root = Path(appdata) / "Microsoft" / "UserSecrets"
    if not secrets_root.exists():
        return None
    # Check csproj UserSecretsId if available
    csproj = AI_ROOT.parent / "src" / "Kotoba.Api" / "Kotoba.Api.csproj"
    candidate_dirs = []
    if csproj.exists():
        m = re.search(r"<UserSecretsId>([^<]+)</UserSecretsId>", csproj.read_text(encoding="utf-8"))
        if m:
            candidate_dirs.append(secrets_root / m.group(1).strip())
    for d in secrets_root.iterdir():
        if d.is_dir() and d not in candidate_dirs:
            candidate_dirs.append(d)
    for d in candidate_dirs:
        sf = d / "secrets.json"
        if not sf.exists():
            continue
        try:
            data = json.loads(sf.read_text(encoding="utf-8-sig"))
            conn = data.get("ConnectionStrings:Kotoba") or (
                data.get("ConnectionStrings", {}).get("Kotoba")
                if isinstance(data.get("ConnectionStrings"), dict)
                else None
            )
            if conn:
                return _parse_dotnet_conn_string(conn)
        except Exception:
            continue
    return None


def resolve_db_dsn() -> str | None:
    if os.getenv("KOTOBA_DB_DSN"):
        return os.environ["KOTOBA_DB_DSN"]
    if os.getenv("ConnectionStrings__Kotoba"):
        return _parse_dotnet_conn_string(os.environ["ConnectionStrings__Kotoba"])
    if os.getenv("KOTOBA_DB_PASSWORD"):
        host = os.getenv("KOTOBA_DB_HOST", "127.0.0.1")
        port = os.getenv("KOTOBA_DB_PORT", "55432")
        db = os.getenv("KOTOBA_DB_NAME", "kotoba")
        user = os.getenv("KOTOBA_DB_USER", "kotoba")
        pw = os.environ["KOTOBA_DB_PASSWORD"]
        return f"host={host} port={port} dbname={db} user={user} password={pw}"
    return _read_user_secrets_dsn()
