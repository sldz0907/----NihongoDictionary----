// Image-only features. Stroke paths are used only to rasterize the reference atlas.
export const GRID = 48;
const SIZE = GRID * GRID;

function describe(mask) {
  const points = [];
  const distance = new Float32Array(SIZE).fill(GRID * 2);
  for (let i = 0; i < SIZE; i++)
    if (mask[i]) {
      points.push(i);
      distance[i] = 0;
    }
  const diagonal = Math.SQRT2;
  for (let y = 0; y < GRID; y++)
    for (let x = 0; x < GRID; x++) {
      const i = y * GRID + x;
      if (x) distance[i] = Math.min(distance[i], distance[i - 1] + 1);
      if (y) distance[i] = Math.min(distance[i], distance[i - GRID] + 1);
      if (x && y)
        distance[i] = Math.min(distance[i], distance[i - GRID - 1] + diagonal);
      if (y && x + 1 < GRID)
        distance[i] = Math.min(distance[i], distance[i - GRID + 1] + diagonal);
    }
  for (let y = GRID - 1; y >= 0; y--)
    for (let x = GRID - 1; x >= 0; x--) {
      const i = y * GRID + x;
      if (x + 1 < GRID)
        distance[i] = Math.min(distance[i], distance[i + 1] + 1);
      if (y + 1 < GRID)
        distance[i] = Math.min(distance[i], distance[i + GRID] + 1);
      if (x + 1 < GRID && y + 1 < GRID)
        distance[i] = Math.min(distance[i], distance[i + GRID + 1] + diagonal);
      if (x && y + 1 < GRID)
        distance[i] = Math.min(distance[i], distance[i + GRID - 1] + diagonal);
    }
  return { points, distance };
}

export function describeImage({ width, height, data }) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 2048 ||
    height > 2048 ||
    data.length !== width * height * 4
  )
    throw Error("Ảnh bảng vẽ không hợp lệ.");
  const pixels = [];
  let minX = width,
    minY = height,
    maxX = 0,
    maxY = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (
        data[i + 3] > 100 &&
        (data[i] + data[i + 1] + data[i + 2]) / 3 < 190
      ) {
        pixels.push([x, y]);
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  if (
    pixels.length < 8 ||
    Math.max(maxX - minX, maxY - minY) < Math.min(width, height) * 0.025
  )
    return null;
  const mask = new Uint8Array(SIZE),
    span = Math.max(maxX - minX, maxY - minY, 1),
    scaleX = 36 / Math.max(maxX - minX, span * 0.25),
    scaleY = 36 / Math.max(maxY - minY, span * 0.25);
  const cx = (minX + maxX) / 2,
    cy = (minY + maxY) / 2;
  for (const [x, y] of pixels) {
    const nx = Math.round((x - cx) * scaleX + 23.5),
      ny = Math.round((y - cy) * scaleY + 23.5);
    mask[ny * GRID + nx] = 1;
  }
  return describe(mask);
}

export function buildImageAtlas(templates) {
  return Object.values(templates)
    .flat()
    .map(([character, paths]) => {
      const points = paths.flat(),
        xs = points.map((p) => p[0]),
        ys = points.map((p) => p[1]);
      const minX = Math.min(...xs),
        maxX = Math.max(...xs),
        minY = Math.min(...ys),
        maxY = Math.max(...ys);
      const span = Math.max(maxX - minX, maxY - minY, 1),
        scaleX = 36 / Math.max(maxX - minX, span * 0.25),
        scaleY = 36 / Math.max(maxY - minY, span * 0.25),
        cx = (minX + maxX) / 2,
        cy = (minY + maxY) / 2;
      const mask = new Uint8Array(SIZE);
      const mark = (x, y) => {
        const nx = Math.round((x - cx) * scaleX + 23.5),
          ny = Math.round((y - cy) * scaleY + 23.5);
        if (nx >= 0 && ny >= 0 && nx < GRID && ny < GRID)
          mask[ny * GRID + nx] = 1;
      };
      for (const path of paths) {
        if (!path.length) continue;
        mark(...path[0]);
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1],
            b = path[i],
            steps = Math.max(
              1,
              Math.ceil(
                Math.hypot(b[0] - a[0], b[1] - a[1]) *
                  Math.max(scaleX, scaleY) *
                  2,
              ),
            );
          for (let j = 1; j <= steps; j++)
            mark(
              a[0] + ((b[0] - a[0]) * j) / steps,
              a[1] + ((b[1] - a[1]) * j) / steps,
            );
        }
      }
      return { character, ...describe(mask) };
    });
}

export function rankKanjiImage(image, atlas) {
  const drawn = describeImage(image);
  if (!drawn) return [];
  return atlas
    .map((reference) => {
      let forward = 0,
        reverse = 0;
      for (const p of drawn.points) forward += reference.distance[p];
      for (const p of reference.points) reverse += drawn.distance[p];
      const score =
        (forward / drawn.points.length + reverse / reference.points.length) /
        (2 * GRID);
      return { character: reference.character, score };
    })
    .filter((r) => r.score < 0.095)
    .sort((a, b) => a.score - b.score || a.character.localeCompare(b.character))
    .slice(0, 8);
}
