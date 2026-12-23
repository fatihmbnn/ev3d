import { buildWallSolids, insetRoomPolygon, pointInPolygon } from "./geometry";
import { labelPoint } from "./normalize";
import type { Floor, Room, Vec2 } from "./schema";
import { add, distance, dot, normalize, perp, scale, sub } from "./vec";
import { edgeDistance, heapPop, heapPush, standingSpot } from "./walking";

/** Positions per second of a tour. */
export const TOUR_RATE = 60;

/** A walk through the rooms: where the eyes are and look, `TOUR_RATE` times a second. */
export interface Tour {
  /** x, y (plan) and yaw (three.js: 0 looks down −Z, left is positive) per frame. */
  frames: Float32Array;
  seconds: number;
  /** When each room is reached (seconds), in walking order. */
  stops: { roomId: string; at: number }[];
}

export interface TourObstacles {
  /** Footprints nobody walks through: furniture and fixed glass. */
  solid: readonly (readonly Vec2[])[];
  /** Places better walked around, e.g. below hanging lamps. */
  avoid?: readonly (readonly Vec2[])[];
}

const CELL = 0.1;
/** Room for the camera (hard) and what it prefers. */
const TIGHT = 0.2;
const ROOMY = 0.45;
const SPEED = 1.25;
const ACCELERATION = 1.3;
/** Looks this far ahead on the way. */
const LOOK_AHEAD = 1;
/** Rooms that are only passed through. */
const PASSAGES: ReadonlySet<Room["type"]> = new Set(["hall", "storage"]);
const MIN_AREA = 2.2;
const MAX_STOPS = 10;

/** A walk from the entrance through the rooms, or null when there is nothing to walk to. */
export function planTour(
  floor: Pick<Floor, "walls" | "openings" | "rooms">,
  obstacles: TourObstacles,
): Tour | null {
  const grid = buildGrid(floor, obstacles);
  if (!grid) return null;
  const inside = new Map(floor.rooms.map((r) => [r.id, insetRoomPolygon(r.polygon, floor.walls)]));
  const area = (r: Room) => polygonArea(inside.get(r.id)!);
  let rooms = floor.rooms.filter((r) => !PASSAGES.has(r.type) && area(r) >= MIN_AREA);
  if (!rooms.length) rooms = floor.rooms.filter((r) => area(r) >= MIN_AREA);
  rooms = [...rooms].sort((a, b) => area(b) - area(a)).slice(0, MAX_STOPS);
  if (!rooms.length) return null;

  const goals = new Map(
    rooms.map((r) => {
      const polygon = inside.get(r.id)!;
      return [r.id, grid.nearest(standingSpot(polygon, obstacles.solid, labelPoint(polygon)))];
    }),
  );
  const entrance = entrancePoint(floor, inside);
  let at = grid.nearest(entrance?.point ?? grid.point(goals.get(rooms[0]!.id)!));
  if (at < 0) return null;
  // The biggest living space is the finale, a balcony behind it comes right before.
  const finale = rooms.find((r) => r.type === "living") ?? rooms[0]!;
  const left = new Set(rooms);
  const legs: { room: Room; path: Vec2[]; last: boolean }[] = [];
  while (left.size) {
    const way = grid.search(at);
    let next: Room | null = null;
    let best = Infinity;
    for (const r of left) {
      if (r === finale && left.size > 1) continue;
      const d = way.cost[goals.get(r.id)!] ?? Infinity;
      if (d < best) [next, best] = [r, d];
    }
    if (!next) {
      // Nobody can get to what is left, except perhaps the finale.
      for (const r of [...left]) if (r !== finale) left.delete(r);
      if (left.size && !((way.cost[goals.get(finale.id)!] ?? Infinity) < Infinity)) break;
      continue;
    }
    left.delete(next);
    const last = left.size === 0;
    const whole = way.path(goals.get(next.id)!);
    const path = last ? whole : stopEarly(whole, next, area(next));
    legs.push({ room: next, path: grid.smooth(path), last });
    at = grid.nearest(path[path.length - 1]!);
  }
  if (!legs.length) return null;
  return walk(legs, inside, obstacles.solid, entrance?.yaw);
}

/** A room is seen best from a little inside it; no need to walk to its middle and back. */
function stopEarly(path: readonly Vec2[], room: Room, area: number): Vec2[] {
  const first = path.findIndex((p) => pointInPolygon(p, room.polygon));
  if (first < 0) return [...path];
  const steps = path.length - 1 - first;
  const share = area < 7 ? 0.55 : 0.65;
  return path.slice(0, first + Math.min(steps, Math.max(Math.round(steps * share), 6)) + 1);
}

/** Just inside the front door, looking in. */
function entrancePoint(
  floor: Pick<Floor, "walls" | "openings" | "rooms">,
  inside: ReadonlyMap<string, Vec2[]>,
): { point: Vec2; yaw: number } | null {
  for (const o of floor.openings) {
    if (o.type !== "door") continue;
    const wall = floor.walls.find((w) => w.id === o.wallId);
    if (!wall) continue;
    const dir = normalize(sub(wall.b, wall.a));
    const c = add(wall.a, scale(dir, o.offset));
    const sides = [1, -1].map((s) => {
      const n = scale(perp(dir), s);
      const p = add(c, scale(n, wall.thickness / 2 + 0.55));
      const room = floor.rooms.find((r) => pointInPolygon(p, inside.get(r.id)!));
      return { p, n, room };
    });
    const [a, b] = sides as [(typeof sides)[0], (typeof sides)[0]];
    if (!!a.room === !!b.room) continue;
    const s = a.room ? a : b;
    if (s.room!.type === "balcony") continue;
    return { point: s.p, yaw: Math.atan2(-s.n.x, -s.n.y) };
  }
  return null;
}

const polygonArea = (p: readonly Vec2[]) =>
  Math.abs(
    p.reduce((s, a, i) => {
      const b = p[(i + 1) % p.length]!;
      return s + a.x * b.y - b.x * a.y;
    }, 0),
  ) / 2;

// ---------------------------------------------------------------------------
// Finding the way
// ---------------------------------------------------------------------------

function buildGrid(floor: Pick<Floor, "walls" | "openings" | "rooms">, obstacles: TourObstacles) {
  const all = floor.rooms.flatMap((r) => r.polygon);
  if (!all.length) return null;
  const x0 = Math.min(...all.map((p) => p.x));
  const y0 = Math.min(...all.map((p) => p.y));
  const nx = Math.ceil((Math.max(...all.map((p) => p.x)) - x0) / CELL) + 1;
  const ny = Math.ceil((Math.max(...all.map((p) => p.y)) - y0) / CELL) + 1;
  const cost = new Float64Array(nx * ny).fill(Infinity);
  const point = (c: number): Vec2 => ({
    x: x0 + (c % nx) * CELL,
    y: y0 + Math.floor(c / nx) * CELL,
  });
  /** Cells within `reach` of a polygon's bounding box. */
  const around = (poly: readonly Vec2[], reach: number, fn: (c: number, p: Vec2) => void) => {
    const xs = poly.map((p) => p.x);
    const ys = poly.map((p) => p.y);
    const i0 = Math.max(0, Math.floor((Math.min(...xs) - reach - x0) / CELL));
    const i1 = Math.min(nx - 1, Math.ceil((Math.max(...xs) + reach - x0) / CELL));
    const j0 = Math.max(0, Math.floor((Math.min(...ys) - reach - y0) / CELL));
    const j1 = Math.min(ny - 1, Math.ceil((Math.max(...ys) + reach - y0) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * nx + i, point(j * nx + i));
  };
  for (const r of floor.rooms)
    around(r.polygon, 0, (c, p) => {
      if (pointInPolygon(p, r.polygon)) cost[c] = 1;
    });
  const walls = buildWallSolids(floor.walls, floor.openings)
    .filter((s) => s.y0 < 1.9 && s.y1 > 0.15)
    .map((s) => s.polygon);
  for (const poly of [...walls, ...obstacles.solid])
    around(poly, ROOMY, (c, p) => {
      if (cost[c] === Infinity) return;
      const d = pointInPolygon(p, poly) ? 0 : edgeDistance(p, poly);
      if (d < TIGHT) cost[c] = Infinity;
      else if (d < ROOMY) cost[c] = Math.max(cost[c]!, 1 + ((ROOMY - d) / ROOMY) * 5);
    });
  for (const poly of obstacles.avoid ?? [])
    around(poly, 0.3, (c, p) => {
      if (pointInPolygon(p, poly) || edgeDistance(p, poly) < 0.3) cost[c]! += 8;
    });

  const free = (p: Vec2) => {
    const i = Math.round((p.x - x0) / CELL);
    const j = Math.round((p.y - y0) / CELL);
    return i >= 0 && j >= 0 && i < nx && j < ny && cost[j * nx + i]! < Infinity;
  };
  return {
    point,
    /** Free cell nearest to a point, −1 when there is none. */
    nearest(p: Vec2): number {
      let best = -1;
      let bestDistance = Infinity;
      for (let c = 0; c < cost.length; c++) {
        if (cost[c] === Infinity) continue;
        const d = distance(point(c), p);
        if (d < bestDistance) [best, bestDistance] = [c, d];
      }
      return best;
    },
    /** Cheapest ways from a cell to everywhere. */
    search(start: number) {
      const dist = new Float64Array(nx * ny).fill(Infinity);
      const from = new Int32Array(nx * ny).fill(-1);
      const heap: [number, number][] = [[0, start]];
      dist[start] = 0;
      while (heap.length) {
        const [d, c] = heapPop(heap);
        if (d > dist[c]!) continue;
        const i = c % nx;
        const j = (c - i) / nx;
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const [ni, nj] = [i + di, j + dj];
            if ((!di && !dj) || ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
            const n = nj * nx + ni;
            const next = d + cost[n]! * Math.hypot(di, dj);
            if (next >= dist[n]!) continue;
            dist[n] = next;
            from[n] = c;
            heapPush(heap, [next, n]);
          }
      }
      return {
        cost: dist,
        path(goal: number): Vec2[] {
          const out: Vec2[] = [];
          for (let c = goal; c >= 0; c = from[c]!) out.push(point(c));
          return out.reverse();
        },
      };
    },
    /** Rounds the corners of a grid path without cutting into anything. */
    smooth(path: readonly Vec2[]): Vec2[] {
      const p = path.map((q) => ({ ...q }));
      for (let round = 0; round < 40; round++)
        for (let i = 1; i < p.length - 1; i++) {
          const q = {
            x: (p[i - 1]!.x + 2 * p[i]!.x + p[i + 1]!.x) / 4,
            y: (p[i - 1]!.y + 2 * p[i]!.y + p[i + 1]!.y) / 4,
          };
          if (free(q)) p[i] = q;
        }
      return p;
    },
  };
}

// ---------------------------------------------------------------------------
// Walking it
// ---------------------------------------------------------------------------

const yawTo = (from: Vec2, to: Vec2) => Math.atan2(-(to.x - from.x), -(to.y - from.y));
const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Moves along the legs with eased speed, turning the head ahead of the feet. */
function walk(
  legs: readonly { room: Room; path: Vec2[]; last: boolean }[],
  inside: ReadonlyMap<string, Vec2[]>,
  furniture: readonly (readonly Vec2[])[],
  startYaw: number | undefined,
): Tour {
  const dt = 1 / TOUR_RATE;
  const out: number[] = [];
  const stops: Tour["stops"] = [];
  const first = legs[0]!.path;
  let yaw = startYaw ?? yawTo(first[0]!, first[Math.min(8, first.length - 1)]!);
  let spin = 0;
  let speed = 0;
  /** Turns the head towards a heading like a damped spring. */
  const look = (target: number, stiffness: number, limit: number) => {
    spin += (stiffness * stiffness * turn(yaw, target) - 2 * stiffness * spin) * dt;
    spin = Math.max(-limit, Math.min(limit, spin));
    yaw += spin * dt;
  };
  for (const { room, path, last } of legs) {
    const length = [0];
    for (let i = 1; i < path.length; i++)
      length.push(length[i - 1]! + distance(path[i - 1]!, path[i]!));
    const total = length[length.length - 1]!;
    let k = 0;
    const at = (s: number, from = 0): Vec2 => {
      let i = from;
      while (i < path.length - 2 && length[i + 1]! < s) i++;
      const a = path[i]!;
      const b = path[Math.min(i + 1, path.length - 1)]!;
      const span = (length[i + 1] ?? length[i]!) - length[i]!;
      const t = span > 0 ? Math.min(1, Math.max(0, (s - length[i]!) / span)) : 0;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    };
    let s = 0;
    let arrived = yaw;
    for (let guard = 0; s < total - 0.002 && guard < 60 * TOUR_RATE; guard++) {
      while (k < path.length - 2 && length[k + 1]! < s) k++;
      const here = at(s, k);
      // Near the end the way ahead runs out; keep the heading instead of looking at the feet.
      if (total - s > 0.4 || total < 0.4)
        arrived = yawTo(here, at(Math.min(s + LOOK_AHEAD, total), k));
      look(arrived, 3.2, 1.9);
      // Turn first, then go.
      const facing = Math.max(0, (Math.cos(turn(yaw, arrived)) - 0.2) / 0.8);
      const wanted = Math.min(SPEED * facing, Math.sqrt(1.6 * (total - s)) + 0.03);
      speed += Math.max(-3 * ACCELERATION * dt, Math.min(ACCELERATION * dt, wanted - speed));
      s = Math.min(total, s + Math.max(speed, 0) * dt);
      const p = at(s, k);
      out.push(p.x, p.y, yaw);
    }
    speed = 0;
    stops.push({ roomId: room.id, at: out.length / 3 / TOUR_RATE });
    const here = path[path.length - 1]!;
    for (const heading of headings(inside.get(room.id)!, here, yaw, furniture, last)) {
      let settled = 0;
      for (let i = 0; i < 6 * TOUR_RATE && settled < 0.35 * TOUR_RATE; i++) {
        look(heading, 1.7, 0.85);
        settled = Math.abs(turn(yaw, heading)) < 0.06 ? settled + 1 : 0;
        out.push(here.x, here.y, yaw);
      }
    }
  }
  return { frames: new Float32Array(out), seconds: out.length / 3 / TOUR_RATE, stops };
}

/** What to look at from a stop: the far corners with the most furniture, one or two of them. */
function headings(
  room: readonly Vec2[],
  from: Vec2,
  arrived: number,
  furniture: readonly (readonly Vec2[])[],
  last: boolean,
): number[] {
  const middle = furniture.map((p) => ({
    x: p.reduce((s, q) => s + q.x, 0) / p.length,
    y: p.reduce((s, q) => s + q.y, 0) / p.length,
  }));
  const near = middle.filter((m) => pointInPolygon(m, room));
  const score = (yaw: number) => {
    const dir = { x: -Math.sin(yaw), y: -Math.cos(yaw) };
    let s = Math.min(viewDistance(room, from, dir), 6);
    for (const m of near) {
      const to = sub(m, from);
      const len = Math.hypot(to.x, to.y);
      if (len > 0.5 && dot(to, dir) / len > 0.85) s += 0.7;
    }
    return s;
  };
  const pick = (base: number, lo: number, hi: number) => {
    let best = base;
    let bestScore = -Infinity;
    for (let a = lo; a <= hi + 1e-9; a += Math.PI / 18)
      for (const side of [1, -1]) {
        const v = score(base + side * a);
        if (v > bestScore) [best, bestScore] = [base + side * a, v];
      }
    return best;
  };
  const one = pick(arrived, Math.PI / 6, Math.PI * 0.6);
  if (!last) return [one];
  // The finale takes in the whole room, going on in the same direction.
  const side = Math.sign(turn(arrived, one)) || 1;
  return [one, one + side * Math.PI * 0.5];
}

/** Distance from a point inside a polygon to its edge in a direction. */
export function viewDistance(polygon: readonly Vec2[], from: Vec2, dir: Vec2): number {
  let near = Infinity;
  polygon.forEach((a, i) => {
    const e = sub(polygon[(i + 1) % polygon.length]!, a);
    const w = sub(a, from);
    const den = dir.x * e.y - dir.y * e.x;
    if (Math.abs(den) < 1e-9) return;
    const t = (w.x * e.y - w.y * e.x) / den;
    const u = (w.x * dir.y - w.y * dir.x) / den;
    if (t > 0 && u >= 0 && u <= 1) near = Math.min(near, t);
  });
  return near;
}

/** Eyes and heading at a time of the tour. */
export function tourAt(tour: Tour, seconds: number): { x: number; y: number; yaw: number } {
  const n = tour.frames.length / 3;
  const f = Math.min(n - 1, Math.max(0, seconds * TOUR_RATE));
  const i = Math.min(Math.floor(f), Math.max(n - 2, 0));
  const t = f - i;
  const v = (k: number) =>
    tour.frames[i * 3 + k]! * (1 - t) + (tour.frames[Math.min(i + 1, n - 1) * 3 + k] ?? 0) * t;
  return { x: v(0), y: v(1), yaw: v(2) };
}
