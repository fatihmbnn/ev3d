import type { ColliderBox } from "./colliders";
import { convexOverlap, footprint, footprintCorners, type PlacedItem } from "./furniture";
import { insetRoomPolygon, pointInPolygon } from "./geometry";
import { labelPoint } from "./normalize";
import type { Floor, Vec2 } from "./schema";
import { add, distance, normalize, perp, pointSegmentDistance, scale, sub } from "./vec";

/** An item somebody walking bumps into. */
export interface WalkObstacle {
  id: string;
  box: ColliderBox;
  /** Footprint of the box on the plan. */
  polygon: Vec2[];
}

/** Lower things (rugs, thresholds) are stepped over. */
const STEP_OVER = 0.25;
/** Thinner things (curtains) are brushed aside. */
const SOFT_DEPTH = 0.12;
/** Boxes are a little smaller than the item: real furniture has no sharp box corners. */
const SHRINK = 0.04;
/** Free depth on each side of a doorway. An item reaching in there never locks a room. */
const DOORWAY_DEPTH = 0.45;

/** Free areas in front of and behind every door and passage. */
function doorways(floor: Pick<Floor, "walls" | "openings">): Vec2[][] {
  const out: Vec2[][] = [];
  for (const o of floor.openings) {
    const wall = floor.walls.find((w) => w.id === o.wallId);
    if (!wall || o.type === "window") continue;
    const dir = normalize(sub(wall.b, wall.a));
    const c = add(wall.a, scale(dir, o.offset));
    const along = scale(dir, Math.max(o.width / 2 - 0.05, 0.05));
    const across = scale(perp(dir), wall.thickness / 2 + DOORWAY_DEPTH);
    out.push([
      sub(sub(c, along), across),
      sub(add(c, along), across),
      add(add(c, along), across),
      add(sub(c, along), across),
    ]);
  }
  return out;
}

/** Boxes of the furniture that stands in the way of somebody walking. */
export function walkObstacles(
  items: readonly PlacedItem[],
  floor: Pick<Floor, "walls" | "openings">,
): WalkObstacle[] {
  const free = doorways(floor);
  const out: WalkObstacle[] = [];
  for (const item of items) {
    const h = item.spec.dimensions.h * item.scale;
    if (item.spec.placement !== "floor" || h < STEP_OVER) continue;
    const f = footprint(item.position, item.rotationY, item.spec, item.scale);
    if (Math.min(f.halfW, f.halfD) * 2 < SOFT_DEPTH) continue;
    const polygon = footprintCorners(f, SHRINK);
    if (free.some((d) => convexOverlap(polygon, d))) continue;
    out.push({
      id: item.id,
      polygon,
      box: {
        center: { x: f.center.x, y: item.position.y + h / 2, z: f.center.y },
        halfExtents: { x: f.halfW - SHRINK, y: h / 2, z: f.halfD - SHRINK },
        rotationY: item.rotationY,
      },
    });
  }
  return out;
}

/** Distance from a point to the outline of a polygon. */
export function edgeDistance(p: Vec2, polygon: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++)
    best = Math.min(
      best,
      pointSegmentDistance(p, polygon[i]!, polygon[(i + 1) % polygon.length]!).dist,
    );
  return best;
}

/**
 * The free place in a room nearest to `preferred`: away from its edges and from the furniture.
 * Tight rooms get a smaller distance; a room with no free place returns `preferred`.
 */
export function standingSpot(
  room: readonly Vec2[],
  obstacles: readonly (readonly Vec2[])[],
  preferred: Vec2,
): Vec2 {
  const xs = room.map((p) => p.x);
  const ys = room.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const clearance = (p: Vec2) => {
    if (!pointInPolygon(p, room)) return -1;
    let d = edgeDistance(p, room);
    for (const o of obstacles) d = Math.min(d, pointInPolygon(p, o) ? -1 : edgeDistance(p, o));
    return d;
  };
  const step = 0.15;
  const spots = [{ p: preferred, room: clearance(preferred) }];
  for (let x = x0 + step / 2; x < x1; x += step)
    for (let y = y0 + step / 2; y < y1; y += step)
      spots.push({ p: { x, y }, room: clearance({ x, y }) });
  for (const need of [0.45, 0.3]) {
    let best: Vec2 | null = null;
    let bestDistance = Infinity;
    for (const s of spots) {
      const d = distance(s.p, preferred);
      if (s.room >= need && d < bestDistance) {
        best = s.p;
        bestDistance = d;
      }
    }
    if (best) return best;
  }
  return preferred;
}

/** Cell size of the path search and the room a person needs around their centre. */
const CELL = 0.1;
const BODY = 0.28;

/**
 * Drops the obstacles that would lock somebody out of (a part of) a room: every door of a room
 * and its open middle can be walked to. Where furniture closes the way, the smallest pieces on
 * the cheapest way through (usually chairs) no longer block.
 */
export function keepRoomsReachable(
  floor: Pick<Floor, "walls" | "openings" | "rooms">,
  obstacles: readonly WalkObstacle[],
): WalkObstacle[] {
  const dropped = new Set<string>();
  for (const room of floor.rooms) {
    const inside = insetRoomPolygon(room.polygon, floor.walls);
    const near = obstacles.filter((o) => convexNear(o.polygon, inside));
    if (!near.length) continue;
    const goals = doorPoints(floor, inside);
    if (!goals.length) continue;
    goals.push(
      standingSpot(
        inside,
        near.map((o) => o.polygon),
        labelPoint(inside),
      ),
    );
    for (const id of blockersBetween(inside, near, goals)) dropped.add(id);
  }
  return obstacles.filter((o) => !dropped.has(o.id));
}

/** Bounding boxes touch: enough to pick the obstacles of a room. */
function convexNear(a: readonly Vec2[], b: readonly Vec2[]): boolean {
  const range = (poly: readonly Vec2[], k: "x" | "y") => {
    const v = poly.map((p) => p[k]);
    return [Math.min(...v), Math.max(...v)] as const;
  };
  return (["x", "y"] as const).every((k) => {
    const [a0, a1] = range(a, k);
    const [b0, b1] = range(b, k);
    return a0 < b1 + BODY && b0 < a1 + BODY;
  });
}

/** Where somebody stands right after stepping into the room through each of its doors. */
function doorPoints(floor: Pick<Floor, "walls" | "openings">, inside: readonly Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const o of floor.openings) {
    const wall = floor.walls.find((w) => w.id === o.wallId);
    if (!wall || o.type === "window") continue;
    const dir = normalize(sub(wall.b, wall.a));
    const c = add(wall.a, scale(dir, o.offset));
    for (const side of [1, -1]) {
      const p = add(c, scale(perp(dir), side * (wall.thickness / 2 + 0.35)));
      if (pointInPolygon(p, inside)) out.push(p);
    }
  }
  return out;
}

/** Obstacles crossed by the cheapest ways from the first goal to all others. */
function blockersBetween(
  inside: readonly Vec2[],
  obstacles: readonly WalkObstacle[],
  goals: readonly Vec2[],
): Set<string> {
  const x0 = Math.min(...inside.map((p) => p.x));
  const y0 = Math.min(...inside.map((p) => p.y));
  const nx = Math.ceil((Math.max(...inside.map((p) => p.x)) - x0) / CELL) + 1;
  const ny = Math.ceil((Math.max(...inside.map((p) => p.y)) - y0) / CELL) + 1;
  const price = obstacles.map(({ box }) => 1 + 40 * box.halfExtents.x * box.halfExtents.z);
  // Cost of stepping on a cell (Infinity = wall) and the obstacles that cover it.
  const cost = new Float64Array(nx * ny);
  const cover: number[][] = [];
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const p = { x: x0 + i * CELL, y: y0 + j * CELL };
      const c = j * nx + i;
      const hit: number[] = [];
      cover[c] = hit;
      if (!pointInPolygon(p, inside) || edgeDistance(p, inside) < BODY - 0.02) {
        cost[c] = Infinity;
        continue;
      }
      cost[c] = 1;
      obstacles.forEach((o, k) => {
        if (!pointInPolygon(p, o.polygon) && edgeDistance(p, o.polygon) >= BODY) return;
        hit.push(k);
        cost[c]! += price[k]!;
      });
    }
  const cellOf = (p: Vec2) => {
    let best = -1;
    let bestDistance = Infinity;
    for (let c = 0; c < cost.length; c++) {
      if (cost[c] === Infinity) continue;
      const d = Math.hypot(x0 + (c % nx) * CELL - p.x, y0 + Math.floor(c / nx) * CELL - p.y);
      if (d < bestDistance) [best, bestDistance] = [c, d];
    }
    return best;
  };
  const cells = goals.map(cellOf);
  const crossed = new Set<string>();
  if (cells[0]! < 0) return crossed;

  const dist = new Float64Array(nx * ny).fill(Infinity);
  const from = new Int32Array(nx * ny).fill(-1);
  const heap: [number, number][] = [[0, cells[0]!]];
  dist[cells[0]!] = 0;
  while (heap.length) {
    const [d, c] = heapPop(heap);
    if (d > dist[c]!) continue;
    const i = c % nx;
    for (const n of [i > 0 ? c - 1 : -1, i < nx - 1 ? c + 1 : -1, c - nx, c + nx]) {
      if (n < 0 || n >= cost.length || d + cost[n]! >= dist[n]!) continue;
      dist[n] = d + cost[n]!;
      from[n] = c;
      heapPush(heap, [dist[n]!, n]);
    }
  }
  for (const goal of cells.slice(1)) {
    if (dist[goal] === Infinity) continue;
    for (let c = goal; c >= 0; c = from[c]!)
      for (const k of cover[c]!) crossed.add(obstacles[k]!.id);
  }
  return crossed;
}

/** Smallest-first queue of [cost, value]. */
export function heapPush(heap: [number, number][], item: [number, number]) {
  heap.push(item);
  for (let i = heap.length - 1; i > 0;) {
    const parent = (i - 1) >> 1;
    if (heap[parent]![0] <= heap[i]![0]) break;
    [heap[parent], heap[i]] = [heap[i]!, heap[parent]!];
    i = parent;
  }
}

export function heapPop(heap: [number, number][]): [number, number] {
  const top = heap[0]!;
  const last = heap.pop()!;
  if (heap.length) {
    heap[0] = last;
    for (let i = 0; ;) {
      let small = i;
      for (const child of [2 * i + 1, 2 * i + 2])
        if (child < heap.length && heap[child]![0] < heap[small]![0]) small = child;
      if (small === i) break;
      [heap[small], heap[i]] = [heap[i]!, heap[small]!];
      i = small;
    }
  }
  return top;
}
