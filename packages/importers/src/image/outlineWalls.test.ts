import { describe, expect, it } from "vitest";
import {
  dropSolidBlocks,
  hasSolidWalls,
  hueBucket,
  isOutlinePlot,
  outlineWallMask,
  upscaleFactor,
  upscaleRGBA,
  withoutColour,
} from "./outlineWalls";
import { createRaster, type RGBAImage } from "./raster";

/** White canvas with helpers to draw axis rectangles (filled or as a 1 px outline). */
function canvas(w: number, h: number) {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const img: RGBAImage = { width: w, height: h, data };
  const px = (x: number, y: number, c: readonly number[]) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    data.set([c[0]!, c[1]!, c[2]!, 255], (y * w + x) * 4);
  };
  const fill = (x0: number, y0: number, x1: number, y1: number, c: readonly number[]) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) px(x, y, c);
  };
  const frame = (x0: number, y0: number, x1: number, y1: number, c: readonly number[]) => {
    fill(x0, y0, x1, y0 + 1, c);
    fill(x0, y1 - 1, x1, y1, c);
    fill(x0, y0, x0 + 1, y1, c);
    fill(x1 - 1, y0, x1, y1, c);
  };
  return { img, fill, frame };
}

const RED = [220, 30, 30];
const CYAN = [30, 200, 220];
const GREEN = [40, 180, 40];

/**
 * A CAD-style flat: 400×300 room drawn as walls with a red outline and a cyan shadow line, a
 * 12 px gap between the two faces (the wall), an interior wall and a hatched column.
 */
function cadPlan() {
  const c = canvas(520, 420);
  const wall = (x0: number, y0: number, x1: number, y1: number) => {
    c.frame(x0, y0, x1, y1, RED);
    c.frame(x0 + 1, y0 + 1, x1 + 1, y1 + 1, CYAN);
  };
  // Outer shell: outer face and inner face 12 px apart.
  wall(40, 40, 480, 380);
  wall(52, 52, 468, 368);
  // Interior wall at x = 250..258 between the inner faces.
  c.frame(250, 52, 258, 368, RED);
  // A column (filled hatch) in the middle of the top wall.
  c.fill(300, 40, 312, 64, GREEN);
  // Room label text in dark blue (short glyph strokes): must not become a wall.
  for (let x = 120; x < 180; x += 6) c.fill(x, 200, x + 3, 207, [30, 30, 150]);
  return c.img;
}

describe("solid walls", () => {
  it("are told from colour plots, whatever colour the furniture has", () => {
    const c = canvas(520, 420);
    for (const [x0, y0, x1, y1] of [
      [40, 40, 480, 54],
      [40, 366, 480, 380],
      [40, 40, 54, 380],
      [466, 40, 480, 380],
    ] as const)
      c.fill(x0, y0, x1, y1, [40, 40, 40]);
    c.frame(100, 100, 200, 160, RED);
    c.frame(300, 200, 380, 260, CYAN);
    expect(hasSolidWalls(c.img)).toBe(true);
    expect(hasSolidWalls(cadPlan())).toBe(false);
  });
});

describe("colour outline walls (CAD plots)", () => {
  it("fills hatched columns but leaves an empty shaft open", () => {
    const c = canvas(520, 420);
    const box = (x0: number, y0: number, x1: number, y1: number) => {
      c.frame(x0, y0, x1, y1, RED);
      c.frame(x0 + 1, y0 + 1, x1 + 1, y1 + 1, CYAN);
    };
    box(40, 40, 480, 380);
    box(52, 52, 468, 368);
    // Two 40 px boxes in the corners: an empty shaft and a hatched column.
    c.frame(52, 52, 100, 100, RED);
    c.frame(420, 52, 468, 100, RED);
    for (let y = 54; y < 98; y++)
      for (let x = 422; x < 466; x++)
        if ((x + y) % 4 < 2) c.fill(x, y, x + 1, y + 1, [40, 120, 40]);
    const wm = outlineWallMask(c.img)!;
    const at = (x: number, y: number) => wm.mask.data[y * 520 + x];
    expect(at(76, 76)).toBe(0);
    expect(at(444, 76)).toBe(1);
  });

  it("buckets saturated colours and ignores greys", () => {
    expect(hueBucket(220, 30, 30)).toBe(0);
    expect(hueBucket(30, 200, 220)).toBeGreaterThan(4);
    expect(hueBucket(128, 128, 128)).toBe(-1);
    expect(hueBucket(20, 20, 20)).toBe(-1);
  });

  it("enlarges small screenshots only", () => {
    expect(upscaleFactor(554, 711)).toBe(2);
    expect(upscaleFactor(1400, 900)).toBe(1);
    const img = upscaleRGBA(canvas(3, 2).img, 2);
    expect([img.width, img.height]).toEqual([6, 4]);
  });

  it("fills the band between the two faces of each wall", () => {
    const img = cadPlan();
    expect(isOutlinePlot(img)).toBe(true);
    const r = outlineWallMask(img)!;
    expect(r).not.toBeNull();
    const at = (x: number, y: number) => r.mask.data[y * img.width + x];
    // Inside the top wall (between y 40 and 52), the interior wall and the column.
    expect(at(150, 46)).toBe(1);
    expect(at(254, 200)).toBe(1);
    expect(at(306, 50)).toBe(1);
    // Room interiors and the text stay empty.
    expect(at(150, 150)).toBe(0);
    expect(at(150, 203)).toBe(0);
    expect(at(360, 300)).toBe(0);
    // Half-width of the thickest wall ≈ 6 px.
    expect(r.maxHalfWidth).toBeGreaterThan(4);
    expect(r.maxHalfWidth).toBeLessThan(10);
  });

  it("leaves thick single-colour strokes (hand sketches, filled walls) to the classic mask", () => {
    const c = canvas(400, 300);
    c.fill(40, 40, 360, 50, [30, 60, 200]);
    c.fill(40, 250, 360, 260, [30, 60, 200]);
    c.fill(40, 40, 50, 260, [30, 60, 200]);
    c.fill(350, 40, 360, 260, [30, 60, 200]);
    expect(isOutlinePlot(c.img)).toBe(false);
    expect(outlineWallMask(c.img)).toBeNull();
  });

  it("drops solid blocks but keeps thin networks and small columns", () => {
    const m = createRaster(200, 200);
    const fill = (x0: number, y0: number, x1: number, y1: number) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m.data[y * 200 + x] = 1;
    };
    fill(10, 10, 190, 16); // wall
    fill(10, 10, 16, 190); // wall
    fill(100, 100, 160, 150); // table block
    fill(170, 170, 180, 185); // column
    dropSolidBlocks(m, 30);
    expect(m.data[13 * 200 + 100]).toBe(1);
    expect(m.data[120 * 200 + 120]).toBe(0);
    expect(m.data[175 * 200 + 175]).toBe(1);
  });

  it("removes coloured strokes from the opening evidence", () => {
    const c = canvas(4, 1);
    c.fill(0, 0, 1, 1, [0, 0, 0]);
    c.fill(1, 0, 2, 1, GREEN);
    const ink = createRaster(4, 1);
    ink.data.set([1, 1, 0, 1]);
    expect([...withoutColour(ink, c.img).data]).toEqual([1, 0, 0, 1]);
  });
});
