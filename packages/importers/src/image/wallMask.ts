import { createRaster, dilate, distanceTransform, type Raster } from "./raster";

export interface WallMaskResult {
  mask: Raster;
  /** Typical half-width of the thickest walls (px). */
  maxHalfWidth: number;
  /** Half-width threshold below which strokes are not walls (px). */
  minHalfWidth: number;
}

/**
 * Classic wall extraction: walls are the thick dark strokes. Thin lines (furniture, text,
 * dimension lines, door leaves, window glass) are dropped by a distance-transform core test, then
 * the wall borders shaved off by that test are restored, and blobs too small to be a wall are
 * removed.
 */
export function classicWallMask(ink: Raster): WallMaskResult {
  const dt = distanceTransform(ink);
  const values: number[] = [];
  for (let i = 0; i < dt.length; i++) if (dt[i]! >= 1) values.push(dt[i]!);
  values.sort((a, b) => a - b);
  const maxHalf = values.length ? values[Math.floor(values.length * 0.98)]! : 0;
  const minHalf = Math.min(6, Math.max(2.2, maxHalf * 0.3));
  const core = createRaster(ink.width, ink.height);
  for (let i = 0; i < dt.length; i++) core.data[i] = dt[i]! >= minHalf ? 1 : 0;
  const grown = dilate(core, Math.ceil(minHalf) + 1);
  const mask = createRaster(ink.width, ink.height);
  for (let i = 0; i < mask.data.length; i++) mask.data[i] = grown.data[i]! & ink.data[i]!;
  const minExtent = Math.max(12, maxHalf * 4);
  return {
    mask: removeSmallComponents(mask, minExtent),
    maxHalfWidth: maxHalf,
    minHalfWidth: minHalf,
  };
}

/**
 * Drops 8-connected components whose bounding box is smaller than `minExtent` on both sides,
 * except those `keep` accepts.
 */
export function removeSmallComponents(
  mask: Raster,
  minExtent: number,
  keep?: (c: { width: number; height: number; pixels: number }) => boolean,
): Raster {
  const { width: w, height: h } = mask;
  const out = mask.data.slice();
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const comp: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!out[start] || seen[start]) continue;
    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;
    comp.length = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      comp.push(i);
      const x = i % w;
      const y = (i - x) / w;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const j = yy * w + xx;
          if (out[j] && !seen[j]) {
            seen[j] = 1;
            stack.push(j);
          }
        }
      }
    }
    const width = maxX - minX + 1;
    const height = maxY - minY + 1;
    if (Math.max(width, height) >= minExtent) continue;
    if (keep?.({ width, height, pixels: comp.length })) continue;
    for (const i of comp) out[i] = 0;
  }
  return { width: w, height: h, data: out };
}
