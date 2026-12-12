import type { Raster } from "./raster";

/** Zhang–Suen thinning of a 0/1 mask to a one-pixel-wide, 8-connected skeleton. */
export function zhangSuen(mask: Raster): Raster {
  const { width: w, height: h } = mask;
  const img = new Uint8Array(w * h);
  // Work inside a one-pixel border so neighbours always exist.
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) img[y * w + x] = mask.data[y * w + x]!;
  let active: number[] = [];
  for (let i = 0; i < w * h; i++) if (img[i]) active.push(i);
  const del: number[] = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (let step = 0; step < 2; step++) {
      del.length = 0;
      for (const i of active) {
        if (!img[i]) continue;
        const p2 = img[i - w]!;
        const p3 = img[i - w + 1]!;
        const p4 = img[i + 1]!;
        const p5 = img[i + w + 1]!;
        const p6 = img[i + w]!;
        const p7 = img[i + w - 1]!;
        const p8 = img[i - 1]!;
        const p9 = img[i - w - 1]!;
        const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
        if (b < 2 || b > 6) continue;
        const a =
          (+(!p2 && p3) as number) +
          (+(!p3 && p4) as number) +
          (+(!p4 && p5) as number) +
          (+(!p5 && p6) as number) +
          (+(!p6 && p7) as number) +
          (+(!p7 && p8) as number) +
          (+(!p8 && p9) as number) +
          (+(!p9 && p2) as number);
        if (a !== 1) continue;
        if (step === 0 ? p2 * p4 * p6 || p4 * p6 * p8 : p2 * p4 * p8 || p2 * p6 * p8) continue;
        del.push(i);
      }
      for (const i of del) img[i] = 0;
      if (del.length) changed = true;
    }
    active = active.filter((i) => img[i]);
  }
  return { width: w, height: h, data: img };
}
