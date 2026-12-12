import type { Opening, Wall } from "@ev3d/plan-core";
import { describe, expect, it } from "vitest";
import { openingSymbol } from "./symbols";

const wall: Wall = {
  id: "w",
  a: { x: 0, y: 0 },
  b: { x: 4, y: 0 },
  thickness: 0.2,
  height: 2.7,
  kind: "interior",
};
const base: Opening = {
  id: "o",
  wallId: "w",
  type: "door",
  offset: 2,
  width: 0.9,
  height: 2.1,
  sill: 0,
  swing: "left",
  swingSide: "front",
};

describe("openingSymbol", () => {
  it("cuts a gap the width of the opening through the wall", () => {
    const s = openingSymbol(wall, base);
    const xs = s.gap.map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(1.55);
    expect(Math.max(...xs)).toBeCloseTo(2.45);
  });

  it("draws a left-hinged door opening to the front with a 90° arc", () => {
    const s = openingSymbol(wall, base);
    expect(s.leaf![0].x).toBeCloseTo(1.55);
    expect(s.leaf![1].y).toBeCloseTo(0.1 + 0.9); // front = +normal = +y for a wall along +x
    expect(s.arc!.angle).toBeCloseTo(90);
    expect(s.arc!.radius).toBeCloseTo(0.9);
  });

  it("mirrors for right hinges and back swings", () => {
    const s = openingSymbol(wall, { ...base, swing: "right", swingSide: "back" });
    expect(s.leaf![0].x).toBeCloseTo(2.45);
    expect(s.leaf![1].y).toBeCloseTo(-1);
  });

  it("draws glass lines for windows and only a gap for passages", () => {
    expect(openingSymbol(wall, { ...base, type: "window", swing: "none" }).glass).toHaveLength(2);
    const p = openingSymbol(wall, { ...base, type: "passage", swing: "none" });
    expect(p.leaf).toBeUndefined();
    expect(p.glass).toBeUndefined();
  });
});
