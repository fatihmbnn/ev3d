import { describe, expect, it } from "vitest";
import { arcContrast, sameSwing, type PxOpening } from "./openings";
import { createRaster } from "./raster";

const door = (o: Partial<PxOpening>): PxOpening => ({
  axis: "h",
  c: 100,
  s: 50,
  e: 110,
  type: "door",
  hingeAtStart: true,
  frontSide: true,
  score: 1,
  ...o,
});

describe("door evidence", () => {
  it("tells a drawn arc from text covering every radius", () => {
    const arc = createRaster(200, 200);
    for (let a = 0; a <= 90; a += 0.5) {
      const r = (a * Math.PI) / 180;
      arc.data[Math.round(100 + 60 * Math.sin(r)) * 200 + Math.round(50 + 60 * Math.cos(r))] = 1;
    }
    expect(arcContrast(arc, door({}))).toBeGreaterThan(0.6);
    const noise = createRaster(200, 200);
    noise.data.fill(1);
    expect(arcContrast(noise, door({}))).toBe(0);
  });

  it("sees that two gaps claim the same swing", () => {
    // Door in the wall y = 100 opening downwards, and a vertical gap along its far side.
    expect(sameSwing(door({}), door({ axis: "v", c: 110, s: 100, e: 160 }))).toBe(true);
    expect(sameSwing(door({}), door({ s: 130, e: 190 }))).toBe(false);
  });
});
