import type { Opening, Wall } from "@ev3d/plan-core";
import { describe, expect, it } from "vitest";
import { roomNameKey, scorePlan, type ExpectedPlan } from "./score";

const W = (id: string, ax: number, ay: number, bx: number, by: number, t = 0.2): Wall => ({
  id,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  thickness: t,
  height: 2.7,
  kind: "exterior",
});
const door = (wallId: string, offset: number): Opening => ({
  id: `o_${wallId}_${offset}`,
  wallId,
  type: "door",
  offset,
  width: 0.9,
  height: 2.1,
  sill: 0,
  swing: "left",
  swingSide: "front",
});

const truth: ExpectedPlan = {
  walls: [
    W("n", 0, 0, 6, 0),
    W("e", 6, 0, 6, 4),
    W("s", 6, 4, 0, 4),
    W("w", 0, 4, 0, 0),
    W("i", 3, 0, 3, 4, 0.12),
  ],
  openings: [door("i", 2)],
  rooms: [
    {
      name: "Salon",
      type: "living",
      polygon: [
        { x: 0, y: 0 },
        { x: 3, y: 0 },
        { x: 3, y: 4 },
        { x: 0, y: 4 },
      ],
    },
    {
      name: "Yatak Odası 1",
      type: "bedroom",
      polygon: [
        { x: 3, y: 0 },
        { x: 6, y: 0 },
        { x: 6, y: 4 },
        { x: 3, y: 4 },
      ],
    },
  ],
};

/** Same plan scaled by `s` and shifted, as an importer with a wrong scale would return it. */
function distorted(s: number, dx: number, dy: number) {
  const f = (p: { x: number; y: number }) => ({ x: p.x * s + dx, y: p.y * s + dy });
  return {
    walls: truth.walls.map((w) => ({ ...w, a: f(w.a), b: f(w.b) })),
    openings: truth.openings.map((o) => ({ ...o, offset: o.offset * s })),
    rooms: [
      { ...truth.rooms[0]!, name: "SALON", polygon: truth.rooms[0]!.polygon.map(f) },
      { ...truth.rooms[1]!, name: "Y.Odası", polygon: truth.rooms[1]!.polygon.map(f) },
    ],
  };
}

describe("scorePlan", () => {
  it("gives a perfect score for a scaled, shifted copy and reports the scale error", () => {
    const r = scorePlan(truth, distorted(1.1, 40, -7));
    expect(r.walls).toMatchObject({ expected: 5, correct: 5, missing: 0, extra: 0 });
    expect(r.wallLengthRecall).toBeCloseTo(1);
    expect(r.wallLengthPrecision).toBeCloseTo(1);
    expect(r.openings).toMatchObject({ found: 1, typeCorrect: 1, extra: 0 });
    expect(r.rooms).toMatchObject({ found: 2, namesCorrect: 1 });
    expect(r.scaleErrorPct).toBeCloseTo(10);
  });

  it("counts a wall broken at the door gap as correct (openings are not wall)", () => {
    const p = distorted(1, 0, 0);
    p.walls = p.walls.filter((w) => w.id !== "i");
    p.walls.push(W("i1", 3, 0, 3, 1.55, 0.12), W("i2", 3, 2.45, 3, 4, 0.12));
    expect(scorePlan(truth, p).walls.correct).toBe(5);
  });

  it("reports missing and extra walls", () => {
    const p = distorted(1, 0, 0);
    p.walls = p.walls.filter((w) => w.id !== "i");
    p.walls.push(W("x", 1, 1, 2, 2));
    const r = scorePlan(truth, p);
    expect(r.walls).toMatchObject({ correct: 4, missing: 1, extra: 1 });
    expect(r.wallLengthRecall).toBeCloseTo(20 / 23.1, 3);
  });

  it("normalizes room names for comparison", () => {
    expect(roomNameKey("Yatak Odası 2")).toBe(roomNameKey("YATAK ODASI"));
  });
});
