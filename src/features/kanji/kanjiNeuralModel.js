import * as ort from "onnxruntime-web/wasm";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import mjs from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import { createKanjiClassifier } from "./kanjiModelClassifier.js";
import { normalizeKanjiImage } from "./kanjiModelImage.js";

const assets = new URL(
  `${import.meta.env.BASE_URL}kanji-model/`,
  self.location.href,
);
let classifier;

export function prepareKanjiModel() {
  if (!classifier) {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = {
      wasm: new URL(wasm, self.location.href).href,
      mjs: new URL(mjs, self.location.href).href,
    };
    classifier = (async () => {
      const [response, model, common] = await Promise.all([
        fetch(new URL("char_classifier_labels.txt", assets), {
          signal: AbortSignal.timeout(8000),
        }),
        fetch(new URL("char_classifier.onnx", assets), {
          signal: AbortSignal.timeout(10000),
        }),
        fetch(new URL("common_kanji.txt", assets), {
          signal: AbortSignal.timeout(3500),
        })
          .then((r) => (r.ok ? r.text() : ""))
          .catch(() => ""),
      ]);
      if (!response.ok) throw new Error("Không tải được nhãn Kanji.");
      if (!model.ok) throw new Error("Không tải được mô hình Kanji.");
      return createKanjiClassifier(
        ort,
        await model.arrayBuffer(),
        await response.text(),
        common,
      );
    })().catch((error) => {
      classifier = undefined;
      throw error;
    });
  }
  return classifier;
}

export async function recognizeKanjiModel(rgba) {
  const image = normalizeKanjiImage(rgba);
  if (!image) return [];
  const classify = await prepareKanjiModel();
  return classify(image.pixels, image.width, image.height, {
    compensateSlant: true,
  });
}
