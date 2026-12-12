// Node-only helpers for running importers on tests/fixtures/plans (Vitest and scripts).
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import type { RGBAImage } from "../image/raster";
import type { ExpectedPlan } from "../score";

export const FIXTURE_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../tests/fixtures/plans",
);

export interface Fixture {
  name: string;
  file: string;
  image: RGBAImage;
  expected: ExpectedPlan & {
    clean: boolean;
    variant: string;
    hasDimensions: boolean;
    hasLabels: boolean;
    pixelsPerMeter: number;
    origin: { x: number; y: number };
  };
}

export function decodeImage(path: string): RGBAImage {
  const buf = readFileSync(path);
  if (path.toLowerCase().endsWith(".png")) {
    const png = PNG.sync.read(buf);
    return { width: png.width, height: png.height, data: new Uint8Array(png.data) };
  }
  const img = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true });
  return { width: img.width, height: img.height, data: img.data };
}

export function loadFixtures(): Fixture[] {
  return readdirSync(FIXTURE_DIR)
    .filter((f) => f.endsWith(".expected.json"))
    .sort()
    .map((f) => {
      const exp = JSON.parse(readFileSync(join(FIXTURE_DIR, f), "utf8"));
      return {
        name: f.replace(".expected.json", ""),
        file: exp.file,
        image: decodeImage(join(FIXTURE_DIR, exp.file)),
        expected: { ...exp.plan, ...exp },
      };
    });
}
