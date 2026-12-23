import {
  labelPoint,
  pointInPolygon,
  polygonArea,
  type DrawnFurniture,
  type Opening,
  type Room,
  type Vec2,
  type Wall,
} from "@ev3d/plan-core";

/**
 * Accuracy of an imported plan against the true plan (fixture `*.expected.json`).
 * The prediction is first aligned to the truth (bounding box scale + translation, then a robust
 * translation refinement), so the report separates geometry errors from the scale estimate.
 */
export interface ExpectedPlan {
  walls: Wall[];
  openings: Opening[];
  rooms: Pick<Room, "name" | "type" | "polygon">[];
}

export interface PredictedPlan {
  walls: Wall[];
  openings: Opening[];
  rooms: Pick<Room, "name" | "type" | "polygon">[];
}

export interface ScoreReport {
  walls: { expected: number; correct: number; missing: number; extra: number; predicted: number };
  /** Share of true wall length (openings excluded) covered by predicted walls, 0–1. */
  wallLengthRecall: number;
  /** Share of predicted wall length lying on a true wall, 0–1. */
  wallLengthPrecision: number;
  openings: { expected: number; found: number; typeCorrect: number; extra: number };
  rooms: { expected: number; found: number; namesCorrect: number };
  /** Predicted size / true size − 1, in percent (0 = perfect scale). */
  scaleErrorPct: number;
}

export interface ScoreOptions {
  /** Max perpendicular distance between matched centrelines (m). */
  distanceTolerance?: number;
  angleToleranceDeg?: number;
  /** Covered share of a true wall needed to count it as correct. */
  coverageForCorrect?: number;
}

const DEG = Math.PI / 180;

function bounds(walls: readonly Wall[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const w of walls) {
    for (const p of [w.a, w.b]) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

function houseWalls(walls: readonly Wall[]) {
  const solid = walls.filter((w) => w.kind !== "railing");
  return solid.length ? solid : walls;
}

type Seg = { a: Vec2; b: Vec2 };
const len = (s: Seg) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);

/** Covered intervals [t0, t1] (metres along `target`) by segments of `by` that run along it. */
function coverage(
  target: Seg,
  by: readonly Seg[],
  tol: number,
  angTol: number,
): [number, number][] {
  const L = len(target);
  if (L < 1e-9) return [];
  const ux = (target.b.x - target.a.x) / L;
  const uy = (target.b.y - target.a.y) / L;
  const out: [number, number][] = [];
  for (const s of by) {
    const l = len(s);
    if (l < 1e-9) continue;
    const vx = (s.b.x - s.a.x) / l;
    const vy = (s.b.y - s.a.y) / l;
    if (Math.abs(ux * vy - uy * vx) > Math.sin(angTol)) continue;
    const proj = (p: Vec2) => ({
      t: (p.x - target.a.x) * ux + (p.y - target.a.y) * uy,
      d: Math.abs(-(p.x - target.a.x) * uy + (p.y - target.a.y) * ux),
    });
    const pa = proj(s.a);
    const pb = proj(s.b);
    if (pa.d > tol || pb.d > tol) continue;
    const t0 = Math.max(0, Math.min(pa.t, pb.t));
    const t1 = Math.min(L, Math.max(pa.t, pb.t));
    if (t1 > t0) out.push([t0, t1]);
  }
  return out;
}

function unionLength(intervals: [number, number][], exclude: [number, number][] = []): number {
  const iv = [...intervals].sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [a, b] of iv) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  let total = 0;
  for (const [a, b] of merged) {
    let l = b - a;
    for (const [e0, e1] of exclude) l -= Math.max(0, Math.min(b, e1) - Math.max(a, e0));
    total += Math.max(0, l);
  }
  return total;
}

function transformWalls(walls: readonly Wall[], f: (p: Vec2) => Vec2): Wall[] {
  return walls.map((w) => ({ ...w, a: f(w.a), b: f(w.b) }));
}

/** Median of a non-empty list. */
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : 0;
};

export function alignPrediction(expected: readonly Wall[], predicted: PredictedPlan) {
  if (!predicted.walls.length || !expected.length)
    return { plan: predicted, scale: 1, map: (p: Vec2) => p };
  // The house itself, not its balconies: a missed railing must not shift every wall.
  const be = bounds(houseWalls(expected));
  const bp = bounds(houseWalls(predicted.walls));
  const diagE = Math.hypot(be.w, be.h);
  const diagP = Math.hypot(bp.w, bp.h) || 1;
  const s = diagE / diagP;
  let dx = be.minX - bp.minX * s;
  let dy = be.minY - bp.minY * s;
  const map = (p: Vec2) => ({ x: p.x * s + dx, y: p.y * s + dy });
  let walls = transformWalls(predicted.walls, map);

  // Translation refinement: median perpendicular offsets of near-parallel axis walls.
  const offX: number[] = [];
  const offY: number[] = [];
  for (const p of walls) {
    const vertical = Math.abs(p.a.x - p.b.x) < Math.abs(p.a.y - p.b.y);
    let best: number | null = null;
    for (const e of expected) {
      const eVertical = Math.abs(e.a.x - e.b.x) < Math.abs(e.a.y - e.b.y);
      if (vertical !== eVertical) continue;
      const d = vertical
        ? (e.a.x + e.b.x) / 2 - (p.a.x + p.b.x) / 2
        : (e.a.y + e.b.y) / 2 - (p.a.y + p.b.y) / 2;
      if (Math.abs(d) < 0.6 && (best === null || Math.abs(d) < Math.abs(best))) best = d;
    }
    if (best !== null) (vertical ? offX : offY).push(best);
  }
  const rx = median(offX);
  const ry = median(offY);
  dx += rx;
  dy += ry;
  walls = transformWalls(predicted.walls, map);
  const tx = (p: Vec2) => map(p);
  return {
    scale: s,
    map: tx,
    plan: {
      walls,
      openings: predicted.openings,
      rooms: predicted.rooms.map((r) => ({ ...r, polygon: r.polygon.map(tx) })),
    },
  };
}

/** "Yatak Odası 2" → "yatakodasi": compare room names without numbers, case or spaces. */
export function roomNameKey(name: string): string {
  return name
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z]/g, "");
}

export function scorePlan(
  expected: ExpectedPlan,
  predictedRaw: PredictedPlan,
  opt: ScoreOptions = {},
): ScoreReport {
  const tol = opt.distanceTolerance ?? 0.2;
  const angTol = (opt.angleToleranceDeg ?? 8) * DEG;
  const need = opt.coverageForCorrect ?? 0.8;
  const { plan: predicted, scale } = alignPrediction(expected.walls, predictedRaw);

  // Walls.
  const openingSpans = new Map<string, [number, number][]>();
  for (const o of expected.openings) {
    const list = openingSpans.get(o.wallId) ?? [];
    list.push([o.offset - o.width / 2, o.offset + o.width / 2]);
    openingSpans.set(o.wallId, list);
  }
  let correct = 0;
  let trueLen = 0;
  let coveredLen = 0;
  for (const e of expected.walls) {
    const spans = openingSpans.get(e.id) ?? [];
    const solid = len(e) - spans.reduce((s, [a, b]) => s + (b - a), 0);
    const cov = unionLength(
      coverage(e, predicted.walls, Math.max(tol, e.thickness), angTol),
      spans,
    );
    trueLen += solid;
    coveredLen += Math.min(cov, solid);
    if (solid <= 0 || cov / solid >= need) correct++;
  }
  let predLen = 0;
  let predOn = 0;
  let extra = 0;
  for (const p of predicted.walls) {
    const l = len(p);
    const on = Math.min(
      l,
      unionLength(coverage(p, expected.walls, Math.max(tol, p.thickness), angTol)),
    );
    predLen += l;
    predOn += on;
    if (l > 0 && on / l < 0.5) extra++;
  }

  // Openings: centre within 0.45 m of a true opening centre.
  const center = (walls: readonly Wall[], o: Opening): Vec2 | null => {
    const w = walls.find((x) => x.id === o.wallId);
    if (!w) return null;
    const L = len(w) || 1;
    return {
      x: w.a.x + ((w.b.x - w.a.x) * o.offset) / L,
      y: w.a.y + ((w.b.y - w.a.y) * o.offset) / L,
    };
  };
  const kind = (t: Opening["type"]) => (t === "window" ? "window" : "door");
  const predCenters = predicted.openings
    .map((o) => {
      const w = predicted.walls.find((x) => x.id === o.wallId);
      if (!w) return null;
      // Openings are stored in the predicted plan's own metres; scale the offset with the walls.
      const c = center(predicted.walls, { ...o, offset: o.offset * scale });
      return c && { c, type: kind(o.type), used: false };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  let found = 0;
  let typeCorrect = 0;
  for (const o of expected.openings) {
    const c = center(expected.walls, o);
    if (!c) continue;
    let best: (typeof predCenters)[number] | null = null;
    let bestD = 0.45;
    for (const p of predCenters) {
      const d = Math.hypot(p.c.x - c.x, p.c.y - c.y);
      if (!p.used && d < bestD) {
        best = p;
        bestD = d;
      }
    }
    if (best) {
      best.used = true;
      found++;
      if (best.type === kind(o.type)) typeCorrect++;
    }
  }

  // Rooms: a predicted room contains the true room's label point and has a similar area.
  let roomsFound = 0;
  let namesCorrect = 0;
  for (const r of expected.rooms) {
    const lp = labelPoint(r.polygon);
    const area = Math.abs(polygonArea(r.polygon));
    const hit = predicted.rooms.find((p) => pointInPolygon(lp, p.polygon));
    if (!hit) continue;
    const ratio = Math.abs(polygonArea(hit.polygon)) / area;
    if (ratio < 0.75 || ratio > 1.33) continue;
    roomsFound++;
    if (roomNameKey(hit.name) === roomNameKey(r.name)) namesCorrect++;
  }

  return {
    walls: {
      expected: expected.walls.length,
      correct,
      missing: expected.walls.length - correct,
      extra,
      predicted: predicted.walls.length,
    },
    wallLengthRecall: trueLen > 0 ? coveredLen / trueLen : 0,
    wallLengthPrecision: predLen > 0 ? predOn / predLen : 0,
    openings: {
      expected: expected.openings.length,
      found,
      typeCorrect,
      extra: predCenters.filter((p) => !p.used).length,
    },
    rooms: { expected: expected.rooms.length, found: roomsFound, namesCorrect },
    scaleErrorPct: (1 / scale - 1) * 100,
  };
}

/** A symbol of the true plan. */
export interface ExpectedItem {
  kind: DrawnFurniture["kind"];
  x: number;
  y: number;
  /** Degrees; 0 faces +y, 90 faces +x. */
  rotation: number;
  w: number;
  d: number;
}

export interface FurnitureScore {
  expected: number;
  /** Right kind, within 25 cm and facing the right way. */
  found: number;
  missing: string[];
  extra: string[];
}

/** Recognised symbols against the drawn ones, in the frame of the true plan. */
export function scoreFurniture(
  expected: ExpectedPlan & { furniture?: readonly ExpectedItem[] },
  predicted: PredictedPlan,
  items: readonly DrawnFurniture[],
): FurnitureScore {
  const { map } = alignPrediction(expected.walls, predicted);
  const free = items.map((i) => ({ ...i, ...map(i) }));
  const label = (i: { kind: string; x: number; y: number }) =>
    `${i.kind} (${i.x.toFixed(2)}, ${i.y.toFixed(2)})`;
  const missing: string[] = [];
  const truth = expected.furniture ?? [];
  for (const t of truth) {
    const a = (t.rotation * Math.PI) / 180;
    // Tables, rugs and plants look the same from both sides.
    const symmetric = /table|rug|plant|shower/.test(t.kind);
    const i = free.findIndex(
      (f) =>
        f.kind === t.kind &&
        Math.hypot(f.x - t.x, f.y - t.y) < 0.25 &&
        (symmetric || f.front.x * Math.sin(a) + f.front.y * Math.cos(a) > 0.9),
    );
    if (i < 0) missing.push(label(t));
    else free.splice(i, 1);
  }
  return {
    expected: truth.length,
    found: truth.length - missing.length,
    missing,
    extra: free.map(label),
  };
}
