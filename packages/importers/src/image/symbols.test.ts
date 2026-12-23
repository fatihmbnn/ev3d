import type { Room, Wall } from "@ev3d/plan-core";
import { describe, expect, it } from "vitest";
import { createRaster, type Raster } from "./raster";
import { recogniseSymbols } from "./symbols";

const PPM = 80;

/** Pen that draws in metres onto a thin-line mask. */
function pen(r: Raster) {
  const dot = (x: number, y: number) => {
    const i = Math.round(y * PPM) * r.width + Math.round(x * PPM);
    r.data[i] = 1;
    r.data[i + 1] = 1;
  };
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * PPM * 2);
    for (let i = 0; i <= n; i++) dot(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n);
  };
  const rect = (x0: number, y0: number, x1: number, y1: number) => {
    line(x0, y0, x1, y0);
    line(x1, y0, x1, y1);
    line(x1, y1, x0, y1);
    line(x0, y1, x0, y0);
  };
  /** Flat back at the top, half an ellipse at the front. */
  const dShape = (x0: number, y0: number, w: number, h: number) => {
    const straight = 0.35 * h;
    line(x0, y0, x0 + w, y0);
    line(x0, y0, x0, y0 + straight);
    line(x0 + w, y0, x0 + w, y0 + straight);
    for (let a = 0; a <= 180; a++) {
      const t = (a * Math.PI) / 180;
      dot(x0 + w / 2 + (w / 2) * Math.cos(t), y0 + straight + (h - straight) * Math.sin(t));
    }
  };
  return { line, rect, dShape, dot };
}

const T = 0.2;
const wallsOf = (w: number, h: number): Wall[] =>
  [
    [0, 0, w, 0],
    [w, 0, w, h],
    [w, h, 0, h],
    [0, h, 0, 0],
  ].map(([ax, ay, bx, by], i) => ({
    id: `w${i}`,
    a: { x: ax! + 0.5, y: ay! + 0.5 },
    b: { x: bx! + 0.5, y: by! + 0.5 },
    thickness: T,
    height: 2.7,
    kind: "exterior" as const,
    confidence: 1,
  }));

function scene(type: Room["type"], w: number, h: number, name = "Banyo") {
  const lines = createRaster(Math.ceil((w + 1) * PPM), Math.ceil((h + 1) * PPM));
  const room: Room = {
    id: "r0",
    name,
    type,
    polygon: [
      { x: 0.5, y: 0.5 },
      { x: w + 0.5, y: 0.5 },
      { x: w + 0.5, y: h + 0.5 },
      { x: 0.5, y: h + 0.5 },
    ],
    floorMaterial: "tile_white",
    wallMaterial: "tile_white",
  };
  return {
    ...pen(lines),
    run: () =>
      recogniseSymbols({
        lines,
        ppm: PPM,
        floor: { walls: wallsOf(w, h), openings: [], rooms: [room] },
      }),
  };
}

describe("CAD-style symbols", () => {
  it("tells a toilet from a basin by the drain in the bowl", () => {
    const s = scene("bathroom", 2.6, 2.2);
    s.dShape(0.9, 0.66, 0.38, 0.44);
    s.dShape(1.9, 0.66, 0.5, 0.42);
    s.rect(2.13, 0.8, 2.17, 0.84);
    const kinds = s.run().items.map((i) => i.kind);
    expect(kinds).toContain("toilet");
    expect(kinds).toContain("basin");
    const basin = s.run().items.find((i) => i.kind === "basin")!;
    expect(basin.x).toBeCloseTo(2.15, 1);
    // The bowl looks into the room (down the page).
    expect(basin.front.y).toBeGreaterThan(0.9);
  });

  it("sees the round front of a toilet drawn with a thick pen", () => {
    const s = scene("bathroom", 2.6, 2.2);
    for (const d of [0, 0.0125, 0.025, 0.0375])
      s.dShape(0.9 + d, 0.66 + d, 0.42 - 2 * d, 0.45 - 2 * d);
    const items = s.run().items;
    expect(items.map((i) => i.kind)).toEqual(["toilet"]);
    expect(items[0]!.front.y).toBeGreaterThan(0.9);
  });

  it("takes an empty box in a bathroom corner for the washer", () => {
    const s = scene("bathroom", 2.6, 2.2);
    s.line(2.45, 2.05, 3, 2.05);
    s.line(2.45, 2.05, 2.45, 2.6);
    expect(s.run().items.map((i) => i.kind)).toContain("washer");
  });

  it("keeps the furniture when floor boards are drawn under it", () => {
    const s = scene("bedroom", 4, 3.5, "Yatak Odası");
    for (let x = 0.75; x < 4.5; x += 0.2) {
      s.line(x, 0.6, x, 0.62);
      s.line(x, x > 2.4 ? 0.6 : 1.2, x, 3.9);
    }
    s.rect(0.62, 0.62, 2.4, 1.2);
    s.line(0.62, 0.62, 2.4, 1.2);
    expect(s.run().items.map((i) => i.kind)).toEqual(["wardrobe"]);
  });

  it("names a small room with only a basin as a washroom", () => {
    const s = scene("other", 1.7, 1.4, "Oda 7");
    s.dShape(1.1, 0.66, 0.5, 0.42);
    s.rect(1.33, 0.8, 1.37, 0.84);
    expect(s.run().roomTypes.get("r0")).toBe("wc");
  });

  it("reads a cabinet with one diagonal as a wardrobe", () => {
    const s = scene("bedroom", 4, 3.5, "Yatak Odası");
    s.rect(0.62, 0.62, 2.4, 1.2);
    s.line(0.62, 0.62, 2.4, 1.2);
    const items = s.run().items;
    expect(items.map((i) => i.kind)).toEqual(["wardrobe"]);
    expect(items[0]!.w).toBeCloseTo(1.8, 1);
  });

  it("finds nothing in an empty room", () => {
    expect(scene("living", 5, 4, "Salon").run().items).toEqual([]);
  });
});
