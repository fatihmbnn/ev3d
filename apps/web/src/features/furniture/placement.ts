import {
  findFreePose,
  pointInPolygon,
  roomAt,
  wallBounds,
  type Floor,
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
  /** Screen point → floor point (y = 0). */
  toFloor: (clientX: number, clientY: number) => { x: number; z: number } | null;
  /** Floor point under the middle of the view. */
  viewCenter: () => { x: number; z: number } | null;
  canvas: HTMLCanvasElement;
  invalidate: () => void;
}

let bridge: FurnitureBridge | null = null;
export const setFurnitureBridge = (b: FurnitureBridge | null) => {
  bridge = b;
};
export const getFurnitureBridge = () => bridge;

/** MIME type of catalog drags (HTML5 drag and drop from the panel onto the canvas). */
export const CATALOG_DRAG_TYPE = "application/x-ev3d-catalog";

/**
 * Adds a catalog item at a screen point (drop) or at the view centre (click), snapped and moved
 * to the nearest free spot inside the house. Returns the new id.
 */
export function placeFromCatalog(
  catalogId: string,
  at?: { clientX: number; clientY: number },
): string | null {
  const b = bridge;
  const spec = b?.catalog.get(catalogId);
  if (!b || !spec) return null;
  const { min, max } = wallBounds(b.walls);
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
