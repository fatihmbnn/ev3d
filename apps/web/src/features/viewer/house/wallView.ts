import type { Facade } from "@ev3d/plan-core";
import { easeInOut } from "../buildup/timeline";

/** How the maket shows its walls: whole, those in front of the camera cut down, or all cut. */
export type WallView = "full" | "front" | "low";

/** Height of a lowered wall: the usual window sill, so that cut walls end in one line. */
export const LOW_WALL = 0.9;
/** Seconds to go down or up. */
const MOVE = 0.45;
/** A wall goes down when it faces the camera by more than this (sine of the angle) … */
const DOWN_AT = 0.1;
/** … and comes back up below this, so that it does not flicker in between. */
const UP_AT = 0.03;

/** How far each wall is lowered, 0 … 1, by wall id: survives edits of the plan. */
const lowered = new Map<string, number>();
/** Items on walls: they disappear with their wall. */
let mounts: ReadonlyMap<string, string> = new Map();
/** The wall of the item being worked on stays up. */
let held: string | undefined;

export interface WallViewInput {
  view: WallView;
  walls: readonly { id: string; kind?: string }[];
  facades: readonly Facade[];
  camera: { x: number; y: number; z: number };
}

/** Whether each wall should be down, given how it is now. */
export function wallsDown(input: WallViewInput, now: (id: string) => number): boolean[] {
  const { view, walls, facades, camera } = input;
  const down = walls.map((w) => view === "low" && w.kind !== "railing");
  if (view === "front")
    for (const { wall, middle, outward } of facades) {
      const x = camera.x - middle.x;
      const z = camera.z - middle.y;
      const facing = (x * outward.x + z * outward.y) / (Math.hypot(x, camera.y, z) || 1);
      down[wall] = facing > (now(walls[wall]!.id) > 0.5 ? UP_AT : DOWN_AT);
    }
  return down;
}

/**
 * Moves the walls towards where they should be; true while anything moves. `delta` = Infinity
 * puts them there at once.
 */
export function stepWallView(input: WallViewInput, delta: number): boolean {
  const down = wallsDown(input, (id) => lowered.get(id) ?? 0);
  let moved = false;
  input.walls.forEach((w, i) => {
    const old = lowered.get(w.id) ?? 0;
    const to = down[i] && w.id !== held ? 1 : 0;
    if (old === to) return;
    const step = delta / MOVE;
    lowered.set(w.id, to > old ? Math.min(to, old + step) : Math.max(to, old - step));
    moved = true;
  });
  return moved;
}

/** Height a wall is cut to right now; Infinity = whole. */
export function wallCut(wall: { id: string; height: number }): number {
  const k = lowered.get(wall.id) ?? 0;
  if (k <= 0 || wall.height <= LOW_WALL) return Infinity;
  return wall.height - (wall.height - LOW_WALL) * easeInOut(k);
}

/** Size of an item on a wall: 1 with the wall up, 0 with the wall down. */
export function mountedScale(itemId: string): number {
  const wall = mounts.get(itemId);
  const k = wall === undefined ? 0 : (lowered.get(wall) ?? 0);
  return k <= 0 ? 1 : 1 - easeInOut(Math.min(1, k * 1.6));
}

export function setMounts(byItem: ReadonlyMap<string, string>, active: string | null) {
  mounts = byItem;
  held = active === null ? undefined : byItem.get(active);
}

/** For tests and a freshly opened plan. */
export function resetWallView() {
  lowered.clear();
  setMounts(new Map(), null);
}
