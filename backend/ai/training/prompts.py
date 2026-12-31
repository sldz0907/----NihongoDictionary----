"""Shared prompt and Qwen3 ChatML formatting contract for Kotoba Phase 2.

This module is the single source of truth used by:
1. backend/ai/training/build_dataset.py (training JSONL generation)
2. backend/ai/training/Kotoba_Qwen3_1_7B_LoRA_Colab.ipynb (Unsloth SFT & eval)
3. backend/ai/app/services/translator.py (local llama-cpp-python GGUF inference)

Using Qwen3's non-thinking prefix (`<think>\\n\\n</think>\\n\\n`) guarantees
exact train/serve parity and disables slow reasoning tokens during translation.
"""

from __future__ import annotations

import json
import re
from typing import Sequence

SYSTEM_JA_VI = (
    "Bạn là chuyên gia dịch thuật Nhật - Việt. Dịch tự nhiên, sát ngữ cảnh, "
    "xử lý đúng chủ ngữ ẩn trong tiếng Nhật. Chỉ xuất bản dịch tiếng Việt, không giải thích."
)

SYSTEM_VI_JA = (
    "Bạn là chuyên gia dịch thuật Việt - Nhật. Dịch sang tiếng Nhật tự nhiên, "
    "đúng ngữ cảnh và mức độ lịch sự phù hợp. Chỉ xuất bản dịch tiếng Nhật, không giải thích."
)

SYSTEM_PASSAGE_JA_VI = (
    "Bạn là chuyên gia dịch thuật Nhật - Việt. Đọc toàn bộ mảng JSON các câu tiếng Nhật "
    "liên tiếp để giữ mạch ngữ cảnh và chủ ngữ thống nhất, sau đó chỉ trả về một mảng JSON "
    "chuỗi tiếng Việt có đúng cùng số phần tử."
)

NO_THINK_PREFIX = "<think>\n\n</think>\n\n"
STOP_TOKENS = ("<|im_end|>", "<|endoftext|>")
_THINK_BLOCK_RE = re.compile(r"<think>.*?</think>\s*", re.DOTALL | re.IGNORECASE)


def system_prompt_for(direction: str, *, passage: bool = False) -> str:
    if passage:
        return SYSTEM_PASSAGE_JA_VI
    return SYSTEM_VI_JA if direction == "vi-ja" else SYSTEM_JA_VI


def build_chat_messages(
    source: str | Sequence[str],
    direction: str = "ja-vi",
    target: str | Sequence[str] | None = None,
    *,
    passage: bool = False,
) -> list[dict[str, str]]:
    """Build ChatML message list matching train & inference identically."""
    if passage:
        if isinstance(source, str):
            user_content = source.strip()
        else:
            user_content = json.dumps([str(s).strip() for s in source], ensure_ascii=False)
    else:
        user_content = str(source).strip()

    messages: list[dict[str, str]] = [
        {"role": "system", "content": system_prompt_for(direction, passage=passage)},
        {"role": "user", "content": user_content},
    ]

    if target is not None:
        if passage and not isinstance(target, str):
            assistant_content = json.dumps([str(t).strip() for t in target], ensure_ascii=False)
        else:
            assistant_content = str(target).strip()
        messages.append({"role": "assistant", "content": assistant_content})

    return messages


def format_qwen3_no_think(
    messages: Sequence[dict[str, str]],
    *,
    add_generation_prompt: bool = False,
) -> str:
    """Render ChatML text with Qwen3's exact empty <think> block for non-thinking mode."""
    parts: list[str] = []
    for msg in messages:
        role = msg["role"]
        content = msg["content"]
        if role == "assistant":
            parts.append(f"<|im_start|>assistant\n{NO_THINK_PREFIX}{content}<|im_end|>\n")
        else:
            parts.append(f"<|im_start|>{role}\n{content}<|im_end|>\n")
    if add_generation_prompt:
        parts.append(f"<|im_start|>assistant\n{NO_THINK_PREFIX}")
    return "".join(parts)


def strip_qwen3_artifacts(raw: str) -> str:
    """Remove any accidental think tags or end-of-turn markers from model output."""
    text = raw or ""
    text = _THINK_BLOCK_RE.sub("", text)
    if "</think>" in text:
        text = text.split("</think>", 1)[1]
    for tok in STOP_TOKENS:
        if tok in text:
            text = text.split(tok, 1)[0]
    text = text.strip()
    # Remove accidental outer markdown code fences
    if text.startswith("```"):
        lines = text.splitlines()
        if len(lines) >= 2 and lines[-1].strip() == "```":
            text = "\n".join(lines[1:-1]).strip()
    return text
