import { findRooms, pointInPolygon } from "./geometry";
import type { Footprint } from "./furniture";
import type { Floor, Vec2, Wall } from "./schema";
import { distance, dot, normalize, perp, pointSegmentDistance, sub } from "./vec";

/** A wall with the outdoors on one side. */
export interface Facade {
  /** Index into `floor.walls`. */
  wall: number;
  middle: Vec2;
  /** Unit normal pointing outdoors. */
  outward: Vec2;
}

/** Share of the wall's length at which its two sides are looked at. */
const SAMPLES = [0.25, 0.5, 0.75];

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
  const out: Facade[] = [];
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
      middle: { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 },
      outward: { x: n.x * side, y: n.y * side },
    });
  });
  return out;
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
