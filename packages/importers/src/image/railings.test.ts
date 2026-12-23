import { describe, expect, it } from "vitest";
import type { PxSegment } from "./graph";
import { findBalconies } from "./railings";
import { createRaster, type Raster } from "./raster";

const T = 16;

function hline(r: Raster, y: number, x0: number, x1: number) {
  for (let x = x0; x <= x1; x++) r.data[y * r.width + x] = 1;
}
function vline(r: Raster, x: number, y0: number, y1: number) {
  for (let y = y0; y <= y1; y++) r.data[y * r.width + x] = 1;
}

const wall = (x0: number, y0: number, x1: number, y1: number): PxSegment => ({
  a: { x: x0, y: y0 },
  b: { x: x1, y: y1 },
  thickness: T,
});

/** A 400×240 px house with its outer walls. */
const house = [
  wall(100, 60, 500, 60),
  wall(500, 60, 500, 300),
  wall(100, 300, 500, 300),
  wall(100, 60, 100, 300),
];

describe("findBalconies", () => {
  it("closes a double-line railing against the house wall", () => {
    const lines = createRaster(620, 460);
    for (const o of [0, 6]) {
      vline(lines, 160 + o, 308, 400 - o);
      vline(lines, 420 - o, 308, 400 - o);
      hline(lines, 400 - o, 160 + o, 420 - o);
    }
    const found = findBalconies(lines, house, T);
    expect(found).toHaveLength(1);
    expect(found[0]!.double).toBe(true);
    expect(found[0]!.segments).toHaveLength(3);
    const xs = found[0]!.polygon.map((p) => p.x);
    expect(Math.min(...xs)).toBeGreaterThan(150);
    expect(Math.max(...xs)).toBeLessThan(430);
  });

  it("marks a single outline as single and ignores open lines", () => {
    const lines = createRaster(620, 460);
    vline(lines, 160, 308, 400);
    vline(lines, 420, 308, 400);
    hline(lines, 400, 160, 420);
    const found = findBalconies(lines, house, T);
    expect(found).toHaveLength(1);
    expect(found[0]!.double).toBe(false);

    const open = createRaster(620, 460);
    vline(open, 160, 308, 400);
    hline(open, 400, 160, 420);
    expect(findBalconies(open, house, T)).toEqual([]);
  });
});
