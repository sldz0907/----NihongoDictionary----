import { JAPANESE, LanguageError } from "./languageText";
import { LATIN, joinPhotoRows } from "./japaneseText";
import { createScriptDetector } from "./ocrScript";

const MAX_EDGE = 1700;
const MAX_LINES = 40;
const MAX_COLUMNS = 150;
const BATCH_SIZE = 96;
const HIRAGANA = /\p{Script=Hiragana}/u;
const KATAKANA = /\p{Script=Katakana}/u;

function makeCanvas(width, height) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", {
    alpha: false,
    willReadFrequently: true,
  });
  if (!context)
    throw new LanguageError(
      "Trình duyệt chưa hỗ trợ xử lý ảnh trên thiết bị này.",
    );
  context.fillStyle = "white";
  context.fillRect(0, 0, width, height);
  return [canvas, context];
}

async function prepareImage(file, turns, crop) {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new LanguageError("Không đọc được ảnh. Hãy chọn một tệp ảnh khác.");
  });
  try {
    if (bitmap.width * bitmap.height > 20_000_000)
      throw new LanguageError("Ảnh vượt giới hạn 20 megapixel.");
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const [w, h] = turns % 2 ? [height, width] : [width, height];
    const [canvas, context] = makeCanvas(
      Math.ceil(w * (1 - 2 * crop)),
      Math.ceil(h * (1 - 2 * crop)),
    );
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate((turns * Math.PI) / 2);
    context.drawImage(bitmap, -width / 2, -height / 2, width, height);
    return canvas;
  } finally {
    bitmap.close();
  }
}

function foreground(canvas) {
  const { width, height } = canvas;
  const context = canvas.getContext("2d");
  const rgba = context.getImageData(0, 0, width, height).data;
  const gray = new Uint8Array(width * height);
  const histogram = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) {
    const n = i * 4;
    const value = (77 * rgba[n] + 150 * rgba[n + 1] + 29 * rgba[n + 2]) >> 8;
    gray[i] = value;
    histogram[value]++;
  }
  let count = 0;
  let median = 0;
  while (median < 255 && count + histogram[median] < gray.length * 0.5)
    count += histogram[median++];
  const stride = width + 1;
  const integral = new Uint32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let sum = 0;
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      if (median < 120) gray[index] = 255 - gray[index];
      sum += gray[index];
      const cell = y * stride + x + 1;
      integral[cell + stride] = integral[cell] + sum;
    }
  }
  const radius = Math.min(
    75,
    Math.max(18, Math.round(Math.min(width, height) / 12)),
  );
  const pixels = new Uint8Array(gray.length);
  const mask = new Uint8Array(gray.length);
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius);
    const bottom = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - radius);
      const right = Math.min(width, x + radius + 1);
      const mean =
        (integral[bottom * stride + right] -
          integral[bottom * stride + left] -
          integral[top * stride + right] +
          integral[top * stride + left]) /
        ((right - left) * (bottom - top));
      const index = y * width + x;
      const contrast = mean - gray[index];
      if (contrast < Math.max(6, mean * 0.038)) continue;
      pixels[index] = Math.min(
        255,
        Math.round(((contrast - 4) * 320) / Math.max(35, mean)),
      );
      mask[index] = contrast >= Math.max(10, mean * 0.08);
    }
  }
  return { width, height, pixels, mask };
}

function skewAngle({ mask, width, height }) {
  const points = [];
  const step = Math.max(2, Math.floor(Math.max(width, height) / 500));
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      if (mask[y * width + x]) points.push(x - width / 2, y);
    }
  }
  if (points.length < 160) return 0;
  const padding = Math.ceil(width * 0.14) + 1;
  const rows = new Uint32Array(height + 2 * padding + 1);
  let bestScore = 0;
  let bestAngle = 0;
  let baseline;
  for (const degrees of [
    0, -1.5, 1.5, -3, 3, -4.5, 4.5, -6, 6, -9, 9, -12, 12,
  ]) {
    const angle = (degrees * Math.PI) / 180;
    rows.fill(0);
    for (let i = 0; i < points.length; i += 2)
      rows[Math.round(points[i + 1] + padding + angle * points[i])]++;
    let score = 0;
    // Sum overlapping windows to avoid favoring sparse rows in the sampled image.
    for (let i = 1; i < rows.length - 1; i++)
      score += (rows[i - 1] + rows[i] + rows[i + 1]) ** 2;
    baseline ??= score;
    if (score > bestScore) {
      bestScore = score;
      bestAngle = angle;
    }
  }
  return bestScore > baseline * 1.2 ? bestAngle : 0;
}

function rotateForeground({ width, height, pixels, mask }, angle) {
  const [ink, inkContext] = makeCanvas(width, height);
  const bitmap = inkContext.createImageData(width, height);
  for (let i = 0; i < pixels.length; i++) {
    const value = mask[i] ? pixels[i] : 0;
    bitmap.data[i * 4] = value;
    bitmap.data[i * 4 + 3] = 255;
  }
  inkContext.putImageData(bitmap, 0, 0);
  const [rotated, context] = makeCanvas(
    Math.ceil(width * Math.cos(angle) + height * Math.abs(Math.sin(angle))),
    Math.ceil(height * Math.cos(angle) + width * Math.abs(Math.sin(angle))),
  );
  context.fillStyle = "black";
  context.fillRect(0, 0, rotated.width, rotated.height);
  context.translate(rotated.width / 2, rotated.height / 2);
  context.rotate(angle);
  context.drawImage(ink, -width / 2, -height / 2);
  const rgba = context.getImageData(0, 0, rotated.width, rotated.height).data;
  const corrected = new Uint8Array(rotated.width * rotated.height);
  const foreground = new Uint8Array(corrected.length);
  for (let i = 0; i < corrected.length; i++) {
    corrected[i] = rgba[i * 4];
    foreground[i] = corrected[i] >= 39;
  }
  return {
    width: rotated.width,
    height: rotated.height,
    pixels: corrected,
    mask: foreground,
  };
}

function runs(counts, minimum, allowedGap = 0) {
  const spans = [];
  for (let index = 0; index < counts.length; index++) {
    if (counts[index] < minimum) continue;
    const previous = spans.at(-1);
    if (previous && index - previous[1] <= allowedGap) previous[1] = index + 1;
    else spans.push([index, index + 1]);
  }
  return spans;
}

function textLines({ mask, width, height }) {
  const rows = new Uint32Array(height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) rows[y] += mask[y * width + x];
  }
  const minimum = Math.max(1, Math.floor(Math.max(...rows) * 0.028));
  const bands = runs(rows, minimum, 1).map(([top, bottom]) => {
    const values = rows.subarray(top, bottom);
    const peak = Math.max(...values);
    const core = runs(
      values,
      Math.max(minimum, Math.round(peak * 0.21)),
      1,
    ).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
    return {
      top,
      bottom,
      core,
      ink: values.reduce((sum, value) => sum + value, 0),
    };
  });
  let annotations = 0;
  const lines = [];
  for (const [index, band] of bands.entries()) {
    const next = bands[index + 1];
    const depth = band.bottom - band.top;
    if (
      next &&
      depth <= (next.bottom - next.top) * 0.58 &&
      next.top - band.bottom <= (next.bottom - next.top) * 0.6 &&
      band.ink < next.ink * 0.32
    ) {
      annotations++;
      continue;
    }
    if (depth < 6 || !band.core) continue;
    let { top, bottom } = band;
    const [start, stop] = band.core;
    // A small ruby run joined to the band raises its apparent height.
    if (
      start >= 4 &&
      stop - start >= 7 &&
      start >= depth * 0.22 &&
      rows.subarray(top, top + start).reduce((sum, value) => sum + value, 0) <
        band.ink * 0.23
    ) {
      top += start - 1;
      annotations++;
    }
    lines.push({ top, bottom, rawTop: band.top });
  }
  return { lines, annotations };
}

function columnCuts(columns, height) {
  const spans = runs(columns, 1);
  if (!spans.length) return [];
  const cuts = [spans[0][0]];
  for (let i = 0; i < spans.length; i++) {
    let [left, right] = spans[i];
    while (right - left > height * 1.16) {
      const begin = Math.ceil(left + height * 0.57);
      const end = Math.min(right - 2, left + Math.floor(height * 0.99));
      let cut = begin;
      for (let x = begin + 1; x <= end; x++) {
        if (columns[x - 1] + columns[x] < columns[cut - 1] + columns[cut])
          cut = x;
      }
      cuts.push(cut);
      left = cut;
    }
    cuts.push(
      i + 1 < spans.length ? Math.floor((right + spans[i + 1][0]) / 2) : right,
    );
  }
  return cuts;
}

function rowRegions({ mask, width }, { top, bottom, rawTop }) {
  const columns = new Uint32Array(width);
  for (let y = rawTop; y < bottom; y++) {
    for (let x = 0; x < width; x++) columns[x] += mask[y * width + x];
  }
  const bounds = runs(columns, 1, Math.round((bottom - top) * 3.6));
  if (bounds.length <= 1)
    return bounds.map(([left, right]) => ({ top, bottom, left, right }));

  const regions = [];
  for (const [left, right] of bounds) {
    const rows = new Uint32Array(bottom - rawTop);
    for (let y = rawTop; y < bottom; y++) {
      for (let x = left; x < right; x++)
        rows[y - rawTop] += mask[y * width + x];
    }
    const peak = Math.max(...rows);
    const spans = runs(rows, Math.max(1, Math.floor(peak * 0.055)), 2);
    if (!spans.length) continue;
    const first = spans[0][0] + rawTop;
    const last = spans.at(-1)[1] + rawTop;
    if (last - first >= 6)
      regions.push({ top: first, bottom: last, left, right });
  }
  return regions;
}

function lineCandidates({ mask, pixels, width }, { top, bottom, left, right }) {
  const height = bottom - top;
  const columns = new Uint32Array(width);
  const contrasts = new Uint32Array(256);
  let ink = 0;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const index = y * width + x;
      if (!mask[index]) continue;
      columns[x]++;
      contrasts[pixels[index]]++;
      ink++;
    }
  }
  let total = 0;
  let reference = 0;
  while (reference < 255 && total + contrasts[reference] < ink * 0.92)
    total += contrasts[reference++];
  const gain = Math.max(0.91, Math.min(2.15, 211 / Math.max(1, reference)));
  const cuts = columnCuts(columns, height);
  const count = Math.min(cuts.length - 1, MAX_COLUMNS * 3);
  const groups = [];
  for (let start = 0; start < count; start++) {
    const group = [];
    let left = cuts[start];
    while (!columns[left] && left < cuts[start + 1] - 1) left++;
    for (let end = start + 1; end <= count && end <= start + 6; end++) {
      let right = cuts[end];
      while (!columns[right - 1] && right > left + 1) right--;
      const span = right - left;
      if (span > height * 1.17 && end > start + 1) break;
      const split =
        (columns[cuts[end] - 1] + (columns[cuts[end]] ?? 0)) / (height * 2);
      group.push({ start, end, left, right, top, bottom, split, gain });
    }
    groups.push(group);
  }
  return {
    groups,
    limited: count < cuts.length - 1,
    top,
    bottom,
    left: cuts[0],
    right: cuts.at(-1),
    gain,
  };
}

function sampleGlyph(image, glyph, side, target, offset, view = 1) {
  const { left, right, top, bottom, gain } = glyph;
  const scale = Math.min(26 / (bottom - top), 28 / (right - left)) * view;
  const centerX = (left + right - 1) / 2;
  const centerY = (top + bottom - 1) / 2;
  const pad = (side - 1) / 2;
  for (let y = 0; y < side; y++) {
    const row = (y - pad) / scale + centerY;
    if (row < top - 0.5 || row >= bottom - 0.5) continue;
    const y0 = Math.max(top, Math.floor(row));
    const y1 = Math.min(bottom - 1, y0 + 1);
    const fy = Math.max(0, row - y0);
    for (let x = 0; x < side; x++) {
      const col = (x - pad) / scale + centerX;
      if (col < left - 0.5 || col >= right - 0.5) continue;
      const x0 = Math.max(left, Math.floor(col));
      const x1 = Math.min(right - 1, x0 + 1);
      const fx = Math.max(0, col - x0);
      const a = y0 * image.width;
      const b = y1 * image.width;
      const upper = (1 - fx) * image.pixels[a + x0] + fx * image.pixels[a + x1];
      const lower = (1 - fx) * image.pixels[b + x0] + fx * image.pixels[b + x1];
      target[offset + y * side + x] = Math.min(
        1,
        (((1 - fy) * upper + fy * lower) * gain) / 255,
      );
    }
  }
}

function rankGlyph(logits, offset, labels) {
  const top = [];
  for (let i = 0; i < labels.length; i++) {
    if (top.length === 9 && logits[offset + i] <= logits[offset + top[8]])
      continue;
    const before = top.findIndex(
      (id) => logits[offset + i] > logits[offset + id],
    );
    top.splice(before < 0 ? top.length : before, 0, i);
    if (top.length > 9) top.pop();
  }
  const peak = logits[offset + top[0]];
  let sum = 0;
  for (let i = 0; i < labels.length; i++)
    sum += Math.exp(logits[offset + i] - peak);
  return top
    .map((id) => ({
      char: labels[id],
      probability: Math.exp(logits[offset + id] - peak) / sum,
    }))
    .filter(({ probability }, index) => index === 0 || probability >= 0.012);
}

function contextCost(context, history, char, gap) {
  if (!context) return 0;
  const previous = history.char;
  if (!previous || !char) return 0.9;
  const scriptChange =
    (JAPANESE.test(previous) && LATIN.test(char)) ||
    (LATIN.test(previous) && JAPANESE.test(char));
  if (scriptChange) return gap < 0.2 ? 1.9 : gap < 0.45 ? 1.05 : 0.1;
  const reset = gap > 1.55 || (gap > 0.34 && LATIN.test(char));
  const start = reset ? "^" : previous;
  const count = (context.bigrams ?? context)[start + char] ?? 0;
  const older = reset ? "^" : (history.previous?.char ?? "^");
  const thirds = context.trigrams?.[older + start + char] ?? 0;
  const kanaChange =
    gap < 0.18 &&
    ((HIRAGANA.test(previous) && KATAKANA.test(char)) ||
      (KATAKANA.test(previous) && HIRAGANA.test(char)));
  if (!JAPANESE.test(previous + char) && !count) return 0.65;
  return (
    Math.max(
      -0.2,
      1.56 - 0.27 * Math.log1p(count) - 0.34 * Math.log1p(thirds),
    ) + (kanaChange ? 0.24 : 0)
  );
}

function readLine(groups, top, bottom, context, script) {
  const height = bottom - top;
  const paths = Array.from({ length: groups.length + 1 }, () => []);
  paths[0].push({ cost: 0, char: "^" });
  for (const group of groups) {
    for (const glyph of group) {
      const { start, end, split, left, right } = glyph;
      const evidence = script?.((left + right) / 2);
      for (const previous of paths[start]) {
        const gap = previous.glyph ? (left - previous.glyph.right) / height : 0;
        for (const { char, probability } of glyph.choices) {
          const narrow = JAPANESE.test(char) && right - left < height * 0.24;
          const cost =
            previous.cost +
            (char ? -Math.log(probability) : 3.25) +
            0.48 +
            split * 1.4 +
            (narrow ? 0.6 : 0) +
            (evidence && JAPANESE.test(char)
              ? Math.max(0, evidence.latin - 0.45) * 4.1
              : 0) +
            (evidence && LATIN.test(char)
              ? Math.max(0, evidence.japanese - 0.46) * 3.1
              : 0) +
            contextCost(context, previous, char, gap);
          const options = paths[end];
          const equal = options.findIndex(
            (path) =>
              path.char === char && path.previous.char === previous.char,
          );
          if (equal >= 0 && options[equal].cost <= cost) continue;
          if (equal >= 0) options.splice(equal, 1);
          options.push({
            glyph,
            char,
            previous,
            gap,
            cost,
            probability,
            evidence,
          });
          options.sort((a, b) => a.cost - b.cost);
          if (options.length > 7) options.pop();
        }
      }
    }
  }
  const glyphs = [];
  for (let path = paths.at(-1)[0]; path?.glyph; path = path.previous)
    glyphs.unshift(path);
  const japaneseMarks = glyphs.filter(
    ({ evidence }) => evidence?.japanese >= 0.56,
  ).length;
  const latinMarks = glyphs.filter(
    ({ evidence }) => evidence?.latin >= 0.62,
  ).length;
  const japaneseLine =
    japaneseMarks >= glyphs.length * 0.44 && latinMarks < glyphs.length * 0.25;
  if (
    latinMarks >= Math.max(3, glyphs.length * 0.48) &&
    japaneseMarks < Math.max(1, glyphs.length * 0.14)
  ) {
    return { top, bottom, blocks: [], review: false, ignoredLatin: 1 };
  }
  const blocks = [];
  let review = false;
  let ignoredLatin = 0;
  let ignoring = false;
  for (const [index, glyph] of glyphs.entries()) {
    const { gap, probability, evidence } = glyph;
    let { char } = glyph;
    const before = glyphs[index - 1],
      after = glyphs[index + 1];
    const temperatureUnit =
      /[CF]/u.test(char) && before?.char === "°" && gap < 0.43;
    const nearby = glyphs.slice(Math.max(0, index - 2), index + 3);
    const stronglyLatin =
      nearby.filter((item) => item.evidence?.latin >= 0.76).length >= 4;
    const supportedJapanese = nearby.some(
      (item) => item.evidence?.japanese >= 0.57,
    );
    if (
      evidence &&
      ((!japaneseLine && latinMarks >= 2 && !supportedJapanese) ||
        (evidence.latin >= 0.74 &&
          (!japaneseLine || (stronglyLatin && evidence.latin >= 0.85))))
    ) {
      if (!ignoring) ignoredLatin++;
      ignoring = true;
      continue;
    }
    if (
      LATIN.test(char) &&
      probability < 0.7 &&
      gap < 0.28 &&
      after?.gap < 0.28 &&
      JAPANESE.test(before?.char ?? "") &&
      JAPANESE.test(after?.char ?? "")
    ) {
      const alternative = glyph.glyph.choices.find((choice) =>
        JAPANESE.test(choice.char),
      );
      if (alternative && alternative.probability >= probability * 0.25)
        char = alternative.char;
    }
    if (
      LATIN.test(char) &&
      !temperatureUnit &&
      (japaneseLine || evidence?.japanese > 0.63)
    ) {
      // A lone Latin guess inside a Japanese run is usually a split character.
      const alternative = glyph.glyph.choices.find((choice) =>
        JAPANESE.test(choice.char),
      );
      char = alternative?.char ?? "�";
      review = true;
    }
    if (!blocks.length || gap > 2.2 || ignoring)
      blocks.push({ text: "", left: glyph.glyph.left });
    ignoring = false;
    const space = gap > 0.36 && gap <= 2.2 && !JAPANESE.test(char);
    blocks.at(-1).text += (space ? " " : "") + (char || "�");
    review ||= JAPANESE.test(char) && probability < 0.57;
  }
  return { top, bottom, blocks, review, ignoredLatin };
}

async function classifyBatch(ort, model, batch, image, side, labels) {
  async function infer(items, view) {
    const pixels = new Float32Array(items.length * side * side);
    items.forEach((glyph, index) =>
      sampleGlyph(image, glyph, side, pixels, index * side * side, view),
    );
    const input = new ort.Tensor("float32", pixels, [
      items.length,
      1,
      side,
      side,
    ]);
    const { logits } = await model
      .run({ image: input })
      .finally(() => input.dispose());
    return logits;
  }

  const logits = await infer(batch, 1);
  try {
    const scores = logits.data;
    const length = labels.length;
    const retry = [];
    for (const [index, glyph] of batch.entries()) {
      glyph.choices = rankGlyph(scores, index * length, labels);
      if (glyph.bottom - glyph.top <= 36 && glyph.choices[0].probability < 0.8)
        retry.push(index);
    }
    if (!retry.length) return;
    const other = await infer(
      retry.map((index) => batch[index]),
      0.9,
    );
    try {
      const alternateScores = other.data;
      const mixed = new Float32Array(length);
      for (const [next, index] of retry.entries()) {
        for (let token = 0; token < length; token++)
          mixed[token] =
            scores[index * length + token] * 0.62 +
            alternateScores[next * length + token] * 0.38;
        batch[index].choices = rankGlyph(mixed, 0, labels);
      }
    } finally {
      other.dispose();
    }
  } finally {
    logits.dispose();
  }
}

export function createPrintedOcr(ort, loadJson, loadSession) {
  const detectScript = createScriptDetector(ort, loadJson, loadSession);
  let loading;
  return async (file, turns, crop) => {
    if (
      typeof OffscreenCanvas !== "function" ||
      typeof createImageBitmap !== "function"
    )
      throw new LanguageError(
        "Trình duyệt chưa hỗ trợ nhận chữ từ ảnh. Bạn có thể nhập văn bản để phân tích.",
      );
    const canvas = await prepareImage(file, turns, crop);
    let image = foreground(canvas);
    const angle = skewAngle(image);
    if (angle) image = rotateForeground(image, angle);
    const { lines, annotations } = textLines(image);
    if (!lines.length)
      return {
        text: "",
        review: false,
        limited: false,
        latinRuns: 0,
        annotations,
      };

    loading ??= loadJson("ocr.json")
      .then((metadata) =>
        Promise.all([
          metadata,
          loadSession("ocr.onnx"),
          loadJson("ocr-context.json").catch(() => null),
        ]),
      )
      .catch((error) => {
        loading = undefined;
        throw error;
      });
    const [{ labels, side }, model, context] = await loading;
    let limited = lines.length > MAX_LINES;
    const result = [];
    for (const band of lines.slice(0, MAX_LINES)) {
      const row = {
        top: band.top,
        bottom: band.bottom,
        blocks: [],
        ignoredLatin: 0,
        review: false,
      };
      for (const region of rowRegions(image, band)) {
        const line = lineCandidates(image, region);
        if (!line.groups.length) continue;
        const scripts = await detectScript(image, line);
        const candidates = line.groups.flat();
        limited ||= line.limited;
        for (let i = 0; i < candidates.length; i += BATCH_SIZE) {
          const batch = candidates.slice(i, i + BATCH_SIZE);
          await classifyBatch(ort, model, batch, image, side, labels);
        }
        const regionResult = readLine(
          line.groups,
          line.top,
          line.bottom,
          context,
          scripts,
        );
        row.blocks.push(...regionResult.blocks);
        row.ignoredLatin += regionResult.ignoredLatin;
        row.review ||= regionResult.review;
      }
      if (
        row.ignoredLatin ||
        row.blocks.some((block) => /[^�\s]/u.test(block.text))
      )
        result.push(row);
    }
    return {
      ...joinPhotoRows(result),
      review: result.some((line) => line.review),
      limited,
      annotations,
    };
  };
}
