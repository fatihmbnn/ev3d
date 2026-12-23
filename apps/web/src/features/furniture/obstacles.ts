import {
  footprint,
  footprintCorners,
  keepRoomsReachable,
  walkObstacles,
  type Floor,
  type Vec2,
  type WalkObstacle,
} from "@ev3d/plan-core";
import { catalogNow } from "./catalog";
import { useFurnitureStore } from "./furnitureStore";
import { toPlaced } from "./placed";

function placedNow() {
  const catalog = catalogNow();
  if (!catalog) return [];
  const byId = new Map(catalog.items.map((i) => [i.id, i]));
  return toPlaced(useFurnitureStore.getState().history.present, byId);
}

/** Furniture somebody walking bumps into, without the pieces that would lock them out of a room. */
export const walkingObstacles = (floor: Floor): WalkObstacle[] =>
  keepRoomsReachable(floor, walkObstacles(placedNow(), floor));

/**
 * Places nobody starts a walk at: in furniture or with the head in a hanging lamp. `lampRoom`
 * (metres) keeps further away from the lamps, which fill the view of somebody next to them.
 */
export function occupiedPlaces(floor: Floor, lampRoom = 0): Vec2[][] {
  const items = placedNow();
  const lamps = items.filter((i) => i.spec.placement === "ceiling" && i.position.y < 2.1);
  return [
    ...walkObstacles(items, floor).map((o) => o.polygon),
    ...lamps.map((i) =>
      footprintCorners(footprint(i.position, i.rotationY, i.spec, i.scale), -lampRoom),
    ),
  ];
}
