import { recognizeKanjiModel } from "./kanjiNeuralModel.js";

self.onmessage = async ({ data: { id, image } }) => {
  try {
    const results = await recognizeKanjiModel(image);
    self.postMessage({ id, result: results.slice(0, 8) });
  } catch (e) {
    self.postMessage({
      id,
      error:
        e.name === "TimeoutError"
          ? "Tải mô hình nhận dạng quá lâu. Hãy thử lại."
          : e.message || "Không nhận dạng được chữ Hán. Hãy thử lại.",
    });
  }
};
