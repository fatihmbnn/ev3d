import {
  pointInPolygon,
  pointSegmentDistance,
  distance,
  type Floor,
  type Vec2,
} from "@ev3d/plan-core";
import { openingCenter, wallLength } from "./commands";
import { wallVertices } from "./snap";

export type Hit =
  | { kind: "vertex"; point: Vec2 }
  | { kind: "opening"; id: string }
  | { kind: "wall"; id: string; offset: number }
  | { kind: "room"; id: string };

/**
 * What is under the pointer, by priority: wall corners, openings, walls, rooms.
 * `tolerance` is in metres (a few screen pixels).
 */
export function hitTest(p: Vec2, floor: Floor, tolerance: number, withVertices = true): Hit | null {
  if (withVertices) {
    for (const v of wallVertices(floor.walls)) {
      if (distance(p, v) <= tolerance * 1.5) return { kind: "vertex", point: v };
    }
  }
  const walls = new Map(floor.walls.map((w) => [w.id, w]));
  for (const o of floor.openings) {
    const w = walls.get(o.wallId);
    if (!w) continue;
    const c = openingCenter(w, o.offset);
    const { dist, t } = pointSegmentDistance(p, w.a, w.b);
    const along = Math.abs(t * wallLength(w) - o.offset);
    if (dist <= w.thickness / 2 + tolerance && along <= o.width / 2 && distance(p, c) <= o.width) {
      return { kind: "opening", id: o.id };
    }
  }
  let bestWall: { id: string; d: number; offset: number } | null = null;
  for (const w of floor.walls) {
    const { dist, t } = pointSegmentDistance(p, w.a, w.b);
    if (dist <= w.thickness / 2 + tolerance && (!bestWall || dist < bestWall.d)) {
      bestWall = { id: w.id, d: dist, offset: t * wallLength(w) };
    }
  }
  if (bestWall) return { kind: "wall", id: bestWall.id, offset: bestWall.offset };
  for (const r of floor.rooms) {
    if (pointInPolygon(p, r.polygon)) return { kind: "room", id: r.id };
  }
  return null;
}

/** Nearest wall to `p` within `maxDist` with the offset of the projection (opening placement). */
export function nearestWall(
  p: Vec2,
  floor: Floor,
  maxDist: number,
): { wallId: string; offset: number; dist: number } | null {
  let best: { wallId: string; offset: number; dist: number } | null = null;
  for (const w of floor.walls) {
    const { dist, t } = pointSegmentDistance(p, w.a, w.b);
    if (dist <= maxDist && (!best || dist < best.dist)) {
      best = { wallId: w.id, offset: t * wallLength(w), dist };
    }
  }
  return best;
}

/** Wall end points used by only one wall (shown as red dots: the wall run is not closed). */
export function openEnds(floor: Floor): Vec2[] {
  const count = new Map<string, { p: Vec2; n: number }>();
  for (const w of floor.walls) {
    for (const p of [w.a, w.b]) {
      const k = `${p.x.toFixed(4)},${p.y.toFixed(4)}`;
      const e = count.get(k);
      if (e) e.n++;
      else count.set(k, { p, n: 1 });
    }
  }
  return [...count.values()].filter((e) => e.n === 1).map((e) => e.p);
}
