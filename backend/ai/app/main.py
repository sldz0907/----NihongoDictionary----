from __future__ import annotations

import logging
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from app.config import ALLOWED_ORIGINS, TRANSLATOR_BACKEND, resolve_gguf_model_path
from app.services.analyzer import analyzer
from app.services.db import db
from app.services.ocr import ocr_engine
from app.services.translator import translator

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("kotoba-ai")


def _warmup_models() -> None:
    steps = [
        ("db", db.health),
        ("analyzer", analyzer._ensure_loaded),
        ("ocr", ocr_engine._ensure_loaded),
    ]
    if TRANSLATOR_BACKEND != "legacy" and resolve_gguf_model_path() is not None:
        steps.append(("kotoba-gguf", translator._ensure_gguf))
    else:
        steps.extend([
            ("fugumt", translator._ensure_fugu),
            ("vinai", translator._ensure_vinai),
        ])
    for name, fn in steps:
        try:
            fn()
            logger.info("Warmup finished: %s", name)
        except Exception as exc:
            logger.warning("Warmup skipped for %s: %s", name, exc)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    logger.info("Kotoba AI service starting ...")
    threading.Thread(target=_warmup_models, name="kotoba-warmup", daemon=True).start()
    yield
    db.close()
    logger.info("Kotoba AI service stopped.")


app = FastAPI(title="Kotoba AI Service", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class TranslateRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000)
    direction: str = Field(default="ja-vi", pattern="^(ja-vi|vi-ja)$")


class TranslateBatchRequest(BaseModel):
    texts: list[str] = Field(..., min_length=1, max_length=200)
    direction: str = Field(default="ja-vi", pattern="^(ja-vi|vi-ja)$")


class AnalyzeRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=4000)
    skipTranslation: bool = False
    skip_translation: bool = False


@app.get("/")
def root():
    return {"service": "kotoba-ai", "status": "ready"}


@app.get("/health")
def health():
    return {
        "status": "ready",
        "models": {
            "translator": translator.active_engine(),
            "ocr": "loaded" if ocr_engine.is_loaded() else "lazy",
            "tokenizer": "loaded" if analyzer.is_loaded() else "lazy",
        },
        "db": db.health(),
    }


@app.post("/api/ai/translate")
def api_translate(req: TranslateRequest):
    try:
        return translator.translate(req.text, direction=req.direction)
    except Exception as exc:
        logger.exception("Translation failed")
        raise HTTPException(status_code=500, detail=f"Translation failed: {exc}") from exc


@app.post("/api/ai/translate-batch")
def api_translate_batch(req: TranslateBatchRequest):
    try:
        return {"translations": translator.translate_batch(req.texts, direction=req.direction)}
    except Exception as exc:
        logger.exception("Batch translation failed")
        raise HTTPException(status_code=500, detail=f"Batch translation failed: {exc}") from exc


@app.post("/api/ai/ocr")
async def api_ocr(image: UploadFile = File(...)):
    data = await image.read()
    if not data:
        raise HTTPException(status_code=400, detail="Empty image upload.")
    if len(data) > 15 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Image exceeds 15 MB limit.")
    try:
        return ocr_engine.recognize(data)
    except Exception as exc:
        logger.exception("OCR failed")
        raise HTTPException(status_code=500, detail=f"OCR failed: {exc}") from exc


@app.post("/api/ai/analyze")
def api_analyze(req: AnalyzeRequest):
    try:
        return analyzer.analyze(req.text, skip_translation=(req.skipTranslation or req.skip_translation))
    except Exception as exc:
        logger.exception("Analysis failed")
        raise HTTPException(status_code=500, detail=f"Analysis failed: {exc}") from exc
