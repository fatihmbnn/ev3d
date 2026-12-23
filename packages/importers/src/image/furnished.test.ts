import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scoreFurniture, scorePlan, type ExpectedItem } from "../score";
import { FIXTURE_DIR, loadFixtures } from "../testing/fixtures";
import type { OcrText } from "./ocr/parse";
import { analyzeGeometry, finishPlan } from "./pipeline";

/**
 * Furnished plans in the other drawing styles: a coloured listing image with floor boards, an
 * unsteady hand drawing and a noisy, slightly rotated scan. The texts are what Tesseract read in
 * the browser (<name>.ocr.json), misreadings included. Each style draws its own symbols.
 */
describe("furnished plans in other drawing styles", () => {
  const fixtures = loadFixtures();
  // [plan, symbols that may be missed, symbols that may be invented]
  it.each([
    ["11-esyali-ilan-3-1", 1, 1],
    ["12-esyali-el-1-1", 1, 1],
    ["13-esyali-tarama-2-1", 1, 1],
  ] as const)(
    "%s",
    async (name, mayMiss, mayInvent) => {
      const fx = fixtures.find((f) => f.name === name)!;
      const texts = JSON.parse(
        readFileSync(join(FIXTURE_DIR, `${name}.ocr.json`), "utf8"),
      ) as OcrText[];
      const { plan, report } = finishPlan(await analyzeGeometry(fx.image), {
        texts,
        fileName: fx.file,
      });
      const floor = plan.floors[0]!;
      const s = scorePlan(fx.expected, floor);
      expect(s.walls).toMatchObject({ correct: s.walls.expected, extra: 0 });
      expect(s.openings).toMatchObject({ found: s.openings.expected, extra: 0 });
      expect(s.rooms).toMatchObject({ found: s.rooms.expected, namesCorrect: s.rooms.expected });
      expect(Math.abs(s.scaleErrorPct)).toBeLessThan(1.5);

      const drawn = fx.expected as typeof fx.expected & { furniture: ExpectedItem[] };
      const f = scoreFurniture(drawn, floor, report.items ?? []);
      expect(f.expected).toBeGreaterThan(15);
      expect(f.missing.length, f.missing.join(", ")).toBeLessThanOrEqual(mayMiss);
      expect(f.extra.length, f.extra.join(", ")).toBeLessThanOrEqual(mayInvent);
    },
    60_000,
  );
});
