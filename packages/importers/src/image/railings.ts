import type { PxSegment } from "./graph";
import { createRaster, dilate, erode, type Raster } from "./raster";
import { axisOf } from "./regularize";

/**
 * A balcony or terrace drawn outside the house: an area closed off by thin railing lines and an
 * outer wall. Coordinates are deskewed work pixels.
 */
export interface PxBalcony {
  /** Railing centre lines; ends that meet the house lie on its wall centre lines. */
  segments: PxSegment[];
  /** Outline of the area (rectilinear). */
  polygon: { x: number; y: number }[];
  /** The railing is drawn as two parallel lines: a balcony even without a label. */
  double: boolean;
}

type Rect = { x0: number; y0: number; x1: number; y1: number };

/** Fills the body of an axis segment (its thickness, at least `min` px) into `r`. */
function paintSegment(r: Raster, s: PxSegment, min: number) {
  const half = Math.max(s.thickness, min) / 2;
  const x0 = Math.max(0, Math.floor(Math.min(s.a.x, s.b.x) - half));
  const x1 = Math.min(r.width - 1, Math.ceil(Math.max(s.a.x, s.b.x) + half));
  const y0 = Math.max(0, Math.floor(Math.min(s.a.y, s.b.y) - half));
  const y1 = Math.min(r.height - 1, Math.ceil(Math.max(s.a.y, s.b.y) + half));
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  const L = Math.hypot(dx, dy) || 1;
  const axis = Math.abs(dx) < 1 || Math.abs(dy) < 1;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      if (!axis && Math.abs((x - s.a.x) * dy - (y - s.a.y) * dx) / L > half) continue;
      r.data[y * r.width + x] = 1;
    }
}

/** Pixels reachable from the image border without crossing `barrier` (4-neighbour flood). */
export function floodOutside(barrier: Raster): Raster {
  const { width: w, height: h, data } = barrier;
  const out = createRaster(w, h);
  const stack: number[] = [];
  const push = (i: number) => {
    if (!data[i] && !out.data[i]) {
      out.data[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < (h - 1) * w) push(i + w);
  }
  return out;
}

interface Component {
  box: Rect;
  pixels: number[];
}

/** 4-connected components of a mask with at least `minPixels` pixels. */
export function components(mask: Raster, minPixels: number): Component[] {
  const { width: w, height: h } = mask;
  const seen = new Uint8Array(w * h);
  const out: Component[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!mask.data[start] || seen[start]) continue;
    const pixels = [start];
    seen[start] = 1;
    const box = { x0: w, y0: h, x1: 0, y1: 0 };
    for (let k = 0; k < pixels.length; k++) {
      const i = pixels[k]!;
      const x = i % w;
      const y = (i - x) / w;
      box.x0 = Math.min(box.x0, x);
      box.x1 = Math.max(box.x1, x);
      box.y0 = Math.min(box.y0, y);
      box.y1 = Math.max(box.y1, y);
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < w * h && mask.data[j] && !seen[j]) {
          seen[j] = 1;
          pixels.push(j);
        }
    }
    if (pixels.length >= minPixels) out.push({ box, pixels });
  }
  return out;
}

/**
 * Rows of a region with one run each, grouped into bands of equal extent: a rectangle gives one
 * band, an L-shaped balcony two. Null when the region is too ragged to be a balcony.
 */
function bandsOf(c: Component, width: number, tol: number): Rect[] | null {
  const { x0, y0, y1 } = c.box;
  const rows = y1 - y0 + 1;
  const lo = new Int32Array(rows).fill(1 << 30);
  const hi = new Int32Array(rows).fill(-1);
  const count = new Int32Array(rows);
  for (const i of c.pixels) {
    const x = i % width;
    const r = (i - x) / width - y0;
    lo[r] = Math.min(lo[r]!, x);
    hi[r] = Math.max(hi[r]!, x);
    count[r]!++;
  }
  const bands: Rect[] = [];
  for (let r = 0; r < rows; r++) {
    if (count[r]! < 0.85 * (hi[r]! - lo[r]! + 1)) return null;
    const last = bands[bands.length - 1];
    if (last && Math.abs(last.x0 - lo[r]!) <= tol && Math.abs(last.x1 - hi[r]!) <= tol) {
      last.y1 = y0 + r;
      last.x0 = Math.min(last.x0, lo[r]!);
      last.x1 = Math.max(last.x1, hi[r]!);
    } else bands.push({ x0: lo[r]!, x1: hi[r]!, y0: y0 + r, y1: y0 + r });
  }
  // Bands thinner than the tolerance are drawing noise at a step: the next band takes them over.
  const solid = bands.filter((b) => b.y1 - b.y0 > tol);
  if (!solid.length || solid.length > 4) return null;
  solid[0]!.y0 = y0;
  solid[solid.length - 1]!.y1 = y1;
  for (let i = 0; i + 1 < solid.length; i++) solid[i]!.y1 = solid[i + 1]!.y0;
  return x0 >= 0 ? solid : null;
}

type Edge = { axis: "h" | "v"; c: number; s: number; e: number; out: 1 | -1 };

function edgesOf(bands: Rect[]): Edge[] {
  const edges: Edge[] = [];
  bands.forEach((b, i) => {
    edges.push({ axis: "v", c: b.x0, s: b.y0, e: b.y1, out: -1 });
    edges.push({ axis: "v", c: b.x1, s: b.y0, e: b.y1, out: 1 });
    const prev = bands[i - 1];
    const next = bands[i + 1];
    const cut = (n: Rect | undefined, y: number, out: 1 | -1) => {
      if (!n) return edges.push({ axis: "h", c: y, s: b.x0, e: b.x1, out });
      if (b.x0 < n.x0 - 2) edges.push({ axis: "h", c: y, s: b.x0, e: n.x0, out });
      if (b.x1 > n.x1 + 2) edges.push({ axis: "h", c: y, s: n.x1, e: b.x1, out });
    };
    cut(prev, b.y0, -1);
    cut(next, b.y1, 1);
  });
  return edges;
}

function polygonOf(bands: Rect[]): { x: number; y: number }[] {
  const right = bands.flatMap((b) => [
    { x: b.x1, y: b.y0 },
    { x: b.x1, y: b.y1 },
  ]);
  const left = bands.flatMap((b) => [
    { x: b.x0, y: b.y0 },
    { x: b.x0, y: b.y1 },
  ]);
  return [...right, ...left.reverse()];
}

/**
 * Finds balconies: areas outside the closed house that thin lines keep apart from the open
 * paper and that share at least a metre with an outer wall. `segments` are the house walls with
 * their openings bridged, `thin` the thin-line mask of the same frame, `T` the thickness of the
 * outer walls (≈ 0.25 m), which gives the scale.
 */
export function findBalconies(
  thin: Raster,
  segments: readonly PxSegment[],
  T: number,
): PxBalcony[] {
  const { width: w, height: h } = thin;
  if (!segments.length) return [];
  const walls = createRaster(w, h);
  for (const s of segments) paintSegment(walls, s, 3);
  const outside = floodOutside(walls);
  const lines = dilate(thin, 1);
  const barrier = createRaster(w, h);
  for (let i = 0; i < w * h; i++) barrier.data[i] = walls.data[i]! | lines.data[i]!;
  const open = floodOutside(barrier);
  const kept = createRaster(w, h);
  for (let i = 0; i < w * h; i++) kept.data[i] = outside.data[i]! && !open.data[i]! ? 1 : 0;

  // Lone lines (dimension chains, leaders, text) vanish in the opening; enclosed areas stay.
  const r = Math.max(4, Math.round(T * 0.35));
  const solid = erode(kept, r);
  const wallNear = dilate(walls, Math.ceil(T * 0.5) + r);
  const house = bboxOf(segments);
  const out: PxBalcony[] = [];
  for (const c of components(solid, 14 * T * T)) {
    const bw = c.box.x1 - c.box.x0;
    const bh = c.box.y1 - c.box.y0;
    if (Math.min(bw, bh) + 2 * r < 2.6 * T) continue; // under ~65 cm deep
    if (bw > 1.1 * (house.x1 - house.x0) && bh > 1.1 * (house.y1 - house.y0)) continue;
    if (c.pixels.length > 0.5 * (house.x1 - house.x0) * (house.y1 - house.y0)) continue;
    let touching = 0;
    for (const i of c.pixels) if (wallNear.data[i]) touching++;
    // A strip about r + T/2 deep along the shared wall: at least 1 m of it.
    if (touching < 4 * T * Math.ceil(T * 0.5) * 0.6) continue;
    const bands = bandsOf(c, w, Math.max(3, T * 0.5));
    if (!bands) continue;
    for (const b of bands) {
      b.x0 -= r;
      b.x1 += r;
    }
    bands[0]!.y0 -= r;
    bands[bands.length - 1]!.y1 += r;
    const found = railingsOf(bands, thin, segments, T);
    if (found) out.push({ ...found, polygon: polygonOf(bands) });
  }
  return out;
}

function bboxOf(segments: readonly PxSegment[]): Rect {
  const xs = segments.flatMap((s) => [s.a.x, s.b.x]);
  const ys = segments.flatMap((s) => [s.a.y, s.b.y]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

/** Outline edges that are no house wall → railing centre lines, joined at the corners. */
function railingsOf(
  bands: Rect[],
  thin: Raster,
  walls: readonly PxSegment[],
  T: number,
): { segments: PxSegment[]; double: boolean } | null {
  const ink = (x: number, y: number) => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    return xi >= 0 && yi >= 0 && xi < thin.width && yi < thin.height
      ? thin.data[yi * thin.width + xi]!
      : 0;
  };
  const isWall = (e: Edge) => {
    let covered = 0;
    for (const w of walls) {
      if (axisOf(w, 2) !== e.axis) continue;
      const c = e.axis === "h" ? (w.a.y + w.b.y) / 2 : (w.a.x + w.b.x) / 2;
      if (Math.abs(c - e.c) > w.thickness / 2 + T * 0.6) continue;
      const lo = e.axis === "h" ? Math.min(w.a.x, w.b.x) : Math.min(w.a.y, w.b.y);
      const hi = e.axis === "h" ? Math.max(w.a.x, w.b.x) : Math.max(w.a.y, w.b.y);
      covered += Math.max(0, Math.min(hi, e.e) - Math.max(lo, e.s));
    }
    return covered > 0.6 * (e.e - e.s);
  };
  const edges = edgesOf(bands).filter((e) => e.e - e.s > T * 0.5 && !isWall(e));
  if (!edges.length) return null;

  let doubled = 0;
  let total = 0;
  const lines = edges.map((e) => {
    // Share of the edge covered by ink at each offset across it.
    const reach = Math.ceil(T * 0.7);
    const rows: { off: number; f: number }[] = [];
    for (let off = -reach; off <= reach; off++) {
      let hit = 0;
      let n = 0;
      for (let u = e.s + T * 0.3; u <= e.e - T * 0.3; u++) {
        n++;
        if (e.axis === "h" ? ink(u, e.c + off) : ink(e.c + off, u)) hit++;
      }
      rows.push({ off, f: n ? hit / n : 0 });
    }
    const clusters: number[][] = [];
    for (const r of rows) {
      if (r.f < 0.6) continue;
      const last = clusters[clusters.length - 1];
      if (last && r.off - last[last.length - 1]! <= 1) last.push(r.off);
      else clusters.push([r.off]);
    }
    const mid = clusters.map((c) => (c[0]! + c[c.length - 1]!) / 2);
    const len = e.e - e.s;
    total += len;
    let c = e.c;
    let thickness = Math.max(3, T * 0.22);
    if (mid.length >= 2) {
      doubled += len;
      // The two outermost lines are the railing; lines further in are floor boards.
      const pair = e.out > 0 ? mid.slice(-2) : mid.slice(0, 2);
      c = e.c + (pair[0]! + pair[1]!) / 2;
      thickness = Math.max(3, Math.min(T * 0.6, pair[1]! - pair[0]!));
    } else if (mid.length === 1) c = e.c + mid[0]!;
    return { ...e, c, thickness };
  });

  // Corners: consecutive edges meet at each other's centre line; ends at the house run on to the
  // centre line of the wall they stop at.
  const segments = lines.map((e): PxSegment => {
    const fit = (v: number, dir: 1 | -1) => {
      const other = lines.find(
        (o) => o.axis !== e.axis && Math.abs(o.c - v) <= T && o.s <= e.c + T && o.e >= e.c - T,
      );
      if (other) return other.c;
      let best: number | null = null;
      for (const w of walls) {
        if (axisOf(w, 2) === e.axis || !axisOf(w, 2)) continue;
        const wc = e.axis === "h" ? (w.a.x + w.b.x) / 2 : (w.a.y + w.b.y) / 2;
        const lo = e.axis === "h" ? Math.min(w.a.y, w.b.y) : Math.min(w.a.x, w.b.x);
        const hi = e.axis === "h" ? Math.max(w.a.y, w.b.y) : Math.max(w.a.x, w.b.x);
        if (e.c < lo - T || e.c > hi + T) continue;
        const d = (wc - v) * dir;
        if (d < -T * 0.6 || d > T * 1.6) continue;
        if (best === null || Math.abs(wc - v) < Math.abs(best - v)) best = wc;
      }
      return best ?? v;
    };
    const s = fit(e.s, -1);
    const t = fit(e.e, 1);
    return e.axis === "h"
      ? { a: { x: s, y: e.c }, b: { x: t, y: e.c }, thickness: e.thickness }
      : { a: { x: e.c, y: s }, b: { x: e.c, y: t }, thickness: e.thickness };
  });
  return { segments, double: doubled >= 0.6 * total };
}
