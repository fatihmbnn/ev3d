import { findRooms, polygonCentroid, pointInPolygon } from "./geometry";
import type { Floor, Opening, Plan, Room, Vec2, Wall } from "./schema";
import {
  add,
  cross,
  distance,
  dot,
  lerp,
  normalize,
  pointKey,
  pointSegmentDistance,
  scale,
  sub,
} from "./vec";

export interface NormalizeOptions {
  /** End points closer than this are welded into one corner (m). */
  mergeDistance: number;
  /** Walls within this many degrees of horizontal/vertical are snapped onto the axis. */
  axisSnapDegrees: number;
  /** Walls shorter than this are dropped (m). */
  minWallLength: number;
  /** Openings farther than this from every wall are dropped (m). */
  maxOpeningDistance: number;
  /** Faces smaller than this are not rooms (m²). */
  minRoomArea: number;
}

export const defaultNormalizeOptions: NormalizeOptions = {
  mergeDistance: 0.05,
  axisSnapDegrees: 3,
  minWallLength: 0.05,
  maxOpeningDistance: 0.5,
  minRoomArea: 0.5,
};

type Orientation = "h" | "v" | "free";

function orientation(w: Wall): Orientation {
  if (Math.abs(w.a.y - w.b.y) < 1e-9) return "h";
  if (Math.abs(w.a.x - w.b.x) < 1e-9) return "v";
  return "free";
}

function snapToAxis(w: Wall, degrees: number): Wall {
  const d = normalize(sub(w.b, w.a));
  const tol = Math.sin((degrees * Math.PI) / 180);
  if (Math.abs(d.y) <= tol) {
    const y = (w.a.y + w.b.y) / 2;
    return { ...w, a: { x: w.a.x, y }, b: { x: w.b.x, y } };
  }
  if (Math.abs(d.x) <= tol) {
    const x = (w.a.x + w.b.x) / 2;
    return { ...w, a: { x, y: w.a.y }, b: { x, y: w.b.y } };
  }
  return w;
}

/** Welds end points within `dist`, keeping horizontal/vertical walls on their axis. */
function weldEndpoints(walls: Wall[], dist: number): Wall[] {
  const refs = walls.flatMap((w, i) => [
    { i, end: "a" as const, p: w.a, o: orientation(w) },
    { i, end: "b" as const, p: w.b, o: orientation(w) },
  ]);
  const parent = refs.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  for (let i = 0; i < refs.length; i++) {
    for (let j = i + 1; j < refs.length; j++) {
      if (distance(refs[i]!.p, refs[j]!.p) <= dist) parent[find(i)] = find(j);
    }
  }
  const clusters = new Map<number, typeof refs>();
  refs.forEach((r, i) => {
    const root = find(i);
    clusters.set(root, [...(clusters.get(root) ?? []), r]);
  });
  const out = walls.map((w) => ({ ...w }));
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  for (const members of clusters.values()) {
    if (members.length < 2) continue;
    // Vertical walls own the x coordinate, horizontal walls own y, so both stay axis-aligned.
    const vx = members.filter((m) => m.o === "v").map((m) => m.p.x);
    const hy = members.filter((m) => m.o === "h").map((m) => m.p.y);
    const x = vx.length ? mean(vx) : mean(members.map((m) => m.p.x));
    const y = hy.length ? mean(hy) : mean(members.map((m) => m.p.y));
    for (const m of members) out[m.i]![m.end] = { x, y };
  }
  return out;
}

/**
 * Moves end points that stop just short of (or past) another wall's body onto it. A wall end
 * and a crossing wall whose bodies overlap (end within either half thickness) is a junction too.
 */
function snapEndpointsToBodies(walls: Wall[], dist: number): Wall[] {
  return walls.map((w, i) => {
    const next = { ...w };
    const dw = { x: w.b.x - w.a.x, y: w.b.y - w.a.y };
    const lw = Math.hypot(dw.x, dw.y) || 1;
    for (const end of ["a", "b"] as const) {
      const p = next[end];
      for (let j = 0; j < walls.length; j++) {
        if (j === i) continue;
        const o = walls[j]!;
        const len = distance(o.a, o.b);
        const { dist: d, t } = pointSegmentDistance(p, o.a, o.b);
        const cos = Math.abs(dw.x * (o.b.x - o.a.x) + dw.y * (o.b.y - o.a.y)) / (lw * (len || 1));
        // Bodies overlap: the end lies within either wall's half thickness of the other.
        const reach = cos < 0.5 ? Math.max(dist, o.thickness / 2, w.thickness / 2) : dist;
        const interior = t * len > dist && (1 - t) * len > dist;
        if (d > 1e-9 && d <= reach && interior) {
          next[end] = lerp(o.a, o.b, t);
          break;
        }
      }
    }
    return next;
  });
}

const KIND_ORDER: Wall["kind"][] = ["railing", "interior", "exterior"];
/** A railing drawn over a wall is part of the wall, an interior wall over an outer one too. */
const strongerKind = (a: Wall["kind"], b: Wall["kind"]) =>
  KIND_ORDER[Math.max(KIND_ORDER.indexOf(a), KIND_ORDER.indexOf(b))]!;

/** Merges collinear walls that overlap into a single wall. */
function mergeCollinear(walls: Wall[]): Wall[] {
  const out = [...walls];
  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const wi = out[i]!;
        const wj = out[j]!;
        const di = normalize(sub(wi.b, wi.a));
        const dj = normalize(sub(wj.b, wj.a));
        if (Math.abs(cross(di, dj)) > 1e-3) continue;
        const off = (p: Vec2) => Math.abs(cross(di, sub(p, wi.a)));
        if (off(wj.a) > 0.01 || off(wj.b) > 0.01) continue;
        const s = (p: Vec2) => dot(sub(p, wi.a), di);
        const i0 = 0;
        const i1 = s(wi.b);
        const j0 = Math.min(s(wj.a), s(wj.b));
        const j1 = Math.max(s(wj.a), s(wj.b));
        if (Math.min(i1, j1) - Math.max(i0, j0) <= 1e-3) continue; // only touching
        const lo = Math.min(i0, j0);
        const hi = Math.max(i1, j1);
        out[i] = {
          ...wi,
          a: add(wi.a, scale(di, lo)),
          b: add(wi.a, scale(di, hi)),
          thickness: Math.max(wi.thickness, wj.thickness),
          height: Math.max(wi.height, wj.height),
          kind: strongerKind(wi.kind, wj.kind),
          confidence:
            wi.confidence === undefined && wj.confidence === undefined
              ? undefined
              : Math.max(wi.confidence ?? 0, wj.confidence ?? 0),
        };
        out.splice(j, 1);
        changed = true;
        break outer;
      }
    }
  }
  return out;
}

/** Splits walls wherever another wall touches or crosses their interior (T and + joins). */
function splitAtIntersections(walls: Wall[]): Wall[] {
  const cuts: Vec2[][] = walls.map(() => []);
  for (let i = 0; i < walls.length; i++) {
    for (let j = i + 1; j < walls.length; j++) {
      const wi = walls[i]!;
      const wj = walls[j]!;
      const d = sub(wi.b, wi.a);
      const e = sub(wj.b, wj.a);
      const denom = cross(d, e);
      if (Math.abs(denom) < 1e-12) continue;
      const t = cross(sub(wj.a, wi.a), e) / denom;
      const u = cross(sub(wj.a, wi.a), d) / denom;
      const li = Math.hypot(d.x, d.y);
      const lj = Math.hypot(e.x, e.y);
      const tol = 1e-6;
      if (t * li < -tol || (t - 1) * li > tol || u * lj < -tol || (u - 1) * lj > tol) continue;
      // Use the end point of the touching wall when it is the junction, so keys match exactly.
      let p: Vec2 = add(wi.a, scale(d, t));
      if (u * lj <= 1e-4) p = wj.a;
      else if ((1 - u) * lj <= 1e-4) p = wj.b;
      else if (t * li <= 1e-4) p = wi.a;
      else if ((1 - t) * li <= 1e-4) p = wi.b;
      if (t * li > 1e-4 && (1 - t) * li > 1e-4) cuts[i]!.push(p);
      if (u * lj > 1e-4 && (1 - u) * lj > 1e-4) cuts[j]!.push(p);
    }
  }
  return walls.flatMap((w, i) => {
    const pts = cuts[i]!;
    if (!pts.length) return [w];
    const dir = sub(w.b, w.a);
    const unique = new Map(pts.map((p) => [pointKey(p), p]));
    const sorted = [...unique.values()].sort(
      (p, q) => dot(sub(p, w.a), dir) - dot(sub(q, w.a), dir),
    );
    const chain = [w.a, ...sorted, w.b];
    return chain.slice(0, -1).map((a, k) => ({
      ...w,
      id: k === 0 ? w.id : `${w.id}_${k + 1}`,
      a,
      b: chain[k + 1]!,
    }));
  });
}

/**
 * Cleans raw importer walls: axis snapping, corner welding, overlap merging, and splitting at
 * T and + junctions so that every junction is a shared end point.
 */
export function normalizeWalls(
  walls: readonly Wall[],
  options: Partial<NormalizeOptions> = {},
): Wall[] {
  const opt = { ...defaultNormalizeOptions, ...options };
  let out = walls.map((w) => snapToAxis(w, opt.axisSnapDegrees));
  out = weldEndpoints(out, opt.mergeDistance);
  // Repeated: a wall that is itself moved leaves the ends snapped onto it slightly off its body.
  for (let k = 0; k < 3; k++) out = snapEndpointsToBodies(out, opt.mergeDistance);
  out = out.filter((w) => distance(w.a, w.b) >= opt.minWallLength);
  out = mergeCollinear(out);
  out = splitAtIntersections(out);
  return out.filter((w) => distance(w.a, w.b) >= 1e-6);
}

/** Re-attaches openings (by their world position) to the normalized walls. */
export function attachOpenings(
  openings: readonly Opening[],
  originalWalls: readonly Wall[],
  walls: readonly Wall[],
  maxDistance = defaultNormalizeOptions.maxOpeningDistance,
): { openings: Opening[]; dropped: Opening[] } {
  const byId = new Map(originalWalls.map((w) => [w.id, w]));
  const kept: Opening[] = [];
  const dropped: Opening[] = [];
  for (const o of openings) {
    const src = byId.get(o.wallId);
    if (!src) {
      dropped.push(o);
      continue;
    }
    const srcDir = normalize(sub(src.b, src.a));
    const center = add(src.a, scale(srcDir, o.offset));
    let best: { wall: Wall; dist: number; t: number } | undefined;
    for (const w of walls) {
      const parallel = Math.abs(cross(srcDir, normalize(sub(w.b, w.a)))) < 0.1;
      if (!parallel) continue;
      const { dist, t } = pointSegmentDistance(center, w.a, w.b);
      if (!best || dist < best.dist - 1e-9) best = { wall: w, dist, t };
    }
    if (!best || best.dist > maxDistance) {
      dropped.push(o);
      continue;
    }
    const len = distance(best.wall.a, best.wall.b);
    const width = Math.min(o.width, len);
    const offset = Math.min(Math.max(best.t * len, width / 2), len - width / 2);
    kept.push({ ...o, wallId: best.wall.id, offset, width });
  }
  return { openings: kept, dropped };
}

/** Detects closed rooms and carries names/types/materials over from existing rooms. */
export function detectRooms(
  walls: readonly Wall[],
  existing: readonly Room[],
  minArea = defaultNormalizeOptions.minRoomArea,
): Room[] {
  const faces = findRooms(walls, minArea);
  const unused = [...existing];
  const usedIds = new Set(existing.map((r) => r.id));
  const usedNames = new Set(existing.map((r) => r.name));
  let counter = 0;
  const nextAuto = () => {
    do counter++;
    while (usedIds.has(`room_auto_${counter}`) || usedNames.has(`Oda ${counter}`));
    usedIds.add(`room_auto_${counter}`);
    usedNames.add(`Oda ${counter}`);
    return counter;
  };
  const matched = faces.map((face) => {
    const idx = unused.findIndex(
      (r) => r.polygon.length >= 3 && pointInPolygon(labelPoint(r.polygon), face.polygon),
    );
    if (idx >= 0) {
      const [room] = unused.splice(idx, 1);
      return { ...room!, polygon: face.polygon };
    }
    return null;
  });
  // New faces get ids and names that no kept or existing room uses ("Oda 1", "Oda 2", …).
  return faces.map((face, i) => {
    const kept = matched[i];
    if (kept) return kept;
    const n = nextAuto();
    return {
      id: `room_auto_${n}`,
      name: `Oda ${n}`,
      type: "other",
      polygon: face.polygon,
      floorMaterial: "parquet_herringbone",
      wallMaterial: "paint_white",
    } satisfies Room;
  });
}

/** A point inside the polygon: the centroid when inside, otherwise a probe near it. */
export function labelPoint(poly: readonly Vec2[]): Vec2 {
  const c = polygonCentroid(poly);
  if (pointInPolygon(c, poly)) return c;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const c2 = poly[(i + 2) % poly.length]!;
    const probe = scale(add(add(a, b), c2), 1 / 3);
    if (pointInPolygon(probe, poly)) return probe;
  }
  return c;
}

export interface NormalizeResult {
  plan: Plan;
  warnings: string[];
}

/** Normalizes one floor: walls, openings and rooms. Warnings are appended in Turkish. */
export function normalizeFloor(
  floor: Floor,
  options: Partial<NormalizeOptions> = {},
  warnings: string[] = [],
): Floor {
  const opt = { ...defaultNormalizeOptions, ...options };
  const walls = normalizeWalls(floor.walls, opt);
  const { openings, dropped } = attachOpenings(
    floor.openings,
    floor.walls,
    walls,
    opt.maxOpeningDistance,
  );
  if (dropped.length) {
    warnings.push(`${floor.name}: ${dropped.length} kapı/pencere hiçbir duvara bağlanamadı.`);
  }
  const rooms = detectRooms(walls, floor.rooms, opt.minRoomArea);
  const lost = floor.rooms.filter((r) => !rooms.some((n) => n.id === r.id));
  if (lost.length) {
    warnings.push(
      `${floor.name}: ${lost.length} oda kapanmıyor (${lost.map((r) => r.name).join(", ")}).`,
    );
  }
  const degree = new Map<string, number>();
  for (const w of walls) {
    for (const p of [w.a, w.b]) degree.set(pointKey(p), (degree.get(pointKey(p)) ?? 0) + 1);
  }
  const open = [...degree.values()].filter((d) => d === 1).length;
  if (open) warnings.push(`${floor.name}: ${open} duvar ucu açıkta.`);
  return { ...floor, walls, openings, rooms };
}

/** Runs the full clean-up on every floor of a parsed plan. */
export function normalizePlan(
  plan: Plan,
  options: Partial<NormalizeOptions> = {},
): NormalizeResult {
  const opt = { ...defaultNormalizeOptions, ...options };
  const warnings: string[] = [];
  // A 3D model plan (GLB/IFC geometry) has no walls: its footprint room is kept as it is.
  const floors = plan.source.model
    ? plan.floors
    : plan.floors.map((f) => normalizeFloor(f, opt, warnings));
  return { plan: { ...plan, floors }, warnings };
}
