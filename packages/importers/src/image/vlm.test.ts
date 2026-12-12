import { describe, expect, it } from "vitest";
import { mergeTileTexts, parseVlmTexts, planTiles } from "./vlm";

describe("VLM text channel", () => {
  it("covers the image with overlapping tiles", () => {
    const tiles = planTiles(1662, 2133, 900);
    expect(tiles.length).toBeGreaterThan(1);
    for (const t of tiles) {
      expect(t.x + t.width).toBeLessThanOrEqual(1662);
      expect(t.y + t.height).toBeLessThanOrEqual(2133);
    }
    // Every pixel is inside some tile.
    for (const [x, y] of [
      [0, 0],
      [1661, 2132],
      [830, 1066],
      [1661, 0],
    ] as const)
      expect(
        tiles.some((t) => x >= t.x && x < t.x + t.width && y >= t.y && y < t.y + t.height),
      ).toBe(true);
    expect(planTiles(500, 400, 900)).toEqual([{ x: 0, y: 0, width: 500, height: 400 }]);
  });

  it("maps 0–1000 boxes to image pixels and marks rotated text", () => {
    const tile = { x: 100, y: 200, width: 800, height: 400 };
    const raw = JSON.stringify({
      texts: [
        { text: "SALON", bbox: [100, 100, 300, 150] },
        { text: "90/210", bbox: [500, 100, 520, 400] },
        { text: "", bbox: [0, 0, 10, 10] },
        { text: "bad", bbox: [1, 2] },
      ],
    });
    const t = parseVlmTexts(raw, tile);
    expect(t).toHaveLength(2);
    expect(t[0]).toMatchObject({ text: "SALON", x0: 180, y0: 240, x1: 340, y1: 260 });
    expect(t[1]!.vertical).toBe(true);
    expect(parseVlmTexts("```json\n" + raw + "\n```", tile)).toHaveLength(2);
    expect(parseVlmTexts("nope", tile)).toEqual([]);
  });

  it("keeps a text read in two overlapping tiles once", () => {
    const a = { text: "SALON", x0: 10, y0: 10, x1: 60, y1: 22, confidence: 90 };
    const b = { ...a, x0: 12, x1: 61 };
    const c = { ...a, text: "MUTFAK" };
    expect(mergeTileTexts([[a], [b, c]])).toHaveLength(2);
  });
});
