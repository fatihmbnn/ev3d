import type { Plan, PlanSource } from "@ev3d/plan-core";
import type { PxSegment } from "../image/graph";
import type { PxOpening } from "../image/openings";
import { roomFromText } from "../image/ocr/parse";
import {
  axisOf,
  buildLines,
  dominantAngle,
  linesToSegments,
  rotatePoint,
  segLength,
  snapAxes,
  snapEnds,
} from "../image/regularize";
import { buildPlan, type PxLabel, type PxWall } from "../image/toPlan";
import type { DPoint, DSegment, Drawing } from "./drawing";

export type VectorScaleSource = "units" | "doors" | "thickness";

export interface VectorReport {
  walls: number;
  openings: number;
  namedRooms: number;
  scale: { source: VectorScaleSource; unitsPerMetre: number };
  /** Rotation applied to make the walls axis aligned (degrees). */
  deskewDeg: number;
}

export interface VectorAnalysis {
  plan: Plan;
  warnings: string[];
  report: VectorReport;
}

export interface AnalyzeOptions {
  fileName: string;
  format: PlanSource["format"];
  name?: string;
  /** Overrides the drawing's own units (user choice in the import screen). */
  unitsPerMetre?: number;
}

/** Door width assumed when the scale comes from door swing arcs. */
const DOOR_WIDTH = 0.9;
/** Exterior wall thickness assumed when nothing else gives the scale. */
const EXTERIOR_THICKNESS = 0.25;

interface Center extends PxSegment {
  /** Drawing-unit thickness. */
  thickness: number;
}

const sub = (a: DPoint, b: DPoint) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: DPoint, b: DPoint) => a.x * b.x + a.y * b.y;
const len = (a: DPoint) => Math.hypot(a.x, a.y);

function extentOf(segs: readonly { a: DPoint; b: DPoint }[]) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of segs) {
    for (const p of [s.a, s.b]) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  }
  return { x0, y0, x1, y1, size: Math.max(x1 - x0, y1 - y0) };
}

/**
 * Wall faces → wall centre lines. Each face is paired with the nearest parallel face that
 * overlaps it (the other side of the same wall); the centre runs over the overlap and the
 * distance is the thickness. Faces split by junctions pair piece by piece.
 */
export function pairWallEdges(edges: readonly DSegment[], minD: number, maxD: number): Center[] {
  const items = edges
    .map((e) => {
      const d = sub(e.b, e.a);
      const L = len(d);
      return { e, L, u: { x: d.x / (L || 1), y: d.y / (L || 1) } };
    })
    .filter((i) => i.L > minD);
  const out: Center[] = [];
  for (const i of items) {
    const n = { x: -i.u.y, y: i.u.x };
    const cands: { d: number; side: number; t0: number; t1: number }[] = [];
    for (const j of items) {
      if (j === i) continue;
      if (Math.abs(i.u.x * j.u.y - i.u.y * j.u.x) > 0.035) continue; // not parallel (~2°)
      const m = { x: (j.e.a.x + j.e.b.x) / 2, y: (j.e.a.y + j.e.b.y) / 2 };
      const across = dot(sub(m, i.e.a), n);
      const d = Math.abs(across);
      if (d < minD || d > maxD) continue;
      const ta = dot(sub(j.e.a, i.e.a), i.u);
      const tb = dot(sub(j.e.b, i.e.a), i.u);
      const t0 = Math.max(0, Math.min(ta, tb));
      const t1 = Math.min(i.L, Math.max(ta, tb));
      if (t1 - t0 < Math.max(d * 0.9, minD)) continue;
      cands.push({ d, side: Math.sign(across), t0, t1 });
    }
    if (!cands.length) continue;
    // Every piece of this face pairs with the closest face across it: closer candidates claim
    // their stretch first, farther ones only fill what is left.
    cands.sort((p, q) => p.d - q.d);
    const covered: [number, number][] = [];
    for (const c of cands) {
      let pieces: [number, number][] = [[c.t0, c.t1]];
      for (const [s0, s1] of covered) {
        pieces = pieces.flatMap(([p0, p1]): [number, number][] => {
          if (s1 <= p0 || s0 >= p1) return [[p0, p1]];
          const rest: [number, number][] = [];
          if (s0 > p0) rest.push([p0, s0]);
          if (s1 < p1) rest.push([s1, p1]);
          return rest;
        });
      }
      covered.push([c.t0, c.t1]);
      const shift = { x: n.x * c.side * (c.d / 2), y: n.y * c.side * (c.d / 2) };
      for (const [p0, p1] of pieces) {
        if (p1 - p0 < Math.max(c.d * 0.9, minD)) continue;
        out.push({
          a: { x: i.e.a.x + i.u.x * p0 + shift.x, y: i.e.a.y + i.u.y * p0 + shift.y },
          b: { x: i.e.a.x + i.u.x * p1 + shift.x, y: i.e.a.y + i.u.y * p1 + shift.y },
          thickness: c.d,
        });
      }
    }
  }
  return out;
}

const segLen = (s: { a: DPoint; b: DPoint }) => len(sub(s.b, s.a));

/** Distance from p to segment s. */
function distToSeg(p: DPoint, s: { a: DPoint; b: DPoint }) {
  const d = sub(s.b, s.a);
  const L2 = dot(d, d) || 1;
  const t = Math.max(0, Math.min(1, dot(sub(p, s.a), d) / L2));
  return len(sub(p, { x: s.a.x + d.x * t, y: s.a.y + d.y * t }));
}

/**
 * Removes centre lines lying entirely inside a longer wall's band. Wall end caps of drawings
 * where walls overlap at junctions pair with the faces of the wall they end in and would leave
 * short stubs across it.
 */
export function dropInsideOthers(centers: Center[]) {
  const keep = centers.map((s) => {
    const L = segLen(s);
    return !centers.some(
      (o) =>
        o !== s &&
        segLen(o) > L &&
        distToSeg(s.a, o) <= o.thickness / 2 + 1e-6 * (1 + o.thickness) &&
        distToSeg(s.b, o) <= o.thickness / 2 + 1e-6 * (1 + o.thickness),
    );
  });
  let w = 0;
  for (let i = 0; i < centers.length; i++) if (keep[i]) centers[w++] = centers[i]!;
  centers.length = w;
}

const median = (v: number[]) => {
  if (!v.length) return NaN;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

/** Arc reduced to what opening detection needs: centre, radius and the middle of the sweep. */
interface ArcPts {
  c: DPoint;
  r: number;
  mid: DPoint;
  sweep: number;
}

/**
 * Vector drawing → normalized PlanJSON. Walls are made axis aligned after undoing the
 * drawing's dominant rotation (diagonal walls are kept as they are, without openings).
 */
export function analyzeDrawing(d: Drawing, opt: AnalyzeOptions): VectorAnalysis {
  const wallSegs = d.segments.filter((s) => s.kind !== "detail");
  if (!wallSegs.length)
    throw new Error("Çizimde duvar bulunamadı. Katman eşleştirmesini kontrol et.");
  const ext = extentOf(wallSegs);
  const known = opt.unitsPerMetre ?? d.unitsPerMetre;

  // 1. Wall centre lines (drawing units).
  const minD = known ? 0.04 * known : ext.size * 0.0015;
  const maxD = known ? 0.6 * known : ext.size * 0.04;
  const centers: Center[] = [
    ...wallSegs
      .filter((s) => s.kind === "wall-stroke")
      .map((s) => ({ a: s.a, b: s.b, thickness: s.width ?? 0 })),
    ...pairWallEdges(
      wallSegs.filter((s) => s.kind === "wall-edge"),
      minD,
      maxD,
    ),
  ].filter((c) => c.thickness > 0);
  dropInsideOthers(centers);
  if (!centers.length) throw new Error("Duvar çizgileri eşleştirilemedi (paralel duvar yüzü yok).");

  // 2. Scale.
  const arcs: ArcPts[] = d.arcs.map((a) => {
    let sweep = a.a1 - a.a0;
    while (sweep <= 0) sweep += 2 * Math.PI;
    const am = a.a0 + sweep / 2;
    return {
      c: a.c,
      r: a.r,
      sweep,
      mid: { x: a.c.x + a.r * Math.cos(am), y: a.c.y + a.r * Math.sin(am) },
    };
  });
  const doorArcs = arcs.filter((a) => a.sweep > 1.1 && a.sweep < 2.1);
  let unitsPerMetre: number;
  let scaleSource: VectorScaleSource;
  if (known) {
    unitsPerMetre = known;
    scaleSource = "units";
  } else if (doorArcs.length) {
    unitsPerMetre = median(doorArcs.map((a) => a.r)) / DOOR_WIDTH;
    scaleSource = "doors";
  } else {
    const t = centers.map((c) => c.thickness).sort((a, b) => a - b);
    unitsPerMetre = t[Math.floor(t.length * 0.9)]! / EXTERIOR_THICKNESS;
    scaleSource = "thickness";
  }
  const k = 1 / unitsPerMetre;

  // 3. One transform for everything: deskew, metres, Y down, origin at the walls' corner.
  const angle = dominantAngle(centers);
  const flip = d.yUp ? -1 : 1;
  const raw = (p: DPoint) => {
    const q = rotatePoint(p, -angle);
    return { x: q.x * k, y: q.y * k * flip };
  };
  const shifted = centers.map((c) => ({ a: raw(c.a), b: raw(c.b) }));
  const e2 = extentOf(shifted);
  const T = (p: DPoint) => {
    const q = raw(p);
    return { x: q.x - e2.x0, y: q.y - e2.y0 };
  };

  const wallsM: PxSegment[] = snapAxes(
    centers.map((c) => ({ a: T(c.a), b: T(c.b), thickness: c.thickness * k })),
  );
  const axisWalls = wallsM.filter((s) => axisOf(s, 1));
  const diagonal = wallsM.filter((s) => !axisOf(s, 1) && segLength(s) > 0.3);
  const details = d.segments
    .filter((s) => s.kind === "detail")
    .map((s) => snapAxes([{ a: T(s.a), b: T(s.b), thickness: 0 }])[0]!);
  const arcsM = arcs.map((a) => ({ c: T(a.c), r: a.r * k, mid: T(a.mid) }));

  // 4. Lines, gaps → openings, then close the gaps.
  const lines = buildLines(axisWalls, 0.05, 0.02);
  const openings: PxOpening[] = [];
  for (const line of lines) {
    const merged: typeof line.runs = [];
    for (const run of line.runs) {
      const prev = merged[merged.length - 1];
      if (!prev) {
        merged.push({ ...run });
        continue;
      }
      const gs = prev.e;
      const ge = run.s;
      const g = ge - gs;
      const t = Math.max(prev.t, run.t);
      const found =
        g >= 0.45 && g <= 3
          ? classifyGap(line.axis, line.c, gs, ge, t, arcsM, details, axisWalls)
          : null;
      if (found) {
        openings.push(found);
        prev.e = run.e;
        prev.t = (prev.t + run.t) / 2;
      } else merged.push({ ...run });
    }
    line.runs = merged;
  }
  const segs = snapEnds([...linesToSegments(lines), ...diagonal], 0.15, 0.2);

  // 5. Room names.
  const labels: PxLabel[] = [];
  for (const t of d.texts) {
    const room = roomFromText(t.text);
    if (!room) continue;
    const p = T({ x: t.x, y: t.y });
    labels.push({ ...room, x: p.x, y: p.y });
  }

  const thick = segs.filter((s) => segLength(s) >= 1).map((s) => s.thickness);
  thick.sort((a, b) => a - b);
  const exterior = thick.length ? thick[Math.floor(thick.length * 0.9)]! : EXTERIOR_THICKNESS;
  const walls: PxWall[] = segs.map((s) => ({ ...s, confidence: 0.9 }));
  const { plan, warnings } = buildPlan({
    walls,
    openings,
    pixelsPerMeter: 1,
    wallThickness: exterior,
    labels,
    fileName: opt.fileName,
    name: opt.name,
    format: opt.format,
    mergeDistance: 0.05,
  });
  const floor = plan.floors[0]!;
  if (scaleSource !== "units")
    warnings.unshift(
      scaleSource === "doors"
        ? "Ölçek kapı yaylarından tahmin edildi; bilinen bir ölçüyle kontrol et (Kalibre et, K)."
        : "Ölçek duvar kalınlığından tahmin edildi; bilinen bir ölçüyle kalibre et (K).",
    );
  return {
    plan,
    warnings,
    report: {
      walls: floor.walls.length,
      openings: floor.openings.length,
      namedRooms: floor.rooms.filter((r) => !/^Oda \d+$/.test(r.name)).length,
      scale: { source: scaleSource, unitsPerMetre },
      deskewDeg: (angle * 180) / Math.PI,
    },
  };
}

/** A gap between two collinear wall runs: door (swing arc), window (glazing lines) or passage. */
function classifyGap(
  axis: "h" | "v",
  c: number,
  gs: number,
  ge: number,
  t: number,
  arcs: readonly { c: DPoint; r: number; mid: DPoint }[],
  details: readonly PxSegment[],
  walls: readonly PxSegment[],
): PxOpening | null {
  const g = ge - gs;
  const along = (p: DPoint) => (axis === "h" ? p.x : p.y);
  const across = (p: DPoint) => (axis === "h" ? p.y : p.x);
  const base = { axis, c, s: gs, e: ge, hingeAtStart: true, frontSide: true } as const;

  // Door: an arc centred near one end of the gap with a radius about the gap width.
  const near = Math.max(t, 0.15) + 0.05;
  let best: { score: number; start: boolean; front: boolean } | null = null;
  for (const a of arcs) {
    if (Math.abs(a.r - g) > 0.35 * g) continue;
    const off = Math.abs(across(a.c) - c);
    if (off > near) continue;
    const dS = Math.abs(along(a.c) - gs);
    const dE = Math.abs(along(a.c) - ge);
    if (Math.min(dS, dE) > near) continue;
    const score = 1 - Math.min(dS, dE) / near / 2 - Math.abs(a.r - g) / g;
    // Front = +normal of the line direction: +y for horizontal lines, −x for vertical ones.
    const side = across(a.mid) - c;
    const front = axis === "h" ? side > 0 : side < 0;
    if (!best || score > best.score) best = { score, start: dS <= dE, front };
  }
  if (best) {
    return {
      ...base,
      type: "door",
      hingeAtStart: best.start,
      frontSide: best.front,
      score: Math.max(0.6, Math.min(1, best.score)),
    };
  }

  // Window: two or more glazing lines along the gap inside the wall band.
  const rows = new Set<number>();
  for (const s of details) {
    if (axisOf(s, 1) !== axis) continue;
    const off = across(s.a) - c;
    if (Math.abs(off) > t / 2 + 0.03) continue;
    const s0 = Math.max(gs, Math.min(along(s.a), along(s.b)));
    const s1 = Math.min(ge, Math.max(along(s.a), along(s.b)));
    if (s1 - s0 < 0.6 * g) continue;
    rows.add(Math.round(off * 100));
  }
  if (rows.size >= 2) return { ...base, type: "window", score: 0.9 };

  // Plain gap of door-like width: passage with low confidence. Not when an end of the gap
  // sits on a crossing wall: then the two runs are separate walls that end at junctions on
  // either side of an open space (e.g. a hall), and joining them would invent a wall.
  const onCrossWall = (v: number) =>
    walls.some((w) => {
      const ax = axisOf(w, 1);
      if (!ax || ax === axis) return false;
      // A crossing wall is constant along this line's axis and spans it across.
      const pos = along(w.a);
      const s0 = Math.min(across(w.a), across(w.b));
      const s1 = Math.max(across(w.a), across(w.b));
      return Math.abs(pos - v) <= w.thickness / 2 + 0.06 && c >= s0 - 0.06 && c <= s1 + 0.06;
    });
  if (g >= 0.6 && g <= 2.2 && !onCrossWall(gs) && !onCrossWall(ge))
    return { ...base, type: "passage", score: 0.5 };
  return null;
}
