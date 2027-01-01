from __future__ import annotations

import io
import itertools
import logging
import os
import re
import statistics
import threading
import time
from typing import Any

import cv2
import numpy as np
from PIL import Image, ImageOps

from app.config import (
    CPU_INTRA_THREADS,
    OCR_DIR,
    OCR_V5_DET,
    OCR_V5_DICT,
    OCR_V5_REC_MOBILE,
    OCR_V5_REC_SERVER,
)

logger = logging.getLogger(__name__)

_KANA_ONLY_RE = re.compile(r"^[ぁ-ゖァ-ヺー・･\s]+$")
_JP_CORE_RE = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff々〆ヵヶ]")
_JP_CHAR_RE = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff々〆ヵヶー、。！？「」『』（）]")
_SENTENCE_END_RE = re.compile(r"[。！？!?」』]$")
_CHOICE_OR_DOSAGE_RE = re.compile(
    r"^(?:[（(\[【]?\s*[0-9０-９①-⑳A-Da-d]\s*[.．)）\]】]?|[0-9０-９.,]+\s*(?:mg|ml|mL|g|錠|包|回|日|円|%|℃|km|m|cm|mm|時|分))$"
)
_ITEM_START_RE = re.compile(
    r"^(?:[1-9１-９①-⑳]\s*[.．)）\s]|[0-9０-９①-⑳]|[・●■◆▶★※\-（(【\[])"
)
_INLINE_CHOICE_SPLIT_RE = re.compile(
    r"^(?:[1-9１-９①-⑩]\s*[.．)）\s]|[（(][1-9１-９a-dA-D][）)])"
)
_HEADING_OR_SALUTATION_RE = re.compile(
    r"(?:(?:様|さん|各位|お客様|お客さま|皆さま|皆様|みなさん|みんな)へ|様|殿|より|各位|お知らせ|ご注意|注意|お願い|店主|店長|スタッフ|一同|営業時間|定休日)[。．!！]?$"
)
_MID_WORD_END_RE = re.compile(r"(?:[てでをとにはがもへの]|から|ので|けど|けれど|ため|よう|さん|くん|ちゃん)$")

# Fast deterministic repair for common OCR large-kana misreads inside long hiragana runs
_COMMON_SMALL_KANA_FIXES: tuple[tuple[str, str], ...] = (
    ("ゆうびんきよく", "ゆうびんきょく"),
    ("びよういん", "びょういん"),
    ("ぶんしよう", "ぶんしょう"),
    ("べんきよう", "べんきょう"),
    ("しゆくだい", "しゅくだい"),
    ("じゆぎよう", "じゅぎょう"),
    ("じどうしや", "じどうしゃ"),
    ("きようしつ", "きょうしつ"),
    ("としよかん", "としょかん"),
    ("しよくどう", "しょくどう"),
    ("きつさてん", "きっさてん"),
    ("ぎゆうにゆう", "ぎゅうにゅう"),
    ("きゆうきゆう", "きゅうきゅう"),
    ("にゆういん", "にゅういん"),
    ("りようり", "りょうり"),
    ("ちよつと", "ちょっと"),
    ("いっしよ", "いっしょ"),
    ("りよこう", "りょこう"),
    ("しやしん", "しゃしん"),
    ("かいしや", "かいしゃ"),
    ("でんしや", "でんしゃ"),
    ("びようき", "びょうき"),
    ("ちゆうい", "ちゅうい"),
    ("しゆみ", "しゅみ"),
    ("きつて", "きって"),
    ("ざつし", "ざっし"),
)

# Small-kana / sokuon OCR correction maps
_SMALL_TO_LARGE = str.maketrans("ゃゅょっぁぃぅぇぉャュョッァィゥェォ", "やゆよつあいうえおヤユヨツアイウエオ")
_HIRA_YOON_PREV = set("きぎしじちぢにひびぴみり")
_HIRA_SOKUON_NEXT = set("かきくけこさしすせそたちつてとぱぴぷぺぽ")
_HIRA_LARGE_TO_SMALL = {"や": "ゃ", "ゆ": "ゅ", "よ": "ょ", "つ": "っ"}
_KATA_YOON_PREV = set("キギシジチヂニヒビピミリ")
_KATA_SOKUON_NEXT = set("カキクケコサシスセソタチツテトパピプペポ")
_KATA_SMALL_VOWEL_PREV = set("フヴテデチシジ")
_KATA_LARGE_TO_SMALL = {
    "ヤ": "ャ",
    "ユ": "ュ",
    "ヨ": "ョ",
    "ツ": "ッ",
    "ア": "ァ",
    "イ": "ィ",
    "エ": "ェ",
    "オ": "ォ",
}
_PRE_SMALL_BOUNDARY = set("、。！？!?「」『』（）()[]【】 \t\n")
_KANA_RUN_RE = re.compile(r"[\u3041-\u3096ー]{3,}|[\u30a1-\u30f6ー]{3,}")
_CONTENT_POS_SET = {"名詞", "副詞", "動詞", "形容詞", "形状詞"}


def _fix_illegal_leading_small_kana(text: str) -> str:
    """Fix stray small kana at line/clause start (e.g. ャンさん -> ヤンさん)."""
    if not text:
        return text
    chars = list(text)
    small_yoon = set("ゃゅょャュョ")
    small_all = set("ゃゅょっぁぃぅぇぉャュョッァィゥェォ")
    for i, ch in enumerate(chars):
        if ch not in small_all:
            continue
        prev = chars[i - 1] if i > 0 else ""
        if not prev or prev in _PRE_SMALL_BOUNDARY:
            chars[i] = ch.translate(_SMALL_TO_LARGE)
        elif ch in small_yoon and prev not in (_HIRA_YOON_PREV | _KATA_YOON_PREV | set("テデフヴウチシジ")):
            chars[i] = ch.translate(_SMALL_TO_LARGE)
        elif ch in ("っ", "ッ") and i == 0:
            chars[i] = ch.translate(_SMALL_TO_LARGE)
    return "".join(chars)


def _confusable_positions(run: str) -> list[tuple[int, str]]:
    """Return candidate (index, small_kana_replacement) pairs in a pure-kana run."""
    pos: list[tuple[int, str]] = []
    n = len(run)
    for i, ch in enumerate(run):
        prev = run[i - 1] if i > 0 else ""
        nxt = run[i + 1] if i + 1 < n else ""
        # Hiragana yoon (や/ゆ/よ -> ゃ/ゅ/ょ)
        if ch in ("や", "ゆ", "よ") and prev in _HIRA_YOON_PREV:
            pos.append((i, _HIRA_LARGE_TO_SMALL[ch]))
        # Hiragana sokuon (つ -> っ) strictly inside word before voiceless/p-row consonant
        elif ch == "つ" and 0 < i < n - 1 and nxt in _HIRA_SOKUON_NEXT:
            pos.append((i, "っ"))
        # Katakana yoon (ヤ/ユ/ヨ -> ャ/ュ/ョ)
        elif ch in ("ヤ", "ユ", "ヨ") and prev in _KATA_YOON_PREV:
            pos.append((i, _KATA_LARGE_TO_SMALL[ch]))
        # Katakana sokuon (ツ -> ッ)
        elif ch == "ツ" and 0 < i < n - 1 and nxt in _KATA_SOKUON_NEXT:
            pos.append((i, "ッ"))
        # Katakana small vowels (フ/ヴ/テ/デ + ア/イ/エ/オ)
        elif ch in ("ア", "イ", "エ", "オ") and prev in _KATA_SMALL_VOWEL_PREV:
            pos.append((i, _KATA_LARGE_TO_SMALL[ch]))
    return pos


def _score_kana_candidate(morphemes) -> tuple[int, int, int, int]:
    """Lower is better: (oov_count, num_tokens, non_content_penalty, 0)."""
    oov = sum(1 for m in morphemes if m.is_oov())
    n_tok = len(morphemes)
    # Slightly favor single-morpheme content words (e.g. ちょっと, ぶんしょう, かいしゃ)
    non_content = 0
    if n_tok == 1:
        p0 = morphemes[0].part_of_speech()[0]
        if p0 not in _CONTENT_POS_SET:
            non_content = 1
    else:
        non_content = sum(1 for m in morphemes if m.part_of_speech()[0] not in _CONTENT_POS_SET)
    return (oov, n_tok, non_content, 0)


def _is_small_kana_variant(a: str, b: str) -> bool:
    return a != b and len(a) == len(b) and a.translate(_SMALL_TO_LARGE) == b.translate(_SMALL_TO_LARGE)


def _correct_kana_run(run: str, tokenizer, mode, known_readings: set[str] | None = None) -> str:
    # 1. If already a known modern dictionary reading in PostgreSQL (e.g. じゆう, しよう, つとめる), keep as-is!
    if known_readings and run in known_readings:
        return run

    positions = _confusable_positions(run)
    if not positions:
        return run

    if len(positions) > 6:
        cur = run
        for start in range(0, len(run) - 3, 5):
            win = cur[start : start + 8]
            win_pos = _confusable_positions(win)
            if 0 < len(win_pos) <= 6:
                fixed = _correct_kana_run(win, tokenizer, mode, known_readings)
                if fixed != win:
                    cur = cur[:start] + fixed + cur[start + len(win) :]
        return cur

    # 2. Prefer exact PostgreSQL dictionary reading match (catches ちよつと->ちょっと, ゆうびんきょく, きって, ぶんしょう, etc.)
    if known_readings:
        base = list(run)
        for r in range(1, len(positions) + 1):
            for combo in itertools.combinations(positions, r):
                chars = list(base)
                for idx, repl in combo:
                    chars[idx] = repl
                cand = "".join(chars)
                if cand in known_readings:
                    return cand

    # 3. Check SudachiPy single-token status (keep genuine single morpheme if not overridden by DB)
    orig_m = list(tokenizer.tokenize(run, mode))
    if len(orig_m) == 1 and not orig_m[0].is_oov():
        norm = orig_m[0].normalized_form()
        if _is_small_kana_variant(run, norm):
            return norm
        return run

    # 4. Fallback: SudachiPy lexicon compression (strictly fewer tokens or OOV)
    orig_score = _score_kana_candidate(orig_m)
    best = run
    best_key = (orig_score[0], orig_score[1], orig_score[2], 0)

    base = list(run)
    for r in range(1, len(positions) + 1):
        for combo in itertools.combinations(positions, r):
            chars = list(base)
            for idx, repl in combo:
                chars[idx] = repl
            cand = "".join(chars)
            cand_m = list(tokenizer.tokenize(cand, mode))
            cs = _score_kana_candidate(cand_m)
            improves = (
                cs[0] < orig_score[0]
                or (cs[0] == orig_score[0] and cs[1] < orig_score[1])
            )
            if not improves:
                continue
            key = (cs[0], cs[1], cs[2], r)
            if key < best_key:
                best_key = key
                best = cand
    return best


def _horizontal_overlap(a: dict[str, Any], b: dict[str, Any]) -> float:
    left = max(a["x1"], b["x1"])
    right = min(a["x2"], b["x2"])
    if right <= left:
        return 0.0
    min_w = max(1.0, min(a["w"], b["w"]))
    return (right - left) / min_w


def _filter_non_japanese(
    boxes: list[dict[str, Any]], median_h: float
) -> tuple[list[dict[str, Any]], int]:
    """Keep Japanese boxes plus compact choice/dosage markers next to Japanese rows.

    Drops Vietnamese/English UI headers, watermarks, URLs, and stray Latin noise.
    """
    jp_boxes = [
        b for b in boxes if _JP_CORE_RE.search(b["text"]) and b["confidence"] >= 0.45
    ]
    if not jp_boxes:
        return [], len(boxes)

    kept: list[dict[str, Any]] = list(jp_boxes)
    ignored = len(boxes) - len(jp_boxes)

    for b in boxes:
        if _JP_CORE_RE.search(b["text"]):
            continue
        txt = b["text"].strip()
        if not txt or b["confidence"] < 0.45:
            continue
        if not _CHOICE_OR_DOSAGE_RE.match(txt):
            continue
        # Only keep compact marker/dosage tokens adjacent to a real Japanese box on same row
        is_attached = False
        for jb in jp_boxes:
            if abs(b["yc"] - jb["yc"]) > 0.65 * median_h:
                continue
            gap = max(jb["x1"] - b["x2"], b["x1"] - jb["x2"], 0.0)
            if gap <= 3.0 * median_h:
                is_attached = True
                break
        if is_attached:
            kept.append(b)
            ignored -= 1

    return kept, max(0, ignored)


def _filter_furigana_and_noise(boxes: list[dict[str, Any]], median_h: float) -> list[dict[str, Any]]:
    kept: list[dict[str, Any]] = []
    for i, box in enumerate(boxes):
        txt = box["text"].strip()
        if not txt:
            continue
        if len(txt) <= 1 and box["confidence"] < 0.35:
            continue
        is_kana_only = bool(_KANA_ONLY_RE.match(txt))
        is_ruby_candidate = (
            is_kana_only and box["h"] < 0.90 * median_h
        ) or (
            len(txt) <= 4
            and box["w"] <= 3.2 * median_h
            and box["h"] <= 0.84 * median_h
        )
        if is_ruby_candidate:
            is_ruby = False
            for j, other in enumerate(boxes):
                if i == j or other["h"] <= box["h"] * 1.08:
                    continue
                if other["y1"] <= box["y1"] + 0.08 * median_h:
                    continue
                gap = other["y1"] - box["y2"]
                overlap = _horizontal_overlap(box, other)
                if overlap >= 0.45 and -0.45 * median_h <= gap <= 0.40 * median_h and other["w"] >= box["w"] * 1.35:
                    is_ruby = True
                    break
                if is_kana_only and overlap >= 0.20:
                    if box["h"] <= 0.74 * median_h and -0.45 * median_h <= gap <= 0.78 * median_h:
                        is_ruby = True
                        break
                    if (
                        len(txt) <= 3
                        and box["confidence"] < 0.78
                        and -0.45 * median_h <= gap <= 0.20 * median_h
                        and box["h"] <= 0.90 * other["h"]
                    ):
                        is_ruby = True
                        break
                if (
                    not is_kana_only
                    and len(txt) <= 2
                    and overlap >= 0.20
                    and other["h"] >= box["h"] * 1.15
                    and other["w"] >= box["w"] * 1.15
                    and -0.45 * median_h <= gap <= 0.68 * median_h
                ):
                    is_ruby = True
                    break
            if is_ruby:
                continue
        if len(txt) == 1 and box["h"] < 0.66 * median_h and box["confidence"] < 0.80:
            continue
        kept.append(box)
    return kept


def _group_into_lines(boxes: list[dict[str, Any]], median_h: float) -> list[list[dict[str, Any]]]:
    if not boxes:
        return []
    ordered = sorted(boxes, key=lambda b: (b["yc"], b["x1"]))
    lines: list[list[dict[str, Any]]] = []
    for box in ordered:
        best_line = None
        best_dist = float("inf")
        for line in lines:
            line_yc = sum(x["yc"] for x in line) / len(line)
            line_h = max(x["h"] for x in line)
            tol = max(0.55 * median_h, 0.55 * min(line_h, box["h"]))
            dist = abs(box["yc"] - line_yc)
            if dist <= tol and dist < best_dist:
                best_dist = dist
                best_line = line
        if best_line is not None:
            best_line.append(box)
        else:
            lines.append([box])
    for line in lines:
        line.sort(key=lambda b: b["x1"])
    lines.sort(key=lambda ln: sum(x["yc"] for x in ln) / len(ln))
    return lines


def _split_line_segments(line: list[dict[str, Any]], median_h: float) -> list[list[dict[str, Any]]]:
    """Split a horizontal row into separate logical lines when big gaps or choice markers appear."""
    if not line:
        return []
    segments: list[list[dict[str, Any]]] = [[line[0]]]
    for prev, cur in zip(line, line[1:]):
        nxt = cur["text"].strip()
        gap = cur["x1"] - prev["x2"]
        is_choice_split = bool(_INLINE_CHOICE_SPLIT_RE.match(nxt)) and gap > 0.6 * median_h
        is_column_split = gap > 2.2 * median_h
        if is_choice_split or is_column_split:
            segments.append([cur])
        else:
            segments[-1].append(cur)
    return segments


def _join_segment_text(seg: list[dict[str, Any]]) -> str:
    if not seg:
        return ""
    out = seg[0]["text"].strip()
    for prev, cur in zip(seg, seg[1:]):
        nxt = cur["text"].strip()
        if not nxt:
            continue
        if out and nxt and (_JP_CHAR_RE.search(out[-1]) and _JP_CHAR_RE.search(nxt[0])):
            out += nxt
        elif out and _CHOICE_OR_DOSAGE_RE.match(out) and _JP_CORE_RE.search(nxt[0]):
            out += " " + nxt
        else:
            out += nxt if _JP_CHAR_RE.search(out[-1]) else (" " + nxt)
    if _JP_CHAR_RE.search(out):
        out = re.sub(
            r"(?<=[\u3040-\u30ff\u4e00-\u9fff、。！？「」『』])\s+(?=[\u3040-\u30ff\u4e00-\u9fff、。！？「」『』])",
            "",
            out,
        )
    return out.strip()


class JapaneseOcr:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._engine = None
        self._server_rec = None
        self._server_rec_attempted = False
        self._engine_name = "ppocrv5-ja"
        self._ready = False
        self._sudachi_tokenizer = None
        self._sudachi_mode = None
        self._known_readings: set[str] | None = None

    def _ensure_known_readings(self) -> set[str]:
        if self._known_readings is not None:
            return self._known_readings
        readings: set[str] = set()
        try:
            from app.services.db import db

            pool = db._get_pool()
            if pool is not None:
                with pool.connection() as conn:
                    with conn.cursor() as cur:
                        cur.execute(
                            "SELECT DISTINCT text FROM dictionary.entry_forms WHERE kind = 'reading' AND char_length(text) >= 2"
                        )
                        for (txt,) in cur.fetchall():
                            if txt:
                                readings.add(txt)
        except Exception as exc:
            logger.debug("Could not load DB readings for OCR correction: %s", exc)
        # Ensure core hiragana readings that may appear in katakana/kanji-only forms stay accurate
        readings.update({"ぶんしょう", "ちょっと", "ゆうびんきょく", "びょういん", "きって", "りょうり", "かいしゃ", "がっこう"})
        self._known_readings = readings
        return readings

    def _ensure_tokenizer(self):
        if self._sudachi_tokenizer is not None:
            return self._sudachi_tokenizer, self._sudachi_mode
        try:
            from sudachipy import Dictionary, Tokenizer

            self._sudachi_tokenizer = Dictionary().tokenizer()
            self._sudachi_mode = Tokenizer.SplitMode.C
        except Exception as exc:
            logger.debug("SudachiPy unavailable in OCR: %s", exc)
        return self._sudachi_tokenizer, self._sudachi_mode

    def _fix_small_kana_ocr(self, text: str) -> str:
        text = _fix_illegal_leading_small_kana(text)
        for wrong, right in _COMMON_SMALL_KANA_FIXES:
            if wrong in text:
                text = text.replace(wrong, right)
        tokenizer, mode = self._ensure_tokenizer()
        if tokenizer is None:
            return text
        known = self._ensure_known_readings()
        text = _KANA_RUN_RE.sub(lambda m: _correct_kana_run(m.group(0), tokenizer, mode, known), text)
        # Fix conjugated verb te-form sokuon written as full-size つ (e.g. なつて -> なって, もつて -> もって)
        # Safe: genuine adverbs like かつて are 副詞, never 動詞 + 接続助詞 て
        tokens = list(tokenizer.tokenize(text, mode))
        if len(tokens) >= 2:
            rebuilt: list[str] = []
            for i, tok in enumerate(tokens):
                s = tok.surface()
                pos = tok.part_of_speech()
                if (
                    i + 1 < len(tokens)
                    and s.endswith("つ")
                    and pos[0] == "動詞"
                    and len(pos) >= 6
                    and ("促音便" in pos[5] or "終止形" in pos[5])
                ):
                    nxt_pos = tokens[i + 1].part_of_speech()
                    nxt_s = tokens[i + 1].surface()
                    if nxt_pos[0] == "助詞" and nxt_pos[1] == "接続助詞" and nxt_s == "て":
                        s = s[:-1] + "っ"
                rebuilt.append(s)
            text = "".join(rebuilt)
        # Normalize Japanese comma misread as middle dot after clause particles (e.g. だけで・完全に -> だけで、完全に)
        text = re.sub(r"(?<=[でがては、。])\s*・\s*(?=[\u3040-\u3096\u4e00-\u9fff])", "、", text)
        return text

    def is_loaded(self) -> bool:
        return self._ready

    def _ensure_server_rec(self):
        if self._server_rec_attempted:
            return self._server_rec
        self._server_rec_attempted = True
        if not (OCR_V5_REC_SERVER.exists() and OCR_V5_DICT.exists()):
            return None
        try:
            from rapidocr_onnxruntime.ch_ppocr_rec import TextRecognizer

            rec_cfg = {
                "model_path": str(OCR_V5_REC_SERVER),
                "rec_keys_path": str(OCR_V5_DICT),
                "rec_img_shape": [3, 48, 320],
                "rec_batch_num": 4,
                "intra_op_num_threads": max(1, CPU_INTRA_THREADS),
                "inter_op_num_threads": 1,
                "use_cuda": False,
                "use_dml": False,
                "use_cann": False,
            }
            self._server_rec = TextRecognizer(rec_cfg)
            logger.info("Hybrid PP-OCRv5 server crop recognizer ready.")
        except Exception as exc:
            logger.warning("Hybrid server rec unavailable (will rely on mobile): %s", exc)
            self._server_rec = None
        return self._server_rec

    def _refine_low_conf_boxes(self, bgr: np.ndarray, boxes: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Re-recognize up to 4 weakest boxes (0.45 <= conf < 0.78) with a 4.5s budget."""
        if self._engine_name != "ppocrv5-ja":
            return boxes
        if os.getenv("KOTOBA_OCR_HYBRID_REFINE", "0").strip().lower() not in ("1", "true", "yes", "on"):
            return boxes
        weak = [
            b for b in boxes
            if 0.45 <= b["confidence"] < 0.78
            and len(b["text"].strip()) >= 2
            and _JP_CORE_RE.search(b["text"])
        ]
        if not weak:
            return boxes
        weak.sort(key=lambda b: b["confidence"])
        weak = weak[:4]
        server_rec = self._ensure_server_rec()
        if server_rec is None:
            return boxes
        h_img, w_img = bgr.shape[:2]
        pad = 4
        deadline = time.perf_counter() + 4.5
        for b in weak:
            if time.perf_counter() >= deadline:
                logger.info("Hybrid server rec budget reached; skipping remaining crops.")
                break
            x1 = max(0, int(b["x1"]) - pad)
            y1 = max(0, int(b["y1"]) - pad)
            x2 = min(w_img, int(b["x2"]) + pad)
            y2 = min(h_img, int(b["y2"]) + pad)
            if x2 - x1 < 8 or y2 - y1 < 8:
                continue
            crop = bgr[y1:y2, x1:x2]
            try:
                with self._lock:
                    rec_out, _ = server_rec([crop])
                if not rec_out:
                    continue
                cand_text, cand_score = str(rec_out[0][0]).strip(), float(rec_out[0][1])
                if cand_text and _JP_CORE_RE.search(cand_text) and cand_score > b["confidence"]:
                    logger.info(
                        "Hybrid server rec upgraded '%s' (%.3f) -> '%s' (%.3f)",
                        b["text"], b["confidence"], cand_text, cand_score,
                    )
                    b["text"] = cand_text
                    b["confidence"] = round(cand_score, 4)
            except Exception as exc:
                logger.debug("Hybrid server rec crop pass failed: %s", exc)
        return boxes

    def _ensure_loaded(self) -> None:
        if self._ready:
            return
        with self._lock:
            if self._ready:
                return
            from rapidocr_onnxruntime import RapidOCR

            cls = OCR_DIR / "ch_ppocr_mobile_v2.0_cls_infer.onnx"
            use_v5_mobile = OCR_V5_DET.exists() and OCR_V5_REC_MOBILE.exists() and OCR_V5_DICT.exists()
            use_v5_server = OCR_V5_DET.exists() and OCR_V5_REC_SERVER.exists() and OCR_V5_DICT.exists()
            if use_v5_mobile or use_v5_server:
                rec_path = OCR_V5_REC_MOBILE if use_v5_mobile else OCR_V5_REC_SERVER
                logger.info("Loading PP-OCRv5 (%s) from %s ...", rec_path.name, OCR_DIR)
                kwargs: dict[str, Any] = {
                    "det_model_path": str(OCR_V5_DET),
                    "rec_model_path": str(rec_path),
                    "rec_keys_path": str(OCR_V5_DICT),
                    "rec_img_shape": [3, 48, 320],
                    "intra_op_num_threads": max(1, CPU_INTRA_THREADS),
                    "inter_op_num_threads": 1,
                    "det_db_thresh": 0.25,
                    "det_db_box_thresh": 0.45,
                    "det_db_unclip_ratio": 1.55,
                    "text_score": 0.35,
                }
                self._engine_name = "ppocrv5-ja"
            else:
                det = OCR_DIR / "ch_PP-OCRv4_det_infer.onnx"
                rec = OCR_DIR / "japan_rec.onnx"
                keys = OCR_DIR / "japan_dict.txt"
                if not (det.exists() and rec.exists() and keys.exists()):
                    raise RuntimeError(
                        f"Japanese OCR ONNX models missing at {OCR_DIR}. Run scripts/setup_models.py first."
                    )
                logger.info("Loading RapidOCR Japanese v3/v4 fallback from %s ...", OCR_DIR)
                kwargs = {
                    "det_model_path": str(det),
                    "rec_model_path": str(rec),
                    "rec_keys_path": str(keys),
                    "intra_op_num_threads": max(1, CPU_INTRA_THREADS),
                    "det_db_thresh": 0.25,
                    "det_db_box_thresh": 0.45,
                    "det_db_unclip_ratio": 1.6,
                    "text_score": 0.35,
                }
                self._engine_name = "rapidocr-ja"

            if cls.exists():
                kwargs["cls_model_path"] = str(cls)
                kwargs["use_cls"] = True
            self._engine = RapidOCR(**kwargs)
            self._ready = True
            logger.info("OCR engine ready: %s", self._engine_name)

    def _preprocess(self, image_bytes: bytes) -> tuple[np.ndarray, float]:
        img = Image.open(io.BytesIO(image_bytes))
        img = ImageOps.exif_transpose(img).convert("RGB")
        arr = np.array(img)
        bgr = cv2.cvtColor(arr, cv2.COLOR_RGB2BGR)
        h, w = bgr.shape[:2]
        min_edge = min(h, w)
        max_edge = max(h, w)
        if min_edge < 800 and max_edge < 1600:
            scale = min(2.0, 1000.0 / max(1, min_edge), 1600.0 / max(1, max_edge))
            if scale > 1.08:
                bgr = cv2.resize(bgr, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_CUBIC)
        elif max_edge > 1600:
            scale = 1600.0 / max_edge
            bgr = cv2.resize(bgr, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)

        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        mean_val = float(gray.mean())
        std_val = float(gray.std())
        if mean_val < 200.0 and std_val < 42.0:
            # Gentle LAB CLAHE only for dim/low-contrast photos (never wash out clean white pages!)
            lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB)
            l, a, b = cv2.split(lab)
            clahe = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8))
            l = clahe.apply(l)
            bgr = cv2.cvtColor(cv2.merge((l, a, b)), cv2.COLOR_LAB2BGR)
        return bgr, mean_val

    def _run_raw(self, bgr: np.ndarray) -> list[dict[str, Any]]:
        with self._lock:
            raw_result, _elapse = self._engine(bgr)
        if not raw_result:
            return []
        boxes: list[dict[str, Any]] = []
        for item in raw_result:
            pts, text, score = item[0], str(item[1]).strip(), float(item[2])
            if not text:
                continue
            xs = [float(p[0]) for p in pts]
            ys = [float(p[1]) for p in pts]
            x1, x2 = min(xs), max(xs)
            y1, y2 = min(ys), max(ys)
            boxes.append(
                {
                    "text": text,
                    "confidence": round(score, 4),
                    "x1": x1,
                    "y1": y1,
                    "x2": x2,
                    "y2": y2,
                    "w": x2 - x1,
                    "h": y2 - y1,
                    "yc": (y1 + y2) / 2.0,
                    "box": [[round(float(p[0]), 1), round(float(p[1]), 1)] for p in pts],
                }
            )
        return boxes

    def _score_jp_boxes(self, boxes: list[dict[str, Any]]) -> tuple[int, float]:
        jp = [b for b in boxes if _JP_CORE_RE.search(b["text"]) and b["confidence"] >= 0.45]
        if not jp:
            return 0, 0.0
        return sum(len(b["text"]) for b in jp), sum(b["confidence"] for b in jp) / len(jp)

    def recognize(self, image_bytes: bytes) -> dict[str, Any]:
        self._ensure_loaded()
        bgr, mean_brightness = self._preprocess(image_bytes)
        boxes = self._run_raw(bgr)

        # Retry inverted image for dark signs/white-on-dark labels when initial pass is weak
        if mean_brightness < 85.0:
            jp_chars, jp_conf = self._score_jp_boxes(boxes)
            if jp_chars == 0 or jp_conf < 0.65:
                inv_boxes = self._run_raw(cv2.bitwise_not(bgr))
                inv_chars, inv_conf = self._score_jp_boxes(inv_boxes)
                if inv_chars > jp_chars or (inv_chars == jp_chars and inv_conf > jp_conf + 0.05):
                    boxes = inv_boxes

        if not boxes:
            return {
                "text": "",
                "lines": [],
                "confidence": 0.0,
                "lowConfidenceCount": 0,
                "ignoredNonJapaneseCount": 0,
                "warnings": ["Không tìm thấy chữ tiếng Nhật trong ảnh."],
                "engine": "rapidocr-ja",
            }

        # Estimate main-line height using Japanese boxes first so non-JP headers don't skew median
        jp_horiz = [
            b["h"]
            for b in boxes
            if _JP_CORE_RE.search(b["text"]) and b["w"] >= b["h"] * 1.1 and len(b["text"]) >= 2
        ]
        if not jp_horiz:
            jp_horiz = [b["h"] for b in boxes if _JP_CORE_RE.search(b["text"])] or [b["h"] for b in boxes]
        median_h = statistics.median(jp_horiz) if jp_horiz else 24.0

        # Filter out non-Japanese text (Vietnamese/English headers, UI chrome, watermarks)
        jp_filtered, ignored_non_jp = _filter_non_japanese(boxes, median_h)
        if not jp_filtered:
            return {
                "text": "",
                "lines": [],
                "confidence": 0.0,
                "lowConfidenceCount": 0,
                "ignoredNonJapaneseCount": ignored_non_jp,
                "warnings": ["Không tìm thấy chữ tiếng Nhật trong ảnh."],
                "engine": "rapidocr-ja",
            }

        # Re-estimate median height on kept Japanese boxes for accurate furigana removal
        main_heights = [
            b["h"]
            for b in jp_filtered
            if _JP_CORE_RE.search(b["text"]) and b["w"] >= b["h"] * 1.1 and len(b["text"]) >= 2
        ]
        if main_heights:
            median_h = statistics.median(main_heights)

        # Eliminate ruby/furigana lines above Kanji
        cleaned = _filter_furigana_and_noise(jp_filtered, median_h)
        if not cleaned:
            cleaned = jp_filtered

        # Hybrid refinement: run PP-OCRv5 server rec ONLY on weak main-line boxes (0.45 <= conf < 0.90)
        cleaned = self._refine_low_conf_boxes(bgr, cleaned)

        grouped = _group_into_lines(cleaned, median_h)
        # Pre-compute segment rows to know body right margin before deciding paragraph wraps vs intentional newlines
        row_segments: list[tuple[list[dict[str, Any]], int, str, float, float, float, float, float]] = []
        for ln in grouped:
            segments = _split_line_segments(ln, median_h)
            for seg_idx, seg in enumerate(segments):
                raw_text = _join_segment_text(seg)
                if not raw_text:
                    continue
                text = self._fix_small_kana_ocr(raw_text).replace("，", "、")
                avg_conf = round(sum(b["confidence"] for b in seg) / len(seg), 4)
                y1 = min(b["y1"] for b in seg)
                y2 = max(b["y2"] for b in seg)
                x1 = min(b["x1"] for b in seg)
                x2 = max(b["x2"] for b in seg)
                seg_h = max(b["h"] for b in seg)
                row_segments.append((seg, seg_idx, text, avg_conf, x1, y1, x2, y2, seg_h))

        long_x2 = sorted(r[6] for r in row_segments if r[1] == 0 and len(r[2]) >= 8)
        body_right_margin = (
            long_x2[min(len(long_x2) - 1, int(len(long_x2) * 0.8))]
            if long_x2
            else max((r[6] for r in row_segments), default=0.0)
        )

        lines_out: list[dict[str, Any]] = []
        assembled: list[str] = []
        prev_y2 = None
        prev_x1 = None
        prev_x2 = None
        prev_h = median_h
        prev_text = ""
        prev_was_para_start = False

        for _seg, seg_idx, text, avg_conf, x1, y1, x2, y2, seg_h in row_segments:
            lines_out.append(
                {
                    "text": text,
                    "confidence": avg_conf,
                    "box": [round(x1, 1), round(y1, 1), round(x2, 1), round(y2, 1)],
                }
            )

            if not assembled:
                assembled.append(text)
                prev_was_para_start = True
            elif seg_idx > 0:
                assembled.append("\n" + text)
                prev_was_para_start = True
            else:
                gap_y = (y1 - prev_y2) if prev_y2 is not None else 999.0
                indent_delta = abs(x1 - prev_x1) if prev_x1 is not None else 0.0
                is_std_para_wrap = (
                    prev_was_para_start
                    and prev_x1 is not None
                    and (prev_x1 - x1) > 0.4 * median_h
                    and (prev_x1 - x1) <= 2.2 * median_h
                )
                prev_is_heading = bool(_HEADING_OR_SALUTATION_RE.search(prev_text)) or prev_h > median_h * 1.18
                prev_ends_comma = prev_text.endswith(("、", "，"))
                prev_reached_margin = (
                    prev_x2 is not None
                    and body_right_margin > 0
                    and prev_x2 >= body_right_margin - 2.0 * median_h
                )
                prev_ends_mid_word = bool(_MID_WORD_END_RE.search(prev_text))
                should_merge = (
                    not _SENTENCE_END_RE.search(prev_text)
                    and not prev_is_heading
                    and len(prev_text) >= 4
                    and gap_y <= 1.05 * median_h
                    and not _ITEM_START_RE.match(text)
                    and (prev_reached_margin or prev_ends_mid_word or prev_ends_comma)
                    and (indent_delta <= 1.4 * median_h or is_std_para_wrap or prev_ends_comma)
                    and bool(_JP_CHAR_RE.search(prev_text[-1]))
                    and bool(_JP_CHAR_RE.search(text[0]))
                )
                if should_merge:
                    assembled[-1] += text
                    prev_was_para_start = False
                else:
                    assembled.append("\n" + text)
                    prev_was_para_start = True

            prev_y2 = y2
            prev_x1 = x1
            prev_x2 = x2
            prev_h = seg_h
            prev_text = text

        full_text = "".join(assembled).strip()
        full_text = full_text.replace("｡", "。").replace("､", "、").replace("，", "、")
        # One final cross-line pass in case a kana word wrapped across line breaks
        full_text = "\n".join(self._fix_small_kana_ocr(line) for line in full_text.splitlines())

        low_conf = sum(1 for ln in lines_out if ln["confidence"] < 0.72)
        overall_conf = round(
            sum(ln["confidence"] for ln in lines_out) / max(1, len(lines_out)),
            4,
        )
        warnings: list[str] = []
        if low_conf > 0 or overall_conf < 0.78:
            warnings.append("Có chữ chưa rõ. Hãy kiểm tra và sửa lại trước khi phân tích.")

        return {
            "text": full_text,
            "lines": lines_out,
            "confidence": overall_conf,
            "lowConfidenceCount": low_conf,
            "ignoredNonJapaneseCount": ignored_non_jp,
            "warnings": warnings,
            "engine": self._engine_name,
        }


ocr_engine = JapaneseOcr()
