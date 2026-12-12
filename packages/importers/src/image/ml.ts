import { createRaster, type Raster } from "./raster";

/** Model input size (square) of the wall segmentation network. */
export const ML_SIZE = 1024;

export interface ModelInput {
  /** 1×3×S×S float tensor data, RGB / 255 − 0.5 (grey replicated). */
  data: Float32Array;
  size: number;
  /** Image pixel → model pixel: m = p · scale. */
  sx: number;
  sy: number;
}

/**
 * Grey image → model input: the whole plan resized to S×S, as the model was trained
 * (CubiCasa plans resized to 1024; letterboxing gave the same accuracy on the fixtures).
 */
export function modelInput(gray: Raster, size = ML_SIZE): ModelInput {
  const sx = size / gray.width;
  const sy = size / gray.height;
  const plane = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const y0 = Math.floor(y / sy);
    const y1 = Math.max(y0 + 1, Math.min(gray.height, Math.ceil((y + 1) / sy)));
    for (let x = 0; x < size; x++) {
      const x0 = Math.floor(x / sx);
      const x1 = Math.max(x0 + 1, Math.min(gray.width, Math.ceil((x + 1) / sx)));
      // Box filter over the source footprint (area average when shrinking).
      let sum = 0;
      for (let yy = y0; yy < y1; yy++) {
        const row = Math.min(gray.height - 1, yy) * gray.width;
        for (let xx = x0; xx < x1; xx++) sum += gray.data[row + Math.min(gray.width - 1, xx)]!;
      }
      plane[y * size + x] = sum / ((y1 - y0) * (x1 - x0)) / 255 - 0.5;
    }
  }
  const data = new Float32Array(3 * size * size);
  data.set(plane, 0);
  data.set(plane, size * size);
  data.set(plane, 2 * size * size);
  return { data, size, sx, sy };
}

/** Model output (S×S probabilities) → 0/1 wall mask in the image frame (bilinear). */
export function maskFromOutput(
  prob: Float32Array,
  input: ModelInput,
  width: number,
  height: number,
  threshold = 0.4,
): Raster {
  const out = createRaster(width, height);
  const S = input.size;
  const at = (x: number, y: number) => prob[Math.min(S - 1, y) * S + Math.min(S - 1, x)]!;
  for (let y = 0; y < height; y++) {
    const my = Math.max(0, (y + 0.5) * input.sy - 0.5);
    const y0 = Math.floor(my);
    const fy = my - y0;
    for (let x = 0; x < width; x++) {
      const mx = Math.max(0, (x + 0.5) * input.sx - 0.5);
      const x0 = Math.floor(mx);
      const fx = mx - x0;
      const p =
        (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) +
        (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
      out.data[y * width + x] = p >= threshold ? 1 : 0;
    }
  }
  return out;
}

/** Share of points along a segment that lie on the mask (searching ±r px across). */
export function maskSupport(
  mask: Raster,
  a: { x: number; y: number },
  b: { x: number; y: number },
  r: number,
): number {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(2, Math.round(len / 2));
  const nx = -(b.y - a.y) / (len || 1);
  const ny = (b.x - a.x) / (len || 1);
  let hit = 0;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const px = a.x + (b.x - a.x) * t;
    const py = a.y + (b.y - a.y) * t;
    for (let d = -r; d <= r; d++) {
      const x = Math.round(px + nx * d);
      const y = Math.round(py + ny * d);
      if (x >= 0 && y >= 0 && x < mask.width && y < mask.height && mask.data[y * mask.width + x]) {
        hit++;
        break;
      }
    }
  }
  return hit / (n + 1);
}
