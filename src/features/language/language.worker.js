import * as ort from "onnxruntime-web/wasm";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import mjs from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import { createPrintedOcr } from "./printedOcr";
import { createTranslator } from "./localTranslation";
import { LanguageError } from "./languageText";

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = {
  wasm: new URL(wasm, self.location.href).href,
  mjs: new URL(mjs, self.location.href).href,
};

const assets = new URL(
  `${import.meta.env.BASE_URL}language/`,
  self.location.href,
);

async function load(name) {
  const url = new URL(name, assets);
  const response = await fetch(url, { signal: AbortSignal.timeout(45_000) });
  if (!response.ok) throw new Error();
  return response;
}

async function loadJson(name) {
  try {
    return await (await load(name)).json();
  } catch {
    throw new LanguageError(
      "Không tải được dữ liệu mô hình Kotoba. Hãy tải lại trang và thử lại.",
    );
  }
}

async function loadSession(name) {
  try {
    const file = await (await load(name)).arrayBuffer();
    return await ort.InferenceSession.create(file, {
      executionProviders: ["wasm"],
    });
  } catch {
    throw new LanguageError(
      "Không mở được mô hình trên thiết bị này. Hãy tải lại trang và thử lại.",
    );
  }
}

const recognize = createPrintedOcr(ort, loadJson, loadSession);
const translate = createTranslator(ort, loadJson, loadSession);

self.onmessage = async ({ data: { type, id, payload } }) => {
  try {
    const result =
      type === "ocr"
        ? await recognize(payload.file, payload.turns, payload.crop)
        : type === "translateDocument"
          ? await translate(payload.text, "ja", true)
          : await translate(payload.text, payload.direction);
    self.postMessage({ id, result });
  } catch (error) {
    const message =
      error instanceof LanguageError
        ? error.message
        : "Không xử lý được dữ liệu trên thiết bị này. Hãy thử lại.";
    self.postMessage({ id, error: message });
  }
};
