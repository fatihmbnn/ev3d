import {
  footprint,
  footprintCorners,
  furnitureObstacles,
  pointInPolygon,
  removeFurniture,
  resolvePose,
  roomAt,
  stretchedSpec,
  updateFurniture,
  wallFaces,
  wrapAngle,
  type FurnitureInstance,
  type FurnitureSpec,
  type Plan,
  type Vec2,
} from "@ev3d/plan-core";
import type { CatalogItem } from "../../furniture/catalog";
import { toPlaced } from "../../furniture/placed";
import { floorOf, type EditResult } from "./commands";

export type SpecById = ReadonlyMap<string, CatalogItem>;

/** Walls need no new normalization when only furniture changes. */
const withFurniture = (plan: Plan, furniture: FurnitureInstance[]): Plan => ({
  ...plan,
  floors: [{ ...floorOf(plan), furniture }, ...plan.floors.slice(1)],
});

/** Drawing order: rugs, then what stands on the floor, on tables, on walls and on the ceiling. */
const LEVEL: Record<FurnitureSpec["placement"], number> = {
  floor: 1,
  on_surface: 2,
  wall: 3,
  ceiling: 4,
};
const levelOf = (spec: FurnitureSpec) =>
  spec.placement === "floor" && spec.dimensions.h < 0.03 ? 0 : LEVEL[spec.placement];

export interface DrawnItem {
  item: FurnitureInstance;
  spec: CatalogItem;
}

/** Known furniture in drawing order. */
export function drawnItems(items: readonly FurnitureInstance[], byId: SpecById): DrawnItem[] {
  return items
    .flatMap((item) => {
      const spec = byId.get(item.catalogId);
      return spec ? [{ item, spec: stretchedSpec(spec, item.stretch) }] : [];
    })
    .sort((a, b) => levelOf(a.spec) - levelOf(b.spec));
}

/** The item under a point. Small things on a table win over the table, and all win over rugs. */
export function furnitureAt(p: Vec2, drawn: readonly DrawnItem[]): string | null {
  let best: { id: string; rank: number } | null = null;
  for (const { item, spec } of drawn) {
    const f = footprint(item.position, item.rotationY, spec, item.scale);
    if (!pointInPolygon(p, footprintCorners(f))) continue;
    // Lamps and wall cabinets hang above; what stands below them is easier to miss.
    const level = levelOf(spec);
    const rank = level === 0 ? 0 : spec.placement === "on_surface" ? 3 : level === 1 ? 2 : 1;
    if (!best || rank >= best.rank) best = { id: item.id, rank };
  }
  return best?.id ?? null;
}

export interface FurnitureMove {
  x?: number;
  z?: number;
  rotationY?: number;
}

/**
 * Puts an item somewhere else, against a wall when it is near one (`snap`). `colliding` tells
 * whether it stands in a wall or in other furniture there.
 */
export function placeFurniture(
  plan: Plan,
  id: string,
  to: FurnitureMove,
  byId: SpecById,
  snap = true,
): EditResult & { colliding: boolean } {
  const floor = floorOf(plan);
  const item = floor.furniture.find((f) => f.id === id);
  const spec = item && byId.get(item.catalogId);
  if (!item || !spec || item.locked) return { plan, warnings: [], colliding: false };
  const pose = resolvePose(
    id,
    stretchedSpec(spec, item.stretch),
    {
      x: to.x ?? item.position.x,
      z: to.z ?? item.position.z,
      rotationY: wrapAngle(to.rotationY ?? item.rotationY),
    },
    {
      faces: wallFaces(floor.walls),
      solids: furnitureObstacles(floor.walls, floor.openings),
      others: toPlaced(floor.furniture, byId),
      wallHeight: plan.settings.defaultWallHeight,
    },
    { snap, scale: item.scale },
  );
  const furniture = updateFurniture(floor.furniture, id, {
    position: { x: pose.x, y: pose.y, z: pose.z },
    rotationY: pose.rotationY,
    roomId: roomAt(pose, floor.rooms),
  });
  return { plan: withFurniture(plan, furniture), warnings: [], colliding: pose.colliding };
}

/** Turns an item in place; it only leaves its spot to stay out of the wall behind it. */
export function turnFurniture(plan: Plan, id: string, by: number, byId: SpecById): EditResult {
  const item = floorOf(plan).furniture.find((f) => f.id === id);
  if (!item) return { plan, warnings: [] };
  const res = placeFurniture(plan, id, { rotationY: item.rotationY + by }, byId, false);
  if (!res.colliding) return res;
  return {
    plan,
    warnings: ["Dönünce duvara ya da başka bir eşyaya giriyor. Önce yerini değiştir."],
  };
}

export function deleteFurniture(plan: Plan, id: string): EditResult {
  const { furniture } = floorOf(plan);
  const next = removeFurniture(furniture, [id]);
  if (next.length === furniture.length) return { plan, warnings: ["Bu eşya kilitli."] };
  return { plan: withFurniture(plan, next), warnings: [] };
}
