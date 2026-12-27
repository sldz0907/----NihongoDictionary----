const WINDOW_BATCH = 96;

function sample(image, cy, cx, height, width, scale, gain, target, offset) {
  for (let y = 0; y < height; y++) {
    const row = (y - (height - 1) / 2) / scale + cy;
    if (row < 0 || row >= image.height - 1) continue;
    const y0 = Math.floor(row),
      fy = row - y0;
    for (let x = 0; x < width; x++) {
      const col = (x - (width - 1) / 2) / scale + cx;
      if (col < 0 || col >= image.width - 1) continue;
      const x0 = Math.floor(col),
        fx = col - x0;
      const from = y0 * image.width + x0;
      const to = from + image.width;
      const a = image.pixels[from] * (1 - fx) + image.pixels[from + 1] * fx;
      const b = image.pixels[to] * (1 - fx) + image.pixels[to + 1] * fx;
      target[offset + y * width + x] = Math.min(
        1,
        (((1 - fy) * a + fy * b) * gain) / 255,
      );
    }
  }
}

export function createScriptDetector(ort, loadJson, loadSession) {
  let ready;
  return async (image, { top, bottom, left, right, gain }) => {
    if (right <= left) return null;
    ready ??= loadJson("script-detector.json")
      .then((metadata) =>
        loadSession("script-detector.onnx").then((model) => ({
          ...metadata,
          model,
        })),
      )
      .catch(() => null);
    const detector = await ready;
    if (!detector) return null;
    const { width, height, model } = detector;
    const lineHeight = bottom - top;
    const scale = (height - 4) / lineHeight;
    const stride = Math.max(3, lineHeight * 0.58);
    const count = Math.max(1, Math.ceil((right - left) / stride));
    const first = left + Math.min(stride / 2, (right - left) / 2);
    const scores = [];
    for (let index = 0; index < count; index += WINDOW_BATCH) {
      const size = Math.min(count - index, WINDOW_BATCH);
      const pixels = new Float32Array(size * width * height);
      for (let i = 0; i < size; i++) {
        sample(
          image,
          (top + bottom - 1) / 2,
          first + (index + i) * stride,
          height,
          width,
          scale,
          gain,
          pixels,
          i * width * height,
        );
      }
      const tensor = new ort.Tensor("float32", pixels, [
        size,
        1,
        height,
        width,
      ]);
      const { logits } = await model
        .run({ image: tensor })
        .finally(() => tensor.dispose());
      for (let i = 0; i < size; i++) {
        const [ja, latin, neutral] = logits.data.subarray(i * 3, i * 3 + 3);
        const peak = Math.max(ja, latin, neutral);
        const a = Math.exp(ja - peak),
          b = Math.exp(latin - peak),
          c = Math.exp(neutral - peak);
        scores.push([a / (a + b + c), b / (a + b + c)]);
      }
      logits.dispose();
    }
    return (x) => {
      const index = Math.min(
        scores.length - 1,
        Math.max(0, (x - first) / stride),
      );
      const start = scores[Math.floor(index)],
        end = scores[Math.ceil(index)];
      const ratio = index % 1;
      return {
        japanese: start[0] * (1 - ratio) + end[0] * ratio,
        latin: start[1] * (1 - ratio) + end[1] * ratio,
      };
    };
  };
}
