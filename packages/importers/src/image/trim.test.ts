import type { Floor, Opening, Room, Wall } from "@ev3d/plan-core";
import { describe, expect, it } from "vitest";
import { dropTwinWalls, trimNeighbours } from "./pipeline";

const wall = (id: string, ax: number, ay: number, bx: number, by: number): Wall => ({
  id,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  thickness: 0.2,
  height: 2.7,
  kind: "exterior",
  confidence: 1,
});
const room = (id: string, x0: number, x1: number): Room => ({
  id,
  name: id,
  type: "other",
  polygon: [
    { x: x0, y: 0 },
    { x: x1, y: 0 },
    { x: x1, y: 3 },
    { x: x0, y: 3 },
  ],
  floorMaterial: "parquet_oak",
  wallMaterial: "paint_white",
});
const passage = (id: string, wallId: string): Opening => ({
  id,
  wallId,
  type: "passage",
  offset: 0.5,
  width: 0.8,
  height: 2.1,
  sill: 0,
  swing: "none",
  swingSide: "front",
  confidence: 0.3,
});

describe("trimNeighbours", () => {
  const floor = (rooms: Room[]): Floor => ({
    id: "f0",
    name: "Zemin kat",
    elevation: 0,
    walls: [
      wall("top", 0, 0, 9, 0),
      wall("right", 9, 0, 9, 3),
      wall("bottom", 9, 3, 0, 3),
      wall("left", 0, 3, 0, 0),
      wall("m1", 3, 0, 3, 3),
      // The stairwell next door: two walls in a row that end at the picture's edge.
      wall("stub1", 0, 3, 0, 5),
      wall("stub2", 0, 5, -2, 5),
    ],
    openings: [passage("p1", "m1"), passage("p2", "stub1")],
    rooms,
    furniture: [],
  });

  it("drops cut-off walls outside the flat with their openings", () => {
    const f = floor([room("a", 0, 3), room("b", 3, 6), room("c", 6, 9)]);
    trimNeighbours(f);
    expect(f.walls.map((w) => w.id)).toEqual(["top", "right", "bottom", "left", "m1"]);
    expect(f.openings.map((o) => o.id)).toEqual(["p1"]);
  });

  it("keeps everything while hardly any room is closed", () => {
    const f = floor([room("a", 0, 3)]);
    trimNeighbours(f);
    expect(f.walls).toHaveLength(7);
    expect(f.openings).toHaveLength(2);
  });
});

describe("dropTwinWalls", () => {
  const twin = (gap: number): Floor => ({
    id: "f0",
    name: "Zemin kat",
    elevation: 0,
    walls: [
      wall("top", 0, 0, 3, 0),
      wall("right", 3, 0, 3, 3),
      wall("bottom", 3, 3, 0, 3),
      wall("left", 0, 3, 0, 0),
      // Stair treads read as a second wall outside the left one.
      wall("treads", -0.2 - gap, 2.8, -0.2 - gap, 0.1),
    ],
    openings: [passage("p", "treads")],
    rooms: [room("a", 0, 3)],
    furniture: [],
  });

  it("drops the outer one of two walls that almost touch", () => {
    const f = twin(0.08);
    dropTwinWalls(f);
    expect(f.walls.map((w) => w.id)).toEqual(["top", "right", "bottom", "left"]);
    expect(f.openings).toEqual([]);
  });

  it("keeps a wall across a gap", () => {
    const f = twin(0.5);
    dropTwinWalls(f);
    expect(f.walls).toHaveLength(5);
  });
});
