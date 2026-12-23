import { describe, expect, it } from "vitest";
import { facades, wallBehind } from "./facade";
import { footprint } from "./furniture";
import type { Floor, Room, Wall } from "./schema";

const wall = (id: string, a: [number, number], b: [number, number], more: Partial<Wall> = {}) =>
  ({
    id,
    a: { x: a[0], y: a[1] },
    b: { x: b[0], y: b[1] },
    thickness: 0.2,
    height: 2.7,
    ...more,
  }) as Wall;
const room = (id: string, x0: number, y0: number, x1: number, y1: number, type = "bedroom") =>
  ({
    id,
    type,
    polygon: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
  }) as Room;

/** Two rooms side by side, a shaft east of them and a balcony in the south of the first. */
const walls = [
  wall("n1", [0, 0], [4, 0]),
  wall("n2", [4, 0], [8, 0]),
  wall("n3", [8, 0], [9, 0]),
  wall("w", [0, 0], [0, 3]),
  wall("mid", [4, 0], [4, 3]),
  wall("shaft", [8, 0], [8, 3]),
  wall("e", [9, 3], [9, 0]),
  wall("s1", [0, 3], [4, 3]),
  wall("s2", [8, 3], [4, 3]),
  wall("s3", [8, 3], [9, 3]),
  wall("r1", [0, 3], [0, 4.5], { kind: "railing" }),
  wall("r2", [0, 4.5], [4, 4.5], { kind: "railing" }),
  wall("r3", [4, 4.5], [4, 3], { kind: "railing" }),
];
const floor = {
  walls,
  rooms: [room("a", 0, 0, 4, 3), room("b", 4, 0, 8, 3), room("c", 0, 3, 4, 4.5, "balcony")],
} as Pick<Floor, "walls" | "rooms">;

describe("facades", () => {
  const found = new Map(facades(floor).map((f) => [walls[f.wall]!.id, f]));
  it("finds the outer walls, also behind a balcony, but not those around a shaft", () => {
    expect([...found.keys()].sort()).toEqual(["e", "n1", "n2", "n3", "s1", "s2", "s3", "w"]);
  });

  it("points outdoors whichever way the wall was drawn", () => {
    expect(found.get("n1")!.outward.y).toBeCloseTo(-1, 9);
    expect(found.get("w")!.outward.x).toBeCloseTo(-1, 9);
    expect(found.get("e")!.outward.x).toBeCloseTo(1, 9);
    expect(found.get("s1")!.outward.y).toBeCloseTo(1, 9);
    expect(found.get("s2")!.outward.y).toBeCloseTo(1, 9);
  });

  it("joins walls in one line to a front with one middle", () => {
    const front = (id: string) => found.get(id)!.front;
    expect(front("n1")).toBe(front("n2"));
    expect(front("n1")).toBe(front("n3"));
    expect(front("s1")).toBe(front("s3"));
    expect(new Set([...found.values()].map((f) => f.front)).size).toBe(4);
    for (const id of ["n1", "n2", "n3"]) {
      expect(found.get(id)!.middle.x).toBeCloseTo(4.5, 9);
      expect(found.get(id)!.middle.y).toBeCloseTo(0, 9);
    }
  });

  it("takes a shallow jog as one front, a wing of the house as another", () => {
    const step = (depth: number) => {
      const f = facades({
        walls: [
          wall("a", [0, 0], [4, 0]),
          wall("side", [4, 0], [4, depth]),
          wall("b", [4, depth], [8, depth]),
          wall("e", [8, depth], [8, 6]),
          wall("s", [8, 6], [0, 6]),
          wall("w", [0, 6], [0, 0]),
        ],
        rooms: [],
      });
      const of = (i: number) => f.find((x) => x.wall === i)!.front;
      return of(0) === of(2);
    };
    expect(step(0.3)).toBe(true);
    expect(step(2)).toBe(false);
  });
});

describe("wallBehind", () => {
  const spec = { dimensions: { w: 0.6, d: 0.35, h: 0.7 }, placement: "wall" as const };
  const at = (x: number, z: number, turn: number) =>
    wallBehind(footprint({ x, z }, turn, spec), walls);
  it("finds the wall an item hangs on, also in a corner", () => {
    // Front to the south (+z): hangs on the north wall, though the west wall is as close.
    expect(walls[at(0.4, 0.275, 0)]!.id).toBe("n1");
    expect(walls[at(0.275, 0.4, Math.PI / 2)]!.id).toBe("w");
    expect(walls[at(4.275, 1.5, Math.PI / 2)]!.id).toBe("mid");
  });
  it("finds none in the middle of a room", () => {
    expect(at(2, 1.5, 0)).toBe(-1);
  });
});
