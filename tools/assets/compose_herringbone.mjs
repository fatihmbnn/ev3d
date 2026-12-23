#!/usr/bin/env node
// Composes a herringbone parquet (colour, normal, roughness) from the cached Poly Haven oak planks
// (parquet_oak, CC0): every herringbone block is cut out of the middle of one source plank.
// Writes parquet_herringbone_{diff,nor,rough}_1k.jpg and its info file into the cache; encode with
//   node tools/assets/encode_textures.mjs parquet_herringbone
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import jpeg from "jpeg-js";

const here = path.dirname(fileURLToPath(import.meta.url));
const cache = path.join(here, ".cache", "polyhaven");
const SIZE = 1024;
/** Block width (m) and length in widths: the pattern repeats every 2 × RATIO widths. */
const WIDTH = 0.125;
const RATIO = 6;
const TILE = 2 * RATIO * WIDTH;
const SRC_PX_PER_M = 1024 / 1.7;

// Clear stretches of the source planks: [centre x, first y, last y] in px (seams left out).
const PLANKS = [
  [57, 0, 930],
  [171, 0, 716],
  [285, 385, 1024],
  [398, 0, 932],
  [512, 0, 704],
  [626, 388, 1024],
  [740, 145, 1024],
  [854, 0, 983],
  [968, 411, 1024],
];

const load = async (map) =>
  jpeg.decode(await readFile(path.join(cache, `parquet_oak_${map}_1k.jpg`)), { useTArray: true });
const sample = (img, x, y, c) => {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const at = (i, j) =>
    img.data[
      (Math.min(img.height - 1, Math.max(0, j)) * img.width +
        Math.min(img.width - 1, Math.max(0, i))) *
        4 +
        c
    ];
  return (
    (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) +
    (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
  );
};
/** Deterministic 0..1 hash of a block id. */
const hash = (n, k) => {
  const v = Math.sin(n * 127.1 + k * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
const mod = (a, n) => ((a % n) + n) % n;

const src = { diff: await load("diff"), nor: await load("nor"), rough: await load("rough") };
const out = {
  diff: Buffer.alloc(SIZE * SIZE * 4),
  nor: Buffer.alloc(SIZE * SIZE * 4),
  rough: Buffer.alloc(SIZE * SIZE * 4),
};
const cell = SIZE / (2 * RATIO);
const lengthPx = RATIO * WIDTH * SRC_PX_PER_M;

for (let py = 0; py < SIZE; py++) {
  for (let px = 0; px < SIZE; px++) {
    const x = (px + 0.5) / cell;
    const y = (py + 0.5) / cell;
    const i = Math.floor(x);
    const j = Math.floor(y);
    const t = mod(i - j, 2 * RATIO);
    const lying = t < RATIO;
    // Block origin (wrapped) and position along (a) and across (b) the block, in widths.
    const a = lying ? t + (x - i) : 2 * RATIO - 1 - t + (y - j);
    const b = lying ? y - j : x - i;
    const id = lying
      ? mod(i - t, 2 * RATIO) * 40 + mod(j, 2 * RATIO)
      : 1000 + mod(i, 2 * RATIO) * 40 + mod(j - (2 * RATIO - 1 - t), 2 * RATIO);
    const [cx, y0, y1] = PLANKS[Math.floor(hash(id, 1) * PLANKS.length)];
    const start = y0 + hash(id, 2) * Math.max(0, y1 - y0 - lengthPx);
    const flip = hash(id, 3) > 0.5;
    const along = flip ? RATIO - a : a;
    const sx = cx + (b - 0.5) * WIDTH * SRC_PX_PER_M;
    const sy = start + along * WIDTH * SRC_PX_PER_M;
    const o = (py * SIZE + px) * 4;

    // Distance to the block edge (px of the output): a fine dark joint with a soft bevel.
    const da = Math.min(a, RATIO - a) * cell;
    const db = Math.min(b, 1 - b) * cell;
    const edge = Math.min(da, db);
    const joint = edge < 1.1 ? 0.5 : edge < 2.2 ? 0.86 : 1;
    const tone = (0.9 + 0.22 * hash(id, 4)) * 1.34 * joint;
    const warm = [1.02, 1, 0.95];
    for (let c = 0; c < 3; c++)
      out.diff[o + c] = Math.min(255, sample(src.diff, sx, sy, c) * tone * warm[c]);
    const r = sample(src.rough, sx, sy, 0);
    for (let c = 0; c < 3; c++) out.rough[o + c] = Math.min(255, joint < 1 ? r + 40 : r * 0.92);

    // Source normal: x = across (+b), up = −along. Turned with the block.
    let nb = sample(src.nor, sx, sy, 0) / 127.5 - 1;
    let na = -(sample(src.nor, sx, sy, 1) / 127.5 - 1) * (flip ? -1 : 1);
    if (edge < 2.6) {
      const k = 0.35 * (1 - edge / 2.6);
      if (db <= da) nb += b < 0.5 ? -k : k;
      else na += a < RATIO / 2 ? -k : k;
    }
    // Lying blocks: a → right, b → down. Standing blocks: b → right, a → down.
    const nx = lying ? na : nb;
    const ny = lying ? -nb : -na;
    const nz = Math.sqrt(Math.max(0.05, 1 - nx * nx - ny * ny));
    out.nor[o] = Math.round((nx * 0.5 + 0.5) * 255);
    out.nor[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    out.nor[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    for (const m of Object.values(out)) m[o + 3] = 255;
  }
}
for (const [map, data] of Object.entries(out)) {
  const img = jpeg.encode({ width: SIZE, height: SIZE, data }, 95);
  await writeFile(path.join(cache, `parquet_herringbone_${map}_1k.jpg`), img.data);
}
const info = JSON.parse(await readFile(path.join(cache, "parquet_oak_info.json"), "utf8"));
await writeFile(
  path.join(cache, "parquet_herringbone_info.json"),
  JSON.stringify({
    ...info,
    name: `${info.name} (herringbone)`,
    dimensions: [TILE * 1000, TILE * 1000],
    rotation: 45,
  }),
);
console.log(`herringbone: ${WIDTH * 100} × ${WIDTH * RATIO * 100} cm blocks, ${TILE} m tile`);
