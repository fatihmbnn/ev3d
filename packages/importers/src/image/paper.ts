import { createRaster, downscale, otsuThreshold, type Raster, type RGBAImage } from "./raster";

type P = { x: number; y: number };

/** 3×3 homography h (row-major, h[8] = 1) mapping `src[i]` → `dst[i]`. */
export function homography(src: readonly P[], dst: readonly P[]): number[] {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i]!;
    const { x: u, y: v } = dst[i]!;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const n = 8;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let k = i + 1; k < n; k++) if (Math.abs(A[k]![i]!) > Math.abs(A[p]![i]!)) p = k;
    [A[i], A[p]] = [A[p]!, A[i]!];
    [b[i], b[p]] = [b[p]!, b[i]!];
    for (let k = i + 1; k < n; k++) {
      const f = A[k]![i]! / A[i]![i]!;
      for (let j = i; j < n; j++) A[k]![j]! -= f * A[i]![j]!;
      b[k]! -= f * b[i]!;
    }
  }
  const h = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i]!;
    for (let j = i + 1; j < n; j++) s -= A[i]![j]! * h[j]!;
    h[i] = s / A[i]![i]!;
  }
  return [...h, 1];
}

export const applyH = (h: readonly number[], p: P): P => {
  const w = h[6]! * p.x + h[7]! * p.y + h[8]!;
  return { x: (h[0]! * p.x + h[1]! * p.y + h[2]!) / w, y: (h[3]! * p.x + h[4]! * p.y + h[5]!) / w };
};

/**
 * Finds a sheet of paper photographed on a darker surface: the largest bright component that
 * covers 15–95 % of the image and does not fill it. Returns its corners TL, TR, BR, BL (full
 * resolution) or null when the image is already a flat plan.
 */
export function detectPaper(gray: Raster): P[] | null {
  const { image: small, factor } = downscale(gray, 320);
  const t = otsuThreshold(small);
  const { width: w, height: h } = small;
  const bright = createRaster(w, h);
  for (let i = 0; i < w * h; i++) bright.data[i] = small.data[i]! > t ? 1 : 0;
  // A real background is dark on most of the border.
  let border = 0;
  let borderDark = 0;
  const visit = (x: number, y: number) => {
    border++;
    if (!bright.data[y * w + x]) borderDark++;
  };
  for (let x = 0; x < w; x++) for (const y of [0, h - 1]) visit(x, y);
  for (let y = 0; y < h; y++) for (const x of [0, w - 1]) visit(x, y);
  if (borderDark / border < 0.6) return null;
  // Largest bright component.
  const label = new Int32Array(w * h).fill(-1);
  let bestId = -1;
  let bestSize = 0;
  let id = 0;
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!bright.data[i] || label[i]! >= 0) continue;
    let size = 0;
    stack.push(i);
    label[i] = id;
    while (stack.length) {
      const j = stack.pop()!;
      size++;
      const x = j % w;
      const y = (j - x) / w;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const k = yy * w + xx;
        if (bright.data[k] && label[k]! < 0) {
          label[k] = id;
          stack.push(k);
        }
      }
    }
    if (size > bestSize) {
      bestSize = size;
      bestId = id;
    }
    id++;
  }
  const share = bestSize / (w * h);
  if (share < 0.15 || share > 0.95) return null;
  // Extreme points of the component in the four diagonal directions.
  const ext = [
    { s: Infinity, p: { x: 0, y: 0 }, f: (x: number, y: number) => x + y }, // TL: min
    { s: Infinity, p: { x: 0, y: 0 }, f: (x: number, y: number) => -x + y }, // TR: min
    { s: Infinity, p: { x: 0, y: 0 }, f: (x: number, y: number) => -x - y }, // BR: min
    { s: Infinity, p: { x: 0, y: 0 }, f: (x: number, y: number) => x - y }, // BL: min
  ];
  for (let i = 0; i < w * h; i++) {
    if (label[i] !== bestId) continue;
    const x = i % w;
    const y = (i - x) / w;
    for (const e of ext) {
      const v = e.f(x, y);
      if (v < e.s) {
        e.s = v;
        e.p = { x, y };
      }
    }
  }
  return ext.map((e) => ({ x: (e.p.x + 0.5) / factor, y: (e.p.y + 0.5) / factor }));
}

/** Perspective-rectifies the quad (TL, TR, BR, BL) into an upright image (RGBA, bilinear). */
export function warpQuad(img: RGBAImage, quad: readonly P[]): RGBAImage {
  const [tl, tr, br, bl] = quad as [P, P, P, P];
  const d = (a: P, b: P) => Math.hypot(b.x - a.x, b.y - a.y);
  const W = Math.round((d(tl, tr) + d(bl, br)) / 2);
  const H = Math.round((d(tl, bl) + d(tr, br)) / 2);
  const h = homography(
    [
      { x: 0, y: 0 },
      { x: W, y: 0 },
      { x: W, y: H },
      { x: 0, y: H },
    ],
    quad,
  );
  const out = new Uint8ClampedArray(W * H * 4);
  const sw = img.width;
  const sh = img.height;
  const src = img.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = applyH(h, { x: x + 0.5, y: y + 0.5 });
      const sx = Math.min(sw - 1.001, Math.max(0, p.x - 0.5));
      const sy = Math.min(sh - 1.001, Math.max(0, p.y - 0.5));
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const fx = sx - x0;
      const fy = sy - y0;
      const o = (y * W + x) * 4;
      for (let ch = 0; ch < 4; ch++) {
        const i00 = src[(y0 * sw + x0) * 4 + ch]!;
        const i10 = src[(y0 * sw + x0 + 1) * 4 + ch]!;
        const i01 = src[((y0 + 1) * sw + x0) * 4 + ch]!;
        const i11 = src[((y0 + 1) * sw + x0 + 1) * 4 + ch]!;
        out[o + ch] =
          i00 * (1 - fx) * (1 - fy) + i10 * fx * (1 - fy) + i01 * (1 - fx) * fy + i11 * fx * fy;
      }
    }
  }
  return { width: W, height: H, data: out };
}
