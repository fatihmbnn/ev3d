// Generates the synthetic floor plan fixture set: tests/fixtures/plans/<name>.{png,jpg} plus
// <name>.expected.json (the true plan in metres). Rendering runs in headless Chromium (canvas 2D).
// Usage: node tools/fixtures/generate.mjs
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const outDir = join(root, "tests", "fixtures", "plans");

import { bases, planOf } from "./plans.mjs";

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent("<!doctype html><html><body></body></html>");
await page.addScriptTag({ path: join(here, "symbols.js") });
await page.addScriptTag({ path: join(here, "render.js") });

const only = process.argv[2]; // optional file name filter
let seed = 11;
for (const v of bases.variants) {
  if (only && !v.file.includes(only)) {
    seed++;
    continue;
  }
  const plan = planOf(v);
  const spec = {
    plan,
    style: v.style,
    dims: !!v.dims,
    labels: v.labels !== false,
    symbols: v.symbols,
    seed: seed++,
  };
  const res = await page.evaluate((s) => window.renderFixture(s), spec);
  const bytes = Buffer.from(res.dataUrl.split(",")[1], "base64");
  const file = `${v.file}.${res.ext}`;
  await writeFile(join(outDir, file), bytes);
  const expected = {
    file,
    variant: v.style,
    clean: !!v.clean,
    hasDimensions: !!v.dims,
    hasLabels: v.labels !== false,
    // Image pixels per metre and the image pixel of plan (0,0), before photo/scan distortion.
    pixelsPerMeter: res.pixelsPerMeter,
    origin: res.origin,
    plan: {
      walls: plan.walls,
      openings: plan.openings,
      rooms: plan.rooms,
      ...(plan.furniture?.length ? { furniture: plan.furniture } : {}),
    },
  };
  await writeFile(
    join(outDir, `${v.file}.expected.json`),
    JSON.stringify(expected, null, 2) + "\n",
  );
  console.log(`${file}  ${res.width}×${res.height}  ${(bytes.length / 1024).toFixed(0)} KB`);
}
await browser.close();
