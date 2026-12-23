import type { Wall } from "@ev3d/plan-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogItem } from "./catalog";
import { useFurnitureStore } from "./furnitureStore";
import {
  clearFurnitureBridge,
  getFurnitureBridge,
  placeFromCatalog,
  setFurnitureBridge,
  type FurnitureBridge,
} from "./placement";

const chair: CatalogItem = {
  id: "chair",
  name: "Sandalye",
  category: "masa",
  tags: [],
  model: "/assets/furniture/chair.glb",
  thumbnail: "/assets/furniture/thumbs/chair.webp",
  dimensions: { w: 0.5, d: 0.5, h: 0.9 },
  placement: "floor",
  snapToWall: false,
  materialSlots: {},
  triangles: 100,
  bytes: 1000,
  license: "CC0",
  source: "test",
  authors: [],
};

const wall = (id: string, ax: number, ay: number, bx: number, by: number): Wall => ({
  id,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  thickness: 0.2,
  height: 2.7,
  kind: "exterior",
});
const walls = [
  wall("n", 0, 0, 4, 0),
  wall("e", 4, 0, 4, 4),
  wall("s", 4, 4, 0, 4),
  wall("w", 0, 4, 0, 0),
];

const makeBridge = (): FurnitureBridge => ({
  catalog: new Map([[chair.id, chair]]),
  ctx: { faces: [], solids: [], others: [], wallHeight: 2.7 },
  rooms: [],
  openings: [],
  wallHeight: 2.7,
  walls,
  toFloor: () => ({ x: 2, z: 2 }),
  viewCenter: () => ({ x: 2, z: 2 }),
  canvas: {} as HTMLCanvasElement,
  invalidate: vi.fn(),
});

describe("placeFromCatalog", () => {
  beforeEach(() => {
    const current = getFurnitureBridge();
    if (current) clearFurnitureBridge(current);
    useFurnitureStore.getState().load([]);
  });

  it("queues a click made before the 3D layer is ready and places it once it is", () => {
    expect(placeFromCatalog("chair")).toBeNull();
    expect(useFurnitureStore.getState().history.present).toHaveLength(0);
    setFurnitureBridge(makeBridge());
    const items = useFurnitureStore.getState().history.present;
    expect(items.map((f) => f.catalogId)).toEqual(["chair"]);
    expect(items[0]!.position.x).toBeCloseTo(2);
  });

  it("keeps a newer layer's bridge when an older layer unmounts", () => {
    const older = makeBridge();
    const newer = makeBridge();
    setFurnitureBridge(older);
    setFurnitureBridge(newer);
    clearFurnitureBridge(older);
    expect(getFurnitureBridge()).toBe(newer);
    expect(placeFromCatalog("chair")).not.toBeNull();
  });
});
