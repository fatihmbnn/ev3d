import { describe, expect, it } from "vitest";
import type { RGBAImage } from "../raster";
import type { OcrText } from "./parse";
import { mergeTexts, textLayer } from "./textLayer";

function canvas(w: number, h: number) {
  const img: RGBAImage = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) };
  const fill = (x0: number, y0: number, x1: number, y1: number, v = 20) => {
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) img.data.set([v, v, v, 255], (y * w + x) * 4);
  };
  const dark = (x: number, y: number) => img.data[(y * w + x) * 4]! < 128;
  return { img, fill, dark };
}

describe("text layer", () => {
  it("keeps a row of letters and drops walls and furniture lines", () => {
    const c = canvas(600, 400);
    c.fill(20, 20, 580, 40); // wall
    c.fill(20, 20, 40, 380); // wall
    c.fill(80, 300, 400, 302); // long furniture edge
    // "HHHHH": 14 px tall letters.
    for (let i = 0; i < 5; i++) {
      const x = 200 + i * 14;
      c.fill(x, 150, x + 2, 164);
      c.fill(x + 8, 150, x + 10, 164);
      c.fill(x, 156, x + 10, 158);
    }
    const out = textLayer(c.img);
    const dark = (x: number, y: number) => out.data[(y * out.width + x) * 4]! < 128;
    expect([out.width, out.height]).toEqual([600, 400]);
    expect(dark(200, 155)).toBe(true);
    expect(dark(256, 155)).toBe(true);
    expect(dark(300, 30)).toBe(false);
    expect(dark(30, 200)).toBe(false);
    expect(dark(200, 300)).toBe(false);
  });

  it("prefers the clean reading and adds what only the raw image shows", () => {
    const word = (text: string, x0: number, confidence = 90): OcrText => ({
      text,
      x0,
      y0: 100,
      x1: x0 + 60,
      y1: 114,
      confidence,
    });
    const merged = mergeTexts([word("SALON", 100)], [word("5ALQN|", 101, 60), word("4,20", 400)]);
    expect(merged.map((t) => t.text)).toEqual(["SALON", "4,20"]);
  });
});
