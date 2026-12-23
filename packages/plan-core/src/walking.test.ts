import { describe, expect, it } from "vitest";
import { boxContains } from "./colliders";
import type { PlacedItem, Placement } from "./furniture";
import { pointInPolygon } from "./geometry";
import { opening, wall } from "./test-utils";
import { keepRoomsReachable, standingSpot, walkObstacles } from "./walking";

const item = (
  id: string,
  x: number,
  z: number,
  dims: [number, number, number],
  rotationY = 0,
  placement: Placement = "floor",
): PlacedItem => ({
  id,
  position: { x, y: 0, z },
  rotationY,
  scale: 1,
  spec: { dimensions: { w: dims[0], d: dims[1], h: dims[2] }, placement },
});
const empty = { walls: [], openings: [] };

describe("walkObstacles", () => {
  it("keeps standing furniture and drops rugs, curtains and hanging items", () => {
    const ids = walkObstacles(
      [
        item("sofa", 2, 2, [2, 0.9, 0.8]),
        item("rug", 2, 2, [2, 1.4, 0.01]),
        item("curtain", 2, 2, [0.5, 0.08, 2.5]),
        item("lamp", 2, 2, [0.4, 0.4, 0.9], 0, "ceiling"),
        item("cupboard", 2, 2, [0.6, 0.4, 0.7], 0, "wall"),
      ],
      empty,
    ).map((o) => o.id);
    expect(ids).toEqual(["sofa"]);
  });

  it("turns the box with the item", () => {
    const [o] = walkObstacles([item("sofa", 2, 2, [2, 0.8, 0.8], Math.PI / 2)], empty);
    expect(boxContains(o!.box, { x: 2, y: 0.4, z: 2.9 })).toBe(true);
    expect(boxContains(o!.box, { x: 2.9, y: 0.4, z: 2 })).toBe(false);
    expect(pointInPolygon({ x: 2, y: 2.9 }, o!.polygon)).toBe(true);
  });

  it("never blocks a doorway", () => {
    const floor = {
      walls: [wall("w", 0, 0, 6, 0)],
      openings: [opening("d", "w", 3, 0.9, 2.1)],
    };
    const at = (z: number, x = 3) => walkObstacles([item("a", x, z, [0.6, 0.6, 0.8])], floor);
    expect(at(0.5)).toHaveLength(0);
    expect(at(-0.5)).toHaveLength(0);
    expect(at(1.2)).toHaveLength(1);
    expect(at(0.5, 5)).toHaveLength(1);
  });
});

describe("keepRoomsReachable", () => {
  // A 4 × 6 m room with a door in the short wall at the top.
  const walls = [
    wall("n", 0, 0, 4, 0),
    wall("e", 4, 0, 4, 6),
    wall("s", 4, 6, 0, 6),
    wall("w", 0, 6, 0, 0),
  ];
  const floor = {
    walls,
    openings: [opening("d", "n", 2, 0.9, 2.1)],
    rooms: [
      {
        id: "r",
        name: "Oda",
        type: "living" as const,
        polygon: walls.map((w) => w.a),
        floorMaterial: "x",
        wallMaterial: "x",
      },
    ],
  };
  const ids = (items: PlacedItem[]) =>
    keepRoomsReachable(floor, walkObstacles(items, floor)).map((o) => o.id);

  it("leaves furniture alone when there is a way round it", () => {
    expect(ids([item("table", 2, 3, [1.6, 0.9, 0.75])])).toEqual(["table"]);
  });

  it("lets people past the chair, not through the table", () => {
    const table = item("table", 1.5, 2, [2.7, 0.9, 0.75]);
    const chair = item("chair", 3.3, 2, [0.45, 0.45, 0.8]);
    expect(ids([table, chair])).toEqual(["table"]);
  });

  it("opens a room closed off by one big item", () => {
    expect(ids([item("wardrobe", 2, 2, [3.7, 0.6, 2.2])])).toEqual([]);
  });
});

describe("standingSpot", () => {
  const room = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 4 },
    { x: 0, y: 4 },
  ];
  const square = (x: number, y: number, r: number) => [
    { x: x - r, y: y - r },
    { x: x + r, y: y - r },
    { x: x + r, y: y + r },
    { x: x - r, y: y + r },
  ];

  it("keeps the preferred place when it is free", () => {
    expect(standingSpot(room, [], { x: 2, y: 2 })).toEqual({ x: 2, y: 2 });
  });

  it("steps out of the furniture", () => {
    const table = square(2, 2, 0.7);
    const p = standingSpot(room, [table], { x: 2, y: 2 });
    expect(pointInPolygon(p, table)).toBe(false);
    expect(Math.max(Math.abs(p.x - 2), Math.abs(p.y - 2))).toBeGreaterThan(0.7 + 0.29);
    expect(pointInPolygon(p, room)).toBe(true);
  });

  it("gives up in a full room instead of leaving it", () => {
    expect(standingSpot(room, [square(2, 2, 1.95)], { x: 2, y: 2 })).toEqual({ x: 2, y: 2 });
  });
});
