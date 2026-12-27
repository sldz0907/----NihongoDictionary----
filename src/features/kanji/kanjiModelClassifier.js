const CANDIDATE_LIMIT = 24;
const KANJI = /^\p{Unified_Ideograph}$/u;
const ROTATION = (12 * Math.PI) / 180;
const COS = Math.cos(ROTATION);
const SIN = Math.sin(ROTATION);
const SLANT_TRANSFORMS = [
  [COS, SIN, -SIN, COS],
  [COS, -SIN, SIN, COS],
  [1, 0.22, 0, 1],
  [1, -0.22, 0, 1],
  [1, 0, 0.22, 1],
  [1, 0, -0.22, 1],
];

function slantVariants(pixels, width, height) {
  const area = width * height;
  const centerX = (width - 1) / 2;
  const centerY = (height - 1) / 2;
  const batch = new Float32Array(area * SLANT_TRANSFORMS.length);
  for (const [view, [a, b, c, d]] of SLANT_TRANSFORMS.entries()) {
    const offset = view * area;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const sx = a * (x - centerX) + b * (y - centerY) + centerX;
        const sy = c * (x - centerX) + d * (y - centerY) + centerY;
        const left = Math.floor(sx);
        const top = Math.floor(sy);
        if (left < 0 || top < 0 || left >= width - 1 || top >= height - 1)
          continue;
        const dx = sx - left;
        const dy = sy - top;
        const index = top * width + left;
        batch[offset + y * width + x] =
          (1 - dy) * ((1 - dx) * pixels[index] + dx * pixels[index + 1]) +
          dy *
            ((1 - dx) * pixels[index + width] + dx * pixels[index + width + 1]);
      }
    }
  }
  return batch;
}

export async function createKanjiClassifier(
  ort,
  model,
  labelsText,
  commonText = "",
) {
  const labels = Array.from(labelsText.trim());
  const common = new Set(commonText.trim());
  const session = await ort.InferenceSession.create(model, {
    executionProviders: ["wasm"],
  });
  if (session.outputMetadata[0]?.shape.at(-1) !== labels.length) {
    await session.release();
    throw new Error("Nhãn Kanji không khớp với mô hình.");
  }
  const kanji = labels
    .map((character, index) => ({
      character,
      index,
      weight: common.has(character) ? 1.9 : 1,
    }))
    .filter(({ character }) => KANJI.test(character));

  async function infer(pixels, width, height, count) {
    const image = new ort.Tensor("float32", pixels, [count, 1, height, width]);
    const { probs } = await session.run({ image });
    return probs.data;
  }

  function rank(scores) {
    return kanji
      .filter(({ index }) => scores[index] > 0)
      .map(({ character, index, weight }) => ({
        character,
        score: scores[index],
        weightedScore: scores[index] * weight,
      }))
      .sort((a, b) => b.weightedScore - a.weightedScore)
      .slice(0, CANDIDATE_LIMIT)
      .map(({ character, score }) => ({ character, score }));
  }

  // Float32 grayscale in row-major order, with white ink on black.
  return async (pixels, width, height, { compensateSlant = false } = {}) => {
    const original = await infer(pixels, width, height, 1);
    const firstPass = rank(original);
    if (!compensateSlant || firstPass[0]?.score >= 0.9) return firstPass;

    const scores = original.slice();
    let alternatives;
    try {
      alternatives = await infer(
        slantVariants(pixels, width, height),
        width,
        height,
        SLANT_TRANSFORMS.length,
      );
    } catch {
      // The single-image prediction remains usable on a constrained device.
      return firstPass;
    }
    for (let view = 0; view < SLANT_TRANSFORMS.length; view++) {
      const offset = view * labels.length;
      for (let i = 0; i < labels.length; i++) {
        // Favor the original image when a transformed interpretation is close.
        scores[i] = Math.max(scores[i], alternatives[offset + i] * 0.9);
      }
    }
    return rank(scores);
  };
}
