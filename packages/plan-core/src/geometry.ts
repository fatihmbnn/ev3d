import type { Opening, Vec2, Wall } from "./schema";
import {
  add,
  distance,
  dot,
  lerp,
  length,
  lineIntersection,
  normalize,
  perp,
  pointKey,
  pointSegmentDistance,
  scale,
  sub,
} from "./vec";

// ---------------------------------------------------------------------------
// Polygons
// ---------------------------------------------------------------------------

/** Signed shoelace area: positive for counter-clockwise polygons (math convention). */
export function polygonArea(poly: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    sum += p.x * q.y - q.x * p.y;
  }
  return sum / 2;
}

export function polygonCentroid(poly: readonly Vec2[]): Vec2 {
  const area = polygonArea(poly);
  if (Math.abs(area) < 1e-12) {
    const s = poly.reduce((acc, p) => add(acc, p), { x: 0, y: 0 });
    return scale(s, 1 / Math.max(poly.length, 1));
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const f = p.x * q.y - q.x * p.y;
    cx += (p.x + q.x) * f;
    cy += (p.y + q.y) * f;
  }
  return { x: cx / (6 * area), y: cy / (6 * area) };
}

export function pointInPolygon(p: Vec2, poly: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** Returns the polygon in counter-clockwise order. */
export function ensureCCW(poly: Vec2[]): Vec2[] {
  return polygonArea(poly) < 0 ? [...poly].reverse() : poly;
}

/**
 * Keeps the part of `poly` whose coordinate s = dot(p - origin, dir) lies in [sMin, sMax].
 * Sutherland–Hodgman against two parallel half-planes; infinite bounds are skipped.
 */
export function clipPolygonToStrip(
  poly: readonly Vec2[],
  origin: Vec2,
  dir: Vec2,
  sMin: number,
  sMax: number,
): Vec2[] {
  const s = (p: Vec2) => dot(sub(p, origin), dir);
  let out: Vec2[] = [...poly];
  const clip = (keep: (v: number) => boolean, bound: number) => {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i]!;
      const prev = input[(i + input.length - 1) % input.length]!;
      const sc = s(cur);
      const sp = s(prev);
      if (keep(sc)) {
        if (!keep(sp)) out.push(lerp(prev, cur, (bound - sp) / (sc - sp)));
        out.push(cur);
      } else if (keep(sp)) {
        out.push(lerp(prev, cur, (bound - sp) / (sc - sp)));
      }
    }
  };
  if (Number.isFinite(sMin)) clip((v) => v >= sMin, sMin);
  if (Number.isFinite(sMax)) clip((v) => v <= sMax, sMax);
  return out;
}

// ---------------------------------------------------------------------------
// Wall graph and miter joins
// ---------------------------------------------------------------------------

export interface WallEnd {
  wall: Wall;
  end: "a" | "b";
  /** Unit direction pointing from this node along the wall. */
  dir: Vec2;
  angle: number;
}

export interface WallNode {
  point: Vec2;
  /** Incident wall ends, sorted counter-clockwise by angle. */
  ends: WallEnd[];
}

export function buildWallGraph(walls: readonly Wall[]): Map<string, WallNode> {
  const nodes = new Map<string, WallNode>();
  for (const wall of walls) {
    if (distance(wall.a, wall.b) < 1e-6) continue;
    for (const end of ["a", "b"] as const) {
      const p = wall[end];
      const other = end === "a" ? wall.b : wall.a;
      const dir = normalize(sub(other, p));
      const key = pointKey(p);
      let node = nodes.get(key);
      if (!node) {
        node = { point: p, ends: [] };
        nodes.set(key, node);
      }
      node.ends.push({ wall, end, dir, angle: Math.atan2(dir.y, dir.x) });
    }
  }
  for (const node of nodes.values()) node.ends.sort((u, v) => u.angle - v.angle);
  return nodes;
}

export interface EndCorners {
  /** Corner on the left side relative to the direction pointing away from the node. */
  left: Vec2;
  right: Vec2;
  /** Node point when several walls meet; fills the junction core (T and + joins). */
  center?: Vec2;
}

export interface WallFootprint {
  wall: Wall;
  a: EndCorners;
  b: EndCorners;
  /** Footprint polygon, counter-clockwise. 4–6 vertices. */
  polygon: Vec2[];
}

const MITER_LIMIT = 6;

function endCorners(node: WallNode, index: number): EndCorners {
  const me = node.ends[index]!;
  const p = node.point;
  const n = perp(me.dir);
  const half = me.wall.thickness / 2;
  const plainLeft = add(p, scale(n, half));
  const plainRight = sub(p, scale(n, half));
  const count = node.ends.length;
  if (count === 1) return { left: plainLeft, right: plainRight };

  const next = node.ends[(index + 1) % count]!; // counter-clockwise neighbour
  const prev = node.ends[(index - 1 + count) % count]!; // clockwise neighbour
  const limit = MITER_LIMIT * Math.max(me.wall.thickness, next.wall.thickness, prev.wall.thickness);

  const corner = (fallback: Vec2, other: WallEnd, otherSide: 1 | -1) => {
    const otherOffset = scale(perp(other.dir), (otherSide * other.wall.thickness) / 2);
    const hit = lineIntersection(fallback, me.dir, add(p, otherOffset), other.dir);
    if (!hit || distance(hit, p) > limit) return fallback;
    return hit;
  };

  return {
    // Our left side faces the counter-clockwise neighbour's right side, and vice versa.
    left: corner(plainLeft, next, -1),
    right: corner(plainRight, prev, 1),
    center: p,
  };
}

/** Mitered footprint of every wall. Walls must be split at junctions (see normalizeWalls). */
export function computeWallFootprints(walls: readonly Wall[]): Map<string, WallFootprint> {
  // A balcony railing that meets a wall is fixed to it: it must not cut into the wall's corner.
  const graphs = {
    solid: buildWallGraph(walls.filter((w) => w.kind !== "railing")),
    railing: buildWallGraph(walls.filter((w) => w.kind === "railing")),
  };
  const result = new Map<string, WallFootprint>();
  for (const wall of walls) {
    if (distance(wall.a, wall.b) < 1e-6) continue;
    const corners = (end: "a" | "b") => {
      const graph = graphs[wall.kind === "railing" ? "railing" : "solid"];
      const node = graph.get(pointKey(wall[end]))!;
      const idx = node.ends.findIndex((e) => e.wall === wall && e.end === end);
      return endCorners(node, idx);
    };
    const a = corners("a");
    const b = corners("b");
    // Right side of the wall (relative to a→b) runs a.right → b.left; the left side b.right → a.left.
    const polygon: Vec2[] = [a.right, b.left];
    if (b.center) polygon.push(b.center);
    polygon.push(b.right, a.left);
    if (a.center) polygon.push(a.center);
    result.set(wall.id, { wall, a, b, polygon: ensureCCW(dedupe(polygon)) });
  }
  return result;
}

function dedupe(poly: Vec2[]): Vec2[] {
  return poly.filter((p, i) => distance(p, poly[(i + 1) % poly.length]!) > 1e-9);
}

// ---------------------------------------------------------------------------
// Openings: split a wall into solid pieces
// ---------------------------------------------------------------------------

export interface WallPiece {
  /** Range along the wall axis, in meters from wall.a. */
  s0: number;
  s1: number;
  /** Vertical range in meters above the floor. */
  y0: number;
  y1: number;
}

type OpeningSpan = Pick<Opening, "offset" | "width" | "sill" | "height">;

/** Solid pieces of a wall with rectangular openings: full-height jambs, sills and lintels. */
export function wallPieces(
  wallLength: number,
  wallHeight: number,
  openings: readonly OpeningSpan[],
): WallPiece[] {
  const spans = openings
    .map((o) => ({
      s0: Math.max(0, o.offset - o.width / 2),
      s1: Math.min(wallLength, o.offset + o.width / 2),
      bottom: Math.max(0, o.sill),
      top: Math.min(wallHeight, o.sill + o.height),
    }))
    .filter((o) => o.s1 - o.s0 > 1e-6 && o.top - o.bottom > 1e-6)
    .sort((u, v) => u.s0 - v.s0);

  const pieces: WallPiece[] = [];
  let cursor = 0;
  for (const span of spans) {
    const s0 = Math.max(span.s0, cursor);
    if (span.s1 - s0 <= 1e-6) continue;
    if (s0 - cursor > 1e-6) pieces.push({ s0: cursor, s1: s0, y0: 0, y1: wallHeight });
    if (span.bottom > 1e-6) pieces.push({ s0, s1: span.s1, y0: 0, y1: span.bottom });
    if (wallHeight - span.top > 1e-6)
      pieces.push({ s0, s1: span.s1, y0: span.top, y1: wallHeight });
    cursor = span.s1;
  }
  if (wallLength - cursor > 1e-6)
    pieces.push({ s0: cursor, s1: wallLength, y0: 0, y1: wallHeight });
  return pieces;
}

export interface WallSolid {
  wall: Wall;
  /** Unit axis a→b and left normal, for UVs and face classification. */
  dir: Vec2;
  normal: Vec2;
  /** Footprint of this piece (counter-clockwise). */
  polygon: Vec2[];
  y0: number;
  y1: number;
}

/**
 * Every solid prism of the walls of one floor: mitered footprints cut around the openings.
 * Pieces touching the wall ends keep the miter shape.
 */
export function buildWallSolids(walls: readonly Wall[], openings: readonly Opening[]): WallSolid[] {
  const footprints = computeWallFootprints(walls);
  const solids: WallSolid[] = [];
  for (const wall of walls) {
    const fp = footprints.get(wall.id);
    if (!fp) continue;
    const len = distance(wall.a, wall.b);
    const dir = normalize(sub(wall.b, wall.a));
    const own = openings.filter((o) => o.wallId === wall.id);
    for (const piece of wallPieces(len, wall.height, own)) {
      const sMin = piece.s0 > 1e-6 ? piece.s0 : -Infinity;
      const sMax = piece.s1 < len - 1e-6 ? piece.s1 : Infinity;
      const polygon = clipPolygonToStrip(fp.polygon, wall.a, dir, sMin, sMax);
      if (polygon.length < 3 || Math.abs(polygonArea(polygon)) < 1e-9) continue;
      solids.push({
        wall,
        dir,
        normal: perp(dir),
        polygon: ensureCCW(polygon),
        y0: piece.y0,
        y1: piece.y1,
      });
    }
  }
  return solids;
}

// ---------------------------------------------------------------------------
// Rooms: faces of the planar wall graph
// ---------------------------------------------------------------------------

export interface RoomFace {
  /** Counter-clockwise polygon on wall center lines. */
  polygon: Vec2[];
  /** wallIds[i] is the wall along edge polygon[i] → polygon[i + 1]. */
  wallIds: string[];
  area: number;
}

/**
 * Finds the bounded faces (closed rooms) of the wall graph by tracing half-edges.
 * Dangling walls are pruned first. Walls must be split at junctions.
 */
export function findRooms(walls: readonly Wall[], minArea = 0.5): RoomFace[] {
  interface Edge {
    to: string;
    wallId: string;
    angle: number;
  }
  const points = new Map<string, Vec2>();
  const adj = new Map<string, Edge[]>();
  const seen = new Set<string>();
  for (const wall of walls) {
    const ka = pointKey(wall.a);
    const kb = pointKey(wall.b);
    if (ka === kb) continue;
    const pairKey = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    if (seen.has(pairKey)) continue;
    seen.add(pairKey);
    points.set(ka, wall.a);
    points.set(kb, wall.b);
    const push = (from: string, to: string, d: Vec2) => {
      const list = adj.get(from) ?? [];
      list.push({ to, wallId: wall.id, angle: Math.atan2(d.y, d.x) });
      adj.set(from, list);
    };
    push(ka, kb, sub(wall.b, wall.a));
    push(kb, ka, sub(wall.a, wall.b));
  }

  // Prune dangling edges.
  let pruned = true;
  while (pruned) {
    pruned = false;
    for (const [key, list] of adj) {
      if (list.length === 1) {
        const other = adj.get(list[0]!.to)!;
        adj.set(
          list[0]!.to,
          other.filter((e) => e.to !== key),
        );
        adj.delete(key);
        pruned = true;
      } else if (list.length === 0) {
        adj.delete(key);
      }
    }
  }
  for (const list of adj.values()) list.sort((u, v) => u.angle - v.angle);

  const visited = new Set<string>();
  const faces: RoomFace[] = [];
  for (const [start, list] of adj) {
    for (const first of list) {
      if (visited.has(`${start}>${first.to}`)) continue;
      const polygon: Vec2[] = [];
      const wallIds: string[] = [];
      let from = start;
      let edge = first;
      let guard = 0;
      while (!visited.has(`${from}>${edge.to}`) && guard++ < 10000) {
        visited.add(`${from}>${edge.to}`);
        polygon.push(points.get(from)!);
        wallIds.push(edge.wallId);
        // Next half-edge: at the target, the outgoing edge just clockwise of the way back.
        const out = adj.get(edge.to)!;
        const back = out.findIndex((e) => e.to === from);
        const nextEdge = out[(back - 1 + out.length) % out.length]!;
        from = edge.to;
        edge = nextEdge;
      }
      const area = polygonArea(polygon);
      if (area >= minArea) faces.push({ polygon, wallIds, area });
    }
  }
  return faces;
}

/** Finds the wall lying along the segment p→q (both points on its center line). */
export function wallAlongEdge(
  p: Vec2,
  q: Vec2,
  walls: readonly Wall[],
  tol = 1e-3,
): Wall | undefined {
  return walls.find(
    (w) =>
      pointSegmentDistance(p, w.a, w.b).dist < tol && pointSegmentDistance(q, w.a, w.b).dist < tol,
  );
}

/**
 * Room polygon shrunk to the inner faces of its walls (each edge moved inward by half the
 * thickness of its wall). Used for floors, ceilings and baseboards.
 */
export function insetRoomPolygon(polygon: readonly Vec2[], walls: readonly Wall[]): Vec2[] {
  const poly = ensureCCW([...polygon]);
  const n = poly.length;
  const lines = poly.map((p, i) => {
    const q = poly[(i + 1) % n]!;
    const dir = normalize(sub(q, p));
    const wall = wallAlongEdge(p, q, walls);
    const offset = (wall?.thickness ?? 0) / 2;
    return { point: add(p, scale(perp(dir), offset)), dir, offset };
  });
  return poly.map((p, i) => {
    const prev = lines[(i - 1 + n) % n]!;
    const cur = lines[i]!;
    const hit = lineIntersection(prev.point, prev.dir, cur.point, cur.dir);
    if (hit && distance(hit, p) < 10 * Math.max(cur.offset, prev.offset, 0.01)) return hit;
    return add(p, scale(perp(cur.dir), cur.offset));
  });
}

export interface BaseboardSegment {
  a: Vec2;
  b: Vec2;
  /** Unit normal pointing into the room. */
  inward: Vec2;
}

/**
 * Baseboard runs along the inner faces of a room, interrupted by floor-level openings
 * (doors and passages).
 */
export function baseboardSegments(
  polygon: readonly Vec2[],
  walls: readonly Wall[],
  openings: readonly Opening[],
  minLength = 0.05,
): BaseboardSegment[] {
  const poly = ensureCCW([...polygon]);
  const inner = insetRoomPolygon(poly, walls);
  const segments: BaseboardSegment[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const ia = inner[i]!;
    const ib = inner[(i + 1) % poly.length]!;
    const dir = normalize(sub(ib, ia));
    const inward = perp(normalize(sub(q, p)));
    const wall = wallAlongEdge(p, q, walls);
    // Intervals along the inner edge (measured from ia) blocked by floor-level openings.
    const blocked: [number, number][] = [];
    if (wall) {
      const wdir = normalize(sub(wall.b, wall.a));
      for (const o of openings) {
        if (o.wallId !== wall.id || o.sill > 1e-6) continue;
        const c0 = add(wall.a, scale(wdir, o.offset - o.width / 2));
        const c1 = add(wall.a, scale(wdir, o.offset + o.width / 2));
        const t0 = dot(sub(c0, ia), dir);
        const t1 = dot(sub(c1, ia), dir);
        blocked.push([Math.min(t0, t1), Math.max(t0, t1)]);
      }
    }
    blocked.sort((u, v) => u[0] - v[0]);
    const total = length(sub(ib, ia));
    let cursor = 0;
    const emit = (t0: number, t1: number) => {
      if (t1 - t0 >= minLength) {
        segments.push({ a: add(ia, scale(dir, t0)), b: add(ia, scale(dir, t1)), inward });
      }
    };
    for (const [t0, t1] of blocked) {
      if (t0 > cursor) emit(cursor, Math.min(t0, total));
      cursor = Math.max(cursor, t1);
    }
    if (cursor < total) emit(cursor, total);
  }
  return segments;
}

/** Axis-aligned bounds of all wall end points. */
/**
 * Plan extent of a floor: its walls, or its room outlines when it has none (3D model plans).
 * An empty floor gives a 10 m square so cameras still have something to frame.
 */
export function floorBounds(floor: {
  walls: readonly Wall[];
  rooms: readonly { polygon: readonly Vec2[] }[];
}): { min: Vec2; max: Vec2 } {
  if (floor.walls.length) return wallBounds(floor.walls);
  const pts = floor.rooms.flatMap((r) => r.polygon);
  if (!pts.length) return { min: { x: 0, y: 0 }, max: { x: 10, y: 10 } };
  return {
    min: { x: Math.min(...pts.map((p) => p.x)), y: Math.min(...pts.map((p) => p.y)) },
    max: { x: Math.max(...pts.map((p) => p.x)), y: Math.max(...pts.map((p) => p.y)) },
  };
}

export function wallBounds(walls: readonly Wall[]): { min: Vec2; max: Vec2 } {
  const min = { x: Infinity, y: Infinity };
  const max = { x: -Infinity, y: -Infinity };
  for (const w of walls) {
    for (const p of [w.a, w.b]) {
      min.x = Math.min(min.x, p.x);
      min.y = Math.min(min.y, p.y);
      max.x = Math.max(max.x, p.x);
      max.y = Math.max(max.y, p.y);
    }
  }
  return { min, max };
}
