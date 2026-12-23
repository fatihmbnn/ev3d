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
/** Walls that are down or on their way down. */
let wanted: ReadonlySet<string> = new Set();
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

/**
 * Whether each wall should be down, given which ones were wanted down so far. The walls of one
 * front always go together, however it is split.
 */
export function wallsDown(input: WallViewInput, before: (id: string) => boolean): boolean[] {
  const { view, walls, facades, camera } = input;
  const down = walls.map((w) => view === "low" && w.kind !== "railing");
  if (view !== "front") return down;
  const wereDown = new Set(facades.filter((f) => before(walls[f.wall]!.id)).map((f) => f.front));
  for (const { wall, front, middle, outward } of facades) {
    const x = camera.x - middle.x;
    const z = camera.z - middle.y;
    const facing = (x * outward.x + z * outward.y) / (Math.hypot(x, camera.y, z) || 1);
    down[wall] = facing > (wereDown.has(front) ? UP_AT : DOWN_AT);
  }
  return down;
}

/**
 * Moves the walls towards where they should be; true while anything moves. `delta` = Infinity
 * puts them there at once.
 */
export function stepWallView(input: WallViewInput, delta: number): boolean {
  const down = wallsDown(input, (id) => wanted.has(id));
  wanted = new Set(input.walls.filter((_, i) => down[i]).map((w) => w.id));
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

/**
 * How much is left of what a wall has above LOW_WALL: 1 whole, 0 cut down. In between everything
 * up there, windows and lintels included, sinks together: the top edge stays one line.
 */
export function wallKeep(wall: { id: string; height?: number }): number {
  const k = lowered.get(wall.id) ?? 0;
  return k <= 0 || (wall.height ?? Infinity) <= LOW_WALL ? 1 : 1 - easeInOut(k);
}

/** The same for an item on a wall: 1 with the wall up, 0 (gone) with the wall down. */
export function mountedKeep(itemId: string): number {
  const id = mounts.get(itemId);
  return id === undefined ? 1 : wallKeep({ id });
}

/** Height at which something at height `y` stands with a share `keep` of its wall left. */
export const sunk = (y: number, keep: number) => LOW_WALL + (y - LOW_WALL) * keep;

export function setMounts(byItem: ReadonlyMap<string, string>, active: string | null) {
  mounts = byItem;
  held = active === null ? undefined : byItem.get(active);
}

/** For tests and a freshly opened plan. */
export function resetWallView() {
  lowered.clear();
  wanted = new Set();
  setMounts(new Map(), null);
}
