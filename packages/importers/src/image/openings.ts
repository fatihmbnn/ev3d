import { dilate, type Raster } from "./raster";
import type { buildLines } from "./regularize";

type Line = ReturnType<typeof buildLines>[number];

export type PxOpeningType = "door" | "window" | "passage";

export interface PxOpening {
  axis: "h" | "v";
  /** Line coordinate (y for horizontal walls). */
  c: number;
  /** Gap start/end along the line (px). */
  s: number;
  e: number;
  type: PxOpeningType;
  /** Door hinge at the gap start (towards the wall's a end). */
  hingeAtStart: boolean;
  /** Door opens towards +normal of the wall direction (perp = (−dy, dx)). */
  frontSide: boolean;
  /** Evidence score 0–1. */
  score: number;
}

export interface OpeningOptions {
  /** Thickness of exterior walls (px). */
  wallThickness: number;
  /** Thick-wall mask in the same frame: evidence lines must not be wall. */
  wallMask?: Raster;
  minGap?: number;
  maxGap?: number;
}

/** Ink lookup helper with bounds check. */
function inkAt(ink: Raster, x: number, y: number): boolean {
  const xi = Math.round(x);
  const yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= ink.width || yi >= ink.height) return false;
  return ink.data[yi * ink.width + xi] === 1;
}

/** Point on a line: (along, across) → image px. */
const at = (axis: "h" | "v", c: number, along: number, across: number) =>
  axis === "h" ? { x: along, y: c + across } : { x: c + across, y: along };

/** Window: two or more thin ink lines running along the gap inside the wall band. */
export function windowScore(
  ink: Raster,
  axis: "h" | "v",
  c: number,
  s: number,
  e: number,
  t: number,
): number {
  const span = e - s;
  const from = s + span * 0.15;
  const to = e - span * 0.15;
  const half = Math.ceil(t * 0.65);
  const rows: number[] = [];
  for (let off = -half; off <= half; off++) {
    let hit = 0;
    let n = 0;
    for (let u = from; u <= to; u += 1) {
      const p = at(axis, c, u, off);
      n++;
      if (inkAt(ink, p.x, p.y)) hit++;
    }
    rows.push(n ? hit / n : 0);
  }
  // Count separated runs of rows that are mostly ink.
  let clusters = 0;
  let inRun = false;
  let best = 0;
  for (const f of rows) {
    if (f > 0.7) {
      if (!inRun) clusters++;
      inRun = true;
      best = Math.max(best, f);
    } else inRun = false;
  }
  // Solid ink across the whole band is a wall, not glass.
  const solid = rows.filter((f) => f > 0.7).length > rows.length * 0.6;
  return clusters >= 2 && !solid ? best : 0;
}

/** Door: a quarter arc of radius = gap width from a hinge at one gap end, on either side. */
export function doorScore(
  ink: Raster,
  axis: "h" | "v",
  c: number,
  s: number,
  e: number,
): { score: number; hingeAtStart: boolean; frontSide: boolean } {
  const R = e - s;
  let best = { score: 0, hingeAtStart: true, frontSide: true };
  for (const hingeAtStart of [true, false]) {
    for (const frontSide of [true, false]) {
      const hinge = hingeAtStart ? s : e;
      const dirAlong = hingeAtStart ? 1 : -1;
      // perp of the wall direction (+along) is (−dy, dx): for horizontal (1,0) → (0,1) = +y;
      // for vertical (0,1) → (−1,0) = −x.
      const normalSign = axis === "h" ? 1 : -1;
      const side = (frontSide ? 1 : -1) * normalSign;
      let hit = 0;
      const N = 36;
      for (let k = 0; k < N; k++) {
        const ang = ((12 + (66 * k) / (N - 1)) * Math.PI) / 180;
        // Radius tolerance: drawn leaves are rarely exactly as wide as the measured gap.
        for (const f of [1, 0.94, 1.06, 0.88]) {
          const along = hinge + dirAlong * R * f * Math.cos(ang);
          const across = side * R * f * Math.sin(ang);
          const p = at(axis, c, along, across);
          if (inkAt(ink, p.x, p.y)) {
            hit++;
            break;
          }
        }
      }
      const arc = hit / N;
      // Door leaf: a straight line from the hinge, perpendicular to the wall, as long as the gap.
      let leafHit = 0;
      const M = 20;
      for (let k = 0; k < M; k++) {
        const r = R * (0.2 + (0.7 * k) / (M - 1));
        let any = false;
        for (const dAlong of [0, 2, -2, 4]) {
          const p = at(axis, c, hinge + dirAlong * dAlong, side * r);
          if (inkAt(ink, p.x, p.y)) any = true;
        }
        if (any) leafHit++;
      }
      const leaf = leafHit / M;
      const score = Math.max(arc, 0.55 * arc + 0.45 * leaf, leaf > 0.9 ? 0.62 : 0);
      if (score > best.score) best = { score, hingeAtStart, frontSide };
    }
  }
  return best;
}

/**
 * Finds door/window/passage gaps between collinear wall runs and bridges them (the runs merge,
 * the gap becomes an opening). Also extends a run end up to a perpendicular wall when the gap in
 * between carries a door arc or window glass. Mutates `lines`.
 */
export function findOpenings(lines: Line[], inkRaw: Raster, opts: OpeningOptions): PxOpening[] {
  const T = opts.wallThickness;
  const minGap = opts.minGap ?? 1.6 * T;
  const maxGap = opts.maxGap ?? 13 * T;
  // Thin-line evidence = ink that is not part of a thick wall.
  let thinInk = inkRaw;
  if (opts.wallMask) {
    const wallsGrown = dilate(opts.wallMask, 3);
    thinInk = { ...inkRaw, data: inkRaw.data.map((v, i) => (v && !wallsGrown.data[i] ? 1 : 0)) };
  }
  const ink = dilate(thinInk, 1);
  const out: PxOpening[] = [];

  const crosses = (axis: "h" | "v", c: number, s: number, e: number) =>
    lines.some(
      (o) =>
        o.axis !== axis &&
        o.c > s + 2 &&
        o.c < e - 2 &&
        o.runs.some((r) => r.s <= c + 2 && r.e >= c - 2),
    );

  /** A perpendicular wall passes through the line at `along` (within a wall thickness). */
  const endsAtWall = (line: Line, along: number) =>
    lines.some(
      (o) =>
        o.axis !== line.axis &&
        Math.abs(o.c - along) <= T / 2 &&
        o.runs.some((r) => r.s <= line.c + T && r.e >= line.c - T),
    );

  const classify = (axis: "h" | "v", c: number, s: number, e: number, t: number) => {
    const win = windowScore(ink, axis, c, s, e, t);
    const door = doorScore(ink, axis, c, s, e);
    if (door.score >= 0.6 && door.score >= win) return { type: "door" as const, ...door };
    if (win > 0)
      return { type: "window" as const, score: win, hingeAtStart: true, frontSide: true };
    return { type: "passage" as const, score: 0.3, hingeAtStart: true, frontSide: true };
  };

  for (const line of lines) {
    // 1) Gaps between consecutive runs.
    for (let i = 0; i + 1 < line.runs.length; i++) {
      const r0 = line.runs[i]!;
      const r1 = line.runs[i + 1]!;
      const g0 = r0.e;
      const g1 = r1.s;
      const gap = g1 - g0;
      if (gap < minGap || gap > maxGap) continue;
      if (crosses(line.axis, line.c, g0, g1)) continue;
      const t = (r0.t + r1.t) / 2;
      const cls = classify(line.axis, line.c, g0, g1, t);
      // Plain gaps wider than a double door are left open (open-plan spaces), and so is a gap
      // closed by perpendicular walls at both ends: that is a corridor crossing, not a doorway.
      // Outer walls are closed shells: a plain gap there is a balcony/terrace door, kept up to
      // the full maximum.
      const exterior = Math.min(r0.t, r1.t) >= 0.7 * T;
      if (
        cls.type === "passage" &&
        ((!exterior && gap > 7 * T) || (endsAtWall(line, g0) && endsAtWall(line, g1)))
      ) {
        continue;
      }
      out.push({ axis: line.axis, c: line.c, s: g0, e: g1, ...cls });
      r0.e = r1.e;
      r0.t = (r0.t * (g0 - r0.s) + r1.t * (r1.e - r1.s)) / Math.max(1, g0 - r0.s + (r1.e - r1.s));
      line.runs.splice(i + 1, 1);
      i--;
    }
  }

  // 2) Run ends that stop short of a perpendicular wall with a door/window in between.
  for (const line of lines) {
    for (const r of line.runs) {
      for (const end of ["s", "e"] as const) {
        const p = r[end];
        let target: number | null = null;
        for (const o of lines) {
          if (o.axis === line.axis) continue;
          if (!o.runs.some((q) => q.s <= line.c + T && q.e >= line.c - T)) continue;
          const d = end === "e" ? o.c - p : p - o.c;
          if (
            d >= minGap &&
            d <= maxGap * 0.85 &&
            (target === null || Math.abs(o.c - p) < Math.abs(target - p))
          ) {
            target = o.c;
          }
        }
        if (target === null) continue;
        const g0 = Math.min(p, target);
        const g1 = Math.max(p, target);
        // The perpendicular wall's half thickness is part of the wall, not the gap.
        const cls = classify(
          line.axis,
          line.c,
          g0 + (end === "s" ? T / 2 : 0),
          g1 - (end === "e" ? T / 2 : 0),
          r.t,
        );
        const s0 = end === "s" ? g0 + T / 2 : g0;
        const s1 = end === "e" ? g1 - T / 2 : g1;
        // Stronger evidence needed here: nothing else says this wall continues.
        if (cls.type === "passage" || cls.score < 0.75) continue;
        out.push({ axis: line.axis, c: line.c, s: s0, e: s1, ...cls });
        r[end] = target;
      }
    }
  }
  return out;
}
