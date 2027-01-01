from __future__ import annotations

import json
import logging
import math
import re
import threading
from typing import Any

from app.config import (
    CPU_INTER_THREADS,
    CPU_INTRA_THREADS,
    FUGUMT_JA2EN_DIR,
    NLLB_DIR,
    TRANSLATOR_BACKEND,
    VINAI_EN2VI_DIR,
    resolve_gguf_model_path,
)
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
_LEGAL_CONTEXT_RE = re.compile(r"[刑判決懲役裁判有罪罰]")
_CJK_PUNCT_MAP = str.maketrans({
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
})


def split_sentences(text: str, direction: str) -> list[str]:
    text = text.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not text:
        return []
    splitter = _JA_SPLIT_RE if direction == "ja-vi" else _VI_SPLIT_RE
    parts = [p.strip() for p in splitter.split(text) if p and p.strip()]
    return parts if parts else [text]


def _score_to_confidence(score: float | None) -> float:
    if score is None:
        return 0.85
    conf = math.exp(max(score, -5.0))
    return round(min(max(conf, 0.05), 0.99), 4)


def _kanji_ratio(text: str) -> float:
    jp = [c for c in text if "\u3040" <= c <= "\u30ff" or "\u4e00" <= c <= "\u9fff"]
    if not jp:
        return 1.0
    kanji = sum(1 for c in jp if "\u4e00" <= c <= "\u9fff")
    return kanji / len(jp)


def _disambiguate_en_pivot(src_ja: str, en_text: str) -> str:
    """Fix common JA->EN->VI pivot homonyms before passing English to VinAI."""
    en = en_text.strip()
    if not en:
        return en
    # 天気 + "It's fine" -> "The weather is nice" (avoids VinAI turning "fine" into "Không sao")
    if ("天気" in src_ja or "てんき" in src_ja) and re.search(r"\bit'?s\s+fine\b", en, re.IGNORECASE):
        en = re.sub(r"\bit'?s\s+fine\b", "the weather is nice", en, flags=re.IGNORECASE)
    # 切手 + "check" -> "postage stamp" (avoids "tấm séc")
    if ("切手" in src_ja or "きって" in src_ja):
        en = re.sub(r"\b(?:a\s+)?check\b(?!\s+(?:in|out|up|into|on)\b)", "a postage stamp", en, flags=re.IGNORECASE)
    # 文章 / ぶんしょう without legal terms + standalone "sentence" -> "passage" (avoids "bản án")
    if ("文章" in src_ja or "ぶんしょう" in src_ja) and not _LEGAL_CONTEXT_RE.search(src_ja):
        if re.fullmatch(r"(?:it'?s\s+)?(?:a\s+|the\s+)?sentence\.?", en.strip(), re.IGNORECASE):
            en = "passage"
        else:
            en = re.sub(r"\ba\s+little\s+sentence\b", "a sentence slightly", en, flags=re.IGNORECASE)
    # ヤン -> keep "Yan" (avoid VinAI turning FuguMT's "Yang" into "Dương")
    if "ヤン" in src_ja:
        en = re.sub(r"\b(?:Mr\.?\s+|Ms\.?\s+)?Yang\b", "Yan", en)
    # お会計 / 会計 -> "the bill" (avoid "tài khoản")
    if "会計" in src_ja:
        en = re.sub(r"\b(?:your\s+|the\s+)?account\b", "the bill", en, flags=re.IGNORECASE)
    # 持ち越す -> "carry over" (more natural than "carry on")
    if "持ち越" in src_ja:
        en = re.sub(r"\bcarry\s+on\b", "carry over", en, flags=re.IGNORECASE)
    # Spatial 前は + shop/place -> "In front, there is..." (avoid "Before, it was...")
    if "前は" in src_ja and re.search(r"(?:花屋|はなや|魚屋|さかなや|パン屋|パンや|薬屋|くすりや|肉屋|にくや|店|駅|病院|郵便局|公園|学校|家|隣|となり)", src_ja):
        en = re.sub(r"^(?:Before|Previously),\s+it\s+was\b", "In front, there is", en, flags=re.IGNORECASE)
    return en


def _clean_vi_output(vi_text: str) -> str:
    out = re.sub(r"\s{2,}", " ", (vi_text or "")).strip()
    # Collapse accidental duplicated capitalized proper names (e.g. "Dương Dương" / "Jan Jan")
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
    """3-tier CTranslate2 INT8 NMT pipeline:
    1A. Exact match in PostgreSQL `dictionary.sense_examples` (`method='example'`)
    1B. Exact single-word / short term in PostgreSQL `dictionary.entry_forms` (`method='dictionary'`)
    2.  `ja-vi`: hiragana->kanji normalization -> `FuguMT-ja-en` CT2 INT8 -> pivot disambiguation -> `VinAI-Translate-en2vi-v2` CT2 INT8 (`method='fugumt-vinai'`)
        `vi-ja`: `NLLB-200` CT2 INT8 (`method='nllb-200-ct2'`)
    3.  Fallback: `NLLB-200` pivot/direct if FuguMT or VinAI is unavailable.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._fugu = None
        self._fugu_src_sp = None
        self._fugu_tgt_sp = None
        self._fugu_ready = False
        self._fugu_missing = False

        self._nllb = None
        self._nllb_sp = None
        self._nllb_ready = False

        self._vinai = None
        self._vinai_sp = None
        self._vinai_ready = False
        self._vinai_missing = False

        self._gguf = None
        self._gguf_path = None
        self._gguf_ready = False
        self._gguf_missing = False

        self._kana_to_kanji: dict[str, str] | None = None
        self._sudachi_tokenizer = None
        self._sudachi_mode = None

    def is_loaded(self) -> bool:
        return self._gguf_ready or self._fugu_ready or self._nllb_ready

    def _gguf_enabled(self, force_backend: str | None = None) -> bool:
        backend = (force_backend or TRANSLATOR_BACKEND or "auto").strip().lower()
        if backend == "legacy":
            return False
        if backend == "gguf":
            return resolve_gguf_model_path() is not None
        return resolve_gguf_model_path() is not None

    def _has_legacy_fallback(self, direction: str) -> bool:
        if direction == "ja-vi":
            return (
                (FUGUMT_JA2EN_DIR.exists() and VINAI_EN2VI_DIR.exists())
                or NLLB_DIR.exists()
            )
        return NLLB_DIR.exists()

    def active_engine(self) -> str:
        if TRANSLATOR_BACKEND != "legacy":
            gguf_path = resolve_gguf_model_path()
            if self._gguf_ready and self._gguf_path is not None:
                return f"kotoba-javi-lora-gguf ({self._gguf_path.name})"
            if gguf_path is not None:
                return f"kotoba-javi-lora-gguf (lazy: {gguf_path.name})"
        if self._fugu_ready and self._vinai_ready:
            return "fugumt-vinai"
        if FUGUMT_JA2EN_DIR.exists() and VINAI_EN2VI_DIR.exists():
            return "fugumt-vinai (lazy)"
        if NLLB_DIR.exists():
            return "nllb-200-ct2 (lazy)"
        return "unavailable"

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
            # Strictly 0 CJK/Kana characters allowed in Vietnamese output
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
        attempts = (
            (0.05, 1.12),
            (0.0, 1.18),
        )
        for temp, rep_penalty in attempts:
            try:
                with self._lock:
                    resp = self._gguf.create_completion(
                        prompt=prompt,
                        max_tokens=max_tokens,
                        temperature=temp,
                        repeat_penalty=rep_penalty,
                        stop=list(STOP_TOKENS),
                    )
                raw = resp["choices"][0]["text"]
                cleaned = strip_qwen3_artifacts(raw)
                if direction == "ja-vi":
                    cleaned = _sanitize_vi_cjk_leak(cleaned)
                if cleaned and best_effort is None:
                    best_effort = cleaned
                if self._passes_guardrail(text, cleaned, direction):
                    return cleaned
                logger.warning(
                    "GGUF output rejected by guardrail (%s, temp=%s); retrying/falling back.",
                    direction,
                    temp,
                )
            except Exception as exc:
                logger.warning("GGUF single inference failed (temp=%s): %s", temp, exc)
        if not self._has_legacy_fallback(direction) and best_effort:
            return best_effort
        return None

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

    def _ensure_kana_map(self) -> dict[str, str]:
        if self._kana_to_kanji is not None:
            return self._kana_to_kanji
        mapping: dict[str, str] = {}
        try:
            from app.services.db import db

            pool = db._get_pool()
            if pool is not None:
                with pool.connection() as conn:
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            SELECT r.lookup_key, array_agg(DISTINCT w.text)
                            FROM dictionary.form_readings fr
                            JOIN dictionary.entry_forms r ON r.id = fr.reading_form_id
                            JOIN dictionary.entry_forms w ON w.id = fr.written_form_id
                            JOIN dictionary.entries e ON e.id = fr.entry_id AND e.is_active
                            WHERE char_length(r.lookup_key) >= 3
                              AND w.text ~ '[\\u4e00-\\u9fff]'
                              AND r.lookup_key ~ '^[\\u3041-\\u3096]+$'
                              AND EXISTS (
                                SELECT 1 FROM dictionary.entry_senses s
                                WHERE s.entry_id = e.id AND s.is_active
                                  AND (
                                    'danh từ' = ANY(s.part_of_speech)
                                    OR 'tính từ na' = ANY(s.part_of_speech)
                                    OR 'noun' = ANY(s.part_of_speech)
                                    OR 'n' = ANY(s.part_of_speech)
                                    OR '名詞' = ANY(s.part_of_speech)
                                    OR 'adj-na' = ANY(s.part_of_speech)
                                  )
                              )
                            GROUP BY r.lookup_key
                            HAVING count(DISTINCT w.text) = 1
                            """
                        )
                        for kana, writings in cur.fetchall():
                            if writings and writings[0]:
                                mapping[kana] = writings[0]
        except Exception as exc:
            logger.debug("Could not build kana->kanji map: %s", exc)
        fallbacks = {
            "ゆうびんきょく": "郵便局",
            "びょういん": "病院",
            "りょうり": "料理",
            "さかな": "魚",
            "れいぞうこ": "冷蔵庫",
            "きって": "切手",
            "となり": "隣",
            "ところ": "所",
            "ともだち": "友達",
            "友だち": "友達",
            "買いもの": "買い物",
            "かいもの": "買い物",
            "パンや": "パン屋",
            "はなや": "花屋",
            "さかなや": "魚屋",
            "くすりや": "薬屋",
            "にくや": "肉屋",
            "うち": "家",
            "べんり": "便利",
            "ゆうがた": "夕方",
            "あそび": "遊び",
            "とりにく": "鶏肉",
            "ぶたにく": "豚肉",
            "ぎゅうにく": "牛肉",
            "でかけ": "出かけ",
            "きょうしつ": "教室",
            "としょかん": "図書館",
            "しょくどう": "食堂",
            "きっさてん": "喫茶店",
            "ぎんこう": "銀行",
            "こうえん": "公園",
            "びじゅつかん": "美術館",
            "くうこう": "空港",
            "ちかてつ": "地下鉄",
            "じてんしゃ": "自転車",
            "じどうしゃ": "自動車",
            "ひこうき": "飛行機",
            "でんしゃ": "電車",
            "しんぶん": "新聞",
            "ざっし": "雑誌",
            "じしょ": "辞書",
            "てがみ": "手紙",
            "しゃしん": "写真",
            "でんわ": "電話",
            "てんき": "天気",
            "ぶんしょう": "文章",
            "びょうき": "病気",
            "くすり": "薬",
            "やさい": "野菜",
            "くだもの": "果物",
            "ぎゅうにゅう": "牛乳",
            "おちゃ": "お茶",
            "おさけ": "お酒",
            "おかね": "お金",
            "じかん": "時間",
            "しごと": "仕事",
            "べんきょう": "勉強",
            "しゅくだい": "宿題",
            "りょこう": "旅行",
            "さんぽ": "散歩",
            "うんどう": "運動",
            "せんせい": "先生",
            "がくせい": "学生",
            "かいしゃ": "会社",
            "がっこう": "学校",
            "だいがく": "大学",
            "かぞく": "家族",
            "りょうしん": "両親",
            "きょうだい": "兄弟",
        }
        # High-priority textbook kana words should override ambiguous DB entries
        mapping.update(fallbacks)
        self._kana_to_kanji = mapping
        return mapping

    def _normalize_hiragana_for_mt(self, text: str) -> str:
        if _kanji_ratio(text) >= 0.35:
            return text
        kmap = self._ensure_kana_map()
        tokenizer, mode = self._ensure_tokenizer()
        if not kmap or tokenizer is None:
            return text
        # Pre-apply unambiguous long compound kana terms before token split
        for kana, kanji in (
            ("ゆうびんきょく", "郵便局"),
            ("れいぞうこ", "冷蔵庫"),
            ("ぎゅうにゅう", "牛乳"),
            ("びじゅつかん", "美術館"),
            ("としょかん", "図書館"),
            ("きっさてん", "喫茶店"),
            ("とりにく", "鶏肉"),
            ("ぶたにく", "豚肉"),
            ("ぎゅうにく", "牛肉"),
            ("買いもの", "買い物"),
            ("かいもの", "買い物"),
            ("びょういん", "病院"),
            ("りょうり", "料理"),
            ("ゆうがた", "夕方"),
            ("べんりな", "便利な"),
            ("友だち", "友達"),
            ("ともだち", "友達"),
            ("パンや", "パン屋"),
            ("はなや", "花屋"),
            ("さかなや", "魚屋"),
            ("くすりや", "薬屋"),
            ("にくや", "肉屋"),
            ("きってを", "切手を"),
            ("さかなを", "魚を"),
            ("さかなが", "魚が"),
            ("さかなの", "魚の"),
            ("さかなと", "魚と"),
        ):
            if kana in text:
                text = text.replace(kana, kanji)
        tokens = list(tokenizer.tokenize(text, mode))
        out: list[str] = []
        i = 0
        n = len(tokens)
        while i < n:
            t = tokens[i]
            s = t.surface()
            pos = t.part_of_speech()
            pos0 = pos[0] if len(pos) > 0 else ""
            pos1 = pos[1] if len(pos) > 1 else ""

            if i + 1 < n and pos0 != "助詞":
                t2 = tokens[i + 1]
                s2 = t2.surface()
                pos2_0 = t2.part_of_speech()[0] if len(t2.part_of_speech()) > 0 else ""
                pair = s + s2
                if pair in kmap:
                    out.append(kmap[pair])
                    i += 2
                    continue
                if pos0 == "名詞" and pos1 != "固有名詞" and s2 == "や" and pos2_0 == "接尾辞":
                    out.append(kmap.get(s, s) + "屋")
                    i += 2
                    continue

            if pos0 in ("名詞", "形状詞") and pos1 != "固有名詞" and s in kmap:
                out.append(kmap[s])
            else:
                out.append(s)
            i += 1
        return "".join(out)

    def _ensure_fugu(self) -> bool:
        if self._fugu_ready:
            return True
        if self._fugu_missing:
            return False
        if not (
            (FUGUMT_JA2EN_DIR / "model.bin").exists()
            and (FUGUMT_JA2EN_DIR / "source.spm").exists()
            and (FUGUMT_JA2EN_DIR / "target.spm").exists()
        ):
            self._fugu_missing = True
            return False
        with self._lock:
            if self._fugu_ready:
                return True
            if self._fugu_missing:
                return False
            try:
                import ctranslate2
                import sentencepiece as spm

                logger.info("Loading FuguMT ja-en CT2 INT8 from %s ...", FUGUMT_JA2EN_DIR)
                self._fugu = ctranslate2.Translator(
                    str(FUGUMT_JA2EN_DIR),
                    device="cpu",
                    compute_type="int8",
                    intra_threads=CPU_INTRA_THREADS,
                    inter_threads=CPU_INTER_THREADS,
                )
                self._fugu_src_sp = spm.SentencePieceProcessor(
                    model_file=str(FUGUMT_JA2EN_DIR / "source.spm")
                )
                self._fugu_tgt_sp = spm.SentencePieceProcessor(
                    model_file=str(FUGUMT_JA2EN_DIR / "target.spm")
                )
                self._fugu_ready = True
                logger.info("FuguMT ja-en CT2 INT8 ready.")
                return True
            except Exception as exc:
                logger.exception("Failed to load FuguMT CT2 model: %s", exc)
                self._fugu_missing = True
                return False

    def _ensure_nllb(self) -> None:
        if self._nllb_ready:
            return
        with self._lock:
            if self._nllb_ready:
                return
            import ctranslate2
            import sentencepiece as spm

            sp_path = NLLB_DIR / "sentencepiece.bpe.model"
            if not (NLLB_DIR / "model.bin").exists() or not sp_path.exists():
                raise RuntimeError(f"NLLB-200 CT2 model missing at {NLLB_DIR}.")
            logger.info("Loading NLLB-200 CT2 INT8 from %s ...", NLLB_DIR)
            self._nllb = ctranslate2.Translator(
                str(NLLB_DIR),
                device="cpu",
                compute_type="int8",
                intra_threads=CPU_INTRA_THREADS,
                inter_threads=CPU_INTER_THREADS,
            )
            self._nllb_sp = spm.SentencePieceProcessor(model_file=str(sp_path))
            self._nllb_ready = True
            logger.info("NLLB-200 CT2 INT8 ready.")

    def _ensure_vinai(self) -> bool:
        if self._vinai_ready:
            return True
        if self._vinai_missing:
            return False
        sp_path = VINAI_EN2VI_DIR / "sentencepiece.bpe.model"
        if not (VINAI_EN2VI_DIR / "model.bin").exists() or not sp_path.exists():
            self._vinai_missing = True
            return False
        with self._lock:
            if self._vinai_ready:
                return True
            if self._vinai_missing:
                return False
            try:
                import ctranslate2
                import sentencepiece as spm

                logger.info("Loading VinAI-Translate-en2vi CT2 INT8 from %s ...", VINAI_EN2VI_DIR)
                self._vinai = ctranslate2.Translator(
                    str(VINAI_EN2VI_DIR),
                    device="cpu",
                    compute_type="int8",
                    intra_threads=CPU_INTRA_THREADS,
                    inter_threads=CPU_INTER_THREADS,
                )
                self._vinai_sp = spm.SentencePieceProcessor(model_file=str(sp_path))
                self._vinai_ready = True
                logger.info("VinAI-Translate-en2vi CT2 INT8 ready.")
                return True
            except Exception as exc:
                logger.exception("Failed to load VinAI CT2 model: %s", exc)
                self._vinai_missing = True
                return False

    def _run_fugu_ja2en(self, texts: list[str]) -> list[tuple[str, float | None]]:
        encoded = [self._fugu_src_sp.encode(t, out_type=str) + ["</s>"] for t in texts]
        with self._lock:
            ct2_results = self._fugu.translate_batch(
                encoded,
                beam_size=4,
                length_penalty=1.0,
                no_repeat_ngram_size=3,
                max_decoding_length=192,
                max_batch_size=16,
                return_scores=True,
            )
        out: list[tuple[str, float | None]] = []
        for res in ct2_results:
            hyp = [
                tok
                for tok in (res.hypotheses[0] if res.hypotheses else [])
                if tok not in ("</s>", "<s>", "<pad>")
            ]
            decoded = re.sub(r"\s{2,}", " ", self._fugu_tgt_sp.decode(hyp)).strip()
            score = res.scores[0] if res.scores else None
            out.append((decoded, score))
        return out

    def _run_nllb(self, texts: list[str], src_lang: str, tgt_lang: str) -> list[tuple[str, float | None]]:
        self._ensure_nllb()
        encoded = [[src_lang] + self._nllb_sp.encode(t, out_type=str) + ["</s>"] for t in texts]
        target_prefix = [[tgt_lang] for _ in texts]
        with self._lock:
            ct2_results = self._nllb.translate_batch(
                encoded,
                target_prefix=target_prefix,
                beam_size=4,
                length_penalty=1.0,
                no_repeat_ngram_size=3,
                max_decoding_length=192,
                max_batch_size=16,
                return_scores=True,
            )
        out: list[tuple[str, float | None]] = []
        for res in ct2_results:
            hyp = [
                tok
                for tok in (res.hypotheses[0] if res.hypotheses else [])
                if tok not in (tgt_lang, src_lang, "</s>", "<s>", "<pad>")
            ]
            decoded = re.sub(r"\s{2,}", " ", self._nllb_sp.decode(hyp)).strip()
            if tgt_lang == "jpn_Jpan":
                decoded = re.sub(r"\.\s*$", "。", decoded)
            score = res.scores[0] if res.scores else None
            out.append((decoded, score))
        return out

    def _run_vinai_en2vi(self, english_texts: list[str]) -> list[tuple[str, float | None]]:
        encoded = [["en_XX"] + self._vinai_sp.encode(t, out_type=str) + ["</s>"] for t in english_texts]
        target_prefix = [["vi_VN"] for _ in english_texts]
        with self._lock:
            ct2_results = self._vinai.translate_batch(
                encoded,
                target_prefix=target_prefix,
                beam_size=4,
                length_penalty=1.0,
                no_repeat_ngram_size=3,
                max_decoding_length=192,
                max_batch_size=16,
                return_scores=True,
            )
        out: list[tuple[str, float | None]] = []
        for res in ct2_results:
            hyp = [
                tok
                for tok in (res.hypotheses[0] if res.hypotheses else [])
                if tok not in ("vi_VN", "en_XX", "</s>", "<s>", "<pad>")
            ]
            decoded = _clean_vi_output(self._vinai_sp.decode(hyp))
            score = res.scores[0] if res.scores else None
            out.append((decoded, score))
        return out

    def translate_batch(
        self,
        sentences: list[str],
        direction: str = "ja-vi",
        *,
        use_db_cache: bool = True,
        force_backend: str | None = None,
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
                # Still check exact 1-kanji dictionary word (e.g. 家, 猫, 水)
                if use_db_cache and len(_JP_CHAR_RE.findall(sent)) == 1 and self._is_short_dict_term(sent):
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
                # Tier 1A: Exact bilingual sentence example
                exact = db.lookup_exact_example(sent, direction=direction)
                if exact:
                    results[idx] = {
                        "source": sent,
                        "text": exact,
                        "method": "example",
                        "confidence": 0.99,
                    }
                    continue

                # Tier 1B: Exact dictionary word/term lookup (fixes 文章 / ぶんしょう -> câu văn; đoạn văn; văn bản)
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

        # Fine-tuned local Qwen3-1.7B LoRA GGUF path (with guardrail fallback to legacy)
        if self._gguf_enabled(force_backend=force_backend) and self._ensure_gguf():
            pending_sents_gguf = [sentences[i] for i in pending_indices]
            aligned = (
                self._run_gguf_passage_aligned(pending_sents_gguf, direction=direction)
                if direction == "ja-vi" and len(pending_sents_gguf) >= 2
                else None
            )
            if aligned is not None:
                for idx, src, text_out in zip(pending_indices, pending_sents_gguf, aligned):
                    results[idx] = {
                        "source": src,
                        "text": text_out,
                        "method": "kotoba-javi-lora-gguf",
                        "confidence": 0.92,
                    }
                return [r for r in results if r is not None]

            remaining_indices: list[int] = []
            for idx in pending_indices:
                src = sentences[idx]
                single_out = self._run_gguf_single(src, direction=direction)
                if single_out is not None:
                    results[idx] = {
                        "source": src,
                        "text": single_out,
                        "method": "kotoba-javi-lora-gguf",
                        "confidence": 0.90,
                    }
                else:
                    remaining_indices.append(idx)
            pending_indices = remaining_indices
            if not pending_indices:
                return [r for r in results if r is not None]

        pending_sents = [sentences[i] for i in pending_indices]

        if not self._has_legacy_fallback(direction):
            for idx, src in zip(pending_indices, pending_sents):
                results[idx] = {
                    "source": src,
                    "text": src,
                    "method": "unavailable",
                    "confidence": 0.0,
                }
            return [r for r in results if r is not None]

        if direction == "ja-vi":
            normalized_ja = [self._normalize_hiragana_for_mt(s) for s in pending_sents]
            if self._ensure_vinai():
                if self._ensure_fugu():
                    en_items = self._run_fugu_ja2en(normalized_ja)
                    method = "fugumt-vinai"
                else:
                    en_items = self._run_nllb(normalized_ja, "jpn_Jpan", "eng_Latn")
                    method = "nllb-vinai"
                en_texts = [
                    _disambiguate_en_pivot(src, en if en else norm)
                    for src, norm, (en, _) in zip(pending_sents, normalized_ja, en_items)
                ]
                vi_items = self._run_vinai_en2vi(en_texts)
                for idx, src, (_, en_score), (vi_text, vi_score) in zip(
                    pending_indices, pending_sents, en_items, vi_items
                ):
                    if "ヤン" in src:
                        vi_text = re.sub(r"\bDiêm(?:\s+Tích\s+Sơn)?\b", "Yan", vi_text)
                    c_en = _score_to_confidence(en_score)
                    c_vi = _score_to_confidence(vi_score)
                    results[idx] = {
                        "source": src,
                        "text": vi_text,
                        "method": method,
                        "confidence": round((c_en + c_vi) / 2.0, 4),
                    }
            else:
                vi_items = self._run_nllb(normalized_ja, "jpn_Jpan", "vie_Latn")
                for idx, src, (vi_text, score) in zip(pending_indices, pending_sents, vi_items):
                    results[idx] = {
                        "source": src,
                        "text": _clean_vi_output(vi_text),
                        "method": "nllb-200-ct2",
                        "confidence": _score_to_confidence(score),
                    }
        else:
            ja_items = self._run_nllb(pending_sents, "vie_Latn", "jpn_Jpan")
            for idx, src, (ja_text, score) in zip(pending_indices, pending_sents, ja_items):
                results[idx] = {
                    "source": src,
                    "text": ja_text,
                    "method": "nllb-200-ct2",
                    "confidence": _score_to_confidence(score),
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
