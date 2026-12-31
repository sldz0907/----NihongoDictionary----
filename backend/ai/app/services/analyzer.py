from __future__ import annotations

import logging
import re
import threading
from typing import Any

from app.services.db import db
from app.services.translator import split_sentences, translator

logger = logging.getLogger(__name__)

_KANJI_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff々]")
_JP_CHAR_RE = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff々]")
_KANA_ONLY_RE = re.compile(r"^[\u3040-\u30ffー]+$")
_NUM_OR_SYMBOL_RE = re.compile(r"^[0-9０-９.,/%\-①-⑳]+$")
_CONTENT_POS = {"名詞", "動詞", "形容詞", "形状詞", "副詞", "連体詞", "感動詞", "代名詞"}
_EXCLUDED_VOCAB_POS0 = {"助詞", "助動詞", "補助記号", "記号", "空白", "接頭辞", "接尾辞"}
_PUNCT_POS = {"補助記号", "空白"}
_READING_LOOKUP_POS = {"名詞", "動詞", "形容詞", "形状詞", "副詞"}

# Ultra-generic single-character particles skipped in inline grammar highlights
# (they remain searchable in the Grammar tab, while inline highlights focus on useful patterns!)
_GENERIC_INLINE_GRAMMAR_IDS = {
    "wa-topic",
    "ga-subject",
    "wo-object",
    "no-possession",
    "to-and",
    "mo-also",
    "de-place",
    "desu",
    "masu",
}

_KANA_COMMON_DISPLAY = {
    "この",
    "その",
    "あの",
    "どの",
    "いい",
    "ずっと",
    "いる",
    "する",
    "ある",
    "なる",
    "できる",
    "くださる",
    "ください",
    "とても",
    "いつも",
    "また",
    "もう",
    "まだ",
    "すぐ",
    "よく",
    "あまり",
    "少し",
    "ちょっと",
    "ぶんしょう",
}

_POS_VI_MAP = {
    "名詞": "Danh từ",
    "代名詞": "Đại từ",
    "動詞": "Động từ",
    "形容詞": "Tính từ い",
    "形状詞": "Tính từ な",
    "副詞": "Phó từ",
    "助詞": "Trợ từ",
    "助動詞": "Trợ động từ",
    "接続詞": "Liên từ",
    "連体詞": "Liên thể từ",
    "感動詞": "Thán từ",
    "接頭辞": "Tiền tố",
    "接尾辞": "Hậu tố",
    "記号": "Ký hiệu",
    "補助記号": "Dấu câu",
}


def _katakana_to_hiragana(text: str) -> str:
    return "".join(
        chr(ord(c) - 0x60) if 0x30A1 <= ord(c) <= 0x30F6 else c for c in text
    )


def _is_valid_vocab_token(tok: dict[str, Any]) -> bool:
    surface = tok["surface"]
    pos0 = tok["pos0"]
    pos1 = tok["pos1"]
    if tok["isPunct"] or not tok["isContentWord"]:
        return False
    if pos0 in _EXCLUDED_VOCAB_POS0:
        return False
    if pos1 in ("数詞", "非自立可能"):
        return False
    if _NUM_OR_SYMBOL_RE.match(surface):
        return False
    if not _JP_CHAR_RE.search(surface):
        return False
    if len(surface) == 1 and not _KANJI_RE.search(surface):
        return False
    return True


def _eval_lemma_rule_span(rule: str, tokens: list[dict[str, Any]]) -> tuple[int, int, str] | None:
    """Return (start_char, end_char, matched_text) for a POS/lemma grammar rule."""
    if not rule:
        return None
    if rule == "ni_aru":
        for i in range(len(tokens) - 1):
            if tokens[i]["lemma"] == "に" and tokens[i]["pos0"] == "助詞":
                for j in range(i + 1, min(i + 4, len(tokens))):
                    if tokens[j]["lemma"] == "ある" and tokens[j]["pos0"] in ("動詞", "助動詞"):
                        return (
                            tokens[i]["start"],
                            tokens[j]["end"],
                            "".join(t["surface"] for t in tokens[i : j + 1]),
                        )
    elif rule == "ni_iru":
        for i in range(len(tokens) - 1):
            if tokens[i]["lemma"] == "に" and tokens[i]["pos0"] == "助詞":
                for j in range(i + 1, min(i + 4, len(tokens))):
                    if tokens[j]["lemma"] == "いる" and tokens[j]["pos0"] == "動詞":
                        return (
                            tokens[i]["start"],
                            tokens[j]["end"],
                            "".join(t["surface"] for t in tokens[i : j + 1]),
                        )
    elif rule == "te_form":
        for i in range(1, len(tokens)):
            if (
                tokens[i]["surface"] in ("て", "で")
                and tokens[i]["pos0"] == "助詞"
                and tokens[i - 1]["pos0"] in ("動詞", "助動詞")
            ):
                return (
                    tokens[i - 1]["start"],
                    tokens[i]["end"],
                    tokens[i - 1]["surface"] + tokens[i]["surface"],
                )
    elif rule == "he_iku":
        for i in range(len(tokens) - 1):
            if tokens[i]["surface"] in ("へ", "に") and tokens[i]["pos0"] == "助詞":
                for j in range(i + 1, min(i + 3, len(tokens))):
                    if tokens[j]["lemma"] in ("行く", "来る", "帰る"):
                        return (
                            tokens[i]["start"],
                            tokens[j]["end"],
                            "".join(t["surface"] for t in tokens[i : j + 1]),
                        )
    elif rule == "no_join":
        for i in range(1, len(tokens) - 1):
            if (
                tokens[i]["surface"] == "の"
                and tokens[i]["pos0"] == "助詞"
                and tokens[i - 1]["pos0"] in ("名詞", "代名詞")
                and tokens[i + 1]["pos0"] == "名詞"
            ):
                return (
                    tokens[i]["start"],
                    tokens[i]["end"],
                    tokens[i - 1]["surface"] + "の" + tokens[i + 1]["surface"],
                )
    elif rule == "te_iku_kuru":
        for i in range(len(tokens) - 1):
            if tokens[i]["surface"] in ("て", "で") and tokens[i + 1]["lemma"] in ("行く", "来る"):
                return (
                    tokens[i]["start"],
                    tokens[i + 1]["end"],
                    tokens[i]["surface"] + tokens[i + 1]["surface"],
                )
    elif rule == "ga_aru":
        for i in range(len(tokens) - 1):
            if tokens[i]["surface"] == "が" and tokens[i]["pos0"] == "助詞":
                for j in range(i + 1, min(i + 3, len(tokens))):
                    if tokens[j]["lemma"] in ("ある", "いる") and tokens[j]["pos0"] == "動詞":
                        return (
                            tokens[i]["start"],
                            tokens[j]["end"],
                            "".join(t["surface"] for t in tokens[i : j + 1]),
                        )
    elif rule == "te_iru":
        for i in range(len(tokens) - 1):
            if tokens[i]["surface"] in ("て", "で") and tokens[i + 1]["lemma"] == "いる":
                return (
                    tokens[i]["start"],
                    tokens[i + 1]["end"],
                    tokens[i]["surface"] + tokens[i + 1]["surface"],
                )
    elif rule == "te_miru":
        for i in range(len(tokens) - 1):
            if tokens[i]["surface"] in ("て", "で") and tokens[i + 1]["lemma"] == "みる":
                return (
                    tokens[i]["start"],
                    tokens[i + 1]["end"],
                    tokens[i]["surface"] + tokens[i + 1]["surface"],
                )
    elif rule == "mashou":
        for i, t in enumerate(tokens):
            if t["surface"] in ("ましょう", "ましょうか"):
                start = tokens[i - 1]["start"] if i > 0 else t["start"]
                prev = tokens[i - 1]["surface"] if i > 0 else ""
                return (start, t["end"], prev + t["surface"])
    elif rule == "kara_reason":
        for i in range(1, len(tokens)):
            if tokens[i]["surface"] == "から" and tokens[i]["pos0"] == "助詞":
                prev_pos = tokens[i - 1]["pos0"]
                if prev_pos in ("動詞", "助動詞", "形容詞", "形状詞"):
                    return (
                        tokens[i - 1]["start"],
                        tokens[i]["end"],
                        tokens[i - 1]["surface"] + tokens[i]["surface"],
                    )
    elif rule.startswith("particle:"):
        target = rule.split(":", 1)[1]
        for t in tokens:
            if t["surface"] == target and t["pos0"] == "助詞":
                return (t["start"], t["end"], t["surface"])
    elif rule.startswith("aux:"):
        target = rule.split(":", 1)[1]
        for t in tokens:
            if t["lemma"] == target and t["pos0"] == "助動詞":
                return (t["start"], t["end"], t["surface"])
    return None


class JapaneseAnalyzer:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._tokenizer = None
        self._mode = None
        self._ready = False

    def is_loaded(self) -> bool:
        return self._ready

    def _ensure_loaded(self) -> None:
        if self._ready:
            return
        with self._lock:
            if self._ready:
                return
            from sudachipy import Dictionary, Tokenizer

            logger.info("Loading SudachiPy dictionary ...")
            self._tokenizer = Dictionary().tokenizer()
            self._mode = Tokenizer.SplitMode.C
            self._ready = True
            logger.info("SudachiPy ready.")

    def tokenize(self, sentence: str) -> list[dict[str, Any]]:
        self._ensure_loaded()
        with self._lock:
            morphemes = self._tokenizer.tokenize(sentence, self._mode)
        tokens: list[dict[str, Any]] = []
        cursor = 0
        for m in morphemes:
            surface = m.surface()
            start = m.begin()
            end = m.end()
            if start < cursor:
                start = cursor
            cursor = end
            if not surface.strip():
                continue
            lemma = m.dictionary_form() or surface
            reading_kata = m.reading_form() or ""
            reading = _katakana_to_hiragana(reading_kata) if reading_kata else ""
            pos_tuple = m.part_of_speech()
            pos0 = pos_tuple[0] if len(pos_tuple) > 0 else ""
            pos1 = pos_tuple[1] if len(pos_tuple) > 1 else ""
            pos_vi = _POS_VI_MAP.get(pos0, pos0)
            has_kanji = bool(_KANJI_RE.search(surface))
            tokens.append(
                {
                    "surface": surface,
                    "lemma": lemma,
                    "reading": reading,
                    "pos0": pos0,
                    "pos1": pos1,
                    "pos": pos_vi,
                    "furigana": reading if has_kanji and reading and reading != surface else None,
                    "isContentWord": pos0 in _CONTENT_POS,
                    "isPunct": pos0 in _PUNCT_POS,
                    "start": start,
                    "end": end,
                }
            )
        return tokens

    def _match_sentence_grammar(
        self,
        sentence: str,
        tokens: list[dict[str, Any]],
        points: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        if not points:
            return []
        spans: list[dict[str, Any]] = []
        seen_ids: set[str] = set()
        for gp in points:
            gid = gp["id"]
            if gid in seen_ids or gid in _GENERIC_INLINE_GRAMMAR_IDS:
                continue
            hit: tuple[int, int, str] | None = None
            rule = gp.get("lemmaRule") or ""
            pattern = gp.get("pattern") or ""

            if rule:
                hit = _eval_lemma_rule_span(rule, tokens)
            if hit is None and pattern:
                try:
                    for m in re.finditer(pattern, sentence):
                        if m.group(0):
                            hit = (m.start(), m.end(), m.group(0))
                            break
                except re.error:
                    pass
            if hit is not None:
                seen_ids.add(gid)
                spans.append(
                    {
                        "id": gid,
                        "start": hit[0],
                        "end": hit[1],
                        "matchedText": hit[2],
                        "level": gp["level"],
                        "title": gp["title"],
                        "meaning": gp["meaning"],
                        "structure": gp["structure"],
                        "note": gp["note"],
                        "examples": gp["examples"],
                    }
                )
        # Prefer longer/more specific grammar spans first
        spans.sort(key=lambda sp: (sp["start"], -(sp["end"] - sp["start"])))
        return spans

    def analyze(self, text: str, skip_translation: bool = False) -> dict[str, Any]:
        cleaned = (text or "").strip()
        if not cleaned:
            return {
                "text": "",
                "sentences": [],
                "vocabulary": [],
                "grammar": [],
                "engine": {"tokenizer": "sudachipy", "translator": translator.active_engine()},
            }

        sentences = split_sentences(cleaned, "ja-vi")
        tokenized_sentences = [self.tokenize(s) for s in sentences]
        grammar_points = db.load_grammar_points()

        lookup_candidates: list[str] = []
        for toks in tokenized_sentences:
            for t in toks:
                if not _is_valid_vocab_token(t):
                    continue
                lookup_candidates.append(t["lemma"])
                lookup_candidates.append(t["surface"])
                if (
                    _KANA_ONLY_RE.match(t["surface"])
                    and len(t["surface"]) >= 2
                    and t["pos0"] in _READING_LOOKUP_POS
                    and t["reading"]
                ):
                    lookup_candidates.append(t["reading"])
        dict_map = db.lookup_words(lookup_candidates)

        if skip_translation:
            translations = [
                {"text": "", "confidence": 0.0, "method": "pending"}
                for _ in sentences
            ]
        else:
            translations = translator.translate_batch(sentences, direction="ja-vi")

        sentence_results: list[dict[str, Any]] = []
        vocab_agg: dict[str, dict[str, Any]] = {}
        grammar_agg: dict[str, dict[str, Any]] = {}

        for sent, toks, tr in zip(sentences, tokenized_sentences, translations):
            g_spans = self._match_sentence_grammar(sent, toks, grammar_points)
            for sp in g_spans:
                if sp["id"] not in grammar_agg:
                    grammar_agg[sp["id"]] = {
                        "id": sp["id"],
                        "level": sp["level"],
                        "title": sp["title"],
                        "meaning": sp["meaning"],
                        "structure": sp["structure"],
                        "note": sp["note"],
                        "examples": sp["examples"],
                        "matchedText": sp["matchedText"],
                    }

            enriched_tokens: list[dict[str, Any]] = []
            for t in toks:
                valid_vocab = _is_valid_vocab_token(t)
                hit = None
                if valid_vocab:
                    hit = dict_map.get(t["lemma"]) or dict_map.get(t["surface"])
                    if (
                        hit is None
                        and _KANA_ONLY_RE.match(t["surface"])
                        and len(t["surface"]) >= 2
                        and t["pos0"] in _READING_LOOKUP_POS
                        and t["reading"]
                    ):
                        hit = dict_map.get(t["reading"])

                display_word = hit["headword"] if hit else t["lemma"]
                if (
                    hit
                    and _KANA_ONLY_RE.match(t["surface"])
                    and (t["surface"] in _KANA_COMMON_DISPLAY or t["lemma"] in _KANA_COMMON_DISPLAY)
                ):
                    display_word = t["lemma"] if _KANA_ONLY_RE.match(t["lemma"]) else t["surface"]

                overlapping_gids = [
                    sp["id"]
                    for sp in g_spans
                    if t["start"] < sp["end"] and sp["start"] < t["end"]
                ]

                enriched_tokens.append(
                    {
                        "surface": t["surface"],
                        "lemma": t["lemma"],
                        "headword": display_word if hit else None,
                        "reading": hit["reading"] if hit and hit.get("reading") else t["reading"],
                        "pos": t["pos"],
                        "furigana": t["furigana"],
                        "entryId": hit["entryId"] if hit else None,
                        "hanViet": hit.get("hanViet") if hit else None,
                        "meaningVi": hit["meaningVi"] if hit else None,
                        "isContentWord": valid_vocab,
                        "start": t["start"],
                        "end": t["end"],
                        "grammarIds": overlapping_gids,
                    }
                )
                if valid_vocab and hit:
                    agg_key = str(hit["entryId"]) if hit["entryId"] is not None else t["lemma"]
                    if agg_key not in vocab_agg:
                        vocab_agg[agg_key] = {
                            "entryId": str(hit["entryId"]) if hit["entryId"] is not None else None,
                            "word": display_word,
                            "reading": hit["reading"] or t["reading"],
                            "hanViet": hit.get("hanViet"),
                            "lemma": t["lemma"],
                            "meaningVi": hit["meaningVi"] or "",
                            "hasVi": hit["hasVi"],
                            "pos": t["pos"],
                            "jlptLevel": hit["jlptLevel"],
                            "count": 1,
                        }
                    else:
                        vocab_agg[agg_key]["count"] += 1

            sentence_results.append(
                {
                    "text": sent,
                    "translation": tr["text"],
                    "translationConfidence": tr["confidence"],
                    "method": tr["method"],
                    "tokens": enriched_tokens,
                    "grammarSpans": g_spans,
                }
            )

        vocab_list = sorted(
            vocab_agg.values(),
            key=lambda x: (not x["hasVi"], -x["count"], x["word"]),
        )

        return {
            "text": cleaned,
            "sentences": sentence_results,
            "vocabulary": vocab_list,
            "grammar": list(grammar_agg.values()),
            "engine": {
                "tokenizer": "sudachipy",
                "translator": translator.active_engine(),
            },
        }


analyzer = JapaneseAnalyzer()
