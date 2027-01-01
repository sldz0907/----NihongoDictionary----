from __future__ import annotations

import json
import logging
import re
import threading
from typing import Any

from app.config import CPU_INTRA_THREADS, resolve_gguf_model_path
from training.prompts import (
    STOP_TOKENS,
    build_chat_messages,
    format_qwen3_no_think,
    strip_qwen3_artifacts,
)

logger = logging.getLogger(__name__)

LANG_CODES = {
    "ja-vi": ("jpn_Jpan", "vie_Latn"),
    "vi-ja": ("vie_Latn", "jpn_Jpan"),
}

_JA_SPLIT_RE = re.compile(r"(?<=[。！？!?])\s*|\n+")
_VI_SPLIT_RE = re.compile(r"(?<=[.!?])\s+|\n+")
_JP_CHAR_RE = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff々]")
_LATIN_CHAR_RE = re.compile(r"[A-Za-zÀ-ỹà-ỹĐđ]")
_CLAUSE_PUNCT_RE = re.compile(r"[。！？!?、，,]")
_CJK_PUNCT_MAP = str.maketrans(
    {
        "。": ".",
        "、": ",",
        "！": "!",
        "？": "?",
        "「": '"',
        "」": '"',
        "『": '"',
        "』": '"',
        "（": "(",
        "）": ")",
    }
)


def split_sentences(text: str, direction: str) -> list[str]:
    text = text.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not text:
        return []
    splitter = _JA_SPLIT_RE if direction == "ja-vi" else _VI_SPLIT_RE
    parts = [p.strip() for p in splitter.split(text) if p and p.strip()]
    return parts if parts else [text]


def _clean_vi_output(vi_text: str) -> str:
    out = re.sub(r"\s{2,}", " ", (vi_text or "")).strip()
    out = re.sub(r"\b([A-ZĐÀ-Ỹ][a-zà-ỹ]{1,12})\s+\1\b", r"\1", out)
    out = re.sub(r"\s+([.,!?;:])", r"\1", out)
    return out


def _sanitize_vi_cjk_leak(vi_text: str) -> str:
    out = (vi_text or "").translate(_CJK_PUNCT_MAP)
    cjk_hits = _JP_CHAR_RE.findall(out)
    if cjk_hits and len(cjk_hits) <= 2 and _LATIN_CHAR_RE.search(out):
        out = _JP_CHAR_RE.sub("", out)
    return _clean_vi_output(out)


class KotobaTranslator:
    """Kotoba GR2 local translation engine (Tier 2 fallback behind Cloud Cascade):

    1A. Exact sentence match in PostgreSQL `dictionary.sense_examples` (`method='example'`)
    1B. Exact short word/term match in PostgreSQL `dictionary.entry_forms` (`method='dictionary'`)
    2.  Self-trained `Qwen3-1.7B QLoRA` (`Q4_K_M` GGUF via `llama-cpp-python`), supporting
        both single-sentence 2-way translation and context-aware aligned JSON-array passages,
        protected by a strict 0-CJK guardrail for `ja-vi` output.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._gguf = None
        self._gguf_path = None
        self._gguf_ready = False
        self._gguf_missing = False
        self._sudachi_tokenizer = None
        self._sudachi_mode = None

    def is_loaded(self) -> bool:
        return self._gguf_ready

    def active_engine(self) -> str:
        gguf_path = resolve_gguf_model_path()
        if self._gguf_ready and self._gguf_path is not None:
            return f"kotoba-javi-lora-gguf ({self._gguf_path.name})"
        if gguf_path is not None:
            return f"kotoba-javi-lora-gguf (lazy: {gguf_path.name})"
        return "unavailable"

    def _ensure_tokenizer(self):
        if self._sudachi_tokenizer is not None:
            return self._sudachi_tokenizer, self._sudachi_mode
        try:
            from sudachipy import Dictionary, Tokenizer

            self._sudachi_tokenizer = Dictionary().tokenizer()
            self._sudachi_mode = Tokenizer.SplitMode.C
        except Exception as exc:
            logger.debug("SudachiPy unavailable in translator: %s", exc)
        return self._sudachi_tokenizer, self._sudachi_mode

    def _is_short_dict_term(self, text: str) -> bool:
        cleaned = (text or "").strip().strip("。！？!?「」『』()（） ")
        if not cleaned or len(cleaned) > 14 or _CLAUSE_PUNCT_RE.search(cleaned):
            return False
        tokenizer, mode = self._ensure_tokenizer()
        if tokenizer is None:
            return len(cleaned) <= 6
        morphemes = list(tokenizer.tokenize(cleaned, mode))
        return 1 <= len(morphemes) <= 2

    def _ensure_gguf(self) -> bool:
        if self._gguf_ready:
            return True
        gguf_path = resolve_gguf_model_path()
        if gguf_path is None:
            self._gguf_missing = True
            return False
        if self._gguf_missing and self._gguf_path == gguf_path:
            return False
        with self._lock:
            if self._gguf_ready and self._gguf_path == gguf_path:
                return True
            try:
                from llama_cpp import Llama

                logger.info("Loading fine-tuned GGUF model: %s", gguf_path.name)
                self._gguf = Llama(
                    model_path=str(gguf_path),
                    n_ctx=2048,
                    n_threads=CPU_INTRA_THREADS,
                    n_batch=256,
                    verbose=False,
                )
                self._gguf_path = gguf_path
                self._gguf_ready = True
                self._gguf_missing = False
                return True
            except Exception as exc:
                logger.warning("Failed to load GGUF model %s: %s", gguf_path, exc)
                self._gguf_path = gguf_path
                self._gguf_missing = True
                return False

    @staticmethod
    def _has_excessive_repetition(text: str) -> bool:
        if len(text) < 24:
            return False
        return bool(re.search(r"(.{6,20}?)\1{3,}", text))

    def _passes_guardrail(self, src: str, out: str, direction: str) -> bool:
        if not out:
            return False
        if self._has_excessive_repetition(out):
            return False
        if direction == "ja-vi":
            if _JP_CHAR_RE.search(out):
                return False
            if len(src) >= 2 and not _LATIN_CHAR_RE.search(out):
                return False
            if len(out) > max(len(src) * 14, 140):
                return False
        else:
            if not _JP_CHAR_RE.search(out):
                return False
            if len(out) > max(len(src) * 6, 100):
                return False
        return True

    def _run_gguf_single(self, text: str, direction: str) -> str | None:
        if not self._ensure_gguf() or self._gguf is None:
            return None
        messages = build_chat_messages(text, direction=direction)
        prompt = format_qwen3_no_think(messages, add_generation_prompt=True)
        max_tokens = min(max(len(text) * 4 + 64, 96), 512)
        best_effort: str | None = None
        for temp, rep_penalty in ((0.05, 1.12), (0.0, 1.18)):
            try:
                with self._lock:
                    resp = self._gguf.create_completion(
                        prompt=prompt,
                        max_tokens=max_tokens,
                        temperature=temp,
                        repeat_penalty=rep_penalty,
                        stop=list(STOP_TOKENS),
                    )
                cleaned = strip_qwen3_artifacts(resp["choices"][0]["text"])
                if direction == "ja-vi":
                    cleaned = _sanitize_vi_cjk_leak(cleaned)
                if cleaned and best_effort is None:
                    best_effort = cleaned
                if self._passes_guardrail(text, cleaned, direction):
                    return cleaned
                logger.warning(
                    "GGUF output rejected by guardrail (%s, temp=%s); retrying.",
                    direction,
                    temp,
                )
            except Exception as exc:
                logger.warning("GGUF single inference failed (temp=%s): %s", temp, exc)
        return best_effort

    def _run_gguf_passage_aligned(
        self,
        sentences: list[str],
        direction: str = "ja-vi",
    ) -> list[str] | None:
        if direction != "ja-vi" or not (2 <= len(sentences) <= 12):
            return None
        total_chars = sum(len(s) for s in sentences)
        if total_chars > 1200:
            return None
        if not self._ensure_gguf() or self._gguf is None:
            return None
        messages = build_chat_messages(sentences, direction=direction, passage=True)
        prompt = format_qwen3_no_think(messages, add_generation_prompt=True)
        max_tokens = min(max(total_chars * 5 + 160, 256), 1200)
        try:
            with self._lock:
                resp = self._gguf.create_completion(
                    prompt=prompt,
                    max_tokens=max_tokens,
                    temperature=0.05,
                    repeat_penalty=1.1,
                    stop=list(STOP_TOKENS),
                )
            raw = strip_qwen3_artifacts(resp["choices"][0]["text"])
            start = raw.find("[")
            end = raw.rfind("]")
            if start < 0 or end <= start:
                return None
            parsed = json.loads(raw[start : end + 1])
            if not isinstance(parsed, list) or len(parsed) != len(sentences):
                return None
            cleaned_list: list[str] = []
            for src, item in zip(sentences, parsed):
                out = _sanitize_vi_cjk_leak(str(item))
                if not self._passes_guardrail(src, out, direction):
                    return None
                cleaned_list.append(out)
            return cleaned_list
        except Exception as exc:
            logger.warning("GGUF aligned passage failed (%s); falling back to single.", exc)
            return None

    def translate_batch(
        self,
        sentences: list[str],
        direction: str = "ja-vi",
        *,
        use_db_cache: bool = True,
    ) -> list[dict[str, Any]]:
        if direction not in LANG_CODES:
            raise ValueError(f"Unsupported direction: {direction}")
        if not sentences:
            return []

        from app.services.db import db

        results: list[dict[str, Any] | None] = [None] * len(sentences)
        pending_indices: list[int] = []
        for idx, sent in enumerate(sentences):
            if direction == "ja-vi" and len(_JP_CHAR_RE.findall(sent)) < 2:
                if (
                    use_db_cache
                    and len(_JP_CHAR_RE.findall(sent)) == 1
                    and self._is_short_dict_term(sent)
                ):
                    word_hit = db.lookup_exact_word(sent, direction=direction)
                    if word_hit:
                        results[idx] = {
                            "source": sent,
                            "text": word_hit["text"],
                            "method": "dictionary",
                            "confidence": 0.99,
                        }
                        continue
                results[idx] = {
                    "source": sent,
                    "text": sent,
                    "method": "passthrough",
                    "confidence": 1.0,
                }
                continue

            if use_db_cache:
                exact = db.lookup_exact_example(sent, direction=direction)
                if exact:
                    results[idx] = {
                        "source": sent,
                        "text": exact,
                        "method": "example",
                        "confidence": 0.99,
                    }
                    continue

                if direction == "ja-vi" and self._is_short_dict_term(sent):
                    word_hit = db.lookup_exact_word(sent, direction=direction)
                    if word_hit:
                        results[idx] = {
                            "source": sent,
                            "text": word_hit["text"],
                            "method": "dictionary",
                            "confidence": 0.99,
                        }
                        continue

            pending_indices.append(idx)

        if not pending_indices:
            return [r for r in results if r is not None]

        if self._ensure_gguf():
            pending_sents = [sentences[i] for i in pending_indices]
            aligned = (
                self._run_gguf_passage_aligned(pending_sents, direction=direction)
                if direction == "ja-vi" and len(pending_sents) >= 2
                else None
            )
            if aligned is not None:
                for idx, src, text_out in zip(pending_indices, pending_sents, aligned):
                    results[idx] = {
                        "source": src,
                        "text": text_out,
                        "method": "kotoba-javi-lora-gguf",
                        "confidence": 0.92,
                    }
                return [r for r in results if r is not None]

            for idx in pending_indices:
                src = sentences[idx]
                single_out = self._run_gguf_single(src, direction=direction)
                results[idx] = {
                    "source": src,
                    "text": single_out if single_out is not None else src,
                    "method": "kotoba-javi-lora-gguf" if single_out is not None else "unavailable",
                    "confidence": 0.90 if single_out is not None else 0.0,
                }
        else:
            for idx in pending_indices:
                src = sentences[idx]
                results[idx] = {
                    "source": src,
                    "text": src,
                    "method": "unavailable",
                    "confidence": 0.0,
                }

        return [r for r in results if r is not None]

    def translate(self, text: str, direction: str = "ja-vi") -> dict[str, Any]:
        cleaned = (text or "").strip()
        if not cleaned:
            return {
                "source": "",
                "text": "",
                "direction": direction,
                "method": self.active_engine(),
                "confidence": 0.0,
                "parts": [],
                "issue": "EMPTY_TEXT",
            }
        from app.services.db import db

        exact = db.lookup_exact_example(cleaned, direction=direction)
        if exact:
            part = {
                "source": cleaned,
                "text": exact,
                "method": "example",
                "confidence": 0.99,
            }
            return {
                "source": cleaned,
                "text": exact,
                "direction": direction,
                "method": "example",
                "confidence": 0.99,
                "parts": [part],
                "issue": None,
            }

        if direction == "ja-vi" and self._is_short_dict_term(cleaned):
            word_hit = db.lookup_exact_word(cleaned, direction=direction)
            if word_hit:
                part = {
                    "source": cleaned,
                    "text": word_hit["text"],
                    "method": "dictionary",
                    "confidence": 0.99,
                }
                return {
                    "source": cleaned,
                    "text": word_hit["text"],
                    "direction": direction,
                    "method": "dictionary",
                    "confidence": 0.99,
                    "parts": [part],
                    "issue": None,
                }

        parts = split_sentences(cleaned, direction)
        translated_parts = self.translate_batch(parts, direction=direction)
        joiner = " " if direction == "ja-vi" else ""
        joined = joiner.join(p["text"] for p in translated_parts if p["text"]).strip()
        avg_conf = (
            round(
                sum(p["confidence"] for p in translated_parts) / len(translated_parts),
                4,
            )
            if translated_parts
            else 0.0
        )
        primary_method = (
            translated_parts[0]["method"] if translated_parts else self.active_engine()
        )
        return {
            "source": cleaned,
            "text": joined,
            "direction": direction,
            "method": primary_method,
            "confidence": avg_conf,
            "parts": translated_parts,
            "issue": None,
        }


translator = KotobaTranslator()
