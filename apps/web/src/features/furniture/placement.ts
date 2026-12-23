import {
  findFreePose,
  furnishFloor,
  pointInPolygon,
  roomAt,
  floorBounds,
  type Floor,
  type Opening,
  type PlacementContext,
  type Wall,
} from "@ev3d/plan-core";
import { Plane, Raycaster, Vector2, Vector3, type Camera } from "three";
import type { CatalogItem } from "./catalog";
import { newFurnitureId, useFurnitureStore } from "./furnitureStore";

/** What the 3D layer exposes to the HTML panels (catalog click and drop). */
export interface FurnitureBridge {
  catalog: Map<string, CatalogItem>;
  ctx: PlacementContext;
  rooms: Floor["rooms"];
  walls: Wall[];
  openings: Opening[];
  wallHeight: number;
  /** Screen point → floor point (y = 0). */
  toFloor: (clientX: number, clientY: number) => { x: number; z: number } | null;
  /** Floor point under the middle of the view. */
  viewCenter: () => { x: number; z: number } | null;
  canvas: HTMLCanvasElement;
  invalidate: () => void;
}

let bridge: FurnitureBridge | null = null;
/** Catalog clicks and drops made before the 3D layer was ready (models, textures loading). */
let pending: (() => void)[] = [];

export const setFurnitureBridge = (b: FurnitureBridge) => {
  bridge = b;
  const queued = pending;
  pending = [];
  for (const run of queued) run();
};
/** Removes the bridge, unless another layer has already replaced it. */
export const clearFurnitureBridge = (b: FurnitureBridge) => {
  if (bridge === b) bridge = null;
};
export const getFurnitureBridge = () => bridge;

/** MIME type of catalog drags (HTML5 drag and drop from the panel onto the canvas). */
export const CATALOG_DRAG_TYPE = "application/x-ev3d-catalog";

/**
 * Adds a catalog item at a screen point (drop) or at the view centre (click), snapped and moved
 * to the nearest free spot inside the house. Returns the new id, or null when the 3D layer is not
 * ready yet (the request is then queued) or the item is unknown.
 */
export function placeFromCatalog(
  catalogId: string,
  at?: { clientX: number; clientY: number },
): string | null {
  const b = bridge;
  if (!b) {
    // The 3D layer is still loading: place the item as soon as it is ready (at the view
    // centre; the drop point is meaningless once the camera may have moved).
    pending.push(() => placeFromCatalog(catalogId));
    return null;
  }
  const spec = b.catalog.get(catalogId);
  if (!spec) return null;
  const { min, max } = floorBounds({ walls: b.walls, rooms: b.rooms });
  const fallback = { x: (min.x + max.x) / 2, z: (min.y + max.y) / 2 };
  let point = (at ? b.toFloor(at.clientX, at.clientY) : b.viewCenter()) ?? fallback;
  const insideHouse = (p: { x: number; z: number }) =>
    b.rooms.length
      ? b.rooms.some((r) => pointInPolygon({ x: p.x, y: p.z }, r.polygon))
      : p.x > min.x && p.x < max.x && p.z > min.y && p.z < max.y;
  if (!insideHouse(point)) point = fallback;

  const id = newFurnitureId();
  const pose = findFreePose(id, spec, { ...point, rotationY: 0 }, b.ctx, insideHouse);
  useFurnitureStore.getState().add({
    id,
    catalogId,
    position: { x: pose.x, y: pose.y, z: pose.z },
    rotationY: pose.rotationY,
    scale: 1,
    materialOverrides: {},
    roomId: roomAt(pose, b.rooms),
  });
  b.invalidate();
  return id;
}

/**
 * Lays out furniture in every room that has none (one undo step). Returns the number of items
 * added, or null when the 3D layer is not ready.
 */
export function furnishEmptyRooms(): number | null {
  const b = bridge;
  if (!b) return null;
  const store = useFurnitureStore.getState();
  const items = furnishFloor(
    {
      walls: b.walls,
      openings: b.openings,
      rooms: b.rooms,
      furniture: store.history.present,
    },
    [],
    (id) => b.catalog.get(id),
    { fillEmptyRooms: true, wallHeight: b.wallHeight },
  );
  if (items.length) store.addAll(items);
  b.invalidate();
  return items.length;
}

/** Pointer ray → horizontal plane y = h. */
export function rayToPlane(
  clientX: number,
  clientY: number,
  canvas: HTMLElement,
  camera: Camera,
  h: number,
): Vector3 | null {
  const r = canvas.getBoundingClientRect();
  const ndc = new Vector2(
    ((clientX - r.left) / r.width) * 2 - 1,
    -((clientY - r.top) / r.height) * 2 + 1,
  );
  const ray = new Raycaster();
  ray.setFromCamera(ndc, camera);
  return ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -h), new Vector3());
}
