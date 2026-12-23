import {
  footprint,
  stretchedSpec,
  wallBehind,
  type FurnitureInstance,
  type PlacedItem,
  type Wall,
} from "@ev3d/plan-core";
import type { CatalogItem } from "./catalog";

/** Furniture with its catalog measurements, for collisions. Unknown items are left out. */
export function toPlaced(
  items: readonly FurnitureInstance[],
  byId: ReadonlyMap<string, CatalogItem>,
): PlacedItem[] {
  const out: PlacedItem[] = [];
  for (const f of items) {
    const spec = byId.get(f.catalogId);
    if (spec)
      out.push({
        id: f.id,
        position: f.position,
        rotationY: f.rotationY,
        scale: f.scale,
        spec: stretchedSpec(spec, f.stretch),
      });
  }
  return out;
}

/** Curtains stand on the floor but belong to the wall of their window. */
const onWall = (spec: CatalogItem) => spec.placement === "wall" || spec.id === "curtain";

/** Wall id by item id for everything that hangs on a wall; `moving` is an item being dragged. */
export function wallMounts(
  items: readonly FurnitureInstance[],
  byId: ReadonlyMap<string, CatalogItem>,
  walls: readonly Wall[],
  moving?: { id: string; x: number; z: number; rotationY: number } | null,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of items) {
    const spec = byId.get(f.catalogId);
    if (!spec || !onWall(spec)) continue;
    const at = moving?.id === f.id ? moving : { ...f.position, rotationY: f.rotationY };
    const wall = walls[wallBehind(footprint(at, at.rotationY, spec, f.scale), walls)];
    if (wall) out.set(f.id, wall.id);
  }
  return out;
}
