import { describe, expect, it } from "vitest";
import { loadFixtures } from "../testing/fixtures";
import { analyzeImage, CONFIDENCE } from "./pipeline";
import { createRaster, type Raster } from "./raster";

const fx = loadFixtures().find((f) => f.name.startsWith("09"))!;

/** Ground-truth wall mask in the work frame (what a perfect model would return). */
function truthMask(gray: Raster): Raster {
  const m = createRaster(gray.width, gray.height);
  // Small images are enlarged before the analysis: the work frame is k × the fixture's.
  const k = gray.width / fx.image.width;
  const ppm = fx.expected.pixelsPerMeter * k;
  const origin = { x: fx.expected.origin.x * k, y: fx.expected.origin.y * k };
  for (const w of fx.expected.walls) {
    const half = (w.thickness * ppm) / 2 + 1;
    const x0 = origin.x + Math.min(w.a.x, w.b.x) * ppm - half;
    const x1 = origin.x + Math.max(w.a.x, w.b.x) * ppm + half;
    const y0 = origin.y + Math.min(w.a.y, w.b.y) * ppm - half;
    const y1 = origin.y + Math.max(w.a.y, w.b.y) * ppm + half;
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(m.height, y1); y++)
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(m.width, x1); x++)
        m.data[y * m.width + x] = 1;
  }
  return m;
}

describe("image pipeline channels", () => {
  it("walls both channels see get high confidence", async () => {
    const r = await analyzeImage(fx.image, {
      fileName: fx.file,
      segmentWalls: async (g) => truthMask(g),
    });
    expect(r.report.ml).toBe("ok");
    const walls = r.plan.floors[0]!.walls;
    expect(walls.length).toBeGreaterThan(5);
    expect(walls.every((w) => w.confidence === CONFIDENCE.both)).toBe(true);
  });

  it("continues with CV only when the model is missing or crashes", async () => {
    const missing = await analyzeImage(fx.image, {
      fileName: fx.file,
      segmentWalls: async () => null,
    });
    const crashed = await analyzeImage(fx.image, {
      fileName: fx.file,
      segmentWalls: async () => {
        throw new Error("no wasm");
      },
    });
    const off = await analyzeImage(fx.image, { fileName: fx.file });
    expect(missing.report.ml).toBe("unavailable");
    expect(crashed.report.ml).toBe("failed");
    expect(off.report.ml).toBe("off");
    for (const r of [missing, crashed]) {
      expect(r.plan.floors[0]!.walls.length).toBe(off.plan.floors[0]!.walls.length);
      expect(r.warnings[0]).toMatch(/model/);
    }
  });

  it("takes the scale from OCR dimension labels when they match the walls", async () => {
    let k = 1;
    // A dimension chain under the plan: 3,60 + 3,40 between the wall lines x = 0, 3.6, 7
    // (OCR runs on the analysed, possibly enlarged image: k × the fixture's pixels).
    const label = (text: string, cx: number) => {
      const { pixelsPerMeter: ppm, origin } = fx.expected;
      return {
        text,
        x0: k * (origin.x + cx * ppm) - 18,
        x1: k * (origin.x + cx * ppm) + 18,
        y0: k * (origin.y + 6.6 * ppm),
        y1: k * (origin.y + 6.6 * ppm) + 16,
        confidence: 90,
      };
    };
    const r = await analyzeImage(fx.image, {
      fileName: fx.file,
      recognize: async (img) => {
        k = img.width / fx.image.width;
        return [label("3,60", 1.8), label("3,40", 5.3), label("Salon", 99)];
      },
    });
    expect(r.report.scale.source).toBe("dimensions");
    expect(r.report.scale.pixelsPerMeter / k).toBeCloseTo(fx.expected.pixelsPerMeter, -1);
  });
});
