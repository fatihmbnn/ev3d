import { describe, expect, it } from "vitest";
import type { PxSegment } from "./graph";
import { bridgeFreeEnds, buildLines, dropShadowLines } from "./regularize";
import { roomNameText, unnamedRoomCrops } from "./vlm";

const seg = (ax: number, ay: number, bx: number, by: number, thickness = 10): PxSegment => ({
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  thickness,
});

describe("wall clean-up on CAD plots", () => {
  it("closes a small gap between two slightly offset pieces of one railing", () => {
    const out = bridgeFreeEnds([seg(0, 33, 475, 33, 4), seg(490, 35, 780, 35, 4)], 10, 70, 100);
    expect(Math.max(...out.map((s) => Math.min(s.a.x, s.b.x)))).toBeLessThanOrEqual(475);
    expect(new Set(out.map((s) => s.a.y)).size).toBe(1);
  });

  it("puts a column stub on the axis of the thinner wall it stands in", () => {
    const lines = buildLines([seg(548, 605, 591, 605, 28), seg(100, 613, 500, 613, 13)], 14);
    expect(lines).toHaveLength(1);
    // Two long walls the same distance apart stay two walls.
    expect(buildLines([seg(0, 605, 300, 605, 14), seg(0, 613, 300, 613, 13)], 14)).toHaveLength(2);
  });

  it("runs a free wall end on to the wall ahead of it", () => {
    // A railing stopping 150 px short of the side wall.
    const out = bridgeFreeEnds(
      [seg(0, 0, 0, 300), seg(0, 300, 150, 300), seg(300, 0, 300, 400)],
      6,
      40,
      200,
    );
    expect(out[1]!.b).toEqual({ x: 300, y: 300 });
  });

  it("closes an open corner between two free ends", () => {
    const out = bridgeFreeEnds([seg(0, 0, 200, 0), seg(230, 30, 230, 200)], 6, 60, 60);
    expect(out[0]!.b).toEqual({ x: 230, y: 0 });
    expect(out[1]!.a).toEqual({ x: 230, y: 0 });
  });

  it("moves a wall drawn with a small offset onto its neighbour's line", () => {
    // The shorter wall moves.
    const out = bridgeFreeEnds([seg(0, 0, 100, 0), seg(104, 5, 194, 5)], 6, 0, 0);
    expect(out[0]!.a.y).toBe(0);
    expect(out[1]!.a.y).toBe(0);
  });

  it("drops hairlines running alongside a real wall", () => {
    const T = 20;
    const wall = seg(0, 100, 300, 100, 14);
    const hair = seg(0, 80, 300, 80, 4);
    const lone = seg(0, 300, 300, 300, 4);
    expect(dropShadowLines([wall, hair, lone], T)).toEqual([wall, lone]);
  });
});

describe("second VLM pass for unnamed rooms", () => {
  const square = (x: number, y: number, s: number) => [
    { x, y },
    { x: x + s, y },
    { x: x + s, y: y + s },
    { x, y: y + s },
  ];

  it("crops only unnamed rooms of a plausible size, in analysis pixels", () => {
    const rooms = [
      { id: "r1", name: "Oda 3", polygon: square(1, 1, 1.2) },
      { id: "r2", name: "Salon", polygon: square(3, 1, 5) },
      { id: "r3", name: "Oda 4", polygon: square(9, 1, 0.3) },
    ];
    const crops = unnamedRoomCrops(rooms, 100, 0, 2000, 2000);
    expect(crops).toHaveLength(1);
    const { roomId, tile, at } = crops[0]!;
    expect(roomId).toBe("r1");
    expect([tile.x, tile.y]).toEqual([100, 100]);
    expect(Math.abs(tile.width - 120)).toBeLessThanOrEqual(1);
    expect(at.x).toBeCloseTo(160);
    expect(at.y).toBeCloseTo(160);
  });

  it("turns the answer into a text line at the room centre", () => {
    const crop = {
      roomId: "r1",
      tile: { x: 0, y: 0, width: 10, height: 10 },
      at: { x: 50, y: 60 },
    };
    expect(roomNameText('{"name":"W.c."}', crop)).toMatchObject({
      text: "W.c.",
      x0: 30,
      x1: 70,
      line: true,
    });
    expect(roomNameText('{"name":""}', crop)).toBeNull();
    expect(roomNameText("not json", crop)).toBeNull();
  });
});
