import {
  add,
  distance,
  normalize,
  pointSegmentDistance,
  scale,
  sub,
  type Vec2,
  type Wall,
} from "@ev3d/plan-core";

/** Snap priority (doc §5): end points, wall bodies, 90°/45° angles, 5 cm grid. */
export type SnapKind = "endpoint" | "wall" | "angle" | "grid" | "free";

export interface SnapResult {
  point: Vec2;
  kind: SnapKind;
  wallId?: string;
  /** Angle guide ray origin (the previous point) when an angle snap applied. */
  guideFrom?: Vec2;
}

export interface SnapOptions {
  walls: readonly Wall[];
  /** Previous point of the wall being drawn (enables angle snapping). */
  from?: Vec2;
  /** Snap radius in metres (usually ~10 px converted at the current zoom). */
  tolerance: number;
  grid?: number;
  angleStepDeg?: number;
  /** Angle tolerance in degrees for the angle snap. */
  angleToleranceDeg?: number;
  /** Disable all snapping (Alt held). */
  disabled?: boolean;
}

export const GRID = 0.05;
const DEG = Math.PI / 180;

/** Rounds to the grid, then to 1 µm so that 7.1 stays 7.1 (no 7.1000000000000005). */
const clean = (v: number) => Math.round(v * 1e6) / 1e6;
export const snapToGrid = (p: Vec2, grid = GRID): Vec2 => ({
  x: clean(Math.round(p.x / grid) * grid),
  y: clean(Math.round(p.y / grid) * grid),
});

/** Distinct wall end points. */
export function wallVertices(walls: readonly Wall[]): Vec2[] {
  const seen = new Map<string, Vec2>();
  for (const w of walls) {
    for (const p of [w.a, w.b]) seen.set(`${p.x.toFixed(4)},${p.y.toFixed(4)}`, p);
  }
  return [...seen.values()];
}

export function snapPoint(raw: Vec2, opt: SnapOptions): SnapResult {
  if (opt.disabled) return { point: raw, kind: "free" };
  const grid = opt.grid ?? GRID;

  // 1. End points.
  let best: { p: Vec2; d: number } | null = null;
  for (const v of wallVertices(opt.walls)) {
    const d = distance(raw, v);
    if (d <= opt.tolerance && (!best || d < best.d)) best = { p: v, d };
  }
  if (best) return { point: best.p, kind: "endpoint" };

  // 2. Angle ray from the previous point (0°, 45°, 90°, …).
  let ray: { dir: Vec2; from: Vec2 } | null = null;
  if (opt.from && distance(raw, opt.from) > 1e-6) {
    const step = (opt.angleStepDeg ?? 45) * DEG;
    const v = sub(raw, opt.from);
    const ang = Math.atan2(v.y, v.x);
    const snapped = Math.round(ang / step) * step;
    if (Math.abs(ang - snapped) <= (opt.angleToleranceDeg ?? 6) * DEG) {
      ray = { dir: { x: Math.cos(snapped), y: Math.sin(snapped) }, from: opt.from };
    }
  }

  // 3. Wall bodies (on the angle ray if there is one: the ray/wall intersection).
  let wallHit: { p: Vec2; d: number; id: string } | null = null;
  for (const w of opt.walls) {
    let p: Vec2;
    if (ray) {
      const hit = raySegment(ray.from, ray.dir, w.a, w.b);
      if (!hit) continue;
      p = hit;
    } else {
      const { t } = pointSegmentDistance(raw, w.a, w.b);
      p = add(w.a, scale(sub(w.b, w.a), t));
    }
    const d = distance(raw, p);
    if (d <= opt.tolerance && (!wallHit || d < wallHit.d)) wallHit = { p, d, id: w.id };
  }
  if (wallHit) {
    return { point: wallHit.p, kind: "wall", wallId: wallHit.id, guideFrom: ray?.from };
  }

  // 4. Angle snap with the length rounded to the grid, else plain grid.
  if (ray) {
    const len = Math.round(dotLen(sub(raw, ray.from), ray.dir) / grid) * grid;
    const q = add(ray.from, scale(ray.dir, len));
    return { point: { x: clean(q.x), y: clean(q.y) }, kind: "angle", guideFrom: ray.from };
  }
  return { point: snapToGrid(raw, grid), kind: "grid" };
}

const dotLen = (v: Vec2, d: Vec2) => v.x * d.x + v.y * d.y;

/** Intersection of the ray `from + s·dir` (s ≥ 0) with segment ab. */
function raySegment(from: Vec2, dir: Vec2, a: Vec2, b: Vec2): Vec2 | null {
  const e = sub(b, a);
  const den = dir.x * e.y - dir.y * e.x;
  if (Math.abs(den) < 1e-9) return null;
  const w = sub(a, from);
  const s = (w.x * e.y - w.y * e.x) / den;
  const t = (w.x * dir.y - w.y * dir.x) / den;
  if (s < 1e-6 || t < -1e-9 || t > 1 + 1e-9) return null;
  return add(from, scale(dir, s));
}

/** Unit direction helper re-exported for tools. */
export const direction = (a: Vec2, b: Vec2) => normalize(sub(b, a));
