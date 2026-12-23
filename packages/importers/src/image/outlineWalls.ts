import {
  createRaster,
  dilate,
  distanceTransform,
  erode,
  type Raster,
  type RGBAImage,
} from "./raster";
import { removeSmallComponents, type WallMaskResult } from "./wallMask";

/**
 * Walls drawn as coloured outlines (CAD plot / screenshot style): each wall is two parallel
 * coloured lines with paper (or window glass, a hatched column) between them, rooms are large
 * paper regions. The wall band is recovered as the outline pixels plus every region between
 * outline lines that is thin (wall interior) or small and compact (column, wall end).
 */

/** Hue bucket (30° wide, 0..11) of a saturated pixel, or -1 for grey/black/white. */
export function hueBucket(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max < 90 || max - min < 70 || (max - min) / max < 0.35) return -1;
  let h: number;
  if (max === r) h = ((g - b) / (max - min) + 6) % 6;
  else if (max === g) h = (b - r) / (max - min) + 2;
  else h = (r - g) / (max - min) + 4;
  return Math.floor((h * 60) / 30) % 12;
}

/** Nearest-neighbour upscale (keeps line colours crisp for the colour analysis). */
export function upscaleRGBA(img: RGBAImage, k: number): RGBAImage {
  if (k === 1) return img;
  const w = img.width * k;
  const h = img.height * k;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.floor(y / k);
    for (let x = 0; x < w; x++) {
      const s = (sy * img.width + Math.floor(x / k)) * 4;
      const d = (y * w + x) * 4;
      data[d] = img.data[s]!;
      data[d + 1] = img.data[s + 1]!;
      data[d + 2] = img.data[s + 2]!;
      data[d + 3] = img.data[s + 3]!;
    }
  }
  return { width: w, height: h, data };
}

/** Upscale factor for small images: the work image gets ≥ ~1400 px on its long side. */
export function upscaleFactor(width: number, height: number): number {
  const side = Math.max(width, height);
  if (side >= 1000) return 1;
  return Math.min(4, Math.ceil(1400 / side));
}

/**
 * Hue buckets used for wall outlines: colours with enough pixels lying on long horizontal or
 * vertical runs (hatches are diagonal, text is grey/black). Empty when the drawing has none.
 */
export function outlineHues(img: RGBAImage, minRun = 12): number[] {
  return outlineHueSets(img, minRun).hues;
}

/**
 * `outlineHues` plus `weak` hues: neighbours of a wall hue that also draw hatches, so only their
 * long straight runs count as outlines (a railing in the green of the floor hatch).
 */
export function outlineHueSets(img: RGBAImage, minRun = 12): { hues: number[]; weak: number[] } {
  const { width: w, height: h, data } = img;
  const bucket = new Int8Array(w * h);
  const total = new Array<number>(12).fill(0);
  for (let i = 0; i < w * h; i++) {
    const b = hueBucket(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!);
    bucket[i] = b;
    if (b >= 0) total[b]!++;
  }
  const onRun = new Uint8Array(w * h);
  const mark = (start: number, len: number, step: number) => {
    if (len >= minRun) for (let k = 0; k < len; k++) onRun[start + k * step] = 1;
  };
  // Runs of one hue (allowing 1-px interruptions by a neighbouring hue would also be fine;
  // exact runs are enough for plotted lines).
  for (let y = 0; y < h; y++) {
    let start = y * w;
    for (let x = 1; x <= w; x++) {
      const i = y * w + x;
      if (x === w || bucket[i] !== bucket[start]) {
        if (bucket[start]! >= 0) mark(start, i - start, 1);
        start = i;
      }
    }
  }
  for (let x = 0; x < w; x++) {
    let start = x;
    for (let y = 1; y <= h; y++) {
      const i = y * w + x;
      if (y === h || bucket[i] !== bucket[start]) {
        if (bucket[start]! >= 0) mark(start, (i - start) / w, w);
        start = i;
      }
    }
  }
  const axis = new Array<number>(12).fill(0);
  for (let i = 0; i < w * h; i++) if (onRun[i]) axis[bucket[i]!]!++;
  const best = Math.max(...axis);
  if (best < (w + h) * 0.5) return { hues: [], weak: [] };
  const hues: number[] = [];
  for (let b = 0; b < 12; b++) {
    if (axis[b]! >= best * 0.04 && axis[b]! >= total[b]! * 0.5) hues.push(b);
  }
  // Anti-aliasing shifts some lines of a layer into the neighbouring bucket (magenta column
  // outlines read as violet): neighbours of a wall hue need far fewer pixels.
  for (const b of [...hues])
    for (const n of [(b + 1) % 12, (b + 11) % 12])
      if (!hues.includes(n) && axis[n]! >= best * 0.01 && axis[n]! >= total[n]! * 0.6) hues.push(n);
  hues.sort((p, q) => p - q);
  const weak: number[] = [];
  for (let b = 0; b < 12; b++)
    if (
      !hues.includes(b) &&
      axis[b]! >= best * 0.1 &&
      (hues.includes((b + 1) % 12) || hues.includes((b + 11) % 12))
    )
      weak.push(b);
  return { hues, weak };
}

/**
 * 0/1 mask of the outline pixels (hues from `outlineHues`) that lie on a horizontal or vertical
 * run of at least `minRun` pixels of an outline hue: plotted wall lines stay, coloured text and
 * the anti-aliased fringes of black text drop out.
 */
export function outlineMask(img: RGBAImage, hues: readonly number[], minRun = 5): Raster {
  const { width: w, height: h } = img;
  const set = new Set(hues);
  const on = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const b = hueBucket(img.data[i * 4]!, img.data[i * 4 + 1]!, img.data[i * 4 + 2]!);
    on[i] = b >= 0 && set.has(b) ? 1 : 0;
  }
  const out = createRaster(w, h);
  for (let y = 0; y < h; y++) {
    let run = 0;
    for (let x = 0; x <= w; x++) {
      if (x < w && on[y * w + x]) run++;
      else {
        if (run >= minRun) for (let k = x - run; k < x; k++) out.data[y * w + k] = 1;
        run = 0;
      }
    }
  }
  for (let x = 0; x < w; x++) {
    let run = 0;
    for (let y = 0; y <= h; y++) {
      if (y < h && on[y * w + x]) run++;
      else {
        if (run >= minRun) for (let k = y - run; k < y; k++) out.data[k * w + x] = 1;
        run = 0;
      }
    }
  }
  return out;
}

/**
 * Typical gap (px) between the two outline lines of a wall: the most common short run of
 * non-outline pixels enclosed by outline pixels on both sides, horizontally and vertically.
 */
export function outlineGap(outline: Raster, maxGap = 30): number | null {
  const { width: w, height: h, data } = outline;
  const counts = new Array<number>(maxGap + 1).fill(0);
  const scan = (n: number, len: number, at: (j: number, k: number) => number) => {
    for (let j = 0; j < n; j++) {
      let last = -1;
      for (let k = 0; k < len; k++) {
        if (!data[at(j, k)]) continue;
        const gap = k - last - 1;
        if (last >= 0 && gap >= 1 && gap <= maxGap) counts[gap]!++;
        last = k;
      }
    }
  };
  scan(h, w, (y, x) => y * w + x);
  scan(w, h, (x, y) => y * w + x);
  // Gaps of 1–2 px are the offset between a line and its plotted shadow, not a wall.
  let best = 0;
  for (let g = 3; g <= maxGap; g++) if (counts[g]! > counts[best]!) best = g;
  return counts[best]! > 0 ? best : null;
}

/**
 * Wall mask of an outline drawing, or null when the image is not one (no outline colour, or
 * too little wall band found).
 */
export function outlineWallMask(img: RGBAImage): (WallMaskResult & { hues: number[] }) | null {
  const { hues, weak } = outlineHueSets(img);
  if (!hues.length) return null;
  const outline = outlineMask(img, hues);
  // CAD plots draw thin lines, usually one colour per layer; a single colour drawn with a thick
  // pen (hand sketch in blue ink) or filled walls are left to the classic mask.
  if (hues.length < 2 && medianStroke(outline) > 3) return null;
  const gap = outlineGap(outline);
  if (!gap) return null;
  if (weak.length) {
    const lines = outlineMask(img, weak, 24);
    for (let i = 0; i < outline.data.length; i++) if (lines.data[i]) outline.data[i] = 1;
  }
  const { width: w, height: h } = outline;
  // Closing by half the gap fills each wall between its two lines (window glass included).
  const r = Math.ceil(gap / 2) + 1;
  const closed = erode(dilate(outline, r), r);

  // Regions left between closed lines (4-connected): small compact ones are columns and wall
  // ends drawn as hatched squares; they belong to the wall.
  const label = new Int32Array(w * h).fill(-1);
  const stack: number[] = [];
  const longSide = Math.max(w, h);
  // Columns are often rectangular (one side ≈ a wall thickness, the other up to ~1 m).
  const small = Math.max(gap * 8, longSide * 0.045);
  const mask = createRaster(w, h);
  mask.data.set(closed.data);
  // Thick walls are wider than the closing: their inside stays a thin enclosed strip. Strips
  // whose widest point is at most a thick wall's half-width are filled.
  const free = createRaster(w, h);
  for (let i = 0; i < w * h; i++) free.data[i] = closed.data[i] ? 0 : 1;
  const inner = distanceTransform(free);
  const thinHalf = Math.max(gap * 2, longSide * 0.008);
  for (let s0 = 0; s0 < w * h; s0++) {
    if (closed.data[s0] || label[s0]! >= 0) continue;
    const pixels: number[] = [];
    let x0 = w;
    let y0 = h;
    let x1 = 0;
    let y1 = 0;
    let edge = false;
    let widest = 0;
    label[s0] = 1;
    stack.push(s0);
    while (stack.length) {
      const i = stack.pop()!;
      pixels.push(i);
      if (inner[i]! > widest) widest = inner[i]!;
      const x = i % w;
      const y = (i - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
      if (x > 0 && !closed.data[i - 1] && label[i - 1]! < 0) {
        label[i - 1] = 1;
        stack.push(i - 1);
      }
      if (x < w - 1 && !closed.data[i + 1] && label[i + 1]! < 0) {
        label[i + 1] = 1;
        stack.push(i + 1);
      }
      if (y > 0 && !closed.data[i - w] && label[i - w]! < 0) {
        label[i - w] = 1;
        stack.push(i - w);
      }
      if (y < h - 1 && !closed.data[i + w] && label[i + w]! < 0) {
        label[i + w] = 1;
        stack.push(i + w);
      }
    }
    // Columns are narrow and densely hatched: an empty box between walls is a shaft or a
    // cupboard, a space of its own (filling it would swallow the walls around it).
    const narrow = Math.min(x1 - x0, y1 - y0) + 1 <= small;
    const column = narrow && inkedShare(img, pixels) >= 0.3;
    if (!edge && (column || widest <= thinHalf)) for (const i of pixels) mask.data[i] = 1;
  }

  // Tables and legends drawn in an outline colour fill up as solid blocks: walls never do.
  dropSolidBlocks(mask, small);

  // Coloured text (area labels) leaves small blobs; walls form one large network.
  // Short wall pieces between two openings and free-standing columns are small as well, but as
  // wide as a wall and solid.
  const cleaned = removeSmallComponents(
    mask,
    Math.round(longSide * 0.1),
    (c) =>
      Math.min(c.width, c.height) >= gap * 2 &&
      Math.max(c.width, c.height) >= gap * 4 &&
      c.pixels >= c.width * c.height * 0.6,
  );
  mask.data.set(cleaned.data);

  // Lone outline strokes (an outline colour used for a single line) are no wall: keep only
  // pixels within a band that is at least a wall gap wide somewhere.
  const band = distanceTransform(mask);
  let bandPixels = 0;
  for (let i = 0; i < w * h; i++) if (band[i]! >= gap / 2) bandPixels++;
  if (bandPixels < (w + h) * gap * 0.5) return null;
  // Half-width of the thickest walls (exterior): the distance transform on the wall centre
  // lines (ridge pixels), high percentile. Solid shafts and filled closets are left out (their
  // ridge is wider than any wall).
  const ridge: number[] = [];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = band[i]!;
      if (v < 1 || v > thinHalf) continue;
      const hRidge = v >= band[i - 1]! && v >= band[i + 1]!;
      const vRidge = v >= band[i - w]! && v >= band[i + w]!;
      if (hRidge !== vRidge) ridge.push(v);
    }
  ridge.sort((a, b) => a - b);
  const maxHalf = Math.max(gap / 2 + 1.5, ridge[Math.floor(ridge.length * 0.9)] ?? 0);
  return { mask, maxHalfWidth: maxHalf, minHalfWidth: Math.max(1, (gap / 2 + 1.5) * 0.6), hues };
}

/** Share of `pixels` that are not paper white (hatching, fill). */
function inkedShare(img: RGBAImage, pixels: readonly number[]): number {
  let n = 0;
  for (const i of pixels)
    if (Math.min(img.data[i * 4]!, img.data[i * 4 + 1]!, img.data[i * 4 + 2]!) < 200) n++;
  return n / Math.max(1, pixels.length);
}

/**
 * Removes components that fill most of their bounding box while being larger than `small` in
 * both directions (filled tables, title blocks). Wall networks and columns are kept.
 */
export function dropSolidBlocks(mask: Raster, small: number): void {
  const { width: w, height: h } = mask;
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let s0 = 0; s0 < w * h; s0++) {
    if (!mask.data[s0] || seen[s0]) continue;
    const pixels: number[] = [];
    let x0 = w;
    let y0 = h;
    let x1 = 0;
    let y1 = 0;
    seen[s0] = 1;
    stack.push(s0);
    while (stack.length) {
      const i = stack.pop()!;
      pixels.push(i);
      const x = i % w;
      const y = (i - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const j of [
        x > 0 ? i - 1 : -1,
        x < w - 1 ? i + 1 : -1,
        y > 0 ? i - w : -1,
        y < h - 1 ? i + w : -1,
      ])
        if (j >= 0 && mask.data[j] && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
    }
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    if (bw > small && bh > small && pixels.length > bw * bh * 0.55)
      for (const i of pixels) mask.data[i] = 0;
  }
}

/** `ink` without the pixels that are saturated colour in `img` (same frame). */
export function withoutColour(ink: Raster, img: RGBAImage): Raster {
  const out = createRaster(ink.width, ink.height);
  const d = img.data;
  for (let i = 0; i < ink.width * ink.height; i++) {
    if (!ink.data[i]) continue;
    out.data[i] = hueBucket(d[i * 4]!, d[i * 4 + 1]!, d[i * 4 + 2]!) < 0 ? 1 : 0;
  }
  return out;
}

/**
 * Grey and black strokes of a colour plot: furniture symbols are drawn in light grey under the
 * coloured hatching, too faint for the adaptive threshold and cut up by the crossing lines.
 */
export function neutralLines(img: RGBAImage): Raster {
  const out = createRaster(img.width, img.height);
  const d = img.data;
  for (let i = 0; i < img.width * img.height; i++) {
    const r = d[i * 4]!;
    const g = d[i * 4 + 1]!;
    const b = d[i * 4 + 2]!;
    const max = Math.max(r, g, b);
    if (max < 215 && max - Math.min(r, g, b) < 36) out.data[i] = 1;
  }
  return out;
}

/** Median width (px) of horizontal runs of `mask` pixels: the stroke width of vertical lines. */
export function medianStroke(mask: Raster): number {
  const runs: number[] = [];
  for (let y = 0; y < mask.height; y++) {
    let r = 0;
    for (let x = 0; x <= mask.width; x++) {
      if (x < mask.width && mask.data[y * mask.width + x]) r++;
      else if (r) {
        runs.push(r);
        r = 0;
      }
    }
  }
  runs.sort((a, b) => a - b);
  return runs[runs.length >> 1] ?? 0;
}

/**
 * Walls drawn as thick dark strokes, whatever colours the rooms and the furniture have. A colour
 * plot has next to no thick dark strokes at all, so the two never come close.
 */
export function hasSolidWalls(img: RGBAImage): boolean {
  const { width: w, height: h, data: d } = img;
  const long = Math.max(w, h);
  const dark = createRaster(w, h);
  for (let i = 0; i < w * h; i++)
    if (0.3 * d[i * 4]! + 0.59 * d[i * 4 + 1]! + 0.11 * d[i * 4 + 2]! < 120) dark.data[i] = 1;
  const half = distanceTransform(dark);
  const least = Math.max(3, 0.003 * long);
  const core = createRaster(w, h);
  for (let i = 0; i < w * h; i++) if (half[i]! >= least) core.data[i] = 1;
  // Logos and filled title blocks are no walls: walls are long and hollow.
  const walls = removeSmallComponents(core, 0.12 * long);
  dropSolidBlocks(walls, 0.045 * long);
  let n = 0;
  for (const v of walls.data) n += v;
  return n > 2 * (w + h);
}

/** A colour CAD plot (walls as thin coloured outlines, one colour per layer). */
export function isOutlinePlot(img: RGBAImage): boolean {
  const hues = outlineHues(img);
  if (hues.length >= 2) return true;
  return hues.length === 1 && medianStroke(outlineMask(img, hues)) <= 3;
}
