import type { PxSegment } from "./graph";

type P = { x: number; y: number };
const DEG = Math.PI / 180;

export const segLength = (s: PxSegment) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);

/**
 * Dominant drawing angle in (−45°, 45°]: length-weighted mean of segment angles modulo 90°
 * (computed on 4θ so 0° and 90° vote together). Used to undo a slightly rotated scan.
 */
export function dominantAngle(segs: readonly PxSegment[]): number {
  let c = 0;
  let s = 0;
  for (const g of segs) {
    const L = segLength(g);
    const a = Math.atan2(g.b.y - g.a.y, g.b.x - g.a.x);
    c += L * Math.cos(4 * a);
    s += L * Math.sin(4 * a);
  }
  return Math.atan2(s, c) / 4;
}

export const rotatePoint = (p: P, angle: number): P => ({
  x: p.x * Math.cos(angle) - p.y * Math.sin(angle),
  y: p.x * Math.sin(angle) + p.y * Math.cos(angle),
});

export function rotateSegments(segs: readonly PxSegment[], angle: number): PxSegment[] {
  return segs.map((s) => ({ ...s, a: rotatePoint(s.a, angle), b: rotatePoint(s.b, angle) }));
}

type Axis = "h" | "v" | null;
export function axisOf(s: PxSegment, tolDeg = 10): Axis {
  const a = Math.abs(Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x));
  if (a < tolDeg * DEG || a > Math.PI - tolDeg * DEG) return "h";
  if (Math.abs(a - Math.PI / 2) < tolDeg * DEG) return "v";
  return null;
}

/** The centre line of a short thick wall wanders inside the wall: its slant says nothing. */
function wobblyAxis(s: PxSegment): Axis {
  const dx = Math.abs(s.b.x - s.a.x);
  const dy = Math.abs(s.b.y - s.a.y);
  const [along, across] = dx > dy ? [dx, dy] : [dy, dx];
  if (across > 0.35 * s.thickness || along < s.thickness) return null;
  return axisOf(s, 20);
}

/** Makes near-axis segments exactly horizontal/vertical, ordered so a < b along the axis. */
export function snapAxes(segs: readonly PxSegment[]): PxSegment[] {
  return segs.map((s) => {
    const ax = axisOf(s) ?? wobblyAxis(s);
    if (ax === "h") {
      const y = (s.a.y + s.b.y) / 2;
      const [x0, x1] = [s.a.x, s.b.x].sort((p, q) => p - q);
      return { ...s, a: { x: x0!, y }, b: { x: x1!, y } };
    }
    if (ax === "v") {
      const x = (s.a.x + s.b.x) / 2;
      const [y0, y1] = [s.a.y, s.b.y].sort((p, q) => p - q);
      return { ...s, a: { x, y: y0! }, b: { x, y: y1! } };
    }
    return s;
  });
}

interface Line {
  axis: "h" | "v";
  /** Perpendicular coordinate (y for horizontal lines). */
  c: number;
  /** Merged runs along the line [start, end, thickness]. */
  runs: { s: number; e: number; t: number }[];
}

/**
 * Largest offset at which two parallel runs are one wall line: half the thinner wall. A column
 * (a stub about as long as it is thick) sits off the wall's axis: the wall may run anywhere
 * through its body.
 */
function sameLineReach(
  p: { s: number; e: number; t: number },
  q: { s: number; e: number; t: number },
): number {
  const thick = p.t > q.t ? p : q;
  const thin = p.t > q.t ? q : p;
  const column = thick.e - thick.s < 2 * thick.t && thick.t > 1.5 * thin.t;
  return (column ? thick.t : thin.t) / 2;
}

/**
 * Groups axis segments into wall lines (same perpendicular coordinate within half a wall
 * thickness), sets each line's coordinate to the length-weighted mean and merges overlapping
 * runs and runs separated by less than `joinGap` px (skeleton breaks at junctions).
 */
export function buildLines(
  segs: readonly PxSegment[],
  joinGap: number,
  /** Smallest distance between two separate parallel lines (px; metres need a smaller one). */
  minSeparation = 2,
): Line[] {
  const lines: Line[] = [];
  for (const axis of ["h", "v"] as const) {
    const items = segs
      .filter((s) => axisOf(s, 1) === axis)
      .map((s) => ({
        c: axis === "h" ? s.a.y : s.a.x,
        s: axis === "h" ? s.a.x : s.a.y,
        e: axis === "h" ? s.b.x : s.b.y,
        t: s.thickness,
      }))
      .sort((p, q) => p.c - q.c);
    let group: typeof items = [];
    const flush = () => {
      if (!group.length) return;
      let wsum = 0;
      let csum = 0;
      for (const g of group) {
        const L = g.e - g.s;
        wsum += L;
        csum += L * g.c;
      }
      const runs = group.map((g) => ({ s: g.s, e: g.e, t: g.t })).sort((p, q) => p.s - q.s);
      const merged: Line["runs"] = [];
      for (const r of runs) {
        const last = merged[merged.length - 1];
        if (last && r.s <= last.e + Math.max(joinGap, Math.min(last.t, r.t))) {
          const l1 = last.e - last.s;
          const l2 = r.e - r.s;
          last.t = (last.t * l1 + r.t * l2) / Math.max(1e-6, l1 + l2);
          last.e = Math.max(last.e, r.e);
        } else merged.push({ ...r });
      }
      lines.push({ axis, c: csum / Math.max(1e-6, wsum), runs: merged });
      group = [];
    };
    for (const it of items) {
      const last = group[group.length - 1];
      if (last && it.c - last.c > Math.max(minSeparation, sameLineReach(last, it))) flush();
      group.push(it);
    }
    flush();
  }
  return lines;
}

export function linesToSegments(lines: readonly Line[]): PxSegment[] {
  const out: PxSegment[] = [];
  for (const l of lines) {
    for (const r of l.runs) {
      out.push(
        l.axis === "h"
          ? { a: { x: r.s, y: l.c }, b: { x: r.e, y: l.c }, thickness: r.t }
          : { a: { x: l.c, y: r.s }, b: { x: l.c, y: r.e }, thickness: r.t },
      );
    }
  }
  return out;
}

/**
 * Extends or trims axis segment ends onto a perpendicular segment that they nearly touch (L and
 * T junctions), so the wall graph closes and rooms can be found.
 */
export function snapEnds(segs: PxSegment[], tolerance: number, minLength = 1): PxSegment[] {
  const out = segs.map((s) => ({ ...s, a: { ...s.a }, b: { ...s.b } }));
  for (const s of out) {
    const ax = axisOf(s, 1);
    if (!ax) continue;
    for (const end of ["a", "b"] as const) {
      const p = s[end];
      let best: { v: number; d: number } | null = null;
      for (const o of out) {
        if (o === s) continue;
        const oax = axisOf(o, 1);
        if (!oax || oax === ax) continue;
        const tol = tolerance + Math.max(s.thickness, o.thickness) / 2;
        if (ax === "h") {
          // o is vertical at x = o.a.x, spanning y.
          const inSpan = p.y >= o.a.y - tol && p.y <= o.b.y + tol;
          const d = Math.abs(p.x - o.a.x);
          if (inSpan && d <= tol && (!best || d < best.d)) best = { v: o.a.x, d };
        } else {
          const inSpan = p.x >= o.a.x - tol && p.x <= o.b.x + tol;
          const d = Math.abs(p.y - o.a.y);
          if (inSpan && d <= tol && (!best || d < best.d)) best = { v: o.a.y, d };
        }
      }
      if (best) {
        if (ax === "h") p.x = best.v;
        else p.y = best.v;
      }
    }
  }
  // Perpendicular partners that end just short of this segment get extended to it as well
  // (handled by the loop above from their side); finally drop degenerate pieces.
  return out.filter((s) => segLength(s) > minLength);
}

/**
 * Thinning stops short of a stroke's real end (by about half its width, more where the end
 * forks). Pushes each axis segment end outwards while the wall mask continues, up to `maxExt`.
 */
export function extendToMask(
  segs: readonly PxSegment[],
  mask: { width: number; height: number; data: Uint8Array },
  maxExtFactor = 1,
): PxSegment[] {
  const on = (x: number, y: number) => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    return (
      xi >= 0 &&
      yi >= 0 &&
      xi < mask.width &&
      yi < mask.height &&
      mask.data[yi * mask.width + xi] === 1
    );
  };
  return segs.map((s) => {
    const ax = axisOf(s, 1);
    if (!ax) return s;
    const max = Math.ceil(s.thickness * maxExtFactor);
    const a = { ...s.a };
    const b = { ...s.b };
    const dx = ax === "h" ? 1 : 0;
    const dy = ax === "v" ? 1 : 0;
    for (let k = 0; k < max && on(a.x - dx, a.y - dy); k++) {
      a.x -= dx;
      a.y -= dy;
    }
    for (let k = 0; k < max && on(b.x + dx, b.y + dy); k++) {
      b.x += dx;
      b.y += dy;
    }
    return { ...s, a, b };
  });
}

const distToSeg = (p: { x: number; y: number }, s: PxSegment) => {
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  const L2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / L2));
  return Math.hypot(p.x - (s.a.x + t * dx), p.y - (s.a.y + t * dy));
};

/**
 * Closes corners that `snapEnds` leaves open: a free wall end (touching nothing) whose nearest
 * perpendicular wall *end* is within `maxDist` becomes an L corner — both walls are extended to
 * meet (a stepped façade, a column between two offset walls). A free end that a crossing wall
 * faces within `maxAhead` runs on to it first (a balcony railing drawn as a single line).
 */
export function bridgeFreeEnds(
  segs: PxSegment[],
  touchTol: number,
  maxDist: number,
  /** How far a free end may run straight on to a crossing wall (railings, cut lines). */
  maxAhead = maxDist,
): PxSegment[] {
  const out = segs.map((s) => ({ ...s, a: { ...s.a }, b: { ...s.b } }));
  for (const s of out) {
    const ax = axisOf(s, 1);
    if (!ax) continue;
    for (const end of ["a", "b"] as const) {
      const p = s[end];
      // Touching = a junction: a crossing wall, or a parallel one continuing on the same line.
      const joins = (o: PxSegment) => {
        if (o === s || distToSeg(p, o) > touchTol) return false;
        if (axisOf(o, 1) !== ax) return true;
        return (ax === "h" ? Math.abs(o.a.y - p.y) : Math.abs(o.a.x - p.x)) <= 1;
      };
      if (out.some(joins)) continue;
      const other0 = s[end === "a" ? "b" : "a"];
      // 1) Straight ahead: a perpendicular wall whose body crosses this wall's line within
      //    `maxDist` beyond the end (the wall was cut short at a column or a hatch).
      const dir = ax === "h" ? Math.sign(p.x - other0.x) : Math.sign(p.y - other0.y);
      let ahead: { v: number; d: number } | null = null;
      for (const o of out) {
        if (o === s || axisOf(o, 1) === ax || !axisOf(o, 1)) continue;
        const oc = ax === "h" ? o.a.x : o.a.y;
        const lo = ax === "h" ? Math.min(o.a.y, o.b.y) : Math.min(o.a.x, o.b.x);
        const hi = ax === "h" ? Math.max(o.a.y, o.b.y) : Math.max(o.a.x, o.b.x);
        const pc = ax === "h" ? p.y : p.x;
        if (pc < lo - touchTol || pc > hi + touchTol) continue;
        const d = (oc - (ax === "h" ? p.x : p.y)) * dir;
        if (d > 0 && d <= maxAhead && (!ahead || d < ahead.d)) ahead = { v: oc, d };
      }
      if (ahead) {
        if (ax === "h") p.x = ahead.v;
        else p.y = ahead.v;
        continue;
      }
      // 2) A parallel wall drawn with a small offset (a thickness step in one wall line): move
      //    this wall onto the other's line when they meet end to end.
      let par: { o: PxSegment; d: number } | null = null;
      for (const o of out) {
        if (o === s || axisOf(o, 1) !== ax) continue;
        const off = ax === "h" ? Math.abs(o.a.y - p.y) : Math.abs(o.a.x - p.x);
        if (off < 0.5 || off > touchTol * 1.5) continue;
        const d = Math.min(
          distToSeg(p, { ...o, a: o.a, b: o.b }),
          Math.hypot(o.a.x - p.x, o.a.y - p.y),
          Math.hypot(o.b.x - p.x, o.b.y - p.y),
        );
        if (d <= touchTol * 2 && (!par || d < par.d)) par = { o, d };
      }
      if (par && segLength(s) <= segLength(par.o)) {
        const c = ax === "h" ? par.o.a.y : par.o.a.x;
        if (ax === "h") s.a.y = s.b.y = c;
        else s.a.x = s.b.x = c;
        // Run on to the near end of the other wall when a small gap is left between them.
        const near = [par.o.a, par.o.b].sort(
          (m, n) => Math.hypot(m.x - p.x, m.y - p.y) - Math.hypot(n.x - p.x, n.y - p.y),
        )[0]!;
        const gap = (ax === "h" ? near.x - p.x : near.y - p.y) * dir;
        if (gap > 0 && gap <= touchTol * 2) {
          if (ax === "h") p.x = near.x;
          else p.y = near.y;
        }
        continue;
      }
      let best: { o: PxSegment; oe: "a" | "b"; d: number } | null = null;
      for (const o of out) {
        if (o === s) continue;
        const oax = axisOf(o, 1);
        // Stubs (column skeletons) are no corner partner.
        if (!oax || oax === ax || segLength(o) < touchTol * 1.5) continue;
        for (const oe of ["a", "b"] as const) {
          const d = Math.hypot(o[oe].x - p.x, o[oe].y - p.y);
          if (d <= maxDist && (!best || d < best.d)) best = { o, oe, d };
        }
      }
      if (!best) continue;
      const q = best.o[best.oe];
      // Corner at (vertical's x, horizontal's y).
      const corner = ax === "h" ? { x: q.x, y: p.y } : { x: p.x, y: q.y };
      // Only extend outwards or by a little: never fold a wall back over itself.
      const other = s[end === "a" ? "b" : "a"];
      const oOther = best.o[best.oe === "a" ? "b" : "a"];
      const sLen = Math.hypot(corner.x - other.x, corner.y - other.y);
      const oLen = Math.hypot(corner.x - oOther.x, corner.y - oOther.y);
      if (sLen < segLength(s) - touchTol || oLen < segLength(best.o) - touchTol) continue;
      s[end] = { ...corner };
      best.o[best.oe] = { ...corner };
    }
  }
  return out;
}

/**
 * Hairline walls running alongside a real wall (a face line, a hatch border or a window sill
 * drawn next to it) are dropped: between the two they would enclose a sliver room.
 */
export function dropShadowLines(segs: readonly PxSegment[], T: number): PxSegment[] {
  return segs.filter((s) => {
    if (s.thickness >= T * 0.5) return true;
    const ax = axisOf(s, 1);
    if (!ax) return true;
    const lo = ax === "h" ? Math.min(s.a.x, s.b.x) : Math.min(s.a.y, s.b.y);
    const hi = ax === "h" ? Math.max(s.a.x, s.b.x) : Math.max(s.a.y, s.b.y);
    const c = ax === "h" ? (s.a.y + s.b.y) / 2 : (s.a.x + s.b.x) / 2;
    let covered = 0;
    for (const o of segs) {
      if (o === s || o.thickness < T * 0.5 || axisOf(o, 1) !== ax) continue;
      const oc = ax === "h" ? (o.a.y + o.b.y) / 2 : (o.a.x + o.b.x) / 2;
      if (Math.abs(oc - c) > o.thickness / 2 + T * 0.9) continue;
      const olo = ax === "h" ? Math.min(o.a.x, o.b.x) : Math.min(o.a.y, o.b.y);
      const ohi = ax === "h" ? Math.max(o.a.x, o.b.x) : Math.max(o.a.y, o.b.y);
      covered += Math.max(0, Math.min(hi, ohi) - Math.max(lo, olo));
    }
    return covered < (hi - lo) * 0.7;
  });
}
