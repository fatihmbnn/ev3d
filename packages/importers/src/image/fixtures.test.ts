import { describe, expect, it } from "vitest";
import { scorePlan } from "../score";
import { loadFixtures } from "../testing/fixtures";
import { analyzeClassic } from "./classic";
import { buildPlan, scaleFromDoors } from "./toPlan";

/**
 * Classic CV channel on the synthetic fixture set (no OCR, no ML: the scale comes from door
 * widths). The full pipeline accuracy report runs in the browser (pnpm importers:score).
 */
describe("classic channel on fixtures", () => {
  const fixtures = loadFixtures();
  const rows: string[] = [];
  for (const fx of fixtures) {
    it(
      fx.name,
      () => {
        const r = analyzeClassic(fx.image);
        const ppm = scaleFromDoors(r.openings) ?? r.wallThickness / 0.25;
        const { plan } = buildPlan({
          walls: r.segments.map((s) => ({ ...s, confidence: 0.5 })),
          openings: r.openings,
          pixelsPerMeter: ppm,
          wallThickness: r.wallThickness,
          fileName: fx.file,
          deskew: r.deskew,
        });
        const f = plan.floors[0]!;
        // Railings are found later in the pipeline (see brochure.test.ts).
        const walls = fx.expected.walls.filter((w) => w.kind !== "railing");
        const s = scorePlan({ ...fx.expected, walls }, f);
        rows.push(
          `${fx.name.padEnd(20)} walls ${s.walls.correct}/${s.walls.expected} extra ${s.walls.extra} ` +
            `len ${(s.wallLengthRecall * 100).toFixed(0)}%/${(s.wallLengthPrecision * 100).toFixed(0)}% ` +
            `open ${s.openings.found}/${s.openings.expected} (type ${s.openings.typeCorrect}, extra ${s.openings.extra}) ` +
            `rooms ${s.rooms.found}/${s.rooms.expected} scale ${s.scaleErrorPct.toFixed(1)}%`,
        );
        if (fx.expected.clean)
          expect(s.walls.correct / s.walls.expected).toBeGreaterThanOrEqual(0.9);
      },
      60_000,
    );
  }
  it("report", () => {
    console.log("\n" + rows.join("\n"));
    expect(rows.length).toBe(fixtures.length);
  });
});
