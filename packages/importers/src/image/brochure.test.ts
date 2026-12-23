import { insetRoomPolygon, polygonArea, type DrawnFurniture } from "@ev3d/plan-core";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { scorePlan } from "../score";
import { FIXTURE_DIR, loadFixtures } from "../testing/fixtures";
import type { OcrText } from "./ocr/parse";
import { analyzeGeometry, finishPlan, type Geometry } from "./pipeline";
import { recogniseSymbols, type DrawnItem } from "./symbols";

/**
 * A sales brochure plan: filled walls, furniture symbols, room areas, a balcony with a railing.
 * Everything drawn has to come out. The texts are what Tesseract read from this image in the
 * browser (10-brosur-3-1.ocr.json), misreadings included.
 */
describe("brochure plan with drawn furniture", () => {
  const fx = loadFixtures().find((f) => f.name === "10-brosur-3-1")!;
  const drawn = (fx.expected as unknown as { plan: { furniture: TrueItem[] } }).plan.furniture;
  const texts = JSON.parse(
    readFileSync(join(FIXTURE_DIR, "10-brosur-3-1.ocr.json"), "utf8"),
  ) as OcrText[];
  let geo: Geometry;
  let result: ReturnType<typeof finishPlan>;
  let items: DrawnItem[];

  interface TrueItem {
    kind: DrawnFurniture["kind"];
    x: number;
    y: number;
    /** Degrees; 0 faces +y, 90 faces +x. */
    rotation: number;
    w: number;
    d: number;
  }

  beforeAll(async () => {
    geo = await analyzeGeometry(fx.image);
    result = finishPlan(geo, { texts, fileName: fx.file });
    items = recogniseSymbols({
      lines: geo.lines,
      ppm: result.report.scale.pixelsPerMeter * geo.lineScale,
      floor: result.plan.floors[0]!,
      texts: [],
    }).items;
  }, 60_000);

  it("reads the scale from the written areas", () => {
    expect(result.report.scale.source).toBe("areas");
    expect(result.report.scale.pixelsPerMeter / fx.expected.pixelsPerMeter).toBeCloseTo(1, 1);
  });

  it("finds every wall, opening and room, the balcony included", () => {
    const s = scorePlan(fx.expected, result.plan.floors[0]!);
    expect(s.walls.correct).toBe(s.walls.expected);
    expect(s.walls.extra).toBe(0);
    expect(s.openings).toMatchObject({ found: s.openings.expected, extra: 0 });
    expect(s.openings.typeCorrect).toBe(s.openings.expected);
    expect(s.rooms.found).toBe(s.rooms.expected);
    const floor = result.plan.floors[0]!;
    expect(floor.walls.filter((w) => w.kind === "railing")).toHaveLength(3);
    expect(floor.openings.filter((o) => o.type === "sliding_door")).toHaveLength(1);
  });

  it("room areas are within 5% of the drawing", () => {
    const floor = result.plan.floors[0]!;
    const net = (polygon: { x: number; y: number }[], walls: typeof floor.walls) =>
      Math.abs(polygonArea(insetRoomPolygon(polygon, walls)));
    const got = floor.rooms.map((r) => net(r.polygon, floor.walls)).sort((a, b) => a - b);
    const want = fx.expected.rooms
      .map((r) => net(r.polygon, fx.expected.walls))
      .sort((a, b) => a - b);
    got.forEach((a, i) => expect(Math.abs(a / want[i]! - 1)).toBeLessThan(0.05));
  });

  it("gives unnamed rooms the type their fixtures imply", () => {
    const types = result.plan.floors[0]!.rooms.map((r) => r.type).sort();
    expect(types).toEqual([...fx.expected.rooms.map((r) => r.type)].sort());
  });

  it("recognises every drawn symbol with its kind, place and direction", () => {
    const k = result.report.scale.pixelsPerMeter / fx.expected.pixelsPerMeter;
    const o = fx.expected.origin;
    const at = (t: TrueItem) => ({
      x: (t.x + o.x / fx.expected.pixelsPerMeter) / k,
      y: (t.y + o.y / fx.expected.pixelsPerMeter) / k,
    });
    const free = [...items];
    const missing: string[] = [];
    for (const t of drawn) {
      const c = at(t);
      const front = {
        x: Math.sin((t.rotation * Math.PI) / 180),
        y: Math.cos((t.rotation * Math.PI) / 180),
      };
      // Tables, rugs and plants look the same from both sides.
      const symmetric = /table|rug|plant|shower/.test(t.kind);
      const i = free.findIndex(
        (d) =>
          d.kind === t.kind &&
          Math.hypot(d.x - c.x, d.y - c.y) < 0.25 &&
          (symmetric || d.front.x * front.x + d.front.y * front.y > 0.9),
      );
      if (i < 0) missing.push(`${t.kind} (${c.x.toFixed(2)}, ${c.y.toFixed(2)})`);
      else free.splice(i, 1);
    }
    expect(missing).toEqual([]);
    expect(free.map((d) => d.kind)).toEqual([]);
  });
});
