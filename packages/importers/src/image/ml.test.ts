import { describe, expect, it } from "vitest";
import { maskFromOutput, maskSupport, modelInput } from "./ml";
import { createRaster } from "./raster";

describe("ML pre/post-processing", () => {
  it("normalizes grey to [-0.5, 0.5] at the model size, three equal channels", () => {
    const g = createRaster(8, 4);
    g.data.fill(255);
    g.data[0] = 0;
    const m = modelInput(g, 4);
    expect(m.data.length).toBe(3 * 16);
    expect(m.data[0]).toBeCloseTo(-0.5 + 127.5 / 255 / 1, 1); // 2×1 box: one black, one white
    expect(m.data[15]).toBeCloseTo(0.5);
    expect(m.data[16]).toBe(m.data[0]);
  });

  it("maps the probability map back to the image frame", () => {
    const S = 4;
    const prob = new Float32Array(S * S);
    for (let y = 0; y < S; y++) prob[y * S + 1] = 1; // column 1 is wall
    const mask = maskFromOutput(
      prob,
      { data: new Float32Array(), size: S, sx: 0.5, sy: 0.5 },
      8,
      8,
    );
    expect(mask.data[2 * 8 + 3]).toBe(1);
    expect(mask.data[2 * 8 + 7]).toBe(0);
    expect(maskSupport(mask, { x: 3, y: 0 }, { x: 3, y: 7 }, 0)).toBe(1);
    expect(maskSupport(mask, { x: 7, y: 0 }, { x: 7, y: 7 }, 1)).toBe(0);
  });
});
