import fs from "node:fs";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import {
  buildImageAtlas,
  rankKanjiImage,
} from "../../src/features/kanji/kanjiImageMatching.js";

const templates = JSON.parse(
  fs.readFileSync(
    new URL("../../public/kanji-strokes.json", import.meta.url),
    "utf8",
  ),
);
const atlas = buildImageAtlas(templates);
function raster(paths, size = 160) {
  const data = new Uint8ClampedArray(size * size * 4);
  const ink = (x, y) => {
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const xx = Math.round(x) + dx,
          yy = Math.round(y) + dy;
        if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
        const at = (yy * size + xx) * 4;
        data[at + 3] = 255;
      }
  };
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i],
        steps = Math.ceil(
          ((Math.hypot(b[0] - a[0], b[1] - a[1]) * size) / 109) * 2,
        );
      for (let j = 0; j <= steps; j++)
        ink(
          ((a[0] + ((b[0] - a[0]) * j) / steps) * size) / 109,
          ((a[1] + ((b[1] - a[1]) * j) / steps) * size) / 109,
        );
    }
  }
  return { data, width: size, height: size };
}
const rows = [];
for (const character of [
  ..."一二三十人入八九力刀口日月田山川木本林森火水土金大中小上下左",
]) {
  const [, paths] = Object.values(templates)
    .flat()
    .find((x) => x[0] === character);
  const transformed = paths.map((s, i) =>
    s.map(([x, y], j) => [
      x * 0.94 + 2 + Math.sin(i + j) * 0.5,
      y * 1.02 + Math.cos(i + j) * 0.5,
    ]),
  );
  const start = performance.now(),
    result = rankKanjiImage(raster(transformed), atlas),
    ms = performance.now() - start;
  const reversed = transformed.toReversed().map((s) => s.toReversed());
  assert.deepEqual(
    rankKanjiImage(raster(reversed), atlas).map((r) => r.character),
    result.map((r) => r.character),
    "Order/direction must not affect image ranking",
  );
  rows.push({
    character,
    top5: result.slice(0, 5).some((r) => r.character === character),
    candidates: result.map((r) => r.character),
    milliseconds: Number(ms.toFixed(2)),
  });
}
assert.deepEqual(
  rankKanjiImage(
    { width: 160, height: 160, data: new Uint8ClampedArray(160 * 160 * 4) },
    atlas,
  ),
  [],
);
const manual = {
  山: [
    [
      [53, 16],
      [53, 83],
    ],
    [
      [22, 43],
      [22, 84],
      [87, 84],
    ],
    [
      [87, 40],
      [87, 84],
    ],
  ],
  日: [
    [
      [25, 20],
      [25, 87],
    ],
    [
      [25, 20],
      [83, 20],
      [83, 87],
    ],
    [
      [25, 52],
      [83, 52],
    ],
    [
      [25, 87],
      [83, 87],
    ],
  ],
};
for (const [character, paths] of Object.entries(manual)) {
  const candidates = rankKanjiImage(raster(paths), atlas).map(
    (r) => r.character,
  );
  assert.ok(
    candidates.slice(0, 5).includes(character),
    `${character}: ${candidates}`,
  );
}
const report = {
  method: "image-only symmetric distance matching",
  note: "Synthetic template-based regression plus two geometric mouse-like drawings; not a human handwriting accuracy study.",
  samples: rows.length,
  top5: rows.filter((r) => r.top5).length,
  meanMilliseconds: Number(
    (rows.reduce((s, r) => s + r.milliseconds, 0) / rows.length).toFixed(2),
  ),
  rows,
};
assert.ok(report.top5 >= 27, `Image regression: ${report.top5}/30`);
if (process.argv[2])
  fs.writeFileSync(process.argv[2], JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify({ ...report, rows: undefined }, null, 2));
