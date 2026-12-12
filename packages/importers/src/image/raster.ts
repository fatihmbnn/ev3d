/** Grey image or 0/1 mask, row-major, one byte per pixel. */
export interface Raster {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface RGBAImage {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

export const createRaster = (width: number, height: number): Raster => ({
  width,
  height,
  data: new Uint8Array(width * height),
});

/** Luminance (Rec. 601). Transparent pixels count as white paper. */
export function toGray(img: RGBAImage): Raster {
  const out = createRaster(img.width, img.height);
  const d = img.data;
  for (let i = 0, j = 0; j < out.data.length; i += 4, j++) {
    const a = d[i + 3]! / 255;
    const l = 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
    out.data[j] = Math.round(l * a + 255 * (1 - a));
  }
  return out;
}

/** Area-average downscale so the longest side is at most `maxSide` (never upscales). */
export function downscale(img: Raster, maxSide: number): { image: Raster; factor: number } {
  const longest = Math.max(img.width, img.height);
  if (longest <= maxSide) return { image: img, factor: 1 };
  const f = maxSide / longest;
  const w = Math.max(1, Math.round(img.width * f));
  const h = Math.max(1, Math.round(img.height * f));
  const out = createRaster(w, h);
  const sx = img.width / w;
  const sy = img.height / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      let s = 0;
      for (let yy = y0; yy < y1; yy++)
        for (let xx = x0; xx < x1; xx++) s += img.data[yy * img.width + xx]!;
      out.data[y * w + x] = Math.round(s / ((y1 - y0) * (x1 - x0)));
    }
  }
  return { image: out, factor: w / img.width };
}

/** Otsu's global threshold of a grey image. */
export function otsuThreshold(img: Raster): number {
  const hist = new Float64Array(256);
  for (const v of img.data) hist[v]!++;
  const total = img.data.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i]!;
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]!;
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t]!;
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return threshold;
}

/**
 * Dark ink → 1. Combines Otsu with a local-mean test (Bradley) so uneven lighting in phone
 * photos and grey scans does not swallow the paper.
 */
export function binarizeInk(
  img: Raster,
  opts: { window?: number; k?: number; ignoreGlobal?: boolean } = {},
): Raster {
  const { width: w, height: h, data } = img;
  const otsu = otsuThreshold(img);
  const win = opts.window ?? Math.max(15, Math.round(Math.max(w, h) / 25) | 1);
  const k = opts.k ?? 0.18;
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += data[y * w + x]!;
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1]! + row;
    }
  }
  const out = createRaster(w, h);
  const r = win >> 1;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const s =
        integral[y1 * (w + 1) + x1]! -
        integral[y0 * (w + 1) + x1]! -
        integral[y1 * (w + 1) + x0]! +
        integral[y0 * (w + 1) + x0]!;
      const mean = s / ((x1 - x0) * (y1 - y0));
      const v = data[y * w + x]!;
      // Ink must be darker than its neighbourhood and not lighter than the global split
      // (a little slack above Otsu keeps anti-aliased wall edges).
      out.data[y * w + x] = v < mean * (1 - k) && (opts.ignoreGlobal || v <= otsu + 25) ? 1 : 0;
    }
  }
  return out;
}

/** Exact squared Euclidean distance to the nearest 0 pixel (Felzenszwalb & Huttenlocher). */
export function distanceTransform(mask: Raster): Float32Array {
  const { width: w, height: h } = mask;
  const INF = 1e20;
  const f = new Float64Array(Math.max(w, h));
  const d = new Float64Array(Math.max(w, h));
  const v = new Int32Array(Math.max(w, h));
  const z = new Float64Array(Math.max(w, h) + 1);
  const grid = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) grid[i] = mask.data[i] ? INF : 0;
  const pass = (n: number) => {
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
      while (s <= z[k]!) {
        k--;
        s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1]! < q) k++;
      d[q] = (q - v[k]!) ** 2 + f[v[k]!]!;
    }
  };
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x]!;
    pass(h);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y]!;
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = grid[y * w + x]!;
    pass(w);
    for (let x = 0; x < w; x++) grid[y * w + x] = d[x]!;
  }
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = Math.sqrt(grid[i]!);
  return out;
}

/** 0/1 dilation with a square of radius r (separable running max). */
export function dilate(mask: Raster, r: number): Raster {
  return morph(mask, r, true);
}

export function erode(mask: Raster, r: number): Raster {
  return morph(mask, r, false);
}

function morph(mask: Raster, r: number, isDilate: boolean): Raster {
  const { width: w, height: h } = mask;
  if (r <= 0) return { width: w, height: h, data: mask.data.slice() };
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  const hit = isDilate ? 1 : 0;
  // Horizontal pass with a sliding count.
  for (let y = 0; y < h; y++) {
    let count = 0;
    const row = y * w;
    for (let x = 0; x < Math.min(r, w); x++) if (mask.data[row + x] === hit) count++;
    for (let x = 0; x < w; x++) {
      const add = x + r;
      const rem = x - r - 1;
      if (add < w && mask.data[row + add] === hit) count++;
      if (rem >= 0 && mask.data[row + rem] === hit) count--;
      tmp[row + x] = isDilate ? (count > 0 ? 1 : 0) : count > 0 ? 0 : 1;
    }
  }
  for (let x = 0; x < w; x++) {
    let count = 0;
    for (let y = 0; y < Math.min(r, h); y++) if (tmp[y * w + x] === hit) count++;
    for (let y = 0; y < h; y++) {
      const add = y + r;
      const rem = y - r - 1;
      if (add < h && tmp[add * w + x] === hit) count++;
      if (rem >= 0 && tmp[rem * w + x] === hit) count--;
      out[y * w + x] = isDilate ? (count > 0 ? 1 : 0) : count > 0 ? 0 : 1;
    }
  }
  return { width: w, height: h, data: out };
}

/** Pixels of `mask` connected (8-neighbour) to any pixel of `seed` (morphological reconstruction). */
export function reconstruct(seed: Raster, mask: Raster): Raster {
  const { width: w, height: h } = mask;
  const out = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (seed.data[i] && mask.data[i] && !out[i]) {
      out[i] = 1;
      stack.push(i);
    }
  }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    const y = (i - x) / w;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= h) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= w) continue;
        const j = yy * w + xx;
        if (mask.data[j] && !out[j]) {
          out[j] = 1;
          stack.push(j);
        }
      }
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * Faint thin lines (door arcs, window glass) that blur and lighting push above the global
 * threshold: darker than a small neighbourhood by a few percent. Only used as evidence for
 * openings, never for walls.
 */
export function binarizeThin(img: Raster): Raster {
  return binarizeInk(img, { window: 15, k: 0.09, ignoreGlobal: true });
}
