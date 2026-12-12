import { describe, expect, it } from "vitest";
import { fitView, formatArea, formatMeters, toScreen, toWorld, zoomAt } from "./view";

describe("view transform", () => {
  const v = { scale: 50, x: 100, y: 20 };
  it("round-trips screen and world coordinates", () => {
    const w = toWorld(v, toScreen(v, { x: 3.2, y: -1 }));
    expect(w.x).toBeCloseTo(3.2);
    expect(w.y).toBeCloseTo(-1);
  });

  it("zooms around the pointer and clamps the scale", () => {
    const z = zoomAt(v, { x: 300, y: 200 }, 2);
    expect(z.scale).toBe(100);
    const before = toWorld(v, { x: 300, y: 200 });
    const after = toWorld(z, { x: 300, y: 200 });
    expect(after.x).toBeCloseTo(before.x);
    expect(zoomAt(v, { x: 0, y: 0 }, 1e6).scale).toBe(600);
  });

  it("fits walls into the canvas", () => {
    const walls = [
      {
        id: "a",
        a: { x: 0, y: 0 },
        b: { x: 10, y: 0 },
        thickness: 0.2,
        height: 2.7,
        kind: "exterior" as const,
      },
      {
        id: "b",
        a: { x: 10, y: 0 },
        b: { x: 10, y: 5 },
        thickness: 0.2,
        height: 2.7,
        kind: "exterior" as const,
      },
    ];
    const f = fitView(walls, 1000, 600, 50);
    expect(f.scale).toBeCloseTo(90);
    const mid = toScreen(f, { x: 5, y: 2.5 });
    expect(mid.x).toBeCloseTo(500);
    expect(mid.y).toBeCloseTo(300);
  });

  it("formats lengths and areas the Turkish way", () => {
    expect(formatMeters(3.456)).toBe("3,46 m");
    expect(formatArea(12.34)).toBe("12,3 m²");
  });
});
