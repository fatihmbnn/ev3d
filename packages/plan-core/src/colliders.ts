import { buildWallSolids } from "./geometry";
import type { Opening, Wall } from "./schema";
import { add, dot, scale, sub } from "./vec";

/** Oriented box in world space (meters, +Y up), rotated about Y only. */
export interface ColliderBox {
  center: { x: number; y: number; z: number };
  halfExtents: { x: number; y: number; z: number };
  /** Rotation about +Y in radians (three.js convention). */
  rotationY: number;
}

/**
 * Simplified box colliders for walls: one box per solid wall piece (jambs, sills, lintels),
 * spanning the piece's mitered footprint along the wall axis. Openings stay free, so doors and
 * passages are walkable.
 */
export function wallColliderBoxes(
  walls: readonly Wall[],
  openings: readonly Opening[],
): ColliderBox[] {
  return buildWallSolids(walls, openings).map(({ wall, dir, normal, polygon, y0, y1 }) => {
    const s = polygon.map((p) => dot(sub(p, wall.a), dir));
    const l = polygon.map((p) => dot(sub(p, wall.a), normal));
    const s0 = Math.min(...s);
    const s1 = Math.max(...s);
    const l0 = Math.min(...l);
    const l1 = Math.max(...l);
    const c = add(add(wall.a, scale(dir, (s0 + s1) / 2)), scale(normal, (l0 + l1) / 2));
    return {
      center: { x: c.x, y: (y0 + y1) / 2, z: c.y },
      halfExtents: { x: (s1 - s0) / 2, y: (y1 - y0) / 2, z: (l1 - l0) / 2 },
      // Local +X maps to world (dir.x, 0, dir.y): rotating +X by θ about Y gives (cos θ, 0, −sin θ).
      rotationY: Math.atan2(-dir.y, dir.x),
    };
  });
}

/** True when the world point (x, y, z) lies inside the box. */
export function boxContains(box: ColliderBox, p: { x: number; y: number; z: number }): boolean {
  const dx = p.x - box.center.x;
  const dz = p.z - box.center.z;
  const cos = Math.cos(box.rotationY);
  const sin = Math.sin(box.rotationY);
  // Inverse rotation into box space.
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  return (
    Math.abs(lx) <= box.halfExtents.x + 1e-9 &&
    Math.abs(p.y - box.center.y) <= box.halfExtents.y + 1e-9 &&
    Math.abs(lz) <= box.halfExtents.z + 1e-9
  );
}
