import { describe, expect, it } from "vitest";
import {
  baseboardSegments,
  buildWallSolids,
  computeWallFootprints,
  findRooms,
  insetRoomPolygon,
  polygonArea,
  wallPieces,
} from "./geometry";
import { normalizeWalls } from "./normalize";
import type { Vec2, Wall } from "./schema";
import { opening, wall } from "./test-utils";

const footprintAreaSum = (walls: Wall[]) =>
  [...computeWallFootprints(walls).values()].reduce((s, f) => s + polygonArea(f.polygon), 0);

const hasPoint = (poly: Vec2[], p: Vec2) =>
  poly.some((q) => Math.abs(q.x - p.x) < 1e-9 && Math.abs(q.y - p.y) < 1e-9);

describe("computeWallFootprints (miter join)", () => {
  it("joins an L corner with shared inner and outer corners and no gap or overlap", () => {
    const walls = [wall("a", 0, 0, 4, 0), wall("b", 0, 0, 0, 3)];
    const fps = computeWallFootprints(walls);
    for (const id of ["a", "b"]) {
      const poly = fps.get(id)!.polygon;
      expect(hasPoint(poly, { x: -0.1, y: -0.1 })).toBe(true);
      expect(hasPoint(poly, { x: 0.1, y: 0.1 })).toBe(true);
      expect(polygonArea(poly)).toBeGreaterThan(0);
    }
    // Union of the L: 4.1×0.2 + 0.2×3.1 − 0.2×0.2.
    expect(footprintAreaSum(walls)).toBeCloseTo(1.4, 9);
  });

  it("fills a T junction exactly", () => {
    const walls = normalizeWalls([wall("t", -3, 0, 3, 0), wall("s", 0, 0, 0, 3)]);
    expect(walls).toHaveLength(3);
    // Through wall 6×0.2 plus the stem from the through wall face (y=0.1) to y=3.
    expect(footprintAreaSum(walls)).toBeCloseTo(1.2 + 0.2 * 2.9, 9);
  });

  it("fills a T junction with a thinner stem", () => {
    const walls = normalizeWalls([wall("t", -3, 0, 3, 0), wall("s", 0, 0, 0, 3, 0.1)]);
    expect(footprintAreaSum(walls)).toBeCloseTo(1.2 + 0.1 * 2.9, 9);
  });

  it("fills a + junction exactly", () => {
    const walls = normalizeWalls([wall("h", -3, 0, 3, 0), wall("v", 0, -3, 0, 3)]);
    expect(walls).toHaveLength(4);
    expect(footprintAreaSum(walls)).toBeCloseTo(1.2 + 1.2 - 0.04, 9);
  });

  it("keeps a free wall end square", () => {
    const fp = computeWallFootprints([wall("a", 0, 0, 2, 0)]).get("a")!;
    expect(polygonArea(fp.polygon)).toBeCloseTo(0.4, 9);
    expect(fp.polygon).toHaveLength(4);
  });

  it("closes a rectangle of four walls with the outer area of the frame", () => {
    const walls = [
      wall("n", 0, 0, 4, 0),
      wall("e", 4, 0, 4, 3),
      wall("s", 4, 3, 0, 3),
      wall("w", 0, 3, 0, 0),
    ];
    expect(footprintAreaSum(walls)).toBeCloseTo(4.2 * 3.2 - 3.8 * 2.8, 9);
  });
});

describe("wallPieces (openings)", () => {
  it("splits a wall around a door and a window", () => {
    const pieces = wallPieces(4, 2.7, [
      { offset: 1, width: 0.9, height: 2.1, sill: 0 },
      { offset: 3, width: 1.2, height: 1.3, sill: 0.9 },
    ]);
    const round = (n: number) => Math.round(n * 1000) / 1000;
    expect(pieces.map((p) => [p.s0, p.s1, p.y0, p.y1].map(round))).toEqual([
      [0, 0.55, 0, 2.7],
      [0.55, 1.45, 2.1, 2.7],
      [1.45, 2.4, 0, 2.7],
      [2.4, 3.6, 0, 0.9],
      [2.4, 3.6, 2.2, 2.7],
      [3.6, 4, 0, 2.7],
    ]);
  });

  it("leaves no lintel for a full-height passage", () => {
    const pieces = wallPieces(3, 2.7, [{ offset: 1.5, width: 1, height: 2.7, sill: 0 }]);
    expect(pieces).toHaveLength(2);
  });

  it("removes exactly the opening volume from a wall", () => {
    const walls = [wall("a", 0, 0, 4, 0)];
    const solids = buildWallSolids(walls, [
      opening("d", "a", 1, 0.9, 2.1),
      opening("w", "a", 3, 1.2, 1.3, 0.9),
    ]);
    const volume = solids.reduce((s, p) => s + polygonArea(p.polygon) * (p.y1 - p.y0), 0);
    expect(volume).toBeCloseTo(4 * 0.2 * 2.7 - 0.9 * 0.2 * 2.1 - 1.2 * 0.2 * 1.3, 9);
  });

  it("keeps the miter at a cornered wall with an opening", () => {
    const walls = [wall("a", 0, 0, 4, 0), wall("b", 0, 0, 0, 3)];
    const solids = buildWallSolids(walls, [opening("d", "a", 2, 0.9, 2.1)]);
    const first = solids.find((s) => s.wall.id === "a" && s.y0 === 0)!;
    expect(hasPoint(first.polygon, { x: -0.1, y: -0.1 })).toBe(true);
  });
});

describe("findRooms", () => {
  const box = (t = 0.2) => [
    wall("n", 0, 0, 6, 0, t),
    wall("e", 6, 0, 6, 4, t),
    wall("s", 6, 4, 0, 4, t),
    wall("w", 0, 4, 0, 0, t),
  ];

  it("finds two rooms split by a middle wall", () => {
    const walls = normalizeWalls([...box(), wall("m", 3, 0, 3, 4, 0.1)]);
    const rooms = findRooms(walls);
    expect(rooms.map((r) => Math.round(r.area * 100) / 100).sort()).toEqual([12, 12]);
    for (const r of rooms) expect(polygonArea(r.polygon)).toBeGreaterThan(0);
  });

  it("finds an L-shaped room", () => {
    const walls = normalizeWalls([
      ...box(),
      wall("i1", 4, 0, 4, 2, 0.1),
      wall("i2", 4, 2, 6, 2, 0.1),
    ]);
    const areas = findRooms(walls)
      .map((r) => Math.round(r.area * 100) / 100)
      .sort((a, b) => a - b);
    expect(areas).toEqual([4, 20]);
  });

  it("ignores dangling walls", () => {
    const walls = normalizeWalls([...box(), wall("stub", 2, 4, 2, 2.5, 0.1)]);
    const rooms = findRooms(walls);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]!.area).toBeCloseTo(24, 9);
  });

  it("returns no room for an open chain", () => {
    expect(findRooms([wall("a", 0, 0, 4, 0), wall("b", 4, 0, 4, 3)])).toHaveLength(0);
  });
});

describe("insetRoomPolygon and baseboards", () => {
  const walls = [
    wall("n", 0, 0, 4, 0),
    wall("e", 4, 0, 4, 4),
    wall("s", 4, 4, 0, 4),
    wall("w", 0, 4, 0, 0),
  ];
  const room = findRooms(walls)[0]!;

  it("shrinks the room to the inner wall faces", () => {
    expect(polygonArea(insetRoomPolygon(room.polygon, walls))).toBeCloseTo(3.8 * 3.8, 9);
  });

  it("runs baseboards around the room except through the door", () => {
    const segs = baseboardSegments(room.polygon, walls, [
      opening("d", "n", 2, 0.9, 2.1),
      opening("win", "e", 2, 1.2, 1.3, 0.9),
    ]);
    const total = segs.reduce((s, g) => s + Math.hypot(g.b.x - g.a.x, g.b.y - g.a.y), 0);
    expect(total).toBeCloseTo(4 * 3.8 - 0.9, 9);
    expect(segs).toHaveLength(5);
  });
});
