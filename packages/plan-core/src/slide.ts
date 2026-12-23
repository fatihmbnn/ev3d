import type { ColliderBox } from "./colliders";
import type { Vec2 } from "./schema";

/** A box that stops somebody walking, seen from above. */
export interface SlideBox {
  x: number;
  y: number;
  /** Half sizes along the box's own axes. */
  hx: number;
  hy: number;
  cos: number;
  sin: number;
}

/** Footprints of the boxes in the way of a body: not the ones above it or low enough to step on. */
export const slideBoxes = (
  boxes: readonly ColliderBox[],
  body: { step: number; height: number },
): SlideBox[] =>
  boxes
    .filter(
      (b) => b.center.y - b.halfExtents.y < body.height && b.center.y + b.halfExtents.y > body.step,
    )
    .map((b) => ({
      x: b.center.x,
      y: b.center.z,
      hx: b.halfExtents.x,
      hy: b.halfExtents.z,
      cos: Math.cos(b.rotationY),
      sin: Math.sin(b.rotationY),
    }));

/** Way out of a box: direction from its nearest point to `p` and the distance (0 inside). */
function away(b: SlideBox, x: number, y: number): { x: number; y: number; d: number } {
  const dx = x - b.x;
  const dy = y - b.y;
  const lx = dx * b.cos - dy * b.sin;
  const ly = dx * b.sin + dy * b.cos;
  const ox = lx - Math.max(-b.hx, Math.min(b.hx, lx));
  const oy = ly - Math.max(-b.hy, Math.min(b.hy, ly));
  const d = Math.hypot(ox, oy);
  return d === 0
    ? { x: 0, y: 0, d }
    : { x: (ox * b.cos + oy * b.sin) / d, y: (oy * b.cos - ox * b.sin) / d, d };
}

const PASSES = 24;
const TOLERANCE = 1e-4;

/** Pushes the point out until it keeps the wanted distance to every box; null where it cannot. */
function pushOut(p: Vec2, near: readonly { box: SlideBox; need: number }[]): Vec2 | null {
  let { x, y } = p;
  for (let i = 0; i < PASSES; i++) {
    let deepest = 0;
    for (const { box, need } of near) {
      const a = away(box, x, y);
      const lack = need - a.d;
      if (lack <= 0) continue;
      deepest = Math.max(deepest, a.d === 0 ? Infinity : lack);
      x += a.x * lack;
      y += a.y * lack;
    }
    if (deepest <= TOLERANCE) return { x, y };
  }
  return null;
}

/**
 * Moves a circle and lets it slide along what it touches; returns where it ends up. Speed is lost
 * only towards the obstacle, so walking along a wall is as even as walking in the open.
 *
 * A circle that already overlaps a box (a door closing on it) is let out at `ease` metres per call
 * instead of jumping; one whose centre is inside a box can walk out of it freely.
 */
export function slideCircle(
  from: Vec2,
  delta: Vec2,
  radius: number,
  boxes: readonly SlideBox[],
  ease = 0.01,
): Vec2 {
  const length = Math.hypot(delta.x, delta.y);
  // Short enough steps that the centre never crosses into a box.
  const steps = Math.max(1, Math.ceil(length / (radius / 2)));
  let p = from;
  for (let i = 0; i < steps; i++) {
    const reach = radius + length / steps;
    const touching = boxes
      .map((box) => ({ box, d: away(box, p.x, p.y).d }))
      .filter(({ d }) => d > 0 && d < reach);
    const to = { x: p.x + delta.x / steps, y: p.y + delta.y / steps };
    const keep = (extra: number) =>
      pushOut(
        to,
        touching.map(({ box, d }) => ({ box, need: Math.min(radius, d + extra) })),
      );
    // Between two boxes with less room than the circle needs there is no way further out.
    const next = keep(ease / steps) ?? keep(0);
    if (!next) return p;
    p = next;
  }
  return p;
}
