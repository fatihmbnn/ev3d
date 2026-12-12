import { describe, expect, it } from "vitest";
import {
  addFurniture,
  baseHeight,
  convexOverlap,
  duplicateFurniture,
  findCollisions,
  findFreePose,
  resolvePose,
  footprint,
  footprintCorners,
  furnitureObstacles,
  removeFurniture,
  rotationFacing,
  snapAngle,
  snapToWalls,
  updateFurniture,
  wallDistances,
  wallFaces,
  wrapAngle,
  type FurnitureSpec,
  type PlacedItem,
} from "./furniture";
import type { FurnitureInstance, Wall } from "./schema";
import { opening } from "./test-utils";

// 4 × 3 m room, walls centred on the outline, 0.2 m thick: inner faces at x 0.1 / 3.9, y 0.1 / 2.9.
const wall = (id: string, ax: number, ay: number, bx: number, by: number): Wall => ({
  id,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  thickness: 0.2,
  height: 2.7,
  kind: "exterior",
});
const walls = [
  wall("s", 0, 0, 4, 0),
  wall("e", 4, 0, 4, 3),
  wall("n", 4, 3, 0, 3),
  wall("w", 0, 3, 0, 0),
];
const sofa: FurnitureSpec = {
  dimensions: { w: 2, d: 0.9, h: 0.8 },
  placement: "floor",
  snapToWall: true,
};
const faces = wallFaces(walls);
const solids = furnitureObstacles(walls, []);
const placed = (
  id: string,
  x: number,
  z: number,
  rotationY = 0,
  spec = sofa,
  y = 0,
): PlacedItem => ({
  id,
  position: { x, y, z },
  rotationY,
  scale: 1,
  spec,
});

describe("footprint", () => {
  it("maps local width to plan x and the front to plan +y at rotation 0", () => {
    const f = footprint({ x: 2, z: 1.5 }, 0, sofa);
    const c = footprintCorners(f);
    expect(Math.min(...c.map((p) => p.x))).toBeCloseTo(1);
    expect(Math.max(...c.map((p) => p.x))).toBeCloseTo(3);
    expect(Math.max(...c.map((p) => p.y))).toBeCloseTo(1.95);
  });

  it("swaps extents after a 90° turn", () => {
    const c = footprintCorners(footprint({ x: 2, z: 1.5 }, Math.PI / 2, sofa));
    expect(Math.max(...c.map((p) => p.x)) - Math.min(...c.map((p) => p.x))).toBeCloseTo(0.9);
    expect(Math.max(...c.map((p) => p.y)) - Math.min(...c.map((p) => p.y))).toBeCloseTo(2);
  });

  it("faces a plan direction", () => {
    const r = rotationFacing({ x: 0, y: -1 });
    expect(Math.abs(r)).toBeCloseTo(Math.PI);
    expect(rotationFacing({ x: 1, y: 0 })).toBeCloseTo(Math.PI / 2);
  });
});

describe("collision", () => {
  it("detects overlapping rotated boxes but allows touching", () => {
    const a = footprintCorners(footprint({ x: 0, z: 0 }, 0, sofa));
    const touching = footprintCorners(footprint({ x: 2, z: 0 }, 0, sofa));
    const overlap = footprintCorners(footprint({ x: 1.5, z: 0.5 }, Math.PI / 4, sofa));
    expect(convexOverlap(a, touching)).toBe(false);
    expect(convexOverlap(a, overlap)).toBe(true);
  });

  it("reports furniture and wall hits", () => {
    const item = placed("a", 2, 1.5);
    expect(findCollisions(item, [placed("b", 2.5, 1.8)], solids).furniture).toEqual(["b"]);
    expect(findCollisions(placed("a", 1.0, 1.5), [], solids).walls).toEqual(["w"]);
    expect(findCollisions(item, [], solids).walls).toEqual([]);
  });

  it("ignores rugs and items at different heights", () => {
    const rug: FurnitureSpec = { dimensions: { w: 2, d: 1.4, h: 0.012 }, placement: "floor" };
    const frame: FurnitureSpec = { dimensions: { w: 0.6, d: 0.03, h: 0.8 }, placement: "wall" };
    const item = placed("a", 2, 1.5);
    expect(findCollisions(item, [placed("rug", 2, 1.5, 0, rug)], solids).furniture).toEqual([]);
    expect(findCollisions(placed("f", 2, 1.5, 0, frame, 1.2), [item], solids).furniture).toEqual(
      [],
    );
    // A wall item does not collide with its wall.
    expect(findCollisions(placed("f", 2, 0.115, 0, frame, 1.2), [], solids).walls).toEqual([]);
  });

  it("lets a lamp stand on a desk", () => {
    const desk: FurnitureSpec = { dimensions: { w: 1.4, d: 0.7, h: 0.75 }, placement: "floor" };
    const lamp: FurnitureSpec = { dimensions: { w: 0.2, d: 0.2, h: 0.5 }, placement: "on_surface" };
    const d = placed("desk", 2, 1.5, 0, desk);
    const y = baseHeight(lamp, { x: 2.2, z: 1.6 }, [d], 2.7);
    expect(y).toBeCloseTo(0.75);
    expect(findCollisions(placed("lamp", 2.2, 1.6, 0, lamp, y), [d], solids).furniture).toEqual([]);
  });
});

describe("wall snap", () => {
  it("puts the back against a wall within 20 cm and turns parallel", () => {
    // Sofa near the north wall (inner face y = 2.9), slightly rotated, facing anywhere.
    const r = snapToWalls({ x: 2, z: 2.35, rotationY: 0.2 }, sofa, faces)!;
    expect(r.walls).toEqual(["n"]);
    expect(r.z).toBeCloseTo(2.9 - 0.45);
    // Front faces the room (−y on the plan).
    expect(Math.abs(r.rotationY)).toBeCloseTo(Math.PI);
  });

  it("does not snap when farther than 20 cm", () => {
    expect(snapToWalls({ x: 2, z: 1.5, rotationY: 0 }, sofa, faces)).toBeNull();
  });

  it("snaps to both walls in a corner", () => {
    const r = snapToWalls({ x: 1.2, z: 0.62, rotationY: 0 }, sofa, faces)!;
    expect(r.walls).toEqual(["s", "w"]);
    expect(r.z).toBeCloseTo(0.1 + 0.45);
    expect(r.x).toBeCloseTo(0.1 + 1);
    expect(r.rotationY).toBeCloseTo(0);
  });

  it("keeps the current facing in a corner where both walls are in range", () => {
    const fridge: FurnitureSpec = {
      dimensions: { w: 0.7, d: 0.7, h: 1.85 },
      placement: "floor",
      snapToWall: true,
    };
    // Facing west, in the north-east corner: back to the east wall.
    const r = snapToWalls({ x: 3.55, z: 2.55, rotationY: -Math.PI / 2 }, fridge, faces)!;
    expect(r.walls[0]).toBe("e");
    expect(r.rotationY).toBeCloseTo(-Math.PI / 2);
    // Front towards −y: the north wall is behind it.
    const s = snapToWalls({ x: 3.55, z: 2.55, rotationY: Math.PI }, fridge, faces)!;
    expect(s.walls[0]).toBe("n");
  });

  it("slides wall items onto the nearest face", () => {
    const frame: FurnitureSpec = { dimensions: { w: 0.6, d: 0.03, h: 0.8 }, placement: "wall" };
    const r = snapToWalls({ x: 3.2, z: 1.5, rotationY: 0 }, frame, faces)!;
    expect(r.walls).toEqual(["e"]);
    expect(r.x).toBeCloseTo(3.9 - 0.015);
    expect(r.rotationY).toBeCloseTo(-Math.PI / 2);
  });
});

describe("angles and heights", () => {
  it("snaps to 15° steps and wraps", () => {
    expect(snapAngle((20 * Math.PI) / 180)).toBeCloseTo((15 * Math.PI) / 180);
    expect(snapAngle((8 * Math.PI) / 180)).toBeCloseTo((15 * Math.PI) / 180);
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(Math.PI);
    expect(wrapAngle(-Math.PI / 2 - 2 * Math.PI)).toBeCloseTo(-Math.PI / 2);
  });

  it("hangs ceiling items from the ceiling and mounts wall items", () => {
    const lamp: FurnitureSpec = { dimensions: { w: 0.4, d: 0.4, h: 0.9 }, placement: "ceiling" };
    const frame: FurnitureSpec = {
      dimensions: { w: 0.6, d: 0.03, h: 0.8 },
      placement: "wall",
      mountHeight: 1.3,
    };
    expect(baseHeight(lamp, { x: 0, z: 0 }, [], 2.7)).toBeCloseTo(1.8);
    expect(baseHeight(frame, { x: 0, z: 0 }, [], 2.7)).toBeCloseTo(1.3);
    expect(baseHeight(sofa, { x: 0, z: 0 }, [], 2.7)).toBe(0);
  });
});

describe("distances", () => {
  it("measures each side to the walls", () => {
    const lines = wallDistances(footprint({ x: 2, z: 1.5 }, 0, sofa), solids);
    const by = Object.fromEntries(lines.map((l) => [l.side, l.distance]));
    expect(by.left).toBeCloseTo(0.9);
    expect(by.right).toBeCloseTo(0.9);
    expect(by.front).toBeCloseTo(2.9 - 1.95);
    expect(by.back).toBeCloseTo(1.05 - 0.1);
  });

  it("looks through a door opening", () => {
    const door = opening("d", "w", 1.5, 0.9, 2.1);
    const withDoor = furnitureObstacles(walls, [door]);
    const lines = wallDistances(footprint({ x: 2, z: 1.5 }, 0, sofa), withDoor);
    expect(lines.find((l) => l.side === "left")).toBeUndefined();
  });
});

describe("commands", () => {
  const base: FurnitureInstance = {
    id: "a",
    catalogId: "sofa_01",
    position: { x: 1, y: 0, z: 1 },
    rotationY: 0,
    scale: 1,
    materialOverrides: {},
  };

  it("adds, updates and removes", () => {
    let list = addFurniture([], base);
    list = updateFurniture(list, "a", { position: { x: 2, y: 0, z: 1 } });
    expect(list[0]!.position.x).toBe(2);
    expect(removeFurniture(list, ["a"])).toEqual([]);
  });

  it("keeps locked items in place but allows materials and unlocking", () => {
    let list: FurnitureInstance[] = [{ ...base, locked: true }];
    list = updateFurniture(list, "a", { position: { x: 9, y: 0, z: 9 } });
    expect(list[0]!.position.x).toBe(1);
    list = updateFurniture(list, "a", { materialOverrides: { ana: "kumas_gri" } });
    expect(list[0]!.materialOverrides).toEqual({ ana: "kumas_gri" });
    expect(removeFurniture(list, ["a"])).toHaveLength(1);
    list = updateFurniture(list, "a", { locked: false });
    expect(removeFurniture(list, ["a"])).toEqual([]);
  });

  it("duplicates beside the original, unlocked", () => {
    const list = duplicateFurniture([{ ...base, locked: true }], "a", "b", undefined, 2);
    expect(list).toHaveLength(2);
    expect(list[1]!.position.x).toBeCloseTo(3.1);
    expect(list[1]!.locked).toBeUndefined();
  });
});

describe("placement pipeline", () => {
  const ctx = { faces, solids, others: [] as PlacedItem[], wallHeight: 2.7 };

  it("snaps and flags collisions", () => {
    const r = resolvePose("x", sofa, { x: 2, z: 2.4, rotationY: 0 }, ctx);
    expect(r.snappedWalls).toEqual(["n"]);
    expect(r.colliding).toBe(false);
    const hit = resolvePose(
      "x",
      sofa,
      { x: 2, z: 1.5, rotationY: 0 },
      {
        ...ctx,
        others: [placed("b", 2, 1.5)],
      },
    );
    expect(hit.colliding).toBe(true);
    // The moving item never collides with itself.
    expect(
      resolvePose(
        "b",
        sofa,
        { x: 2, z: 1.5, rotationY: 0 },
        { ...ctx, others: [placed("b", 2, 1.5)] },
      ).colliding,
    ).toBe(false);
  });

  it("finds a free spot next to existing furniture", () => {
    const others = [placed("b", 2, 1.5)];
    const inRoom = (p: { x: number; z: number }) => p.x > 0 && p.x < 4 && p.z > 0 && p.z < 3;
    const r = findFreePose("x", sofa, { x: 2, z: 1.5, rotationY: 0 }, { ...ctx, others }, inRoom);
    expect(r.colliding).toBe(false);
    expect(inRoom(r)).toBe(true);
  });
});
