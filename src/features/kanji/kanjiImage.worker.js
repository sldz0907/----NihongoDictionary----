import { buildImageAtlas, rankKanjiImage } from "./kanjiImageMatching";
import { recognizeKanjiModel } from "./kanjiNeuralModel.js";

let atlas;
async function load() {
  atlas ??= fetch(`${import.meta.env.BASE_URL}kanji-strokes.json`, {
    signal: AbortSignal.timeout(10000),
  })
    .then((r) => {
      if (!r.ok) throw Error("Không tải được mẫu nhận dạng. Hãy thử lại.");
      return r.json();
    })
    .then(buildImageAtlas)
    .catch((e) => {
      atlas = undefined;
      throw e;
    });
  return atlas;
}
self.onmessage = async ({ data: { id, image } }) => {
  try {
    const results = await recognizeKanjiModel(image);
    self.postMessage({ id, result: results.slice(0, 8) });
    return;
  } catch {
    // Use the image-template matcher if this browser cannot run the model.
  }
  try {
    self.postMessage({ id, result: rankKanjiImage(image, await load()) });
  } catch (e) {
    self.postMessage({
      id,
      error:
        e.name === "TimeoutError"
          ? "Tải mẫu nhận dạng quá lâu. Hãy thử lại."
          : e.message,
    });
  }
};
