import { describe, expect, it } from "vitest";
import { planToWorld, worldToPlan } from "./coords";

describe("planToWorld", () => {
  it("maps plan (x, y) to world (x, 0, y)", () => {
    expect(planToWorld({ x: 3, y: 4 })).toEqual({ x: 3, y: 0, z: 4 });
  });

  it("uses the given elevation as world y", () => {
    expect(planToWorld({ x: 1, y: 2 }, 2.7)).toEqual({ x: 1, y: 2.7, z: 2 });
  });

  it("round-trips through worldToPlan", () => {
    const p = { x: -1.25, y: 8.5 };
    expect(worldToPlan(planToWorld(p, 5))).toEqual(p);
  });
});
