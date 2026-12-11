/** A point on the 2D plan, in meters. */
export interface PlanPoint {
  x: number;
  y: number;
}

/** A point in 3D world space, in meters (+Y up). */
export interface WorldPoint {
  x: number;
  y: number;
  z: number;
}

/** Maps a 2D plan point (x, y) to 3D world space (x, elevation, y). */
export function planToWorld(p: PlanPoint, elevation = 0): WorldPoint {
  return { x: p.x, y: elevation, z: p.y };
}

/** Inverse of {@link planToWorld}: drops the height and maps world z back to plan y. */
export function worldToPlan(p: WorldPoint): PlanPoint {
  return { x: p.x, y: p.z };
}
