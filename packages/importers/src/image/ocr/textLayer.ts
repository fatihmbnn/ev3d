import {
  binarizeThin,
  createRaster,
  dilate,
  distanceTransform,
  otsuThreshold,
  toGray,
  type RGBAImage,
} from "../raster";
import type { OcrText } from "./parse";

interface Blob {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  pixels: number[];
}
const width = (b: Blob) => b.x1 - b.x0 + 1;
const height = (b: Blob) => b.y1 - b.y0 + 1;

/** Removes everything in and right around strokes at least `half` px to the middle: walls. */
function dropWalls(ink: Uint8Array, gray: Uint8Array, w: number, h: number, half: number): void {
  const split = otsuThreshold({ width: w, height: h, data: gray });
  const dark = createRaster(w, h);
  for (let i = 0; i < w * h; i++) dark.data[i] = gray[i]! <= split ? 1 : 0;
  const depth = distanceTransform(dark);
  const core = createRaster(w, h);
  for (let i = 0; i < w * h; i++) core.data[i] = depth[i]! >= half ? 1 : 0;
  const walls = dilate(core, Math.ceil(half) + 3);
  for (let i = 0; i < w * h; i++) if (walls.data[i]) ink[i] = 0;
}

/** Removes straight horizontal and vertical strokes too long for a letter (floor boards, edges). */
function dropLongLines(ink: Uint8Array, w: number, h: number, least: number): void {
  const drop: number[] = [];
  const scan = (n: number, len: number, step: number, at: (j: number) => number) => {
    for (let j = 0; j < n; j++) {
      let run = 0;
      for (let k = 0; k <= len; k++) {
        if (k < len && ink[at(j) + k * step]) run++;
        else {
          if (run >= least) for (let q = k - run; q < k; q++) drop.push(at(j) + q * step);
          run = 0;
        }
      }
    }
  };
  scan(h, w, 1, (y) => y * w);
  scan(w, h, w, (x) => x);
  for (const i of drop) ink[i] = 0;
}

/**
 * The lettering of a plan alone, dark on white: walls, furniture symbols, hatching and the dust
 * of a scan are left out, because a text reader takes them for letters and loses the real words
 * beside them. Letters are small strokes with a neighbour of their own size on the same line
 * (or in the same column: dimensions are written along the walls).
 */
export function textLayer(img: RGBAImage): RGBAImage {
  const { width: w, height: h } = img;
  const gray = toGray(img).data;
  const ink = binarizeThin({ width: w, height: h, data: gray }).data;
  const long = Math.max(w, h);
  const largest = Math.max(20, 0.025 * long);
  dropWalls(ink, gray, w, h, Math.max(4, 0.004 * long));
  dropLongLines(ink, w, h, Math.round(Math.max(28, 0.045 * long)));

  const seen = new Uint8Array(w * h);
  const letters: Blob[] = [];
  const marks: Blob[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!ink[start] || seen[start]) continue;
    const b: Blob = { x0: w, y0: h, x1: 0, y1: 0, pixels: [start] };
    seen[start] = 1;
    for (let k = 0; k < b.pixels.length; k++) {
      const i = b.pixels[k]!;
      const x = i % w;
      const y = (i - x) / w;
      b.x0 = Math.min(b.x0, x);
      b.x1 = Math.max(b.x1, x);
      b.y0 = Math.min(b.y0, y);
      b.y1 = Math.max(b.y1, y);
      for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++)
        for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
          const j = yy * w + xx;
          if (ink[j] && !seen[j]) {
            seen[j] = 1;
            b.pixels.push(j);
          }
        }
    }
    const size = Math.max(width(b), height(b));
    if (size >= 5 && size <= largest && b.pixels.length >= 6) letters.push(b);
    else if (size < 5 && b.pixels.length >= 2) marks.push(b);
  }

  const kept = new Set<Blob>();
  for (const along of ["row", "column"] as const) {
    const line = words(letters, along);
    addLoose(line, [...letters, ...marks], along);
    for (const b of line) kept.add(b);
  }

  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (const b of kept) {
    // Full contrast against the paper right around the letter, whatever colour the room has.
    let dark = 255;
    let light = 0;
    const box = {
      x0: Math.max(0, b.x0 - 2),
      y0: Math.max(0, b.y0 - 2),
      x1: Math.min(w - 1, b.x1 + 2),
      y1: Math.min(h - 1, b.y1 + 2),
    };
    for (let y = box.y0; y <= box.y1; y++)
      for (let x = box.x0; x <= box.x1; x++) {
        dark = Math.min(dark, gray[y * w + x]!);
        light = Math.max(light, gray[y * w + x]!);
      }
    const k = 255 / Math.max(1, 0.92 * (light - dark));
    for (const i of b.pixels) {
      const x = i % w;
      const y = (i - x) / w;
      for (let yy = Math.max(box.y0, y - 1); yy <= Math.min(box.y1, y + 1); yy++)
        for (let xx = Math.max(box.x0, x - 1); xx <= Math.min(box.x1, x + 1); xx++) {
          const j = yy * w + xx;
          const v = Math.min(data[j * 4]!, (gray[j]! - dark) * k);
          data[j * 4] = data[j * 4 + 1] = data[j * 4 + 2] = v;
        }
    }
  }
  return { width: w, height: h, data };
}

/** Letters that stand in a row (or a column) with others of their size, a hair apart. */
function words(letters: readonly Blob[], along: "row" | "column"): Blob[] {
  const row = along === "row";
  // Along the line of text and across it, as [start, end].
  const u = (b: Blob) => (row ? [b.x0, b.x1] : [b.y0, b.y1]) as [number, number];
  const v = (b: Blob) => (row ? [b.y0, b.y1] : [b.x0, b.x1]) as [number, number];
  const tall = (b: Blob) => v(b)[1] - v(b)[0] + 1;
  const sorted = [...letters].sort((a, b) => u(a)[0] - u(b)[0]);
  const group = sorted.map((_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i]!)));
  const widest = Math.max(0, ...sorted.map(tall));
  sorted.forEach((a, i) => {
    for (let k = i + 1; k < sorted.length && u(sorted[k]!)[0] - u(a)[1] < widest; k++) {
      const b = sorted[k]!;
      const lo = Math.min(tall(a), tall(b));
      const hi = Math.max(tall(a), tall(b));
      const shared = Math.min(v(a)[1], v(b)[1]) - Math.max(v(a)[0], v(b)[0]) + 1;
      if (hi < 1.9 * lo && shared > 0.6 * lo && u(b)[0] - u(a)[1] < Math.max(4, 0.75 * hi))
        group[root(i)] = root(k);
    }
  });
  const members = new Map<number, Blob[]>();
  sorted.forEach((b, i) => members.set(root(i), [...(members.get(root(i)) ?? []), b]));
  // Bars alone are hatching or the pieces of a cut line, not a word.
  const bar = (b: Blob) => Math.min(width(b), height(b)) < 0.3 * Math.max(width(b), height(b));
  return [...members.values()].filter((m) => m.filter((b) => !bar(b)).length >= 2).flat();
}

/**
 * Adds what belongs to the words but stands alone: commas and dots, the digits around them
 * ("4,00") and single letters after a space ("Oda 1").
 */
function addLoose(line: Blob[], loose: readonly Blob[], along: "row" | "column"): void {
  const row = along === "row";
  const have = new Set(line);
  for (let k = 0; k < line.length; k++) {
    const a = line[k]!;
    const size = row ? height(a) : width(a);
    // Growth starts from full letters: a comma says nothing about the size of its line.
    if (size < 5) continue;
    for (const b of loose) {
      if (have.has(b)) continue;
      const tall = row ? height(b) : width(b);
      const wide = row ? width(b) : height(b);
      if (tall > 1.35 * size || wide > 1.6 * size) continue;
      const gap = row ? Math.max(b.x0 - a.x1, a.x0 - b.x1) : Math.max(b.y0 - a.y1, a.y0 - b.y1);
      // Small marks stand close; a full letter may follow a space or a comma.
      if (gap > (tall < 0.6 * size ? 0.4 : 1) * size) continue;
      // Accents and the dot of "İ" stand above their letter, the "²" of an area near its top.
      const middle = row ? (b.y0 + b.y1) / 2 : (b.x0 + b.x1) / 2;
      const [lo, hi] = row ? [a.y0, a.y1] : [a.x0, a.x1];
      if (middle < lo - (gap < 0 ? 0.45 : 0.2) * size || middle > hi + 0.25 * size) continue;
      have.add(b);
      line.push(b);
    }
  }
}

/**
 * Words of both reading passes. The clean pass wins where they overlap; from the untouched image
 * come only clear words the text layer lost (light text on dark, unusually large letters).
 */
export function mergeTexts(clean: readonly OcrText[], raw: readonly OcrText[]): OcrText[] {
  const overlaps = (a: OcrText, b: OcrText) =>
    Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0) && Math.min(a.y1, b.y1) > Math.max(a.y0, b.y0);
  const clear = (t: OcrText) =>
    t.confidence >= 70 && t.text.replace(/[^\p{L}\p{N}]/gu, "").length >= 3;
  return [...clean, ...raw.filter((t) => clear(t) && !clean.some((c) => overlaps(c, t)))];
}
