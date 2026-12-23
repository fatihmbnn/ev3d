import {
  add,
  dot,
  normalize,
  perp,
  scale,
  sub,
  type ColliderBox,
  type Floor,
  type Vec2,
} from "@ev3d/plan-core";
import { create } from "zustand";
import { balconyLeafWidth, LINING, SLIDE_SHARE } from "./joinery";

/** A door that can be opened: hinged, balcony or sliding. Lengths run along the wall axis. */
export interface Door {
  id: string;
  kind: "swing" | "slide";
  /** Middle of the opening on the wall axis (plan). */
  center: Vec2;
  dir: Vec2;
  normal: Vec2;
  height: number;
  thickness: number;
  /** Part that is free when the door is open, from the centre along `dir`. */
  gap: readonly [number, number];
  /** Glass that never moves (balcony and sliding doors). */
  fixed?: readonly [number, number];
  /** Side of the wall the leaf swings to: +1 = `normal`, 0 = it stays in the wall. */
  swing: 1 | -1 | 0;
  /** Hinge along the wall axis, from the centre. */
  hinge: number;
  /** Value of the fully open door while walking; the drawing shows sliding doors part open. */
  wide: number;
}

/** Narrower gaps cannot be walked through; their fixed glass gets no collider. */
const MIN_GAP = 0.56;

export function listDoors(floor: Pick<Floor, "walls" | "openings">): Door[] {
  const out: Door[] = [];
  for (const o of floor.openings) {
    const wall = floor.walls.find((w) => w.id === o.wallId);
    if (!wall || wall.kind === "railing" || o.width < 0.3) continue;
    if (o.type !== "door" && o.type !== "balcony_door" && o.type !== "sliding_door") continue;
    const dir = normalize(sub(wall.b, wall.a));
    const base = {
      id: o.id,
      center: add(wall.a, scale(dir, o.offset)),
      dir,
      normal: perp(dir),
      height: o.height,
      thickness: wall.thickness,
    };
    const half = o.width / 2;
    if (o.type === "sliding_door") {
      const inner = half - 0.045;
      const passable = inner >= MIN_GAP;
      out.push({
        ...base,
        kind: "slide",
        gap: passable ? [0.025, inner] : [-inner, inner],
        ...(passable ? { fixed: [-inner, 0.025] as const } : {}),
        swing: 0,
        hinge: 0,
        wide: 1 / SLIDE_SHARE,
      });
      continue;
    }
    const clear = half - (o.type === "door" ? LINING : 0.045);
    const atStart = o.swing !== "right";
    const leaf = balconyLeafWidth(o, clear);
    const hinge = atStart ? -clear : clear;
    const door: Door = {
      ...base,
      kind: "swing",
      gap: [-clear, clear],
      swing: o.swingSide === "back" ? -1 : 1,
      hinge,
      wide: 1,
    };
    if (leaf < 2 * clear - 0.1 && leaf >= MIN_GAP) {
      door.gap = atStart ? [-clear, -clear + leaf] : [clear - leaf, clear];
      door.fixed = atStart ? [-clear + leaf, clear] : [-clear, clear - leaf];
    }
    out.push(door);
  }
  return out;
}

/** Point of a door on the wall axis, from its centre. */
export const doorPoint = (d: Door, s: number, l = 0): Vec2 =>
  add(d.center, add(scale(d.dir, s), scale(d.normal, l)));
/** Box of a part of the door between two lengths along the wall axis: a leaf or fixed glass. */
export function doorBox(d: Door, [s0, s1]: readonly [number, number]): ColliderBox {
  const c = doorPoint(d, (s0 + s1) / 2);
  return {
    center: { x: c.x, y: d.height / 2, z: c.y },
    halfExtents: { x: (s1 - s0) / 2, y: d.height / 2, z: 0.04 },
    rotationY: Math.atan2(-d.dir.y, d.dir.x),
  };
}
export const gapCenter = (d: Door): Vec2 => doorPoint(d, (d.gap[0] + d.gap[1]) / 2);

// ---------------------------------------------------------------------------
// Motion
// ---------------------------------------------------------------------------

interface Motion {
  from: number;
  to: number;
  value: number;
  t: number;
  duration: number;
  /** Pushed by somebody right in front of it. */
  pushed: boolean;
}

const motions = new Map<string, Motion>();
const listeners = new Set<() => void>();
/** Seconds for a full opening or closing. */
const FULL_TIME = 0.95;
const PUSH_TIME = 0.75;

/** Starts slowly, swings, and settles gently against the stop. */
export const doorEase = (k: number) => {
  const x = Math.min(1, Math.max(0, k));
  return x * x * x * (x * (6 * x - 15) + 10);
};

/** Gives way at once and slows down towards the stop. */
export const pushEase = (k: number) => 1 - (1 - Math.min(1, Math.max(0, k))) ** 2;

/** Position of a door: 0 closed, 1 open as drawn. */
export const doorValue = (id: string) => motions.get(id)?.value ?? 1;
/** Where a door is or is heading to. */
export const doorTarget = (id: string) => motions.get(id)?.to ?? 1;

export function moveDoor(id: string, to: number, how?: "instant" | "pushed") {
  const from = doorValue(id);
  const instant = how === "instant";
  const pushed = how === "pushed";
  if (doorTarget(id) === to && !instant) return;
  const full = pushed ? PUSH_TIME : FULL_TIME;
  const duration = Math.max(0.3, full * Math.min(1, Math.abs(to - from)) ** 0.6);
  motions.set(
    id,
    instant
      ? { from: to, to, value: to, t: 1, duration: 1, pushed }
      : { from, to, value: from, t: 0, duration, pushed },
  );
  for (const fn of listeners) fn();
}

/** Moves every door on; true while one is still moving. */
export function stepDoors(dt: number): boolean {
  let moving = false;
  for (const [id, m] of motions) {
    if (m.value === m.to) {
      // At rest as drawn is the default state.
      if (m.to === 1) motions.delete(id);
      continue;
    }
    moving = true;
    m.t += dt;
    const ease = m.pushed ? pushEase : doorEase;
    m.value = m.t >= m.duration ? m.to : m.from + (m.to - m.from) * ease(m.t / m.duration);
  }
  return moving;
}

/** Called when a door starts to move (the canvas renders on demand). */
export function onDoorMoved(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function resetDoors() {
  motions.clear();
  for (const fn of listeners) fn();
}

// ---------------------------------------------------------------------------
// Doors and the person walking
// ---------------------------------------------------------------------------

export interface Walker {
  x: number;
  z: number;
  /** Velocity in m/s. */
  vx: number;
  vz: number;
  /** Heading, see WalkSpawn. */
  yaw: number;
}

/** Position of the walker in the frame of a door. */
function local(d: Door, w: { x: number; z: number }) {
  const p = sub({ x: w.x, y: w.z }, d.center);
  return { s: dot(p, d.dir), l: dot(p, d.normal) };
}

/** Someone is heading for the gap: early enough that the leaf is out of the way on arrival. */
export function approaching(d: Door, w: Omit<Walker, "yaw">): boolean {
  const speed = Math.hypot(w.vx, w.vz);
  if (speed < 0.3) return false;
  const { s, l } = local(d, w);
  const side = l >= 0 ? 1 : -1;
  const closing = -side * dot({ x: w.vx, y: w.vz }, d.normal);
  if (closing < speed * 0.35) return false;
  const reach = 0.65 + closing * 0.55 + (side === d.swing ? 0.7 : 0);
  const away = Math.abs(l);
  if (away > reach) return false;
  // Where they will cross the wall.
  const along = s + (dot({ x: w.vx, y: w.vz }, d.dir) / closing) * away;
  return along > d.gap[0] - 0.35 && along < d.gap[1] + 0.35;
}

/** Nobody stands in the doorway or in the way of the leaf. */
export function canClose(d: Door, w: { x: number; z: number }): boolean {
  const { s, l } = local(d, w);
  const body = 0.32;
  const inGap = s > d.gap[0] - body && s < d.gap[1] + body;
  if (inGap && Math.abs(l) < d.thickness / 2 + body) return false;
  if (!d.swing || l * d.swing < 0) return true;
  return Math.hypot(s - d.hinge, l) > d.gap[1] - d.gap[0] + body;
}

/** Distance to the gap of a door. */
export function doorDistance(d: Door, w: { x: number; z: number }): number {
  const { s, l } = local(d, w);
  const ds = Math.max(d.gap[0] - s, 0, s - d.gap[1]);
  return Math.hypot(ds, l);
}

/** The door in front of the eyes, close enough to reach. */
export function doorInSight(
  doors: readonly Door[],
  w: { x: number; z: number },
  look: { x: number; z: number },
): Door | null {
  let best: Door | null = null;
  let bestScore = 0.75;
  for (const d of doors) {
    if (doorDistance(d, w) > 1.9) continue;
    const g = gapCenter(d);
    const to = { x: g.x - w.x, y: g.y - w.z };
    const len = Math.hypot(to.x, to.y);
    const facing = len < 0.2 ? 0 : (to.x * look.x + to.y * look.z) / len;
    if (facing > bestScore) {
      best = d;
      bestScore = facing;
    }
  }
  return best;
}

/** Doors that open by themselves close again once the walker is this far. */
const CLOSE_BEHIND = 1.7;
/** Seconds to the door under which it is pushed open. */
const PUSH_WITHIN = 0.65;

/**
 * Opens doors for someone walking up to them and closes them behind. A door moved by hand stays
 * as it was left.
 */
export class DoorKeeper {
  private readonly auto = new Set<string>();
  /** To be closed as soon as nobody stands in the way. */
  private readonly waiting = new Set<string>();

  constructor(private readonly doors: readonly Door[]) {}

  /** One frame. `toggles` are doors moved by hand; handled ones are taken out. */
  step(w: Walker, toggles?: Set<string>) {
    const { auto, waiting } = this;
    for (const d of this.doors) {
      const open = doorTarget(d.id) > 0;
      if (toggles?.delete(d.id)) {
        auto.delete(d.id);
        if (!open || waiting.delete(d.id)) moveDoor(d.id, d.wide);
        else waiting.add(d.id);
      } else if (!open && approaching(d, w)) {
        auto.add(d.id);
        // Coming round a corner there is no time for a gentle start: nobody waits at a door.
        const near = doorDistance(d, w) < Math.hypot(w.vx, w.vz) * PUSH_WITHIN;
        moveDoor(d.id, d.wide, near ? "pushed" : undefined);
      } else if (auto.has(d.id) && doorDistance(d, w) > CLOSE_BEHIND) {
        auto.delete(d.id);
        waiting.add(d.id);
      }
      if (waiting.has(d.id) && canClose(d, w)) {
        waiting.delete(d.id);
        moveDoor(d.id, 0);
      }
    }
  }
}

/** The door the walk HUD offers to open or close. */
export const useDoorHint = create<{ near: { id: string; open: boolean } | null }>(() => ({
  near: null,
}));
