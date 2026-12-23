import { stretchedSpec, type FurnitureInstance, type PlacedItem } from "@ev3d/plan-core";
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
