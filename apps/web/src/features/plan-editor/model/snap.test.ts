import type { Wall } from "@ev3d/plan-core";
import { describe, expect, it } from "vitest";
import { snapPoint, snapToGrid } from "./snap";

const wall = (id: string, ax: number, ay: number, bx: number, by: number): Wall => ({
  id,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  thickness: 0.12,
  height: 2.7,
  kind: "interior",
});
const walls = [wall("w1", 0, 0, 4, 0), wall("w2", 4, 0, 4, 3)];

describe("snapPoint", () => {
  it("prefers end points within tolerance", () => {
    const r = snapPoint({ x: 4.08, y: 0.05 }, { walls, tolerance: 0.15 });
    expect(r).toMatchObject({ kind: "endpoint", point: { x: 4, y: 0 } });
  });

  it("snaps onto a wall body", () => {
    const r = snapPoint({ x: 2.03, y: 0.1 }, { walls, tolerance: 0.15 });
    expect(r.kind).toBe("wall");
    expect(r.wallId).toBe("w1");
    expect(r.point.y).toBeCloseTo(0);
    expect(r.point.x).toBeCloseTo(2.03);
  });

  it("locks to 90° and 45° from the previous point, length on the grid", () => {
    const from = { x: 10, y: 10 };
    const r = snapPoint({ x: 12.33, y: 10.1 }, { walls, from, tolerance: 0.05 });
    expect(r.kind).toBe("angle");
    expect(r.point.y).toBeCloseTo(10);
    expect(r.point.x).toBeCloseTo(12.35);
    const d = snapPoint({ x: 11.02, y: 11.05 }, { walls, from, tolerance: 0.05 });
    expect(d.kind).toBe("angle");
    expect(d.point.x - from.x).toBeCloseTo(d.point.y - from.y);
  });

  it("intersects the angle ray with a wall", () => {
    const r = snapPoint({ x: 3.92, y: 1.52 }, { walls, from: { x: 1, y: 1.5 }, tolerance: 0.15 });
    expect(r).toMatchObject({ kind: "wall", wallId: "w2" });
    expect(r.point.x).toBeCloseTo(4);
    expect(r.point.y).toBeCloseTo(1.5);
  });

  it("falls back to the 5 cm grid, or nothing with snapping disabled", () => {
    const g = snapPoint({ x: 7.12, y: 8.88 }, { walls, tolerance: 0.1 });
    expect(g.kind).toBe("grid");
    expect(g.point.x).toBeCloseTo(7.1);
    expect(g.point.y).toBeCloseTo(8.9);
    expect(snapPoint({ x: 7.12, y: 8.88 }, { walls, tolerance: 0.1, disabled: true }).kind).toBe(
      "free",
    );
    const s = snapToGrid({ x: 0.024, y: 0.026 });
    expect(s.x).toBeCloseTo(0);
    expect(s.y).toBeCloseTo(0.05);
  });
});
