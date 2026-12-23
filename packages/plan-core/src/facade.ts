import { findRooms, pointInPolygon } from "./geometry";
import type { Footprint } from "./furniture";
import type { Floor, Vec2, Wall } from "./schema";
import { distance, dot, normalize, perp, pointSegmentDistance, sub } from "./vec";

/** A wall with the outdoors on one side. */
export interface Facade {
  /** Index into `floor.walls`. */
  wall: number;
  /** Number of the front it belongs to: walls in one line, looking the same way. */
  front: number;
  /** Middle of the whole front, the same for all its walls. */
  middle: Vec2;
  /** Unit normal of the front, pointing outdoors. */
  outward: Vec2;
}

/** Share of the wall's length at which its two sides are looked at. */
const SAMPLES = [0.25, 0.5, 0.75];
/** Walls this far behind each other (m) still make one front: a jog, not a wing of the house. */
const FRONT_DEPTH = 0.6;
/** Cosine of the angle up to which walls look the same way. */
const FRONT_ANGLE = 0.98;

/**
 * The outer walls of a floor. Balconies are outdoors; closed voids such as shafts are not, so
 * the walls around them are inner walls.
 */
export function facades(floor: Pick<Floor, "walls" | "rooms">): Facade[] {
  const balconies = floor.rooms.filter((r) => r.type === "balcony").map((r) => r.polygon);
  const inside = [
    ...floor.rooms.filter((r) => r.type !== "balcony").map((r) => r.polygon),
    ...findRooms(floor.walls, 0).map((f) => f.polygon),
  ];
  const outdoors = (p: Vec2) =>
    balconies.some((b) => pointInPolygon(p, b)) || !inside.some((r) => pointInPolygon(p, r));
  const out: Side[] = [];
  floor.walls.forEach((w, wall) => {
    const length = distance(w.a, w.b);
    if (w.kind === "railing" || length < 1e-6) return;
    const n = perp(normalize(sub(w.b, w.a)));
    const reach = w.thickness / 2 + 0.05;
    // How many samples have the outdoors on the left and on the right.
    let left = 0;
    let right = 0;
    for (const s of SAMPLES) {
      const p = { x: w.a.x + (w.b.x - w.a.x) * s, y: w.a.y + (w.b.y - w.a.y) * s };
      if (outdoors({ x: p.x + n.x * reach, y: p.y + n.y * reach })) left++;
      if (outdoors({ x: p.x - n.x * reach, y: p.y - n.y * reach })) right++;
    }
    const open = SAMPLES.length / 2;
    if (left > open === right > open) return;
    const side = left > open ? 1 : -1;
    out.push({
      wall,
      length,
      middle: { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 },
      outward: { x: n.x * side, y: n.y * side },
    });
  });
  return joinFronts(out);
}

type Side = Omit<Facade, "front"> & { length: number };

/** Gives the walls of each front, usually split where inner walls meet it, one middle and normal. */
function joinFronts(sides: readonly Side[]): Facade[] {
  const front = new Array<number>(sides.length).fill(-1);
  const out: Facade[] = [];
  let count = 0;
  for (let first = 0; first < sides.length; first++) {
    if (front[first]! >= 0) continue;
    const members = [first];
    front[first] = count;
    for (const m of members)
      sides.forEach((s, i) => {
        const o = sides[m]!;
        if (front[i]! >= 0 || dot(s.outward, o.outward) < FRONT_ANGLE) return;
        if (Math.abs(dot(sub(s.middle, o.middle), o.outward)) > FRONT_DEPTH) return;
        front[i] = count;
        members.push(i);
      });
    const total = members.reduce((n, i) => n + sides[i]!.length, 0);
    const mean = (of: (s: Side) => Vec2) =>
      members.reduce(
        (v, i) => {
          const share = sides[i]!.length / total;
          return { x: v.x + of(sides[i]!).x * share, y: v.y + of(sides[i]!).y * share };
        },
        { x: 0, y: 0 },
      );
    const middle = mean((s) => s.middle);
    const outward = normalize(mean((s) => s.outward));
    for (const i of members) out.push({ wall: sides[i]!.wall, front: count, middle, outward });
    count++;
  }
  return out.sort((a, b) => a.wall - b.wall);
}

/** Farthest the back of an item may be from the wall it belongs to (m). */
const MOUNT_REACH = 0.3;

/** Index of the wall behind an item that hangs on a wall, −1 when there is none. */
export function wallBehind(item: Footprint, walls: readonly Wall[]): number {
  const back = {
    x: item.center.x - item.v.x * item.halfD,
    y: item.center.y - item.v.y * item.halfD,
  };
  let best = -1;
  let reach = MOUNT_REACH;
  walls.forEach((w, i) => {
    if (w.kind === "railing" || distance(w.a, w.b) < 1e-6) return;
    if (Math.abs(dot(item.v, normalize(sub(w.b, w.a)))) > 0.3) return;
    const d = pointSegmentDistance(back, w.a, w.b).dist - w.thickness / 2;
    if (d < reach) {
      reach = d;
      best = i;
    }
  });
  return best;
}
