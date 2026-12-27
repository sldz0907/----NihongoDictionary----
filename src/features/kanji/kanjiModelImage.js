const SIDE = 64;
const INK_SPAN = 52;

function ink(data, index) {
  const light =
    0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2];
  return (data[index + 3] / 255) * (1 - light / 255);
}

export function normalizeKanjiImage({ width, height, data }) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 2048 ||
    height > 2048 ||
    data.length !== width * height * 4
  ) {
    throw new Error("Ảnh bảng vẽ không hợp lệ.");
  }

  let left = width;
  let top = height;
  let right = 0;
  let bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4;
      if (data[index + 3] && ink(data, index) >= 0.12) {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x + 1);
        bottom = Math.max(bottom, y + 1);
      }
    }
  }
  const span = Math.max(right - left, bottom - top);
  // Ignore a single tap or a drawing much smaller than the canvas.
  if (span < Math.min(width, height) * 0.025) return null;

  const sourceStep = span / INK_SPAN;
  const sourceLeft = (left + right - SIDE * sourceStep) / 2;
  const sourceTop = (top + bottom - SIDE * sourceStep) / 2;
  const sourceArea = sourceStep ** 2;
  const pixels = new Float32Array(SIDE * SIDE);
  for (let y = 0; y < SIDE; y++) {
    const y0 = sourceTop + y * sourceStep;
    const y1 = y0 + sourceStep;
    const bottomEdge = Math.min(height, Math.ceil(y1));
    for (let x = 0; x < SIDE; x++) {
      const x0 = sourceLeft + x * sourceStep;
      const x1 = x0 + sourceStep;
      const rightEdge = Math.min(width, Math.ceil(x1));
      let sum = 0;
      // Average the true source coverage. Point sampling could miss a fine
      // horizontal or vertical stroke when reducing a large canvas.
      for (let sy = Math.max(0, Math.floor(y0)); sy < bottomEdge; sy++) {
        const yOverlap = Math.min(sy + 1, y1) - Math.max(sy, y0);
        for (let sx = Math.max(0, Math.floor(x0)); sx < rightEdge; sx++) {
          const index = (sy * width + sx) * 4;
          if (data[index + 3]) {
            const xOverlap = Math.min(sx + 1, x1) - Math.max(sx, x0);
            sum += ink(data, index) * xOverlap * yOverlap;
          }
        }
      }
      pixels[y * SIDE + x] = sum / sourceArea;
    }
  }
  return { pixels, width: SIDE, height: SIDE };
}
