import { buildWallSolids, pointInPolygon, type WallSolid } from "./geometry";
import type { FurnitureInstance, Opening, Room, Wall } from "./schema";
import type { Vec2 } from "./schema";
import { add, dot, normalize, perp, scale, sub } from "./vec";

/*
 * Furniture placement math. 3D position (x, y, z) sits on plan point (x, z); y is the height of
 * the item's base. rotationY turns about +Y (three.js): local +X (width) maps to plan
 * (cos θ, −sin θ) and local +Z (depth, the front) to plan (sin θ, cos θ).
 */

export type Placement = "floor" | "wall" | "ceiling" | "on_surface";

export interface FurnitureSpec {
  dimensions: { w: number; d: number; h: number };
  placement: Placement;
  snapToWall?: boolean;
  /** Base height of wall-mounted items (m). */
  mountHeight?: number;
}

/** Spec of an instance whose width is stretched (`FurnitureInstance.stretch`). */
export const stretchedSpec = <S extends FurnitureSpec>(spec: S, stretch = 1): S =>
  stretch === 1
    ? spec
    : { ...spec, dimensions: { ...spec.dimensions, w: spec.dimensions.w * stretch } };

export interface Footprint {
  center: Vec2;
  /** Unit width axis (local +X) and front axis (local +Z) on the plan. */
  u: Vec2;
  v: Vec2;
  halfW: number;
  halfD: number;
}

export const WALL_SNAP_DISTANCE = 0.2;
/** Items thinner than this (rugs) never collide. */
export const FLAT_ITEM_HEIGHT = 0.03;
const TOUCH = 0.005;

export const axesOf = (rotationY: number): { u: Vec2; v: Vec2 } => ({
  u: { x: Math.cos(rotationY), y: -Math.sin(rotationY) },
  v: { x: Math.sin(rotationY), y: Math.cos(rotationY) },
});

/** Rotation whose front (local +Z) points along the plan direction `front`. */
export const rotationFacing = (front: Vec2): number => Math.atan2(front.x, front.y);

export function footprint(
  position: { x: number; z: number },
  rotationY: number,
  spec: FurnitureSpec,
  scaleFactor = 1,
): Footprint {
  const { u, v } = axesOf(rotationY);
  return {
    center: { x: position.x, y: position.z },
    u,
    v,
    halfW: (spec.dimensions.w * scaleFactor) / 2,
    halfD: (spec.dimensions.d * scaleFactor) / 2,
  };
}

export function footprintCorners(f: Footprint, inset = 0): Vec2[] {
  const w = Math.max(f.halfW - inset, 0);
  const d = Math.max(f.halfD - inset, 0);
  const c = f.center;
  const at = (sw: number, sd: number) => add(add(c, scale(f.u, sw * w)), scale(f.v, sd * d));
  return [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
}

// ---------------------------------------------------------------------------
// Collision (separating axis theorem on convex polygons)
// ---------------------------------------------------------------------------

function projectOnto(poly: readonly Vec2[], axis: Vec2): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of poly) {
    const t = dot(p, axis);
    lo = Math.min(lo, t);
    hi = Math.max(hi, t);
  }
  return [lo, hi];
}

/** True when two convex polygons overlap by more than `tolerance` (touching is allowed). */
export function convexOverlap(a: readonly Vec2[], b: readonly Vec2[], tolerance = TOUCH): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const e = sub(poly[(i + 1) % poly.length]!, poly[i]!);
      if (Math.hypot(e.x, e.y) < 1e-9) continue;
      const axis = normalize(perp(e));
      const [a0, a1] = projectOnto(a, axis);
      const [b0, b1] = projectOnto(b, axis);
      if (a1 - b0 <= tolerance || b1 - a0 <= tolerance) return false;
    }
  }
  return true;
}

export interface PlacedItem {
  id: string;
  position: { x: number; y: number; z: number };
  rotationY: number;
  scale: number;
  spec: FurnitureSpec;
}

const heightOf = (item: PlacedItem) => item.spec.dimensions.h * item.scale;

const rangesOverlap = (a0: number, a1: number, b0: number, b1: number) =>
  Math.min(a1, b1) - Math.max(a0, b0) > TOUCH;

/**
 * Ids of the furniture and walls the item intersects. Rugs never collide; wall and ceiling
 * items do not collide with the wall they hang on. Vertical ranges must overlap too, so a
 * picture above a sofa or a lamp on a desk is fine.
 */
export function findCollisions(
  item: PlacedItem,
  others: readonly PlacedItem[],
  solids: readonly WallSolid[],
): { furniture: string[]; walls: string[] } {
  const result = { furniture: [] as string[], walls: [] as string[] };
  const h = heightOf(item);
  if (h < FLAT_ITEM_HEIGHT) return result;
  const poly = footprintCorners(footprint(item.position, item.rotationY, item.spec, item.scale));
  const y0 = item.position.y;
  const y1 = y0 + h;
  for (const o of others) {
    if (o.id === item.id || heightOf(o) < FLAT_ITEM_HEIGHT) continue;
    if (!rangesOverlap(y0, y1, o.position.y, o.position.y + heightOf(o))) continue;
    const other = footprintCorners(footprint(o.position, o.rotationY, o.spec, o.scale));
    if (convexOverlap(poly, other)) result.furniture.push(o.id);
  }
  if (item.spec.placement === "floor" || item.spec.placement === "on_surface") {
    for (const s of solids) {
      if (!rangesOverlap(y0, y1, s.y0, s.y1)) continue;
      if (convexOverlap(poly, s.polygon, 0.01) && !result.walls.includes(s.wall.id))
        result.walls.push(s.wall.id);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Wall faces and snapping
// ---------------------------------------------------------------------------

export interface WallFace {
  wallId: string;
  /** A point on the face line, the face direction and its outward (room-side) normal. */
  origin: Vec2;
  dir: Vec2;
  normal: Vec2;
  /** Extent along `dir` measured from `origin`. */
  s0: number;
  s1: number;
}

/** Both side faces of every wall, offset by half the thickness. */
export function wallFaces(walls: readonly Wall[]): WallFace[] {
  const faces: WallFace[] = [];
  for (const w of walls) {
    const d = sub(w.b, w.a);
    const len = Math.hypot(d.x, d.y);
    if (len < 1e-6) continue;
    const dir = scale(d, 1 / len);
    const n = perp(dir);
    for (const side of [1, -1]) {
      const normal = scale(n, side);
      faces.push({
        wallId: w.id,
        origin: add(w.a, scale(normal, w.thickness / 2)),
        dir,
        normal,
        s0: -w.thickness / 2,
        s1: len + w.thickness / 2,
      });
    }
  }
  return faces;
}

export interface Pose {
  x: number;
  z: number;
  rotationY: number;
}

export interface SnapResult extends Pose {
  /** Walls the item now touches (back first, then side for corners). */
  walls: string[];
}

/** Half extent of the footprint along a plan direction. */
const extentAlong = (f: Footprint, n: Vec2) =>
  Math.abs(dot(f.u, n)) * f.halfW + Math.abs(dot(f.v, n)) * f.halfD;

/**
 * Wall snap (doc §9): within `threshold` of a wall face the item turns parallel with its back
 * against the face; near a corner it also slides against the perpendicular face. Wall-mounted
 * items always snap to the nearest face within `wallItemRange`.
 */
export function snapToWalls(
  pose: Pose,
  spec: FurnitureSpec,
  faces: readonly WallFace[],
  options: { threshold?: number; wallItemRange?: number; scale?: number } = {},
): SnapResult | null {
  const threshold = options.threshold ?? WALL_SNAP_DISTANCE;
  const range = spec.placement === "wall" ? (options.wallItemRange ?? 1.5) : threshold;
  const k = options.scale ?? 1;
  const halfD = (spec.dimensions.d * k) / 2;
  const halfW = (spec.dimensions.w * k) / 2;
  const c: Vec2 = { x: pose.x, y: pose.z };
  const current = footprint({ x: pose.x, z: pose.z }, pose.rotationY, spec, k);

  // In a corner both walls may be within the snap distance: prefer the one the item already
  // (±45°) backs onto; otherwise the nearest.
  let best: { face: WallFace; gap: number; aligned: boolean } | null = null;
  for (const face of faces) {
    const h = dot(sub(c, face.origin), face.normal);
    if (h < -0.05) continue; // behind the face
    const s = dot(sub(c, face.origin), face.dir);
    if (s < face.s0 - 0.05 || s > face.s1 + 0.05) continue;
    // Gap between the face and the item's nearest side (current orientation).
    const gap = h - extentAlong(current, face.normal);
    if (Math.abs(gap) > range) continue;
    const aligned =
      Math.abs(gap) <= threshold &&
      Math.abs(wrapAngle(rotationFacing(face.normal) - pose.rotationY)) < Math.PI / 4 + 1e-6;
    if (
      !best ||
      (aligned && !best.aligned) ||
      (aligned === best.aligned && Math.abs(gap) < Math.abs(best.gap))
    )
      best = { face, gap, aligned };
  }
  if (!best) return null;

  const { face } = best;
  const rotationY = rotationFacing(face.normal);
  const s = Math.min(
    Math.max(dot(sub(c, face.origin), face.dir), face.s0 + halfW),
    face.s1 - halfW,
  );
  let center = add(add(face.origin, scale(face.dir, s)), scale(face.normal, halfD));
  const walls = [face.wallId];

  // Corner: a perpendicular face beside the item.
  let side: { face: WallFace; gap: number } | null = null;
  for (const f of faces) {
    if (f.wallId === face.wallId || Math.abs(dot(f.normal, face.dir)) < 0.95) continue;
    const h = dot(sub(center, f.origin), f.normal);
    if (h < -0.05) continue;
    const along = dot(sub(center, f.origin), f.dir);
    if (along < f.s0 - halfD - 0.05 || along > f.s1 + halfD + 0.05) continue;
    const gap = h - halfW;
    if (Math.abs(gap) > threshold) continue;
    if (!side || Math.abs(gap) < Math.abs(side.gap)) side = { face: f, gap };
  }
  if (side) {
    center = sub(center, scale(side.face.normal, side.gap));
    walls.push(side.face.wallId);
  }
  return { x: center.x, z: center.y, rotationY, walls };
}

// ---------------------------------------------------------------------------
// Heights, rotation, rooms
// ---------------------------------------------------------------------------

/** Base height for a placement: floor 0, ceiling items hang from the ceiling, wall items mount. */
export function baseHeight(
  spec: FurnitureSpec,
  point: { x: number; z: number },
  others: readonly PlacedItem[],
  wallHeight: number,
  scaleFactor = 1,
): number {
  switch (spec.placement) {
    case "ceiling":
      return wallHeight - spec.dimensions.h * scaleFactor;
    case "wall":
      return spec.mountHeight ?? 1.2;
    case "on_surface": {
      let top = 0;
      const p = { x: point.x, y: point.z };
      for (const o of others) {
        if (o.spec.placement !== "floor" || heightOf(o) < FLAT_ITEM_HEIGHT) continue;
        const f = footprintCorners(footprint(o.position, o.rotationY, o.spec, o.scale));
        if (pointInPolygon(p, f)) top = Math.max(top, o.position.y + heightOf(o));
      }
      return top;
    }
    default:
      return 0;
  }
}

/** Wraps an angle into (−π, π]. */
export function wrapAngle(a: number): number {
  const t = (((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return t === 0 ? Math.PI : t - Math.PI;
}

/** Rounds to the nearest step (15° by default). */
export const snapAngle = (a: number, step = Math.PI / 12): number =>
  wrapAngle(Math.round(a / step) * step);

export function roomAt(
  point: { x: number; z: number },
  rooms: readonly Room[],
): string | undefined {
  const p = { x: point.x, y: point.z };
  return rooms.find((r) => pointInPolygon(p, r.polygon))?.id;
}

// ---------------------------------------------------------------------------
// Distance helpers
// ---------------------------------------------------------------------------

export interface DistanceLine {
  /** Side of the item: front, back, left or right. */
  side: "front" | "back" | "left" | "right";
  from: Vec2;
  to: Vec2;
  distance: number;
}

function raySegment(o: Vec2, d: Vec2, a: Vec2, b: Vec2): number | null {
  const e = sub(b, a);
  const den = d.x * e.y - d.y * e.x;
  if (Math.abs(den) < 1e-12) return null;
  const w = sub(a, o);
  const t = (w.x * e.y - w.y * e.x) / den;
  const s = (w.x * d.y - w.y * d.x) / den;
  return t >= -1e-9 && s >= -1e-9 && s <= 1 + 1e-9 ? t : null;
}

/**
 * Distance from each side of the item to the nearest wall straight ahead, at floor level
 * (door openings let the ray through). Lines longer than `maxDistance` are dropped.
 */
export function wallDistances(
  f: Footprint,
  solids: readonly WallSolid[],
  maxDistance = 5,
): DistanceLine[] {
  const floorSolids = solids.filter((s) => s.y0 < 0.5);
  const sides: Array<[DistanceLine["side"], Vec2, number]> = [
    ["front", f.v, f.halfD],
    ["back", scale(f.v, -1), f.halfD],
    ["right", f.u, f.halfW],
    ["left", scale(f.u, -1), f.halfW],
  ];
  const lines: DistanceLine[] = [];
  for (const [side, dir, half] of sides) {
    const from = add(f.center, scale(dir, half));
    let best = Infinity;
    for (const s of floorSolids) {
      const poly = s.polygon;
      for (let i = 0; i < poly.length; i++) {
        const t = raySegment(from, dir, poly[i]!, poly[(i + 1) % poly.length]!);
        if (t !== null && t < best) best = t;
      }
    }
    if (best <= maxDistance) {
      lines.push({ side, from, to: add(from, scale(dir, best)), distance: best });
    }
  }
  return lines;
}

/** Wall solids for collision and distance queries. */
export const furnitureObstacles = (walls: readonly Wall[], openings: readonly Opening[]) =>
  buildWallSolids(walls, openings);

// ---------------------------------------------------------------------------
// Commands (pure, return new arrays)
// ---------------------------------------------------------------------------

export type FurniturePatch = Partial<Omit<FurnitureInstance, "id">>;

export const addFurniture = (
  list: readonly FurnitureInstance[],
  item: FurnitureInstance,
): FurnitureInstance[] => [...list, item];

/** Applies a patch; locked items only accept unlocking and material changes. */
export function updateFurniture(
  list: readonly FurnitureInstance[],
  id: string,
  patch: FurniturePatch,
): FurnitureInstance[] {
  return list.map((f) => {
    if (f.id !== id) return f;
    if (f.locked && patch.locked !== false) {
      const { materialOverrides, locked } = patch;
      if (!materialOverrides && locked === undefined) return f;
      return {
        ...f,
        ...(materialOverrides ? { materialOverrides } : {}),
        ...(locked !== undefined ? { locked } : {}),
      };
    }
    return { ...f, ...patch };
  });
}

export const removeFurniture = (
  list: readonly FurnitureInstance[],
  ids: readonly string[],
): FurnitureInstance[] => list.filter((f) => !ids.includes(f.id) || f.locked);

/** Copy shifted along the item's width axis (or the given offset). */
export function duplicateFurniture(
  list: readonly FurnitureInstance[],
  id: string,
  newId: string,
  offset?: { x: number; z: number },
  width = 0.5,
): FurnitureInstance[] {
  const src = list.find((f) => f.id === id);
  if (!src) return [...list];
  const { u } = axesOf(src.rotationY);
  const step = offset ?? { x: u.x * (width + 0.1), z: u.y * (width + 0.1) };
  const copy: FurnitureInstance = {
    ...src,
    id: newId,
    position: { ...src.position, x: src.position.x + step.x, z: src.position.z + step.z },
    materialOverrides: { ...src.materialOverrides },
    locked: undefined,
  };
  return [...list, copy];
}

// ---------------------------------------------------------------------------
// Placement pipeline: snap → height → collisions
// ---------------------------------------------------------------------------

export interface PlacementContext {
  faces: readonly WallFace[];
  solids: readonly WallSolid[];
  /** Other furniture (the moving item is skipped by id). */
  others: readonly PlacedItem[];
  wallHeight: number;
}

export interface ResolvedPose {
  x: number;
  y: number;
  z: number;
  rotationY: number;
  colliding: boolean;
  snappedWalls: string[];
}

/** Applies wall snap (for snapToWall and wall items), the placement height and collision test. */
export function resolvePose(
  id: string,
  spec: FurnitureSpec,
  pose: Pose,
  ctx: PlacementContext,
  options: { snap?: boolean; scale?: number } = {},
): ResolvedPose {
  const k = options.scale ?? 1;
  let { x, z, rotationY } = pose;
  let snappedWalls: string[] = [];
  if (options.snap !== false && (spec.snapToWall || spec.placement === "wall")) {
    const s = snapToWalls(pose, spec, ctx.faces, { scale: k });
    if (s) ({ x, z, rotationY, walls: snappedWalls } = s);
  }
  const others = ctx.others.filter((o) => o.id !== id);
  const y = baseHeight(spec, { x, z }, others, ctx.wallHeight, k);
  const item: PlacedItem = { id, position: { x, y, z }, rotationY, scale: k, spec };
  const hits = findCollisions(item, others, ctx.solids);
  return {
    x,
    y,
    z,
    rotationY,
    snappedWalls,
    colliding: hits.furniture.length > 0 || hits.walls.length > 0,
  };
}

/**
 * Nearest collision-free pose around `pose` (rings of 25 cm up to `radius`), for new items.
 * Falls back to the resolved pose itself when the area is full.
 */
export function findFreePose(
  id: string,
  spec: FurnitureSpec,
  pose: Pose,
  ctx: PlacementContext,
  inside: (p: { x: number; z: number }) => boolean = () => true,
  radius = 2.5,
): ResolvedPose {
  const first = resolvePose(id, spec, pose, ctx);
  if (!first.colliding && inside(first)) return first;
  for (let r = 0.25; r <= radius + 1e-9; r += 0.25) {
    const n = Math.max(8, Math.round((2 * Math.PI * r) / 0.25));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      const p = {
        x: pose.x + r * Math.cos(a),
        z: pose.z + r * Math.sin(a),
        rotationY: pose.rotationY,
      };
      if (!inside(p)) continue;
      const res = resolvePose(id, spec, p, ctx);
      if (!res.colliding && inside(res)) return res;
    }
  }
  return first;
}
