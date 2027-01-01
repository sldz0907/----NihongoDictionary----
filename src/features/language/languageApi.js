import { isKana, isRomaji, toHiragana } from "wanakana";

export function toRomajiKana(q) {
  const trimmed = (q || "").trim();
  if (!trimmed || !isRomaji(trimmed)) return "";
  const kana = toHiragana(trimmed);
  return isKana(kana) ? kana : "";
}

export class AiUnavailableError extends Error {
  constructor(
    message = "Dịch vụ AI đang tạm nghỉ. Hãy bật máy chủ AI và thử lại.",
  ) {
    super(message);
    this.name = "AiUnavailableError";
  }
}

async function readJsonOrThrow(response) {
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    if (response.status === 504) {
      throw new AiUnavailableError(
        data?.error?.message ||
          "Quá thời gian xử lý. Hãy chụp gần chữ hơn, cắt bớt viền ảnh hoặc thử lại.",
      );
    }
    if ([502, 503].includes(response.status)) {
      throw new AiUnavailableError(
        data?.error?.message || "Dịch vụ AI đang tạm nghỉ.",
      );
    }
    const err = new Error(
      data?.error?.message || `Yêu cầu thất bại (${response.status}).`,
    );
    err.status = response.status;
    throw err;
  }
  return data;
}

const TRANSLATION_MODE_KEY = "kotoba.translationMode";

export function getTranslationMode() {
  try {
    return window.localStorage.getItem(TRANSLATION_MODE_KEY) === "local"
      ? "local"
      : "auto";
  } catch {
    return "auto";
  }
}

export function setTranslationMode(mode) {
  const next = mode === "local" ? "local" : "auto";
  try {
    window.localStorage.setItem(TRANSLATION_MODE_KEY, next);
  } catch {
    // Ignore storage errors in restricted browsing modes.
  }
  return next;
}

export async function translateRemote({
  text,
  direction,
  mode = getTranslationMode(),
  signal,
}) {
  const apiDirection = direction === "vi" ? "vi-ja" : "ja-vi";
  const apiMode = mode === "local" ? "local" : "auto";
  let response;
  try {
    response = await fetch("/api/v1/language/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, direction: apiDirection, mode: apiMode }),
      signal,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new AiUnavailableError();
  }
  const data = await readJsonOrThrow(response);
  if (Array.isArray(data?.parts) && data.parts.length > 0) {
    return data.parts.map((part) => ({
      source: part.source ?? text,
      text: part.text ?? "",
      method: part.method ?? data.method ?? "nllb-200-ct2",
      confidence: part.confidence ?? data.confidence ?? null,
      issue: null,
      parts: [],
    }));
  }
  return [
    {
      source: data?.source ?? text,
      text: data?.text ?? "",
      method: data?.method ?? "nllb-200-ct2",
      confidence: data?.confidence ?? null,
      issue: data?.issue ?? null,
      parts: [],
    },
  ];
}

export async function canvasToOcrBlob(file, turns = 0, cropRatio = 0) {
  const bitmap = await createImageBitmap(file);
  try {
    const srcW = bitmap.width;
    const srcH = bitmap.height;
    const crop = Math.min(Math.max(cropRatio, 0), 0.35);
    const sx = Math.round(srcW * crop);
    const sy = Math.round(srcH * crop);
    const sw = Math.max(1, srcW - sx * 2);
    const sh = Math.max(1, srcH - sy * 2);

    const rot = ((turns % 4) + 4) % 4;
    const outW = rot % 2 === 1 ? sh : sw;
    const outH = rot % 2 === 1 ? sw : sh;
    const maxEdge = 1600;
    const scale =
      Math.max(outW, outH) > maxEdge ? maxEdge / Math.max(outW, outH) : 1;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(outW * scale));
    canvas.height = Math.max(1, Math.round(outH * scale));
    const ctx = canvas.getContext("2d");
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rot * Math.PI) / 2);
    const drawW = rot % 2 === 1 ? canvas.height : canvas.width;
    const drawH = rot % 2 === 1 ? canvas.width : canvas.height;
    ctx.drawImage(bitmap, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);

    return await new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error("Không thể chuẩn bị ảnh để nhận dạng."));
        },
        "image/jpeg",
        0.84,
      );
    });
  } finally {
    bitmap.close?.();
  }
}

export async function ocrRemote({ file, turns = 0, crop = 0, signal }) {
  const blob =
    turns === 0 && crop === 0 && file.size <= 350 * 1024
      ? file
      : await canvasToOcrBlob(file, turns, crop);
  const form = new FormData();
  form.append("image", blob, file.name || "scan.jpg");
  let response;
  try {
    response = await fetch("/api/v1/language/ocr", {
      method: "POST",
      body: form,
      signal,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new AiUnavailableError();
  }
  const data = await readJsonOrThrow(response);
  return {
    text: data?.text ?? "",
    lines: data?.lines ?? [],
    confidence: data?.confidence ?? 0,
    lowConfidenceCount: data?.lowConfidenceCount ?? 0,
    ignoredNonJapaneseCount: data?.ignoredNonJapaneseCount ?? 0,
    warnings: data?.warnings ?? [],
    review:
      (data?.lowConfidenceCount ?? 0) > 0 || (data?.confidence ?? 1) < 0.78,
    limited: false,
    latinRuns: 0,
    engine: data?.engine ?? "rapidocr-ja",
  };
}

export async function analyzeRemote({
  text,
  mode = getTranslationMode(),
  signal,
}) {
  const apiMode = mode === "local" ? "local" : "auto";
  let response;
  try {
    response = await fetch("/api/v1/language/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, mode: apiMode }),
      signal,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new AiUnavailableError();
  }
  return await readJsonOrThrow(response);
}

export async function fetchGrammar({
  q = "",
  level = "",
  page = 1,
  pageSize = 10,
  signal,
} = {}) {
  const params = new URLSearchParams();
  const trimmed = q.trim();
  if (trimmed) {
    params.set("q", trimmed);
    const kana = toRomajiKana(trimmed);
    if (kana && kana !== trimmed) params.set("kana", kana);
  }
  if (level.trim()) params.set("level", level.trim());
  if (page != null) params.set("page", String(page));
  if (pageSize != null) params.set("pageSize", String(pageSize));
  const qs = params.toString();
  let response;
  try {
    response = await fetch(`/api/v1/grammar${qs ? `?${qs}` : ""}`, { signal });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new AiUnavailableError();
  }
  const data = await readJsonOrThrow(response);
  if (!Array.isArray(data?.items)) throw new AiUnavailableError();
  return {
    items: data.items,
    total: typeof data.total === "number" ? data.total : data.items.length,
    page: typeof data.page === "number" ? data.page : page,
    pageSize: typeof data.pageSize === "number" ? data.pageSize : pageSize,
  };
}

export function fetchGrammarSuggestions(q, level = "", signal) {
  return fetchGrammar({ q, level, page: 1, pageSize: 6, signal });
}

export async function fetchGrammarById(slug, signal) {
  let response;
  try {
    response = await fetch(`/api/v1/grammar/${encodeURIComponent(slug)}`, {
      signal,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new AiUnavailableError();
  }
  return await readJsonOrThrow(response);
}
