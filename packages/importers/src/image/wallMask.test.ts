import { describe, expect, it } from "vitest";
import { createRaster, type Raster } from "./raster";
import { classicWallMask } from "./wallMask";

const fill = (r: Raster, x0: number, y0: number, x1: number, y1: number, v = 1) => {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) r.data[y * r.width + x] = v;
};
const at = (r: Raster, x: number, y: number) => r.data[y * r.width + x];

describe("classic wall mask", () => {
  it("leaves out an outline drawn right beside a wall", () => {
    const ink = createRaster(300, 200);
    fill(ink, 20, 40, 280, 60);
    // A bathtub against the wall: 2 px lines, 2 px away from it.
    fill(ink, 100, 62, 200, 64);
    fill(ink, 100, 62, 102, 110);
    fill(ink, 198, 62, 200, 110);
    const { mask } = classicWallMask(ink);
    expect(at(mask, 150, 41)).toBe(1);
    expect(at(mask, 150, 59)).toBe(1);
    expect(at(mask, 150, 62)).toBe(0);
    expect(at(mask, 100, 90)).toBe(0);
  });

  it("fills the white dots scan noise leaves in a wall", () => {
    const ink = createRaster(300, 200);
    fill(ink, 20, 40, 280, 60);
    fill(ink, 120, 49, 122, 51, 0);
    expect(at(classicWallMask(ink).mask, 121, 50)).toBe(1);
  });
});
